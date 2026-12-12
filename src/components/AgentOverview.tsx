import React, { useMemo } from "react";
import {
  Network,
  Plus,
  MessageSquare,
  Sparkles,
  Eye,
  ArrowRight,
  CheckCircle2,
  Clock,
  AlertCircle,
} from "lucide-react";
import type { Bot, BotTodo, ProviderConfig, TeamEvent } from "../types";
import { BotAvatar } from "../lib/avatars";
import { ModelLogo } from "../lib/modelLogos";

interface AgentOverviewProps {
  bots: Bot[];
  todosByBot: Record<string, BotTodo[]>;
  teamEvents: TeamEvent[];
  providers: ProviderConfig[];
  engineMode: string;
  onSelectBot: (botId: string) => void;
  onOpenNewBot: () => void;
}

export const AgentOverview: React.FC<AgentOverviewProps> = ({
  bots,
  todosByBot,
  teamEvents,
  providers,
  engineMode,
  onSelectBot,
  onOpenNewBot,
}) => {
  const activeCount = useMemo(
    () => bots.filter((b) => b.status !== "idle").length,
    [bots]
  );

  // Compute radial / constellation coordinates on a 760x360 SVG viewBox
  const nodePositions = useMemo(() => {
    const map: Record<string, { x: number; y: number }> = {};
    const w = 760;
    const h = 340;
    const cx = w / 2;
    const cy = h / 2;

    if (bots.length === 1) {
      map[bots[0].id] = { x: cx, y: cy };
      return map;
    }

    bots.forEach((b, idx) => {
      const angle = (idx / bots.length) * Math.PI * 2 - Math.PI / 2;
      const rx = bots.length <= 3 ? 195 : 240;
      const ry = bots.length <= 3 ? 95 : 112;
      map[b.id] = {
        x: Math.round(cx + Math.cos(angle) * rx),
        y: Math.round(cy + Math.sin(angle) * ry),
      };
    });
    return map;
  }, [bots]);

  // Deduplicate directed edges from recent teamEvents
  const edges = useMemo(() => {
    const seen = new Map<string, TeamEvent>();
    for (const ev of teamEvents) {
      if (!ev.toBotId) continue;
      const key = `${ev.fromBotId}->${ev.toBotId}`;
      const existing = seen.get(key);
      if (!existing || ev.status === "active") {
        seen.set(key, ev);
      }
    }
    return Array.from(seen.values());
  }, [teamEvents]);

  const resolveBotModel = (bot: Bot) => {
    const isAgy = bot.providerId === "agy-cli" || (!bot.providerId && engineMode === "agy");
    if (isAgy) return { model: bot.model || "AGY Default", kind: "agy" };
    const prov = providers.find((p) => p.id === bot.providerId);
    return { model: bot.model || prov?.defaultModel || "Auto", kind: prov?.kind || "openai" };
  };

  return (
    <div className="animate-fade-in flex flex-1 flex-col overflow-hidden" style={{ backgroundColor: "var(--bg-app)" }}>
      {/* Full-bleed Header */}
      <div
        className="flex shrink-0 flex-wrap items-center justify-between gap-3 border-b px-8 py-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div>
          <div className="flex items-center gap-2">
            <Network className="h-4 w-4" style={{ color: "var(--text-secondary)" }} />
            <h1 className="text-[17px] font-semibold tracking-tight" style={{ color: "var(--text-primary)" }}>
              Agents Overview
            </h1>
          </div>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            Live swarm topology, active goals, and bot-to-bot coordination.
          </p>
        </div>

        <div className="flex items-center gap-2.5">
          <div
            className="tabular-nums flex items-center gap-3 rounded-lg border px-3 py-1.5 text-[11.5px]"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <span>
              <strong style={{ color: "var(--text-primary)" }}>{bots.length}</strong>{" "}
              <span style={{ color: "var(--text-muted)" }}>bots</span>
            </span>
            <span className="h-3 w-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />
            <span>
              <strong style={{ color: "var(--text-primary)" }}>{activeCount}</strong>{" "}
              <span style={{ color: "var(--text-muted)" }}>active</span>
            </span>
            <span className="h-3 w-[1px]" style={{ backgroundColor: "var(--border-subtle)" }} />
            <span>
              <strong style={{ color: "var(--text-primary)" }}>{teamEvents.length}</strong>{" "}
              <span style={{ color: "var(--text-muted)" }}>events</span>
            </span>
          </div>

          <button
            onClick={onOpenNewBot}
            className="btn-primary flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>New Bot</span>
          </button>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-5xl space-y-6">
          {/* Live Topology Canvas */}
          <div
            className="michi-dot-grid relative overflow-hidden rounded-xl border p-4"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderColor: "var(--border-subtle)",
            }}
          >
            <div className="mb-2 flex items-center justify-between text-[11px]" style={{ color: "var(--text-muted)" }}>
              <span className="font-medium uppercase tracking-wider text-[10px]">Topology</span>
              <span>Select a node to inspect conversation</span>
            </div>

          {bots.length === 0 ? (
            <div className="py-16 text-center text-xs" style={{ color: "var(--text-muted)" }}>
              No bots yet. Create one to start building your agent network.
            </div>
          ) : (
            <div className="relative mx-auto w-full max-w-[760px]" style={{ height: 340 }}>
              {/* SVG Edges */}
              <svg
                viewBox="0 0 760 340"
                className="pointer-events-none absolute inset-0 h-full w-full"
              >
                <defs>
                  <marker
                    id="arrow-idle"
                    viewBox="0 0 10 10"
                    refX="8"
                    refY="5"
                    markerWidth="5"
                    markerHeight="5"
                    orient="auto-start-reverse"
                  >
                    <path d="M 0 1 L 10 5 L 0 9 z" fill="currentColor" opacity="0.45" />
                  </marker>
                </defs>
                {edges.map((ev) => {
                  const p1 = nodePositions[ev.fromBotId];
                  const p2 = ev.toBotId ? nodePositions[ev.toBotId] : undefined;
                  if (!p1 || !p2) return null;
                  const mx = (p1.x + p2.x) / 2;
                  const my = (p1.y + p2.y) / 2 - 22;
                  const isActive = ev.status === "active";
                  return (
                    <path
                      key={`${ev.fromBotId}-${ev.toBotId}`}
                      d={`M ${p1.x} ${p1.y} Q ${mx} ${my} ${p2.x} ${p2.y}`}
                      fill="none"
                      stroke="currentColor"
                      strokeWidth={isActive ? 2.2 : 1.4}
                      strokeDasharray={isActive ? "6 4" : undefined}
                      opacity={isActive ? 0.95 : 0.25}
                      markerEnd="url(#arrow-idle)"
                    >
                      {isActive && (
                        <animate
                          attributeName="stroke-dashoffset"
                          from="20"
                          to="0"
                          dur="0.8s"
                          repeatCount="indefinite"
                        />
                      )}
                    </path>
                  );
                })}
              </svg>

              {/* Bot Nodes */}
              {bots.map((bot) => {
                const pos = nodePositions[bot.id] || { x: 380, y: 170 };
                const todos = todosByBot[bot.id] || [];
                const doneTodos = todos.filter((t) => t.status === "done").length;
                const activeGoal = todos.find((t) => t.status === "in_progress");
                const mdl = resolveBotModel(bot);

                return (
                  <button
                    key={bot.id}
                    onClick={() => onSelectBot(bot.id)}
                    style={{
                      left: `${(pos.x / 760) * 100}%`,
                      top: `${(pos.y / 340) * 100}%`,
                      transform: "translate(-50%, -50%)",
                      backgroundColor: "var(--bg-elevated)",
                      borderColor:
                        bot.status !== "idle" ? "var(--text-primary)" : "var(--border-strong)",
                    }}
                    className="card-interactive group absolute flex w-48 items-center gap-2.5 rounded-2xl border p-2.5 text-left shadow-lg"
                  >
                    <BotAvatar shape={bot.avatarShape} size="sm" status={bot.status} interactive />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-1">
                        <span className="truncate text-xs font-semibold" style={{ color: "var(--text-primary)" }}>
                          {bot.name}
                        </span>
                        <ModelLogo model={mdl.model} providerKind={mdl.kind} size={11} />
                      </div>
                      <div className="truncate text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                        {bot.status !== "idle" ? bot.status : bot.role}
                      </div>
                      {todos.length > 0 && (
                        <div className="mt-1 truncate font-mono text-[10px]" style={{ color: "var(--text-secondary)" }}>
                          {activeGoal
                            ? `→ ${activeGoal.title}`
                            : `Goals ${doneTodos}/${todos.length}`}
                        </div>
                      )}
                    </div>
                  </button>
                );
              })}
            </div>
          )}
        </div>

          {/* Live Inter-Agent Communication Feed */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <span className="text-[10.5px] font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
                Team Communication Log
              </span>
            </div>

            {teamEvents.length === 0 ? (
              <div
                className="rounded-xl border border-dashed p-8 text-center text-xs"
                style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
              >
                No bot-to-bot interactions yet. Ask any bot to create a teammate or message another bot.
              </div>
            ) : (
              <div
                className="divide-y overflow-hidden rounded-xl border"
                style={{
                  backgroundColor: "var(--bg-surface)",
                  borderColor: "var(--border-subtle)",
                }}
              >
                {teamEvents.slice(0, 30).map((ev) => {
                  const Icon =
                    ev.eventType === "spawn"
                      ? Sparkles
                      : ev.eventType === "read"
                      ? Eye
                      : MessageSquare;
                  return (
                    <div
                      key={ev.id}
                      className="flex items-start justify-between gap-3 px-4 py-3 text-xs transition-colors hover:bg-[var(--bg-hover)]"
                      style={{ borderColor: "var(--border-subtle)" }}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        <span
                          className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border"
                          style={{
                            backgroundColor: "var(--bg-app)",
                            borderColor: "var(--border-subtle)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          <Icon className="h-3.5 w-3.5" />
                        </span>
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              onClick={() => onSelectBot(ev.fromBotId)}
                              className="font-semibold hover:underline"
                              style={{ color: "var(--text-primary)" }}
                            >
                              {ev.fromBotName}
                            </button>
                            {ev.toBotName && (
                              <>
                                <ArrowRight className="h-3 w-3" style={{ color: "var(--text-muted)" }} />
                                <button
                                  onClick={() => ev.toBotId && onSelectBot(ev.toBotId)}
                                  className="font-semibold hover:underline"
                                  style={{ color: "var(--text-primary)" }}
                                >
                                  {ev.toBotName}
                                </button>
                              </>
                            )}
                            <span
                              className="rounded border px-1.5 py-0.5 font-mono text-[10px]"
                              style={{
                                backgroundColor: "var(--bg-app)",
                                borderColor: "var(--border-subtle)",
                                color: "var(--text-muted)",
                              }}
                            >
                              {ev.eventType}
                            </span>
                          </div>
                          <p className="mt-1 break-words" style={{ color: "var(--text-secondary)" }}>
                            {ev.summary}
                          </p>
                        </div>
                      </div>

                      <div className="tabular-nums flex shrink-0 flex-col items-end gap-1 text-[10.5px]" style={{ color: "var(--text-muted)" }}>
                        <span className="inline-flex items-center gap-1">
                          {ev.status === "completed" ? (
                            <CheckCircle2 className="h-3 w-3 text-emerald-400" />
                          ) : ev.status === "error" ? (
                            <AlertCircle className="h-3 w-3 text-rose-400" />
                          ) : (
                            <Clock className="h-3 w-3 animate-spin" />
                          )}
                          <span>{ev.status}</span>
                        </span>
                        {ev.durationMs > 0 && (
                          <span className="font-mono">{(ev.durationMs / 1000).toFixed(1)}s</span>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
