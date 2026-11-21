/**
 * Built-in tools the model uses to work on the active website project.
 *
 * Every path is resolved against the project folder and rejected if it
 * escapes it, so a chat tied to one site can never read or write anything
 * else on the machine. Before a file is changed its previous contents are
 * copied into .site/snapshots/, and the change is appended to the site's
 * update stream, so every agent edit can be seen and undone.
 */

const fs = require("fs");
const path = require("path");
const projects = require("./projects");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

const PREFIX = "site__";
const SKIP_DIRS = new Set(["node_modules", ".git", ".site", ".wrangler", ".next", "dist-electron"]);
// One read is capped at ~10k tokens so a big bundled page can't fill a local
// model's context in a single step; the model pages through with offset/limit.
const MAX_READ = 40_000;
const DEFAULT_LINES = 400;
const MAX_LIST = 400;
const TEXT_EXT = /\.(html?|css|scss|js|mjs|cjs|jsx|ts|tsx|json|md|txt|svg|xml|toml|ya?ml|vue|svelte|astro|php|py|sh|bat)$/i;

const DEFINITIONS = [
  {
    name: `${PREFIX}list_files`,
    description: "List files in the website project. Paths are relative to the project folder. Use dir to list a subfolder.",
    inputSchema: {
      type: "object",
      properties: { dir: { type: "string", description: "Subfolder relative to the project root. Omit for the whole project." } },
    },
  },
  {
    name: `${PREFIX}read_file`,
    description: "Read part of a text file from the website project, with line numbers. Path is relative to the project folder. Large files are returned a section at a time; use offset to continue, or site__search to jump to the right lines.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        offset: { type: "number", description: "First line to return (1-based). Default 1." },
        limit: { type: "number", description: `Number of lines to return. Default ${DEFAULT_LINES}.` },
      },
      required: ["path"],
    },
  },
  {
    name: `${PREFIX}write_file`,
    description: "Create or fully replace a file in the website project. Prefer edit_file for small changes to existing files.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        content: { type: "string" },
        reason: { type: "string", description: "One line describing the change, recorded in the update stream." },
      },
      required: ["path", "content"],
    },
  },
  {
    name: `${PREFIX}edit_file`,
    description: "Replace one exact occurrence of `find` with `replace` in a project file. `find` must match the file exactly, including whitespace, and must occur once. Don't include the line-number prefixes that read_file shows.",
    inputSchema: {
      type: "object",
      properties: {
        path: { type: "string" },
        find: { type: "string" },
        replace: { type: "string" },
        reason: { type: "string" },
      },
      required: ["path", "find", "replace"],
    },
  },
  {
    name: `${PREFIX}search`,
    description: "Search the project's text files for a string (case-insensitive). Returns matching file:line entries.",
    inputSchema: {
      type: "object",
      properties: { query: { type: "string" } },
      required: ["query"],
    },
  },
];

function definitions() {
  return DEFINITIONS;
}

const isSiteTool = (name) => typeof name === "string" && name.startsWith(PREFIX);

/** Resolve a relative path inside the project, refusing anything outside it. */
function jail(root, rel = "") {
  const base = path.resolve(root);
  const target = path.resolve(base, String(rel || "").replace(/^[/\\]+/, ""));
  const inside = target === base || target.startsWith(base + path.sep);
  if (!inside) throw new Error(`Path "${rel}" is outside the project folder.`);
  if (target.split(path.sep).includes(".site")) throw new Error("The .site folder is managed by the app and can't be edited with tools.");
  return target;
}

function walk(root, start, out) {
  const stack = [start];
  while (stack.length && out.length < MAX_LIST) {
    const dir = stack.pop();
    let entries;
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { continue; }
    for (const e of entries) {
      if (out.length >= MAX_LIST) break;
      const full = path.join(dir, e.name);
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name)) stack.push(full);
      } else {
        out.push(path.relative(root, full).split(path.sep).join("/"));
      }
    }
  }
  return out;
}

function snapshot(root, file) {
  if (!fs.existsSync(file)) return null;
  const dir = path.join(projects.siteDir(root), "snapshots");
  fs.mkdirSync(dir, { recursive: true });
  const rel = path.relative(root, file).split(path.sep).join("__");
  const snap = path.join(dir, `${Date.now()}-${rel}`);
  fs.copyFileSync(file, snap);
  return path.relative(root, snap).split(path.sep).join("/");
}

function record(root, rel, kind, reason, snap) {
  try {
    projects.appendUpdate(root, { kind, actor: "agent", intent: reason || `${kind} ${rel}`, file: rel, snapshot: snap });
  } catch (e) {
    log.warn("siteTools.recordFailed", { error: e.message });
  }
}

async function call(name, args = {}, { projectPath } = {}) {
  if (!projectPath) throw new Error("No website project is attached to this conversation.");
  const root = path.resolve(projectPath);
  const tool = name.slice(PREFIX.length);

  switch (tool) {
    case "list_files": {
      const start = jail(root, args.dir);
      const files = walk(root, start, []);
      return files.length
        ? files.join("\n") + (files.length >= MAX_LIST ? `\n… (stopped at ${MAX_LIST} files)` : "")
        : "(no files)";
    }

    case "read_file": {
      const file = jail(root, args.path);
      const stat = fs.statSync(file);
      if (stat.isDirectory()) throw new Error(`${args.path} is a folder. Use list_files.`);
      if (!TEXT_EXT.test(file)) return `${args.path} is a binary file (${stat.size} bytes) and can't be read as text.`;
      const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
      const start = Math.max(1, Number(args.offset) || 1);
      const want = Math.max(1, Number(args.limit) || DEFAULT_LINES);
      const out = [];
      let size = 0, i = start;
      for (; i <= lines.length && i < start + want; i++) {
        const row = `${i}: ${lines[i - 1].length > 2000 ? lines[i - 1].slice(0, 2000) + " …(line truncated)" : lines[i - 1]}`;
        if (size + row.length > MAX_READ && out.length) break;
        out.push(row);
        size += row.length + 1;
      }
      const more = i <= lines.length ? `\n… (${lines.length} lines total; continue with offset ${i})` : "";
      return (out.join("\n") || "(empty file)") + more;
    }

    case "write_file": {
      const file = jail(root, args.path);
      const snap = snapshot(root, file);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, String(args.content ?? ""), "utf8");
      record(root, args.path, snap ? "code" : "create", args.reason, snap);
      log.info("siteTools.write", { root, file: args.path, bytes: String(args.content ?? "").length });
      return `Wrote ${args.path} (${String(args.content ?? "").length} chars).`;
    }

    case "edit_file": {
      const file = jail(root, args.path);
      const text = fs.readFileSync(file, "utf8");
      const find = String(args.find ?? "");
      if (!find) throw new Error("`find` is empty.");
      const first = text.indexOf(find);
      if (first === -1) throw new Error(`The text to find was not found in ${args.path}. Read the file again and copy the exact text.`);
      if (text.indexOf(find, first + find.length) !== -1) throw new Error(`The text to find occurs more than once in ${args.path}. Include more surrounding lines so it is unique.`);
      const snap = snapshot(root, file);
      fs.writeFileSync(file, text.slice(0, first) + String(args.replace ?? "") + text.slice(first + find.length), "utf8");
      record(root, args.path, "code", args.reason, snap);
      log.info("siteTools.edit", { root, file: args.path });
      return `Edited ${args.path}.`;
    }

    case "search": {
      const q = String(args.query || "").toLowerCase();
      if (!q) throw new Error("`query` is empty.");
      const hits = [];
      for (const rel of walk(root, root, [])) {
        if (!TEXT_EXT.test(rel)) continue;
        let text;
        try { text = fs.readFileSync(path.join(root, rel), "utf8"); } catch { continue; }
        text.split(/\r?\n/).forEach((line, i) => {
          if (hits.length < 100 && line.toLowerCase().includes(q)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 160)}`);
        });
        if (hits.length >= 100) break;
      }
      return hits.length ? hits.join("\n") : "No matches.";
    }

    default:
      throw new Error(`Unknown site tool: ${name}`);
  }
}

/**
 * Undo one recorded change. Restores the snapshot taken before it, or deletes
 * the file if the change created it. The current contents are snapshotted
 * first, so the undo itself shows up in the stream and can be reversed.
 */
function undo(projectPath, at) {
  const root = path.resolve(projectPath);
  const rec = projects.readUpdates(root).find((u) => u.at === at);
  if (!rec) return { ok: false, error: "That change is no longer in the update stream." };
  if (!rec.file) return { ok: false, error: "That entry has no file change to undo." };
  if (!rec.snapshot && rec.kind !== "create") return { ok: false, error: "No saved copy exists for that change." };

  const target = jail(root, rec.file);
  const before = snapshot(root, target);

  if (rec.snapshot) {
    const snapDir = path.join(projects.siteDir(root), "snapshots");
    const snap = path.resolve(root, rec.snapshot);
    if (!snap.startsWith(snapDir + path.sep) || !fs.existsSync(snap)) {
      return { ok: false, error: "The saved copy for that change is missing." };
    }
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(snap, target);
  } else if (fs.existsSync(target)) {
    fs.unlinkSync(target);
  }

  projects.appendUpdate(root, {
    kind: "undo", actor: "you", file: rec.file, snapshot: before, undoes: rec.at,
    intent: `Undid: ${rec.intent || rec.kind}`,
  });
  log.info("siteTools.undo", { root, file: rec.file, at });
  return { ok: true, file: rec.file };
}

/** Project files as relative paths, for the sidebar's file list. */
function listFiles(projectPath, dir) {
  const root = path.resolve(projectPath);
  return walk(root, jail(root, dir), []).sort();
}

/** Extra system-prompt text that tells the model which site it's working on. */
function projectPrompt(projectPath) {
  if (!projectPath) return "";
  const name = path.basename(projectPath);
  const webRoot = path.relative(projectPath, projects.webRootOf(projectPath)) || ".";
  const brief = projects.readBrief(projectPath).trim().slice(0, 3000);
  const memory = projects.readMemory(projectPath).trim().slice(0, 4000);
  return [
    `You are working on the website project "${name}". Its files are on the user's disk.`,
    `The site's pages are served from "${webRoot}/". Use the site__ tools to look at and change files; paths are relative to the project folder.`,
    "Read a file before editing it. Make small, targeted edits with site__edit_file, and give each change a short reason. Don't rewrite whole files unless asked.",
    brief ? `\n## Project brief\n${brief}` : "",
    memory ? `\n## Project memory\n${memory}` : "",
  ].filter(Boolean).join("\n");
}

module.exports = { definitions, isSiteTool, call, projectPrompt, jail, undo, listFiles, setLogger, PREFIX };
