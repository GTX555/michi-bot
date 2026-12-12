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
  Network,
  Plug,
} from "lucide-react";
import type { Bot, MainView, PendingApproval, SidebarSection } from "../types";
import { BotAvatar } from "../lib/avatars";

interface SidebarProps {
  bots: Bot[];
  sections: SidebarSection[];
  activeBotId: string | null;
  activeView: MainView;
  pendingApprovals: PendingApproval[];
  hasConfiguredProvider: boolean;
  updateAvailable: boolean;
  enabledPluginsCount?: number;
  onSelectBot: (botId: string) => void;
  onSelectView: (view: MainView) => void;
  onOpenNewBot: () => void;
  onOpenBotDetails: (botId: string) => void;
  onTogglePin: (bot: Bot) => void;
  onToggleSectionCollapse: (sec: SidebarSection) => void;
  onCreateSection: (name: string) => void;
  onDeleteSection: (id: string) => void;
}

function statusSubtitle(bot: Bot): { text: string; active: boolean } {
  switch (bot.status) {
    case "thinking":
      return { text: "Thinking...", active: true };
    case "running":
      return { text: "Running tool...", active: true };
    case "awaiting_approval":
      return { text: "Needs approval", active: true };
    default:
      return { text: bot.role || "AI Teammate", active: false };
  }
}

export const Sidebar: React.FC<SidebarProps> = ({
  bots,
  sections,
  activeBotId,
  activeView,
  pendingApprovals,
  hasConfiguredProvider,
  updateAvailable,
  enabledPluginsCount = 0,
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
    () => filteredBots.filter((b) => b.isPinned),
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
        className="group relative flex cursor-pointer items-center gap-2.5 rounded-lg px-2 py-1.5 transition-colors duration-150 hover:bg-[var(--bg-hover)]"
        style={{
          backgroundColor: isSelected ? "var(--bg-elevated)" : undefined,
        }}
      >
        {isSelected && (
          <span
            className="absolute bottom-1.5 left-0 top-1.5 w-[2px] rounded-full"
            style={{ backgroundColor: "var(--accent)" }}
          />
        )}

        <BotAvatar
          shape={bot.avatarShape}
          size="xs"
          status={bot.status}
          interactive
        />

        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-1.5">
            <span
              className="truncate text-[12.5px] font-medium"
              style={{
                color: isSelected ? "var(--text-primary)" : "var(--text-secondary)",
              }}
            >
              {bot.name}
            </span>
            {hasApproval && (
              <ShieldAlert className="h-3 w-3 shrink-0 text-amber-400" />
            )}
          </div>
          <div
            className="truncate text-[10.5px]"
            style={{
              color:
                bot.status === "awaiting_approval"
                  ? "#F59E0B"
                  : sub.active
                  ? "var(--text-primary)"
                  : "var(--text-muted)",
            }}
          >
            {sub.text}
          </div>
        </div>

        <div className="flex items-center gap-0.5 opacity-0 transition-opacity duration-150 group-hover:opacity-100">
          <button
            onClick={(e) => {
              e.stopPropagation();
              onTogglePin(bot);
            }}
            title={bot.isPinned ? "Unpin bot" : "Pin to top"}
            className="btn-ghost flex h-6 w-6 items-center justify-center rounded-md"
          >
            {bot.isPinned ? (
              <PinOff className="h-3 w-3" />
            ) : (
              <Pin className="h-3 w-3" />
            )}
          </button>
          <button
            onClick={(e) => {
              e.stopPropagation();
              onOpenBotDetails(bot.id);
            }}
            title="Bot details"
            className="btn-ghost flex h-6 w-6 items-center justify-center rounded-md"
          >
            <SlidersHorizontal className="h-3 w-3" />
          </button>
        </div>
      </div>
    );
  };

  return (
    <aside
      className="flex h-full w-[244px] shrink-0 flex-col border-r select-none"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Top Action: Agents Header + Compact New Bot + Filter */}
      <div className="space-y-2 px-3 pb-2 pt-3">
        <div className="flex items-center justify-between px-1">
          <span
            className="text-[10.5px] font-semibold uppercase tracking-wider"
            style={{ color: "var(--text-muted)" }}
          >
            Agents
          </span>
          <button
            onClick={onOpenNewBot}
            className="btn-secondary flex h-6 items-center gap-1 rounded-md px-2 text-[11px] font-medium"
            title="Create New Bot (Ctrl+N)"
          >
            <Plus className="h-3 w-3" />
            <span>New Bot</span>
          </button>
        </div>

        {bots.length > 0 && (
          <div
            className="flex h-7 items-center gap-2 rounded-lg border px-2 transition-colors focus-within:border-[var(--border-strong)]"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <Search className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
            <input
              type="text"
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              placeholder="Filter roster..."
              className="w-full bg-transparent text-[11.5px] outline-none placeholder:text-[var(--text-muted)]"
              style={{ color: "var(--text-primary)" }}
            />
          </div>
        )}
      </div>

      {/* Roster Sections */}
      <div className="flex-1 space-y-3 overflow-y-auto px-2.5 py-1">
        {bots.length === 0 ? (
          <div
            className="mx-1 mt-2 rounded-xl border border-dashed p-4 text-center text-[11.5px] leading-relaxed"
            style={{
              borderColor: "var(--border-subtle)",
              color: "var(--text-muted)",
            }}
          >
            No bots yet. Click <strong style={{ color: "var(--text-primary)" }}>New Bot</strong> above to create your first Michi Bot.
          </div>
        ) : (
          <>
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
                (b) => b.sectionId === sec.id && !b.isPinned
              );
              return (
                <div key={sec.id}>
                  <div className="group mb-1 flex items-center justify-between px-1.5">
                    <button
                      onClick={() => onToggleSectionCollapse(sec)}
                      className="flex items-center gap-1 text-[10.5px] font-semibold uppercase tracking-wider hover:text-[var(--text-primary)]"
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
                        className="flex h-5 w-5 items-center justify-center rounded text-[var(--text-muted)] opacity-0 transition-opacity hover:bg-[var(--bg-hover)] hover:text-rose-400 group-hover:opacity-100"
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
                          Empty
                        </div>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </>
        )}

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
            className="btn-ghost flex w-full items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-[11.5px]"
            style={{ color: "var(--text-muted)" }}
          >
            <FolderPlus className="h-3.5 w-3.5" />
            <span>New Section</span>
          </button>
        )}
      </div>

      {/* Bottom Navigation Rail */}
      <div
        className="space-y-0.5 border-t p-2"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <button
          onClick={() => onSelectView("overview")}
          className="btn-ghost flex h-[30px] w-full items-center justify-between rounded-lg px-2 text-[12px] font-medium"
          style={{
            backgroundColor:
              activeView === "overview" ? "var(--bg-elevated)" : undefined,
            color:
              activeView === "overview"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          <span className="flex items-center gap-2">
            <Network className="h-3.5 w-3.5" />
            <span>Agents Overview</span>
          </span>
          {bots.some((b) => b.status !== "idle") && (
            <span
              title="Active agents"
              className="tabular-nums flex items-center gap-1 rounded-full px-1.5 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: "var(--bg-app)",
                color: "var(--text-primary)",
              }}
            >
              <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-400" />
              <span>{bots.filter((b) => b.status !== "idle").length}</span>
            </span>
          )}
        </button>

        <button
          onClick={() => onSelectView("routines")}
          className="btn-ghost flex h-[30px] w-full items-center justify-between rounded-lg px-2 text-[12px] font-medium"
          style={{
            backgroundColor:
              activeView === "routines" ? "var(--bg-elevated)" : undefined,
            color:
              activeView === "routines"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          <span className="flex items-center gap-2">
            <Clock className="h-3.5 w-3.5" />
            <span>Routines</span>
          </span>
        </button>

        <button
          onClick={() => onSelectView("providers")}
          className="btn-ghost flex h-[30px] w-full items-center justify-between rounded-lg px-2 text-[12px] font-medium"
          style={{
            backgroundColor:
              activeView === "providers" ? "var(--bg-elevated)" : undefined,
            color:
              activeView === "providers"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          <span className="flex items-center gap-2">
            <Cpu className="h-3.5 w-3.5" />
            <span>API Providers</span>
          </span>
          {!hasConfiguredProvider && (
            <span
              title="Add an API key or local model"
              className="h-1.5 w-1.5 rounded-full bg-amber-400"
            />
          )}
        </button>

        <button
          onClick={() => onSelectView("plugins")}
          className="btn-ghost flex h-[30px] w-full items-center justify-between rounded-lg px-2 text-[12px] font-medium"
          style={{
            backgroundColor:
              activeView === "plugins" ? "var(--bg-elevated)" : undefined,
            color:
              activeView === "plugins"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          <span className="flex items-center gap-2">
            <Plug className="h-3.5 w-3.5" />
            <span>Plugins</span>
          </span>
          {enabledPluginsCount > 0 && (
            <span
              className="tabular-nums rounded-full px-1.5 py-0.5 font-mono text-[10px]"
              style={{
                backgroundColor: "var(--bg-app)",
                color: "var(--text-secondary)",
              }}
            >
              {enabledPluginsCount}
            </span>
          )}
        </button>

        <button
          onClick={() => onSelectView("settings")}
          className="btn-ghost flex h-[30px] w-full items-center justify-between rounded-lg px-2 text-[12px] font-medium"
          style={{
            backgroundColor:
              activeView === "settings" ? "var(--bg-elevated)" : undefined,
            color:
              activeView === "settings"
                ? "var(--text-primary)"
                : "var(--text-secondary)",
          }}
        >
          <span className="flex items-center gap-2">
            <Settings className="h-3.5 w-3.5" />
            <span>Settings</span>
          </span>
          {updateAvailable && (
            <span
              title="App update available on GitHub"
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: "var(--signal)" }}
            />
          )}
        </button>
      </div>
    </aside>
  );
};
