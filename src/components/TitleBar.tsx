import React, { useEffect, useState } from "react";
import { getCurrentWindow } from "@tauri-apps/api/window";
import {
  Minus,
  Square,
  Copy,
  X,
  PanelLeft,
  Search,
  Moon,
  Sun,
  ShieldAlert,
  ArrowUpCircle,
} from "lucide-react";
import { MICHI_LOGO } from "../lib/avatars";
import type { UpdateInfo } from "../types";

interface TitleBarProps {
  sidebarCollapsed: boolean;
  onToggleSidebar: () => void;
  onOpenCommandPalette: () => void;
  effectiveTheme: "dark" | "light";
  onToggleTheme: () => void;
  pendingApprovalCount: number;
  onJumpToApprovals: () => void;
  updateInfo: UpdateInfo | null;
  onOpenUpdates: () => void;
  engineMode: "api" | "agy" | string;
  onToggleEngineMode: (mode: "api" | "agy") => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  sidebarCollapsed,
  onToggleSidebar,
  onOpenCommandPalette,
  effectiveTheme,
  onToggleTheme,
  pendingApprovalCount,
  onJumpToApprovals,
  updateInfo,
  onOpenUpdates,
  engineMode,
  onToggleEngineMode,
}) => {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    const win = getCurrentWindow();
    win.isMaximized().then(setMaximized).catch(() => {});
    let unlisten: (() => void) | undefined;
    win
      .onResized(async () => {
        try {
          setMaximized(await win.isMaximized());
        } catch {
          // ignore
        }
      })
      .then((u) => {
        unlisten = u;
      })
      .catch(() => {});
    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const win = getCurrentWindow();

  return (
    <header
      data-tauri-drag-region
      className="flex h-[38px] shrink-0 select-none items-center justify-between border-b pl-2.5 pr-0"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Left: sidebar toggle + Michi mark */}
      <div className="flex items-center gap-2">
        <button
          onClick={onToggleSidebar}
          title={sidebarCollapsed ? "Show sidebar (Ctrl+B)" : "Hide sidebar (Ctrl+B)"}
          className="btn-ghost flex h-6 w-6 items-center justify-center rounded-md"
        >
          <PanelLeft className="h-3.5 w-3.5" />
        </button>

        <div data-tauri-drag-region className="flex items-center gap-2 pr-2">
          <img
            src={MICHI_LOGO}
            alt="Michi Bot"
            draggable={false}
            className="h-4.5 w-4.5 rounded-[5px] border object-cover"
            style={{ borderColor: "var(--border-strong)" }}
          />
          <span
            data-tauri-drag-region
            className="text-[12px] font-semibold tracking-tight"
            style={{ color: "var(--text-primary)" }}
          >
            Michi Bot
          </span>
        </div>
      </div>

      {/* Center: Compact Command Palette Trigger */}
      <button
        onClick={onOpenCommandPalette}
        className="btn-secondary flex h-[26px] w-full max-w-[300px] items-center justify-between rounded-md px-2.5 text-[11.5px]"
        style={{
          backgroundColor: "var(--bg-app)",
          color: "var(--text-muted)",
        }}
      >
        <span className="flex items-center gap-1.5">
          <Search className="h-3 w-3" />
          <span>Search bots or commands...</span>
        </span>
        <kbd
          className="rounded border px-1.5 py-0.5 font-mono text-[9.5px]"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-surface)",
            color: "var(--text-secondary)",
          }}
        >
          Ctrl+K
        </kbd>
      </button>

      {/* Right: Engine Switcher, Notices, Theme, Edge-to-Edge Windows 11 Caption Controls */}
      <div className="flex h-full items-center gap-1">
        <div
          className="mr-1 flex h-[24px] items-center rounded-md border p-0.5 text-[10.5px] font-medium"
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-subtle)",
          }}
          title="Switch default execution engine between API LLMs and Headless AGY CLI"
        >
          <button
            onClick={() => onToggleEngineMode("api")}
            className="rounded px-2 py-0.5 transition-colors"
            style={{
              backgroundColor: engineMode !== "agy" ? "var(--bg-elevated)" : "transparent",
              color: engineMode !== "agy" ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            API
          </button>
          <button
            onClick={() => onToggleEngineMode("agy")}
            className="rounded px-2 py-0.5 transition-colors"
            style={{
              backgroundColor: engineMode === "agy" ? "var(--bg-elevated)" : "transparent",
              color: engineMode === "agy" ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            AGY
          </button>
        </div>

        {updateInfo?.updateAvailable && (
          <button
            onClick={onOpenUpdates}
            className="btn-primary animate-pop-in mr-1 flex h-[24px] items-center gap-1 rounded-md px-2 text-[10.5px] font-semibold"
            title={`Update to v${updateInfo.latestVersion}`}
          >
            <ArrowUpCircle className="h-3 w-3" />
            <span>v{updateInfo.latestVersion}</span>
          </button>
        )}

        {pendingApprovalCount > 0 && (
          <button
            onClick={onJumpToApprovals}
            className="animate-pop-in mr-1 flex h-[24px] items-center gap-1 rounded-md border border-amber-500/35 bg-amber-500/12 px-2 text-[10.5px] font-medium text-amber-400 hover:bg-amber-500/20"
          >
            <ShieldAlert className="h-3 w-3" />
            <span className="tabular-nums">{pendingApprovalCount} approval</span>
          </button>
        )}

        <button
          onClick={onToggleTheme}
          title={effectiveTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          className="btn-ghost flex h-7 w-7 items-center justify-center rounded-md"
        >
          {effectiveTheme === "dark" ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <div className="mx-1 h-4 w-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />

        <div className="flex h-full items-center">
          <button
            onClick={() => win.minimize()}
            aria-label="Minimize"
            className="btn-ghost flex h-full w-[44px] items-center justify-center rounded-none"
          >
            <Minus className="h-3.5 w-3.5" />
          </button>
          <button
            onClick={() => win.toggleMaximize()}
            aria-label="Maximize"
            className="btn-ghost flex h-full w-[44px] items-center justify-center rounded-none"
          >
            {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
          </button>
          <button
            onClick={() => win.close()}
            aria-label="Close"
            className="flex h-full w-[44px] items-center justify-center rounded-none text-[var(--text-secondary)] hover:bg-[#E81123] hover:text-white"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>
    </header>
  );
};
