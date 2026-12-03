import React, { useState, useEffect } from "react";
import {
  Cpu,
  Key,
  Save,
  CheckCircle2,
  AlertTriangle,
  RefreshCw,
  History,
  Eye,
  EyeOff,
  ExternalLink,
  Loader2,
  Unlink,
  ArrowUpCircle,
  Download,
} from "lucide-react";
import {
  AiProviderConfig,
  AppUpdateContext,
  AppUpdateInfo,
  JavaRuntime,
  OpenRouterFreeModel,
  OperationRecord,
} from "../types";
import { api } from "../lib/api";

interface SettingsViewProps {
  updateInfo?: AppUpdateInfo | null;
  updateContext?: AppUpdateContext | null;
  isCheckingUpdate?: boolean;
  updateError?: string | null;
  onCheckForUpdates?: () => Promise<AppUpdateInfo | null> | void;
  onOpenUpdateModal?: () => void;
}

const FALLBACK_OPENROUTER_FREE_MODELS: OpenRouterFreeModel[] = [
  { id: "google/gemma-4-31b-it:free", name: "Google: Gemma 4 31B (free)", context_length: 262144 },
  { id: "google/gemma-4-26b-a4b-it:free", name: "Google: Gemma 4 26B A4B (free)", context_length: 262144 },
  { id: "nvidia/nemotron-3.5-lightning:free", name: "NVIDIA: Nemotron 3.5 Lightning (free)", context_length: 1000000 },
  { id: "openrouter/free", name: "Free Models Router", context_length: 200000 },
];

export const SettingsView: React.FC<SettingsViewProps> = ({
  updateInfo: propUpdateInfo,
  updateContext: propUpdateContext,
  isCheckingUpdate: propCheckingUpdate,
  updateError: propUpdateError,
  onCheckForUpdates,
  onOpenUpdateModal,
}) => {
  const [javas, setJavas] = useState<JavaRuntime[]>([]);
  const [localUpdateContext, setLocalUpdateContext] = useState<AppUpdateContext | null>(null);
  const [localUpdateInfo, setLocalUpdateInfo] = useState<AppUpdateInfo | null>(null);
  const [localCheckingUpdate, setLocalCheckingUpdate] = useState(false);
  const [localUpdateError, setLocalUpdateError] = useState<string | null>(null);
  const [hasCheckedManually, setHasCheckedManually] = useState(false);
  const [scanningJava, setScanningJava] = useState(false);

  const [aiConfig, setAiConfig] = useState<AiProviderConfig>({
    provider: "openrouter",
    api_key: "",
    model: "google/gemma-4-31b-it:free",
    base_url: "https://openrouter.ai/api/v1",
  });
  const [freeModels, setFreeModels] = useState<OpenRouterFreeModel[]>(FALLBACK_OPENROUTER_FREE_MODELS);
  const [loadingFreeModels, setLoadingFreeModels] = useState(false);
  const [savedAiConfig, setSavedAiConfig] = useState<AiProviderConfig | null>(null);
  const [showApiKey, setShowApiKey] = useState(false);
  const [savingAi, setSavingAi] = useState(false);
  const [connectingOpenRouter, setConnectingOpenRouter] = useState(false);
  const [openrouterError, setOpenrouterError] = useState<string | null>(null);

  const [operations, setOperations] = useState<OperationRecord[]>([]);

  const [notification, setNotification] = useState<{
    type: "success" | "error";
    message: string;
  } | null>(null);

  const loadSettings = async () => {
    try {
      const [runtimes, cfg, ops, updCtx] = await Promise.all([
        api.detectJavaRuntimes(),
        api.getAiConfig(),
        api.listOperations(),
        api.getAppUpdateContext().catch(() => null),
      ]);
      setJavas(runtimes);
      setAiConfig(cfg);
      setSavedAiConfig(cfg);
      setOperations(ops);
      if (updCtx) setLocalUpdateContext(updCtx);
    } catch (err) {
      setNotification({ type: "error", message: `Failed to load settings: ${String(err)}` });
    }
  };

  const effectiveUpdateContext = propUpdateContext ?? localUpdateContext;
  const effectiveUpdateInfo = propUpdateInfo ?? localUpdateInfo;
  const effectiveCheckingUpdate = propCheckingUpdate ?? localCheckingUpdate;
  const effectiveUpdateError = propUpdateError ?? localUpdateError;

  const handleManualUpdateCheck = async () => {
    setHasCheckedManually(true);
    setLocalUpdateError(null);
    if (onCheckForUpdates) {
      await onCheckForUpdates();
      return;
    }
    setLocalCheckingUpdate(true);
    try {
      const info = await api.checkAppUpdate();
      setLocalUpdateInfo(info);
    } catch (err) {
      setLocalUpdateError(String(err));
    } finally {
      setLocalCheckingUpdate(false);
    }
  };

  const loadFreeModels = async () => {
    setLoadingFreeModels(true);
    try {
      const list = await api.getOpenRouterFreeModels();
      if (Array.isArray(list) && list.length > 0) {
        setFreeModels(list);
      }
    } catch {
      // Keep fallback curated list if offline
    } finally {
      setLoadingFreeModels(false);
    }
  };

  useEffect(() => {
    loadSettings();
    loadFreeModels();

    let unlisten: (() => void) | undefined;
    api
      .listenAiConfigChanged((cfg) => {
        setAiConfig(cfg);
        setSavedAiConfig(cfg);
        setConnectingOpenRouter(false);
        setOpenrouterError(null);
      })
      .then((fn) => {
        unlisten = fn;
      });

    return () => {
      if (unlisten) unlisten();
    };
  }, []);

  const handleScanJava = async () => {
    setScanningJava(true);
    try {
      const res = await api.detectJavaRuntimes();
      setJavas(res);
      setNotification({
        type: "success",
        message: `Detected ${res.length} Java runtimes across system directories.`,
      });
      setTimeout(() => setNotification(null), 3000);
    } catch (err) {
      setNotification({ type: "error", message: `Java scan failed: ${String(err)}` });
    } finally {
      setScanningJava(false);
    }
  };

  const handleSaveAiConfig = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingAi(true);
    try {
      await api.saveAiConfig(aiConfig);
      setSavedAiConfig(aiConfig);
      setNotification({
        type: "success",
        message: "AI Provider configuration saved securely.",
      });
      setTimeout(() => setNotification(null), 3000);
    } catch (err) {
      setNotification({ type: "error", message: `Failed to save AI settings: ${String(err)}` });
    } finally {
      setSavingAi(false);
    }
  };

  const handleOpenRouterModelSelect = async (modelId: string) => {
    const nextConfig: AiProviderConfig = {
      ...aiConfig,
      provider: "openrouter",
      base_url: "https://openrouter.ai/api/v1",
      model: modelId,
    };
    setAiConfig(nextConfig);
    setSavingAi(true);
    try {
      await api.saveAiConfig(nextConfig);
      setSavedAiConfig(nextConfig);
      setNotification({
        type: "success",
        message: `OpenRouter model updated to ${modelId}.`,
      });
      setTimeout(() => setNotification(null), 2500);
    } catch (err) {
      setNotification({ type: "error", message: `Failed to update model: ${String(err)}` });
    } finally {
      setSavingAi(false);
    }
  };

  const handleConnectOpenRouter = async () => {
    setConnectingOpenRouter(true);
    setOpenrouterError(null);
    try {
      const updated = await api.connectOpenRouterOAuth();
      setAiConfig(updated);
      setSavedAiConfig(updated);
      setNotification({
        type: "success",
        message: "Connected to OpenRouter! You can now use the AI Technician.",
      });
      setTimeout(() => setNotification(null), 4000);
    } catch (err) {
      const msg = String(err);
      setOpenrouterError(msg);
      setNotification({
        type: "error",
        message: `OpenRouter connection failed: ${msg}`,
      });
    } finally {
      setConnectingOpenRouter(false);
    }
  };

  const handleCancelOpenRouter = async () => {
    try {
      await api.cancelOpenRouterOAuth();
    } catch {
      // Ignore cancel errors
    } finally {
      setConnectingOpenRouter(false);
    }
  };

  const handleDisconnectOpenRouter = async () => {
    const nextConfig: AiProviderConfig = {
      ...aiConfig,
      provider: "openrouter",
      api_key: "",
      base_url: "https://openrouter.ai/api/v1",
    };
    setSavingAi(true);
    setOpenrouterError(null);
    try {
      await api.saveAiConfig(nextConfig);
      setAiConfig(nextConfig);
      setSavedAiConfig(nextConfig);
      setNotification({
        type: "success",
        message: "Disconnected from OpenRouter.",
      });
      setTimeout(() => setNotification(null), 3000);
    } catch (err) {
      setNotification({
        type: "error",
        message: `Failed to disconnect: ${String(err)}`,
      });
    } finally {
      setSavingAi(false);
    }
  };

  const defaultModels: Record<string, string> = {
    openai: "gpt-4o-mini",
    anthropic: "claude-3-5-sonnet-20241022",
    gemini: "gemini-1.5-flash",
    ollama: "llama3.2",
    openrouter: "google/gemma-4-31b-it:free",
    custom: "gpt-4o-mini",
  };

  return (
    <div className="flex-1 flex flex-col h-full bg-background overflow-hidden p-6 space-y-6">
      {/* Top Header */}
      <div className="flex items-center justify-between bg-card border border-border p-4 rounded-xl shadow-sm">
        <div>
          <h2 className="text-lg font-bold text-foreground">Platform Settings</h2>
          <p className="text-xs text-muted-foreground mt-0.5">
            Manage Java environments, configure BYOK AI credentials, and review security logs
          </p>
        </div>
      </div>

      {/* Notifications */}
      {notification && (
        <div
          className={`p-3 rounded-lg text-xs flex items-center gap-2 border animate-in fade-in ${
            notification.type === "success"
              ? "bg-emerald-500/15 border-emerald-500/30 text-emerald-300"
              : "bg-rose-500/15 border-rose-500/30 text-rose-300"
          }`}
        >
          {notification.type === "success" ? (
            <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
          ) : (
            <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0" />
          )}
          <span>{notification.message}</span>
        </div>
      )}

      {/* Main Settings Sections */}
      <div className="flex-1 overflow-y-auto space-y-6 pr-1">
        {/* Section 0: Application Updates */}
        <div className="bg-card border border-border rounded-xl p-5 space-y-3">
          <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-400">
                <ArrowUpCircle className="w-4 h-4" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h3 className="text-xs font-bold text-foreground">Application Updates</h3>
                  <span className="text-[10px] px-2 py-0.5 rounded-full bg-secondary border border-border text-muted-foreground font-mono">
                    {effectiveUpdateInfo?.current_version || effectiveUpdateContext?.current_version || "v0.1.0"}
                  </span>
                  {(effectiveUpdateInfo?.install_kind_label || effectiveUpdateContext?.install_kind_label) && (
                    <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 font-medium">
                      {effectiveUpdateInfo?.install_kind_label || effectiveUpdateContext?.install_kind_label}
                    </span>
                  )}
                </div>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Automatically checks GitHub Releases (Hanishuchiha/mcset) on startup and downloads updates in-app.
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {effectiveUpdateInfo?.update_available && onOpenUpdateModal && (
                <button
                  type="button"
                  onClick={onOpenUpdateModal}
                  className="px-3 py-1.5 text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg shadow-sm flex items-center gap-1.5 transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  Install {effectiveUpdateInfo.latest_version}
                </button>
              )}
              <button
                type="button"
                onClick={handleManualUpdateCheck}
                disabled={effectiveCheckingUpdate}
                className="px-3 py-1.5 text-xs font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${effectiveCheckingUpdate ? "animate-spin" : ""}`} />
                {effectiveCheckingUpdate ? "Checking..." : "Check for Updates"}
              </button>
            </div>
          </div>

          {effectiveUpdateError && (
            <div className="p-2.5 rounded-lg bg-rose-500/10 border border-rose-500/25 text-rose-300 text-xs flex items-center gap-2">
              <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
              <span>{effectiveUpdateError}</span>
            </div>
          )}

          {!effectiveUpdateError && hasCheckedManually && effectiveUpdateInfo && !effectiveUpdateInfo.update_available && (
            <div className="p-2.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <span>
                {effectiveUpdateInfo.status_note ||
                  `MCSet is up to date (${effectiveUpdateInfo.current_version}).`}
              </span>
            </div>
          )}
        </div>

        {/* Section 1: Java Runtimes */}
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2.5">
              <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-400">
                <Cpu className="w-4 h-4" />
              </div>
              <div>
                <h3 className="text-xs font-bold text-foreground">Detected Java Runtimes</h3>
                <p className="text-[11px] text-muted-foreground">
                  Cross-platform scanner checks PATH, JAVA_HOME, Adoptium, Zulu, BellSoft, and Program Files
                </p>
              </div>
            </div>

            <button
              onClick={handleScanJava}
              disabled={scanningJava}
              className="px-3 py-1.5 text-xs font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${scanningJava ? "animate-spin" : ""}`} />
              {scanningJava ? "Scanning..." : "Rescan System"}
            </button>
          </div>

          <div className="border border-border rounded-lg overflow-hidden">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-secondary/60 text-muted-foreground text-[11px]">
                <tr>
                  <th className="p-2.5">Vendor</th>
                  <th className="p-2.5">Major Version</th>
                  <th className="p-2.5">Full Version</th>
                  <th className="p-2.5">Executable Path</th>
                  <th className="p-2.5">Compatibility</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {javas.map((j) => (
                  <tr key={j.path} className="hover:bg-white/[0.02]">
                    <td className="p-2.5 font-sans font-semibold text-foreground">{j.vendor}</td>
                    <td className="p-2.5 text-emerald-400 font-bold">Java {j.major_version}</td>
                    <td className="p-2.5 text-muted-foreground">{j.version_str}</td>
                    <td className="p-2.5 text-slate-300 truncate max-w-xs">{j.path}</td>
                    <td className="p-2.5 font-sans">
                      {j.major_version >= 21 ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-500/20 text-emerald-400 font-medium">
                          Modern MC (1.20.5+)
                        </span>
                      ) : j.major_version >= 17 ? (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/20 text-amber-400 font-medium">
                          MC 1.17 - 1.20.4
                        </span>
                      ) : (
                        <span className="text-[10px] px-1.5 py-0.5 rounded bg-secondary text-muted-foreground font-medium">
                          Legacy (MC &le; 1.16)
                        </span>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>

        {/* Section 2: AI Provider (BYOK) */}
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-400">
              <Key className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-foreground">AI Provider Configuration (BYOK)</h3>
              <p className="text-[11px] text-muted-foreground">
                Keys are stored locally in your encrypted SQLite settings. Choose between hosted APIs or local Ollama.
              </p>
            </div>
          </div>

          <form onSubmit={handleSaveAiConfig} className="space-y-4">
            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">AI Provider</label>
                <select
                  value={aiConfig.provider}
                  onChange={(e) => {
                    const prov = e.target.value;
                    let targetBaseUrl = aiConfig.base_url;
                    if (prov === "ollama") targetBaseUrl = "http://localhost:11434/v1";
                    else if (prov === "openrouter") targetBaseUrl = "https://openrouter.ai/api/v1";
                    else if (prov === "openai") targetBaseUrl = "https://api.openai.com/v1";

                    const restoredKey =
                      savedAiConfig && savedAiConfig.provider === prov
                        ? savedAiConfig.api_key
                        : prov === "openrouter" && savedAiConfig?.api_key?.trim().startsWith("sk-or-")
                        ? savedAiConfig.api_key
                        : "";

                    setOpenrouterError(null);
                    setAiConfig((prev) => ({
                      ...prev,
                      provider: prov,
                      api_key: restoredKey,
                      model:
                        savedAiConfig && savedAiConfig.provider === prov
                          ? savedAiConfig.model
                          : defaultModels[prov] || prev.model,
                      base_url: targetBaseUrl,
                    }));
                  }}
                  className="w-full bg-secondary/70 border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 font-sans"
                >
                  <option value="openrouter">OpenRouter (Multi-model / Recommended)</option>
                  <option value="openai">OpenAI (GPT-4o, GPT-4o-mini)</option>
                  <option value="anthropic">Anthropic (Claude 3.5 Sonnet)</option>
                  <option value="gemini">Google Gemini (Gemini 1.5/2.0)</option>
                  <option value="ollama">Local Ollama (Offline / Private)</option>
                  <option value="custom">Custom OpenAI-compatible API</option>
                </select>
              </div>

              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span>Model Name</span>
                  {aiConfig.provider === "openrouter" && (
                    <button
                      type="button"
                      onClick={loadFreeModels}
                      disabled={loadingFreeModels}
                      className="text-[10px] text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-medium disabled:opacity-50"
                      title="Refresh live free models from OpenRouter"
                    >
                      <RefreshCw className={`w-3 h-3 ${loadingFreeModels ? "animate-spin" : ""}`} />
                      <span>{loadingFreeModels ? "Refreshing..." : "Refresh Free Models"}</span>
                    </button>
                  )}
                </label>
                <div className="flex items-center gap-2">
                  <input
                    type="text"
                    placeholder="e.g. google/gemma-4-31b-it:free, openrouter/free, openai/gpt-4o-mini"
                    value={aiConfig.model}
                    onChange={(e) => setAiConfig((prev) => ({ ...prev, model: e.target.value }))}
                    onBlur={() => {
                      if (
                        aiConfig.provider === "openrouter" &&
                        aiConfig.model.trim() &&
                        aiConfig.model !== savedAiConfig?.model
                      ) {
                        handleOpenRouterModelSelect(aiConfig.model.trim());
                      }
                    }}
                    className="w-full bg-secondary/70 border border-border rounded-lg px-3 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 font-mono"
                  />
                  {aiConfig.provider === "openrouter" &&
                    aiConfig.model.trim() &&
                    aiConfig.model !== savedAiConfig?.model && (
                      <button
                        type="button"
                        onClick={() => handleOpenRouterModelSelect(aiConfig.model.trim())}
                        disabled={savingAi}
                        className="px-3 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg shrink-0 transition-colors"
                      >
                        Apply
                      </button>
                    )}
                </div>

                {aiConfig.provider === "openrouter" && (
                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    <span className="text-[10px] text-muted-foreground mr-1">Live Free Models:</span>
                    {freeModels.slice(0, 6).map((m) => (
                      <button
                        key={m.id}
                        type="button"
                        onClick={() => handleOpenRouterModelSelect(m.id)}
                        title={m.id}
                        className={`text-[10px] px-2 py-0.5 rounded-full border transition-all ${
                          aiConfig.model === m.id
                            ? "bg-emerald-500/20 text-emerald-300 border-emerald-500/40 font-semibold"
                            : "bg-secondary/60 text-muted-foreground border-border hover:text-foreground hover:bg-secondary"
                        }`}
                      >
                        {m.name.replace(/\s*\(free\)\s*/i, "")}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {aiConfig.provider === "openrouter" ? (
              <div className="p-4 rounded-xl bg-secondary/40 border border-border space-y-3">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="space-y-1">
                    <div className="flex items-center gap-2">
                      <span className="text-xs font-bold text-foreground">OpenRouter Account</span>
                      {aiConfig.api_key.trim() ? (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/20 text-emerald-300 border border-emerald-500/40 font-semibold">
                          Connected
                        </span>
                      ) : (
                        <span className="text-[10px] px-2 py-0.5 rounded-full bg-amber-500/15 text-amber-300 border border-amber-500/30 font-medium">
                          Not Connected
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-muted-foreground">
                      {aiConfig.api_key.trim()
                        ? "Your OpenRouter account is linked automatically. Model changes apply right away."
                        : "Sign in with your OpenRouter account in one click — no API key copy-pasting required."}
                    </p>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {connectingOpenRouter ? (
                      <button
                        type="button"
                        onClick={handleCancelOpenRouter}
                        className="px-3.5 py-2 text-xs font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg flex items-center gap-2 transition-colors"
                      >
                        <Loader2 className="w-3.5 h-3.5 animate-spin text-emerald-400" />
                        <span>Waiting for browser... (Cancel)</span>
                      </button>
                    ) : aiConfig.api_key.trim() ? (
                      <>
                        <button
                          type="button"
                          onClick={handleConnectOpenRouter}
                          className="px-3 py-1.5 text-xs font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border rounded-lg flex items-center gap-1.5 transition-colors"
                        >
                          <ExternalLink className="w-3.5 h-3.5 text-emerald-400" />
                          Reconnect
                        </button>
                        <button
                          type="button"
                          onClick={handleDisconnectOpenRouter}
                          disabled={savingAi}
                          className="px-3 py-1.5 text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 rounded-lg flex items-center gap-1.5 transition-colors disabled:opacity-50"
                        >
                          <Unlink className="w-3.5 h-3.5" />
                          Disconnect
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={handleConnectOpenRouter}
                        className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg shadow-md shadow-emerald-500/20 flex items-center gap-1.5 transition-all"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Connect to OpenRouter
                      </button>
                    )}
                  </div>
                </div>

                {openrouterError && (
                  <div className="p-2.5 rounded-lg bg-rose-500/15 border border-rose-500/30 text-rose-300 text-[11px] flex items-center gap-2">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
                    <span>{openrouterError}</span>
                  </div>
                )}
              </div>
            ) : (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground flex items-center justify-between">
                  <span>API Key {aiConfig.provider === "ollama" ? "(Optional for Ollama)" : ""}</span>
                </label>
                <div className="relative flex items-center">
                  <input
                    type={showApiKey ? "text" : "password"}
                    placeholder={
                      aiConfig.provider === "ollama"
                        ? "Not required for local Ollama"
                        : "Paste your API key here (sk-...)"
                    }
                    value={aiConfig.api_key}
                    onChange={(e) => {
                      const key = e.target.value;
                      setAiConfig((prev) => ({
                        ...prev,
                        api_key: key,
                      }));
                    }}
                    className="w-full bg-secondary/70 border border-border rounded-lg px-3.5 py-2 pr-10 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 font-mono"
                  />
                  <button
                    type="button"
                    onClick={() => setShowApiKey(!showApiKey)}
                    className="absolute right-3 text-muted-foreground hover:text-foreground"
                  >
                    {showApiKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            )}

            {(aiConfig.provider === "custom" || aiConfig.provider === "ollama") && (
              <div className="space-y-1.5">
                <label className="text-xs font-semibold text-foreground">API Base URL</label>
                <input
                  type="text"
                  placeholder={aiConfig.provider === "ollama" ? "http://localhost:11434/v1" : "https://api.example.com/v1"}
                  value={aiConfig.base_url || ""}
                  onChange={(e) => setAiConfig((prev) => ({ ...prev, base_url: e.target.value }))}
                  className="w-full bg-secondary/70 border border-border rounded-lg px-3.5 py-2 text-xs text-foreground focus:outline-none focus:ring-1 focus:ring-emerald-500 font-mono"
                />
              </div>
            )}

            {aiConfig.provider !== "openrouter" && (
              <div className="flex items-center justify-end">
                <button
                  type="submit"
                  disabled={savingAi}
                  className="px-4 py-2 text-xs font-semibold bg-emerald-500 hover:bg-emerald-400 text-background rounded-lg shadow-md shadow-emerald-500/20 transition-all disabled:opacity-50 flex items-center gap-1.5"
                >
                  <Save className="w-3.5 h-3.5" />
                  {savingAi ? "Saving..." : "Save AI Credentials"}
                </button>
              </div>
            )}
          </form>
        </div>

        {/* Section 3: Operation Audit Log */}
        <div className="bg-card border border-border rounded-xl p-5 space-y-4">
          <div className="flex items-center gap-2.5">
            <div className="p-2 rounded-lg bg-emerald-500/15 text-emerald-400">
              <History className="w-4 h-4" />
            </div>
            <div>
              <h3 className="text-xs font-bold text-foreground">Security & Operation History</h3>
              <p className="text-[11px] text-muted-foreground">
                Audit trail of server actions, backups, and MCP tools executed by the user or AI
              </p>
            </div>
          </div>

          <div className="border border-border rounded-lg overflow-hidden max-h-60 overflow-y-auto">
            <table className="w-full text-left text-xs font-mono">
              <thead className="bg-secondary/60 text-muted-foreground text-[11px] sticky top-0">
                <tr>
                  <th className="p-2.5">Time</th>
                  <th className="p-2.5">Action</th>
                  <th className="p-2.5">Details</th>
                  <th className="p-2.5">Status</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {operations.length === 0 ? (
                  <tr>
                    <td colSpan={4} className="p-4 text-center text-muted-foreground font-sans">
                      No operations recorded yet.
                    </td>
                  </tr>
                ) : (
                  operations.map((op) => (
                    <tr key={op.id} className="hover:bg-white/[0.02]">
                      <td className="p-2.5 text-muted-foreground">
                        {new Date(op.timestamp * 1000).toLocaleTimeString()}
                      </td>
                      <td className="p-2.5 font-bold text-foreground">{op.operation_type}</td>
                      <td className="p-2.5 text-slate-300 truncate max-w-sm">{op.details}</td>
                      <td className="p-2.5 font-sans">
                        {op.success ? (
                          <span className="text-[10px] text-emerald-400 font-semibold">SUCCESS</span>
                        ) : (
                          <span className="text-[10px] text-rose-400 font-semibold">FAILED</span>
                        )}
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
