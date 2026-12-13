import React, { useEffect, useState } from "react";
import {
  Server,
  Play,
  Square,
  Trash2,
  PlusCircle,
  Search,
  FolderOpen,
  Share2,
  Layers,
  Sliders,
  AlertCircle,
  Network,
  Gauge,
  Power,
} from "lucide-react";
import { ServerProfile, ServerStatus, SystemMemoryInfo } from "../types";
import { api } from "../lib/api";
import { ShareServerModal } from "./ShareServerModal";
import { EditServerModal } from "./EditServerModal";

interface ServerListProps {
  servers: ServerProfile[];
  activeServer: ServerProfile | null;
  onSelectServer: (server: ServerProfile) => void;
  onOpenCreateModal: (category?: "standard" | "modpack") => void;
  onServerDeleted: (serverId: string) => void;
  onProfileUpdated: (updated: ServerProfile) => void;
  serverStatuses: Record<string, ServerStatus>;
  onStartServer: (serverId: string) => void;
  onStopServer: (serverId: string) => void;
}

const formatRam = (mb: number) => {
  if (mb < 1024) return `${mb} MB`;
  const gb = mb / 1024;
  return Number.isInteger(gb) ? `${gb} GB` : `${gb.toFixed(1)} GB`;
};

export const ServerList: React.FC<ServerListProps> = ({
  servers,
  activeServer,
  onSelectServer,
  onOpenCreateModal,
  onServerDeleted,
  onProfileUpdated,
  serverStatuses,
  onStartServer,
  onStopServer,
}) => {
  const [search, setSearch] = useState("");
  const [deleteModalServer, setDeleteModalServer] = useState<ServerProfile | null>(null);
  const [shareModalServer, setShareModalServer] = useState<ServerProfile | null>(null);
  const [editModalServer, setEditModalServer] = useState<ServerProfile | null>(null);
  const [deleteFiles, setDeleteFiles] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sysMem, setSysMem] = useState<SystemMemoryInfo | null>(null);
  const [stackBusyId, setStackBusyId] = useState<string | null>(null);

  useEffect(() => {
    api
      .getSystemMemoryInfo()
      .then((m) => {
        if (m) setSysMem(m);
      })
      .catch(() => {});
  }, [servers.length]);

  const filteredServers = servers.filter((s) =>
    s.name.toLowerCase().includes(search.toLowerCase()) ||
    s.server_type.toLowerCase().includes(search.toLowerCase()) ||
    s.minecraft_version.includes(search) ||
    (s.group_name || "").toLowerCase().includes(search.toLowerCase())
  );

  // Separate grouped proxy stacks vs standalone servers cleanly
  const groupedStacks = React.useMemo(() => {
    const groups = new Map<string, { id: string; name: string; members: ServerProfile[] }>();
    const standalone: ServerProfile[] = [];
    for (const srv of filteredServers) {
      const gid = srv.group_id?.trim();
      if (gid) {
        const cur = groups.get(gid) || {
          id: gid,
          name: srv.group_name?.trim() || gid,
          members: [],
        };
        cur.members.push(srv);
        groups.set(gid, cur);
      } else {
        standalone.push(srv);
      }
    }
    return {
      stacks: Array.from(groups.values()),
      standalone,
    };
  }, [filteredServers]);

  const handleStartStack = async (groupId: string) => {
    setStackBusyId(groupId);
    setErrorMsg(null);
    try {
      await api.startServerStack(groupId);
    } catch (err) {
      setErrorMsg(`Failed starting stack: ${String(err)}`);
    } finally {
      setStackBusyId(null);
    }
  };

  const handleStopStack = async (groupId: string) => {
    setStackBusyId(groupId);
    setErrorMsg(null);
    try {
      await api.stopServerStack(groupId);
    } catch (err) {
      setErrorMsg(`Failed stopping stack: ${String(err)}`);
    } finally {
      setStackBusyId(null);
    }
  };

  const handleDeleteConfirm = async () => {
    if (!deleteModalServer) return;
    setDeleting(true);
    try {
      await api.deleteServer(deleteModalServer.id, deleteFiles);
      onServerDeleted(deleteModalServer.id);
      setDeleteModalServer(null);
    } catch (err) {
      setErrorMsg(`Failed to delete server: ${String(err)}`);
    } finally {
      setDeleting(false);
    }
  };

  const renderServerCard = (server: ServerProfile) => {
    const isActive = activeServer?.id === server.id;
    const status = serverStatuses[server.id];
    const isRunning = status?.state === "running";
    const isStarting = status?.state === "starting";
    const isStopping = status?.state === "stopping";
    const isSleeping = status?.state === "sleeping";
    const isCrashed = status?.state === "crashed";
    const roleLabel =
      server.stack_role ||
      (server.server_type === "velocity" || server.server_type === "bungeecord" ? "proxy" : null);

    return (
      <div
        key={server.id}
        onClick={() => onSelectServer(server)}
        className={`p-5 rounded-2xl border transition-all duration-200 cursor-pointer flex flex-col justify-between ${
          isActive
            ? "bg-card border-emerald-500/60 shadow-lg shadow-emerald-500/5 ring-1 ring-emerald-500/50"
            : "bg-card border-border hover:border-emerald-500/35 hover:bg-card/90 hover:-translate-y-0.5 hover:shadow-lg hover:shadow-black/20"
        }`}
      >
        <div className="space-y-3">
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm ${
                  isActive
                    ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/40"
                    : "bg-secondary text-muted-foreground"
                }`}
              >
                {server.server_type.slice(0, 2).toUpperCase()}
              </div>
              <div>
                <div className="flex items-center gap-1.5">
                  <h4 className="text-sm font-bold text-foreground leading-tight">
                    {server.name}
                  </h4>
                  {server.group_id && roleLabel && (
                    <span className="text-[9px] px-1.5 py-0.5 rounded uppercase font-mono bg-violet-500/15 text-violet-300 border border-violet-500/30">
                      {roleLabel}
                    </span>
                  )}
                </div>
                <span className="text-[11px] text-muted-foreground font-mono">
                  Port {server.port}
                </span>
              </div>
            </div>

            <span
              className={`text-[10px] px-2 py-0.5 rounded-full font-mono font-medium capitalize flex items-center gap-1.5 ${
                isRunning
                  ? "bg-emerald-500/20 text-emerald-400 border border-emerald-500/30"
                  : isStarting
                  ? "bg-amber-500/20 text-amber-400 border border-amber-500/30 animate-pulse"
                  : isStopping
                  ? "bg-orange-500/20 text-orange-400 border border-orange-500/30 animate-pulse"
                  : isSleeping
                  ? "bg-indigo-500/20 text-indigo-300 border border-indigo-500/30"
                  : isCrashed
                  ? "bg-rose-500/20 text-rose-400 border border-rose-500/30"
                  : "bg-secondary text-muted-foreground border border-border"
              }`}
            >
              <span
                className={`w-1.5 h-1.5 rounded-full ${
                  isRunning
                    ? "bg-emerald-400"
                    : isStarting
                    ? "bg-amber-400"
                    : isStopping
                    ? "bg-orange-400"
                    : isSleeping
                    ? "bg-indigo-400 animate-pulse"
                    : isCrashed
                    ? "bg-rose-400"
                    : "bg-muted-foreground"
                }`}
              />
              {isSleeping ? "Sleeping" : status?.state || "Stopped"}
            </span>
          </div>

          <div className="space-y-1.5 pt-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Software:</span>
              <span className="text-foreground font-semibold uppercase">
                {server.server_type} {server.minecraft_version}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Allocated RAM:</span>
              <span className="text-foreground font-mono">
                {formatRam(server.min_ram_mb)} - {formatRam(server.max_ram_mb)}
              </span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">On MCSet Launch / Boot:</span>
              <button
                type="button"
                onClick={async (e) => {
                  e.stopPropagation();
                  try {
                    const updated = await api.updateServerProfile({
                      ...server,
                      autostart: !server.autostart,
                    });
                    onProfileUpdated(updated);
                  } catch (err) {
                    setErrorMsg(`Failed updating Auto-Boot: ${String(err)}`);
                  }
                }}
                className={`inline-flex items-center gap-1 px-2 py-0.5 rounded text-[10px] font-semibold border transition-colors ${
                  server.autostart
                    ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40"
                    : "bg-secondary text-muted-foreground border-border hover:text-foreground"
                }`}
                title="Only opted-in servers start automatically when MCSet opens"
              >
                <Power className="w-2.5 h-2.5" />
                {server.autostart ? "Auto-Boot: ON" : "Auto-Boot: OFF"}
              </button>
            </div>
            <div className="flex items-center justify-between text-xs truncate">
              <span className="text-muted-foreground shrink-0 mr-2">Location:</span>
              <span className="text-muted-foreground/80 font-mono text-[10px] truncate">
                {server.server_dir}
              </span>
            </div>
          </div>
        </div>

        <div className="mt-5 pt-3 border-t border-border flex items-center justify-between gap-2">
          <span className="text-[11px] text-emerald-400 font-medium">
            {isActive ? "Currently Selected" : "Click to Manage"}
          </span>

          <div className="flex items-center gap-1.5" onClick={(e) => e.stopPropagation()}>
            {isRunning || isStarting ? (
              <button
                onClick={() => onStopServer(server.id)}
                className="px-2.5 py-1 text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 rounded-lg flex items-center gap-1 transition-colors"
              >
                <Square className="w-3 h-3 fill-rose-300" /> Stop
              </button>
            ) : (
              <button
                onClick={() => onStartServer(server.id)}
                className="px-2.5 py-1 text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 rounded-lg flex items-center gap-1 transition-colors"
              >
                <Play className="w-3 h-3 fill-emerald-300" /> {isSleeping ? "Wake" : "Start"}
              </button>
            )}

            <button
              onClick={async () => {
                try {
                  await api.openServerDirectory(server.id);
                } catch (err) {
                  setErrorMsg(`Failed to open folder: ${String(err)}`);
                }
              }}
              className="p-1.5 text-muted-foreground hover:text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors"
              title="Open Server Directory in File Explorer"
            >
              <FolderOpen className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setEditModalServer(server)}
              className="p-1.5 text-muted-foreground hover:text-emerald-400 hover:bg-emerald-500/10 rounded-lg transition-colors"
              title="Edit RAM, Port, Java & Stack Group"
            >
              <Sliders className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => setShareModalServer(server)}
              className="p-1.5 text-muted-foreground hover:text-primary hover:bg-primary/10 rounded-lg transition-colors"
              title="Share with Friends / Public Access (Portal Tunnel)"
            >
              <Share2 className="w-3.5 h-3.5" />
            </button>

            <button
              onClick={() => {
                setDeleteModalServer(server);
                setDeleteFiles(false);
              }}
              className="p-1.5 text-muted-foreground hover:text-rose-400 hover:bg-rose-500/10 rounded-lg transition-colors"
              title="Delete Server Profile"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>
    );
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden p-6 space-y-4">
      {/* Header */}
      <div className="flex items-center justify-between bg-card border border-border p-4 rounded-xl shadow-sm">
        <div>
          <div className="flex items-center gap-2.5">
            <h2 className="text-lg font-bold text-foreground">Minecraft Servers</h2>
            {servers.length > 0 && (
              <span className="text-[11px] px-2 py-0.5 rounded-full bg-secondary border border-border text-muted-foreground font-mono">
                {servers.length} {servers.length === 1 ? "Server" : "Servers"}
              </span>
            )}
          </div>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage your local Minecraft servers, view live status, and configure environments
          </p>
        </div>

        <div className="flex items-center gap-3">
          <div className="relative flex items-center">
            <Search className="w-3.5 h-3.5 absolute left-2.5 text-muted-foreground" />
            <input
              type="text"
              placeholder="Filter servers..."
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              className="w-48 bg-secondary/70 border border-border rounded-lg pl-8 pr-3 py-1.5 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500"
            />
          </div>

          <button
            onClick={() => onOpenCreateModal("standard")}
            className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg shadow-md shadow-emerald-500/20 transition-all flex items-center gap-1.5"
          >
            <PlusCircle className="w-4 h-4" /> Create Server
          </button>
        </div>
      </div>

      {/* Error Notice */}
      {errorMsg && (
        <div className="p-3 bg-rose-500/15 border border-rose-500/30 rounded-xl text-xs text-rose-300 flex items-center justify-between">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)} className="text-rose-400 hover:text-rose-200 font-bold">
            &times;
          </button>
        </div>
      )}

      {/* Grid of Servers */}
      <div className="flex-1 overflow-y-auto">
        {servers.length === 0 ? (
          <div className="h-full flex flex-col items-center justify-center p-6 max-w-2xl mx-auto space-y-6">
            <div className="text-center space-y-2">
              <div className="w-14 h-14 rounded-2xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center mx-auto shadow-xl shadow-emerald-500/10 mb-3">
                <Server className="w-7 h-7" />
              </div>
              <h3 className="text-lg font-bold text-foreground">Welcome to MCSet</h3>
              <p className="text-xs text-muted-foreground max-w-md">
                MCSet gives you total local control over Minecraft Java servers. Choose an option below to get started or configure settings.
              </p>
            </div>

            <div className="grid grid-cols-2 gap-3 w-full">
              <div
                onClick={() => onOpenCreateModal("standard")}
                className="p-4 bg-card hover:bg-card/80 border border-border hover:border-emerald-500/40 rounded-xl cursor-pointer transition-all space-y-2 group"
              >
                <div className="p-2 w-fit rounded-lg bg-emerald-500/20 text-emerald-400 group-hover:scale-105 transition-transform">
                  <Server className="w-4 h-4" />
                </div>
                <h4 className="text-xs font-bold text-foreground">Vanilla &amp; Custom</h4>
                <p className="text-[11px] text-muted-foreground">
                  Deploy Paper, Purpur, Fabric, Forge, or import an existing ZIP.
                </p>
              </div>

              <div
                onClick={() => onOpenCreateModal("modpack")}
                className="p-4 bg-card hover:bg-card/80 border border-border hover:border-emerald-500/40 rounded-xl cursor-pointer transition-all space-y-2 group"
              >
                <div className="p-2 w-fit rounded-lg bg-emerald-500/20 text-emerald-400 group-hover:scale-105 transition-transform">
                  <Layers className="w-4 h-4" />
                </div>
                <h4 className="text-xs font-bold text-foreground">Modpack Installer</h4>
                <p className="text-[11px] text-muted-foreground">
                  1-Click automated installation from Modrinth (.mrpack &amp; local archives).
                </p>
              </div>
            </div>
          </div>
        ) : filteredServers.length === 0 ? (
          <div className="h-full flex items-center justify-center text-xs text-muted-foreground">
            No servers match "{search}".
          </div>
        ) : (
          <div className="space-y-6 pb-4">
            {/* Grouped Proxy Stacks (Velocity / BungeeCord) */}
            {groupedStacks.stacks.map((stack) => {
              const totalStackMaxMb = stack.members.reduce((sum, m) => sum + m.max_ram_mb, 0);
              const hostTotalMb = sysMem?.total_ram_mb || 0;
              const budgetPct =
                hostTotalMb > 0 ? Math.min(100, Math.round((totalStackMaxMb / hostTotalMb) * 100)) : 0;
              const runningMembers = stack.members.filter((m) => {
                const st = serverStatuses[m.id]?.state;
                return st === "running" || st === "starting";
              }).length;
              const stackBusy = stackBusyId === stack.id;

              return (
                <div
                  key={stack.id}
                  className="rounded-2xl border border-violet-500/30 bg-card/70 p-4 space-y-4 shadow-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border/70 pb-3">
                    <div className="flex items-center gap-3">
                      <div className="w-9 h-9 rounded-xl bg-violet-500/20 border border-violet-500/30 text-violet-300 flex items-center justify-center">
                        <Network className="w-4 h-4" />
                      </div>
                      <div>
                        <div className="flex items-center gap-2">
                          <h3 className="text-sm font-bold text-foreground">{stack.name} Stack</h3>
                          <span className="text-[10px] px-2 py-0.5 rounded-full bg-violet-500/15 border border-violet-500/30 text-violet-300 font-mono">
                            {runningMembers}/{stack.members.length} Online
                          </span>
                        </div>
                        <div className="flex flex-wrap items-center gap-3 mt-1 text-[11px] text-muted-foreground">
                          <span className="flex items-center gap-1">
                            <Gauge className="w-3 h-3 text-emerald-400" />
                            Shared Memory Budget:{" "}
                            <strong className="text-foreground font-mono">
                              {formatRam(totalStackMaxMb)}
                              {hostTotalMb > 0 ? ` / ${formatRam(hostTotalMb)} Host RAM (${budgetPct}%)` : ""}
                            </strong>
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex items-center gap-2">
                      {runningMembers < stack.members.length && (
                        <button
                          type="button"
                          onClick={() => handleStartStack(stack.id)}
                          disabled={stackBusy}
                          className="px-3.5 py-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
                        >
                          <Play className="w-3.5 h-3.5 fill-background" /> Start Stack
                        </button>
                      )}
                      {runningMembers > 0 && (
                        <button
                          type="button"
                          onClick={() => handleStopStack(stack.id)}
                          disabled={stackBusy}
                          className="px-3.5 py-1.5 text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/30 text-rose-300 border border-rose-500/30 rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                          <Square className="w-3.5 h-3.5 fill-rose-300" /> Stop Stack
                        </button>
                      )}
                    </div>
                  </div>

                  {hostTotalMb > 0 && (
                    <div className="w-full h-1.5 rounded-full bg-secondary overflow-hidden">
                      <div
                        className={`h-full transition-all ${
                          budgetPct > 85
                            ? "bg-rose-500"
                            : budgetPct > 65
                            ? "bg-amber-400"
                            : "bg-emerald-500"
                        }`}
                        style={{ width: `${budgetPct}%` }}
                      />
                    </div>
                  )}

                  <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                    {stack.members.map((server) => renderServerCard(server))}
                  </div>
                </div>
              );
            })}

            {/* Standalone Servers */}
            {groupedStacks.standalone.length > 0 && (
              <div className="space-y-3">
                {groupedStacks.stacks.length > 0 && (
                  <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Standalone Servers ({groupedStacks.standalone.length})
                  </h3>
                )}
                <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
                  {groupedStacks.standalone.map((server) => renderServerCard(server))}
                </div>
              </div>
            )}
          </div>
        )}
      </div>

      {/* Delete Confirmation Modal */}
      {deleteModalServer && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in">
          <div className="bg-card border border-border rounded-xl shadow-2xl w-full max-w-md overflow-hidden flex flex-col">
            <div className="px-6 py-4 border-b border-border bg-secondary/30 flex items-center justify-between">
              <h3 className="font-bold text-sm text-foreground flex items-center gap-2 text-rose-400">
                <Trash2 className="w-4 h-4" />
                Delete "{deleteModalServer.name}"
              </h3>
            </div>

            <div className="p-6 space-y-4">
              <p className="text-xs text-muted-foreground leading-relaxed">
                Are you sure you want to delete this server profile?
              </p>

              <div className="p-3 bg-secondary/40 border border-border rounded-lg flex items-start gap-3">
                <input
                  type="checkbox"
                  id="deleteFiles"
                  checked={deleteFiles}
                  onChange={(e) => setDeleteFiles(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-border accent-rose-500"
                />
                <label
                  htmlFor="deleteFiles"
                  className="text-xs text-foreground leading-snug cursor-pointer"
                >
                  Also permanently delete all server files, worlds, and plugins on disk (
                  <code className="text-rose-400 font-mono text-[10px]">
                    {deleteModalServer.server_dir}
                  </code>
                  )
                </label>
              </div>
            </div>

            <div className="px-6 py-4 border-t border-border flex items-center justify-end gap-3 bg-secondary/20">
              <button
                type="button"
                onClick={() => setDeleteModalServer(null)}
                className="px-4 py-2 text-xs font-medium text-muted-foreground hover:text-foreground"
              >
                Cancel
              </button>
              <button
                onClick={handleDeleteConfirm}
                disabled={deleting}
                className="px-5 py-2 text-xs font-semibold bg-rose-500 hover:bg-rose-400 text-white rounded-lg shadow-md shadow-rose-500/20 transition-all disabled:opacity-50"
              >
                {deleting ? "Deleting..." : "Delete Server"}
              </button>
            </div>
          </div>
        </div>
      )}

      {shareModalServer && (
        <ShareServerModal
          server={shareModalServer}
          serverStatus={serverStatuses[shareModalServer.id] ?? null}
          isOpen={!!shareModalServer}
          onClose={() => setShareModalServer(null)}
        />
      )}

      {editModalServer && (
        <EditServerModal
          server={editModalServer}
          isOpen={!!editModalServer}
          isRunning={
            serverStatuses[editModalServer.id]?.state === "running" ||
            serverStatuses[editModalServer.id]?.state === "starting"
          }
          onClose={() => setEditModalServer(null)}
          onSaved={(updated) => onProfileUpdated(updated)}
        />
      )}
    </div>
  );
};
