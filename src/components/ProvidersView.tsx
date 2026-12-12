import React, { useState } from "react";
import {
  Check,
  Eye,
  EyeOff,
  Plus,
  RefreshCw,
  Trash2,
  Zap,
  Star,
} from "lucide-react";
import type {
  AppSettings,
  ConnectionTestResult,
  ProviderConfig,
} from "../types";
import { api } from "../lib/api";
import { ModelLogo } from "../lib/modelLogos";

interface ProvidersViewProps {
  providers: ProviderConfig[];
  settings: AppSettings;
  onProvidersChanged: (providers: ProviderConfig[]) => void;
  onSettingsChanged: (settings: AppSettings) => void;
}

export const ProvidersView: React.FC<ProvidersViewProps> = ({
  providers,
  settings,
  onProvidersChanged,
  onSettingsChanged,
}) => {
  const [revealed, setRevealed] = useState<Record<string, boolean>>({});
  const [testingId, setTestingId] = useState<string | null>(null);
  const [fetchingId, setFetchingId] = useState<string | null>(null);
  const [savedId, setSavedId] = useState<string | null>(null);
  const [testResults, setTestResults] = useState<
    Record<string, ConnectionTestResult>
  >({});
  const [drafts, setDrafts] = useState<Record<string, ProviderConfig>>(() =>
    Object.fromEntries(providers.map((p) => [p.id, p]))
  );

  const getDraft = (p: ProviderConfig): ProviderConfig => drafts[p.id] || p;

  const updateDraft = (id: string, patch: Partial<ProviderConfig>, base: ProviderConfig) => {
    setDrafts((prev) => ({
      ...prev,
      [id]: { ...(prev[id] || base), ...patch },
    }));
  };

  const handleSave = async (p: ProviderConfig) => {
    const saved = await api.saveProvider(p);
    setDrafts((prev) => ({ ...prev, [saved.id]: saved }));
    const next = providers.some((x) => x.id === saved.id)
      ? providers.map((x) => (x.id === saved.id ? saved : x))
      : [...providers, saved];
    onProvidersChanged(next);
    setSavedId(saved.id);
    setTimeout(() => setSavedId((cur) => (cur === saved.id ? null : cur)), 1500);
  };

  const handleTest = async (p: ProviderConfig) => {
    const draft = getDraft(p);
    setTestingId(p.id);
    try {
      await handleSave(draft);
      const res = await api.testProviderConnection(draft);
      setTestResults((prev) => ({ ...prev, [p.id]: res }));
    } finally {
      setTestingId(null);
    }
  };

  const handleFetchModels = async (p: ProviderConfig) => {
    const draft = getDraft(p);
    setFetchingId(p.id);
    try {
      await handleSave(draft);
      const models = await api.fetchProviderModels(draft);
      const updated: ProviderConfig = {
        ...draft,
        models,
        defaultModel: draft.defaultModel || models[0] || "",
      };
      setDrafts((prev) => ({ ...prev, [p.id]: updated }));
      onProvidersChanged(
        providers.map((x) => (x.id === p.id ? updated : x))
      );
      setTestResults((prev) => ({
        ...prev,
        [p.id]: {
          ok: true,
          message: `Fetched ${models.length} models`,
          latencyMs: 0,
          modelCount: models.length,
        },
      }));
    } catch (err) {
      setTestResults((prev) => ({
        ...prev,
        [p.id]: {
          ok: false,
          message: String(err),
          latencyMs: 0,
          modelCount: 0,
        },
      }));
    } finally {
      setFetchingId(null);
    }
  };

  const handleSetDefault = async (p: ProviderConfig) => {
    const draft = getDraft(p);
    await handleSave(draft);
    const updated = await api.saveSettings({
      ...settings,
      defaultProviderId: draft.id,
      defaultModel: draft.defaultModel || draft.models[0] || null,
    });
    onSettingsChanged(updated);
  };

  const handleAddCustom = async () => {
    const created = await api.saveProvider({
      id: "",
      name: "Custom OpenAI Endpoint",
      kind: "custom",
      baseUrl: "https://api.deepseek.com/v1",
      apiKey: "",
      defaultModel: "deepseek-chat",
      models: ["deepseek-chat", "deepseek-reasoner"],
      enabled: true,
      createdAt: "",
    });
    setDrafts((prev) => ({ ...prev, [created.id]: created }));
    onProvidersChanged([...providers, created]);
  };

  const handleDelete = async (id: string) => {
    await api.deleteProvider(id);
    onProvidersChanged(providers.filter((p) => p.id !== id));
  };

  return (
    <div className="animate-fade-in flex flex-1 flex-col overflow-hidden" style={{ backgroundColor: "var(--bg-app)" }}>
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-8 py-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight" style={{ color: "var(--text-primary)" }}>
            API Providers &amp; Local Models
          </h1>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            Keys stay in local SQLite storage on your Windows machine. Switch models anytime right from the chatbar.
          </p>
        </div>
        <button
          onClick={handleAddCustom}
          className="btn-secondary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium"
        >
          <Plus className="h-3.5 w-3.5" />
          <span>Add Custom Endpoint</span>
        </button>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-4xl space-y-5">
        <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          {providers.map((p) => {
            const draft = getDraft(p);
            const isDefault = settings.defaultProviderId === p.id;
            const testRes = testResults[p.id];
            const isLocal = p.kind === "ollama" || p.kind === "lmstudio";

            return (
              <div
                key={p.id}
                className="flex flex-col justify-between space-y-3 rounded-2xl border p-4 text-xs transition-colors"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: isDefault
                    ? "var(--text-primary)"
                    : "var(--border-subtle)",
                }}
              >
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                        style={{
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                      >
                        <ModelLogo providerKind={p.kind} size={15} />
                      </span>
                      <input
                        type="text"
                        value={draft.name}
                        onChange={(e) =>
                          updateDraft(p.id, { name: e.target.value }, p)
                        }
                        className="w-40 bg-transparent text-sm font-semibold outline-none"
                        style={{ color: "var(--text-primary)" }}
                      />
                      <span
                        className="rounded-md px-1.5 py-0.5 font-mono text-[10px] uppercase"
                        style={{
                          backgroundColor: "var(--bg-app)",
                          color: "var(--text-muted)",
                        }}
                      >
                        {draft.kind}
                      </span>
                    </div>

                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => handleSetDefault(p)}
                        title="Set as global default provider"
                        className={`flex items-center gap-1 rounded-lg border px-2 py-1 text-[11px] ${
                          isDefault ? "btn-primary font-medium" : "btn-secondary"
                        }`}
                      >
                        <Star className="h-3 w-3" />
                        <span>{isDefault ? "Default" : "Set Default"}</span>
                      </button>

                      {p.kind === "custom" && (
                        <button
                          onClick={() => handleDelete(p.id)}
                          className="flex h-7 w-7 items-center justify-center rounded-lg text-rose-400 hover:bg-rose-500/10"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>
                      Base URL
                    </label>
                    <input
                      type="text"
                      value={draft.baseUrl}
                      onChange={(e) =>
                        updateDraft(p.id, { baseUrl: e.target.value }, p)
                      }
                      className="w-full rounded-xl border px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-[var(--border-strong)]"
                      style={{
                        backgroundColor: "var(--bg-app)",
                        borderColor: "var(--border-subtle)",
                        color: "var(--text-primary)",
                      }}
                    />
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>
                      API Key {isLocal && "(optional for local server)"}
                    </label>
                    <div
                      className="flex items-center rounded-xl border px-2.5 focus-within:border-[var(--border-strong)]"
                      style={{
                        backgroundColor: "var(--bg-app)",
                        borderColor: "var(--border-subtle)",
                      }}
                    >
                      <input
                        type={revealed[p.id] ? "text" : "password"}
                        value={draft.apiKey}
                        onChange={(e) =>
                          updateDraft(p.id, { apiKey: e.target.value }, p)
                        }
                        placeholder={isLocal ? "Not required" : "Paste API key..."}
                        className="w-full bg-transparent py-1.5 font-mono text-[11px] outline-none"
                        style={{ color: "var(--text-primary)" }}
                      />
                      <button
                        type="button"
                        onClick={() =>
                          setRevealed((prev) => ({
                            ...prev,
                            [p.id]: !prev[p.id],
                          }))
                        }
                        className="btn-ghost rounded p-1"
                      >
                        {revealed[p.id] ? (
                          <EyeOff className="h-3.5 w-3.5" />
                        ) : (
                          <Eye className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-[11px]" style={{ color: "var(--text-muted)" }}>
                      Default Model
                    </label>
                    <div className="flex gap-1.5">
                      <input
                        type="text"
                        list={`models-${p.id}`}
                        value={draft.defaultModel}
                        onChange={(e) =>
                          updateDraft(p.id, { defaultModel: e.target.value }, p)
                        }
                        className="w-full rounded-xl border px-2.5 py-1.5 font-mono text-[11px] outline-none focus:border-[var(--border-strong)]"
                        style={{
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-subtle)",
                          color: "var(--text-primary)",
                        }}
                      />
                      <datalist id={`models-${p.id}`}>
                        {draft.models.map((m) => (
                          <option key={m} value={m} />
                        ))}
                      </datalist>
                      <button
                        type="button"
                        onClick={() => handleFetchModels(p)}
                        disabled={fetchingId === p.id}
                        title="Fetch models from API"
                        className="btn-secondary flex shrink-0 items-center gap-1 rounded-xl px-2.5"
                      >
                        <RefreshCw
                          className={`h-3 w-3 ${
                            fetchingId === p.id ? "animate-spin" : ""
                          }`}
                        />
                        <span>Fetch</span>
                      </button>
                    </div>
                  </div>

                  {testRes && (
                    <div
                      className={`animate-fade-in rounded-xl border px-3 py-2 text-[11px] ${
                        testRes.ok
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-300"
                          : "border-rose-500/30 bg-rose-500/10 text-rose-300"
                      }`}
                    >
                      {testRes.message}
                      {testRes.ok && testRes.latencyMs > 0 && ` · ${testRes.latencyMs}ms`}
                    </div>
                  )}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleSave(draft)}
                    className="btn-primary flex flex-1 items-center justify-center gap-1.5 rounded-lg py-1.5 font-semibold"
                  >
                    <Check className="h-3.5 w-3.5" />
                    <span>{savedId === p.id ? "Saved" : "Save"}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleTest(p)}
                    disabled={testingId === p.id}
                    className="btn-secondary flex items-center gap-1 rounded-lg px-3 py-1.5 font-medium"
                  >
                    <Zap className="h-3.5 w-3.5" />
                    <span>{testingId === p.id ? "Testing..." : "Test"}</span>
                  </button>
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
