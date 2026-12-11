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
      className="flex h-[40px] shrink-0 select-none items-center justify-between border-b px-2.5"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
      }}
    >
      {/* Left: sidebar toggle + Michi photo logo */}
      <div className="flex items-center gap-2">
        <button
          onClick={onToggleSidebar}
          title={sidebarCollapsed ? "Show sidebar (Ctrl+B)" : "Hide sidebar (Ctrl+B)"}
          className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg"
        >
          <PanelLeft className="h-4 w-4" />
        </button>

        <div data-tauri-drag-region className="flex items-center gap-2 pr-2">
          <img
            src={MICHI_LOGO}
            alt="Michi Bot"
            draggable={false}
            className="h-5 w-5 rounded-md border object-cover"
            style={{ borderColor: "var(--border-strong)" }}
          />
          <span
            data-tauri-drag-region
            className="text-[12.5px] font-semibold tracking-tight"
            style={{ color: "var(--text-primary)" }}
          >
            Michi Bot
          </span>
        </div>
      </div>

      {/* Center: Command Palette Pill */}
      <button
        onClick={onOpenCommandPalette}
        className="btn-secondary flex h-7 w-full max-w-[340px] items-center justify-between rounded-lg px-2.5 text-xs"
        style={{
          backgroundColor: "var(--bg-app)",
          color: "var(--text-muted)",
        }}
      >
        <span className="flex items-center gap-1.5">
          <Search className="h-3.5 w-3.5" />
          <span>Search bots or commands...</span>
        </span>
        <kbd
          className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
          style={{
            borderColor: "var(--border-subtle)",
            backgroundColor: "var(--bg-surface)",
            color: "var(--text-secondary)",
          }}
        >
          Ctrl+K
        </kbd>
      </button>

      {/* Right: Engine Mode pill, Update pill, Approvals pill, theme toggle, window controls */}
      <div className="flex items-center gap-1">
        <div
          className="mr-1 flex h-6 items-center rounded-lg border p-0.5 text-[10.5px] font-medium"
          style={{
            backgroundColor: "var(--bg-app)",
            borderColor: "var(--border-subtle)",
          }}
          title="Switch default execution engine between API LLMs and Headless AGY CLI"
        >
          <button
            onClick={() => onToggleEngineMode("api")}
            className="rounded-md px-2 py-0.5 transition-all"
            style={{
              backgroundColor: engineMode !== "agy" ? "var(--bg-elevated)" : "transparent",
              color: engineMode !== "agy" ? "var(--text-primary)" : "var(--text-muted)",
            }}
          >
            API
          </button>
          <button
            onClick={() => onToggleEngineMode("agy")}
            className="rounded-md px-2 py-0.5 transition-all"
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
            className="btn-primary animate-pop-in mr-1 flex h-6 items-center gap-1.5 rounded-full px-2.5 text-[11px] font-medium"
            title={`Update to v${updateInfo.latestVersion}`}
          >
            <ArrowUpCircle className="h-3.5 w-3.5" />
            <span>Update v{updateInfo.latestVersion}</span>
          </button>
        )}

        {pendingApprovalCount > 0 && (
          <button
            onClick={onJumpToApprovals}
            className="animate-pop-in mr-1 flex h-6 items-center gap-1.5 rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 text-[11px] font-medium text-amber-400 hover:bg-amber-500/25"
          >
            <ShieldAlert className="h-3.5 w-3.5" />
            <span>{pendingApprovalCount} awaiting approval</span>
          </button>
        )}

        <button
          onClick={onToggleTheme}
          title={effectiveTheme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode"}
          className="btn-ghost flex h-7 w-7 items-center justify-center rounded-lg"
        >
          {effectiveTheme === "dark" ? (
            <Sun className="h-3.5 w-3.5" />
          ) : (
            <Moon className="h-3.5 w-3.5" />
          )}
        </button>

        <div className="mx-1 h-4 w-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />

        <button
          onClick={() => win.minimize()}
          aria-label="Minimize"
          className="btn-ghost flex h-7 w-8 items-center justify-center rounded-lg"
        >
          <Minus className="h-3.5 w-3.5" />
        </button>
        <button
          onClick={() => win.toggleMaximize()}
          aria-label="Maximize"
          className="btn-ghost flex h-7 w-8 items-center justify-center rounded-lg"
        >
          {maximized ? <Copy className="h-3 w-3" /> : <Square className="h-3 w-3" />}
        </button>
        <button
          onClick={() => win.close()}
          aria-label="Close"
          className="flex h-7 w-8 items-center justify-center rounded-lg text-[var(--text-secondary)] hover:bg-rose-500/90 hover:text-white active:scale-95"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      </div>
    </header>
  );
};
