/**
 * Project folders + per-project `.site/` storage.
 *
 * A "website project" is a folder on disk. The harness reads it, edits it,
 * deploys it, and keeps a private `.site/` sidecar inside it for memory,
 * assets, and the update stream. Nothing leaves the machine unless the user
 * pushes to GitHub.
 */

const fs = require("fs");
const path = require("path");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

/* ------------------------------------------------------------------ */
/* discovery                                                          */
/* ------------------------------------------------------------------ */

/** The folder that holds the site's index.html: public/, dist/, or the root. */
function webRootOf(projectPath) {
  for (const sub of ["public", "dist", "build", "site", ""]) {
    if (fs.existsSync(path.join(projectPath, sub, "index.html"))) return path.join(projectPath, sub);
  }
  return projectPath;
}

/**
 * Scan a root folder for website project folders. A folder counts as a
 * project if it contains an index.html, package.json, or a `.site/` sidecar.
 */
function scanProjects(root) {
  const out = [];
  if (!root || !fs.existsSync(root)) return out;

  try {
    for (const entry of fs.readdirSync(root, { withFileTypes: true })) {
      if (!entry.isDirectory()) continue;
      if (entry.name.startsWith(".") || entry.name.startsWith("_")) continue;
      const full = path.join(root, entry.name);
      const has = (...p) => fs.existsSync(path.join(full, ...p));
      const marks = {
        indexHtml: has("index.html") || has("public", "index.html"),
        packageJson: has("package.json"),
        siteSidecar: has(".site"),
        wrangler: has("wrangler.toml"),
        git: has(".git"),
      };
      if (!marks.indexHtml && !marks.packageJson && !marks.siteSidecar && !marks.wrangler) continue;

      let stack = "static";
      if (marks.packageJson) stack = "node";
      if (has("angular.json")) stack = "angular";
      if (has("next.config.js") || has("next.config.mjs")) stack = "next";
      if (has("vite.config.js") || has("vite.config.mjs") || has("vite.config.ts")) stack = "vite";

      out.push({
        id: `folder:${full}`,
        name: entry.name,
        path: full,
        stack,
        marks,
        webRoot: webRootOf(full),
        updatedAt: fs.statSync(full).mtimeMs,
      });
    }
  } catch (e) {
    log.error("projects.scanFailed", { root, error: e.message });
  }

  out.sort((a, b) => b.updatedAt - a.updatedAt);
  return out;
}

/* ------------------------------------------------------------------ */
/* .site sidecar                                                      */
/* ------------------------------------------------------------------ */

const SITE_DIR = ".site";
const SITE_FILES = {
  memory: "memory.md",
  assets: "assets.json",
  updates: "updates.jsonl",
  brief: "brief.md",
  plan: "plan.md",
};

function siteDir(projectPath) {
  return path.join(projectPath, SITE_DIR);
}

function ensureSite(projectPath) {
  const dir = siteDir(projectPath);
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function siteFile(projectPath, name) {
  return path.join(siteDir(projectPath), name);
}

function readSiteFile(projectPath, name, fallback = "") {
  try {
    return fs.readFileSync(siteFile(projectPath, name), "utf8");
  } catch {
    return fallback;
  }
}

function writeSiteFile(projectPath, name, content) {
  const dir = siteDir(projectPath);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(siteFile(projectPath, name), content, "utf8");
}

const updateListeners = new Set();
/** Subscribe to update-stream appends. Returns an unsubscribe function. */
function onUpdate(cb) {
  updateListeners.add(cb);
  return () => updateListeners.delete(cb);
}

let lastAt = 0;
function appendUpdate(projectPath, record) {
  const dir = siteDir(projectPath);
  fs.mkdirSync(dir, { recursive: true });
  // `at` doubles as the entry's id (undo looks entries up by it), so keep it
  // unique even when two changes land in the same millisecond.
  const at = Math.max(Date.now(), lastAt + 1);
  lastAt = at;
  const entry = { at, ...record };
  fs.appendFileSync(siteFile(projectPath, SITE_FILES.updates), JSON.stringify(entry) + "\n", "utf8");
  for (const cb of updateListeners) {
    try { cb(path.resolve(projectPath), entry); } catch { /* a listener must not break a write */ }
  }
  return entry;
}

function readUpdates(projectPath) {
  const text = readSiteFile(projectPath, SITE_FILES.updates, "");
  if (!text.trim()) return [];
  return text.split("\n").filter(Boolean).map((line) => {
    try { return JSON.parse(line); } catch { return { raw: line }; }
  });
}

function readMemory(projectPath) {
  return readSiteFile(projectPath, SITE_FILES.memory, "");
}

function writeMemory(projectPath, content) {
  writeSiteFile(projectPath, SITE_FILES.memory, content);
}

function readAssets(projectPath) {
  const text = readSiteFile(projectPath, SITE_FILES.assets, "{}");
  try { return JSON.parse(text); } catch { return {}; }
}

function writeAssets(projectPath, assets) {
  writeSiteFile(projectPath, SITE_FILES.assets, JSON.stringify(assets, null, 2));
}

function readBrief(projectPath) {
  return readSiteFile(projectPath, SITE_FILES.brief, "");
}

function writeBrief(projectPath, content) {
  writeSiteFile(projectPath, SITE_FILES.brief, content);
}

function listSiteFiles(projectPath) {
  const dir = siteDir(projectPath);
  if (!fs.existsSync(dir)) return [];
  return fs.readdirSync(dir);
}

function initSite(projectPath) {
  ensureSite(projectPath);
  const mem = readMemory(projectPath);
  if (!mem.trim()) {
    writeMemory(projectPath, `# ${path.basename(projectPath)}\n\nProject memory — decisions, gotchas, preferences. Edited by you and the agent.\n`);
  }
  const assets = readAssets(projectPath);
  if (Object.keys(assets).length === 0) {
    writeAssets(projectPath, {});
  }
  const brief = readBrief(projectPath);
  if (!brief.trim()) {
    writeBrief(projectPath, `# Brief\n\nWhat this site is for, who it’s for, and what good looks like.\n`);
  }
  // Re-read so a first open returns the starter files just written.
  return {
    memory: readMemory(projectPath),
    assets: readAssets(projectPath),
    brief: readBrief(projectPath),
    updates: readUpdates(projectPath),
    webRoot: webRootOf(projectPath),
  };
}

/* ------------------------------------------------------------------ */
/* exports                                                             */
/* ------------------------------------------------------------------ */

module.exports = {
  SITE_DIR,
  SITE_FILES,
  scanProjects,
  webRootOf,
  siteDir,
  ensureSite,
  siteFile,
  readSiteFile,
  writeSiteFile,
  appendUpdate,
  onUpdate,
  readUpdates,
  readMemory,
  writeMemory,
  readAssets,
  writeAssets,
  readBrief,
  writeBrief,
  listSiteFiles,
  initSite,
  setLogger,
};
