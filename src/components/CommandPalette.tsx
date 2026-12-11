import React, { useEffect, useMemo, useState } from "react";
import { Search, Plus, Clock, Cpu, Settings, Terminal, Network, Plug, Globe, Slash } from "lucide-react";
import type { Bot, MainView } from "../types";
import { BotAvatar } from "../lib/avatars";

interface CommandPaletteProps {
  bots: Bot[];
  onClose: () => void;
  onSelectBot: (botId: string) => void;
  onSelectView: (view: MainView) => void;
  onOpenNewBot: () => void;
  onToggleComputer: () => void;
  onTogglePreview?: () => void;
  onOpenSlashCommands?: () => void;
}

interface PaletteItem {
  id: string;
  label: string;
  sub: string;
  icon: React.ReactNode;
  action: () => void;
}

export const CommandPalette: React.FC<CommandPaletteProps> = ({
  bots,
  onClose,
  onSelectBot,
  onSelectView,
  onOpenNewBot,
  onToggleComputer,
  onTogglePreview,
  onOpenSlashCommands,
}) => {
  const [query, setQuery] = useState("");
  const [idx, setIdx] = useState(0);

  const items: PaletteItem[] = useMemo(() => {
    const botItems: PaletteItem[] = bots.map((b) => ({
      id: `bot-${b.id}`,
      label: b.name,
      sub: b.role,
      icon: <BotAvatar shape={b.avatarShape} size="xs" />,
      action: () => {
        onSelectBot(b.id);
        onClose();
      },
    }));

    const cmdItems: PaletteItem[] = [
      {
        id: "cmd-new-bot",
        label: "Create New Bot",
        sub: "Add a custom Michi Bot or import a JSON template",
        icon: <Plus className="h-4 w-4" />,
        action: () => {
          onClose();
          onOpenNewBot();
        },
      },
      {
        id: "cmd-computer",
        label: "Toggle Bot Computer Panel",
        sub: "Inspect workspace files, tool logs, and persistent memory",
        icon: <Terminal className="h-4 w-4" />,
        action: () => {
          onToggleComputer();
          onClose();
        },
      },
      ...(onTogglePreview
        ? [
            {
              id: "cmd-preview",
              label: "Toggle Preview Browser Sidebar",
              sub: "Preview localhost web apps, HTML, images, PDFs, or workspace files",
              icon: <Globe className="h-4 w-4" />,
              action: () => {
                onTogglePreview();
                onClose();
              },
            },
          ]
        : []),
      ...(onOpenSlashCommands
        ? [
            {
              id: "cmd-slash",
              label: "Manage Custom / Commands",
              sub: "Create and edit reusable slash prompt shortcuts",
              icon: <Slash className="h-4 w-4" />,
              action: () => {
                onClose();
                onOpenSlashCommands();
              },
            },
          ]
        : []),
      {
        id: "cmd-plugins",
        label: "Open Plugins & Integrations",
        sub: "Connect Gmail, Google Calendar, GitHub, Notion, Slack, Discord, Linear",
        icon: <Plug className="h-4 w-4" />,
        action: () => {
          onSelectView("plugins");
          onClose();
        },
      },
      {
        id: "cmd-overview",
        label: "Open Agents Overview",
        sub: "Swarm topology, inter-agent messages, and bot goals",
        icon: <Network className="h-4 w-4" />,
        action: () => {
          onSelectView("overview");
          onClose();
        },
      },
      {
        id: "cmd-routines",
        label: "Open Scheduled Routines",
        sub: "Manage interval, daily, and cron automations",
        icon: <Clock className="h-4 w-4" />,
        action: () => {
          onSelectView("routines");
          onClose();
        },
      },
      {
        id: "cmd-providers",
        label: "Open API Providers",
        sub: "Configure OpenAI, Anthropic, Gemini, xAI, OpenRouter, Ollama",
        icon: <Cpu className="h-4 w-4" />,
        action: () => {
          onSelectView("providers");
          onClose();
        },
      },
      {
        id: "cmd-settings",
        label: "Open Settings & Updates",
        sub: "App updates, theme, global hotkey, tray & notifications",
        icon: <Settings className="h-4 w-4" />,
        action: () => {
          onSelectView("settings");
          onClose();
        },
      },
    ];

    const all = [...botItems, ...cmdItems];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (i) =>
        i.label.toLowerCase().includes(q) || i.sub.toLowerCase().includes(q)
    );
  }, [bots, query, onClose, onSelectBot, onSelectView, onOpenNewBot, onToggleComputer]);

  useEffect(() => {
    setIdx(0);
  }, [query]);

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      onClose();
    } else if (e.key === "ArrowDown") {
      e.preventDefault();
      setIdx((i) => (items.length ? (i + 1) % items.length : 0));
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setIdx((i) => (items.length ? (i - 1 + items.length) % items.length : 0));
    } else if (e.key === "Enter" && items[idx]) {
      e.preventDefault();
      items[idx].action();
    }
  };

  return (
    <div
      onClick={onClose}
      className="animate-fade-in fixed inset-0 z-50 flex items-start justify-center bg-black/60 p-4 pt-[14vh] backdrop-blur-sm"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="animate-pop-in w-full max-w-lg overflow-hidden rounded-2xl border"
        style={{
          backgroundColor: "var(--bg-elevated)",
          borderColor: "var(--border-strong)",
          boxShadow: "var(--shadow-popover)",
        }}
      >
        <div
          className="flex items-center gap-2.5 border-b px-4 py-3"
          style={{ borderColor: "var(--border-subtle)" }}
        >
          <Search className="h-4 w-4 shrink-0" style={{ color: "var(--text-muted)" }} />
          <input
            autoFocus
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Jump to bot, view, or command..."
            className="w-full bg-transparent text-sm outline-none placeholder:text-[var(--text-muted)]"
            style={{ color: "var(--text-primary)" }}
          />
          <kbd
            className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-muted)",
            }}
          >
            ESC
          </kbd>
        </div>

        <div className="max-h-80 overflow-y-auto p-1.5">
          {items.length === 0 ? (
            <div className="py-6 text-center text-xs" style={{ color: "var(--text-muted)" }}>
              No matching bots or commands.
            </div>
          ) : (
            items.map((item, i) => (
              <button
                key={item.id}
                onClick={item.action}
                onMouseEnter={() => setIdx(i)}
                className="flex w-full items-center gap-3 rounded-xl px-3 py-2 text-left transition-colors"
                style={{
                  backgroundColor: i === idx ? "var(--bg-hover)" : "transparent",
                }}
              >
                <span className="flex h-7 w-7 shrink-0 items-center justify-center" style={{ color: "var(--text-secondary)" }}>
                  {item.icon}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="truncate text-xs font-medium" style={{ color: "var(--text-primary)" }}>
                    {item.label}
                  </div>
                  <div className="truncate text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {item.sub}
                  </div>
                </div>
              </button>
            ))
          )}
        </div>
      </div>
    </div>
  );
};
