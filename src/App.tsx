import React, { useState, useEffect, useRef } from "react";
import { Server, AlertTriangle, ArrowUpCircle, Loader2, X, ShieldAlert, Bot, Wrench } from "lucide-react";
import { Sidebar } from "./components/Sidebar";
import { ServerList } from "./components/ServerList";
import { ConsoleView } from "./components/ConsoleView";
import { ConfigEditor } from "./components/ConfigEditor";
import { ExtensionManagerView } from "./components/ExtensionManagerView";
import { BackupManagerView } from "./components/BackupManagerView";
import { PlayerManagerView } from "./components/PlayerManagerView";
import { WorldManagerView } from "./components/WorldManagerView";
import { FileManagerView } from "./components/FileManagerView";
import { TunnelView } from "./components/TunnelView";
import { AiAssistantView } from "./components/AiAssistantView";
import { SettingsView } from "./components/SettingsView";
import { CreateServerView } from "./components/CreateServerView";
import { AutomationView } from "./components/AutomationView";
import { WebLoginScreen } from "./components/WebLoginScreen";
import { TitleBar } from "./components/TitleBar";
import { AppUpdateModal } from "./components/AppUpdateModal";
import {
  AppUpdateContext,
  AppUpdateDownloadResult,
  AppUpdateInfo,
  AppUpdateInstallResult,
  AppUpdateProgress,
  CrashTriageResult,
  ServerCrashEvent,
  ServerProfile,
  ServerStatus,
  WebSessionUser,
} from "./types";
import { api, isTauriRuntime, webAuth } from "./lib/api";

export const App: React.FC = () => {
  const [currentTab, setCurrentTab] = useState<string>("servers");
  const [servers, setServers] = useState<ServerProfile[]>([]);
  const [activeServer, setActiveServer] = useState<ServerProfile | null>(null);
  const activeServerRef = useRef<ServerProfile | null>(null);
  const [serverStatuses, setServerStatuses] = useState<Record<string, ServerStatus>>({});
  const serverStatus = activeServer ? serverStatuses[activeServer.id] ?? null : null;
  const [createCategory, setCreateCategory] = useState<"standard" | "modpack">("standard");
  const [isStartingOrStopping, setIsStartingOrStopping] = useState(false);

  const openCreateView = (category: "standard" | "modpack" = "standard") => {
    setCreateCategory(category);
    setCurrentTab("create");
  };
  const [globalError, setGlobalError] = useState<string | null>(null);
  const [isAiActive, setIsAiActive] = useState(false);
  const [webAuthChecked, setWebAuthChecked] = useState(isTauriRuntime());
  const [webSession, setWebSession] = useState<WebSessionUser | null>(null);
  const [crashAlert, setCrashAlert] = useState<ServerCrashEvent | null>(null);
  const [crashTriage, setCrashTriage] = useState<CrashTriageResult | null>(null);
  const [disablingMod, setDisablingMod] = useState(false);

  interface ShutdownRequestData {
    running_servers: string[];
    running_server_ids: string[];
    running_tunnels: string[];
    sleepers_count?: number;
    web_dashboard_running?: boolean;
    count: number;
  }
  const [shutdownData, setShutdownData] = useState<ShutdownRequestData | null>(null);
  const [isShuttingDown, setIsShuttingDown] = useState(false);

  // GitHub Release Auto-Updater State
  const [updateContext, setUpdateContext] = useState<AppUpdateContext | null>(null);
  const [updateInfo, setUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isUpdateModalOpen, setIsUpdateModalOpen] = useState(false);
  const [isBannerDismissed, setIsBannerDismissed] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<AppUpdateProgress | null>(null);
  const [isDownloadingUpdate, setIsDownloadingUpdate] = useState(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState(false);
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [downloadResult, setDownloadResult] = useState<AppUpdateDownloadResult | null>(null);
  const [installResult, setInstallResult] = useState<AppUpdateInstallResult | null>(null);
  const cancelRequestedRef = useRef(false);

  const handleSetActiveServer = (server: ServerProfile | null) => {
    activeServerRef.current = server;
    setActiveServer(server);
    if (server) {
      try {
        localStorage.setItem("mcset_active_server_id", server.id);
      } catch {}
      setGlobalError(null);
    } else {
      try {
        localStorage.removeItem("mcset_active_server_id");
      } catch {}
    }
  };

  const lastServersJsonRef = useRef<string>("");

  const loadServers = async (selectId?: string) => {
    try {
      const list = await api.listServers();
      const serialized = JSON.stringify(list);
      const changed = serialized !== lastServersJsonRef.current;
      if (changed) {
        lastServersJsonRef.current = serialized;
        setServers(list);
      }

      const savedId = (() => {
        try {
          return localStorage.getItem("mcset_active_server_id");
        } catch {
          return null;
        }
      })();

      const targetId = selectId || activeServerRef.current?.id || savedId;
      if (targetId) {
        const found = list.find((s) => s.id === targetId);
        if (found) {
          if (changed || selectId || activeServerRef.current?.id !== found.id) {
            activeServerRef.current = found;
            setActiveServer(found);
          }
          return;
        }
      }

      if (list.length > 0) {
        if (changed || activeServerRef.current?.id !== list[0].id) {
          activeServerRef.current = list[0];
          setActiveServer(list[0]);
        }
        try {
          localStorage.setItem("mcset_active_server_id", list[0].id);
        } catch {}
      } else if (activeServerRef.current !== null || changed) {
        activeServerRef.current = null;
        setActiveServer(null);
        try {
          localStorage.removeItem("mcset_active_server_id");
        } catch {}
      }
    } catch (err) {
      console.error("Failed to load servers", err);
    }
  };

  useEffect(() => {
    if (!isTauriRuntime()) {
      const unsub = webAuth.onUnauthorized(() => {
        setWebSession(null);
      });
      webAuth
        .me()
        .then(async (u) => {
          if (u) {
            setWebSession(u);
            return;
          }
          const st = await webAuth.status().catch(() => null);
          if (st?.local_auto_login) {
            const localSess = await webAuth.tryLocalSession().catch(() => null);
            if (localSess) {
              setWebSession({
                id: localSess.user.id,
                username: localSess.user.username,
                role: localSess.user.role,
              });
              return;
            }
          }
          setWebSession(null);
        })
        .catch(() => setWebSession(null))
        .finally(() => setWebAuthChecked(true));
      return () => unsub();
    }
  }, []);

  useEffect(() => {
    if (!isTauriRuntime() && !webSession) return;

    loadServers();

    let unlisten: (() => void) | undefined;
    let unlistenShutdown: (() => void) | undefined;
    let unlistenCrash: (() => void) | undefined;
    let unlistenLoop: (() => void) | undefined;
    let unlistenTriage: (() => void) | undefined;

    if (isTauriRuntime()) {
      import("@tauri-apps/api/event").then(({ listen }) => {
        listen("servers-changed", () => loadServers()).then((fn) => {
          unlisten = fn;
        });
        listen<ShutdownRequestData>("app-close-requested", (e) => {
          setShutdownData(e.payload);
        }).then((fn) => {
          unlistenShutdown = fn;
        });
      });
    }

    api.listenServerCrashed((evt) => {
      setCrashAlert(evt);
      setCrashTriage(null);
    }).then((fn) => {
      unlistenCrash = fn;
    });

    api.listenCrashLoopAlert((evt) => {
      setCrashAlert(evt);
    }).then((fn) => {
      unlistenLoop = fn;
    });

    api.listenCrashTriage((triage) => {
      setCrashTriage(triage);
    }).then((fn) => {
      unlistenTriage = fn;
    });

    // Also poll every 3 seconds for guaranteed live sync across all tabs
    const interval = setInterval(() => {
      loadServers();
    }, 3000);

    return () => {
      if (unlisten) unlisten();
      if (unlistenShutdown) unlistenShutdown();
      if (unlistenCrash) unlistenCrash();
      if (unlistenLoop) unlistenLoop();
      if (unlistenTriage) unlistenTriage();
      clearInterval(interval);
    };
  }, [webSession]);

  const handleProfileUpdated = (updated: ServerProfile) => {
    setServers((prev) => prev.map((s) => (s.id === updated.id ? updated : s)));
    if (activeServerRef.current?.id === updated.id) {
      activeServerRef.current = updated;
      setActiveServer(updated);
    }
  };

  // Poll statuses of all configured servers so ServerList and Sidebar stay in sync
  useEffect(() => {
    if (servers.length === 0) {
      setServerStatuses({});
      return;
    }

    let isMounted = true;
    const fetchAllStatuses = async () => {
      try {
        const entries = await Promise.all(
          servers.map(async (s) => {
            try {
              const st = await api.getServerStatus(s.id);
              return [s.id, st] as const;
            } catch {
              return null;
            }
          })
        );
        if (!isMounted) return;
        setServerStatuses((prev) => {
          const next = { ...prev };
          for (const item of entries) {
            if (item) {
              next[item[0]] = item[1];
            }
          }
          return next;
        });
      } catch {
        // Ignored in poll
      }
    };

    fetchAllStatuses();
    const interval = setInterval(fetchAllStatuses, 2000);
    return () => {
      isMounted = false;
      clearInterval(interval);
    };
  }, [servers]);

  const handleStartServer = async (targetId?: string) => {
    const id = targetId || activeServer?.id;
    if (!id) return;
    const target = servers.find((s) => s.id === id) || activeServer;
    setIsStartingOrStopping(true);
    setGlobalError(null);
    try {
      await api.startServer(id);
      setServerStatuses((prev) => ({
        ...prev,
        [id]: {
          state: "starting",
          port: target?.port || 25565,
        },
      }));
    } catch (err) {
      setGlobalError(`Start failed: ${String(err)}`);
    } finally {
      setIsStartingOrStopping(false);
    }
  };

  const handleStopServer = async (targetId?: string) => {
    const id = targetId || activeServer?.id;
    if (!id) return;
    const target = servers.find((s) => s.id === id) || activeServer;
    setIsStartingOrStopping(true);
    setGlobalError(null);
    try {
      await api.stopServer(id);
      setServerStatuses((prev) => ({
        ...prev,
        [id]: {
          state: "stopping",
          port: target?.port || 25565,
        },
      }));
    } catch (err) {
      setGlobalError(`Stop failed: ${String(err)}`);
    } finally {
      setIsStartingOrStopping(false);
    }
  };

  // Startup GitHub release check + download progress subscription
  const handleCheckForUpdates = async (manual = false) => {
    setIsCheckingUpdate(true);
    if (manual) {
      setUpdateError(null);
    }
    try {
      const [ctx, info] = await Promise.all([
        api.getAppUpdateContext().catch(() => null),
        api.checkAppUpdate(),
      ]);
      if (ctx) setUpdateContext(ctx);
      setUpdateInfo(info);

      if (manual) {
        setIsBannerDismissed(false);
        if (info.update_available) {
          try {
            localStorage.removeItem("mcset_skipped_update_version");
          } catch {}
          setIsUpdateModalOpen(true);
        }
      } else if (info.update_available) {
        try {
          const skipped = localStorage.getItem("mcset_skipped_update_version");
          if (skipped === info.latest_version) {
            setIsBannerDismissed(true);
          }
        } catch {}
      }
      return info;
    } catch (err) {
      if (manual) {
        setUpdateError(String(err));
      }
      return null;
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  useEffect(() => {
    if (!isTauriRuntime()) return;
    handleCheckForUpdates(false);

    let unlistenProgress: (() => void) | undefined;
    api
      .listenAppUpdateProgress((prog) => {
        setUpdateProgress(prog);
      })
      .then((fn) => {
        unlistenProgress = fn;
      });

    return () => {
      if (unlistenProgress) unlistenProgress();
    };
  }, []);

  const liveActiveServersCount = Object.values(serverStatuses).filter(
    (s) => s?.state === "running" || s?.state === "starting" || s?.state === "stopping"
  ).length;
  const effectiveActiveServersCount = Math.max(
    liveActiveServersCount,
    updateContext?.active_servers_count ?? 0
  );
  const effectiveActiveTunnelsCount = updateContext?.active_tunnels_count ?? 0;

  const handleOpenUpdateModal = async () => {
    setIsUpdateModalOpen(true);
    try {
      const ctx = await api.getAppUpdateContext();
      setUpdateContext(ctx);
    } catch {}
  };

  const handleInstallReady = async (stopActiveServers: boolean) => {
    if (!updateInfo?.asset) return;
    const stagedPath = downloadResult?.file_path || updateInfo.downloaded_path;
    if (!stagedPath) return;

    setIsInstallingUpdate(true);
    setUpdateError(null);
    try {
      const pkgKind = downloadResult?.package_kind || updateInfo.asset.package_kind;
      const expectedHash =
        downloadResult?.computed_sha256 || updateInfo.asset.sha256_digest || null;
      const res = await api.installAppUpdate(
        stagedPath,
        pkgKind,
        expectedHash,
        stopActiveServers
      );
      setInstallResult(res);
    } catch (err) {
      setUpdateError(String(err));
    } finally {
      setIsInstallingUpdate(false);
    }
  };

  const handleDownloadAndInstall = async (stopActiveServers = false) => {
    if (!updateInfo?.asset) return;
    cancelRequestedRef.current = false;
    setIsDownloadingUpdate(true);
    setUpdateError(null);
    setInstallResult(null);
    setUpdateProgress({
      version: updateInfo.latest_version,
      step: "starting",
      percent: 0,
      downloaded_bytes: 0,
      total_bytes: updateInfo.asset.size_bytes || null,
      message: `Starting download of ${updateInfo.asset.name}...`,
    });

    try {
      const dl = await api.downloadAppUpdate(
        updateInfo.latest_version,
        updateInfo.asset
      );
      if (cancelRequestedRef.current) {
        return;
      }
      setDownloadResult(dl);
      setUpdateInfo((prev) =>
        prev
          ? {
              ...prev,
              downloaded_path: dl.file_path,
              verified_sha256: dl.verified_sha256,
            }
          : prev
      );

      // Refresh live backend server/tunnel counts before deciding whether to auto-install
      const freshCtx = await api.getAppUpdateContext().catch(() => null);
      if (freshCtx) setUpdateContext(freshCtx);

      const runningCount =
        Math.max(liveActiveServersCount, freshCtx?.active_servers_count ?? 0) +
        (freshCtx?.active_tunnels_count ?? 0);

      if (runningCount === 0 || stopActiveServers) {
        setIsDownloadingUpdate(false);
        setIsInstallingUpdate(true);
        const installRes = await api.installAppUpdate(
          dl.file_path,
          dl.package_kind,
          dl.computed_sha256 || updateInfo.asset.sha256_digest || null,
          stopActiveServers
        );
        setInstallResult(installRes);
      }
    } catch (err) {
      if (!cancelRequestedRef.current) {
        setUpdateError(String(err));
      }
    } finally {
      setIsDownloadingUpdate(false);
      setIsInstallingUpdate(false);
    }
  };

  const handleCancelDownload = async () => {
    cancelRequestedRef.current = true;
    try {
      await api.cancelAppUpdate();
    } catch {}
    setIsDownloadingUpdate(false);
    setUpdateProgress(null);
  };

  const handleSkipVersion = (version: string) => {
    try {
      localStorage.setItem("mcset_skipped_update_version", version);
    } catch {}
    setIsBannerDismissed(true);
    setIsUpdateModalOpen(false);
  };

  const handleRestartServer = async () => {
    if (!activeServer) return;
    setIsStartingOrStopping(true);
    setGlobalError(null);
    try {
      await api.restartServer(activeServer.id);
    } catch (err) {
      setGlobalError(`Restart failed: ${String(err)}`);
    } finally {
      setIsStartingOrStopping(false);
    }
  };

  const handleDisableModAndRestart = async () => {
    const jar = crashTriage?.suspected_mod_jar || crashAlert?.suspected_mod_jar;
    const serverId = crashTriage?.server_id || crashAlert?.server_id;
    if (!jar || !serverId) return;
    setDisablingMod(true);
    try {
      await api.disableModAndRestart(serverId, jar);
      setCrashAlert(null);
      setCrashTriage(null);
    } catch (err) {
      setGlobalError(`Failed to disable mod & restart: ${String(err)}`);
    } finally {
      setDisablingMod(false);
    }
  };

  if (!isTauriRuntime()) {
    if (!webAuthChecked) {
      return (
        <div className="flex h-screen w-screen items-center justify-center bg-background text-muted-foreground text-xs">
          Checking session...
        </div>
      );
    }
    if (!webSession) {
      return <WebLoginScreen onSignedIn={(u) => setWebSession(u)} />;
    }
  }

  return (
    <div className="flex flex-col h-screen w-screen overflow-hidden bg-background text-foreground font-sans">
      <TitleBar activeServerName={activeServer?.name ?? null} />
      <div className="flex flex-1 min-h-0 overflow-hidden">
        <Sidebar
          currentTab={currentTab}
          setCurrentTab={setCurrentTab}
          servers={servers}
          activeServer={activeServer}
          setActiveServer={handleSetActiveServer}
          serverStatus={serverStatus}
          onOpenCreateModal={(cat) => openCreateView(cat || "standard")}
          onStartServer={() => handleStartServer()}
          onStopServer={() => handleStopServer()}
          isStartingOrStopping={isStartingOrStopping}
          isAiActive={isAiActive}
          onError={setGlobalError}
          webSession={webSession}
          onWebLogout={() => {
            webAuth.logout();
            setWebSession(null);
          }}
        />

        <main className="flex-1 flex flex-col h-full overflow-hidden">
        {updateInfo?.update_available && !isBannerDismissed && (
          <div className="px-5 pt-2.5 pb-1.5 flex items-center justify-end bg-background/80 border-b border-border/50 shrink-0">
            <div className="inline-flex items-center rounded-full bg-emerald-500/15 border border-emerald-500/40 shadow-sm shadow-emerald-500/10 overflow-hidden">
              <button
                type="button"
                onClick={handleOpenUpdateModal}
                className="px-3 py-1 text-xs font-semibold text-emerald-300 hover:text-emerald-200 hover:bg-emerald-500/15 transition-colors flex items-center gap-2"
                title={`Click to download and install MCSet ${updateInfo.latest_version}`}
              >
                {isDownloadingUpdate ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                    <span>
                      Downloading {updateInfo.latest_version}
                      {updateProgress ? ` · ${updateProgress.percent}%` : "..."}
                    </span>
                  </>
                ) : downloadResult || updateInfo.downloaded_path ? (
                  <>
                    <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Install Update ({updateInfo.latest_version})</span>
                  </>
                ) : (
                  <>
                    <span className="relative flex h-2 w-2">
                      <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-emerald-400 opacity-75" />
                      <span className="relative inline-flex rounded-full h-2 w-2 bg-emerald-400" />
                    </span>
                    <ArrowUpCircle className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Update Available · {updateInfo.latest_version}</span>
                  </>
                )}
              </button>
              {!isDownloadingUpdate && !isInstallingUpdate && (
                <button
                  type="button"
                  onClick={() => setIsBannerDismissed(true)}
                  aria-label="Dismiss update notification"
                  title="Dismiss for now"
                  className="px-2 py-1 text-emerald-400/75 hover:text-emerald-200 hover:bg-emerald-500/15 border-l border-emerald-500/25 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        {globalError && (
          <div className="bg-rose-500/20 border-b border-rose-500/30 text-rose-300 text-xs px-6 py-2.5 flex items-center justify-between">
            <span>{globalError}</span>
            <button
              onClick={() => setGlobalError(null)}
              className="text-rose-400 hover:text-rose-200 font-bold ml-4"
            >
              &times;
            </button>
          </div>
        )}

        {/* Watchdog Crash Alert & AI Triage Toast Banner */}
        {crashAlert && (
          <div className="mx-6 mt-4 p-4 rounded-xl border border-rose-500/40 bg-rose-950/30 shadow-lg space-y-2.5 shrink-0">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="flex items-start gap-2.5 min-w-0 flex-1">
                <div className="p-2 rounded-lg bg-rose-500/20 text-rose-300 shrink-0">
                  <ShieldAlert className="w-4 h-4" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-2">
                    <span className="text-xs font-bold text-rose-300">
                      {crashAlert.loop_guard_tripped
                        ? `Crash Loop Guard Triggered (${crashAlert.crashes_in_window} crashes in 60s)`
                        : `${crashAlert.server_name} Crashed Unexpectedly`}
                    </span>
                    {crashAlert.auto_restarting && !crashAlert.loop_guard_tripped && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/20 border border-amber-500/30 text-amber-300 font-mono">
                        Auto-Restarting...
                      </span>
                    )}
                    {crashTriage?.is_ai_generated && (
                      <span className="text-[10px] px-2 py-0.5 rounded-full bg-cyan-500/20 border border-cyan-500/30 text-cyan-300 font-mono inline-flex items-center gap-1">
                        <Bot className="w-3 h-3" /> AI Triage
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-rose-100/90 leading-relaxed">
                    {crashTriage?.diagnosis || crashAlert.summary}
                  </p>
                  {(crashTriage?.recommended_action || crashAlert.recommended_action) && (
                    <p className="text-[11px] text-rose-200/75">
                      Recommended: {crashTriage?.recommended_action || crashAlert.recommended_action}
                    </p>
                  )}
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {(crashTriage?.suspected_mod_jar || crashAlert.suspected_mod_jar) && (
                  <button
                    type="button"
                    onClick={handleDisableModAndRestart}
                    disabled={disablingMod}
                    className="px-3 py-1.5 text-xs font-bold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-lg flex items-center gap-1.5 shadow-sm transition-colors disabled:opacity-50"
                  >
                    <Wrench className="w-3.5 h-3.5" />
                    {disablingMod
                      ? "Disabling..."
                      : `Disable ${crashTriage?.suspected_mod_jar || crashAlert.suspected_mod_jar} & Restart`}
                  </button>
                )}
                {isTauriRuntime() && (
                  <button
                    type="button"
                    onClick={() => setCurrentTab("ai")}
                    className="px-2.5 py-1.5 text-xs font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg flex items-center gap-1"
                  >
                    <Bot className="w-3.5 h-3.5 text-emerald-400" /> AI Technician
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setCrashAlert(null);
                    setCrashTriage(null);
                  }}
                  aria-label="Dismiss crash alert"
                  className="p-1.5 text-rose-300 hover:text-white rounded-lg hover:bg-rose-500/20"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        )}

        {currentTab === "servers" && (
          <ServerList
            servers={servers}
            activeServer={activeServer}
            onSelectServer={(s) => {
              handleSetActiveServer(s);
              setCurrentTab("console");
            }}
            onOpenCreateModal={(cat) => openCreateView(cat || "standard")}
            onServerDeleted={(id) => {
              if (activeServerRef.current?.id === id) handleSetActiveServer(null);
              loadServers();
            }}
            onProfileUpdated={handleProfileUpdated}
            serverStatuses={serverStatuses}
            onStartServer={(id) => handleStartServer(id)}
            onStopServer={(id) => handleStopServer(id)}
          />
        )}

        {currentTab === "console" && activeServer && (
          <ConsoleView
            server={activeServer}
            status={serverStatus}
            onStart={() => handleStartServer()}
            onStop={() => handleStopServer()}
            onRestart={handleRestartServer}
            onProfileUpdated={handleProfileUpdated}
          />
        )}

        {currentTab === "players" && activeServer && (
          <PlayerManagerView
            server={activeServer}
            serverStatus={serverStatus}
          />
        )}

        {currentTab === "worlds" && activeServer && (
          <WorldManagerView
            server={activeServer}
            serverStatus={serverStatus}
          />
        )}

        {currentTab === "files" && activeServer && (
          <FileManagerView
            server={activeServer}
          />
        )}

        {currentTab === "tunnel" && activeServer && (
          <TunnelView
            server={activeServer}
            serverStatus={serverStatus}
          />
        )}

        {currentTab === "config" && activeServer && (
          <ConfigEditor server={activeServer} />
        )}

        {currentTab === "extensions" && activeServer && (
          <ExtensionManagerView server={activeServer} />
        )}

        {currentTab === "backups" && activeServer && (
          <BackupManagerView server={activeServer} onProfileUpdated={handleProfileUpdated} />
        )}

        {currentTab === "automation" && activeServer && (
          <AutomationView
            server={activeServer}
            onProfileUpdated={handleProfileUpdated}
          />
        )}

        {/* Friendly placeholder when user visits a server view without a server selected */}
        {["console", "players", "worlds", "files", "tunnel", "config", "extensions", "backups", "automation"].includes(currentTab) && !activeServer && (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center bg-card/20 space-y-4">
            <div className="w-14 h-14 rounded-2xl bg-secondary flex items-center justify-center text-muted-foreground border border-border">
              <Server className="w-7 h-7" />
            </div>
            <div className="max-w-md space-y-1.5">
              <h3 className="text-sm font-bold text-foreground">No Server Selected</h3>
              <p className="text-xs text-muted-foreground">
                To access {currentTab === "console" ? "live logs and commands" : currentTab === "tunnel" ? "Portal public tunnels" : currentTab === "config" ? "configuration settings" : currentTab === "extensions" ? "mods and plugins" : "backups"}, please select an active server from the sidebar or create a new one.
              </p>
            </div>
            <div className="flex items-center gap-3 pt-2">
              <button
                onClick={() => setCurrentTab("servers")}
                className="px-4 py-2 bg-secondary hover:bg-secondary/80 text-foreground border border-border text-xs font-semibold rounded-lg transition-colors"
              >
                Go to Servers
              </button>
              <button
                onClick={() => openCreateView("standard")}
                className="px-4 py-2 bg-emerald-500 hover:bg-emerald-400 text-background text-xs font-bold rounded-lg shadow-sm transition-colors"
              >
                Create Server
              </button>
            </div>
          </div>
        )}

        {currentTab === "create" && (
          <CreateServerView
            initialCategory={createCategory}
            onCancel={() => setCurrentTab("servers")}
            onServerCreated={(newServer) => {
              loadServers(newServer.id);
              setCurrentTab("console");
            }}
          />
        )}

        {/* Persistent background AI Assistant view: never unmounted so tab switches never kill in-flight AI tools */}
        <div className={currentTab === "ai" ? "h-full flex flex-col flex-1 overflow-hidden" : "hidden"}>
          <AiAssistantView
            activeServer={activeServer}
            onNavigateToSettings={() => setCurrentTab("settings")}
            onAiActiveChange={setIsAiActive}
            onServersChanged={loadServers}
          />
        </div>

        {currentTab === "settings" && (
          <SettingsView
            updateInfo={updateInfo}
            updateContext={updateContext}
            isCheckingUpdate={isCheckingUpdate}
            updateError={updateError}
            onCheckForUpdates={() => handleCheckForUpdates(true)}
            onOpenUpdateModal={handleOpenUpdateModal}
          />
        )}
      </main>
      </div>

      {/* GitHub Release In-App Updater Modal */}
      <AppUpdateModal
        isOpen={isUpdateModalOpen}
        updateInfo={updateInfo}
        progress={updateProgress}
        isDownloading={isDownloadingUpdate}
        isInstalling={isInstallingUpdate}
        activeServersCount={effectiveActiveServersCount}
        activeTunnelsCount={effectiveActiveTunnelsCount}
        error={updateError}
        downloadResult={downloadResult}
        installResult={installResult}
        onClose={() => {
          if (!isDownloadingUpdate && !isInstallingUpdate) {
            setIsUpdateModalOpen(false);
          }
        }}
        onDownloadAndInstall={handleDownloadAndInstall}
        onCancelDownload={handleCancelDownload}
        onInstallReady={handleInstallReady}
        onSkipVersion={handleSkipVersion}
      />
      {/* Active Server / Tunnel Shutdown Confirmation Modal */}
      {shutdownData && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm p-4 animate-in fade-in duration-200">
          <div className="bg-card border border-border rounded-2xl w-full max-w-md p-6 shadow-2xl space-y-4">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-amber-500/20 text-amber-400 flex items-center justify-center shrink-0">
                <AlertTriangle className="w-5 h-5" />
              </div>
              <div>
                <h3 className="font-bold text-foreground text-base">Active Servers Running</h3>
                <p className="text-xs text-muted-foreground">Confirm Application Exit</p>
              </div>
            </div>

            <p className="text-sm text-foreground/90 leading-relaxed">
              You have <strong className="text-amber-400">{shutdownData.count}</strong> active Minecraft server(s) or tunnel(s) currently running:
            </p>

            <div className="bg-background/80 border border-border/60 rounded-xl p-3 max-h-36 overflow-y-auto space-y-1.5 text-xs">
              {shutdownData.running_servers.map((name, idx) => (
                <div key={idx} className="flex items-center gap-2 text-foreground font-mono">
                  <span className="w-2 h-2 rounded-full bg-emerald-500 animate-pulse shrink-0" />
                  <span className="truncate">{name}</span>
                </div>
              ))}
              {shutdownData.running_tunnels.map((tId, idx) => (
                <div key={`t-${idx}`} className="flex items-center gap-2 text-muted-foreground font-mono">
                  <span className="w-2 h-2 rounded-full bg-sky-500 shrink-0" />
                  <span className="truncate">Portal Tunnel: {tId}</span>
                </div>
              ))}
            </div>

            <p className="text-xs text-rose-400/90 bg-rose-500/10 border border-rose-500/20 rounded-lg p-2.5">
              Closing MCSet now will stop active server processes, sleep listeners, and the LAN dashboard.
            </p>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setShutdownData(null)}
                disabled={isShuttingDown}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-secondary hover:bg-secondary/80 text-foreground transition-colors disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={isShuttingDown}
                onClick={async () => {
                  setShutdownData(null);
                  await api.minimizeToTray().catch(() => {});
                }}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-emerald-500/20 hover:bg-emerald-500/30 text-emerald-300 border border-emerald-500/30 transition-colors disabled:opacity-50"
              >
                Minimize to Tray
              </button>
              <button
                type="button"
                onClick={async () => {
                  try {
                    setIsShuttingDown(true);
                    await api.confirmAppShutdown();
                  } catch (e) {
                    console.error("Failed to shutdown servers", e);
                    setIsShuttingDown(false);
                    setShutdownData(null);
                  }
                }}
                disabled={isShuttingDown}
                className="px-3.5 py-2 rounded-xl text-xs font-semibold bg-rose-600 hover:bg-rose-500 text-white transition-colors flex items-center gap-2 shadow-sm disabled:opacity-50"
              >
                {isShuttingDown ? "Stopping & Exiting..." : "Stop All & Exit"}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
export default App;

