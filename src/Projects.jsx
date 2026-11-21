import React, { useState, useEffect, useCallback } from "react";
import {
  FolderGit2, Plus, Trash2, Pencil, MessageSquare, FileText,
  ArrowLeft, Check, X, Sparkles, RefreshCw, Folder, Code, Activity,
  Database, LayoutList, ChevronRight, ExternalLink, Terminal,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Badge } from "@/components/ui/badge";
import { toast } from "@/components/ui/sonner";
import UpdateStream from "./UpdateStream.jsx";

const api = window.api;
const uid = () => Math.random().toString(36).slice(2, 10);

export default function Projects({ chats, onOpenChat, onNewChatInProject, onBack, c }) {
  const [root, setRoot] = useState("");
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(false);
  const [selected, setSelected] = useState(null);
  const [siteData, setSiteData] = useState(null);
  const [editing, setEditing] = useState(false);
  const [editContent, setEditContent] = useState("");

  const loadProjects = useCallback(async (dir) => {
    setLoading(true);
    try {
      const res = await api.projects.list(dir);
      setProjects(res || []);
    } catch (e) {
      toast.error(`Could not scan projects: ${e.message}`);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    (async () => {
      const s = await api.settings.get();
      const dir = s.projectRoot || "D:\\Sites";
      setRoot(dir);
      await loadProjects(dir);
    })();
  }, [loadProjects]);

  const pickRoot = async () => {
    const res = await api.projects.pickRoot();
    if (res.ok) {
      setRoot(res.dir);
      setProjects(res.projects || []);
      toast.success(`Project root: ${res.dir}`);
    }
  };

  const create = async () => {
    const name = prompt("Project folder name:");
    if (!name || !root) return;
    const res = await api.projects.createFolder(root, name);
    if (!res.ok) { toast.error(res.error); return; }
    await loadProjects(root);
    setSelected(res.path);
    await openSite(res.path);
    toast.success(`Created ${name}`);
  };

  const openSite = async (projectPath) => {
    setSelected(projectPath);
    try {
      const data = await api.projects.initSite(projectPath);
      setSiteData(data);
    } catch (e) {
      toast.error(`Could not open project: ${e.message}`);
    }
  };

  const saveSiteFile = async (file, content) => {
    if (!selected) return;
    try {
      if (file === "memory.md") {
        await api.projects.writeMemory(selected, content);
      } else if (file === "assets.json") {
        try { JSON.parse(content); } catch { toast.error("assets.json is not valid JSON."); return; }
        await api.projects.writeAssets(selected, JSON.parse(content));
      } else if (file === "brief.md") {
        await api.projects.writeBrief(selected, content);
      }
      await openSite(selected);
      toast.success(`${file} saved`);
    } catch (e) {
      toast.error(e.message);
    }
  };

  const appendUpdate = async (kind, intent) => {
    if (!selected) return;
    if (!intent.trim()) return;
    try {
      await api.projects.appendUpdate(selected, { kind, intent, actor: "you" });
      await openSite(selected);
      toast.success("Update recorded");
    } catch (e) {
      toast.error(e.message);
    }
  };

  const project = projects.find((p) => p.path === selected);

  if (loading) {
    return <div className="flex h-full items-center justify-center text-faint">Loading…</div>;
  }

  if (selected && siteData) {
    const projectChats = chats.filter((ch) => (ch.projectPath || "") === selected);

    return (
      <div className="h-full overflow-auto">
        <div className="mx-auto max-w-3xl p-6">
          <button onClick={() => setSelected(null)}
            className="mb-4 flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
            <ArrowLeft className="size-3.5" /> All projects
          </button>

          <div className="mb-5 flex items-start gap-3">
            <div className="mt-1 size-3 shrink-0 rounded-full" style={{ background: "#D97757" }} />
            <div className="min-w-0 flex-1">
              <h1 className="cursor-text text-2xl font-semibold tracking-tight" onClick={() => setEditing(true)}>
                {project?.name || "Project"}
              </h1>
              <p className="mt-1 text-xs text-muted-foreground">
                {projectChats.length} conversation{projectChats.length === 1 ? "" : "s"} ·
                stack: {project?.stack || "static"} ·
                {new Date(project?.updatedAt || 0).toLocaleDateString()}
              </p>
            </div>
            <Button variant="ghost" size="icon-sm" onClick={() => setEditing(true)} aria-label="Rename">
              <Pencil />
            </Button>
            <Button variant="ghost" size="icon-sm" onClick={() => api.shell.openPath(selected)} aria-label="Open in explorer">
              <ExternalLink size={14} />
            </Button>
          </div>

          <div className="space-y-2">
            <ProjectPanel
              title="Memory"
              icon={Database}
              hint="Decisions, gotchas, preferences — read by the agent on every turn."
              value={siteData.memory || ""}
              onSave={(c) => saveSiteFile("memory.md", c)}
              placeholder="# Project memory\n\nDecisions, gotchas, preferences…"
            />
            <ProjectPanel
              title="Brief"
              icon={FileText}
              hint="What this site is for, who it’s for, what good looks like."
              value={siteData.brief || ""}
              onSave={(c) => saveSiteFile("brief.md", c)}
              placeholder="# Brief\n\nWhat this site is for…"
            />
            <ProjectPanel
              title="Assets"
              icon={LayoutList}
              hint="Local asset library: logos, images, fonts the agent can reference."
              value={typeof siteData.assets === "string" ? siteData.assets : JSON.stringify(siteData.assets, null, 2)}
              onSave={(c) => saveSiteFile("assets.json", c)}
              placeholder='{\n  "logo": {"path": "assets/logo.svg", "tags": ["brand"]}\n}'
            />
            <div className="border border-border rounded-xl overflow-hidden">
              <div className="flex items-center gap-2 px-3 py-2 bg-secondary">
                <Activity className="size-4" />
                <span className="font-semibold text-sm">Update stream</span>
                <span className="text-[11px] text-faint">every change, newest first — undo any file edit</span>
              </div>
              <div className="p-3 max-h-96 overflow-y-auto">
                <UpdateStream projectPath={selected} c={c} />
              </div>
            </div>
          </div>

          <div className="mt-6 space-y-2">
            <div className="flex items-center justify-between mb-2">
              <span className="font-semibold text-sm">Conversations</span>
              <Button size="sm" onClick={() => onNewChatInProject?.({ path: selected, name: project?.name || "" })}>
                <Plus /> New chat for this site
              </Button>
            </div>
            <div className="space-y-1">
              {projectChats.length === 0 && (
                <div className="rounded-lg border border-dashed border-border p-4 text-center text-xs text-faint">
                  No conversations yet. Start one to work on this site.
                </div>
              )}
              {projectChats.map((ch) => (
                <div key={ch.id}
                  className="flex cursor-pointer items-center gap-2 rounded-md px-2.5 py-2 text-sm transition-colors hover:bg-accent"
                  onClick={() => onOpenChat?.(ch.id)}>
                  <MessageSquare className="size-3.5 shrink-0 text-faint" />
                  <span className="min-w-0 flex-1 truncate">{ch.title}</span>
                  <span className="text-[11px] text-faint">{ch.messages?.length || 0} messages</span>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-4xl p-6">
        <div className="mb-6 flex items-center gap-3">
          <FolderGit2 className="size-5" />
          <div className="flex-1">
            <h1 className="text-2xl font-semibold tracking-tight">Projects</h1>
            <p className="mt-0.5 text-xs text-muted-foreground">
              Website folders on disk. Each gets its own memory, assets, and update stream.
            </p>
          </div>
          <div className="flex items-center gap-2">
            <Button onClick={pickRoot} size="sm"><Folder size={13} /> Choose root</Button>
            <Button onClick={create}><Plus /> New folder</Button>
          </div>
          <div className="text-[11px] text-faint">{root || "No root set"}</div>
        </div>

        {loading && <div className="text-faint text-sm">Scanning…</div>}

        {projects.length === 0 && !loading && (
          <div className="rounded-xl border border-dashed border-border p-10 text-center">
            <FolderGit2 className="mx-auto mb-3 size-8 text-faint" />
            <div className="text-sm font-semibold">No website projects yet</div>
            <p className="mx-auto mt-1 max-w-sm text-xs leading-relaxed text-muted-foreground">
              A project is a folder on disk (index.html, package.json, or a .site sidecar).
              Point the root at your sites folder and we’ll list them here.
            </p>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <Button onClick={pickRoot}><Folder size={14} /> Choose projects root</Button>
              {root && <Button onClick={create}><Plus /> Create new folder</Button>}
            </div>
          </div>
        )}

        {!loading && projects.length > 0 && (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
            {projects.map((p) => (
              <button key={p.path} onClick={() => openSite(p.path)}
                className={`cursor-pointer rounded-xl border border-border bg-card p-4 text-left transition-colors hover:border-primary/50 hover:bg-accent/40 ${selected === p.path ? "border-accent bg-accent/20" : ""}`}>
                <div className="mb-2 flex items-center gap-2">
                  <Folder className="size-4 text-muted-foreground" />
                  <span className="min-w-0 flex-1 truncate text-sm font-semibold">{p.name}</span>
                  <Badge variant="secondary" size="sm">{p.stack}</Badge>
                </div>
                <p className="line-clamp-1 min-h-[1.2rem] text-xs text-muted-foreground truncate">{p.path}</p>
                <div className="mt-3 flex items-center gap-3 text-[11px] text-faint">
                  <span className="flex items-center gap-1"><Code className="size-3" />{p.marks.indexHtml ? "HTML" : "—"}</span>
                  <span className="flex items-center gap-1"><Terminal className="size-3" />{p.marks.packageJson ? "npm" : "—"}</span>
                  <span className="flex items-center gap-1"><Database className="size-3" />{p.marks.siteSidecar ? "site" : "—"}</span>
                </div>
                <div className="mt-2 flex items-center gap-1 text-[10px] text-faint">
                  <span>{new Date(p.updatedAt).toLocaleDateString()}</span>
                </div>
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
    );
}

function ProjectPanel({ title, icon, hint, value, onSave, readOnly, placeholder, onNewUpdate }) {
  const Icon = icon;
  const [open, setOpen] = useState(false);
  const [editing, setEditing] = useState(false);
  const [content, setContent] = useState(value || "");
  const [updateKind, setUpdateKind] = useState("design");
  const [updateIntent, setUpdateIntent] = useState("");

  useEffect(() => { setContent(value || ""); }, [value]);

  const save = async () => {
    if (onSave) await onSave(content);
    setEditing(false);
    toast.success(`${title} saved`);
  };

  const addUpdate = async () => {
    if (!updateIntent.trim()) return;
    if (onNewUpdate) onNewUpdate(updateKind, updateIntent);
    setUpdateIntent("");
    toast.success("Update recorded");
  };

  return (
    <div className="border border-border rounded-xl overflow-hidden transition-all">
      <div className="flex items-center justify-between px-3 py-2 bg-secondary cursor-pointer hover:bg-accent/30" onClick={() => setOpen(!open)}>
        <div className="flex items-center gap-2">
          <Icon className="size-4" />
          <span className="font-semibold text-sm">{title}</span>
        </div>
        <ChevronRight size={14} style={{ transform: open ? "rotate(90deg)" : "none", transition: "transform .2s" }} />
      </div>

      {open && (
        <div className="p-4 space-y-3">
          {hint && <div className="text-xs text-faint">{hint}</div>}

          {readOnly ? (
            <div className="border border-border rounded-lg bg-card p-3 max-h-64 overflow-y-auto font-mono text-xs whitespace-pre-wrap break-words">
              {content || "<empty>"}
            </div>
          ) : (
            <Textarea
              value={content}
              onChange={(e) => setContent(e.target.value)}
              rows={editing ? 10 : 4}
              placeholder={placeholder}
              className="border border-border rounded-lg p-3 font-mono text-xs resize-none"
            />
          )}

          {!readOnly && (
            <div className="flex gap-2">
              <Button size="sm" onClick={() => setEditing(!editing)} disabled={editing}>
                {editing ? "Cancel" : "Edit"}
              </Button>
              {editing && <Button onClick={save}><Check size={14} /> Save</Button>}
            </div>
          )}

          {onNewUpdate && (
            <div className="border-t border-border/50 pt-3 space-y-2">
              <div className="flex items-center gap-1 text-[10px] font-semibold text-muted-foreground uppercase tracking-wider">Record an update</div>
              <div className="flex gap-2">
                <select value={updateKind} onChange={(e) => setUpdateKind(e.target.value)}
                  className="border border-border rounded-lg p-2 text-xs bg-paper">
                  <option value="design">Design</option>
                  <option value="content">Content</option>
                  <option value="code">Code</option>
                  <option value="deploy">Deploy</option>
                  <option value="fix">Fix</option>
                </select>
                <Input value={updateIntent} onChange={(e) => setUpdateIntent(e.target.value)}
                  placeholder="What changed?" className="flex-1" />
                <Button size="sm" onClick={addUpdate} disabled={!updateIntent.trim()}>
                  <Plus size={13} />
                </Button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
