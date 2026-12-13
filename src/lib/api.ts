import { Channel, invoke as tauriInvoke } from "@tauri-apps/api/core";
import { listen as tauriListen } from "@tauri-apps/api/event";
import {
  AiChatEvent,
  AiChatMessage,
  AiProviderConfig,
  AppUpdateAsset,
  AppUpdateContext,
  AppUpdateDownloadResult,
  AppUpdateInfo,
  AppUpdateInstallResult,
  AppUpdateProgress,
  BackgroundServiceConfig,
  BackgroundServiceStatus,
  BackupRecord,
  ConfigDiff,
  CrashTriageResult,
  CreateServerRequest,
  CreateTaskChainRequest,
  DownloadProgressPayload,
  ExtensionItem,
  FileEntry,
  GeyserCrossplayStatus,
  InstallModpackRequest,
  JavaRuntime,
  JdkDownloadProgress,
  McpToolCall,
  ModpackInstallProgress,
  ModpackSearchResponse,
  ModpackVersionInfo,
  ModrinthSearchResponse,
  ModrinthVersion,
  NetworkAddresses,
  OpenRouterFreeModel,
  OperationRecord,
  PendingCommandApproval,
  PortalServerStatus,
  ProviderBuildInfo,
  PruneBackupsResult,
  ServerConfigItem,
  ServerCrashEvent,
  ServerPlayerData,
  ServerProfile,
  ServerStatus,
  ServerTelemetryPoint,
  ServerType,
  SleepWakeEvent,
  SystemMemoryInfo,
  TaskChain,
  TaskChainExecutionEvent,
  UpdatePackageKind,
  VersionManifest,
  WebDashboardConfig,
  WebDashboardStatus,
  WebRole,
  WebSessionUser,
  WebUserPublic,
  WorldDetails,
} from "../types";

export function isTauriRuntime(): boolean {
  if (typeof window === "undefined") return true;
  const internals = (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__;
  return Boolean(internals);
}

const WEB_TOKEN_KEY = "mcset_web_jwt";
let activeWebSocket: WebSocket | null = null;
let wsReconnectTimer: number | null = null;
const wsListeners = new Map<string, Set<(payload: unknown) => void>>();
const unauthorizedHandlers = new Set<() => void>();

function notifyUnauthorized() {
  unauthorizedHandlers.forEach((cb) => {
    try {
      cb();
    } catch {}
  });
}

function getStoredWebToken(): string | null {
  try {
    return localStorage.getItem(WEB_TOKEN_KEY);
  } catch {
    return null;
  }
}

function setStoredWebToken(token: string | null) {
  try {
    if (token) {
      localStorage.setItem(WEB_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(WEB_TOKEN_KEY);
    }
  } catch {}
}

function ensureWebSocketConnected() {
  if (isTauriRuntime() || typeof window === "undefined") return;
  const token = getStoredWebToken();
  if (!token) return;
  if (
    activeWebSocket &&
    (activeWebSocket.readyState === WebSocket.OPEN ||
      activeWebSocket.readyState === WebSocket.CONNECTING)
  ) {
    return;
  }

  const proto = window.location.protocol === "https:" ? "wss:" : "ws:";
  const wsUrl = `${proto}//${window.location.host}/api/ws`;
  const ws = new WebSocket(wsUrl);
  activeWebSocket = ws;

  ws.onopen = () => {
    const activeTok = getStoredWebToken();
    if (activeTok && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: "auth", token: activeTok }));
    }
  };

  ws.onmessage = (evt) => {
    try {
      const parsed = JSON.parse(evt.data) as { event?: string; payload?: unknown };
      if (!parsed.event) return;
      if (parsed.event === "auth-error") {
        setStoredWebToken(null);
        notifyUnauthorized();
        return;
      }
      const listeners = wsListeners.get(parsed.event);
      if (listeners) {
        listeners.forEach((cb) => cb(parsed.payload));
      }
    } catch {}
  };

  ws.onclose = () => {
    if (activeWebSocket === ws) {
      activeWebSocket = null;
    }
    if (getStoredWebToken() && wsListeners.size > 0 && wsReconnectTimer === null) {
      wsReconnectTimer = window.setTimeout(() => {
        wsReconnectTimer = null;
        ensureWebSocketConnected();
      }, 2500);
    }
  };
}

export const webAuth = {
  getToken: getStoredWebToken,
  setToken: setStoredWebToken,
  onUnauthorized: (cb: () => void) => {
    unauthorizedHandlers.add(cb);
    return () => {
      unauthorizedHandlers.delete(cb);
    };
  },
  status: async (): Promise<{
    ok: boolean;
    bind_host: string;
    user_count: number;
    needs_setup: boolean;
    local_auto_login: boolean;
  }> => {
    const res = await fetch("/api/auth/status");
    if (!res.ok) {
      throw new Error("Web dashboard API unreachable");
    }
    return res.json();
  },
  tryLocalSession: async (): Promise<{ token: string; user: WebUserPublic }> => {
    const res = await fetch("/api/auth/local-session", { method: "POST" });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Local session unavailable");
    }
    setStoredWebToken(data.token);
    ensureWebSocketConnected();
    return data;
  },
  setupAdmin: async (
    username: string,
    password: string
  ): Promise<{ token: string; user: WebUserPublic }> => {
    const res = await fetch("/api/auth/setup", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Failed creating local admin");
    }
    setStoredWebToken(data.token);
    ensureWebSocketConnected();
    return data;
  },
  login: async (username: string, password: string): Promise<{ token: string; user: WebUserPublic }> => {
    const res = await fetch("/api/auth/login", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ username, password }),
    });
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Sign in failed");
    }
    setStoredWebToken(data.token);
    ensureWebSocketConnected();
    return data;
  },
  me: async (): Promise<WebSessionUser | null> => {
    const token = getStoredWebToken();
    if (!token) return null;
    const res = await fetch("/api/auth/me", {
      headers: { Authorization: `Bearer ${token}` },
    });
    if (res.status === 401) {
      setStoredWebToken(null);
      return null;
    }
    if (!res.ok) return null;
    ensureWebSocketConnected();
    return res.json();
  },
  logout: () => {
    setStoredWebToken(null);
    if (activeWebSocket) {
      activeWebSocket.close();
      activeWebSocket = null;
    }
  },
};

async function invoke<T>(command: string, args?: Record<string, unknown>): Promise<T> {
  if (isTauriRuntime()) {
    return tauriInvoke<T>(command, args);
  }
  const token = getStoredWebToken();
  if (!token) {
    notifyUnauthorized();
    throw new Error("Authentication required for Web Dashboard");
  }
  const res = await fetch("/api/invoke", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${token}`,
    },
    body: JSON.stringify({ command, args: args ?? {} }),
  });
  if (res.status === 401) {
    setStoredWebToken(null);
    notifyUnauthorized();
    throw new Error("Session expired. Please sign in again.");
  }
  const body = (await res.json()) as { ok: boolean; data?: T; error?: string };
  if (!res.ok || !body.ok) {
    throw new Error(body.error || `Command '${command}' failed`);
  }
  return body.data as T;
}

async function listen<T>(
  eventName: string,
  callback: (event: { payload: T }) => void
): Promise<() => void> {
  if (isTauriRuntime()) {
    return tauriListen<T>(eventName, callback);
  }
  let set = wsListeners.get(eventName);
  if (!set) {
    set = new Set();
    wsListeners.set(eventName, set);
  }
  const wrapped = (payload: unknown) => callback({ payload: payload as T });
  set.add(wrapped);
  ensureWebSocketConnected();
  return () => {
    set?.delete(wrapped);
  };
}

export const api = {
  // Server Management
  listServers: async (): Promise<ServerProfile[]> => {
    return invoke("list_servers");
  },

  getServer: async (serverId: string): Promise<ServerProfile | null> => {
    return invoke("get_server", { serverId });
  },

  createServer: async (req: CreateServerRequest): Promise<ServerProfile> => {
    return invoke("create_server", { req });
  },

  updateServerProfile: async (profile: ServerProfile): Promise<ServerProfile> => {
    return invoke("update_server_profile", { profile });
  },

  deleteServer: async (serverId: string, deleteFiles: boolean): Promise<boolean> => {
    return invoke("delete_server", { serverId, deleteFiles });
  },

  // Lifecycle
  startServer: async (serverId: string): Promise<boolean> => {
    return invoke("start_server", { serverId });
  },

  stopServer: async (serverId: string): Promise<boolean> => {
    return invoke("stop_server", { serverId });
  },

  restartServer: async (serverId: string): Promise<boolean> => {
    return invoke("restart_server", { serverId });
  },

  sendConsoleCommand: async (serverId: string, command: string): Promise<boolean> => {
    return invoke("send_console_command", { serverId, command });
  },

  getServerStatus: async (serverId: string): Promise<ServerStatus> => {
    return invoke("get_server_status", { serverId });
  },

  getServerLogs: async (serverId: string): Promise<string[]> => {
    return invoke("get_server_logs", { serverId });
  },

  listenConsole: async (serverId: string, callback: (payload: { line: string; is_error: boolean }) => void) => {
    return listen<{ line: string; is_error: boolean }>(`server-console:${serverId}`, (event) => {
      callback(event.payload);
    });
  },

  // Java
  detectJavaRuntimes: async (): Promise<JavaRuntime[]> => {
    return invoke("detect_java_runtimes");
  },

  downloadJavaRuntime: async (majorVersion: number): Promise<JavaRuntime> => {
    return invoke("download_java_runtime", { majorVersion });
  },

  autoFixServerJava: async (
    serverId: string,
    targetMajor?: number
  ): Promise<ServerProfile> => {
    return invoke("auto_fix_server_java", { serverId, targetMajor });
  },

  listenJdkProgress: async (
    callback: (progress: JdkDownloadProgress) => void
  ) => {
    return listen<JdkDownloadProgress>("jdk-download-progress", (event) => {
      callback(event.payload);
    });
  },

  // Configuration
  getServerConfig: async (serverId: string): Promise<ServerConfigItem[]> => {
    return invoke("get_server_config", { serverId });
  },

  proposeServerConfig: async (
    serverId: string,
    updates: Record<string, string>
  ): Promise<ConfigDiff[]> => {
    return invoke("propose_server_config", { serverId, updates });
  },

  applyServerConfig: async (
    serverId: string,
    updates: Record<string, string>
  ): Promise<ConfigDiff[]> => {
    return invoke("apply_server_config", { serverId, updates });
  },

  readRawConfig: async (serverId: string, fileName: string): Promise<string> => {
    return invoke("read_raw_config", { serverId, fileName });
  },

  writeRawConfig: async (serverId: string, fileName: string, content: string): Promise<boolean> => {
    return invoke("write_raw_config", { serverId, fileName, content });
  },

  // Extensions (Plugins / Mods)
  listExtensions: async (serverId: string): Promise<ExtensionItem[]> => {
    return invoke("list_extensions", { serverId });
  },

  toggleExtension: async (serverId: string, fileName: string): Promise<string> => {
    return invoke("toggle_extension", { serverId, fileName });
  },

  removeExtension: async (serverId: string, fileName: string): Promise<boolean> => {
    return invoke("remove_extension", { serverId, fileName });
  },

  searchModrinth: async (
    serverId: string,
    query: string,
    index?: string,
    offset?: number
  ): Promise<ModrinthSearchResponse> => {
    return invoke("search_modrinth", { serverId, query, index, offset });
  },

  getModrinthVersions: async (serverId: string, projectId: string): Promise<ModrinthVersion[]> => {
    return invoke("get_modrinth_versions", { serverId, projectId });
  },

  installModrinthExtension: async (
    serverId: string,
    versionFileUrl: string,
    filename: string,
    sha512?: string
  ): Promise<string> => {
    return invoke("install_modrinth_extension", {
      serverId,
      versionFileUrl,
      filename,
      sha512,
    });
  },

  // Backups
  listBackups: async (serverId: string): Promise<BackupRecord[]> => {
    return invoke("list_backups", { serverId });
  },

  createBackup: async (serverId: string, description: string): Promise<BackupRecord> => {
    return invoke("create_backup", { serverId, description });
  },

  restoreBackup: async (serverId: string, fileName: string): Promise<boolean> => {
    return invoke("restore_backup", { serverId, fileName });
  },

  deleteBackup: async (serverId: string, backupId: string, fileName: string): Promise<boolean> => {
    return invoke("delete_backup", { serverId, backupId, fileName });
  },

  // Operations
  listOperations: async (serverId?: string): Promise<OperationRecord[]> => {
    return invoke("list_operations", { serverId });
  },

  // AI & MCP
  getAiConfig: async (): Promise<AiProviderConfig> => {
    return invoke("get_ai_config");
  },

  saveAiConfig: async (config: AiProviderConfig): Promise<boolean> => {
    return invoke("save_ai_config", { config });
  },

  chatWithAi: async (
    messages: AiChatMessage[],
    activeServerId?: string
  ): Promise<AiChatMessage[]> => {
    return invoke("chat_with_ai", { messages, activeServerId });
  },

  stopAi: async (): Promise<boolean> => {
    return invoke("stop_ai");
  },

  listenAiEvents: async (callback: (event: AiChatEvent) => void) => {
    return listen<AiChatEvent>("ai-chat-event", (e) => {
      callback(e.payload);
    });
  },

  executeMcpTool: async (call: McpToolCall): Promise<unknown> => {
    return invoke("execute_mcp_tool", { call });
  },

  getMcpTools: async (): Promise<unknown[]> => {
    return invoke("get_mcp_tools");
  },

  approveConsoleCommand: async (approvalId: string): Promise<string> => {
    return invoke("approve_console_command", { approvalId });
  },

  rejectConsoleCommand: async (approvalId: string): Promise<boolean> => {
    return invoke("reject_console_command", { approvalId });
  },

  listPendingApprovals: async (): Promise<PendingCommandApproval[]> => {
    return invoke("list_pending_approvals");
  },

  // Version Manifest & Software Provider
  getMinecraftVersions: async (forceRefresh = false): Promise<VersionManifest> => {
    return invoke("get_minecraft_versions", { forceRefresh });
  },

  getMinecraftRequiredJava: async (minecraftVersion: string): Promise<number> => {
    return invoke("get_minecraft_required_java", { minecraftVersion });
  },

  resolveProviderBuild: async (
    provider: ServerType,
    minecraftVersion: string
  ): Promise<ProviderBuildInfo> => {
    return invoke("resolve_provider_build", {
      provider,
      minecraftVersion,
    });
  },

  listenDownloadProgress: async (
    callback: (payload: DownloadProgressPayload) => void
  ) => {
    return listen<DownloadProgressPayload>("server-download-progress", (event) => {
      callback(event.payload);
    });
  },

  openServerDirectory: async (serverId: string): Promise<boolean> => {
    return invoke("open_server_directory", { serverId });
  },

  openBrowserUrl: async (url: string): Promise<boolean> => {
    return invoke("open_browser_url", { url });
  },

  getNetworkAddresses: async (): Promise<NetworkAddresses> => {
    return invoke("get_network_addresses");
  },

  // Portal Raw TCP Public Access Integration (gosuda/portal-tunnel)
  startPortalTunnel: async (serverId: string): Promise<PortalServerStatus> => {
    return invoke("start_portal_tunnel", { serverId });
  },

  stopPortalTunnel: async (serverId: string): Promise<PortalServerStatus> => {
    return invoke("stop_portal_tunnel", { serverId });
  },

  getPortalStatus: async (serverId: string): Promise<PortalServerStatus> => {
    return invoke("get_portal_status", { serverId });
  },

  getPortalLogs: async (serverId: string): Promise<string[]> => {
    return invoke("get_portal_logs", { serverId });
  },

  verifyPortalConnectivity: async (serverId: string): Promise<PortalServerStatus> => {
    return invoke("verify_portal_connectivity", { serverId });
  },

  listenPortalStatus: async (callback: (status: PortalServerStatus) => void) => {
    return listen<PortalServerStatus>("portal-status-changed", (event) => {
      callback(event.payload);
    });
  },
  // Modpack Server Creation & Installation
  searchModpacks: async (
    provider: string,
    query: string,
    minecraftVersion?: string,
    loader?: string,
    offset: number = 0,
    limit: number = 20,
    curseforgeApiKey?: string
  ): Promise<ModpackSearchResponse> => {
    return invoke("search_modpacks", {
      provider,
      query,
      minecraftVersion: minecraftVersion || null,
      loader: loader || null,
      offset,
      limit,
      curseforgeApiKey: curseforgeApiKey || null,
    });
  },

  getModpackVersions: async (
    provider: string,
    projectId: string,
    curseforgeApiKey?: string
  ): Promise<ModpackVersionInfo[]> => {
    return invoke("get_modpack_versions", {
      provider,
      projectId,
      curseforgeApiKey: curseforgeApiKey || null,
    });
  },

  installModpackServer: async (
    req: InstallModpackRequest
  ): Promise<ServerProfile> => {
    return invoke("install_modpack_server", { req });
  },

  cancelModpackInstall: async (installId: string): Promise<void> => {
    return invoke("cancel_modpack_install", { installId });
  },

  listenModpackProgress: async (
    callbackOrInstallId: string | ((progress: ModpackInstallProgress) => void),
    maybeCallback?: (progress: ModpackInstallProgress) => void
  ) => {
    if (typeof callbackOrInstallId === "function") {
      return listen<ModpackInstallProgress>(
        "modpack-install-progress",
        (event) => {
          callbackOrInstallId(event.payload);
        }
      );
    }
    const installId = callbackOrInstallId;
    return listen<ModpackInstallProgress>(
      `modpack-install-progress:${installId}`,
      (event) => {
        if (maybeCallback) maybeCallback(event.payload);
      }
    );
  },

  // Native File Picker Dialog
  pickLocalFile: async (options?: {
    title?: string;
    filterName?: string;
    extensions?: string[];
    directory?: boolean;
  }): Promise<string | null> => {
    return invoke("pick_local_file", {
      title: options?.title || null,
      filterName: options?.filterName || null,
      extensions: options?.extensions || null,
      directory: options?.directory || false,
    });
  },

  // Local Mod / Plugin Upload & Drag-and-Drop
  installLocalExtension: async (
    serverId: string,
    fileName: string,
    fileBytes: number[] | Uint8Array
  ): Promise<ExtensionItem> => {
    const bytesArray = Array.from(fileBytes);
    return invoke("install_local_extension", {
      serverId,
      fileName,
      fileBytes: bytesArray,
    });
  },

  // Player Management
  getServerPlayerData: async (serverId: string): Promise<ServerPlayerData> => {
    return invoke("get_server_player_data", { serverId });
  },

  toggleServerWhitelist: async (serverId: string, enabled: boolean): Promise<boolean> => {
    return invoke("toggle_server_whitelist", { serverId, enabled });
  },

  addServerWhitelist: async (serverId: string, playerName: string): Promise<boolean> => {
    return invoke("add_server_whitelist", { serverId, playerName });
  },

  removeServerWhitelist: async (serverId: string, playerName: string): Promise<boolean> => {
    return invoke("remove_server_whitelist", { serverId, playerName });
  },

  addServerOp: async (serverId: string, playerName: string, level?: number): Promise<boolean> => {
    return invoke("add_server_op", { serverId, playerName, level: level ?? null });
  },

  removeServerOp: async (serverId: string, playerName: string): Promise<boolean> => {
    return invoke("remove_server_op", { serverId, playerName });
  },

  banServerPlayer: async (serverId: string, playerName: string, reason?: string): Promise<boolean> => {
    return invoke("ban_server_player", { serverId, playerName, reason: reason ?? null });
  },

  unbanServerPlayer: async (serverId: string, playerName: string): Promise<boolean> => {
    return invoke("unban_server_player", { serverId, playerName });
  },

  kickServerPlayer: async (serverId: string, playerName: string, reason?: string): Promise<boolean> => {
    return invoke("kick_server_player", { serverId, playerName, reason: reason ?? null });
  },

  // World & Dimension Management
  getWorldInfo: async (serverId: string): Promise<WorldDetails> => {
    return invoke("get_world_info", { serverId });
  },

  resetDimension: async (serverId: string, dimension: "nether" | "end" | "all" | "world"): Promise<boolean> => {
    return invoke("reset_dimension", { serverId, dimension });
  },

  importWorldArchive: async (
    serverId: string,
    sourceZipPath: string,
    customWorldName?: string
  ): Promise<string> => {
    return invoke("import_world_archive", {
      serverId,
      sourceZipPath,
      customWorldName: customWorldName || null,
    });
  },

  // In-App File Explorer
  listServerDir: async (serverId: string, relativeDir?: string): Promise<FileEntry[]> => {
    return invoke("list_server_dir", {
      serverId,
      relativeDir: relativeDir || null,
    });
  },

  readTextFile: async (serverId: string, relativePath: string): Promise<string> => {
    return invoke("read_text_file", { serverId, relativePath });
  },

  saveTextFile: async (serverId: string, relativePath: string, content: string): Promise<boolean> => {
    return invoke("save_text_file", { serverId, relativePath, content });
  },

  deleteServerPath: async (serverId: string, relativePath: string): Promise<boolean> => {
    return invoke("delete_server_path", { serverId, relativePath });
  },

  createServerFolder: async (serverId: string, relativePath: string): Promise<boolean> => {
    return invoke("create_server_folder", { serverId, relativePath });
  },

  confirmAppShutdown: async (): Promise<boolean> => {
    return invoke("confirm_app_shutdown");
  },

  connectOpenRouterOAuth: async (): Promise<AiProviderConfig> => {
    return invoke("connect_openrouter_oauth");
  },

  cancelOpenRouterOAuth: async (): Promise<boolean> => {
    return invoke("cancel_openrouter_oauth");
  },

  getOpenRouterFreeModels: async (): Promise<OpenRouterFreeModel[]> => {
    return invoke("get_openrouter_free_models");
  },

  listenAiConfigChanged: async (callback: (config: AiProviderConfig) => void) => {
    return listen<AiProviderConfig>("ai-config-changed", (event) => {
      callback(event.payload);
    });
  },

  // In-App GitHub Release Self-Updater
  getAppUpdateContext: async (): Promise<AppUpdateContext> => {
    return invoke("get_app_update_context");
  },

  checkAppUpdate: async (): Promise<AppUpdateInfo> => {
    return invoke("check_app_update");
  },

  downloadAppUpdate: async (
    version: string,
    asset: AppUpdateAsset
  ): Promise<AppUpdateDownloadResult> => {
    return invoke("download_app_update", { version, asset });
  },

  cancelAppUpdate: async (): Promise<void> => {
    return invoke("cancel_app_update");
  },

  installAppUpdate: async (
    stagedPath: string,
    packageKind: UpdatePackageKind,
    expectedSha256: string | null | undefined,
    stopActiveServers: boolean
  ): Promise<AppUpdateInstallResult> => {
    return invoke("install_app_update", {
      stagedPath,
      packageKind,
      expectedSha256: expectedSha256 || null,
      stopActiveServers,
    });
  },

  listenAppUpdateProgress: async (callback: (progress: AppUpdateProgress) => void) => {
    return listen<AppUpdateProgress>("app-update-progress", (event) => {
      callback(event.payload);
    });
  },

  // Phase 1: Crash Watchdog, AI Crash Triage & Cron-Style Task Chains
  disableModAndRestart: async (serverId: string, jarFileName: string): Promise<boolean> => {
    return invoke("disable_mod_and_restart", { serverId, jarFileName });
  },

  getLatestCrash: async (serverId: string): Promise<ServerCrashEvent | null> => {
    return invoke("get_latest_crash", { serverId });
  },

  getLatestTriage: async (serverId: string): Promise<CrashTriageResult | null> => {
    return invoke("get_latest_triage", { serverId });
  },

  listenServerCrashed: async (callback: (evt: ServerCrashEvent) => void) => {
    return listen<ServerCrashEvent>("server-crashed", (event) => callback(event.payload));
  },

  listenCrashLoopAlert: async (callback: (evt: ServerCrashEvent) => void) => {
    return listen<ServerCrashEvent>("crash-loop-alert", (event) => callback(event.payload));
  },

  listenCrashTriage: async (callback: (evt: CrashTriageResult) => void) => {
    return listen<CrashTriageResult>("server-crash-triage", (event) => callback(event.payload));
  },

  listTaskChains: async (serverId: string): Promise<TaskChain[]> => {
    return invoke("list_task_chains", { serverId });
  },

  createTaskChain: async (req: CreateTaskChainRequest): Promise<TaskChain> => {
    return invoke("create_task_chain", { req });
  },

  updateTaskChain: async (chain: TaskChain): Promise<TaskChain> => {
    return invoke("update_task_chain", { chain });
  },

  toggleTaskChain: async (chainId: string, enabled: boolean): Promise<TaskChain> => {
    return invoke("toggle_task_chain", { chainId, enabled });
  },

  deleteTaskChain: async (chainId: string): Promise<boolean> => {
    return invoke("delete_task_chain", { chainId });
  },

  runTaskChainNow: async (chainId: string): Promise<boolean> => {
    return invoke("run_task_chain_now", { chainId });
  },

  listenTaskChainStatus: async (callback: (evt: TaskChainExecutionEvent) => void) => {
    return listen<TaskChainExecutionEvent>("task-chain-status", (event) => callback(event.payload));
  },

  // Phase 2: Auto-Sleep / Wake-on-Join & Telemetry Channels
  putServerToSleep: async (serverId: string): Promise<boolean> => {
    return invoke("put_server_to_sleep", { serverId });
  },

  wakeServerFromSleep: async (serverId: string): Promise<boolean> => {
    return invoke("wake_server_from_sleep", { serverId });
  },

  listenSleepEvent: async (callback: (evt: SleepWakeEvent) => void) => {
    return listen<SleepWakeEvent>("server-sleep-event", (event) => callback(event.payload));
  },

  getTelemetryHistory: async (serverId: string): Promise<ServerTelemetryPoint[]> => {
    return invoke("get_telemetry_history", { serverId });
  },

  subscribeServerTelemetry: async (
    serverId: string,
    onPoint: (point: ServerTelemetryPoint) => void
  ): Promise<() => void> => {
    if (!isTauriRuntime()) {
      return listen<ServerTelemetryPoint>("server-telemetry", (evt) => {
        if (evt.payload.server_id === serverId) {
          onPoint(evt.payload);
        }
      });
    }

    const internals = (window as unknown as Record<string, unknown>).__TAURI_INTERNALS__ as
      | { transformCallback?: unknown }
      | undefined;
    if (typeof internals?.transformCallback === "function") {
      try {
        const channel = new Channel<ServerTelemetryPoint>();
        channel.onmessage = onPoint;
        await tauriInvoke("subscribe_server_telemetry", { serverId, onEvent: channel });
        return () => {
          channel.onmessage = () => {};
        };
      } catch {
        // Fallback silently in mock/headless test environments
      }
    }
    return () => {};
  },

  getSystemMemoryInfo: async (): Promise<SystemMemoryInfo> => {
    return invoke("get_system_memory_info");
  },

  triggerTpsProbe: async (serverId: string): Promise<boolean> => {
    return invoke("trigger_tps_probe", { serverId });
  },

  // Phase 3: Embedded LAN Web Dashboard, RBAC & Grouped Proxy Stacks
  getWebDashboardStatus: async (): Promise<WebDashboardStatus> => {
    return invoke("get_web_dashboard_status");
  },

  updateWebDashboardConfig: async (config: WebDashboardConfig): Promise<WebDashboardStatus> => {
    return invoke("update_web_dashboard_config", { config });
  },

  listWebUsers: async (): Promise<WebUserPublic[]> => {
    return invoke("list_web_users");
  },

  createWebUser: async (
    username: string,
    password: string,
    role: WebRole
  ): Promise<WebUserPublic> => {
    return invoke("create_web_user", { username, password, role });
  },

  updateWebUserRole: async (userId: string, role: WebRole): Promise<boolean> => {
    return invoke("update_web_user_role", { userId, role });
  },

  resetWebUserPassword: async (userId: string, newPassword: string): Promise<boolean> => {
    return invoke("reset_web_user_password", { userId, newPassword });
  },

  deleteWebUser: async (userId: string): Promise<boolean> => {
    return invoke("delete_web_user", { userId });
  },

  startServerStack: async (groupId: string): Promise<string[]> => {
    return invoke("start_server_stack", { groupId });
  },

  stopServerStack: async (groupId: string): Promise<string[]> => {
    return invoke("stop_server_stack", { groupId });
  },

  updateServerGroup: async (
    serverId: string,
    groupId: string | null,
    groupName: string | null,
    stackRole: "proxy" | "backend" | null
  ): Promise<ServerProfile> => {
    return invoke("update_server_group", { serverId, groupId, groupName, stackRole });
  },

  // Final Polish: Backup Retention & Pruning, GeyserMC Crossplay & Background Tray Service
  pruneServerBackups: async (serverId: string): Promise<PruneBackupsResult> => {
    return invoke("prune_server_backups", { serverId });
  },

  updateBackupRetention: async (
    serverId: string,
    maxCount: number | null,
    maxDays: number | null,
    pruneNow = false
  ): Promise<PruneBackupsResult> => {
    return invoke("update_backup_retention", { serverId, maxCount, maxDays, pruneNow });
  },

  getGeyserStatus: async (serverId: string): Promise<GeyserCrossplayStatus> => {
    return invoke("get_geyser_status", { serverId });
  },

  toggleGeyserCrossplay: async (
    serverId: string,
    enable: boolean,
    forceUpdate = false
  ): Promise<GeyserCrossplayStatus> => {
    return invoke("toggle_geyser_crossplay", { serverId, enable, forceUpdate });
  },

  getBackgroundServiceStatus: async (): Promise<BackgroundServiceStatus> => {
    return invoke("get_background_service_status");
  },

  updateBackgroundServiceConfig: async (
    config: BackgroundServiceConfig
  ): Promise<BackgroundServiceStatus> => {
    return invoke("update_background_service_config", { config });
  },

  minimizeToTray: async (): Promise<boolean> => {
    return invoke("minimize_to_tray");
  },
};


