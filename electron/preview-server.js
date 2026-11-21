/**
 * Local preview server for website projects.
 *
 * Serves a project's web root (public/, dist/ or the folder itself) on a
 * loopback port so the app can show the site in an iframe, and watches the
 * folder so the preview reloads whenever a file changes - whether the user or
 * the model changed it. Nothing is reachable from outside the machine.
 */

const http = require("http");
const fs = require("fs");
const path = require("path");
const projects = require("./projects");

let log = { debug() {}, info() {}, warn() {}, error() {} };
function setLogger(l) { log = l; }

const MIME = {
  ".html": "text/html; charset=utf-8", ".htm": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8",
  ".json": "application/json", ".svg": "image/svg+xml", ".png": "image/png", ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif", ".ico": "image/x-icon",
  ".woff": "font/woff", ".woff2": "font/woff2", ".ttf": "font/ttf", ".otf": "font/otf",
  ".mp4": "video/mp4", ".webm": "video/webm", ".mp3": "audio/mpeg", ".wasm": "application/wasm",
  ".txt": "text/plain; charset=utf-8", ".xml": "application/xml", ".pdf": "application/pdf",
};

const servers = new Map(); // projectPath -> { server, port, root, watcher }

const BRIDGE_PATH = "/__cdc/bridge.js";
const BRIDGE_FILE = path.join(__dirname, "preview-bridge.client.js");
const BRIDGE_TAG = `<script src="${BRIDGE_PATH}" defer></script>`;

/** Add the bridge script to a page. Only the served copy changes, never the file on disk. */
function injectBridge(html) {
  const i = html.toLowerCase().lastIndexOf("</body>");
  return i === -1 ? html + BRIDGE_TAG : html.slice(0, i) + BRIDGE_TAG + html.slice(i);
}

function resolveFile(root, urlPath) {
  let rel;
  try { rel = decodeURIComponent(urlPath.split("?")[0].split("#")[0]); } catch { return null; }
  const target = path.resolve(root, "." + rel);
  if (target !== root && !target.startsWith(root + path.sep)) return null;
  try {
    const st = fs.statSync(target);
    if (st.isDirectory()) {
      const idx = path.join(target, "index.html");
      return fs.existsSync(idx) ? idx : null;
    }
    return target;
  } catch {
    // Pretty URLs: /about -> /about.html
    if (!path.extname(target) && fs.existsSync(target + ".html")) return target + ".html";
    return null;
  }
}

/** Start (or reuse) the preview server for a project. Resolves to its URL. */
function start(projectPath, { onChange } = {}) {
  const key = path.resolve(projectPath);
  const existing = servers.get(key);
  if (existing) return Promise.resolve({ ok: true, url: `http://127.0.0.1:${existing.port}/`, root: existing.root });

  const root = path.resolve(projects.webRootOf(key));
  const server = http.createServer((req, res) => {
    // The visual-editing bridge. Lives under a reserved path so it can never
    // collide with a real site file.
    if ((req.url || "").split("?")[0] === BRIDGE_PATH) {
      res.writeHead(200, { "content-type": "text/javascript; charset=utf-8", "cache-control": "no-store" });
      res.end(fs.readFileSync(BRIDGE_FILE));
      return;
    }
    const file = resolveFile(root, req.url || "/");
    if (!file) {
      const fallback = path.join(root, "404.html");
      res.writeHead(404, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
      res.end(fs.existsSync(fallback) ? fs.readFileSync(fallback) : "<h1>404</h1><p>Not found in this site.</p>");
      return;
    }
    const type = MIME[path.extname(file).toLowerCase()] || "application/octet-stream";
    // Always fresh: the whole point is seeing edits the moment they land.
    if (type.startsWith("text/html")) {
      res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
      res.end(injectBridge(fs.readFileSync(file, "utf8")));
      return;
    }
    res.writeHead(200, { "content-type": type, "cache-control": "no-store" });
    fs.createReadStream(file).on("error", () => res.end()).pipe(res);
  });

  return new Promise((resolve) => {
    server.on("error", (e) => {
      log.error("preview.serverError", { projectPath: key, error: e.message });
      resolve({ ok: false, error: e.message });
    });
    server.listen(0, "127.0.0.1", () => {
      const port = server.address().port;
      let watcher = null;
      let timer = null;
      try {
        // Debounced: an editor save or a model edit often fires several events.
        watcher = fs.watch(key, { recursive: true }, (_evt, name) => {
          if (name && /(^|[\\/])(\.site|\.git|node_modules)([\\/]|$)/.test(name)) return;
          clearTimeout(timer);
          timer = setTimeout(() => onChange?.({ projectPath: key, file: name || null }), 150);
        });
      } catch (e) {
        log.warn("preview.watchFailed", { projectPath: key, error: e.message });
      }
      servers.set(key, { server, port, root, watcher });
      log.info("preview.started", { projectPath: key, root, port });
      resolve({ ok: true, url: `http://127.0.0.1:${port}/`, root });
    });
  });
}

function stop(projectPath) {
  const key = path.resolve(projectPath);
  const entry = servers.get(key);
  if (!entry) return { ok: true, wasRunning: false };
  try { entry.watcher?.close(); } catch { /* already closed */ }
  try { entry.server.close(); } catch { /* already closed */ }
  servers.delete(key);
  log.info("preview.stopped", { projectPath: key });
  return { ok: true, wasRunning: true };
}

function stopAll() {
  for (const key of [...servers.keys()]) stop(key);
}

module.exports = { start, stop, stopAll, resolveFile, injectBridge, setLogger, BRIDGE_PATH };
