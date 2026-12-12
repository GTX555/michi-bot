import React, { useMemo, useState } from "react";
import {
  Plug,
  Mail,
  Calendar,
  FileText,
  Hash,
  MessageCircle,
  Layers,
  Search,
  Webhook,
  Check,
  Zap,
  ChevronDown,
  ChevronUp,
  Plus,
  Trash2,
  Terminal,
  ExternalLink,
} from "lucide-react";
import type { PluginConfig, PluginTestResult } from "../types";
import { api } from "../lib/api";

interface PluginsViewProps {
  plugins: PluginConfig[];
  onPluginsChanged: (next: PluginConfig[]) => void;
}

const CATEGORIES = ["All", "Communication", "Productivity", "Developer", "Research", "Custom"] as const;

function PluginIcon({ kind }: { kind: string }) {
  switch (kind) {
    case "gmail":
      return <Mail className="h-4 w-4" />;
    case "gcalendar":
      return <Calendar className="h-4 w-4" />;
    case "github":
      return (
        <svg width="16" height="16" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true">
          <path d="M12 .297c-6.63 0-12 5.373-12 12 0 5.303 3.438 9.8 8.205 11.385.6.113.82-.258.82-.577 0-.285-.01-1.04-.015-2.04-3.338.724-4.042-1.61-4.042-1.61C4.422 18.07 3.633 17.7 3.633 17.7c-1.087-.744.084-.729.084-.729 1.205.084 1.838 1.236 1.838 1.236 1.07 1.835 2.809 1.305 3.495.998.108-.776.417-1.305.76-1.605-2.665-.3-5.466-1.332-5.466-5.93 0-1.31.465-2.38 1.235-3.22-.135-.303-.54-1.523.105-3.176 0 0 1.005-.322 3.3 1.23.96-.267 1.98-.399 3-.405 1.02.006 2.04.138 3 .405 2.28-1.552 3.285-1.23 3.285-1.23.645 1.653.24 2.873.12 3.176.765.84 1.23 1.91 1.23 3.22 0 4.61-2.805 5.625-5.475 5.92.42.36.81 1.096.81 2.22 0 1.606-.015 2.896-.015 3.286 0 .315.21.69.825.57C20.565 22.092 24 17.592 24 12.297c0-6.627-5.373-12-12-12" />
        </svg>
      );
    case "notion":
      return <FileText className="h-4 w-4" />;
    case "slack":
      return <Hash className="h-4 w-4" />;
    case "discord":
      return <MessageCircle className="h-4 w-4" />;
    case "linear":
      return <Layers className="h-4 w-4" />;
    case "web_search":
      return <Search className="h-4 w-4" />;
    case "custom_webhook":
      return <Webhook className="h-4 w-4" />;
    default:
      return <Plug className="h-4 w-4" />;
  }
}

export const PluginsView: React.FC<PluginsViewProps> = ({
  plugins,
  onPluginsChanged,
}) => {
  const [category, setCategory] = useState<(typeof CATEGORIES)[number]>("All");
  const [query, setQuery] = useState("");
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [cfgDrafts, setCfgDrafts] = useState<Record<string, Record<string, unknown>>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [oauthBusyId, setOauthBusyId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<Record<string, PluginTestResult>>({});
  const [showAddCustom, setShowAddCustom] = useState(false);
  const [customName, setCustomName] = useState("");
  const [customDesc, setCustomDesc] = useState("");
  const [customUrl, setCustomUrl] = useState("");

  const getCfg = (p: PluginConfig): Record<string, unknown> => {
    if (cfgDrafts[p.id]) return cfgDrafts[p.id];
    try {
      return JSON.parse(p.configJson || "{}") as Record<string, unknown>;
    } catch {
      return {};
    }
  };

  const setCfgField = (p: PluginConfig, key: string, value: unknown) => {
    const cur = getCfg(p);
    setCfgDrafts((prev) => ({ ...prev, [p.id]: { ...cur, [key]: value } }));
  };

  const persistPlugin = async (p: PluginConfig, nextEnabled?: boolean, overrideCfg?: Record<string, unknown>) => {
    setBusyId(p.id);
    try {
      const cfg = overrideCfg || getCfg(p);
      const saved = await api.savePlugin({
        id: p.id,
        enabled: nextEnabled ?? p.enabled,
        configJson: JSON.stringify(cfg),
      });
      onPluginsChanged(plugins.map((x) => (x.id === saved.id ? saved : x)));
    } finally {
      setBusyId(null);
    }
  };

  const handleTest = async (p: PluginConfig) => {
    setBusyId(p.id);
    try {
      await persistPlugin(p);
      const res = await api.testPlugin(p.id);
      setTestResults((prev) => ({ ...prev, [p.id]: res }));
      const refreshed = await api.getPlugins();
      onPluginsChanged(refreshed);
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [p.id]: { ok: false, message: String(err), latencyMs: 0 },
      }));
    } finally {
      setBusyId(null);
    }
  };

  const handleGoogleOauth = async (p: PluginConfig) => {
    const cfg = getCfg(p);
    const cid = String(cfg.clientId || "").trim();
    const csec = String(cfg.clientSecret || "").trim();
    setOauthBusyId(p.id);
    try {
      await persistPlugin(p, p.enabled, cfg);
      const updated = await api.startGoogleOauth(p.id, cid, csec);
      setCfgDrafts((prev) => {
        const copy = { ...prev };
        delete copy[p.id];
        return copy;
      });
      onPluginsChanged(plugins.map((x) => (x.id === updated.id ? updated : x)));
      setTestResults((prev) => ({
        ...prev,
        [p.id]: {
          ok: true,
          message: `Signed in with Google${(() => {
            try {
              const j = JSON.parse(updated.configJson);
              return j.userEmail ? ` (${j.userEmail})` : "";
            } catch {
              return "";
            }
          })()}`,
          latencyMs: 0,
        },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [p.id]: { ok: false, message: String(err), latencyMs: 0 },
      }));
    } finally {
      setOauthBusyId(null);
    }
  };

  const handleImportGhToken = async (p: PluginConfig) => {
    setBusyId(p.id);
    try {
      const token = await api.importGhCliToken();
      const nextCfg = { ...getCfg(p), token };
      setCfgDrafts((prev) => ({ ...prev, [p.id]: nextCfg }));
      await persistPlugin(p, true, nextCfg);
      const res = await api.testPlugin(p.id);
      setTestResults((prev) => ({ ...prev, [p.id]: res }));
      const refreshed = await api.getPlugins();
      onPluginsChanged(refreshed);
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [p.id]: { ok: false, message: String(err), latencyMs: 0 },
      }));
    } finally {
      setBusyId(null);
    }
  };

  const handleAddCustomPlugin = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!customName.trim()) return;
    const saved = await api.savePlugin({
      id: "",
      name: customName.trim(),
      kind: "custom_webhook",
      category: "Custom",
      description: customDesc.trim() || "Custom HTTP API or webhook endpoint",
      enabled: true,
      configJson: JSON.stringify({
        baseUrl: customUrl.trim(),
        authHeader: "Authorization",
        authValue: "",
      }),
    });
    onPluginsChanged([...plugins, saved]);
    setCustomName("");
    setCustomDesc("");
    setCustomUrl("");
    setShowAddCustom(false);
    setExpandedId(saved.id);
  };

  const handleDelete = async (id: string) => {
    await api.deletePlugin(id);
    onPluginsChanged(plugins.filter((p) => p.id !== id));
  };

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return plugins.filter((p) => {
      if (category !== "All" && p.category !== category) return false;
      if (!q) return true;
      return (
        p.name.toLowerCase().includes(q) ||
        p.description.toLowerCase().includes(q) ||
        p.tools.some((t) => t.toLowerCase().includes(q))
      );
    });
  }, [plugins, category, query]);

  const enabledCount = plugins.filter((p) => p.enabled).length;

  return (
    <div className="animate-fade-in flex flex-1 flex-col overflow-hidden" style={{ backgroundColor: "var(--bg-app)" }}>
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-8 py-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Plug className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
            <h1 className="text-[17px] font-semibold tracking-tight" style={{ color: "var(--text-primary)" }}>
              Plugins &amp; Integrations
            </h1>
            <span
              className="tabular-nums rounded-full border px-2 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: "var(--bg-surface)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-secondary)",
              }}
            >
              {enabledCount} enabled
            </span>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            Connect Google Gmail, Calendar, GitHub, Notion, Slack, Discord, Linear, Web Search, or custom HTTP APIs.
          </p>
        </div>

        <button
          onClick={() => setShowAddCustom((v) => !v)}
          className="btn-secondary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Custom Endpoint</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-5xl space-y-5 text-xs">

        {showAddCustom && (
          <form
            onSubmit={handleAddCustomPlugin}
            className="animate-pop-in space-y-3 rounded-2xl border p-4"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-strong)",
            }}
          >
            <div className="font-semibold" style={{ color: "var(--text-primary)" }}>
              New Custom HTTP / Webhook Plugin
            </div>
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
              <input
                type="text"
                required
                value={customName}
                onChange={(e) => setCustomName(e.target.value)}
                placeholder="Name (e.g. Home Assistant)"
                className="rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <input
                type="text"
                value={customUrl}
                onChange={(e) => setCustomUrl(e.target.value)}
                placeholder="https://api.example.com"
                className="rounded-xl border px-3 py-2 font-mono outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
              <input
                type="text"
                value={customDesc}
                onChange={(e) => setCustomDesc(e.target.value)}
                placeholder="Short description..."
                className="rounded-xl border px-3 py-2 outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button type="button" onClick={() => setShowAddCustom(false)} className="btn-ghost rounded-xl px-3 py-1.5">
                Cancel
              </button>
              <button type="submit" className="btn-primary rounded-xl px-3.5 py-1.5 font-semibold">
                Create Plugin
              </button>
            </div>
          </form>
        )}

        {/* Filter Bar */}
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1">
            {CATEGORIES.map((cat) => (
              <button
                key={cat}
                onClick={() => setCategory(cat)}
                className={`rounded-xl border px-3 py-1.5 font-medium transition-colors ${
                  category === cat ? "btn-primary" : "btn-ghost"
                }`}
                style={{
                  borderColor: category === cat ? "transparent" : "var(--border-subtle)",
                }}
              >
                {cat}
              </button>
            ))}
          </div>
          <div
            className="flex items-center gap-2 rounded-xl border px-3 py-1.5"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <Search className="h-3.5 w-3.5" style={{ color: "var(--text-muted)" }} />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Filter plugins or tools..."
              className="w-44 bg-transparent outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: "var(--text-primary)" }}
            />
          </div>
        </div>

        {/* Plugins Grid */}
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {filtered.map((p) => {
            const cfg = getCfg(p);
            const isExpanded = expandedId === p.id;
            const testRes = testResults[p.id];
            const isGoogle = p.kind === "gmail" || p.kind === "gcalendar";
            const isDefaultItem = p.id.startsWith("plug-g") || [
              "plug-github",
              "plug-notion",
              "plug-slack",
              "plug-discord",
              "plug-linear",
              "plug-websearch",
              "plug-webhook",
            ].includes(p.id);

            return (
              <div
                key={p.id}
                className="flex flex-col justify-between rounded-2xl border p-4 transition-colors"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: p.enabled ? "var(--border-strong)" : "var(--border-subtle)",
                }}
              >
                <div>
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <span
                        className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border"
                        style={{
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <PluginIcon kind={p.kind} />
                      </span>
                      <div>
                        <div className="flex items-center gap-2">
                          <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                            {p.name}
                          </span>
                          <span
                            className="rounded-full px-2 py-0.5 text-[10px] font-medium"
                            style={{
                              backgroundColor: "var(--bg-app)",
                              color:
                                p.status === "connected"
                                  ? "#34d399"
                                  : p.status === "error"
                                  ? "#fda4af"
                                  : "var(--text-muted)",
                            }}
                          >
                            {p.status}
                          </span>
                        </div>
                        <div className="text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                          {p.category}
                          {isGoogle && String(cfg.userEmail || "").trim()
                            ? ` · ${String(cfg.userEmail)}`
                            : ""}
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        onClick={() => persistPlugin(p, !p.enabled)}
                        disabled={busyId === p.id}
                        className={`rounded-xl px-2.5 py-1 text-[11px] font-semibold ${
                          p.enabled ? "btn-primary" : "btn-secondary"
                        }`}
                      >
                        {p.enabled ? "Enabled" : "Disabled"}
                      </button>
                      {!isDefaultItem && (
                        <button
                          onClick={() => handleDelete(p.id)}
                          title="Delete custom plugin"
                          className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg hover:text-rose-400"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <p className="mt-2.5 leading-relaxed" style={{ color: "var(--text-secondary)" }}>
                    {p.description}
                  </p>

                  <div className="mt-2.5 flex flex-wrap gap-1">
                    {p.tools.map((tool) => (
                      <span
                        key={tool}
                        className="rounded-md border px-1.5 py-0.5 font-mono text-[10px]"
                        style={{
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-muted)",
                        }}
                      >
                        {tool}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Config Accordion */}
                <div className="mt-3 pt-2.5 border-t" style={{ borderColor: "var(--border-subtle)" }}>
                  <div className="flex items-center justify-between">
                    <button
                      onClick={() => setExpandedId(isExpanded ? null : p.id)}
                      className="btn-ghost flex items-center gap-1 rounded-lg px-2 py-1 text-[11.5px] font-medium"
                    >
                      <span>Configure Credentials</span>
                      {isExpanded ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                    </button>

                    <button
                      onClick={() => handleTest(p)}
                      disabled={busyId === p.id}
                      className="btn-secondary flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px]"
                    >
                      <Zap className="h-3 w-3" />
                      <span>{busyId === p.id ? "Testing..." : "Test Connection"}</span>
                    </button>
                  </div>

                  {testRes && (
                    <div
                      className={`mt-2 rounded-xl border px-2.5 py-1.5 text-[11px] ${
                        testRes.ok
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                      }`}
                    >
                      {testRes.message}
                      {testRes.latencyMs > 0 ? ` (${testRes.latencyMs}ms)` : ""}
                    </div>
                  )}

                  {isExpanded && (
                    <div className="animate-fade-in mt-3 space-y-2.5 rounded-xl border p-3" style={{ backgroundColor: "var(--bg-app)", borderColor: "var(--border-subtle)" }}>
                      {isGoogle && (
                        <>
                          <div className="rounded-lg border p-2 text-[11px]" style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}>
                            Create a Desktop App OAuth 2.0 Client in Google Cloud Console (enable {p.kind === "gmail" ? "Gmail API" : "Google Calendar API"}), then paste Client ID below and click <strong>Sign in with Google</strong>.
                          </div>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Google OAuth Client ID
                            </label>
                            <input
                              type="text"
                              value={String(cfg.clientId || "")}
                              onChange={(e) => setCfgField(p, "clientId", e.target.value)}
                              placeholder="123456-abc.apps.googleusercontent.com"
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Client Secret (if required by client)
                            </label>
                            <input
                              type="password"
                              value={String(cfg.clientSecret || "")}
                              onChange={(e) => setCfgField(p, "clientSecret", e.target.value)}
                              placeholder="Optional for Desktop PKCE clients"
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              onClick={() => handleGoogleOauth(p)}
                              disabled={oauthBusyId === p.id}
                              className="btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 font-semibold"
                            >
                              <ExternalLink className="h-3.5 w-3.5" />
                              <span>
                                {oauthBusyId === p.id
                                  ? "Waiting for browser login..."
                                  : "Sign in with Google"}
                              </span>
                            </button>
                          </div>
                        </>
                      )}

                      {p.kind === "github" && (
                        <>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Personal Access Token
                            </label>
                            <input
                              type="password"
                              value={String(cfg.token || "")}
                              onChange={(e) => setCfgField(p, "token", e.target.value)}
                              placeholder="ghp_... or github_pat_..."
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                          <div className="flex items-center justify-between gap-2">
                            <input
                              type="text"
                              value={String(cfg.defaultOwner || "")}
                              onChange={(e) => setCfgField(p, "defaultOwner", e.target.value)}
                              placeholder="Default owner/org (optional)"
                              className="flex-1 rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                            <button
                              onClick={() => handleImportGhToken(p)}
                              disabled={busyId === p.id}
                              className="btn-secondary flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px]"
                            >
                              <Terminal className="h-3 w-3" />
                              <span>Import `gh` CLI</span>
                            </button>
                          </div>
                        </>
                      )}

                      {(p.kind === "notion" || p.kind === "linear") && (
                        <div>
                          <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                            API Key
                          </label>
                          <input
                            type="password"
                            value={String(cfg.apiKey || "")}
                            onChange={(e) => setCfgField(p, "apiKey", e.target.value)}
                            placeholder={p.kind === "notion" ? "secret_... or ntn_..." : "lin_api_..."}
                            className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                            style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                          />
                        </div>
                      )}

                      {p.kind === "slack" && (
                        <>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Slack Bot Token (list + post)
                            </label>
                            <input
                              type="password"
                              value={String(cfg.botToken || "")}
                              onChange={(e) => setCfgField(p, "botToken", e.target.value)}
                              placeholder="xoxb-..."
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Or Incoming Webhook URL
                            </label>
                            <input
                              type="password"
                              value={String(cfg.webhookUrl || "")}
                              onChange={(e) => setCfgField(p, "webhookUrl", e.target.value)}
                              placeholder="https://hooks.slack.com/services/..."
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                        </>
                      )}

                      {p.kind === "discord" && (
                        <>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Discord Webhook URL
                            </label>
                            <input
                              type="password"
                              value={String(cfg.webhookUrl || "")}
                              onChange={(e) => setCfgField(p, "webhookUrl", e.target.value)}
                              placeholder="https://discord.com/api/webhooks/..."
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Webhook Display Name
                            </label>
                            <input
                              type="text"
                              value={String(cfg.botUsername || "Michi Bot")}
                              onChange={(e) => setCfgField(p, "botUsername", e.target.value)}
                              className="w-full rounded-lg border px-2.5 py-1.5 text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                        </>
                      )}

                      {p.kind === "web_search" && (
                        <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Search Engine
                            </label>
                            <select
                              value={String(cfg.engine || "duckduckgo")}
                              onChange={(e) => setCfgField(p, "engine", e.target.value)}
                              className="w-full rounded-lg border px-2.5 py-1.5 text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            >
                              <option value="duckduckgo">DuckDuckGo (No Key Required)</option>
                              <option value="tavily">Tavily AI Search</option>
                              <option value="brave">Brave Search</option>
                            </select>
                          </div>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              API Key (Tavily / Brave)
                            </label>
                            <input
                              type="password"
                              value={String(cfg.apiKey || "")}
                              onChange={(e) => setCfgField(p, "apiKey", e.target.value)}
                              placeholder="Optional for DuckDuckGo"
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                        </div>
                      )}

                      {p.kind === "custom_webhook" && (
                        <>
                          <div>
                            <label className="mb-1 block" style={{ color: "var(--text-secondary)" }}>
                              Base URL
                            </label>
                            <input
                              type="text"
                              value={String(cfg.baseUrl || "")}
                              onChange={(e) => setCfgField(p, "baseUrl", e.target.value)}
                              placeholder="https://api.example.com/v1"
                              className="w-full rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                          <div className="grid grid-cols-2 gap-2">
                            <input
                              type="text"
                              value={String(cfg.authHeader || "Authorization")}
                              onChange={(e) => setCfgField(p, "authHeader", e.target.value)}
                              placeholder="Header (Authorization)"
                              className="rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                            <input
                              type="password"
                              value={String(cfg.authValue || "")}
                              onChange={(e) => setCfgField(p, "authValue", e.target.value)}
                              placeholder="Bearer ..."
                              className="rounded-lg border px-2.5 py-1.5 font-mono text-[11px] outline-none"
                              style={{ backgroundColor: "var(--bg-surface)", borderColor: "var(--border-subtle)", color: "var(--text-primary)" }}
                            />
                          </div>
                        </>
                      )}

                      <div className="flex justify-end pt-1">
                        <button
                          onClick={() => persistPlugin(p)}
                          disabled={busyId === p.id}
                          className="btn-primary flex items-center gap-1 rounded-lg px-3 py-1.5 text-[11px] font-semibold"
                        >
                          <Check className="h-3 w-3" />
                          <span>Save Config</span>
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        </div>
      </div>
    </div>
  );
};
