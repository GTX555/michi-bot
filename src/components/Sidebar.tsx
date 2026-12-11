import React, { useMemo, useState } from "react";
import {
  Plus,
  Search,
  Pin,
  PinOff,
  ChevronDown,
  ChevronRight,
  Clock,
  Cpu,
  Settings,
  SlidersHorizontal,
  FolderPlus,
  ShieldAlert,
  Trash2,
} from "lucide-react";
import type { Bot, MainView, PendingApproval, SidebarSection } from "../types";
import { BotAvatar } from "../lib/avatars";

interface SidebarProps {
  bots: Bot[];
  sections: SidebarSection[];
  activeBotId: string;
  activeView: MainView;
  pendingApprovals: PendingApproval[];
  hasConfiguredProvider: boolean;
  onSelectBot: (botId: string) => void;
  onSelectView: (view: MainView) => void;
  onOpenNewBot: () => void;
  onOpenBotDetails: (botId: string) => void;
  onTogglePin: (bot: Bot) => void;
  onToggleSectionCollapse: (sec: SidebarSection) => void;
  onCreateSection: (name: string) => void;
  onDeleteSection: (id: string) => void;
}

function statusSubtitle(bot: Bot): { text: string; highlight?: string } {
  switch (bot.status) {
    case "thinking":
      return { text: "Thinking...", highlight: "#22D3EE" };
    case "running":
      return { text: "Running tool...", highlight: "#34D399" };
    case "awaiting_approval":
      return { text: "Needs approval", highlight: "#F59E0B" };
    default:
      return { text: bot.role };
  }
}

export const Sidebar: React.FC<SidebarProps> = ({
  bots,
  sections,
  activeBotId,
  activeView,
  pendingApprovals,
  hasConfiguredProvider,
  onSelectBot,
  onSelectView,
  onOpenNewBot,
  onOpenBotDetails,
  onTogglePin,
  onToggleSectionCollapse,
  onCreateSection,
  onDeleteSection,
}) => {
  const [filter, setFilter] = useState("");
  const [addingSection, setAddingSection] = useState(false);
  const [newSectionName, setNewSectionName] = useState("");

  const filteredBots = useMemo(() => {
    const q = filter.trim().toLowerCase();
    if (!q) return bots;
    return bots.filter(
      (b) =>
        b.name.toLowerCase().includes(q) ||
        b.role.toLowerCase().includes(q)
    );
  }, [bots, filter]);

  const pinnedBots = useMemo(
    () => filteredBots.filter((b) => b.isPrimary || b.isPinned),
    [filteredBots]
  );

  const handleAddSection = (e: React.FormEvent) => {
    e.preventDefault();
    if (newSectionName.trim()) {
      onCreateSection(newSectionName.trim());
      setNewSectionName("");
      setAddingSection(false);
    }
  };

  const renderBotRow = (bot: Bot) => {
    const isSelected = activeView === "chat" && bot.id === activeBotId;
    const sub = statusSubtitle(bot);
    const hasApproval = pendingApprovals.some((p) => p.botId === bot.id);

    return (
      <div
        key={bot.id}
        onClick={() => onSelectBot(bot.id)}
        className="group relative flex cursor-pointer items-center gap-2.5 rounded-xl px-2.5 py-2 transition-all"
        style={{
          backgroundColor: isSelected ? "var(--bg-elevated)" : "transparent",
          boxShadow: isSelected
            ? `inset 0 0 0 1px ${bot.accentColor}40`
            : "none",
        }}
      >
        <BotAvatar
          shape={bot.avatarShape}
          color={bot.accentColor}
          size="sm"
          status={bot.status}
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className="truncate text-[13px] font-medium"
              style={{ color: "var(--text-primary)" }}
            >
              {bot.name}
            </span>
            {bot.isPrimary && (
              <span
                className="rounded px-1 py-0.2 text-[9px] font-semibold uppercase tracking-wider"
                style={{
                  backgroundColor: `${bot.accentColor}1E`,
                  color: bot.accentColor,
                }}
              >
                Core
              </span>
            )}
            {hasApproval && (
              <ShieldAlert className="h-3.5 w-3.5 shrink-0 text-amber-400" />
            )}
          </div>
          <div
            className="truncate text-[11px]"
            style={{ color: sub.highlight || "var(--text-muted)" }}
          >
            {sub.text}
          </div>
        </div>

        <div className="hidden items-center gap-0.5 group-hover:flex">
          {!bot.isPrimary && (
            <button
              onClick={(e) => {
                e.stopPropagation();
                onTogglePin(bot);
              }}
              title={bot.isPinned ? "Unpin bot" : "Pin to top"}
              className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
              style={{ color: "var(--text-secondary)" }}
            >
              {bot.isPinned ? (
                <PinOff className="h-3 w-3" />
              ) : (
                <Pin className="h-3 w-3" />
              )}
            </button>
          )}
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenBotDetails(bot.id);
            }}
            title="Bot details"
            className="flex h-6 w-6 items-center justify-center rounded-md hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--text-secondary)" }}
          >
            <SlidersHorizontal className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside
      className="flex h-full w-[262px] shrink-0 flex-col border-r select-none"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Top Action: + New Bot & Filter */}
      <div className="space-y-2 p-3 pb-2">
        <button
          onClick={onOpenNewBot}
          className="flex w-full items-center justify-center gap-2 rounded-xl border px-3 py-2 text-[13px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor: "var(--bg-elevated)",
            borderColor: "var(--border-strong)",
            color: "var(--text-primary)",
          }}
        >
          <Plus className="h-4 w-4 text-cyan-400" />
          <span>New Bot</span>
        </button>

        <div
          className="flex items-center gap-2 rounded-lg border px-2.5 py-1.5"
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <Search className="h-3.5 w-3.5 shrink-0" style={{ color: "var(--text-muted)" }} />
          <input
            type="text"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
            placeholder="Filter roster..."
            className="w-full bg-transparent text-xs outline-none placeholder:text-[var(--text-muted)]"
            style={{ color: "var(--text-primary)" }}
          />
        </div>
      </div>

      {/* Roster Sections */}
      <div className="flex-1 space-y-3 overflow-y-auto px-2.5 py-1">
        {pinnedBots.length > 0 && (
          <div>
            <div
              className="mb-1 flex items-center justify-between px-2 text-[10.5px] font-semibold uppercase tracking-wider"
              style={{ color: "var(--text-muted)" }}
            >
              <span>Pinned</span>
            </div>
            <div className="space-y-0.5">{pinnedBots.map(renderBotRow)}</div>
          </div>
        )}

        {sections.map((sec) => {
          const secBots = filteredBots.filter(
            (b) => b.sectionId === sec.id && !b.isPrimary && !b.isPinned
          );
          return (
            <div key={sec.id}>
              <div className="group mb-1 flex items-center justify-between px-1.5">
                <button
                  onClick={() => onToggleSectionCollapse(sec)}
                  className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider transition-colors hover:text-[var(--text-primary)]"
                  style={{ color: "var(--text-muted)" }}
                >
                  {sec.collapsed ? (
                    <ChevronRight className="h-3 w-3" />
                  ) : (
                    <ChevronDown className="h-3 w-3" />
                  )}
                  <span>{sec.name}</span>
                  <span className="ml-0.5 font-normal opacity-60">
                    {secBots.length}
                  </span>
                </button>
                {sections.length > 1 && (
                  <button
                    onClick={() => onDeleteSection(sec.id)}
                    title="Delete section"
                    className="hidden h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] hover:bg-[var(--bg-hover)] hover:text-rose-400 group-hover:flex"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                )}
              </div>
              {!sec.collapsed && (
                <div className="space-y-0.5">
                  {secBots.length > 0 ? (
                    secBots.map(renderBotRow)
                  ) : (
                    <div
                      className="px-2.5 py-1.5 text-[11px]"
                      style={{ color: "var(--text-muted)" }}
                    >
                      No unpinned bots
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })}

        {addingSection ? (
          <form onSubmit={handleAddSection} className="px-1.5">
            <input
              autoFocus
              type="text"
              value={newSectionName}
              onChange={(e) => setNewSectionName(e.target.value)}
              onBlur={() => setAddingSection(false)}
              placeholder="Section name + Enter"
              className="w-full rounded-lg border px-2.5 py-1.5 text-xs outline-none"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-strong)",
                color: "var(--text-primary)",
              }}
            />
          </form>
        ) : (
          <button
            onClick={() => setAddingSection(true)}
            className="flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px] transition-colors hover:bg-[var(--bg-hover)]"
            style={{ color: "var(--text-muted)" }}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>New Section</span>
          </button>
        )}
      </div>

      {/* Bottom Navigation Rail */}
      <div
        className="space-y-0.5 border-t p-2.5"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <button
          onClick={() => onSelectView("routines")}
          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor:
              activeView === "routines" ? "var(--bg-elevated)" : "transparent",
            color:
              activeView === "routines"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          <span className="flex items-center gap-2.5">
            <Clock className="h-4 w-4 text-amber-400" />
            <span>Routines</span>
          </span>
        </button>

        <button
          onClick={() => onSelectView("providers")}
          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor:
              activeView === "providers" ? "var(--bg-elevated)" : "transparent",
            color:
              activeView === "providers"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          <span className="flex items-center gap-2.5">
            <Cpu className="h-4 w-4 text-cyan-400" />
            <span>API Providers</span>
          </span>
          {!hasConfiguredProvider && (
            <span
              title="Add an API key or local model"
              className="h-2 w-2 rounded-full bg-amber-400"
            />
          )}
        </button>

        <button
          onClick={() => onSelectView("settings")}
          className="flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-[12.5px] font-medium transition-colors hover:bg-[var(--bg-hover)]"
          style={{
            backgroundColor:
              activeView === "settings" ? "var(--bg-elevated)" : "transparent",
            color:
              activeView === "settings"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          <span className="flex items-center gap-2.5">
            <Settings className="h-4 w-4 text-zinc-400" />
            <span>Settings</span>
          </span>
        </button>
      </div>
    </aside>
  );
};
