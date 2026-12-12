import React, { useEffect, useRef, useState } from "react";
import { RefreshCw, Gauge, DollarSign, Layers, ChevronUp } from "lucide-react";
import type { AgyCliStatus, AgyUsageReport, SessionMetrics } from "../types";
import { ModelLogo } from "../lib/modelLogos";

interface TelemetryBarProps {
  activeBotId: string | null;
  isStreaming: boolean;
  liveStreamMetrics?: { tokensPerSec: number; outputTokens: number } | null;
  sessionMetrics: SessionMetrics;
  agyStatus: AgyCliStatus | null;
  agyUsage: AgyUsageReport | null;
  onRefreshAgyUsage: () => void;
  onPopoverOpenChange?: (open: boolean) => void;
}

function formatCompact(n: number): string {
  if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(2)}M`;
  if (n >= 1_000) return `${(n / 1_000).toFixed(1)}k`;
  return String(n);
}

function formatUsd(usd: number): string {
  if (usd <= 0) return "$0.00";
  if (usd < 0.01) return `$${usd.toFixed(4)}`;
  return `$${usd.toFixed(3)}`;
}

export const TelemetryBar: React.FC<TelemetryBarProps> = ({
  activeBotId,
  isStreaming,
  liveStreamMetrics,
  sessionMetrics,
  agyStatus,
  agyUsage,
  onRefreshAgyUsage,
  onPopoverOpenChange,
}) => {
  const [showAgyPopover, setShowAgyPopover] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const popRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    onPopoverOpenChange?.(showAgyPopover);
  }, [showAgyPopover, onPopoverOpenChange]);

  useEffect(() => {
    if (!showAgyPopover) return;
    const onOutside = (e: MouseEvent) => {
      if (popRef.current && !popRef.current.contains(e.target as Node)) {
        setShowAgyPopover(false);
      }
    };
    window.addEventListener("mousedown", onOutside);
    return () => window.removeEventListener("mousedown", onOutside);
  }, [showAgyPopover]);

  const botCtx = activeBotId ? sessionMetrics.botContext[activeBotId] : undefined;
  const ctxTokens = botCtx?.contextTokens || 0;
  const ctxWindow = botCtx?.contextWindow || 128_000;
  const ctxPct = Math.min(100, Math.round((ctxTokens / Math.max(1, ctxWindow)) * 100));

  const tps =
    isStreaming && liveStreamMetrics
      ? liveStreamMetrics.tokensPerSec
      : botCtx?.lastTokensPerSec || 0;

  const agySummary = agyUsage?.available
    ? agyUsage.groups
        .map((g) => {
          const b5h = g.buckets.find((b) => b.window === "5h") || g.buckets[0];
          const short = g.name.split(" ")[0];
          return b5h ? `${short} ${Math.round(b5h.remainingPercent)}%` : null;
        })
        .filter(Boolean)
        .join(" · ")
    : null;

  const handleRefresh = async () => {
    setRefreshing(true);
    try {
      await onRefreshAgyUsage();
    } finally {
      setTimeout(() => setRefreshing(false), 350);
    }
  };

  return (
    <footer
      className="tabular-nums relative flex h-[26px] shrink-0 select-none items-center justify-between border-t px-3 text-[11px]"
      style={{
        backgroundColor: "var(--bg-sidebar)",
        borderColor: "var(--border-subtle)",
        color: "var(--text-secondary)",
      }}
    >
      {/* Left: Context & Tokens/s */}
      <div className="flex min-w-0 items-center gap-3">
        <div
          className="flex items-center gap-2"
          title={
            botCtx
              ? `Last context: ${ctxTokens.toLocaleString()} / ${ctxWindow.toLocaleString()} tokens (${botCtx.lastModel})`
              : "Context window usage for the active bot"
          }
        >
          <Layers className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
          <span className="font-mono text-[10.5px]">
            Ctx {formatCompact(ctxTokens)} / {formatCompact(ctxWindow)}
          </span>
          <div
            className="hidden h-1 w-14 overflow-hidden rounded-full sm:block"
            style={{ backgroundColor: "var(--bg-elevated)" }}
          >
            <div
              className="h-full rounded-full transition-all duration-300"
              style={{
                width: `${ctxPct}%`,
                backgroundColor: ctxPct > 85 ? "#F59E0B" : "var(--text-primary)",
              }}
            />
          </div>
        </div>

        <span className="h-3 w-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />

        <div className="flex items-center gap-1.5" title="Generation speed (tokens per second)">
          <Gauge
            className={`h-3 w-3 shrink-0 ${isStreaming ? "animate-pulse" : ""}`}
            style={{ color: isStreaming ? "var(--signal)" : "var(--text-muted)" }}
          />
          <span className="font-mono text-[10.5px]">
            {tps > 0 ? `${tps.toFixed(1)} tok/s` : "— tok/s"}
          </span>
        </div>
      </div>

      {/* Right: Session API Cost + AGY Quota Usage */}
      <div className="flex items-center gap-2.5">
        <div
          className="flex items-center gap-1 font-mono text-[10.5px]"
          title={`Estimated API spend this session: ${sessionMetrics.totalInputTokens.toLocaleString()} in / ${sessionMetrics.totalOutputTokens.toLocaleString()} out across ${sessionMetrics.apiRequests} API call(s)`}
        >
          <DollarSign className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
          <span>{formatUsd(sessionMetrics.totalApiCostUsd)}</span>
          <span className="hidden text-[10px] sm:inline" style={{ color: "var(--text-muted)" }}>
            ({formatCompact(sessionMetrics.totalInputTokens + sessionMetrics.totalOutputTokens)} tok)
          </span>
        </div>

        {agyStatus?.installed && (
          <div ref={popRef} className="relative">
            <button
              onClick={() => setShowAgyPopover((v) => !v)}
              className="btn-ghost flex h-5 items-center gap-1.5 rounded-md px-2 font-mono text-[10.5px]"
              style={{ color: "var(--text-primary)" }}
              title="Inspect Antigravity CLI account quota usage"
            >
              <ModelLogo providerKind="agy" size={11} />
              <span>{agySummary ? `AGY: ${agySummary}` : "AGY Usage"}</span>
              <ChevronUp
                className={`h-3 w-3 transition-transform duration-150 ${
                  showAgyPopover ? "rotate-180" : ""
                }`}
                style={{ color: "var(--text-muted)" }}
              />
            </button>

            {showAgyPopover && (
              <div
                className="animate-slide-up absolute bottom-full right-0 z-50 mb-2 w-80 overflow-hidden rounded-2xl border p-3.5 text-xs"
                style={{
                  backgroundColor: "var(--bg-elevated)",
                  borderColor: "var(--border-strong)",
                  boxShadow: "var(--shadow-popover)",
                }}
              >
                <div className="mb-2.5 flex items-center justify-between">
                  <div className="flex items-center gap-1.5 font-semibold" style={{ color: "var(--text-primary)" }}>
                    <ModelLogo providerKind="agy" size={13} />
                    <span>AGY Account Quota</span>
                  </div>
                  <button
                    onClick={handleRefresh}
                    className="btn-secondary flex items-center gap-1 rounded-lg px-2 py-1 text-[10.5px]"
                  >
                    <RefreshCw className={`h-3 w-3 ${refreshing ? "animate-spin" : ""}`} />
                    <span>Refresh</span>
                  </button>
                </div>

                {!agyUsage?.available ? (
                  <div className="py-2 text-[11px]" style={{ color: "var(--text-muted)" }}>
                    {agyUsage?.error || "Click Refresh to load AGY account limits."}
                  </div>
                ) : (
                  <div className="space-y-3">
                    {agyUsage.groups.map((grp) => (
                      <div
                        key={grp.name}
                        className="space-y-2 rounded-xl border p-2.5"
                        style={{
                          backgroundColor: "var(--bg-app)",
                          borderColor: "var(--border-subtle)",
                        }}
                      >
                        <div className="font-medium" style={{ color: "var(--text-primary)" }}>
                          {grp.name}
                        </div>
                        {grp.buckets.map((b) => (
                          <div key={b.id} className="space-y-1">
                            <div className="flex items-center justify-between text-[11px]">
                              <span style={{ color: "var(--text-secondary)" }}>
                                {b.window === "5h" ? "5-Hour Limit" : b.window === "weekly" ? "Weekly Limit" : b.name}
                              </span>
                              <span className="font-mono font-semibold" style={{ color: "var(--text-primary)" }}>
                                {b.remainingPercent.toFixed(0)}%
                              </span>
                            </div>
                            <div
                              className="h-1.5 w-full overflow-hidden rounded-full"
                              style={{ backgroundColor: "var(--bg-elevated)" }}
                            >
                              <div
                                className="h-full rounded-full transition-all duration-300"
                                style={{
                                  width: `${Math.min(100, Math.max(0, b.remainingPercent))}%`,
                                  backgroundColor:
                                    b.remainingPercent < 20 ? "#F59E0B" : "var(--text-primary)",
                                }}
                              />
                            </div>
                            {b.resetTime && (
                              <div className="text-[10px]" style={{ color: "var(--text-muted)" }}>
                                Resets {new Date(b.resetTime).toLocaleString()}
                              </div>
                            )}
                          </div>
                        ))}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}
      </div>
    </footer>
  );
};
