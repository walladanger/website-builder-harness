import React, { useState, useEffect, useRef } from "react";
import { Sparkles, X, Send, Square, LoaderCircle } from "lucide-react";
import Markdown from "./Markdown.jsx";

const api = window.api;

/**
 * Copilot — a floating quick-assist overlay. Ask the selected model a short
 * question from anywhere in the app; the answer streams inline. Reuses the
 * same model as the main chat, so it inherits whatever you picked there.
 */
export default function Copilot({ c, target }) {
  const [open, setOpen] = useState(false);
  const [messages, setMessages] = useState([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [reqId, setReqId] = useState(null);
  const scrollRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    const offDelta = api.chat.onDelta(({ requestId, piece }) => {
      if (requestId !== reqId) return;
      setMessages((prev) => {
        const msgs = [...prev];
        const last = msgs[msgs.length - 1];
        if (last && last.role === "assistant") msgs[msgs.length - 1] = { ...last, content: last.content + piece };
        return msgs;
      });
    });
    return offDelta;
  }, [reqId]);

  useEffect(() => {
    if (scrollRef.current) scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
  }, [messages, busy]);

  useEffect(() => {
    if (open) setTimeout(() => inputRef.current?.focus(), 30);
  }, [open]);

  const send = async () => {
    const text = input.trim();
    if (!text || busy || !target) return;
    setMessages((p) => [...p, { role: "user", content: text }, { role: "assistant", content: "" }]);
    setInput("");
    setBusy(true);
    const rid = "copilot-" + Math.random().toString(36).slice(2, 10);
    setReqId(rid);
    const res = await api.chat.send({
      requestId: rid,
      target: { provider: target.provider, id: target.id, baseUrl: target.baseUrl },
      messages: [...messages.map((m) => ({ role: m.role, content: m.content })), { role: "user", content: text }],
      useTools: false,
    });
    setBusy(false);
    setReqId(null);
    if (!res.ok) {
      setMessages((prev) => prev.map((m, i) => (i === prev.length - 1 ? { ...m, content: res.error ? `**Error:** ${res.error}` : m.content } : m)));
    }
  };

  const glass = {
    background: `linear-gradient(180deg, color-mix(in srgb, ${c.card} 82%, transparent), color-mix(in srgb, ${c.sidebar} 86%, transparent))`,
    backdropFilter: "blur(18px) saturate(140%)",
    WebkitBackdropFilter: "blur(18px) saturate(140%)",
    border: `1px solid ${c.border}`,
    boxShadow: "0 16px 44px -16px rgb(0 0 0 / .6)",
  };

  return (
    <>
      {/* launcher */}
      {!open && (
        <button onClick={() => setOpen(true)} title="Copilot — ask a quick question"
          style={{ position: "fixed", right: 18, bottom: 18, zIndex: 1000, display: "flex", alignItems: "center", gap: 7, padding: "10px 14px", borderRadius: 999, border: `1px solid ${c.border}`, background: c.accent, color: "#fff", fontSize: 13, fontWeight: 600, cursor: "pointer", boxShadow: "0 10px 28px -8px rgb(0 0 0 / .55)" }}>
          <Sparkles size={15} /> Copilot
        </button>
      )}

      {/* panel */}
      {open && (
        <div style={{ ...glass, position: "fixed", right: 18, bottom: 18, zIndex: 1000, width: "min(400px, calc(100vw - 36px))", height: "min(520px, calc(100vh - 36px))", borderRadius: 14, display: "flex", flexDirection: "column", overflow: "hidden" }}>
          <div style={{ display: "flex", alignItems: "center", gap: 7, padding: "9px 12px", borderBottom: `1px solid ${c.borderSoft}` }}>
            <Sparkles size={15} color={c.accent} />
            <span style={{ fontSize: 13, fontWeight: 600, color: c.ink }}>Copilot</span>
            <span style={{ fontSize: 11, color: c.faint }}>{target ? target.name : "no model"}</span>
            <div style={{ flex: 1 }} />
            <button onClick={() => setOpen(false)} title="Close" style={{ display: "flex", background: "none", border: "none", cursor: "pointer", color: c.faint, padding: 3 }}>
              <X size={15} />
            </button>
          </div>

          <div ref={scrollRef} style={{ flex: 1, overflowY: "auto", padding: "12px 14px", display: "flex", flexDirection: "column", gap: 10 }}>
            {messages.length === 0 && (
              <div style={{ margin: "auto", textAlign: "center", color: c.faint, fontSize: 12.5, lineHeight: 1.5 }}>
                Ask a quick question about the site, your code,<br />or anything — it answers inline.
              </div>
            )}
            {messages.map((m, i) => (
              <div key={i} style={{ alignSelf: m.role === "user" ? "flex-end" : "flex-start", maxWidth: "88%", padding: "8px 12px", borderRadius: m.role === "user" ? "14px 14px 4px 14px" : "12px", background: m.role === "user" ? c.userBubble : c.card, color: m.role === "user" ? c.userInk : c.ink, fontSize: 13, lineHeight: 1.5 }}>
                {m.role === "assistant" && m.content ? <Markdown text={m.content} c={c} />
                  : m.role === "assistant" && busy ? <span style={{ display: "inline-flex", gap: 4 }}><LoaderCircle size={13} className="spin" /> thinking…</span>
                  : <span style={{ whiteSpace: "pre-wrap" }}>{m.content}</span>}
              </div>
            ))}
          </div>

          <div style={{ padding: "10px 12px", borderTop: `1px solid ${c.borderSoft}` }}>
            <div style={{ display: "flex", alignItems: "flex-end", gap: 8, border: `1px solid ${c.border}`, borderRadius: 12, padding: "6px 8px", background: c.paper }}>
              <textarea ref={inputRef} value={input} onChange={(e) => setInput(e.target.value)} rows={1}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); send(); } }}
                placeholder={target ? "Ask Copilot…" : "Pick a model first"}
                style={{ flex: 1, border: "none", outline: "none", background: "transparent", color: c.ink, fontSize: 13, resize: "none", maxHeight: 120, lineHeight: 1.4, fontFamily: "inherit" }} />
              {busy ? (
                <button onClick={() => api.chat.stop(reqId)} title="Stop" style={{ display: "flex", background: "none", border: "none", cursor: "pointer", color: c.muted, padding: 4 }}>
                  <Square size={15} fill="currentColor" />
                </button>
              ) : (
                <button onClick={send} disabled={!input.trim() || !target} title="Send"
                  style={{ display: "flex", padding: 5, borderRadius: 8, border: "none", cursor: "pointer", background: (input.trim() && target) ? c.accent : c.border, color: (input.trim() && target) ? "#fff" : c.faint }}>
                  <Send size={14} />
                </button>
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
