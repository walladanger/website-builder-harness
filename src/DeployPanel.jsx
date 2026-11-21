import React, { useState, useEffect, useCallback, useRef } from "react";
import { GitBranch, UploadCloud, Globe, RotateCcw, RefreshCw, CheckCircle2, XCircle, LoaderCircle, ExternalLink, KeyRound } from "lucide-react";
import { toast } from "@/components/ui/sonner";
import { Confirm } from "@/components/ui/confirm";

const api = window.api;

/**
 * Publish controls for one site: commit + push to GitHub (Cloudflare Pages
 * builds from the push), follow the build if a Cloudflare token is set, check
 * the live site, and roll back the last deploy with a revert commit.
 */
export default function DeployPanel({ c, project }) {
  const p = project.path;
  const [st, setSt] = useState(null);
  const [busy, setBusy] = useState(null);
  const [remote, setRemote] = useState("");
  const [msg, setMsg] = useState("");
  const [build, setBuild] = useState(null);
  const [live, setLive] = useState(null);
  const [cf, setCf] = useState({ accountId: "", apiToken: "" });
  const [showCf, setShowCf] = useState(false);
  const pollRef = useRef(null);

  const load = useCallback(async () => {
    const s = await api.deploy.status(p);
    setSt(s);
    if (!remote && s.suggestedRemote) setRemote(s.suggestedRemote);
  }, [p, remote]);

  useEffect(() => { load(); }, [p]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => api.projects.onUpdated((d) => { if (d?.projectPath?.toLowerCase() === p.toLowerCase()) load(); }), [p, load]);
  useEffect(() => { api.settings.get().then((s) => setCf(s.cloudflare || { accountId: "", apiToken: "" })); }, []);
  useEffect(() => () => clearInterval(pollRef.current), []);

  const checkLive = async () => {
    setBusy("live");
    const r = await api.deploy.verify(p);
    setLive(r);
    setBusy(null);
    return r;
  };

  /** Follow the Cloudflare build for a commit, then check the live site. */
  const follow = (commit) => {
    clearInterval(pollRef.current);
    setBuild({ status: "waiting", commit });
    const started = Date.now();
    pollRef.current = setInterval(async () => {
      const r = await api.deploy.cloudflareBuild(p, commit);
      if (r.needsToken) { clearInterval(pollRef.current); setBuild({ status: "no-token", commit }); setTimeout(checkLive, 45000); return; }
      if (!r.ok) { clearInterval(pollRef.current); setBuild({ status: "error", error: r.error, commit }); return; }
      if (r.found) {
        setBuild({ status: r.status, stage: r.stage, url: r.url, commit });
        if (r.status === "success" && r.stage === "deploy") { clearInterval(pollRef.current); checkLive(); }
        if (r.status === "failure" || r.status === "canceled") clearInterval(pollRef.current);
      }
      if (Date.now() - started > 8 * 60 * 1000) { clearInterval(pollRef.current); setBuild((b) => ({ ...b, status: "timeout" })); }
    }, 6000);
  };

  const setup = async () => {
    setBusy("init");
    const r = await api.deploy.init(p, remote.trim() || null);
    setBusy(null);
    if (r.ok) { toast.success("Git is set up for this site"); load(); } else toast.error(r.error);
  };

  const saveRemote = async () => {
    const r = await api.deploy.setRemote(p, remote.trim());
    if (r.ok) { toast.success("Remote saved"); load(); } else toast.error(r.error);
  };

  const publish = async () => {
    setBusy("publish");
    setLive(null);
    const r = await api.deploy.publish(p, msg.trim() || `Update ${project.name} — ${new Date().toLocaleString()}`);
    setBusy(null);
    if (!r.ok) { toast.error(r.error, { duration: 9000 }); load(); return; }
    toast.success(r.nothingToCommit ? "Pushed existing commits" : `Committed and pushed ${r.commit.slice(0, 7)}`);
    setMsg("");
    load();
    follow(r.commit);
  };

  const rollback = async () => {
    setBusy("rollback");
    const r = await api.deploy.rollback(p);
    setBusy(null);
    if (!r.ok) { toast.error(r.error, { duration: 9000 }); load(); return; }
    toast.success(`Rolled back: ${r.reverted}`);
    load();
    follow(r.commit);
  };

  const saveCf = async () => {
    const s = await api.settings.get();
    await api.settings.set({ ...s, cloudflare: { accountId: cf.accountId.trim(), apiToken: cf.apiToken.trim() } });
    toast.success("Cloudflare details saved");
    setShowCf(false);
  };

  if (!st) return <div style={{ fontSize: 11, color: c.faint, padding: 4 }}>Checking git…</div>;

  const input = { width: "100%", boxSizing: "border-box", padding: "4px 7px", borderRadius: 6, border: `1px solid ${c.border}`, background: c.paper, color: c.ink, fontSize: 11.5, outline: "none" };
  const btn = (primary) => ({
    display: "flex", alignItems: "center", justifyContent: "center", gap: 5, padding: "5px 8px", borderRadius: 7, fontSize: 11.5, fontWeight: 600, cursor: "pointer",
    border: primary ? "none" : `1px solid ${c.border}`, background: primary ? c.accent : c.paper, color: primary ? "#fff" : c.muted,
  });
  const liveUrl = st.cloudflare?.liveUrl;

  if (!st.isRepo) {
    return (
      <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "2px 2px 4px" }}>
        <div style={{ fontSize: 11, color: c.muted, lineHeight: 1.45 }}>This site isn't a git repo yet. Set it up once, then publishing is one click.</div>
        <input value={remote} onChange={(e) => setRemote(e.target.value)} placeholder="https://github.com/you/your-site.git" style={input} spellCheck={false} />
        <button onClick={setup} disabled={busy === "init"} className="halo-press" style={btn(true)}>
          <GitBranch size={12} /> {busy === "init" ? "Setting up…" : "Set up git"}
        </button>
        {liveUrl && <LiveLink c={c} url={liveUrl} />}
      </div>
    );
  }

  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 6, padding: "2px 2px 4px" }}>
      <div style={{ fontSize: 11, color: c.muted, lineHeight: 1.5 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 5 }}>
          <GitBranch size={11} /> <b style={{ color: c.ink }}>{st.branch}</b>
          {st.changed > 0 && <span style={{ color: c.accent }}>· {st.changed} changed</span>}
          {st.ahead > 0 && <span>· {st.ahead} to push</span>}
          <button onClick={load} title="Refresh" style={{ marginLeft: "auto", display: "flex", background: "none", border: "none", cursor: "pointer", color: c.faint, padding: 0 }}><RefreshCw size={11} /></button>
        </div>
        {st.lastCommit && <div style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={st.lastCommit.subject}><code>{st.lastCommit.hash}</code> {st.lastCommit.subject}</div>}
        {st.remote
          ? <div style={{ fontFamily: "ui-monospace, Menlo, monospace", fontSize: 10, color: c.faint, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={st.remote}>{st.remote.replace(/^https:\/\/github\.com\//, "")}</div>
          : (
            <div style={{ display: "flex", gap: 4, marginTop: 3 }}>
              <input value={remote} onChange={(e) => setRemote(e.target.value)} placeholder="GitHub repo URL" style={input} spellCheck={false} />
              <button onClick={saveRemote} className="halo-press" style={btn(false)}>Save</button>
            </div>
          )}
      </div>

      <input value={msg} onChange={(e) => setMsg(e.target.value)} onKeyDown={(e) => e.key === "Enter" && publish()}
        placeholder="What changed? (commit message)" style={input} />
      <button onClick={publish} disabled={busy === "publish" || !st.remote || (st.changed === 0 && !st.ahead && st.upstream)} className="halo-press" style={btn(true)}
        title={!st.remote ? "Add the GitHub repo URL first" : "Commit everything and push; Cloudflare builds from the push"}>
        {busy === "publish" ? <LoaderCircle size={12} className="spin" /> : <UploadCloud size={12} />}
        {busy === "publish" ? "Publishing…" : st.changed > 0 ? "Commit & publish" : "Publish"}
      </button>

      {build && <BuildStatus c={c} build={build} onAddToken={() => setShowCf(true)} />}

      <div style={{ display: "flex", gap: 5 }}>
        <button onClick={checkLive} disabled={busy === "live" || !liveUrl} className="halo-press" style={{ ...btn(false), flex: 1 }}>
          {busy === "live" ? <LoaderCircle size={12} className="spin" /> : <Globe size={12} />} Check live site
        </button>
        <Confirm title="Roll back the last deploy?"
          description="This adds a commit that undoes the most recent one and pushes it. Cloudflare then rebuilds the previous version. Nothing is deleted from history."
          confirmLabel="Roll back" onConfirm={rollback}>
          <button disabled={busy === "rollback" || !st.lastCommit || !st.remote} className="halo-press" style={btn(false)} title="Undo the last deploy">
            {busy === "rollback" ? <LoaderCircle size={12} className="spin" /> : <RotateCcw size={12} />} Roll back
          </button>
        </Confirm>
      </div>

      {live && (
        <div style={{ display: "flex", alignItems: "flex-start", gap: 5, fontSize: 11, color: live.ok ? c.okInk : c.errInk, lineHeight: 1.4 }}>
          {live.ok ? <CheckCircle2 size={12} style={{ flexShrink: 0, marginTop: 1 }} /> : <XCircle size={12} style={{ flexShrink: 0, marginTop: 1 }} />}
          <span>{live.ok ? `Live — ${live.status} in ${live.ms} ms${live.cloudflare ? " via Cloudflare" : ""}${live.title ? ` · "${live.title.slice(0, 50)}"` : ""}` : (live.error || `HTTP ${live.status}`)}</span>
        </div>
      )}
      {liveUrl && <LiveLink c={c} url={liveUrl} />}

      <button onClick={() => setShowCf((v) => !v)} style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: 0, cursor: "pointer", color: c.faint, fontSize: 10.5 }}>
        <KeyRound size={10} /> Cloudflare build status {cf.apiToken ? "(connected)" : "(optional)"}
      </button>
      {showCf && (
        <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
          <input value={cf.accountId} onChange={(e) => setCf({ ...cf, accountId: e.target.value })} placeholder="Cloudflare account ID" style={input} spellCheck={false} />
          <input type="password" value={cf.apiToken} onChange={(e) => setCf({ ...cf, apiToken: e.target.value })} placeholder="API token (Pages: Read)" style={input} />
          <button onClick={saveCf} className="halo-press" style={btn(false)}>Save</button>
          <div style={{ fontSize: 10, color: c.faint, lineHeight: 1.4 }}>Only used to read build progress. Create a token at dash.cloudflare.com → My Profile → API Tokens with "Cloudflare Pages: Read".</div>
        </div>
      )}
    </div>
  );
}

function BuildStatus({ c, build, onAddToken }) {
  const map = {
    waiting: [LoaderCircle, c.muted, "Waiting for Cloudflare to start building…", true],
    active: [LoaderCircle, c.muted, `Cloudflare: ${build.stage || "building"}…`, true],
    idle: [LoaderCircle, c.muted, `Cloudflare: ${build.stage || "queued"}…`, true],
    success: [CheckCircle2, c.okInk, build.stage === "deploy" ? "Cloudflare deployed it" : `Cloudflare: ${build.stage} done`, false],
    failure: [XCircle, c.errInk, `Cloudflare build failed at ${build.stage}`, false],
    canceled: [XCircle, c.errInk, "Cloudflare build was cancelled", false],
    error: [XCircle, c.errInk, build.error || "Couldn't read build status", false],
    timeout: [XCircle, c.errInk, "No finished build after 8 minutes", false],
    "no-token": [CheckCircle2, c.muted, "Pushed. Cloudflare builds automatically; the live check runs in ~45 s.", false],
  };
  const entry = map[build.status] || map.waiting;
  const Icon = entry[0];
  const [, color, text, spin] = entry;
  return (
    <div style={{ display: "flex", alignItems: "flex-start", gap: 5, fontSize: 11, color, lineHeight: 1.4 }}>
      <Icon size={12} className={spin ? "spin" : ""} style={{ flexShrink: 0, marginTop: 1 }} />
      <span>{text}{build.status === "no-token" && <> <button onClick={onAddToken} style={{ background: "none", border: "none", padding: 0, color: c.accent, cursor: "pointer", fontSize: 11 }}>Add a token</button> to follow builds.</>}</span>
    </div>
  );
}

function LiveLink({ c, url }) {
  return (
    <button onClick={() => api.deploy.openUrl(url)} title="Open the live site"
      style={{ display: "flex", alignItems: "center", gap: 4, background: "none", border: "none", padding: 0, cursor: "pointer", color: c.accent, fontSize: 10.5, fontFamily: "ui-monospace, Menlo, monospace", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
      <ExternalLink size={10} /> {url.replace(/^https:\/\//, "")}
    </button>
  );
}
