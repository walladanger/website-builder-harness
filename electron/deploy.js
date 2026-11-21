/**
 * Publish a website project: commit, push to GitHub, let Cloudflare Pages
 * build from the push, then check the live site. Rollback is a revert commit
 * pushed the same way, so history is never rewritten and every step is in git.
 *
 * Git uses the user's own credential manager, so pushes go through their
 * existing GitHub sign-in. Cloudflare build status is optional and needs an
 * API token; without one, the live check still confirms the site is up.
 */

const fs = require("fs");
const path = require("path");
const { execFile } = require("child_process");
const projects = require("./projects");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

function git(cwd, args, timeout = 60000) {
  return new Promise((resolve) => {
    execFile("git", args, {
      cwd, timeout, windowsHide: true, maxBuffer: 10 * 1024 * 1024,
      // Never hang waiting for a terminal prompt; the credential manager's own
      // sign-in window still appears when it needs to.
      env: { ...process.env, GIT_TERMINAL_PROMPT: "0" },
    }, (err, stdout, stderr) => {
      resolve({ ok: !err, code: err ? (err.code ?? 1) : 0, out: String(stdout || "").trim(), err: String(stderr || "").trim() });
    });
  });
}

const same = (a, b) => path.resolve(a).toLowerCase() === path.resolve(b).toLowerCase();

/** Cloudflare Pages project name, build folder and live address from wrangler.toml. */
function cloudflareConfig(projectPath) {
  try {
    const toml = fs.readFileSync(path.join(projectPath, "wrangler.toml"), "utf8");
    const name = toml.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1] || null;
    const out = toml.match(/^\s*pages_build_output_dir\s*=\s*"([^"]+)"/m)?.[1] || null;
    return { name, outputDir: out, liveUrl: name ? `https://${name}.pages.dev/` : null };
  } catch {
    return { name: null, outputDir: null, liveUrl: null };
  }
}

/** The repo the project was meant to publish to, from its publish script. */
function suggestedRemote(projectPath) {
  try {
    const bat = fs.readFileSync(path.join(projectPath, "publish-to-github.bat"), "utf8");
    return bat.match(/^\s*set\s+REPO=(\S+)/mi)?.[1] || null;
  } catch {
    return null;
  }
}

async function status(projectPath) {
  const cf = cloudflareConfig(projectPath);
  const base = { cloudflare: cf, suggestedRemote: suggestedRemote(projectPath) };
  const top = await git(projectPath, ["rev-parse", "--show-toplevel"]);
  // A site folder nested inside some other repo isn't its own repo.
  if (!top.ok || !same(top.out, projectPath)) return { ok: true, isRepo: false, ...base };

  const [branch, porcelain, remote, last, upstream] = await Promise.all([
    git(projectPath, ["rev-parse", "--abbrev-ref", "HEAD"]),
    git(projectPath, ["status", "--porcelain"]),
    git(projectPath, ["remote", "get-url", "origin"]),
    git(projectPath, ["log", "-1", "--format=%h%x1f%s%x1f%cI"]),
    git(projectPath, ["rev-parse", "--abbrev-ref", "--symbolic-full-name", "@{u}"]),
  ]);
  let ahead = null;
  if (upstream.ok) {
    const n = await git(projectPath, ["rev-list", "--count", "@{u}..HEAD"]);
    if (n.ok) ahead = Number(n.out);
  }
  const [hash, subject, date] = last.ok && last.out ? last.out.split("\x1f") : [null, null, null];
  return {
    ok: true, isRepo: true, ...base,
    branch: branch.ok ? branch.out : null,
    changed: porcelain.ok && porcelain.out ? porcelain.out.split("\n").length : 0,
    changedFiles: porcelain.ok && porcelain.out ? porcelain.out.split("\n").slice(0, 20).map((l) => l.slice(3)) : [],
    remote: remote.ok ? remote.out : null,
    upstream: upstream.ok ? upstream.out : null,
    ahead,
    lastCommit: hash ? { hash, subject, date } : null,
  };
}

/** Keep the app's private .site sidecar (memory, snapshots, update stream) out of the repo. */
function ensureIgnore(projectPath) {
  const f = path.join(projectPath, ".gitignore");
  const line = ".site/";
  let text = "";
  try { text = fs.readFileSync(f, "utf8"); } catch { /* new file */ }
  if (!text.split(/\r?\n/).some((l) => l.trim().replace(/\/+$/, "") === ".site")) {
    fs.writeFileSync(f, text + (text && !text.endsWith("\n") ? "\n" : "") + "\n# CDC project memory, snapshots and update stream\n" + line + "\n");
  }
}

async function init(projectPath, remoteUrl) {
  ensureIgnore(projectPath);
  const st = await status(projectPath);
  if (!st.isRepo) {
    const r = await git(projectPath, ["init", "-b", "main"]);
    if (!r.ok) return { ok: false, error: r.err || "git init failed" };
  }
  if (remoteUrl) {
    const set = await setRemote(projectPath, remoteUrl);
    if (!set.ok) return set;
  }
  projects.appendUpdate(projectPath, { kind: "commit", actor: "you", intent: `Set up git${remoteUrl ? ` → ${remoteUrl}` : ""}` });
  return { ok: true };
}

async function setRemote(projectPath, url) {
  const u = String(url || "").trim();
  if (!/^(https:\/\/|git@|ssh:\/\/|file:\/\/|[A-Za-z]:[\\/])/.test(u)) return { ok: false, error: "That doesn't look like a git remote URL." };
  const has = await git(projectPath, ["remote", "get-url", "origin"]);
  const r = await git(projectPath, has.ok ? ["remote", "set-url", "origin", u] : ["remote", "add", "origin", u]);
  return r.ok ? { ok: true } : { ok: false, error: r.err };
}

async function commit(projectPath, message) {
  ensureIgnore(projectPath);
  const add = await git(projectPath, ["add", "-A"]);
  if (!add.ok) return { ok: false, error: add.err };
  const msg = String(message || "").trim() || `Update ${path.basename(projectPath)}`;
  const c = await git(projectPath, ["commit", "-m", msg]);
  if (!c.ok) {
    if (/nothing to commit|no changes added/i.test(c.out + c.err)) return { ok: true, nothing: true };
    return { ok: false, error: c.err || c.out };
  }
  const h = await git(projectPath, ["rev-parse", "--short", "HEAD"]);
  projects.appendUpdate(projectPath, { kind: "commit", actor: "you", intent: msg, commit: h.out });
  return { ok: true, hash: h.out };
}

async function push(projectPath) {
  const r = await git(projectPath, ["push", "-u", "origin", "HEAD"], 180000);
  if (!r.ok) {
    let hint = r.err;
    if (/repository not found|not found/i.test(r.err)) hint = "GitHub says the repository doesn't exist (or you can't access it). Create the empty repo on GitHub first, then push again.";
    else if (/authentication|403|could not read username/i.test(r.err)) hint = "GitHub sign-in failed. Push once from a terminal (or GitHub Desktop) so the credential manager saves your login, then try again.";
    else if (/rejected|non-fast-forward|fetch first/i.test(r.err)) hint = "GitHub has commits this folder doesn't. Pull them first (git pull --rebase), then push again.";
    log.warn("deploy.pushFailed", { projectPath, error: r.err });
    return { ok: false, error: hint, detail: r.err };
  }
  const h = await git(projectPath, ["rev-parse", "HEAD"]);
  projects.appendUpdate(projectPath, { kind: "deploy", actor: "you", intent: "Pushed to GitHub — Cloudflare builds from this push", commit: h.out.slice(0, 7) });
  log.info("deploy.pushed", { projectPath, commit: h.out });
  return { ok: true, commit: h.out };
}

/** Commit anything outstanding, then push. */
async function publish(projectPath, message) {
  const c = await commit(projectPath, message);
  if (!c.ok) return { ok: false, step: "commit", error: c.error };
  const p = await push(projectPath);
  if (!p.ok) return { ok: false, step: "push", error: p.error, detail: p.detail, committed: c.hash || null };
  return { ok: true, commit: p.commit, committed: c.hash || null, nothingToCommit: Boolean(c.nothing) };
}

/** Is the live site answering? Reports status, timing, title and whether Cloudflare served it. */
async function verify(liveUrl, projectPath) {
  if (!/^https:\/\//.test(liveUrl || "")) return { ok: false, error: "No live address for this site (add a name to wrangler.toml)." };
  const t0 = Date.now();
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(liveUrl, { signal: ctl.signal, headers: { "cache-control": "no-cache", "User-Agent": "CDC-live-check" } });
    const body = await r.text();
    const result = {
      ok: r.ok, status: r.status, ms: Date.now() - t0,
      title: body.match(/<title[^>]*>([^<]*)<\/title>/i)?.[1]?.trim() || null,
      cloudflare: Boolean(r.headers.get("cf-ray")), bytes: body.length, url: liveUrl,
    };
    if (projectPath) projects.appendUpdate(projectPath, { kind: "deploy", actor: "you", intent: r.ok ? `Live check passed (${r.status}, ${result.ms} ms)` : `Live check failed (${r.status})`, url: liveUrl });
    return result;
  } catch (e) {
    return { ok: false, error: e.name === "AbortError" ? "The live site didn't answer within 15 s." : e.message, url: liveUrl };
  } finally {
    clearTimeout(timer);
  }
}

/** Latest Cloudflare Pages deployment for a commit. Needs an API token. */
async function cloudflareBuild({ accountId, apiToken }, projectName, commit) {
  if (!accountId || !apiToken) return { ok: false, needsToken: true };
  if (!projectName) return { ok: false, error: "No Cloudflare project name in wrangler.toml." };
  try {
    const r = await fetch(`https://api.cloudflare.com/client/v4/accounts/${accountId}/pages/projects/${encodeURIComponent(projectName)}/deployments?per_page=10`, {
      headers: { Authorization: `Bearer ${apiToken}` },
    });
    const j = await r.json();
    if (!j.success) return { ok: false, error: j.errors?.[0]?.message || `Cloudflare returned ${r.status}` };
    const list = j.result || [];
    const d = (commit && list.find((x) => String(x.deployment_trigger?.metadata?.commit_hash || "").startsWith(commit.slice(0, 7)))) || null;
    if (!d) return { ok: true, found: false, latest: list[0] ? { id: list[0].id, stage: list[0].latest_stage?.name, status: list[0].latest_stage?.status } : null };
    return {
      ok: true, found: true, id: d.id, url: d.url,
      stage: d.latest_stage?.name, status: d.latest_stage?.status, // e.g. build / success
      environment: d.environment,
    };
  } catch (e) {
    return { ok: false, error: e.message };
  }
}

/** Undo the last commit with a revert commit and push it, so Cloudflare rebuilds the previous version. */
async function rollback(projectPath) {
  const last = await git(projectPath, ["log", "-1", "--format=%h %s"]);
  const r = await git(projectPath, ["revert", "--no-edit", "HEAD"]);
  if (!r.ok) return { ok: false, error: r.err || r.out };
  const p = await push(projectPath);
  projects.appendUpdate(projectPath, { kind: "rollback", actor: "you", intent: `Rolled back: ${last.out}` });
  if (!p.ok) return { ok: false, step: "push", error: `Reverted locally, but the push failed: ${p.error}` };
  return { ok: true, reverted: last.out, commit: p.commit };
}

module.exports = {
  status, init, setRemote, commit, push, publish, verify, cloudflareBuild, rollback,
  cloudflareConfig, suggestedRemote, setLogger,
};
