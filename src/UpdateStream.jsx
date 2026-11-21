import React, { useState, useEffect, useCallback } from "react";
import { Undo2, Redo2, Bot, User, Rocket, FileCode2, Plus } from "lucide-react";
import { toast } from "@/components/ui/sonner";

const api = window.api;

const KIND_COLOR = {
  code: "#5B8DEF", create: "#4FA36B", undo: "#B0A08A", design: "#C77DDB",
  content: "#D9A441", deploy: "#D97757", fix: "#E06C5B", commit: "#7FA6C7", rollback: "#E06C5B",
};

const timeOf = (at) => {
  const d = new Date(at);
  const today = new Date().toDateString() === d.toDateString();
  return today
    ? d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })
    : d.toLocaleDateString([], { month: "short", day: "numeric" }) + " " + d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
};

/**
 * The site's update stream: every change, newest first, with one-click undo
 * for anything that touched a file. Refreshes live when the model edits.
 */
export default function UpdateStream({ projectPath, c, compact = false, limit = 200 }) {
  const [updates, setUpdates] = useState([]);
  const [busy, setBusy] = useState(null);
  const [note, setNote] = useState("");

  const load = useCallback(async () => {
    if (!projectPath) return;
    const r = await api.projects.readUpdates(projectPath);
    setUpdates((r.updates || []).slice(-limit).reverse());
  }, [projectPath, limit]);

  useEffect(() => { load(); }, [load]);
  useEffect(() => api.projects.onUpdated((d) => {
    if (d?.projectPath && projectPath && d.projectPath.toLowerCase() === projectPath.toLowerCase()) load();
  }), [projectPath, load]);

  const undone = new Set(updates.filter((u) => u.undoes).map((u) => u.undoes));

  const undo = async (u) => {
    setBusy(u.at);
    const r = await api.projects.undoUpdate(projectPath, u.at);
    setBusy(null);
    if (r.ok) toast.success(u.kind === "undo" ? `Redid change to ${r.file}` : `Undid change to ${r.file}`);
    else toast.error(r.error);
  };

  const add = async () => {
    if (!note.trim()) return;
    await api.projects.appendUpdate(projectPath, { kind: "content", actor: "you", intent: note.trim() });
    setNote("");
  };

  if (!projectPath) return null;

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: compact ? 2 : 4 }}>
      {!compact && (
        <div style={{ display: "flex", gap: 6, marginBottom: 4 }}>
          <input value={note} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()}
            placeholder="Add a note to the stream…"
            style={{ flex: 1, padding: "5px 8px", borderRadius: 7, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 12, outline: "none" }} />
          <button onClick={add} disabled={!note.trim()} className="halo-press" title="Add note"
            style={{ display: "flex", alignItems: "center", padding: "4px 8px", borderRadius: 7, border: `1px solid ${c.border}`, background: c.card, color: c.muted, cursor: "pointer" }}>
            <Plus size={13} />
          </button>
        </div>
      )}

      {updates.length === 0 && (
        <div style={{ fontSize: 11.5, color: c.faint, padding: "6px 2px" }}>No changes yet. Edits made here or by the model will appear in this list.</div>
      )}

      {updates.map((u) => {
        const canUndo = u.file && (u.snapshot || u.kind === "create") && !undone.has(u.at);
        const Actor = u.actor === "agent" ? Bot : u.kind === "deploy" ? Rocket : User;
        const color = KIND_COLOR[u.kind] || c.faint;
        return (
          <div key={u.at} style={{ display: "flex", alignItems: "flex-start", gap: 7, padding: compact ? "4px 4px" : "6px 6px", borderRadius: 7, opacity: undone.has(u.at) ? 0.5 : 1 }}
            className="hover:bg-accent/40">
            <Actor size={12} color={c.faint} style={{ marginTop: 2, flexShrink: 0 }} />
            <div style={{ flex: 1, minWidth: 0 }}>
              <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.4, color }}>{u.kind}</span>
                <span style={{ fontSize: 10, color: c.faint }}>{timeOf(u.at)}</span>
              </div>
              <div style={{ fontSize: 12, color: c.ink, lineHeight: 1.35, overflow: "hidden", textOverflow: "ellipsis", textDecoration: undone.has(u.at) ? "line-through" : "none" }}>
                {u.intent || u.note || u.kind}
              </div>
              {u.file && (
                <div style={{ display: "flex", alignItems: "center", gap: 4, fontSize: 10.5, color: c.faint, fontFamily: "ui-monospace, Menlo, monospace", overflow: "hidden", whiteSpace: "nowrap", textOverflow: "ellipsis" }}>
                  <FileCode2 size={10} /> {u.file}
                </div>
              )}
              {u.url && <div style={{ fontSize: 10.5, color: c.accent }}>{u.url}</div>}
            </div>
            {canUndo && (
              <button onClick={() => undo(u)} disabled={busy === u.at} title={u.kind === "undo" ? "Redo this change" : "Undo this change"}
                className="halo-press"
                style={{ display: "flex", alignItems: "center", gap: 3, padding: "3px 6px", borderRadius: 6, border: `1px solid ${c.border}`, background: c.card, color: c.muted, fontSize: 10.5, cursor: "pointer", flexShrink: 0 }}>
                {u.kind === "undo" ? <Redo2 size={11} /> : <Undo2 size={11} />} {u.kind === "undo" ? "Redo" : "Undo"}
              </button>
            )}
          </div>
        );
      })}
    </div>
  );
}
