import { useState } from 'react';
import {
  Check,
  Copy,
  HardDrive,
  Package,
  ShieldCheck,
  Sparkles,
  Terminal,
  Users,
} from 'lucide-react';
import { RECOMMENDED_PROMPT, copyToClipboard } from '../config/releases';

interface ScreenshotTab {
  id: string;
  label: string;
  title: string;
  caption: string;
  image: string;
  icon: typeof Terminal;
}

const TABS: ScreenshotTab[] = [
  {
    id: 'console',
    label: 'Console & Portal',
    title: 'Live Server Console + 1-Click Public Tunnel',
    caption: 'Monitor server TPS/logs, copy local IP addresses, or spin up an encrypted Portal raw TCP tunnel.',
    image: './screenshots/console.png',
    icon: Terminal,
  },
  {
    id: 'plugins',
    label: 'Modrinth Plugins',
    title: 'Instant Modrinth Marketplace Browser',
    caption: 'Filter and install compatible Bukkit/Paper plugins or Fabric/NeoForge mods without manual JAR hunting.',
    image: './screenshots/plugins.png',
    icon: Package,
  },
  {
    id: 'players',
    label: 'Players & Access',
    title: 'Whitelist, Operators & Ban Control',
    caption: 'Manage online players, toggle whitelist mode, assign OP permissions, or audit player access cleanly.',
    image: './screenshots/players.png',
    icon: Users,
  },
  {
    id: 'backups',
    label: 'Backups',
    title: 'Pre-Update Compressed Snapshots',
    caption: 'Create instant ZIP snapshots of worlds, configs, and plugins before upgrading server versions or mods.',
    image: './screenshots/backups.png',
    icon: HardDrive,
  },
];

const TRACE_STEPS = [
  {
    badge: 'MCP READ',
    color: 'text-cyan-300 bg-cyan-500/15 border-cyan-500/30',
    text: 'Reads latest.log, spark profiling output & active server.properties',
  },
  {
    badge: 'SHA-256 GATE',
    color: 'text-amber-300 bg-amber-500/15 border-amber-500/30',
    text: "Requests 1-click user approval to apply Aikar's G1GC JVM startup flags",
  },
  {
    badge: 'MODRINTH API',
    color: 'text-emerald-300 bg-emerald-500/15 border-emerald-500/30',
    text: 'Resolves & installs compatible VeinMiner JAR into plugins/',
  },
  {
    badge: 'PORTAL v2.8.0',
    color: 'text-purple-300 bg-purple-500/15 border-purple-500/30',
    text: 'Opens raw TCP tunnel and outputs shareable multiplayer address',
  },
];

export function InteractiveShowcase() {
  const [activeTabId, setActiveTabId] = useState<string>('plugins');
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const activeTab = TABS.find((t) => t.id === activeTabId) ?? TABS[0];

  async function handleCopyPrompt() {
    const ok = await copyToClipboard(RECOMMENDED_PROMPT);
    if (ok) {
      setCopiedPrompt(true);
      window.setTimeout(() => setCopiedPrompt(false), 2200);
    }
  }

  return (
    <section id="preview" className="border-b border-slate-800/70 py-14 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="grid items-start gap-8 lg:grid-cols-12">
          {/* Interactive App Gallery */}
          <div className="min-w-0 lg:col-span-7">
            <p className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
              Inside MCSet
            </p>
            <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
              Built for Zero-Friction Daily Server Admin
            </h2>

            <div className="mt-5 flex flex-wrap gap-2" role="tablist" aria-label="MCSet feature screenshots">
              {TABS.map((tab) => {
                const Icon = tab.icon;
                const active = tab.id === activeTab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setActiveTabId(tab.id)}
                    className={`inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold transition-colors ${
                      active
                        ? 'bg-emerald-500 text-slate-950'
                        : 'border border-slate-800 bg-slate-900/90 text-slate-300 hover:border-slate-700 hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {tab.label}
                  </button>
                );
              })}
            </div>

            <div className="surface-card mt-4 overflow-hidden rounded-2xl">
              <img
                src={activeTab.image}
                alt={activeTab.title}
                width={1024}
                height={602}
                loading="lazy"
                className="w-full object-cover"
              />
              <div className="border-t border-slate-800/80 bg-[#070b12] px-4 py-3">
                <div className="text-sm font-bold text-white">{activeTab.title}</div>
                <p className="mt-0.5 text-xs text-slate-400">{activeTab.caption}</p>
              </div>
            </div>
          </div>

          {/* Try This Prompt in MCSet Interactive Card */}
          <div className="min-w-0 lg:col-span-5 lg:pt-12">
            <div className="surface-card overflow-hidden rounded-2xl border-emerald-500/30">
              <div className="flex items-center justify-between gap-2 border-b border-slate-800 bg-[#070b12] px-4 py-3">
                <span className="inline-flex items-center gap-2 text-xs font-bold uppercase tracking-wider text-cyan-300">
                  <Sparkles className="h-4 w-4 text-emerald-400" />
                  Try This Prompt in MCSet
                </span>
                <span className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-0.5 font-mono text-[10px] font-semibold text-emerald-300">
                  <ShieldCheck className="h-3 w-3" />
                  MCP Guarded
                </span>
              </div>

              <div className="p-5">
                <p className="text-xs leading-relaxed text-slate-400">
                  Connect free OpenRouter (OAuth 1-click) or local Ollama inside MCSet&apos;s AI Technician and paste:
                </p>

                <div className="mt-3 rounded-xl border border-slate-700/80 bg-[#050910] p-4">
                  <blockquote className="font-mono text-sm leading-relaxed text-emerald-200">
                    &ldquo;{RECOMMENDED_PROMPT}&rdquo;
                  </blockquote>

                  <button
                    type="button"
                    onClick={handleCopyPrompt}
                    className="mt-3.5 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-emerald-500 px-4 py-2.5 text-xs font-bold text-slate-950 transition-colors hover:bg-emerald-400"
                  >
                    {copiedPrompt ? <Check className="h-4 w-4" /> : <Copy className="h-4 w-4" />}
                    {copiedPrompt ? 'Prompt Copied to Clipboard!' : 'Copy Prompt'}
                  </button>
                </div>

                <div className="mt-5">
                  <div className="mb-2.5 font-mono text-[11px] font-semibold uppercase tracking-wider text-slate-400">
                    What Happens Under the Hood
                  </div>
                  <div className="space-y-2.5">
                    {TRACE_STEPS.map((step) => (
                      <div
                        key={step.badge}
                        className="flex items-start gap-2.5 rounded-lg border border-slate-800/90 bg-slate-900/60 p-2.5"
                      >
                        <span
                          className={`mt-0.5 shrink-0 rounded border px-1.5 py-0.5 font-mono text-[10px] font-bold ${step.color}`}
                        >
                          {step.badge}
                        </span>
                        <span className="text-xs leading-snug text-slate-300">{step.text}</span>
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
