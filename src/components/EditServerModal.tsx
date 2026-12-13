import React, { useState, useEffect } from "react";
import {
  X,
  Sliders,
  Cpu,
  Save,
  Sparkles,
  AlertTriangle,
  Loader2,
} from "lucide-react";
import { JavaRuntime, ServerProfile } from "../types";
import { api } from "../lib/api";

interface EditServerModalProps {
  server: ServerProfile;
  isOpen: boolean;
  isRunning?: boolean;
  onClose: () => void;
  onSaved: (updated: ServerProfile) => void;
}

const AIKARS_FLAGS =
  "-XX:+UseG1GC -XX:+ParallelRefProcEnabled -XX:MaxGCPauseMillis=200 -XX:+UnlockExperimentalVMOptions -XX:+DisableExplicitGC -XX:+AlwaysPreTouch -XX:G1NewSizePercent=30 -XX:G1MaxNewSizePercent=40 -XX:G1HeapRegionSize=8M -XX:G1ReservePercent=20 -XX:G1HeapWastePercent=5 -XX:G1MixedGCCountTarget=4 -XX:InitiatingHeapOccupancyPercent=15 -XX:G1MixedGCLiveThresholdPercent=90 -XX:G1RSetUpdatingPauseTimePercent=5 -XX:SurvivorRatio=32 -XX:+PerfDisableSharedMem -XX:MaxTenuringThreshold=1";

export const EditServerModal: React.FC<EditServerModalProps> = ({
  server,
  isOpen,
  isRunning = false,
  onClose,
  onSaved,
}) => {
  const [name, setName] = useState(server.name);
  const [port, setPort] = useState(server.port);
  const [minRamMb, setMinRamMb] = useState(server.min_ram_mb);
  const [maxRamMb, setMaxRamMb] = useState(server.max_ram_mb);
  const [javaPath, setJavaPath] = useState(server.java_path || "");
  const [jvmFlags, setJvmFlags] = useState(server.jvm_flags);
  const [groupName, setGroupName] = useState(server.group_name || "");
  const [stackRole, setStackRole] = useState<string>(server.stack_role || "");
  const [autoRestart, setAutoRestart] = useState(server.auto_restart ?? true);
  const [autostart, setAutostart] = useState(server.autostart ?? false);
  const [javas, setJavas] = useState<JavaRuntime[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setName(server.name);
    setPort(server.port);
    setMinRamMb(server.min_ram_mb);
    setMaxRamMb(server.max_ram_mb);
    setJavaPath(server.java_path || "");
    setJvmFlags(server.jvm_flags);
    setGroupName(server.group_name || server.group_id || "");
    setStackRole(server.stack_role || "");
    setAutoRestart(server.auto_restart ?? true);
    setAutostart(server.autostart ?? false);
    setError(null);

    api
      .detectJavaRuntimes()
      .then(setJavas)
      .catch(() => {});
  }, [isOpen, server.id]);

  if (!isOpen) return null;

  const maxRamGb = Math.max(1, Math.round(maxRamMb / 1024));

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setError(null);
    try {
      const cleanGroupName = groupName.trim();
      const computedGroupId = cleanGroupName
        ? cleanGroupName.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "")
        : null;
      const updated = await api.updateServerProfile({
        ...server,
        name: name.trim(),
        port: Number(port),
        min_ram_mb: Number(minRamMb),
        max_ram_mb: Number(maxRamMb),
        java_path: javaPath.trim() ? javaPath.trim() : null,
        jvm_flags: jvmFlags.trim() || "-XX:+UseG1GC",
        group_id: computedGroupId || null,
        group_name: cleanGroupName || null,
        stack_role: computedGroupId && stackRole ? stackRole : null,
        auto_restart: autoRestart,
        autostart,
      });
      onSaved(updated);
      onClose();
    } catch (err) {
      setError(String(err));
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !saving) onClose();
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in"
    >
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col">
        <div className="px-6 py-4 border-b border-border bg-secondary/30 flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-400">
              <Sliders className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-sm font-bold text-foreground">Edit Server Settings</h3>
              <p className="text-[11px] text-muted-foreground">
                Adjust memory allocation, Java runtime, port, and JVM flags for {server.name}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSave} className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {isRunning && (
            <div className="p-3 rounded-lg bg-amber-500/10 border border-amber-500/30 text-amber-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0" />
              <span>
                This server is currently running. Changes to RAM, Java, port, or JVM flags will take effect after a restart.
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <div className="sm:col-span-2 space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Server Name</label>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="w-full bg-secondary/60 border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </div>

            <div className="space-y-1.5">
              <label className="text-xs font-semibold text-foreground">Port</label>
              <input
                type="number"
                min={1024}
                max={65535}
                required
                value={port}
                onChange={(e) => setPort(Number(e.target.value))}
                className="w-full bg-secondary/60 border border-border rounded-lg px-3 py-2 text-xs text-foreground font-mono focus:outline-none focus:ring-1 focus:ring-emerald-500"
              />
            </div>
          </div>

          {/* Memory Allocation */}
          <div className="p-4 rounded-xl bg-secondary/30 border border-border space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-foreground">Memory Allocation (RAM)</span>
              <span className="text-xs font-mono font-bold text-emerald-400">
                {(minRamMb / 1024).toFixed(1)} GB min / {(maxRamMb / 1024).toFixed(1)} GB max
              </span>
            </div>

            <input
              type="range"
              min={1}
              max={Math.max(32, maxRamGb)}
              step={1}
              value={maxRamGb}
              onChange={(e) => {
                const gb = Number(e.target.value);
                const mb = gb * 1024;
                setMaxRamMb(mb);
                if (minRamMb > mb) setMinRamMb(mb);
              }}
              className="w-full accent-emerald-500 h-2 bg-secondary rounded-lg cursor-pointer"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                {[2, 4, 6, 8, 12, 16].map((gb) => (
                  <button
                    key={gb}
                    type="button"
                    onClick={() => {
                      const mb = gb * 1024;
                      setMaxRamMb(mb);
                      setMinRamMb(Math.min(minRamMb, Math.max(1024, Math.floor(mb / 2))));
                    }}
                    className={`px-2 py-1 text-[11px] font-mono rounded-md border transition-colors ${
                      maxRamMb === gb * 1024
                        ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-bold"
                        : "bg-secondary/60 text-muted-foreground hover:text-foreground border-border"
                    }`}
                  >
                    {gb} GB
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-2 text-[11px]">
                <label className="text-muted-foreground">Min MB:</label>
                <input
                  type="number"
                  min={512}
                  max={maxRamMb}
                  step={512}
                  value={minRamMb}
                  onChange={(e) => setMinRamMb(Number(e.target.value))}
                  className="w-20 bg-background/80 border border-border rounded px-2 py-1 text-xs font-mono text-foreground"
                />
              </div>
            </div>
          </div>

          {/* Java Runtime */}
          <div className="space-y-1.5">
            <label className="text-xs font-semibold text-foreground flex items-center gap-1.5">
              <Cpu className="w-3.5 h-3.5 text-emerald-400" />
              Java Runtime
            </label>
            <select
              value={javaPath}
              onChange={(e) => setJavaPath(e.target.value)}
              className="w-full bg-secondary/60 border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
            >
              <option value="">System Default Java (PATH)</option>
              {javas.map((j) => (
                <option key={j.path} value={j.path}>
                  {j.vendor} Java {j.major_version} ({j.version_str}) — {j.path}
                </option>
              ))}
            </select>
          </div>

          {/* JVM Flags */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <label className="text-xs font-semibold text-foreground">JVM Flags</label>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setJvmFlags(AIKARS_FLAGS)}
                  className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-300 border border-emerald-500/30 font-semibold flex items-center gap-1 transition-colors"
                  title="Apply Aikar's optimized G1GC flags for Minecraft servers"
                >
                  <Sparkles className="w-3 h-3" />
                  Apply Aikar&apos;s Flags
                </button>
                <button
                  type="button"
                  onClick={() => setJvmFlags("-XX:+UseG1GC")}
                  className="text-[10px] px-2 py-0.5 rounded bg-secondary hover:bg-secondary/80 text-muted-foreground hover:text-foreground border border-border transition-colors"
                >
                  Reset Default
                </button>
              </div>
            </div>
            <textarea
              rows={3}
              value={jvmFlags}
              onChange={(e) => setJvmFlags(e.target.value)}
              className="w-full bg-secondary/60 border border-border rounded-lg px-3 py-2 text-[11px] font-mono text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 leading-relaxed"
              placeholder="-XX:+UseG1GC"
            />
          </div>

          {/* Proxy Stack Group & Watchdog */}
          <div className="p-3.5 rounded-xl bg-secondary/25 border border-border space-y-3">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-foreground">Proxy Stack Group</label>
                <input
                  type="text"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                  placeholder="e.g. Survival Network (optional)"
                  className="w-full bg-background/80 border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
                />
              </div>
              <div className="space-y-1">
                <label className="text-[11px] font-semibold text-foreground">Stack Role</label>
                <select
                  value={stackRole}
                  onChange={(e) => setStackRole(e.target.value)}
                  className="w-full bg-background/80 border border-border rounded-lg px-2.5 py-1.5 text-xs text-foreground"
                >
                  <option value="">Auto / Standalone</option>
                  <option value="proxy">Proxy Router (Velocity / BungeeCord)</option>
                  <option value="backend">Backend Server (Lobby / Survival)</option>
                </select>
              </div>
            </div>

            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={autoRestart}
                onChange={(e) => setAutoRestart(e.target.checked)}
                className="w-3.5 h-3.5 accent-emerald-500"
              />
              <span>Auto-restart on unexpected crash (protected by 3-in-60s Loop Guard)</span>
            </label>

            <label className="flex items-center gap-2 text-xs text-muted-foreground cursor-pointer">
              <input
                type="checkbox"
                checked={autostart}
                onChange={(e) => setAutostart(e.target.checked)}
                className="w-3.5 h-3.5 accent-emerald-500"
              />
              <span>Auto-start this server automatically when MCSet launches</span>
            </label>
          </div>

          <div className="pt-2 border-t border-border flex items-center justify-end gap-2.5">
            <button
              type="button"
              onClick={onClose}
              disabled={saving}
              className="px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving}
              className="px-5 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg shadow-md shadow-emerald-500/20 flex items-center gap-1.5 transition-all disabled:opacity-50"
            >
              {saving ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Save className="w-3.5 h-3.5" />}
              {saving ? "Saving..." : "Save Changes"}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
};
