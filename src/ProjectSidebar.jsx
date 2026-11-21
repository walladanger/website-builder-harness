import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  Folder, FolderOpen, ChevronRight, Plus, RefreshCw, MessageSquare, FileCode2, Brain, Activity,
  Search, X, Settings, Trash2, Rocket, Globe, FileText, Save,
} from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Confirm } from "@/components/ui/confirm";
import UpdateStream from "./UpdateStream.jsx";
import DeployPanel from "./DeployPanel.jsx";

const api = window.api;
const MIN_W = 210, MAX_W = 560;

/**
 * Left sidebar: website projects, each expandable into its conversations,
 * files, memory and brief, update stream and deploy controls. Chats not tied
 * to a project are listed underneath. Resizable by dragging the right edge.
 */
export default function ProjectSidebar({
  c, chats, activeChat, onOpenChat, onNewChat, onDeleteChat, onOpenSettings, toolCount,
  width, onWidth, query, setQuery, searchRef,
}) {
  const [root, setRoot] = useState("");
  const [projects, setProjects] = useState([]);
  const [open, setOpen] = useState({});
  const [loading, setLoading] = useState(false);
  const dragging = useRef(false);

  const load = useCallback(async (dir) => {
    setLoading(true);
    try { setProjects((await api.projects.list(dir)) || []); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    (async () => {
      const s = await api.settings.get();
      const dir = s.projectRoot || "D:\\Sites";
      setRoot(dir);
      await load(dir);
    })();
  }, [load]);

  // Expand the project the active conversation belongs to.
  useEffect(() => {
    if (activeChat?.projectPath) setOpen((o) => (o[activeChat.projectPath] ? o : { ...o, [activeChat.projectPath]: true }));
  }, [activeChat?.projectPath]);

  const pickRoot = async () => {
    const r = await api.projects.pickRoot();
    if (r.ok) { setRoot(r.dir); setProjects(r.projects || []); }
  };

  const createFolder = async () => {
    const name = window.prompt("New site folder name:");
    if (!name) return;
    const r = await api.projects.createFolder(root, name.trim());
    if (!r.ok) { toast.error(r.error); return; }
    await api.projects.initSite(r.path);
    await load(root);
    setOpen((o) => ({ ...o, [r.path]: true }));
  };

  /* resize by dragging the right edge */
  const onDown = (e) => {
    e.preventDefault();
    dragging.current = true;
    const startX = e.clientX, startW = width;
    const move = (ev) => { if (dragging.current) onWidth(Math.min(MAX_W, Math.max(MIN_W, startW + ev.clientX - startX)), false); };
    const up = (ev) => {
      dragging.current = false;
      window.removeEventListener("mousemove", move);
      window.removeEventListener("mouseup", up);
      onWidth(Math.min(MAX_W, Math.max(MIN_W, startW + ev.clientX - startX)), true);
    };
    window.addEventListener("mousemove", move);
    window.addEventListener("mouseup", up);
  };

  const q = query.trim().toLowerCase();
  const matches = (ch) => !q || ch.title.toLowerCase().includes(q) || ch.messages.some((m) => (m.content || "").toLowerCase().includes(q));
  const projectPaths = new Set(projects.map((p) => p.path.toLowerCase()));
  const looseChats = chats.filter((ch) => (!ch.projectPath || !projectPaths.has(ch.projectPath.toLowerCase())) && matches(ch));

  const glass = {
    background: `linear-gradient(180deg, ${c.sidebar}, color-mix(in srgb, ${c.sidebar} 82%, ${c.paper}))`,
  };

  return (
    <div data-region="Project sidebar" style={{ ...glass, width, flexShrink: 0, display: "flex", flexDirection: "column", borderRight: `1px solid ${c.border}`, position: "relative", minHeight: 0 }}>
      {/* header */}
      <div style={{ padding: "10px 10px 6px", display: "flex", flexDirection: "column", gap: 7 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 6 }}>
          <span style={{ fontSize: 11, fontWeight: 700, letterSpacing: 0.6, textTransform: "uppercase", color: c.faint, flex: 1 }}>Projects</span>
          <SmallBtn c={c} title="Refresh" onClick={() => load(root)}><RefreshCw size={12} className={loading ? "spin" : ""} /></SmallBtn>
          <SmallBtn c={c} title="New site folder" onClick={createFolder}><Plus size={12} /></SmallBtn>
        </div>
        <button onClick={pickRoot} title="Change the folder that holds your sites"
          style={{ textAlign: "left", fontSize: 10.5, color: c.faint, background: "none", border: "none", padding: 0, cursor: "pointer", fontFamily: "ui-monospace, Menlo, monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {root || "Choose a sites folder…"}
        </button>
        <div style={{ display: "flex", alignItems: "center", gap: 6, background: c.paper, border: `1px solid ${c.border}`, borderRadius: 8, padding: "5px 8px" }}>
          <Search size={12} color={c.faint} />
          <input ref={searchRef} value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search chats…"
            style={{ flex: 1, minWidth: 0, border: "none", outline: "none", background: "transparent", fontSize: 12, color: c.ink }} />
          {query && <button onClick={() => setQuery("")} style={{ background: "none", border: "none", cursor: "pointer", color: c.faint, display: "flex", padding: 0 }}><X size={12} /></button>}
        </div>
      </div>

      {/* scrolling body */}
      <div style={{ flex: 1, overflowY: "auto", padding: "2px 6px 8px" }}>
        {projects.length === 0 && !loading && (
          <div style={{ fontSize: 11.5, color: c.faint, padding: "8px 6px", lineHeight: 1.5 }}>
            No sites found in this folder. Click the folder path above to choose where your sites live, or + to create one.
          </div>
        )}

        {projects.map((p) => (
          <ProjectNode key={p.path} c={c} project={p} expanded={Boolean(open[p.path])}
            onToggle={() => setOpen((o) => ({ ...o, [p.path]: !o[p.path] }))}
            chats={chats.filter((ch) => ch.projectPath && ch.projectPath.toLowerCase() === p.path.toLowerCase() && matches(ch))}
            activeId={activeChat?.id} onOpenChat={onOpenChat} onNewChat={() => onNewChat({ path: p.path, name: p.name })}
            onDeleteChat={onDeleteChat} />
        ))}

        <Section c={c} icon={MessageSquare} title="Other chats" count={looseChats.length} defaultOpen
          action={<SmallBtn c={c} title="New chat (not tied to a site)" onClick={() => onNewChat(null)}><Plus size={12} /></SmallBtn>}>
          {looseChats.length === 0 && <Empty c={c}>{q ? "No matches." : "None."}</Empty>}
          {looseChats.map((ch) => (
            <ChatRow key={ch.id} c={c} chat={ch} active={ch.id === activeChat?.id} onOpen={() => onOpenChat(ch.id)} onDelete={() => onDeleteChat(ch.id)} />
          ))}
        </Section>
      </div>

      <button onClick={onOpenSettings}
        style={{ display: "flex", alignItems: "center", gap: 8, padding: "10px 12px", background: "transparent", border: "none", borderTop: `1px solid ${c.border}`, cursor: "pointer", color: c.muted, fontSize: 12.5, fontWeight: 550 }}>
        <Settings size={14} /> Settings
        {toolCount > 0 && <span style={{ marginLeft: "auto", fontSize: 10.5, color: c.accent }}>{toolCount} tools</span>}
      </button>

      {/* resize handle */}
      <div onMouseDown={onDown} title="Drag to resize"
        style={{ position: "absolute", top: 0, right: -3, width: 6, height: "100%", cursor: "col-resize", zIndex: 5 }} />
    </div>
  );
}

function ProjectNode({ c, project, expanded, onToggle, chats, activeId, onOpenChat, onNewChat, onDeleteChat }) {
  const Icon = expanded ? FolderOpen : Folder;
  return (
    <div style={{ marginBottom: 2 }}>
      <button onClick={onToggle}
        style={{ width: "100%", display: "flex", alignItems: "center", gap: 6, padding: "6px 6px", borderRadius: 7, border: "none", cursor: "pointer", textAlign: "left",
          background: expanded ? `linear-gradient(180deg, ${c.card}, color-mix(in srgb, ${c.card} 70%, transparent))` : "transparent", color: c.ink }}>
        <ChevronRight size={12} color={c.faint} style={{ transform: expanded ? "rotate(90deg)" : "none", transition: "transform .15s", flexShrink: 0 }} />
        <Icon size={14} color={expanded ? c.accent : c.muted} style={{ flexShrink: 0 }} />
        <span style={{ flex: 1, minWidth: 0, fontSize: 13, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{project.name}</span>
        {chats.length > 0 && <span style={{ fontSize: 10, color: c.faint }}>{chats.length}</span>}
      </button>

      {expanded && (
        <div style={{ marginLeft: 12, paddingLeft: 6, borderLeft: `1px solid ${c.borderSoft}` }}>
          <Section c={c} icon={MessageSquare} title="Conversations" count={chats.length} defaultOpen
            action={<SmallBtn c={c} title="New chat for this site" onClick={onNewChat}><Plus size={12} /></SmallBtn>}>
            {chats.length === 0 && <Empty c={c}>No chats yet — press + to start one.</Empty>}
            {chats.map((ch) => (
              <ChatRow key={ch.id} c={c} chat={ch} active={ch.id === activeId} onOpen={() => onOpenChat(ch.id)} onDelete={() => onDeleteChat(ch.id)} />
            ))}
          </Section>

          <Section c={c} icon={FileCode2} title="Files">
            <FileList c={c} project={project} />
          </Section>

          <Section c={c} icon={Brain} title="Memory & brief">
            <SiteText c={c} projectPath={project.path} file="memory" label="Memory" />
            <SiteText c={c} projectPath={project.path} file="brief" label="Brief" />
          </Section>

          <Section c={c} icon={Activity} title="Updates">
            <div style={{ maxHeight: 320, overflowY: "auto" }}>
              <UpdateStream projectPath={project.path} c={c} compact limit={40} />
            </div>
          </Section>

          <Section c={c} icon={Rocket} title="Deploy">
            <DeployPanel c={c} project={project} />
          </Section>
        </div>
      )}
    </div>
  );
}

function FileList({ c, project }) {
  const [files, setFiles] = useState(null);
  const [filter, setFilter] = useState("");
  useEffect(() => {
    api.projects.listFiles(project.path).then((r) => setFiles(r.files || []));
  }, [project.path]);

  const webRel = project.webRoot && project.webRoot.toLowerCase() !== project.path.toLowerCase()
    ? project.webRoot.slice(project.path.length + 1).split("\\").join("/") + "/"
    : "";

  const openFile = (f) => {
    // A page in the web root opens in the preview; anything else in the
    // system's default editor.
    if (/\.html?$/i.test(f) && f.startsWith(webRel)) {
      window.dispatchEvent(new CustomEvent("cdc:preview-path", { detail: { projectPath: project.path, path: "/" + f.slice(webRel.length) } }));
    } else {
      api.shell.openPath(project.path + "\\" + f.split("/").join("\\"));
    }
  };

  if (!files) return <Empty c={c}>Loading…</Empty>;
  const shown = files.filter((f) => !filter || f.toLowerCase().includes(filter.toLowerCase())).slice(0, 200);
  return (
    <div>
      <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder={`Filter ${files.length} files…`}
        style={{ width: "100%", boxSizing: "border-box", margin: "2px 0 4px", padding: "4px 7px", borderRadius: 6, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 11.5, outline: "none" }} />
      <div style={{ maxHeight: 240, overflowY: "auto" }}>
        {shown.map((f) => {
          const page = /\.html?$/i.test(f) && f.startsWith(webRel);
          return (
            <button key={f} onClick={() => openFile(f)} title={page ? "Show in preview" : "Open in your editor"}
              style={{ width: "100%", display: "flex", alignItems: "center", gap: 5, padding: "3px 4px", border: "none", borderRadius: 5, background: "transparent", cursor: "pointer", textAlign: "left", color: c.muted }}
              className="hover:bg-accent/50">
              {page ? <Globe size={11} color={c.accent} style={{ flexShrink: 0 }} /> : <FileText size={11} style={{ flexShrink: 0 }} />}
              <span style={{ fontSize: 11, fontFamily: "ui-monospace, Menlo, monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{f}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

function SiteText({ c, projectPath, file, label }) {
  const [value, setValue] = useState(null);
  const [dirty, setDirty] = useState(false);
  useEffect(() => {
    (async () => {
      await api.projects.initSite(projectPath);
      const r = file === "memory" ? await api.projects.readMemory(projectPath) : await api.projects.readBrief(projectPath);
      setValue(r.content || "");
      setDirty(false);
    })();
  }, [projectPath, file]);

  const save = async () => {
    if (file === "memory") await api.projects.writeMemory(projectPath, value);
    else await api.projects.writeBrief(projectPath, value);
    setDirty(false);
    toast.success(`${label} saved`);
  };

  if (value === null) return null;
  return (
    <div style={{ marginBottom: 6 }}>
      <div style={{ display: "flex", alignItems: "center", marginBottom: 2 }}>
        <span style={{ fontSize: 10.5, fontWeight: 650, color: c.muted, flex: 1 }}>{label}</span>
        {dirty && <SmallBtn c={c} title={`Save ${label.toLowerCase()}`} onClick={save}><Save size={11} /></SmallBtn>}
      </div>
      <textarea value={value} onChange={(e) => { setValue(e.target.value); setDirty(true); }} rows={4}
        onKeyDown={(e) => { if ((e.ctrlKey || e.metaKey) && e.key === "s") { e.preventDefault(); save(); } }}
        style={{ width: "100%", boxSizing: "border-box", resize: "vertical", padding: "5px 7px", borderRadius: 6, border: `1px solid ${dirty ? c.accent : c.border}`, background: c.paper, color: c.ink, fontSize: 11.5, lineHeight: 1.45, fontFamily: "ui-monospace, Menlo, monospace", outline: "none" }} />
    </div>
  );
}

function Section({ c, icon: Icon, title, count, defaultOpen = false, action, children }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div style={{ marginTop: 2 }}>
      <div style={{ display: "flex", alignItems: "center" }}>
        <button onClick={() => setOpen((v) => !v)}
          style={{ flex: 1, display: "flex", alignItems: "center", gap: 5, padding: "4px 4px", border: "none", background: "none", cursor: "pointer", color: c.muted, textAlign: "left" }}>
          <ChevronRight size={11} color={c.faint} style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform .15s" }} />
          <Icon size={12} />
          <span style={{ fontSize: 11.5, fontWeight: 600 }}>{title}</span>
          {count > 0 && <span style={{ fontSize: 10, color: c.faint }}>{count}</span>}
        </button>
        {action}
      </div>
      {open && <div style={{ padding: "1px 0 6px 4px" }}>{children}</div>}
    </div>
  );
}

function ChatRow({ c, chat, active, onOpen, onDelete }) {
  return (
    <div onClick={onOpen} className="halo-press group"
      style={{ display: "flex", alignItems: "center", gap: 6, padding: "5px 6px", borderRadius: 6, cursor: "pointer", background: active ? c.paper : "transparent" }}>
      <MessageSquare size={12} color={active ? c.accent : c.faint} style={{ flexShrink: 0 }} />
      <span style={{ flex: 1, minWidth: 0, fontSize: 12, color: active ? c.ink : c.muted, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{chat.title}</span>
      <Confirm title={`Delete "${chat.title}"?`} description="This conversation will be permanently removed." onConfirm={onDelete}>
        <button onClick={(e) => e.stopPropagation()} aria-label={`Delete ${chat.title}`}
          className="opacity-0 group-hover:opacity-100"
          style={{ background: "none", border: "none", cursor: "pointer", color: c.faint, display: "flex", padding: 1 }}>
          <Trash2 size={11} />
        </button>
      </Confirm>
    </div>
  );
}

function SmallBtn({ c, title, onClick, children }) {
  return (
    <button onClick={(e) => { e.stopPropagation(); onClick(); }} title={title} aria-label={title} className="halo-press"
      style={{ display: "flex", alignItems: "center", padding: 4, borderRadius: 6, border: "none", background: "transparent", color: c.muted, cursor: "pointer" }}>
      {children}
    </button>
  );
}

function Empty({ c, children }) {
  return <div style={{ fontSize: 11, color: c.faint, padding: "3px 4px" }}>{children}</div>;
}
