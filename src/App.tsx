import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Plus, Cpu } from "lucide-react";
import type {
  AgyCliStatus,
  AgyUsageReport,
  AppSettings,
  AttachmentUpload,
  Bot,
  BotTodo,
  ChatMessage,
  CustomCommand,
  InlineToolTrace,
  MainView,
  PendingApproval,
  PluginConfig,
  PreviewTarget,
  ProviderConfig,
  RightPanelMode,
  SessionMetrics,
  SidebarSection,
  TeamEvent,
  ToolExecutionRecord,
  UpdateInfo,
} from "./types";
import { api } from "./lib/api";
import { MICHI_LOGO } from "./lib/avatars";
import { groupAgyModels, parseModelEffort, resolveVariantForEffort, type EffortLevel } from "./lib/modelGroups";
import { TitleBar } from "./components/TitleBar";
import { Sidebar } from "./components/Sidebar";
import { ChatPane, type LiveStreamState } from "./components/ChatPane";
import { InspectorPane } from "./components/InspectorPane";
import { BotDetailsDrawer } from "./components/BotDetailsDrawer";
import { NewBotModal } from "./components/NewBotModal";
import { RoutinesView } from "./components/RoutinesView";
import { ProvidersView } from "./components/ProvidersView";
import { SettingsView } from "./components/SettingsView";
import { CommandPalette } from "./components/CommandPalette";
import { AgentOverview } from "./components/AgentOverview";
import { TelemetryBar } from "./components/TelemetryBar";
import { PreviewPane } from "./components/PreviewPane";
import { PluginsView } from "./components/PluginsView";
import { SlashCommandsModal } from "./components/SlashCommandsModal";

const EMPTY_SESSION_METRICS: SessionMetrics = {
  totalApiCostUsd: 0,
  totalInputTokens: 0,
  totalOutputTokens: 0,
  apiRequests: 0,
  botContext: {},
};

function resolveTheme(themePref: string): "dark" | "light" {
  if (themePref === "light") return "light";
  if (themePref === "dark") return "dark";
  if (
    typeof window !== "undefined" &&
    window.matchMedia("(prefers-color-scheme: light)").matches
  ) {
    return "light";
  }
  return "dark";
}

export function App() {
  const [loading, setLoading] = useState(true);
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [providers, setProviders] = useState<ProviderConfig[]>([]);
  const [sections, setSections] = useState<SidebarSection[]>([]);
  const [bots, setBots] = useState<Bot[]>([]);
  const [activeBotId, setActiveBotId] = useState<string | null>(null);
  const [activeView, setActiveView] = useState<MainView>("chat");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rightPanel, setRightPanel] = useState<RightPanelMode>("none");
  const [messagesByBot, setMessagesByBot] = useState<Record<string, ChatMessage[]>>({});
  const [liveStreams, setLiveStreams] = useState<Record<string, LiveStreamState>>({});
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>([]);
  const [showNewBot, setShowNewBot] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);
  const [updateInfo, setUpdateInfo] = useState<UpdateInfo | null>(null);
  const [agyStatus, setAgyStatus] = useState<AgyCliStatus | null>(null);
  const [agyUsage, setAgyUsage] = useState<AgyUsageReport | null>(null);
  const [todosByBot, setTodosByBot] = useState<Record<string, BotTodo[]>>({});
  const [teamEvents, setTeamEvents] = useState<TeamEvent[]>([]);
  const [sessionMetrics, setSessionMetrics] = useState<SessionMetrics>(EMPTY_SESSION_METRICS);
  const [liveMetricsByBot, setLiveMetricsByBot] = useState<
    Record<string, { tokensPerSec: number; outputTokens: number }>
  >({});
  const [customCommands, setCustomCommands] = useState<CustomCommand[]>([]);
  const [plugins, setPlugins] = useState<PluginConfig[]>([]);
  const [showSlashCommands, setShowSlashCommands] = useState(false);
  const [agyPopoverOpen, setAgyPopoverOpen] = useState(false);
  const [previewTarget, setPreviewTarget] = useState<PreviewTarget | null>(null);
  const [inspectorInitialTab, setInspectorInitialTab] = useState<
    "files" | "goals" | "activity" | "memory" | undefined
  >(undefined);

  const hasOverlayOpen =
    showNewBot || showPalette || showSlashCommands || agyPopoverOpen;

  useEffect(() => {
    if (rightPanel !== "preview" || activeView !== "chat" || !activeBotId) {
      api.previewBrowserHide().catch(() => {});
    }
  }, [rightPanel, activeView, activeBotId]);

  const refreshAgyUsage = useCallback(() => {
    api
      .getAgyUsage()
      .then(setAgyUsage)
      .catch(() => {});
  }, []);

  const refreshAgyStatus = useCallback(() => {
    api
      .checkAgyCli()
      .then((status) => {
        setAgyStatus(status);
        if (status.installed) {
          refreshAgyUsage();
        }
      })
      .catch(() => {});
  }, [refreshAgyUsage]);

  const loadMessages = useCallback(async (botId: string) => {
    try {
      const msgs = await api.getMessages(botId);
      setMessagesByBot((prev) => ({ ...prev, [botId]: msgs }));
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    api
      .getBootstrapState()
      .then((boot) => {
        setSettings(boot.settings);
        setProviders(boot.providers);
        setSections(boot.sections);
        setBots(boot.bots);
        setPendingApprovals(boot.pendingApprovals);
        if (boot.customCommands) setCustomCommands(boot.customCommands);
        if (boot.plugins) setPlugins(boot.plugins);
        if (boot.sessionMetrics) {
          setSessionMetrics(boot.sessionMetrics);
        }
        const firstId = boot.bots[0]?.id ?? null;
        setActiveBotId(firstId);
        if (firstId) loadMessages(firstId);
      })
      .finally(() => setLoading(false));

    api
      .getAllTodos()
      .then((rows) => {
        const grouped: Record<string, BotTodo[]> = {};
        for (const item of rows) {
          if (!grouped[item.botId]) grouped[item.botId] = [];
          grouped[item.botId].push(item);
        }
        setTodosByBot(grouped);
      })
      .catch(() => {});

    api
      .getTeamEvents()
      .then(setTeamEvents)
      .catch(() => {});

    // Quiet background update & AGY CLI check
    refreshAgyStatus();
    const timer = setTimeout(() => {
      api
        .checkForUpdates()
        .then(setUpdateInfo)
        .catch(() => {});
    }, 1800);
    return () => clearTimeout(timer);
  }, [loadMessages, refreshAgyStatus]);

  const effectiveTheme = resolveTheme(settings?.theme || "dark");
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", effectiveTheme);
  }, [effectiveTheme]);

  useEffect(() => {
    if (activeBotId && !messagesByBot[activeBotId]) {
      loadMessages(activeBotId);
    }
  }, [activeBotId, messagesByBot, loadMessages]);

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowPalette((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "b") {
        e.preventDefault();
        setSidebarCollapsed((v) => !v);
      } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "n") {
        e.preventDefault();
        setShowNewBot(true);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  useEffect(() => {
    const unsubs: (() => void)[] = [];

    listen<{ botId: string; status: string }>("bot:status", (e) => {
      const { botId, status } = e.payload;
      setBots((prev) =>
        prev.map((b) => (b.id === botId ? { ...b, status } : b))
      );
    }).then((u) => unsubs.push(u));

    listen<ChatMessage>("chat:message_added", (e) => {
      const msg = e.payload;
      setMessagesByBot((prev) => {
        const list = prev[msg.botId] || [];
        if (list.some((m) => m.id === msg.id)) return prev;
        return { ...prev, [msg.botId]: [...list, msg] };
      });
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; token: string }>("chat:token", (e) => {
      const { botId, token } = e.payload;
      setLiveStreams((prev) => {
        const cur = prev[botId] || {
          botId,
          content: "",
          reasoning: "",
          progressNotes: [],
          traces: [],
          startedAt: Date.now(),
        };
        return { ...prev, [botId]: { ...cur, content: cur.content + token } };
      });
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; token: string }>("chat:reasoning", (e) => {
      const { botId, token } = e.payload;
      setLiveStreams((prev) => {
        const cur = prev[botId] || {
          botId,
          content: "",
          reasoning: "",
          progressNotes: [],
          traces: [],
          startedAt: Date.now(),
        };
        return { ...prev, [botId]: { ...cur, reasoning: cur.reasoning + token } };
      });
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; text: string }>("chat:step_progress", (e) => {
      const { botId, text } = e.payload;
      setLiveStreams((prev) => {
        const cur = prev[botId] || {
          botId,
          content: "",
          reasoning: "",
          progressNotes: [],
          traces: [],
          startedAt: Date.now(),
        };
        return {
          ...prev,
          [botId]: {
            ...cur,
            content: "",
            progressNotes: text.trim() ? [...cur.progressNotes, text.trim()] : cur.progressNotes,
          },
        };
      });
    }).then((u) => unsubs.push(u));

    listen<ToolExecutionRecord>("chat:tool_start", (e) => {
      const rec = e.payload;
      setLiveStreams((prev) => {
        const cur = prev[rec.botId] || {
          botId: rec.botId,
          content: "",
          reasoning: "",
          progressNotes: [],
          traces: [],
          startedAt: Date.now(),
        };
        const nextTrace: InlineToolTrace = {
          id: rec.id,
          toolName: rec.toolName,
          argumentsJson: rec.argumentsJson,
          output: "",
          status: rec.status,
          durationMs: 0,
        };
        return {
          ...prev,
          [rec.botId]: { ...cur, traces: [...cur.traces, nextTrace] },
        };
      });
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; trace: InlineToolTrace }>("chat:tool_result", (e) => {
      const { botId, trace } = e.payload;
      setLiveStreams((prev) => {
        const cur = prev[botId];
        if (!cur) return prev;
        const exists = cur.traces.some((t) => t.id === trace.id);
        const traces = exists
          ? cur.traces.map((t) => (t.id === trace.id ? trace : t))
          : [...cur.traces, trace];
        return { ...prev, [botId]: { ...cur, traces } };
      });
    }).then((u) => unsubs.push(u));

    listen<PendingApproval>("chat:approval_required", (e) => {
      const app = e.payload;
      setPendingApprovals((prev) =>
        prev.some((x) => x.id === app.id) ? prev : [...prev, app]
      );
    }).then((u) => unsubs.push(u));

    listen<{ id: string }>("chat:approval_resolved", (e) => {
      setPendingApprovals((prev) => prev.filter((x) => x.id !== e.payload.id));
    }).then((u) => unsubs.push(u));

    listen<ChatMessage>("chat:done", (e) => {
      const msg = e.payload;
      setLiveStreams((prev) => {
        const next = { ...prev };
        delete next[msg.botId];
        return next;
      });
      setLiveMetricsByBot((prev) => {
        if (!prev[msg.botId]) return prev;
        const next = { ...prev };
        delete next[msg.botId];
        return next;
      });
      setMessagesByBot((prev) => {
        const list = prev[msg.botId] || [];
        if (list.some((m) => m.id === msg.id)) return prev;
        return { ...prev, [msg.botId]: [...list, msg] };
      });
      if (msg.providerUsed === "agy-cli") {
        api.getAgyUsage().then(setAgyUsage).catch(() => {});
      }
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; error: string }>("chat:error", (e) => {
      setLiveStreams((prev) => {
        const next = { ...prev };
        delete next[e.payload.botId];
        return next;
      });
      setLiveMetricsByBot((prev) => {
        if (!prev[e.payload.botId]) return prev;
        const next = { ...prev };
        delete next[e.payload.botId];
        return next;
      });
      setErrorBanner(e.payload.error);
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; todos: BotTodo[] }>("bot:todos_updated", (e) => {
      const { botId, todos } = e.payload;
      setTodosByBot((prev) => ({ ...prev, [botId]: todos }));
    }).then((u) => unsubs.push(u));

    listen<TeamEvent>("team:event", (e) => {
      const ev = e.payload;
      setTeamEvents((prev) => [ev, ...prev.filter((x) => x.id !== ev.id)].slice(0, 120));
    }).then((u) => unsubs.push(u));

    listen<SessionMetrics>("session:metrics", (e) => {
      setSessionMetrics(e.payload);
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; tokensPerSec: number; outputTokens: number }>(
      "chat:metrics",
      (e) => {
        const { botId, tokensPerSec, outputTokens } = e.payload;
        setLiveMetricsByBot((prev) => ({
          ...prev,
          [botId]: { tokensPerSec, outputTokens },
        }));
      }
    ).then((u) => unsubs.push(u));

    listen("app:open_command_palette", () => {
      setShowPalette(true);
    }).then((u) => unsubs.push(u));

    listen("bots:updated", () => {
      api
        .listBots()
        .then(setBots)
        .catch(() => {});
    }).then((u) => unsubs.push(u));

    return () => {
      unsubs.forEach((u) => u());
    };
  }, []);

  const activeBot = useMemo(
    () => (activeBotId ? bots.find((b) => b.id === activeBotId) : null) || bots[0] || null,
    [bots, activeBotId]
  );

  const hasConfiguredProvider = useMemo(
    () =>
      (settings?.engineMode === "agy" && Boolean(agyStatus?.installed)) ||
      providers.some(
        (p) =>
          p.enabled &&
          (p.apiKey.trim().length > 0 ||
            p.kind === "ollama" ||
            p.kind === "lmstudio")
      ),
    [providers, settings?.engineMode, agyStatus?.installed]
  );

  const handleToggleEngineMode = async (mode: "api" | "agy") => {
    if (!settings) return;
    const saved = await api.saveSettings({ ...settings, engineMode: mode });
    setSettings(saved);
    if (mode === "agy" && !agyStatus) {
      refreshAgyStatus();
    }
  };

  const handleSendMessage = async (text: string, attachments?: AttachmentUpload[]) => {
    if (!activeBot) return;
    setErrorBanner(null);
    setLiveStreams((prev) => ({
      ...prev,
      [activeBot.id]: {
        botId: activeBot.id,
        content: "",
        reasoning: "",
        progressNotes: [],
        traces: [],
        startedAt: Date.now(),
      },
    }));
    try {
      await api.sendMessage(activeBot.id, text, attachments);
    } catch (err) {
      setLiveStreams((prev) => {
        const next = { ...prev };
        delete next[activeBot.id];
        return next;
      });
      setErrorBanner(String(err));
    }
  };

  const openPreviewUrl = useCallback((url: string) => {
    let clean = url.trim();
    if (clean.startsWith("localhost")) clean = `http://${clean}`;
    setPreviewTarget({ mode: "url", url: clean });
    setRightPanel("preview");
    setActiveView("chat");
  }, []);

  const openPreviewFile = useCallback((relativePath: string) => {
    setPreviewTarget({ mode: "file", relativePath });
    setRightPanel("preview");
    setActiveView("chat");
  }, []);

  const handleToggleTheme = async () => {
    if (!settings) return;
    const nextTheme = effectiveTheme === "dark" ? "light" : "dark";
    const saved = await api.saveSettings({ ...settings, theme: nextTheme });
    setSettings(saved);
  };

  const handleTogglePin = async (bot: Bot) => {
    const updated = await api.updateBot({
      id: bot.id,
      name: bot.name,
      role: bot.role,
      avatarShape: bot.avatarShape,
      accentColor: bot.accentColor,
      sectionId: bot.sectionId,
      isPinned: !bot.isPinned,
      systemPrompt: bot.systemPrompt,
      providerId: bot.providerId,
      model: bot.model,
      temperature: bot.temperature,
      maxSteps: bot.maxSteps,
      workspaceDir: bot.workspaceDir,
      approvalMode: bot.approvalMode,
      enabledTools: bot.enabledTools,
      reasoningEffort: bot.reasoningEffort ?? null,
    });
    setBots((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  };

  const handleQuickSwitchModel = async (
    providerId: string | null,
    model: string | null,
    reasoningEffort?: string | null
  ) => {
    if (!activeBot) return;
    const nextEffort =
      reasoningEffort !== undefined ? reasoningEffort : activeBot.reasoningEffort ?? null;
    const updated = await api.updateBot({
      id: activeBot.id,
      name: activeBot.name,
      role: activeBot.role,
      avatarShape: activeBot.avatarShape,
      accentColor: activeBot.accentColor,
      sectionId: activeBot.sectionId,
      isPinned: activeBot.isPinned,
      systemPrompt: activeBot.systemPrompt,
      providerId,
      model,
      temperature: activeBot.temperature,
      maxSteps: activeBot.maxSteps,
      workspaceDir: activeBot.workspaceDir,
      approvalMode: activeBot.approvalMode,
      enabledTools: activeBot.enabledTools,
      reasoningEffort: nextEffort,
    });
    setBots((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  };

  const handleRunBuiltinSlashCommand = async (name: string, args: string) => {
    switch (name) {
      case "preview": {
        const trimmed = args.trim();
        if (!trimmed) {
          setRightPanel((cur) => (cur === "preview" ? "none" : "preview"));
          return;
        }
        if (
          trimmed.startsWith("http://") ||
          trimmed.startsWith("https://") ||
          trimmed.startsWith("localhost")
        ) {
          openPreviewUrl(trimmed);
        } else {
          openPreviewFile(trimmed);
        }
        return;
      }
      case "clear": {
        if (activeBot) {
          await api.clearMessages(activeBot.id);
          setMessagesByBot((prev) => ({ ...prev, [activeBot.id]: [] }));
        }
        return;
      }
      case "files":
        setInspectorInitialTab("files");
        setRightPanel("computer");
        return;
      case "goals":
        setInspectorInitialTab("goals");
        setRightPanel("computer");
        return;
      case "overview":
        setActiveView("overview");
        return;
      case "plugins":
        setActiveView("plugins");
        return;
      case "commands":
        setShowSlashCommands(true);
        return;
      case "new":
        setShowNewBot(true);
        return;
      case "effort": {
        if (!activeBot) return;
        const clean = args.trim().toLowerCase();
        const valid = ["auto", "low", "medium", "high", "xhigh", "max"].includes(clean)
          ? clean
          : "high";
        const usingAgy =
          activeBot.providerId === "agy-cli" ||
          (!activeBot.providerId && settings?.engineMode === "agy");
        if (usingAgy && agyStatus?.models?.length) {
          const parsed = parseModelEffort(activeBot.model);
          const groups = groupAgyModels(agyStatus.models);
          const grp = groups.find((g) => g.familyId === parsed.familyId);
          if (grp && valid !== "auto") {
            const res = resolveVariantForEffort(grp, valid as EffortLevel);
            await handleQuickSwitchModel("agy-cli", res.modelId, res.snappedEffort);
            return;
          }
        }
        await handleQuickSwitchModel(
          activeBot.providerId,
          activeBot.model,
          valid === "auto" ? null : valid
        );
        return;
      }
    }
  };

  const handleToggleSectionCollapse = async (sec: SidebarSection) => {
    const next = { ...sec, collapsed: !sec.collapsed };
    setSections((prev) => prev.map((s) => (s.id === sec.id ? next : s)));
    await api.updateSection(next);
  };

  const handleCreateSection = async (name: string) => {
    const sec = await api.createSection(name);
    setSections((prev) => [...prev, sec]);
  };

  const handleDeleteSection = async (id: string) => {
    await api.deleteSection(id);
    const boot = await api.getBootstrapState();
    setSections(boot.sections);
    setBots(boot.bots);
  };

  if (loading || !settings) {
    return (
      <div
        className="flex h-screen w-screen items-center justify-center text-xs"
        style={{ backgroundColor: "var(--bg-app)", color: "var(--text-muted)" }}
      >
        Starting Michi Bot...
      </div>
    );
  }

  return (
    <div className="flex h-screen w-screen flex-col overflow-hidden">
      <TitleBar
        sidebarCollapsed={sidebarCollapsed}
        onToggleSidebar={() => setSidebarCollapsed((v) => !v)}
        onOpenCommandPalette={() => setShowPalette(true)}
        effectiveTheme={effectiveTheme}
        onToggleTheme={handleToggleTheme}
        pendingApprovalCount={pendingApprovals.length}
        onJumpToApprovals={() => {
          const first = pendingApprovals[0];
          if (first) {
            setActiveBotId(first.botId);
            setActiveView("chat");
          }
        }}
        updateInfo={updateInfo}
        onOpenUpdates={() => setActiveView("settings")}
        engineMode={settings.engineMode}
        onToggleEngineMode={handleToggleEngineMode}
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!sidebarCollapsed && (
          <Sidebar
            bots={bots}
            sections={sections}
            activeBotId={activeBot?.id ?? null}
            activeView={activeView}
            pendingApprovals={pendingApprovals}
            hasConfiguredProvider={hasConfiguredProvider}
            updateAvailable={Boolean(updateInfo?.updateAvailable)}
            enabledPluginsCount={plugins.filter((p) => p.enabled).length}
            onSelectBot={(id) => {
              setActiveBotId(id);
              setActiveView("chat");
              setErrorBanner(null);
            }}
            onSelectView={(view) => setActiveView(view)}
            onOpenNewBot={() => setShowNewBot(true)}
            onOpenBotDetails={(id) => {
              setActiveBotId(id);
              setActiveView("chat");
              setRightPanel("details");
            }}
            onTogglePin={handleTogglePin}
            onToggleSectionCollapse={handleToggleSectionCollapse}
            onCreateSection={handleCreateSection}
            onDeleteSection={handleDeleteSection}
          />
        )}

        {activeView === "chat" && !activeBot && (
          <div
            className="animate-pop-in flex flex-1 flex-col items-center justify-center p-8 text-center"
            style={{ backgroundColor: "var(--bg-app)" }}
          >
            <img
              src={MICHI_LOGO}
              alt="Michi Bot"
              draggable={false}
              className="h-16 w-16 rounded-xl border object-cover"
              style={{
                borderColor: "var(--border-strong)",
                boxShadow: "var(--shadow-sm)",
              }}
            />
            <h1
              className="mt-5 text-[18px] font-semibold tracking-[-0.02em]"
              style={{ color: "var(--text-primary)" }}
            >
              Michi Bot
            </h1>
            <p
              className="mt-1.5 max-w-sm text-[12px] leading-relaxed"
              style={{ color: "var(--text-secondary)" }}
            >
              Create a dedicated AI bot with its own workspace, instructions, tools, and model routing.
            </p>
            <div className="mt-6 flex items-center gap-2">
              <button
                onClick={() => setShowNewBot(true)}
                className="btn-primary flex items-center gap-2 rounded-lg px-4 py-2 text-[12px] font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Create Bot</span>
              </button>
              {!hasConfiguredProvider && (
                <button
                  onClick={() => setActiveView("providers")}
                  className="btn-secondary flex items-center gap-2 rounded-lg px-4 py-2 text-[12px] font-medium"
                >
                  <Cpu className="h-3.5 w-3.5" />
                  <span>API Providers</span>
                </button>
              )}
            </div>
          </div>
        )}

        {activeView === "chat" && activeBot && (
          <>
            <ChatPane
              bot={activeBot}
              bots={bots}
              messages={messagesByBot[activeBot.id] || []}
              todos={todosByBot[activeBot.id] || []}
              liveStream={liveStreams[activeBot.id] || null}
              pendingApprovals={pendingApprovals}
              providers={providers}
              customCommands={customCommands}
              defaultProviderId={settings.defaultProviderId}
              defaultModel={settings.defaultModel}
              engineMode={settings.engineMode}
              agyStatus={agyStatus}
              agyDefaultModel={settings.agyDefaultModel}
              agyEffort={settings.agyEffort}
              hasConfiguredProvider={hasConfiguredProvider}
              rightPanel={rightPanel}
              errorBanner={errorBanner}
              onDismissError={() => setErrorBanner(null)}
              onSendMessage={handleSendMessage}
              onStopRun={() => api.stopBotRun(activeBot.id)}
              onClearChat={async () => {
                await api.clearMessages(activeBot.id);
                setMessagesByBot((prev) => ({ ...prev, [activeBot.id]: [] }));
              }}
              onResolveApproval={async (id, decision) => {
                await api.resolveApproval(id, decision);
                setPendingApprovals((prev) => prev.filter((x) => x.id !== id));
              }}
              onToggleRightPanel={setRightPanel}
              onQuickSwitchModel={handleQuickSwitchModel}
              onSelectBot={(id) => {
                setActiveBotId(id);
                setActiveView("chat");
              }}
              onRefreshAgy={refreshAgyStatus}
              onOpenProviders={() => setActiveView("providers")}
              onOpenSettings={() => setActiveView("settings")}
              onOpenSlashCommands={() => setShowSlashCommands(true)}
              onRunBuiltinSlashCommand={handleRunBuiltinSlashCommand}
              onOpenPreviewUrl={openPreviewUrl}
              onOpenPreviewFile={openPreviewFile}
            />

            {rightPanel === "computer" && (
              <InspectorPane
                bot={activeBot}
                todos={todosByBot[activeBot.id] || []}
                initialTab={inspectorInitialTab}
                onPreviewFile={openPreviewFile}
                onClose={() => {
                  setInspectorInitialTab(undefined);
                  setRightPanel("none");
                }}
              />
            )}

            {rightPanel === "preview" && (
              <PreviewPane
                bot={activeBot}
                target={previewTarget}
                hiddenByOverlay={hasOverlayOpen || activeView !== "chat"}
                onChangeTarget={setPreviewTarget}
                onClose={() => setRightPanel("none")}
              />
            )}

            {rightPanel === "details" && (
              <BotDetailsDrawer
                bot={activeBot}
                sections={sections}
                providers={providers}
                agyStatus={agyStatus}
                onClose={() => setRightPanel("none")}
                onUpdated={(updated) =>
                  setBots((prev) =>
                    prev.map((b) => (b.id === updated.id ? updated : b))
                  )
                }
                onDeleted={(deletedId) => {
                  const remaining = bots.filter((b) => b.id !== deletedId);
                  setBots(remaining);
                  setActiveBotId(remaining[0]?.id ?? null);
                  setRightPanel("none");
                }}
              />
            )}
          </>
        )}

        {activeView === "overview" && (
          <AgentOverview
            bots={bots}
            todosByBot={todosByBot}
            teamEvents={teamEvents}
            providers={providers}
            engineMode={settings.engineMode}
            onSelectBot={(id) => {
              setActiveBotId(id);
              setActiveView("chat");
            }}
            onOpenNewBot={() => setShowNewBot(true)}
          />
        )}

        {activeView === "routines" && (
          <RoutinesView
            bots={bots}
            onOpenBotChat={(botId) => {
              setActiveBotId(botId);
              setActiveView("chat");
            }}
          />
        )}

        {activeView === "providers" && (
          <ProvidersView
            providers={providers}
            settings={settings}
            onProvidersChanged={setProviders}
            onSettingsChanged={setSettings}
          />
        )}

        {activeView === "plugins" && (
          <PluginsView
            plugins={plugins}
            onPluginsChanged={setPlugins}
          />
        )}

        {activeView === "settings" && (
          <SettingsView
            settings={settings}
            providers={providers}
            updateInfo={updateInfo}
            agyStatus={agyStatus}
            onRefreshAgy={refreshAgyStatus}
            onUpdateInfoChanged={setUpdateInfo}
            onSettingsChanged={setSettings}
            onOpenSlashCommands={() => setShowSlashCommands(true)}
          />
        )}
      </div>

      <TelemetryBar
        activeBotId={activeBot?.id ?? null}
        isStreaming={Boolean(activeBot && liveStreams[activeBot.id])}
        liveStreamMetrics={activeBot ? liveMetricsByBot[activeBot.id] || null : null}
        sessionMetrics={sessionMetrics}
        agyStatus={agyStatus}
        agyUsage={agyUsage}
        onRefreshAgyUsage={refreshAgyUsage}
        onPopoverOpenChange={setAgyPopoverOpen}
      />

      {showNewBot && (
        <NewBotModal
          sections={sections}
          onClose={() => setShowNewBot(false)}
          onCreated={(bot) => {
            setBots((prev) => [...prev, bot]);
            setActiveBotId(bot.id);
            setActiveView("chat");
            setShowNewBot(false);
          }}
        />
      )}

      {showPalette && (
        <CommandPalette
          bots={bots}
          onClose={() => setShowPalette(false)}
          onSelectBot={(id) => {
            setActiveBotId(id);
            setActiveView("chat");
          }}
          onSelectView={(view) => setActiveView(view)}
          onOpenNewBot={() => setShowNewBot(true)}
          onToggleComputer={() => {
            setActiveView("chat");
            setRightPanel((m) => (m === "computer" ? "none" : "computer"));
          }}
          onTogglePreview={() => {
            setActiveView("chat");
            setRightPanel((m) => (m === "preview" ? "none" : "preview"));
          }}
          onOpenSlashCommands={() => setShowSlashCommands(true)}
        />
      )}

      {showSlashCommands && (
        <SlashCommandsModal
          commands={customCommands}
          onClose={() => setShowSlashCommands(false)}
          onChanged={setCustomCommands}
        />
      )}
    </div>
  );
}

export default App;
