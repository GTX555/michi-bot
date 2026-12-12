import React, { useCallback, useEffect, useState } from "react";
import { listen } from "@tauri-apps/api/event";
import { Clock, Play, Plus, Trash2, Power, History } from "lucide-react";
import type { Bot, Routine, RoutineRun } from "../types";
import { BotAvatar } from "../lib/avatars";
import { api } from "../lib/api";
import { Toggle } from "./Toggle";

interface RoutinesViewProps {
  bots: Bot[];
  onOpenBotChat: (botId: string) => void;
}

export const RoutinesView: React.FC<RoutinesViewProps> = ({
  bots,
  onOpenBotChat,
}) => {
  const [routines, setRoutines] = useState<Routine[]>([]);
  const [runs, setRuns] = useState<RoutineRun[]>([]);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [name, setName] = useState("");
  const [botId, setBotId] = useState(bots[0]?.id || "");
  const [prompt, setPrompt] = useState("");
  const [scheduleType, setScheduleType] = useState<"interval" | "daily" | "cron">("daily");
  const [scheduleValue, setScheduleValue] = useState("09:00");
  const [enabled, setEnabled] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!botId && bots[0]?.id) {
      setBotId(bots[0].id);
    }
  }, [bots, botId]);

  const loadData = useCallback(async () => {
    try {
      const [r, h] = await Promise.all([api.getRoutines(), api.getRoutineRuns()]);
      setRoutines(r);
      setRuns(h);
    } catch {
      // ignore
    }
  }, []);

  useEffect(() => {
    loadData();
    let unsub: (() => void) | undefined;
    listen("routine:updated", () => loadData()).then((u) => {
      unsub = u;
    });
    return () => {
      if (unsub) unsub();
    };
  }, [loadData]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!botId) {
      setError("Create a bot first before scheduling a routine.");
      return;
    }
    setError(null);
    try {
      await api.saveRoutine({
        id: editingId,
        botId,
        name,
        prompt,
        scheduleType,
        scheduleValue,
        enabled,
      });
      setEditingId(null);
      setName("");
      setPrompt("");
      loadData();
    } catch (err) {
      setError(String(err));
    }
  };

  const startEdit = (r: Routine) => {
    setEditingId(r.id);
    setBotId(r.botId);
    setName(r.name);
    setPrompt(r.prompt);
    setScheduleType(r.scheduleType as "interval" | "daily" | "cron");
    setScheduleValue(r.scheduleValue);
    setEnabled(r.enabled);
  };

  return (
    <div className="animate-fade-in flex flex-1 flex-col overflow-hidden" style={{ backgroundColor: "var(--bg-app)" }}>
      <div
        className="flex shrink-0 items-center justify-between border-b px-8 py-4"
        style={{ borderColor: "var(--border-subtle)" }}
      >
        <div>
          <h1 className="text-[17px] font-semibold tracking-tight" style={{ color: "var(--text-primary)" }}>
            Scheduled Routines
          </h1>
          <p className="mt-0.5 text-xs" style={{ color: "var(--text-secondary)" }}>
            Automate recurring bot tasks on intervals, daily times, or cron schedules while Michi Bot runs in the tray.
          </p>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-8 py-6">
        <div className="mx-auto max-w-4xl space-y-6">

        {/* Create / Edit Routine Card */}
        <form
          onSubmit={handleSave}
          className="space-y-3 rounded-2xl border p-4 text-xs"
          style={{
            backgroundColor: "var(--bg-surface)",
            borderColor: "var(--border-subtle)",
          }}
        >
          <div className="flex items-center justify-between">
            <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
              {editingId ? "Edit Routine" : "New Routine"}
            </span>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  setEditingId(null);
                  setName("");
                  setPrompt("");
                }}
                className="btn-ghost rounded px-2 py-0.5 text-xs"
              >
                Cancel edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Routine name (e.g. Morning Brief)"
              required
              className="rounded-xl border px-3 py-2 outline-none focus:border-[var(--border-strong)]"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            />

            <select
              value={botId}
              onChange={(e) => setBotId(e.target.value)}
              disabled={bots.length === 0}
              className="rounded-xl border px-3 py-2 outline-none"
              style={{
                backgroundColor: "var(--bg-app)",
                borderColor: "var(--border-subtle)",
                color: "var(--text-primary)",
              }}
            >
              {bots.length === 0 ? (
                <option value="">No bots created yet</option>
              ) : (
                bots.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.role})
                  </option>
                ))
              )}
            </select>

            <div className="flex gap-2">
              <select
                value={scheduleType}
                onChange={(e) => {
                  const t = e.target.value as "interval" | "daily" | "cron";
                  setScheduleType(t);
                  if (t === "interval") setScheduleValue("30");
                  else if (t === "daily") setScheduleValue("09:00");
                  else setScheduleValue("0 9 * * 1-5");
                }}
                className="rounded-xl border px-2.5 py-2 outline-none"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              >
                <option value="daily">Daily</option>
                <option value="interval">Every N min</option>
                <option value="cron">Cron</option>
              </select>
              <input
                type="text"
                value={scheduleValue}
                onChange={(e) => setScheduleValue(e.target.value)}
                placeholder={
                  scheduleType === "daily"
                    ? "09:00"
                    : scheduleType === "interval"
                    ? "30"
                    : "0 9 * * 1-5"
                }
                required
                className="w-full rounded-xl border px-2.5 py-2 font-mono outline-none focus:border-[var(--border-strong)]"
                style={{
                  backgroundColor: "var(--bg-app)",
                  borderColor: "var(--border-subtle)",
                  color: "var(--text-primary)",
                }}
              />
            </div>
          </div>

          <textarea
            rows={2}
            value={prompt}
            onChange={(e) => setPrompt(e.target.value)}
            placeholder="Task instructions sent to the bot when this routine runs..."
            required
            className="w-full rounded-xl border p-3 outline-none focus:border-[var(--border-strong)]"
            style={{
              backgroundColor: "var(--bg-app)",
              borderColor: "var(--border-subtle)",
              color: "var(--text-primary)",
            }}
          />

          {error && (
            <div className="rounded-lg border border-rose-500/30 bg-rose-500/10 px-3 py-2 text-rose-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-between">
            <div
              onClick={() => setEnabled((v) => !v)}
              className="flex cursor-pointer items-center gap-2.5"
              style={{ color: "var(--text-secondary)" }}
            >
              <Toggle checked={enabled} onChange={setEnabled} size="sm" ariaLabel="Enabled immediately" />
              <span>Enabled immediately</span>
            </div>
            <button
              type="submit"
              disabled={bots.length === 0}
              className="btn-primary flex items-center gap-1.5 rounded-lg px-3.5 py-2 font-semibold"
            >
              <Plus className="h-3.5 w-3.5" />
              <span>{editingId ? "Update Routine" : "Create Routine"}</span>
            </button>
          </div>
        </form>

        {/* Active Routines List */}
        <div className="space-y-2.5">
          {routines.length === 0 ? (
            <div
              className="rounded-2xl border border-dashed p-8 text-center text-xs"
              style={{ borderColor: "var(--border-subtle)", color: "var(--text-muted)" }}
            >
              No scheduled routines yet.
            </div>
          ) : (
            routines.map((r) => {
              const bot = bots.find((b) => b.id === r.botId);
              return (
                <div
                  key={r.id}
                  className="flex flex-col gap-2 rounded-2xl border p-4 sm:flex-row sm:items-center sm:justify-between"
                  style={{
                    backgroundColor: "var(--bg-surface)",
                    borderColor: "var(--border-subtle)",
                  }}
                >
                  <div className="flex min-w-0 items-start gap-3">
                    {bot && <BotAvatar shape={bot.avatarShape} size="sm" />}
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-sm font-semibold" style={{ color: "var(--text-primary)" }}>
                          {r.name}
                        </span>
                        <span
                          className="rounded-full border px-2 py-0.5 font-mono text-[10.5px]"
                          style={{
                            borderColor: "var(--border-subtle)",
                            color: "var(--text-secondary)",
                          }}
                        >
                          {r.scheduleType}: {r.scheduleValue}
                        </span>
                      </div>
                      <p className="mt-1 truncate text-xs" style={{ color: "var(--text-secondary)" }}>
                        {r.prompt}
                      </p>
                      <div className="mt-1 flex flex-wrap gap-3 text-[11px]" style={{ color: "var(--text-muted)" }}>
                        <span>Bot: {bot?.name || r.botId}</span>
                        {r.nextRunAt && (
                          <span>Next: {new Date(r.nextRunAt).toLocaleString()}</span>
                        )}
                        {r.lastRunAt && (
                          <span>Last: {new Date(r.lastRunAt).toLocaleString()}</span>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      onClick={() => api.runRoutineNow(r.id)}
                      title="Run now"
                      className="btn-secondary flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-xs font-medium"
                    >
                      <Play className="h-3 w-3" />
                      <span>Run</span>
                    </button>
                    <button
                      onClick={() => api.toggleRoutine(r.id, !r.enabled).then(loadData)}
                      title={r.enabled ? "Pause routine" : "Enable routine"}
                      className={`flex items-center gap-1 rounded-lg border px-2.5 py-1.5 text-xs transition-colors ${
                        r.enabled
                          ? "border-emerald-500/30 bg-emerald-500/10 text-emerald-400 hover:bg-emerald-500/20"
                          : "btn-secondary"
                      }`}
                    >
                      <Power className="h-3 w-3" />
                      <span>{r.enabled ? "On" : "Paused"}</span>
                    </button>
                    <button
                      onClick={() => startEdit(r)}
                      className="btn-secondary rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      Edit
                    </button>
                    <button
                      onClick={() => api.deleteRoutine(r.id).then(loadData)}
                      className="flex h-8 w-8 items-center justify-center rounded-lg border border-rose-500/20 text-rose-400 hover:bg-rose-500/10 active:scale-95"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              );
            })
          )}
        </div>

        {/* Recent Routine Runs */}
        {runs.length > 0 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider" style={{ color: "var(--text-muted)" }}>
              <History className="h-3.5 w-3.5" />
              <span>Recent Executions</span>
            </div>
            <div className="space-y-1.5">
              {runs.slice(0, 10).map((run) => {
                const rtn = routines.find((r) => r.id === run.routineId);
                return (
                  <div
                    key={run.id}
                    onClick={() => onOpenBotChat(run.botId)}
                    className="card-interactive flex cursor-pointer items-center justify-between rounded-xl border px-3.5 py-2.5 text-xs"
                    style={{
                      backgroundColor: "var(--bg-surface)",
                      borderColor: "var(--border-subtle)",
                    }}
                  >
                    <div className="min-w-0 pr-4">
                      <div className="flex items-center gap-2">
                        <Clock className="h-3 w-3 shrink-0" style={{ color: "var(--text-muted)" }} />
                        <span className="font-medium" style={{ color: "var(--text-primary)" }}>
                          {rtn?.name || "Routine"}
                        </span>
                        <span
                          className={`rounded-full px-2 py-0.5 text-[10px] ${
                            run.status === "completed"
                              ? "bg-emerald-500/15 text-emerald-400"
                              : run.status === "error"
                              ? "bg-rose-500/15 text-rose-400"
                              : "bg-white/10 text-[var(--text-secondary)]"
                          }`}
                        >
                          {run.status}
                        </span>
                      </div>
                      {run.summary && (
                        <p className="mt-0.5 truncate" style={{ color: "var(--text-secondary)" }}>
                          {run.summary}
                        </p>
                      )}
                    </div>
                    <span className="shrink-0 text-[11px]" style={{ color: "var(--text-muted)" }}>
                      {new Date(run.startedAt).toLocaleString()}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        )}
        </div>
      </div>
    </div>
  );
};
