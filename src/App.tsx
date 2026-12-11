import { useCallback, useEffect, useMemo, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import type {
  AppSettings,
  Bot,
  ChatMessage,
  InlineToolTrace,
  MainView,
  PendingApproval,
  ProviderConfig,
  RightPanelMode,
  SidebarSection,
  ToolExecutionRecord,
} from "./types";
import { api } from "./lib/api";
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
  const [activeBotId, setActiveBotId] = useState<string>("bot-michi");
  const [activeView, setActiveView] = useState<MainView>("chat");
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [rightPanel, setRightPanel] = useState<RightPanelMode>("none");
  const [messagesByBot, setMessagesByBot] = useState<Record<string, ChatMessage[]>>({});
  const [liveStreams, setLiveStreams] = useState<Record<string, LiveStreamState>>({});
  const [pendingApprovals, setPendingApprovals] = useState<PendingApproval[]>([]);
  const [showNewBot, setShowNewBot] = useState(false);
  const [showPalette, setShowPalette] = useState(false);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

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
        const firstId =
          boot.bots.find((b) => b.isPrimary)?.id || boot.bots[0]?.id || "bot-michi";
        setActiveBotId(firstId);
        loadMessages(firstId);
      })
      .finally(() => setLoading(false));
  }, [loadMessages]);

  // Apply theme attribute to document root
  const effectiveTheme = resolveTheme(settings?.theme || "dark");
  useEffect(() => {
    document.documentElement.setAttribute("data-theme", effectiveTheme);
  }, [effectiveTheme]);

  // Load messages whenever switching active bot
  useEffect(() => {
    if (activeBotId && !messagesByBot[activeBotId]) {
      loadMessages(activeBotId);
    }
  }, [activeBotId, messagesByBot, loadMessages]);

  // Global keyboard shortcuts (Ctrl+K, Ctrl+B, Ctrl+N)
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

  // Subscribe to Tauri backend real-time events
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
        const cur = prev[botId] || { botId, content: "", reasoning: "", traces: [] };
        return { ...prev, [botId]: { ...cur, content: cur.content + token } };
      });
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; token: string }>("chat:reasoning", (e) => {
      const { botId, token } = e.payload;
      setLiveStreams((prev) => {
        const cur = prev[botId] || { botId, content: "", reasoning: "", traces: [] };
        return { ...prev, [botId]: { ...cur, reasoning: cur.reasoning + token } };
      });
    }).then((u) => unsubs.push(u));

    listen<ToolExecutionRecord>("chat:tool_start", (e) => {
      const rec = e.payload;
      setLiveStreams((prev) => {
        const cur = prev[rec.botId] || {
          botId: rec.botId,
          content: "",
          reasoning: "",
          traces: [],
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
      setMessagesByBot((prev) => {
        const list = prev[msg.botId] || [];
        if (list.some((m) => m.id === msg.id)) return prev;
        return { ...prev, [msg.botId]: [...list, msg] };
      });
    }).then((u) => unsubs.push(u));

    listen<{ botId: string; error: string }>("chat:error", (e) => {
      setLiveStreams((prev) => {
        const next = { ...prev };
        delete next[e.payload.botId];
        return next;
      });
      setErrorBanner(e.payload.error);
    }).then((u) => unsubs.push(u));

    listen("app:open_command_palette", () => {
      setShowPalette(true);
    }).then((u) => unsubs.push(u));

    return () => {
      unsubs.forEach((u) => u());
    };
  }, []);

  const activeBot = useMemo(
    () => bots.find((b) => b.id === activeBotId) || bots[0] || null,
    [bots, activeBotId]
  );

  const hasConfiguredProvider = useMemo(
    () =>
      providers.some(
        (p) =>
          p.enabled &&
          (p.apiKey.trim().length > 0 ||
            p.kind === "ollama" ||
            p.kind === "lmstudio")
      ),
    [providers]
  );

  const handleSendMessage = async (text: string) => {
    if (!activeBot) return;
    setErrorBanner(null);
    setLiveStreams((prev) => ({
      ...prev,
      [activeBot.id]: {
        botId: activeBot.id,
        content: "",
        reasoning: "",
        traces: [],
      },
    }));
    try {
      await api.sendMessage(activeBot.id, text);
    } catch (err) {
      setLiveStreams((prev) => {
        const next = { ...prev };
        delete next[activeBot.id];
        return next;
      });
      setErrorBanner(String(err));
    }
  };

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
    });
    setBots((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
  };

  const handleQuickSwitchModel = async (
    providerId: string | null,
    model: string | null
  ) => {
    if (!activeBot) return;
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
    });
    setBots((prev) => prev.map((b) => (b.id === updated.id ? updated : b)));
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
      />

      <div className="flex min-h-0 flex-1 overflow-hidden">
        {!sidebarCollapsed && (
          <Sidebar
            bots={bots}
            sections={sections}
            activeBotId={activeBotId}
            activeView={activeView}
            pendingApprovals={pendingApprovals}
            hasConfiguredProvider={hasConfiguredProvider}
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

        {activeView === "chat" && activeBot && (
          <>
            <ChatPane
              bot={activeBot}
              messages={messagesByBot[activeBot.id] || []}
              liveStream={liveStreams[activeBot.id] || null}
              pendingApprovals={pendingApprovals}
              providers={providers}
              defaultProviderId={settings.defaultProviderId}
              defaultModel={settings.defaultModel}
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
              onOpenProviders={() => setActiveView("providers")}
            />

            {rightPanel === "computer" && (
              <InspectorPane
                bot={activeBot}
                onClose={() => setRightPanel("none")}
              />
            )}

            {rightPanel === "details" && (
              <BotDetailsDrawer
                bot={activeBot}
                sections={sections}
                providers={providers}
                onClose={() => setRightPanel("none")}
                onUpdated={(updated) =>
                  setBots((prev) =>
                    prev.map((b) => (b.id === updated.id ? updated : b))
                  )
                }
                onDeleted={(deletedId) => {
                  const remaining = bots.filter((b) => b.id !== deletedId);
                  setBots(remaining);
                  setActiveBotId(remaining[0]?.id || "bot-michi");
                  setRightPanel("none");
                }}
              />
            )}
          </>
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

        {activeView === "settings" && (
          <SettingsView
            settings={settings}
            providers={providers}
            onSettingsChanged={setSettings}
          />
        )}
      </div>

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
        />
      )}
    </div>
  );
}

export default App;
