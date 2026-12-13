import React, { useEffect, useState } from "react";
import {
  Clock,
  Plus,
  Play,
  Trash2,
  Power,
  Moon,
  ShieldAlert,
  ArrowUp,
  ArrowDown,
  Save,
  Loader2,
  CheckCircle2,
  AlertTriangle,
} from "lucide-react";
import {
  ServerProfile,
  TaskChain,
  TaskChainExecutionEvent,
  TaskChainStep,
} from "../types";
import { api } from "../lib/api";

interface AutomationViewProps {
  server: ServerProfile;
  onProfileUpdated: (updated: ServerProfile) => void;
}

const DEFAULT_RESTART_CHAIN: TaskChainStep[] = [
  { type: "send_command", command: "/say Server restarting for backup in 60 seconds..." },
  { type: "delay", seconds: 60 },
  { type: "send_command", command: "/save-all" },
  { type: "stop_server" },
  { type: "create_backup", description: "Scheduled maintenance snapshot" },
  { type: "start_server" },
];

const CRON_PRESETS = [
  { label: "Daily 04:00 AM", expr: "0 4 * * *" },
  { label: "Every 6 Hours", expr: "0 */6 * * *" },
  { label: "Every Hour", expr: "0 * * * *" },
  { label: "Every 30 Min", expr: "*/30 * * * *" },
];

export const AutomationView: React.FC<AutomationViewProps> = ({
  server,
  onProfileUpdated,
}) => {
  const [chains, setChains] = useState<TaskChain[]>([]);
  const [loading, setLoading] = useState(true);
  const [execEvents, setExecEvents] = useState<Record<string, TaskChainExecutionEvent>>({});

  // New chain composer
  const [composerOpen, setComposerOpen] = useState(false);
  const [newName, setNewName] = useState("Nightly Restart & Backup");
  const [newCron, setNewCron] = useState("0 4 * * *");
  const [newSteps, setNewSteps] = useState<TaskChainStep[]>(DEFAULT_RESTART_CHAIN);
  const [savingChain, setSavingChain] = useState(false);

  // Per-server Boot Autostart + Watchdog + Auto-Sleep policy state
  const [autostart, setAutostart] = useState(server.autostart ?? false);
  const [autoRestart, setAutoRestart] = useState(server.auto_restart ?? true);
  const [autoSleepEnabled, setAutoSleepEnabled] = useState(server.auto_sleep_enabled ?? false);
  const [idleMinutes, setIdleMinutes] = useState(server.auto_sleep_idle_minutes ?? 15);
  const [sleepMotd, setSleepMotd] = useState(
    server.sleep_motd || "Server is sleeping — join to wake!"
  );
  const [savingPolicy, setSavingPolicy] = useState(false);
  const [notice, setNotice] = useState<{ type: "success" | "error"; text: string } | null>(null);

  useEffect(() => {
    setAutostart(server.autostart ?? false);
    setAutoRestart(server.auto_restart ?? true);
    setAutoSleepEnabled(server.auto_sleep_enabled ?? false);
    setIdleMinutes(server.auto_sleep_idle_minutes ?? 15);
    setSleepMotd(server.sleep_motd || "Server is sleeping — join to wake!");
  }, [server]);

  const loadChains = async () => {
    setLoading(true);
    try {
      const list = await api.listTaskChains(server.id);
      setChains(list);
    } catch (err) {
      setNotice({ type: "error", text: `Failed to load schedules: ${String(err)}` });
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    loadChains();

    let unlisten: (() => void) | undefined;
    api
      .listenTaskChainStatus((evt) => {
        if (evt.server_id === server.id) {
          setExecEvents((prev) => ({ ...prev, [evt.chain_id]: evt }));
          if (evt.status !== "running") {
            loadChains();
          }
        }
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      if (unlisten) unlisten();
    };
  }, [server.id]);

  const handleSaveLifecyclePolicy = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingPolicy(true);
    setNotice(null);
    try {
      const updated = await api.updateServerProfile({
        ...server,
        autostart,
        auto_restart: autoRestart,
        auto_sleep_enabled: autoSleepEnabled,
        auto_sleep_idle_minutes: Math.max(1, Math.min(1440, Number(idleMinutes) || 15)),
        sleep_motd: sleepMotd.trim() || "Server is sleeping — join to wake!",
      });
      onProfileUpdated(updated);
      setNotice({ type: "success", text: "Saved Boot Auto-Start, Watchdog, and Auto-Sleep policy." });
    } catch (err) {
      setNotice({ type: "error", text: String(err) });
    } finally {
      setSavingPolicy(false);
    }
  };

  const handleCreateChain = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingChain(true);
    setNotice(null);
    try {
      await api.createTaskChain({
        server_id: server.id,
        name: newName.trim(),
        cron_expr: newCron.trim(),
        enabled: true,
        steps: newSteps,
      });
      setComposerOpen(false);
      await loadChains();
      setNotice({ type: "success", text: "Created scheduled cron task chain." });
    } catch (err) {
      setNotice({ type: "error", text: String(err) });
    } finally {
      setSavingChain(false);
    }
  };

  const handleToggleChain = async (chain: TaskChain) => {
    try {
      const updated = await api.toggleTaskChain(chain.id, !chain.enabled);
      setChains((prev) => prev.map((c) => (c.id === updated.id ? updated : c)));
    } catch (err) {
      setNotice({ type: "error", text: String(err) });
    }
  };

  const handleDeleteChain = async (chainId: string) => {
    try {
      await api.deleteTaskChain(chainId);
      setChains((prev) => prev.filter((c) => c.id !== chainId));
    } catch (err) {
      setNotice({ type: "error", text: String(err) });
    }
  };

  const handleRunNow = async (chainId: string) => {
    setNotice(null);
    try {
      await api.runTaskChainNow(chainId);
    } catch (err) {
      setNotice({ type: "error", text: `Task chain execution error: ${String(err)}` });
    }
  };

  const addStep = (type: TaskChainStep["type"]) => {
    const step: TaskChainStep =
      type === "send_command"
        ? { type: "send_command", command: "/say Scheduled maintenance..." }
        : type === "delay"
        ? { type: "delay", seconds: 30 }
        : type === "create_backup"
        ? { type: "create_backup", description: "Scheduled backup" }
        : type === "stop_server"
        ? { type: "stop_server" }
        : { type: "start_server" };
    setNewSteps((prev) => [...prev, step]);
  };

  const moveStep = (idx: number, dir: -1 | 1) => {
    const target = idx + dir;
    if (target < 0 || target >= newSteps.length) return;
    setNewSteps((prev) => {
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(target, 0, item);
      return copy;
    });
  };

  const formatStep = (step: TaskChainStep): string => {
    switch (step.type) {
      case "send_command":
        return `Command: ${step.command}`;
      case "delay":
        return `Delay ${step.seconds}s`;
      case "stop_server":
        return "Stop Server";
      case "create_backup":
        return `Backup (${step.description || "Snapshot"})`;
      case "start_server":
        return "Start Server";
    }
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-y-auto p-6 space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4 bg-card border border-border p-4 rounded-xl shadow-sm">
        <div className="flex items-center gap-3">
          <div className="w-10 h-10 rounded-xl bg-emerald-500/20 text-emerald-400 border border-emerald-500/30 flex items-center justify-center shrink-0">
            <Clock className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-lg font-bold text-foreground">Automation, Watchdog &amp; Auto-Sleep</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Configure crash recovery, Wake-on-Join sleep proxy, and SQLite-backed cron task chains for{" "}
              <strong className="text-foreground">{server.name}</strong>
            </p>
          </div>
        </div>
      </div>

      {notice && (
        <div
          className={`p-3 rounded-xl border text-xs flex items-center justify-between gap-2 ${
            notice.type === "success"
              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
              : "bg-rose-500/15 border-rose-500/30 text-rose-300"
          }`}
        >
          <span className="flex items-center gap-2">
            {notice.type === "success" ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            {notice.text}
          </span>
          <button onClick={() => setNotice(null)} className="font-bold opacity-75 hover:opacity-100">
            &times;
          </button>
        </div>
      )}

      {/* Watchdog & Auto-Sleep Configuration */}
      <form
        onSubmit={handleSaveLifecyclePolicy}
        className="bg-card border border-border rounded-xl p-5 space-y-4 shadow-sm"
      >
        <div className="flex items-center justify-between">
          <h3 className="text-sm font-bold text-foreground">Smart Lifecycle &amp; Crash Recovery</h3>
          <button
            type="submit"
            disabled={savingPolicy}
            className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
          >
            {savingPolicy ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
            Save Policy
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-xl bg-secondary/40 border border-border space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Power className="w-4 h-4 text-emerald-400" />
                <span className="text-xs font-bold text-foreground">Boot Auto-Start</span>
              </div>
              <input
                type="checkbox"
                aria-label="Auto-Start Server on Launch"
                checked={autostart}
                onChange={(e) => setAutostart(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 cursor-pointer"
              />
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Automatically starts <strong>only this selected server</strong> when MCSet launches (including OS login daemon startup). Proxies always start before backends. Leave off for unused/test servers.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-secondary/40 border border-border space-y-2.5">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <ShieldAlert className="w-4 h-4 text-amber-400" />
                <span className="text-xs font-bold text-foreground">Crash Watchdog &amp; Loop Guard</span>
              </div>
              <input
                type="checkbox"
                checked={autoRestart}
                onChange={(e) => setAutoRestart(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 cursor-pointer"
              />
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              Monitors Java child termination via <code className="text-emerald-400">wait().await</code>.
              Automatically restarts after unexpected exits and triggers AI Crash-Log Triage. If the
              server crashes <strong>3 times within 60 seconds</strong>, Loop Guard aborts auto-restart and alerts you.
            </p>
          </div>

          <div className="p-4 rounded-xl bg-secondary/40 border border-border space-y-3">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Moon className="w-4 h-4 text-indigo-400" />
                <span className="text-xs font-bold text-foreground">Auto-Sleep &amp; Wake-on-Join</span>
              </div>
              <input
                type="checkbox"
                checked={autoSleepEnabled}
                onChange={(e) => setAutoSleepEnabled(e.target.checked)}
                className="w-4 h-4 accent-emerald-500 cursor-pointer"
              />
            </div>
            <p className="text-[11px] text-muted-foreground leading-relaxed">
              When idle with 0 players, stops Java cleanly and binds a lightweight Minecraft protocol
              listener on port <code className="font-mono text-foreground">{server.port}</code> to serve custom ping MOTDs and boot Java on player join.
            </p>

            <div className="grid grid-cols-3 gap-2 pt-1">
              <div>
                <label className="text-[10px] font-semibold text-muted-foreground uppercase">Idle (min)</label>
                <input
                  type="number"
                  min={1}
                  max={1440}
                  value={idleMinutes}
                  onChange={(e) => setIdleMinutes(Number(e.target.value))}
                  className="mt-1 w-full bg-background/80 border border-border rounded px-2.5 py-1.5 text-xs font-mono text-foreground"
                />
              </div>
              <div className="col-span-2">
                <label className="text-[10px] font-semibold text-muted-foreground uppercase">Sleeping MOTD</label>
                <input
                  type="text"
                  value={sleepMotd}
                  onChange={(e) => setSleepMotd(e.target.value)}
                  placeholder="Server is sleeping — join to wake!"
                  className="mt-1 w-full bg-background/80 border border-border rounded px-2.5 py-1.5 text-xs text-foreground"
                />
              </div>
            </div>
          </div>
        </div>
      </form>

      {/* Cron-Style Task Chains */}
      <div className="bg-card border border-border rounded-xl p-5 space-y-4 shadow-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h3 className="text-sm font-bold text-foreground">Cron-Style Task Chains</h3>
            <p className="text-[11px] text-muted-foreground">
              Persisted multi-step workflows executed automatically on cron schedule
            </p>
          </div>
          <button
            type="button"
            onClick={() => setComposerOpen((prev) => !prev)}
            className="px-3.5 py-1.5 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg flex items-center gap-1.5 transition-colors"
          >
            <Plus className="w-3.5 h-3.5" />
            {composerOpen ? "Close Builder" : "New Task Chain"}
          </button>
        </div>

        {composerOpen && (
          <form
            onSubmit={handleCreateChain}
            className="p-4 rounded-xl border border-emerald-500/40 bg-emerald-950/15 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">Workflow Name</label>
                <input
                  type="text"
                  required
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  className="w-full bg-secondary/70 border border-border rounded-lg px-3 py-2 text-xs text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-xs font-semibold text-foreground">
                  Cron Schedule <span className="text-muted-foreground font-normal">(5-field or 6-field)</span>
                </label>
                <input
                  type="text"
                  required
                  value={newCron}
                  onChange={(e) => setNewCron(e.target.value)}
                  placeholder="0 4 * * *"
                  className="w-full bg-secondary/70 border border-border rounded-lg px-3 py-2 text-xs font-mono text-foreground"
                />
                <div className="flex flex-wrap gap-1 pt-1">
                  {CRON_PRESETS.map((p) => (
                    <button
                      key={p.expr}
                      type="button"
                      onClick={() => setNewCron(p.expr)}
                      className="text-[10px] px-2 py-0.5 rounded bg-secondary border border-border text-muted-foreground hover:text-foreground"
                    >
                      {p.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-semibold text-foreground">Ordered Steps ({newSteps.length})</span>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => addStep("send_command")} className="text-[11px] px-2 py-1 rounded bg-secondary border border-border hover:border-emerald-500/40">+ Command</button>
                  <button type="button" onClick={() => addStep("delay")} className="text-[11px] px-2 py-1 rounded bg-secondary border border-border hover:border-emerald-500/40">+ Delay</button>
                  <button type="button" onClick={() => addStep("stop_server")} className="text-[11px] px-2 py-1 rounded bg-secondary border border-border hover:border-emerald-500/40">+ Stop</button>
                  <button type="button" onClick={() => addStep("create_backup")} className="text-[11px] px-2 py-1 rounded bg-secondary border border-border hover:border-emerald-500/40">+ Backup</button>
                  <button type="button" onClick={() => addStep("start_server")} className="text-[11px] px-2 py-1 rounded bg-secondary border border-border hover:border-emerald-500/40">+ Start</button>
                </div>
              </div>

              <div className="space-y-2">
                {newSteps.map((step, idx) => (
                  <div
                    key={idx}
                    className="flex flex-wrap items-center gap-2 p-2.5 rounded-lg bg-secondary/50 border border-border"
                  >
                    <span className="font-mono text-[10px] text-emerald-400 w-5">#{idx + 1}</span>
                    <span className="text-xs font-semibold text-foreground min-w-28 capitalize">
                      {step.type.replace("_", " ")}
                    </span>

                    {step.type === "send_command" && (
                      <input
                        type="text"
                        value={step.command}
                        onChange={(e) =>
                          setNewSteps((prev) =>
                            prev.map((s, i) => (i === idx ? { type: "send_command", command: e.target.value } : s))
                          )
                        }
                        className="flex-1 min-w-44 bg-background/80 border border-border rounded px-2.5 py-1 text-xs font-mono text-foreground"
                      />
                    )}
                    {step.type === "delay" && (
                      <div className="flex items-center gap-1.5 flex-1">
                        <input
                          type="number"
                          min={1}
                          max={3600}
                          value={step.seconds}
                          onChange={(e) =>
                            setNewSteps((prev) =>
                              prev.map((s, i) =>
                                i === idx ? { type: "delay", seconds: Math.max(1, Number(e.target.value) || 1) } : s
                              )
                            )
                          }
                          className="w-24 bg-background/80 border border-border rounded px-2.5 py-1 text-xs font-mono text-foreground"
                        />
                        <span className="text-xs text-muted-foreground">seconds</span>
                      </div>
                    )}
                    {step.type === "create_backup" && (
                      <input
                        type="text"
                        value={step.description || ""}
                        placeholder="Backup description"
                        onChange={(e) =>
                          setNewSteps((prev) =>
                            prev.map((s, i) =>
                              i === idx ? { type: "create_backup", description: e.target.value } : s
                            )
                          )
                        }
                        className="flex-1 min-w-44 bg-background/80 border border-border rounded px-2.5 py-1 text-xs text-foreground"
                      />
                    )}
                    {(step.type === "stop_server" || step.type === "start_server") && (
                      <span className="flex-1 text-[11px] text-muted-foreground">
                        {step.type === "stop_server" ? "Gracefully shuts down Java process" : "Starts Java server"}
                      </span>
                    )}

                    <div className="flex items-center gap-1">
                      <button type="button" onClick={() => moveStep(idx, -1)} className="p-1 rounded hover:bg-secondary text-muted-foreground">
                        <ArrowUp className="w-3.5 h-3.5" />
                      </button>
                      <button type="button" onClick={() => moveStep(idx, 1)} className="p-1 rounded hover:bg-secondary text-muted-foreground">
                        <ArrowDown className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => setNewSteps((prev) => prev.filter((_, i) => i !== idx))}
                        className="p-1 rounded hover:bg-rose-500/20 text-rose-400"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>

            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setComposerOpen(false)}
                className="px-3 py-1.5 text-xs rounded-lg bg-secondary text-foreground border border-border"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingChain}
                className="px-4 py-1.5 text-xs font-bold rounded-lg bg-emerald-500 hover:bg-emerald-400 text-background disabled:opacity-50"
              >
                {savingChain ? "Saving..." : "Save Cron Workflow"}
              </button>
            </div>
          </form>
        )}

        {loading ? (
          <div className="py-8 text-center text-xs text-muted-foreground">Loading scheduled workflows...</div>
        ) : chains.length === 0 ? (
          <div className="py-8 text-center text-xs text-muted-foreground border border-dashed border-border rounded-xl">
            No scheduled task chains configured for {server.name} yet. Click <strong>New Task Chain</strong> to create one.
          </div>
        ) : (
          <div className="space-y-3">
            {chains.map((chain) => {
              const live = execEvents[chain.id];
              return (
                <div
                  key={chain.id}
                  className="p-4 rounded-xl border border-border bg-secondary/30 flex flex-col gap-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2.5">
                      <span className="text-sm font-bold text-foreground">{chain.name}</span>
                      <code className="px-2 py-0.5 rounded bg-background/80 border border-border font-mono text-[11px] text-emerald-400">
                        {chain.cron_expr}
                      </code>
                      <span
                        className={`text-[10px] px-2 py-0.5 rounded-full font-semibold ${
                          chain.enabled
                            ? "bg-emerald-500/20 text-emerald-300"
                            : "bg-secondary text-muted-foreground"
                        }`}
                      >
                        {chain.enabled ? "Enabled" : "Paused"}
                      </span>
                    </div>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => handleRunNow(chain.id)}
                        className="px-2.5 py-1 text-xs font-semibold bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 rounded-lg flex items-center gap-1"
                      >
                        <Play className="w-3 h-3" /> Run Now
                      </button>
                      <button
                        type="button"
                        onClick={() => handleToggleChain(chain)}
                        className="px-2.5 py-1 text-xs bg-secondary hover:bg-secondary/80 border border-border rounded-lg flex items-center gap-1"
                      >
                        <Power className="w-3 h-3" /> {chain.enabled ? "Pause" : "Enable"}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteChain(chain.id)}
                        className="p-1.5 text-rose-400 hover:bg-rose-500/15 rounded-lg border border-border"
                        title="Delete task chain"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                    {chain.steps.map((st, idx) => (
                      <span
                        key={idx}
                        className="px-2 py-0.5 rounded bg-background/70 border border-border text-muted-foreground font-mono"
                      >
                        {idx + 1}. {formatStep(st)}
                      </span>
                    ))}
                  </div>

                  {(live || chain.last_run_at) && (
                    <div className="text-[11px] text-muted-foreground flex items-center justify-between pt-1 border-t border-border/50">
                      <span>
                        {live?.status === "running"
                          ? `Executing step ${live.step_index}/${live.total_steps}: ${live.message}`
                          : chain.last_status
                          ? `Last run (${chain.last_status.toUpperCase()}): ${
                              chain.last_run_at
                                ? new Date(chain.last_run_at * 1000).toLocaleString()
                                : ""
                            }${chain.last_error ? ` — ${chain.last_error}` : ""}`
                          : ""}
                      </span>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
