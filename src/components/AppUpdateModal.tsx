import React, { useEffect, useState } from "react";
import ReactMarkdown from "react-markdown";
import remarkGfm from "remark-gfm";
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpCircle,
  CheckCircle2,
  Download,
  ExternalLink,
  Loader2,
  Package,
  RefreshCw,
  ShieldCheck,
  Sparkles,
  X,
} from "lucide-react";
import {
  AppUpdateDownloadResult,
  AppUpdateInfo,
  AppUpdateInstallResult,
  AppUpdateProgress,
} from "../types";
import { api } from "../lib/api";

interface AppUpdateModalProps {
  isOpen: boolean;
  updateInfo: AppUpdateInfo | null;
  progress: AppUpdateProgress | null;
  isDownloading: boolean;
  isInstalling: boolean;
  activeServersCount: number;
  activeTunnelsCount: number;
  error: string | null;
  downloadResult: AppUpdateDownloadResult | null;
  installResult: AppUpdateInstallResult | null;
  onClose: () => void;
  onDownloadAndInstall: (stopActiveServers?: boolean) => void;
  onCancelDownload: () => void;
  onInstallReady: (stopActiveServers: boolean) => void;
  onSkipVersion: (version: string) => void;
  onRetryCheck?: () => void;
}

const formatBytes = (bytes: number): string => {
  if (!Number.isFinite(bytes) || bytes <= 0) return "0 B";
  const units = ["B", "KB", "MB", "GB"];
  let idx = 0;
  let value = bytes;
  while (value >= 1024 && idx < units.length - 1) {
    value /= 1024;
    idx++;
  }
  return `${value.toFixed(idx === 0 ? 0 : 1)} ${units[idx]}`;
};

export const AppUpdateModal: React.FC<AppUpdateModalProps> = ({
  isOpen,
  updateInfo,
  progress,
  isDownloading,
  isInstalling,
  activeServersCount,
  activeTunnelsCount,
  error,
  downloadResult,
  installResult,
  onClose,
  onDownloadAndInstall,
  onCancelDownload,
  onInstallReady,
  onSkipVersion,
}) => {
  const [confirmStopServers, setConfirmStopServers] = useState(false);

  const hasActiveProcesses =
    activeServersCount > 0 || activeTunnelsCount > 0 || confirmStopServers;
  const isDownloaded = Boolean(downloadResult || updateInfo?.downloaded_path);
  const percent = progress?.percent ?? (isDownloaded ? 100 : 0);

  useEffect(() => {
    if (!isOpen) {
      setConfirmStopServers(false);
    }
  }, [isOpen]);

  useEffect(() => {
    if (error && error.includes("ACTIVE_PROCESSES_RUNNING")) {
      setConfirmStopServers(true);
    }
  }, [error]);

  if (!isOpen || !updateInfo) return null;

  const asset = updateInfo.asset;
  const displayError = error
    ? error.replace(/^ACTIVE_PROCESSES_RUNNING:/, "")
    : null;

  const publishedDate = updateInfo.published_at
    ? (() => {
        const d = new Date(updateInfo.published_at);
        return Number.isNaN(d.getTime()) ? null : d.toLocaleDateString();
      })()
    : null;

  const handleOpenReleasePage = () => {
    api.openBrowserUrl(updateInfo.release_url).catch(() => {});
  };

  const handlePrimaryInstall = () => {
    if (isDownloaded) {
      // Warning banner and "Stop Servers & Install" label are already shown when processes are active
      onInstallReady(hasActiveProcesses);
      return;
    }

    // Never auto-stop active servers right after download finishes; pause and ask confirmation instead
    onDownloadAndInstall(false);
  };

  return (
    <div
      onClick={(e) => {
        if (e.target === e.currentTarget && !isDownloading && !isInstalling) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-sm p-4 animate-in fade-in duration-150"
    >
      <div className="bg-card border border-border rounded-2xl shadow-2xl w-full max-w-xl overflow-hidden flex flex-col">
        {/* Header */}
        <div className="px-6 py-4 border-b border-border bg-gradient-to-r from-emerald-500/10 via-card to-card flex items-center justify-between gap-4">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-emerald-500/15 border border-emerald-500/30 text-emerald-400 flex items-center justify-center shrink-0">
              <ArrowUpCircle className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-sm font-bold text-foreground truncate">
                  {updateInfo.release_name || `MCSet ${updateInfo.latest_version}`}
                </h3>
                <span className="text-[10px] px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 font-semibold flex items-center gap-1">
                  <Sparkles className="w-2.5 h-2.5" />
                  New Update
                </span>
              </div>
              <div className="flex items-center gap-2 text-xs text-muted-foreground mt-0.5">
                <span className="font-mono">{updateInfo.current_version}</span>
                <ArrowRight className="w-3 h-3 text-emerald-400" />
                <span className="font-mono font-semibold text-emerald-400">
                  {updateInfo.latest_version}
                </span>
                {publishedDate && <span>· Released {publishedDate}</span>}
              </div>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isInstalling}
            aria-label="Close update dialog"
            className="p-1.5 rounded-lg text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4 max-h-[75vh] overflow-y-auto">
          {/* Selected Package Banner */}
          {asset ? (
            <div className="p-3.5 rounded-xl bg-secondary/40 border border-border flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <div className="w-9 h-9 rounded-lg bg-secondary border border-border flex items-center justify-center text-emerald-400 shrink-0">
                  <Package className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-foreground truncate">
                    {asset.package_label}
                  </div>
                  <div className="text-[11px] text-muted-foreground font-mono truncate">
                    {asset.name}
                    {asset.size_bytes > 0 ? ` · ${formatBytes(asset.size_bytes)}` : ""}
                  </div>
                </div>
              </div>

              <span
                className={`text-[10px] px-2.5 py-1 rounded-full border font-medium flex items-center gap-1 shrink-0 ${
                  asset.sha256_digest || downloadResult?.verified_sha256 || updateInfo.verified_sha256
                    ? "bg-emerald-500/10 text-emerald-300 border-emerald-500/30"
                    : "bg-secondary text-muted-foreground border-border"
                }`}
              >
                <ShieldCheck className="w-3 h-3" />
                {asset.sha256_digest || downloadResult?.verified_sha256 || updateInfo.verified_sha256
                  ? "SHA-256 Verified"
                  : "HTTPS GitHub Release"}
              </span>
            </div>
          ) : (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">
                  No automatic installer package matched this platform ({updateInfo.install_kind_label}).
                </p>
                <p className="text-amber-200/80">
                  You can still open the GitHub Release page to download an archive manually.
                </p>
              </div>
            </div>
          )}

          {/* Release Notes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
                Release Notes
              </span>
              <button
                type="button"
                onClick={handleOpenReleasePage}
                className="text-[11px] text-emerald-400 hover:text-emerald-300 flex items-center gap-1 font-medium transition-colors"
              >
                View on GitHub <ExternalLink className="w-3 h-3" />
              </button>
            </div>
            <div className="p-4 rounded-xl bg-background/80 border border-border/80 max-h-48 overflow-y-auto text-xs text-slate-200 leading-relaxed prose prose-invert prose-xs max-w-none [&>*:first-child]:mt-0 [&>*:last-child]:mb-0">
              {updateInfo.release_notes.trim() ? (
                <ReactMarkdown remarkPlugins={[remarkGfm]}>
                  {updateInfo.release_notes}
                </ReactMarkdown>
              ) : (
                <p className="text-muted-foreground italic">
                  No changelog notes were published for this release.
                </p>
              )}
            </div>
          </div>

          {/* Live Download & Verification Progress */}
          {(isDownloading || isInstalling || progress || isDownloaded) && !installResult && (
            <div className="p-4 rounded-xl bg-secondary/40 border border-emerald-500/30 space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <div className="flex items-center gap-2 font-semibold text-foreground">
                  {isInstalling ? (
                    <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                  ) : isDownloading ? (
                    <Loader2 className="w-4 h-4 text-emerald-400 animate-spin" />
                  ) : (
                    <CheckCircle2 className="w-4 h-4 text-emerald-400" />
                  )}
                  <span>
                    {isInstalling
                      ? "Launching update installer..."
                      : progress?.message ||
                        (isDownloaded
                          ? "Update package downloaded and ready to install."
                          : "Preparing update...")}
                  </span>
                </div>
                <span className="font-mono text-emerald-400 font-semibold">{percent}%</span>
              </div>

              <div className="w-full h-2.5 rounded-full bg-background border border-border overflow-hidden">
                <div
                  className="h-full bg-gradient-to-r from-emerald-600 to-emerald-400 transition-all duration-200 rounded-full"
                  style={{ width: `${Math.max(isDownloading ? 4 : 0, Math.min(100, percent))}%` }}
                />
              </div>

              {progress && progress.total_bytes && progress.total_bytes > 0 && (
                <div className="flex items-center justify-between text-[11px] text-muted-foreground font-mono">
                  <span>
                    {formatBytes(progress.downloaded_bytes)} / {formatBytes(progress.total_bytes)}
                  </span>
                  <span className="uppercase">{progress.step}</span>
                </div>
              )}
            </div>
          )}

          {/* Install Complete / Launched Confirmation */}
          {installResult && (
            <div className="p-4 rounded-xl bg-emerald-500/15 border border-emerald-500/40 text-emerald-200 text-xs flex items-start gap-2.5">
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">{installResult.message}</p>
                {!installResult.will_exit_app && (
                  <p className="text-[11px] text-emerald-200/80 font-mono break-all">
                    File: {installResult.staged_path}
                  </p>
                )}
              </div>
            </div>
          )}

          {/* Active Servers / Tunnels Warning */}
          {hasActiveProcesses && isDownloaded && !installResult && (
            <div className="p-3.5 rounded-xl bg-amber-500/10 border border-amber-500/35 text-amber-200 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-amber-400 shrink-0 mt-0.5" />
              <div className="space-y-1">
                <p className="font-semibold">Active Minecraft Servers or Tunnels Running</p>
                <p className="text-amber-200/85 leading-relaxed">
                  {activeServersCount > 0 && `${activeServersCount} server(s) `}
                  {activeServersCount > 0 && activeTunnelsCount > 0 && "and "}
                  {activeTunnelsCount > 0 && `${activeTunnelsCount} tunnel(s) `}
                  must be cleanly stopped before replacing MCSet so worlds save safely.
                </p>
              </div>
            </div>
          )}

          {/* Error Banner */}
          {displayError && (
            <div className="p-3.5 rounded-xl bg-rose-500/15 border border-rose-500/35 text-rose-200 text-xs flex items-start gap-2.5">
              <AlertTriangle className="w-4 h-4 text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1 flex-1 min-w-0">
                <p className="font-semibold">Update could not complete</p>
                <p className="text-rose-200/90 break-words">{displayError}</p>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="px-6 py-4 border-t border-border bg-secondary/20 flex items-center justify-between gap-3 flex-wrap">
          <div className="flex items-center gap-2">
            {!isDownloading && !isInstalling && !installResult && (
              <button
                type="button"
                onClick={() => onSkipVersion(updateInfo.latest_version)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium text-muted-foreground hover:text-foreground hover:bg-secondary transition-colors"
              >
                Skip {updateInfo.latest_version}
              </button>
            )}
          </div>

          <div className="flex items-center gap-2.5">
            {isDownloading ? (
              <button
                type="button"
                onClick={onCancelDownload}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-rose-500/15 hover:bg-rose-500/25 text-rose-300 border border-rose-500/30 transition-colors"
              >
                Cancel Download
              </button>
            ) : (
              <button
                type="button"
                onClick={onClose}
                disabled={isInstalling}
                className="px-4 py-2 rounded-xl text-xs font-semibold bg-secondary hover:bg-secondary/80 text-foreground border border-border transition-colors disabled:opacity-40"
              >
                {installResult ? "Close" : "Later"}
              </button>
            )}

            {asset && !installResult && !isDownloading && (
              <button
                type="button"
                onClick={handlePrimaryInstall}
                disabled={isInstalling}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-background shadow-md shadow-emerald-500/20 flex items-center gap-1.5 transition-all disabled:opacity-50"
              >
                {isInstalling ? (
                  <>
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    Installing Update...
                  </>
                ) : isDownloaded ? (
                  hasActiveProcesses ? (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      Stop Servers & Install
                    </>
                  ) : (
                    <>
                      <Download className="w-3.5 h-3.5" />
                      Install & Restart
                    </>
                  )
                ) : displayError ? (
                  <>
                    <RefreshCw className="w-3.5 h-3.5" />
                    Retry Download
                  </>
                ) : (
                  <>
                    <Download className="w-3.5 h-3.5" />
                    Download & Install
                  </>
                )}
              </button>
            )}

            {!asset && !installResult && (
              <button
                type="button"
                onClick={handleOpenReleasePage}
                className="px-4 py-2 rounded-xl text-xs font-bold bg-emerald-500 hover:bg-emerald-400 text-background shadow-md shadow-emerald-500/20 flex items-center gap-1.5 transition-all"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                Open GitHub Release
              </button>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
