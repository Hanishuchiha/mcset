import { useEffect, useState } from 'react';
import { Check, Copy, Download, ExternalLink, FileCode2, ShieldCheck, X } from 'lucide-react';
import {
  APP_VERSION,
  GITHUB_LATEST_RELEASE_URL,
  GITHUB_REPO_URL,
  LiveRepoStats,
  PLATFORM_LABELS,
  PlatformId,
  RELEASE_ASSETS,
  copyToClipboard,
} from '../config/releases';

interface AllPlatformsModalProps {
  open: boolean;
  stats: LiveRepoStats;
  onClose: () => void;
}

const GROUPS: PlatformId[] = ['windows', 'macos', 'linux'];

export function AllPlatformsModal({ open, stats, onClose }: AllPlatformsModalProps) {
  const [copiedHashId, setCopiedHashId] = useState<string | null>(null);
  const version = stats.latestVersion || APP_VERSION;
  const allAssets = stats.assets ?? RELEASE_ASSETS;
  const sourceZipUrl = `${GITHUB_REPO_URL}/archive/refs/tags/${version}.zip`;
  const sourceTarUrl = `${GITHUB_REPO_URL}/archive/refs/tags/${version}.tar.gz`;

  useEffect(() => {
    if (!open) return;

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose();
      }
    }

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, onClose]);

  if (!open) {
    return null;
  }

  async function handleCopySha(id: string, hash: string) {
    const ok = await copyToClipboard(hash);
    if (ok) {
      setCopiedHashId(id);
      window.setTimeout(() => setCopiedHashId((cur) => (cur === id ? null : cur)), 2000);
    }
  }

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-labelledby="all-platforms-title"
      className="fixed inset-0 z-50 overflow-y-auto bg-black/75 p-4 backdrop-blur-sm sm:p-6"
      onClick={onClose}
    >
      <div className="mx-auto my-6 max-w-4xl">
        <div
          className="overflow-hidden rounded-2xl border border-slate-700/80 bg-[#0b1116] shadow-2xl"
          onClick={(event) => event.stopPropagation()}
        >
          <div className="flex items-start justify-between gap-4 border-b border-slate-800 px-5 py-4 sm:px-6">
            <div>
              <div className="flex items-center gap-2">
                <h2 id="all-platforms-title" className="text-lg font-bold text-white sm:text-xl">
                  All Platforms &amp; Source ({version})
                </h2>
                <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
                  {allAssets.length} Verified Binaries
                </span>
              </div>
              <p className="mt-1 text-xs text-slate-400 sm:text-sm">
                Direct release artifacts hosted on GitHub Releases with SHA-256 checksums for local verification.
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close all platforms modal"
              className="rounded-lg border border-slate-800 bg-slate-900 p-2 text-slate-400 transition-colors hover:border-slate-700 hover:text-white"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="space-y-6 p-5 sm:p-6">
            {GROUPS.map((platform) => {
              const assets = allAssets.filter((item) => item.platform === platform);
              return (
                <div key={platform}>
                  <div className="mb-2.5 flex items-center justify-between">
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-400">
                      {PLATFORM_LABELS[platform]}
                    </h3>
                    {platform === 'macos' && (
                      <span className="text-[11px] text-amber-300/90">Apple Silicon (aarch64) only in {version}</span>
                    )}
                  </div>

                  <div className="divide-y divide-slate-800/80 overflow-hidden rounded-xl border border-slate-800 bg-[#070b11]">
                    {assets.map((asset) => (
                      <div
                        key={asset.id}
                        className="flex flex-col gap-3 p-3.5 sm:flex-row sm:items-center sm:justify-between"
                      >
                        <div className="min-w-0 flex-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-white">{asset.label}</span>
                            <span className="rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-slate-300">
                              {asset.sizeLabel}
                            </span>
                            {asset.isPrimary && (
                              <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-300">
                                Recommended
                              </span>
                            )}
                          </div>
                          <div className="mt-1 font-mono text-xs text-slate-400">{asset.filename}</div>
                          <div className="mt-1.5 flex flex-wrap items-center gap-2">
                            <span className="inline-flex items-center gap-1 text-[11px] text-slate-500">
                              <ShieldCheck className="h-3.5 w-3.5 text-emerald-500/80" />
                              SHA-256:
                            </span>
                            <code className="break-all font-mono text-[11px] text-slate-300">{asset.sha256}</code>
                            <button
                              type="button"
                              onClick={() => handleCopySha(asset.id, asset.sha256)}
                              className="inline-flex items-center gap-1 rounded border border-slate-700 bg-slate-800/80 px-2 py-0.5 text-[11px] font-medium text-slate-200 transition-colors hover:bg-slate-700"
                            >
                              {copiedHashId === asset.id ? (
                                <Check className="h-3 w-3 text-emerald-400" />
                              ) : (
                                <Copy className="h-3 w-3" />
                              )}
                              {copiedHashId === asset.id ? 'Copied' : 'Copy'}
                            </button>
                          </div>
                        </div>

                        <a
                          href={asset.url}
                          className="inline-flex shrink-0 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-2 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Download
                        </a>
                      </div>
                    ))}
                  </div>
                </div>
              );
            })}

            {/* Source Code & Checksum Verification Tip */}
            <div className="grid gap-4 rounded-xl border border-slate-800 bg-[#070b11] p-4 sm:grid-cols-2">
              <div>
                <h3 className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-wider text-slate-300">
                  <FileCode2 className="h-4 w-4 text-cyan-400" />
                  Source Code ({version})
                </h3>
                <div className="mt-2.5 flex flex-wrap gap-2">
                  <a
                    href={sourceZipUrl}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500"
                  >
                    <Download className="h-3.5 w-3.5 text-cyan-400" />
                    Source (.zip)
                  </a>
                  <a
                    href={sourceTarUrl}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-1.5 text-xs font-semibold text-slate-200 hover:border-slate-500"
                  >
                    <Download className="h-3.5 w-3.5 text-cyan-400" />
                    Source (.tar.gz)
                  </a>
                  <a
                    href={stats.releaseUrl || GITHUB_LATEST_RELEASE_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 rounded-lg border border-slate-800 bg-slate-950 px-3 py-1.5 text-xs font-medium text-slate-300 hover:text-white"
                  >
                    Release Notes
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold text-white">Verify Checksum Locally</div>
                <p className="mt-1 text-xs text-slate-400">
                  Windows: <code className="font-mono text-[11px] text-slate-300">Get-FileHash &lt;file&gt;</code>
                  <br />
                  macOS/Linux:{' '}
                  <code className="font-mono text-[11px] text-slate-300">shasum -a 256 / sha256sum &lt;file&gt;</code>
                </p>
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
