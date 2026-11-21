import React, { useState, useEffect, useRef, useCallback } from "react";
import { X, ChevronDown, PictureInPicture2, Check, Plus, Minimize2, Square, Layers } from "lucide-react";
import {
  DropdownMenu, DropdownMenuTrigger, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { SURFACES } from "./SplitView.jsx";

const api = window.api;
const MIN = { w: 260, h: 140 };

const EDGES = ["n", "s", "e", "w", "ne", "nw", "se", "sw"];

/** A free-form desktop of overlapping, draggable, diagonal-resizable glass panels. */
export default function FloatingView({ c, renderChat, renderPreview, renderProjects, onPopOut }) {
  const ref = useRef(null);
  const [size, setSize] = useState({ w: 0, h: 0 });
  const [windows, setWindows] = useState([]);
  const [loaded, setLoaded] = useState(false);
  const drag = useRef(null);
  const zTop = useRef(10);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: e.contentRect.width, h: e.contentRect.height }));
    ro.observe(el);
    setSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, []);

  const defaults = useCallback((w, h) => {
    const W = Math.max(1100, w), H = Math.max(680, h);
    return [
      { id: "chat", surface: "chat", x: 14, y: 14, w: Math.round(W * 0.50), h: Math.round(H * 0.86), z: 1 },
      { id: "preview", surface: "preview", x: Math.round(W * 0.52), y: 14, w: Math.round(W * 0.46), h: Math.round(H * 0.48), z: 2 },
      { id: "logs", surface: "logs", x: Math.round(W * 0.52), y: Math.round(H * 0.52), w: Math.round(W * 0.46), h: Math.round(H * 0.42), z: 3 },
    ];
  }, []);

  useEffect(() => {
    (async () => {
      const s = await api.settings.get();
      const saved = s.paneFloating;
      setWindows(saved?.length ? saved : defaults(size.w || 1200, size.h || 760));
      setLoaded(true);
    })();
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (loaded && !windows.length && size.w) setWindows(defaults(size.w, size.h));
  }, [size, loaded, windows.length, defaults]);

  const persist = useCallback((next) => {
    setWindows(next);
    api.settings.set({ paneFloating: next });
  }, []);

  const bringToFront = (id) => {
    setWindows((ws) => ws.map((w) => (w.id === id ? { ...w, z: ++zTop.current } : w)));
  };

  const startDrag = (e, id, mode, edge) => {
    e.preventDefault();
    e.stopPropagation();
    const w = windows.find((x) => x.id === id);
    if (!w) return;
    bringToFront(id);
    drag.current = { id, mode, edge, sx: e.clientX, sy: e.clientY, rect: { ...w } };
    const move = (ev) => {
      const d = drag.current;
      if (!d) return;
      const dx = ev.clientX - d.sx, dy = ev.clientY - d.sy;
      setWindows((ws) => ws.map((win) => {
        if (win.id !== d.id) return win;
        if (d.mode === "move") return { ...win, x: win.x + dx, y: win.y + dy };
        let { x: rx, y: ry, w: rw, h: rh } = d.rect;
        if (d.edge.includes("e")) rw = Math.max(MIN.w, d.rect.w + dx);
        if (d.edge.includes("s")) rh = Math.max(MIN.h, d.rect.h + dy);
        if (d.edge.includes("w")) { rw = Math.max(MIN.w, d.rect.w - dx); rx = d.rect.x + (d.rect.w - rw); }
        if (d.edge.includes("n")) { rh = Math.max(MIN.h, d.rect.h - dy); ry = d.rect.y + (d.rect.h - rh); }
        return { ...win, x: rx, y: ry, w: rw, h: rh };
      }));
    };
    const up = () => {
      drag.current = null;
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      persist(windowsRef.current);
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  // Keep a live ref for the persist-on-release closure.
  const windowsRef = useRef(windows);
  useEffect(() => { windowsRef.current = windows; }, [windows]);

  const close = (id) => persist(windows.filter((w) => w.id !== id));
  const setSurface = (id, surface) => persist(windows.map((w) => (w.id === id ? { ...w, surface } : w)));
  const add = () => {
    const used = new Set(windows.map((w) => w.surface));
    const pick = ["models", "usage", "health", "perf", "bench", "projects"].find((s) => !used.has(s)) || "logs";
    const n = windows.length;
    persist([...windows, { id: `w${Date.now()}`, surface: pick, x: 60 + n * 28, y: 60 + n * 28, w: 420, h: 300, z: ++zTop.current }]);
  };

  const glass = {
    background: `linear-gradient(180deg, color-mix(in srgb, ${c.card} 78%, transparent), color-mix(in srgb, ${c.sidebar} 82%, transparent))`,
    backdropFilter: "blur(18px) saturate(140%)",
    WebkitBackdropFilter: "blur(18px) saturate(140%)",
    border: `1px solid ${c.border}`,
    boxShadow: "0 14px 40px -14px rgb(0 0 0 / .55)",
  };

  const renderSurface = (surface, win) => {
    if (surface === "chat") return renderChat?.();
    if (surface === "preview") return renderPreview?.();
    if (surface === "projects") return renderProjects?.();
    const Comp = SURFACES[surface]?.component;
    if (Comp) return <Comp />;
    return <div style={{ display: "flex", height: "100%", alignItems: "center", justifyContent: "center", color: c.faint, fontSize: 12 }}>Pick something to show</div>;
  };

  return (
    <div ref={ref} style={{ position: "relative", height: "100%", minHeight: 0, overflow: "hidden", background: `radial-gradient(1200px 700px at 15% -10%, color-mix(in srgb, ${c.primary} 9%, transparent), transparent 55%), ${c.paper}` }}>
      {loaded && (
        <div style={{ position: "absolute", inset: 0 }}>
          {windows.map((w) => {
            const label = SURFACES[w.surface]?.label || w.surface;
            return (
              <div key={w.id}
                onPointerDown={() => bringToFront(w.id)}
                style={{ ...glass, position: "absolute", left: w.x, top: w.y, width: w.w, height: w.h, zIndex: w.z, borderRadius: 12, display: "flex", flexDirection: "column", overflow: "hidden" }}>
                {/* title bar (drag) */}
                <div onPointerDown={(e) => startDrag(e, w.id, "move")}
                  style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 6px 5px 10px", borderBottom: `1px solid ${c.borderSoft}`, background: `linear-gradient(180deg, color-mix(in srgb, ${c.sidebar} 70%, transparent), transparent)`, cursor: "move", flexShrink: 0, touchAction: "none", userSelect: "none" }}>
                  <span style={{ flex: 1, minWidth: 0, fontSize: 12, fontWeight: 600, color: c.ink, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</span>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button title="Change what this panel shows" className="flex cursor-pointer items-center rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
                        <ChevronDown className="size-3.5" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="end" className="w-52">
                      {["Main", "Panels"].map((group) => (
                        <React.Fragment key={group}>
                          <DropdownMenuLabel>{group}</DropdownMenuLabel>
                          {Object.values(SURFACES).filter((s) => s.group === group).map((s) => (
                            <DropdownMenuItem key={s.id} onClick={() => setSurface(w.id, s.id)}>
                              {s.label}
                              {s.id === w.surface && <Check className="ml-auto size-3.5" />}
                            </DropdownMenuItem>
                          ))}
                          {group === "Main" && <DropdownMenuSeparator />}
                        </React.Fragment>
                      ))}
                    </DropdownMenuContent>
                  </DropdownMenu>
                  <button onClick={() => onPopOut?.(w.surface)} title="Open in its own window" className="cursor-pointer rounded p-1 text-muted-foreground hover:bg-accent hover:text-foreground">
                    <PictureInPicture2 className="size-3.5" />
                  </button>
                  <button onClick={() => close(w.id)} title="Close panel" className="cursor-pointer rounded p-1 text-faint hover:bg-accent hover:text-foreground">
                    <X className="size-3.5" />
                  </button>
                </div>
                {/* body */}
                <div style={{ flex: 1, minHeight: 0, display: "flex", flexDirection: "column" }}>
                  {renderSurface(w.surface, w)}
                </div>
                {/* resize handles */}
                {EDGES.map((edge) => (
                  <div key={edge}
                    onPointerDown={(e) => startDrag(e, w.id, "resize", edge)}
                    style={{
                      position: "absolute", zIndex: 6, touchAction: "none",
                      ...(edge === "e" ? { right: -3, top: 10, bottom: 10, width: 9, cursor: "ew-resize" }
                        : edge === "w" ? { left: -3, top: 10, bottom: 10, width: 9, cursor: "ew-resize" }
                        : edge === "n" ? { top: -3, left: 10, right: 10, height: 9, cursor: "ns-resize" }
                        : edge === "s" ? { bottom: -3, left: 10, right: 10, height: 9, cursor: "ns-resize" }
                        : edge === "se" ? { right: -3, bottom: -3, width: 16, height: 16, cursor: "se-resize" }
                        : edge === "sw" ? { left: -3, bottom: -3, width: 16, height: 16, cursor: "sw-resize" }
                        : edge === "ne" ? { right: -3, top: -3, width: 16, height: 16, cursor: "ne-resize" }
                        : { left: -3, top: -3, width: 16, height: 16, cursor: "nw-resize" }),
                    }}
                  />
                ))}
              </div>
            );
          })}

          <button onClick={add}
            style={{ position: "absolute", right: 14, bottom: 14, zIndex: 50, display: "flex", alignItems: "center", gap: 6, padding: "7px 12px", borderRadius: 9, border: `1px solid ${c.border}`, background: c.accent, color: "#fff", fontSize: 12.5, fontWeight: 600, cursor: "pointer", boxShadow: "0 8px 22px -8px rgb(0 0 0 / .5)" }}>
            <Plus size={14} /> Add panel
          </button>
        </div>
      )}
    </div>
  );
}
