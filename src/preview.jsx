import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  RefreshCw, Monitor, Tablet, Smartphone, ExternalLink, FolderOpen, Globe,
  MousePointer2, SquareDashedMousePointer, MessageSquarePlus, Move, X, ArrowUp, ArrowDown,
  CornerLeftUp, Send, RotateCcw, ChevronDown,
} from "lucide-react";

const api = window.api;

const DEVICES = [
  { id: "desktop", label: "Desktop", icon: Monitor, width: null },
  { id: "tablet", label: "Tablet", icon: Tablet, width: 820 },
  { id: "phone", label: "Phone", icon: Smartphone, width: 390 },
];

const MODES = [
  { id: "browse", label: "Browse — use the site normally", icon: MousePointer2 },
  { id: "select", label: "Select — click an element to inspect and restyle it", icon: SquareDashedMousePointer },
  { id: "comment", label: "Comment — click an element and say what should change", icon: MessageSquarePlus },
  { id: "move", label: "Move & resize — drag handles to resize, drag the element to reorder", icon: Move },
];

const STYLE_FIELDS = [
  ["fontSize", "Font size"], ["fontWeight", "Weight"], ["color", "Text colour"], ["backgroundColor", "Background"],
  ["padding", "Padding"], ["margin", "Margin"], ["borderRadius", "Corner radius"], ["width", "Width"],
  ["height", "Height"], ["textAlign", "Align"],
];

const toHex = (rgb) => {
  const m = String(rgb || "").match(/rgba?\(\s*(\d+)[,\s]+(\d+)[,\s]+(\d+)/);
  if (!m) return null;
  return "#" + [m[1], m[2], m[3]].map((n) => Number(n).toString(16).padStart(2, "0")).join("");
};

/**
 * Live preview of the active website project, with visual editing.
 *
 * The preview server injects a small bridge script into each page; through
 * it the user can select elements, restyle them live, resize and reorder them
 * by dragging, or leave a comment. Those changes are previews only - "Ask the
 * model to apply" turns them into a precise request that edits the source.
 */
export default function Preview({ projectPath, projectName, c, onAsk }) {
  const [url, setUrl] = useState(null);
  const [error, setError] = useState(null);
  const [device, setDevice] = useState("desktop");
  const [nonce, setNonce] = useState(0);
  const [path, setPath] = useState("/");
  const [lastChange, setLastChange] = useState(null);
  const [mode, setMode] = useState("browse");
  const [sel, setSel] = useState(null);           // selected element info
  const [edits, setEdits] = useState({});         // selector -> { prop: value }
  const [moves, setMoves] = useState([]);         // resize / reorder changes
  const [comment, setComment] = useState("");
  const [inspectorOpen, setInspectorOpen] = useState(true);
  const frameRef = useRef(null);

  const toFrame = useCallback((msg) => {
    frameRef.current?.contentWindow?.postMessage({ ...msg, source: "cdc-host" }, "*");
  }, []);

  useEffect(() => {
    setUrl(null); setError(null); setPath("/"); setSel(null); setEdits({}); setMoves([]);
    if (!projectPath) return undefined;
    let alive = true;
    api.preview.start(projectPath).then((r) => {
      if (!alive) return;
      if (r.ok) setUrl(r.url); else setError(r.error || "Could not start the preview.");
    });
    return () => { alive = false; };
  }, [projectPath]);

  useEffect(() => api.preview.onChanged((info) => {
    if (!projectPath || !info?.projectPath) return;
    if (info.projectPath.toLowerCase() !== projectPath.toLowerCase().replace(/[\\/]+$/, "")) return;
    setLastChange({ file: info.file, at: Date.now() });
    // The source changed underneath any live-preview edits, so they no longer apply.
    setSel(null); setEdits({}); setMoves([]);
    setNonce((n) => n + 1);
  }), [projectPath]);

  // The sidebar's file list asks the preview to show a particular page.
  useEffect(() => {
    const onPath = (e) => {
      const d = e.detail || {};
      if (!projectPath || !d.projectPath || d.projectPath.toLowerCase() !== projectPath.toLowerCase()) return;
      setPath(d.path || "/");
      setNonce((n) => n + 1);
    };
    window.addEventListener("cdc:preview-path", onPath);
    return () => window.removeEventListener("cdc:preview-path", onPath);
  }, [projectPath]);

  // Messages from the bridge inside the frame.
  useEffect(() => {
    const onMsg = (e) => {
      if (!frameRef.current || e.source !== frameRef.current.contentWindow) return;
      const m = e.data;
      if (!m || m.source !== "cdc-bridge") return;
      if (m.type === "ready") {
        toFrame({ type: "mode", mode });
        if (m.path && m.path !== path) setPath(m.path);
      } else if (m.type === "select") {
        setSel(m.info);
        if (!m.silent) { setComment(""); setInspectorOpen(true); }
      } else if (m.type === "changed") {
        setSel(m.info);
        setMoves((list) => [...list, m.change]);
      }
    };
    window.addEventListener("message", onMsg);
    return () => window.removeEventListener("message", onMsg);
  }, [mode, path, toFrame]);

  useEffect(() => { toFrame({ type: "mode", mode }); }, [mode, toFrame]);

  useEffect(() => {
    if (!lastChange) return undefined;
    const t = setTimeout(() => setLastChange(null), 4000);
    return () => clearTimeout(t);
  }, [lastChange]);

  const setStyle = (prop, value) => {
    if (!sel) return;
    setEdits((all) => ({ ...all, [sel.selector]: { ...(all[sel.selector] || {}), [prop]: value } }));
    toFrame({ type: "style", styles: { [prop]: value } });
  };

  const discard = () => {
    setEdits({}); setMoves([]); setSel(null); setComment("");
    setNonce((n) => n + 1);
  };

  const sourceGuess = () => {
    const p = (sel?.path || path || "/").split("?")[0];
    const page = p.endsWith("/") ? p + "index.html" : /\.\w+$/.test(p) ? p : p + ".html";
    return page.replace(/^\//, "");
  };

  const hasChanges = Object.keys(edits).length > 0 || moves.length > 0;

  const buildRequest = () => {
    const lines = [`Make this change to the site, on the page served at "${sel?.path || path}" (web-root file probably "${sourceGuess()}"; if that's a built file, find and edit the real source instead).`];
    if (sel) {
      lines.push("", `Element: \`${sel.selector}\`${sel.text ? ` — text "${sel.text.slice(0, 120)}"` : ""}`);
      lines.push("Current HTML:", "```html", sel.html, "```");
    }
    if (comment.trim()) lines.push("", `What I want: ${comment.trim()}`);
    const styleLines = Object.entries(edits).map(([selector, styles]) =>
      `- \`${selector}\`: ${Object.entries(styles).map(([k, v]) => `${k.replace(/[A-Z]/g, (ch) => "-" + ch.toLowerCase())}: ${v}`).join("; ")}`);
    if (styleLines.length) lines.push("", "Style changes I previewed (make them real in the stylesheet or markup):", ...styleLines);
    const moveLines = moves.map((mv) => mv.kind === "resize"
      ? `- Resize \`${mv.selector}\` to ${[mv.width && `width ${mv.width}`, mv.height && `height ${mv.height}`].filter(Boolean).join(", ")}`
      : `- Move \`${mv.selector}\` ${mv.position} \`${mv.relativeTo}\` (same parent)`);
    if (moveLines.length) lines.push("", "Layout changes I made by dragging:", ...moveLines);
    lines.push("", "Keep everything else on the page unchanged. Use responsive units where it makes sense.");
    return lines.join("\n");
  };

  const ask = () => {
    if (!onAsk) return;
    onAsk(buildRequest());
    setComment("");
    setMode("browse");
  };

  const glass = {
    background: `linear-gradient(180deg, color-mix(in srgb, ${c.sidebar} 78%, transparent), color-mix(in srgb, ${c.card} 70%, transparent))`,
    backdropFilter: "blur(14px) saturate(130%)",
    WebkitBackdropFilter: "blur(14px) saturate(130%)",
  };

  if (!projectPath) {
    return (
      <div style={{ flex: 1, display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 8, color: c.faint, fontSize: 13, padding: 20, textAlign: "center" }}>
        <Globe size={28} color={c.faint} />
        <div>No website project for this conversation.</div>
        <div style={{ fontSize: 12 }}>Pick a site in the sidebar and start a chat from it — the site will show here.</div>
      </div>
    );
  }

  const width = DEVICES.find((d) => d.id === device)?.width;
  const src = url ? `${url.replace(/\/$/, "")}${path}${path.includes("?") ? "&" : "?"}_r=${nonce}` : null;
  const selEdits = sel ? edits[sel.selector] || {} : {};

  return (
    <div style={{ flex: 1, display: "flex", flexDirection: "column", minHeight: 0, position: "relative" }}>
      {/* toolbar */}
      <div style={{ ...glass, display: "flex", alignItems: "center", gap: 6, padding: "6px 8px", borderBottom: `1px solid ${c.borderSoft}`, flexShrink: 0, zIndex: 2, flexWrap: "wrap" }}>
        <Segmented c={c}>
          {MODES.map((m) => (
            <SegBtn key={m.id} c={c} on={mode === m.id} title={m.label} onClick={() => setMode(m.id)}><m.icon size={13} /></SegBtn>
          ))}
        </Segmented>
        <input
          value={path}
          onChange={(e) => setPath(e.target.value.startsWith("/") ? e.target.value : "/" + e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter") setNonce((n) => n + 1); }}
          spellCheck={false} title={projectPath}
          style={{ flex: 1, minWidth: 60, padding: "4px 8px", borderRadius: 7, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12, fontFamily: "ui-monospace, Menlo, monospace", outline: "none" }}
        />
        <Segmented c={c}>
          {DEVICES.map((d) => (
            <SegBtn key={d.id} c={c} on={d.id === device} title={d.label} onClick={() => setDevice(d.id)}><d.icon size={13} /></SegBtn>
          ))}
        </Segmented>
        <IconBtn c={c} title="Reload (drops unsaved visual edits)" onClick={() => setNonce((n) => n + 1)}><RefreshCw size={13} /></IconBtn>
        <IconBtn c={c} title="Open in your browser" onClick={() => url && api.preview.openExternal(url.replace(/\/$/, "") + path)}><ExternalLink size={13} /></IconBtn>
        <IconBtn c={c} title="Open the project folder" onClick={() => api.shell.openPath(projectPath)}><FolderOpen size={13} /></IconBtn>
      </div>

      {/* page */}
      <div style={{ flex: 1, minHeight: 0, overflow: "auto", background: `linear-gradient(180deg, ${c.paper}, ${c.sidebar})`, display: "flex", justifyContent: "center" }}>
        {error && <div style={{ margin: 20, color: c.errInk, fontSize: 13 }}>{error}</div>}
        {!error && !src && <div style={{ margin: 20, color: c.faint, fontSize: 13 }}>Starting preview…</div>}
        {src && (
          <iframe
            ref={frameRef}
            key={device}
            src={src}
            title={`Preview of ${projectName || "site"}`}
            style={{
              border: "none", background: "#fff", height: "100%",
              width: width ? `${width}px` : "100%", maxWidth: "100%",
              boxShadow: width ? "0 6px 30px -10px rgb(0 0 0 / .45)" : "none",
              margin: width ? "12px auto" : 0, borderRadius: width ? 10 : 0,
            }}
          />
        )}
      </div>

      {/* floating inspector */}
      {mode !== "browse" && (sel || hasChanges) && (
        <div style={{ ...glass, position: "absolute", left: 10, bottom: 10, width: "min(340px, calc(100% - 20px))", maxHeight: "70%", display: "flex", flexDirection: "column", borderRadius: 11, border: `1px solid ${c.border}`, boxShadow: "0 12px 34px -12px rgb(0 0 0 / .55)", zIndex: 4, overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 6, padding: "7px 9px", borderBottom: inspectorOpen ? `1px solid ${c.borderSoft}` : "none" }}>
            <button onClick={() => setInspectorOpen((v) => !v)} style={{ display: "flex", background: "none", border: "none", cursor: "pointer", color: c.faint, padding: 0 }}>
              <ChevronDown size={13} style={{ transform: inspectorOpen ? "none" : "rotate(-90deg)", transition: "transform .15s" }} />
            </button>
            <code style={{ flex: 1, minWidth: 0, fontSize: 11, color: c.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={sel?.selector}>
              {sel ? `<${sel.tag}>${sel.id ? "#" + sel.id : ""} ${sel.rect.width}×${sel.rect.height}` : "Changes"}
            </code>
            {sel && <IconBtn c={c} title="Select the parent element" onClick={() => toFrame({ type: "selectParent" })}><CornerLeftUp size={12} /></IconBtn>}
            <IconBtn c={c} title="Close" onClick={() => { setSel(null); toFrame({ type: "clear" }); }}><X size={12} /></IconBtn>
          </div>

          {inspectorOpen && (
            <div style={{ overflowY: "auto", padding: "8px 9px", display: "flex", flexDirection: "column", gap: 8 }}>
              {sel?.text && <div style={{ fontSize: 11, color: c.muted, lineHeight: 1.4 }}>“{sel.text.slice(0, 140)}”</div>}

              {sel && mode === "comment" && (
                <textarea autoFocus value={comment} onChange={(e) => setComment(e.target.value)} rows={3}
                  onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) ask(); }}
                  placeholder="What should change here? e.g. make this bigger and use the brand orange"
                  style={{ width: "100%", boxSizing: "border-box", resize: "vertical", padding: "6px 8px", borderRadius: 7, border: `1px solid ${c.accent}`, background: c.paper, color: c.ink, fontSize: 12, outline: "none" }} />
              )}

              {sel && mode === "select" && (
                <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 6 }}>
                  {STYLE_FIELDS.map(([prop, label]) => {
                    const current = selEdits[prop] ?? sel.styles[prop] ?? "";
                    const isColor = prop === "color" || prop === "backgroundColor";
                    const hex = isColor ? toHex(current) : null;
                    return (
                      <label key={prop} style={{ display: "flex", flexDirection: "column", gap: 2 }}>
                        <span style={{ fontSize: 9.5, fontWeight: 650, color: selEdits[prop] !== undefined ? c.accent : c.faint, textTransform: "uppercase", letterSpacing: 0.3 }}>{label}</span>
                        <div style={{ display: "flex", gap: 4 }}>
                          {isColor && hex && (
                            <input type="color" value={hex} onChange={(e) => setStyle(prop, e.target.value)}
                              style={{ width: 24, height: 24, padding: 0, border: `1px solid ${c.border}`, borderRadius: 5, background: "none", cursor: "pointer" }} />
                          )}
                          <input defaultValue={current} key={`${sel.selector}-${prop}-${current}`}
                            onKeyDown={(e) => { if (e.key === "Enter") setStyle(prop, e.target.value); }}
                            onBlur={(e) => { if (e.target.value !== String(current)) setStyle(prop, e.target.value); }}
                            style={{ flex: 1, minWidth: 0, padding: "3px 6px", borderRadius: 5, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 11, fontFamily: "ui-monospace, Menlo, monospace", outline: "none" }} />
                        </div>
                      </label>
                    );
                  })}
                </div>
              )}

              {sel && mode === "move" && (
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexWrap: "wrap" }}>
                  <span style={{ fontSize: 11, color: c.muted }}>Position {sel.index + 1} of {sel.siblings}</span>
                  <IconBtn c={c} title="Move earlier" onClick={() => toFrame({ type: "reorder", dir: -1 })}><ArrowUp size={12} /></IconBtn>
                  <IconBtn c={c} title="Move later" onClick={() => toFrame({ type: "reorder", dir: 1 })}><ArrowDown size={12} /></IconBtn>
                  <span style={{ fontSize: 10.5, color: c.faint, flexBasis: "100%" }}>Drag the white handles to resize, or drag the element onto a sibling to reorder.</span>
                </div>
              )}

              {hasChanges && (
                <div style={{ fontSize: 11, color: c.muted, borderTop: `1px solid ${c.borderSoft}`, paddingTop: 6 }}>
                  <div style={{ fontWeight: 650, marginBottom: 2 }}>Previewed changes</div>
                  {Object.entries(edits).map(([s, st]) => (
                    <div key={s} style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 10.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {s.split(" > ").pop()}: {Object.keys(st).join(", ")}
                    </div>
                  ))}
                  {moves.map((mv, i) => (
                    <div key={i} style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 10.5, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
                      {mv.kind === "resize" ? `resize ${mv.selector.split(" > ").pop()} → ${[mv.width, mv.height].filter(Boolean).join(" × ")}` : `move ${mv.selector.split(" > ").pop()} ${mv.position} ${mv.relativeTo.split(" > ").pop()}`}
                    </div>
                  ))}
                </div>
              )}

              <div style={{ display: "flex", gap: 6 }}>
                <button onClick={ask} disabled={!onAsk || (!hasChanges && !comment.trim())} className="halo-press"
                  title={onAsk ? "Send these changes to the model as an edit request" : "Open a chat for this site to send changes"}
                  style={{ flex: 1, display: "flex", alignItems: "center", justifyContent: "center", gap: 5, padding: "6px 8px", borderRadius: 7, border: "none", fontSize: 12, fontWeight: 600, cursor: "pointer",
                    background: (hasChanges || comment.trim()) ? c.accent : c.border, color: (hasChanges || comment.trim()) ? "#fff" : c.faint }}>
                  <Send size={12} /> Ask the model to apply
                </button>
                {hasChanges && (
                  <button onClick={discard} title="Discard previewed changes" className="halo-press"
                    style={{ display: "flex", alignItems: "center", gap: 4, padding: "6px 8px", borderRadius: 7, border: `1px solid ${c.border}`, background: c.paper, color: c.muted, fontSize: 12, cursor: "pointer" }}>
                    <RotateCcw size={12} /> Discard
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {mode !== "browse" && !sel && !hasChanges && (
        <div style={{ ...glass, position: "absolute", left: 10, bottom: 10, padding: "6px 10px", borderRadius: 8, border: `1px solid ${c.border}`, fontSize: 11.5, color: c.muted, zIndex: 3 }}>
          {MODES.find((m) => m.id === mode)?.label}
        </div>
      )}

      {lastChange && (
        <div style={{ ...glass, position: "absolute", top: 50, right: 10, padding: "5px 10px", borderRadius: 8, border: `1px solid ${c.border}`, fontSize: 11, color: c.muted, zIndex: 3 }}>
          Reloaded{lastChange.file ? ` — ${String(lastChange.file).split(/[\\/]/).pop()} changed` : ""}
        </div>
      )}
    </div>
  );
}

function Segmented({ c, children }) {
  return <div style={{ display: "flex", gap: 2, padding: 2, borderRadius: 8, border: `1px solid ${c.border}`, background: c.paper }}>{children}</div>;
}

function SegBtn({ c, on, title, onClick, children }) {
  return (
    <button onClick={onClick} title={title} aria-label={title}
      style={{ display: "flex", padding: 4, borderRadius: 6, border: "none", cursor: "pointer", background: on ? c.accent : "transparent", color: on ? "#fff" : c.muted }}>
      {children}
    </button>
  );
}

function IconBtn({ c, title, onClick, children }) {
  return (
    <button onClick={onClick} title={title} aria-label={title} className="halo-press"
      style={{ display: "flex", padding: 5, borderRadius: 7, border: `1px solid ${c.border}`, background: c.paper, color: c.muted, cursor: "pointer" }}>
      {children}
    </button>
  );
}
