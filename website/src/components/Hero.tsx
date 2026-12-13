import { useState } from 'react';
import {
  Check,
  ChevronDown,
  Copy,
  Download,
  ExternalLink,
  Layers,
  Mail,
  MessageCircle,
  ShieldCheck,
  Smartphone,
  Terminal,
} from 'lucide-react';
import {
  APP_VERSION,
  GITHUB_RELEASE_TAG_URL,
  LiveRepoStats,
  PLATFORM_LABELS,
  PlatformId,
  SITE_URL,
  VisitorEnvironment,
  copyToClipboard,
  getPlatformAssets,
} from '../config/releases';

interface HeroProps {
  env: VisitorEnvironment;
  stats: LiveRepoStats;
  onOpenAllPlatforms: () => void;
}

const PLATFORMS: PlatformId[] = ['windows', 'macos', 'linux'];

export function Hero({ env, stats, onOpenAllPlatforms }: HeroProps) {
  const [selectedOs, setSelectedOs] = useState<PlatformId>(env.desktopOs);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [copiedKey, setCopiedKey] = useState<'link' | 'xattr' | null>(null);

  const version = stats.latestVersion || APP_VERSION;
  const releaseUrl = stats.releaseUrl || GITHUB_RELEASE_TAG_URL;
  const { primary, secondary } = getPlatformAssets(selectedOs, stats.assets ?? undefined);

  const shareText = `Download MCSet on PC — Free local Minecraft server manager with zero port forwarding & AI Technician: ${SITE_URL}`;
  const whatsappUrl = `https://wa.me/?text=${encodeURIComponent(shareText)}`;
  const emailUrl = `mailto:?subject=${encodeURIComponent(
    `MCSet (${version}) — Download link for my PC`
  )}&body=${encodeURIComponent(
    `Open this link on your Windows, Mac, or Linux PC to download MCSet:\n${SITE_URL}\n\nIncludes Portal tunneling (zero port forwarding), 1-click Modrinth modpacks, and free OpenRouter AI Technician.`
  )}`;

  async function handleCopy(kind: 'link' | 'xattr', value: string) {
    const ok = await copyToClipboard(value);
    if (ok) {
      setCopiedKey(kind);
      window.setTimeout(() => setCopiedKey((cur) => (cur === kind ? null : cur)), 2200);
    }
  }

  return (
    <section id="top" className="relative overflow-hidden border-b border-slate-800/70 pt-10 pb-14 sm:pt-14 sm:pb-20">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-24 left-1/2 h-80 w-[44rem] -translate-x-1/2 rounded-full bg-emerald-500/12 blur-[110px]"
      />

      <div className="relative mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid items-center gap-10 lg:grid-cols-12 lg:gap-12">
          <div className="min-w-0 lg:col-span-7">
            {/* Proof Badges */}
            <div className="mb-5 flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 rounded-full border border-emerald-500/40 bg-emerald-500/10 px-3 py-1 font-mono text-xs font-semibold text-emerald-300">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {version} Release
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1 text-xs font-medium text-slate-300">
                PolyForm Noncommercial
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-full border border-slate-700/80 bg-slate-900/80 px-3 py-1 text-xs font-medium text-slate-300">
                Rust + Tauri v2
              </span>
              {stats.totalDownloads !== null && stats.totalDownloads > 0 && (
                <span className="inline-flex items-center gap-1.5 rounded-full border border-cyan-500/35 bg-cyan-500/10 px-3 py-1 font-mono text-xs font-semibold text-cyan-300">
                  <Download className="h-3 w-3" />
                  {stats.totalDownloads.toLocaleString()} GitHub downloads
                </span>
              )}
            </div>

            <h1 className="text-3xl font-extrabold tracking-tight text-white sm:text-5xl sm:leading-[1.08]">
              Stop Paying Monthly Fees to Host a{' '}
              <span className="bg-gradient-to-r from-emerald-400 via-teal-300 to-cyan-400 bg-clip-text text-transparent">
                Minecraft Server.
              </span>
            </h1>

            <p className="mt-4 max-w-2xl text-base leading-relaxed text-slate-300 sm:text-lg">
              Run <strong className="font-semibold text-white">Paper, Purpur, Fabric, NeoForge &amp; Velocity</strong> locally
              on your PC with <span className="text-emerald-300">Portal tunneling</span>,{' '}
              <strong className="font-semibold text-white">1-click Bedrock crossplay</strong>,{' '}
              <strong className="font-semibold text-white">Auto-Sleep Wake-on-Join</strong>, and a free{' '}
              <span className="text-cyan-300">49-tool AI Technician</span>.
            </p>

            {/* Mobile Save/Send-to-PC Card: shown prominently on mobile devices & compact mobile screens */}
            <div
              className={`${
                env.isMobile ? 'block' : 'block sm:hidden'
              } mt-6 rounded-2xl border border-emerald-500/35 bg-gradient-to-br from-emerald-950/60 via-slate-900/90 to-slate-900/90 p-4 shadow-lg`}
            >
              <div className="flex items-start gap-3">
                <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-emerald-500/20 text-emerald-300">
                  <Smartphone className="h-5 w-5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h2 className="text-sm font-bold text-white">
                    On your phone? Send this download link to your PC
                  </h2>
                  <p className="mt-0.5 text-xs text-slate-300">
                    MCSet is a desktop app for Windows, Mac &amp; Linux. Bookmark or message the link to install it when you sit down at your computer.
                  </p>
                </div>
              </div>

              <div className="mt-3.5 grid grid-cols-1 gap-2 sm:grid-cols-3">
                <button
                  type="button"
                  onClick={() => handleCopy('link', SITE_URL)}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-500 px-3 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                >
                  {copiedKey === 'link' ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                  {copiedKey === 'link' ? 'Copied Link!' : 'Copy Link'}
                </button>
                <a
                  href={whatsappUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-emerald-500/40 bg-emerald-500/15 px-3 py-2.5 text-xs font-semibold text-emerald-200 transition-colors hover:bg-emerald-500/25"
                >
                  <MessageCircle className="h-4 w-4" />
                  WhatsApp Self-Share
                </a>
                <a
                  href={emailUrl}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-700 bg-slate-800/80 px-3 py-2.5 text-xs font-semibold text-slate-100 transition-colors hover:bg-slate-800"
                >
                  <Mail className="h-4 w-4" />
                  Email to Myself
                </a>
              </div>
            </div>

            {/* OS Selector & Download Funnel */}
            <div className="mt-6 rounded-2xl border border-slate-800/90 bg-[#0b1116]/95 p-4 sm:p-5">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800/80 pb-3.5">
                <div role="tablist" aria-label="Operating system selector" className="flex flex-wrap gap-1.5">
                  {PLATFORMS.map((platform) => {
                    const active = selectedOs === platform;
                    return (
                      <button
                        key={platform}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setSelectedOs(platform)}
                        className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition-colors ${
                          active
                            ? 'bg-emerald-500/20 text-emerald-300 ring-1 ring-inset ring-emerald-500/50'
                            : 'text-slate-400 hover:bg-slate-800/80 hover:text-slate-200'
                        }`}
                      >
                        {PLATFORM_LABELS[platform]}
                      </button>
                    );
                  })}
                </div>
                <span className="font-mono text-[11px] text-slate-400">{primary.archNote}</span>
              </div>

              <div className="mt-4 flex flex-col gap-3 sm:flex-row sm:items-stretch">
                <a
                  href={primary.url}
                  className="inline-flex flex-1 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-4 py-3.5 text-center text-sm font-bold text-slate-950 shadow-glow-emerald transition-all hover:bg-emerald-400 sm:text-[15px]"
                >
                  <Download className="h-5 w-5 shrink-0" />
                  <span>{primary.ctaLabel}</span>
                  <span className="shrink-0 whitespace-nowrap rounded-md bg-slate-950/15 px-2 py-0.5 font-mono text-xs font-semibold">
                    {primary.sizeLabel}
                  </span>
                </a>

                <button
                  type="button"
                  onClick={onOpenAllPlatforms}
                  className="inline-flex shrink-0 items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-slate-700/90 bg-slate-900/90 px-4 py-3 text-xs font-semibold text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800"
                >
                  <Layers className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>All Platforms &amp; Source ({version})</span>
                </button>
              </div>

              {/* Secondary direct format links */}
              <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-xs text-slate-400">
                <span className="font-medium text-slate-500">Other formats:</span>
                {secondary.map((asset) => (
                  <a
                    key={asset.id}
                    href={asset.url}
                    className="inline-flex items-center gap-1 font-medium text-emerald-300/90 underline decoration-emerald-500/40 underline-offset-4 transition-colors hover:text-emerald-200"
                  >
                    <span>{asset.shortLabel}</span>
                    <span className="font-mono text-[11px] text-slate-400">({asset.sizeLabel})</span>
                  </a>
                ))}
                {selectedOs === 'macos' && (
                  <span className="text-[11px] text-amber-300/90">
                    Apple Silicon (M1–M4) only in {version}
                  </span>
                )}
              </div>
            </div>

            {/* Collapsible First-Time Install Guide (SmartScreen & Gatekeeper) */}
            <div id="install-guide" className="mt-4 rounded-xl border border-slate-800/80 bg-slate-900/50">
              <button
                type="button"
                aria-expanded={installGuideOpen}
                onClick={() => setInstallGuideOpen((prev) => !prev)}
                className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left text-xs font-semibold text-slate-200 transition-colors hover:text-white sm:text-sm"
              >
                <span className="inline-flex items-center gap-2">
                  <ShieldCheck className="h-4 w-4 shrink-0 text-emerald-400" />
                  <span>First-Time Install Guide (Windows SmartScreen &amp; macOS Gatekeeper)</span>
                </span>
                <ChevronDown
                  className={`h-4 w-4 shrink-0 text-slate-400 transition-transform ${
                    installGuideOpen ? 'rotate-180' : ''
                  }`}
                />
              </button>

              {installGuideOpen && (
                <div className="grid gap-3 border-t border-slate-800/80 px-4 py-3.5 text-xs leading-relaxed text-slate-300 sm:grid-cols-2">
                  <div className="rounded-lg border border-slate-800 bg-[#070c14] p-3">
                    <div className="font-semibold text-white">Windows SmartScreen</div>
                    <p className="mt-1 text-slate-300">
                      Because {version} is an unsigned indie release, Windows may show{' '}
                      <em className="text-slate-100">&ldquo;Windows protected your PC&rdquo;</em>. Click{' '}
                      <strong className="text-emerald-300">More info &rarr; Run anyway</strong>, or verify the SHA-256
                      hash via PowerShell or{' '}
                      <a
                        href={releaseUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-0.5 text-emerald-400 underline underline-offset-2"
                      >
                        GitHub Releases
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      .
                    </p>
                  </div>

                  <div className="rounded-lg border border-slate-800 bg-[#070c14] p-3">
                    <div className="font-semibold text-white">macOS Gatekeeper</div>
                    <p className="mt-1 text-slate-300">
                      If macOS says the app can&apos;t be opened, right-click{' '}
                      <code className="rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-emerald-300">
                        MCSet.app
                      </code>{' '}
                      &rarr; <strong className="text-emerald-300">Open</strong>, or run:
                    </p>
                    <div className="mt-2 flex flex-wrap items-center justify-between gap-2 rounded-md border border-slate-800 bg-slate-950 px-2.5 py-1.5">
                      <code className="break-all font-mono text-[11px] text-cyan-300">
                        xattr -cr /Applications/MCSet.app
                      </code>
                      <button
                        type="button"
                        onClick={() => handleCopy('xattr', 'xattr -cr /Applications/MCSet.app')}
                        className="inline-flex shrink-0 items-center gap-1 rounded bg-slate-800 px-2 py-0.5 text-[11px] font-medium text-slate-200 hover:bg-slate-700"
                      >
                        {copiedKey === 'xattr' ? (
                          <Check className="h-3 w-3 text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        {copiedKey === 'xattr' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </div>

          {/* Right Column: Clean App Visual */}
          <div className="min-w-0 lg:col-span-5">
            <div className="surface-card overflow-hidden rounded-2xl">
              <div className="flex items-center justify-between border-b border-slate-800/80 bg-[#070b12] px-4 py-2.5">
                <div className="flex items-center gap-1.5">
                  <span className="h-2.5 w-2.5 rounded-full bg-red-500/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-amber-400/80" />
                  <span className="h-2.5 w-2.5 rounded-full bg-emerald-500/80" />
                </div>
                <span className="inline-flex items-center gap-1.5 font-mono text-[11px] text-slate-400">
                  <Terminal className="h-3 w-3 text-emerald-400" />
                  MCSet Console &amp; Portal Tunnel
                </span>
                <span className="rounded bg-emerald-500/15 px-1.5 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  ~20 MB
                </span>
              </div>

              <img
                src="./screenshots/console.png"
                alt="MCSet desktop application showing Paper server console logs and one-click Portal zero-port-forwarding tunnel"
                width={1024}
                height={602}
                loading="eager"
                className="w-full object-cover"
              />

              <div className="grid grid-cols-3 divide-x divide-slate-800/80 border-t border-slate-800/80 bg-[#070b12] text-center">
                <div className="px-2 py-2.5">
                  <div className="font-mono text-xs font-bold text-white">7 Engines</div>
                  <div className="text-[11px] text-slate-400">Paper to Vanilla</div>
                </div>
                <div className="px-2 py-2.5">
                  <div className="font-mono text-xs font-bold text-emerald-300">0 Port Fwd</div>
                  <div className="text-[11px] text-slate-400">Portal v2.8.0</div>
                </div>
                <div className="px-2 py-2.5">
                  <div className="font-mono text-xs font-bold text-cyan-300">39 Tools</div>
                  <div className="text-[11px] text-slate-400">MCP AI Guard</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
