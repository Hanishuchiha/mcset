import { Cpu, Globe, Package, Sparkles } from 'lucide-react';

const DIFFERENTIATORS = [
  {
    icon: Globe,
    accent: 'text-emerald-400 border-emerald-500/30 bg-emerald-500/10',
    tag: 'Portal v2.8.0 Tunnel',
    title: 'Zero Port Forwarding',
    description:
      'Friends join via a verified public raw-TCP endpoint (such as *.dps0340.win, gosunuts.xyz, or s-h.day relay nodes) without touching router settings or exposing your home IP.',
    highlights: ['Embedded SHA-256 binary verification', '1-click public tunnel toggle', 'Zero router UPnP setup'],
  },
  {
    icon: Sparkles,
    accent: 'text-cyan-400 border-cyan-500/30 bg-cyan-500/10',
    tag: '39 MCP Tools + OpenRouter',
    title: 'Free AI Technician with Guardrails',
    description:
      '1-click OpenRouter OAuth login (works with :free models like gemma-4-31b-it:free or local Ollama) backed by cryptographic SHA-256 single-use approval modals before any destructive file or console edit.',
    highlights: ['Inspects live logs, mods & configs', 'Diff previews before writing files', 'Single-use UUID approval gates'],
  },
  {
    icon: Package,
    accent: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
    tag: 'Modrinth + Eclipse Temurin',
    title: '1-Click Modpacks & Smart Java Auto-Fix',
    description:
      'Install plugins or drop any Modrinth .mrpack file — MCSet automatically filters client-only mods and silently provisions isolated Eclipse Temurin Java 8, 17, or 21 via Adoptium.',
    highlights: ['Client-side mod exclusion built in', 'No global PATH pollution', 'Direct Modrinth search & install'],
  },
  {
    icon: Cpu,
    accent: 'text-purple-400 border-purple-500/30 bg-purple-500/10',
    tag: 'Rust + Tauri v2',
    title: 'Native Speed, Low RAM Overhead',
    description:
      'Built natively in Rust + Tauri v2 (~19.7 MB portable executable, ~4.8 MB installer) so all your RAM stays dedicated to the Minecraft JVM — complete with 1-click Aikar’s flags and visual server.properties diffs.',
    highlights: ['Zero heavy Electron browser tax', '1-click Aikar G1GC JVM tuning', 'Snapshot backups & world controls'],
  },
];

const SUPPORTED_ENGINES = [
  'Paper',
  'Purpur',
  'Fabric',
  'NeoForge',
  'Forge',
  'Quilt',
  'Vanilla',
];

export function DifferentiatorsSection() {
  return (
    <section id="features" className="border-b border-slate-800/70 py-14 sm:py-20">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="max-w-2xl">
          <p className="font-mono text-xs font-semibold uppercase tracking-wider text-emerald-400">
            Engineered for Real Hosts
          </p>
          <h2 className="mt-2 text-2xl font-bold tracking-tight text-white sm:text-3xl">
            Everything Expensive Game Panels Charge For — Running Locally on Your Hardware.
          </h2>
          <p className="mt-3 text-sm leading-relaxed text-slate-400 sm:text-base">
            No artificial slot caps, no monthly subscriptions, and no clunky Java installer errors.
          </p>
        </div>

        <div className="mt-8 grid gap-5 md:grid-cols-2">
          {DIFFERENTIATORS.map((card) => {
            const Icon = card.icon;
            return (
              <article
                key={card.title}
                className="surface-card flex flex-col justify-between rounded-2xl p-5 transition-colors hover:border-slate-600/80 sm:p-6"
              >
                <div>
                  <div className="flex items-center justify-between gap-3">
                    <div className={`inline-flex h-10 w-10 items-center justify-center rounded-xl border ${card.accent}`}>
                      <Icon className="h-5 w-5" />
                    </div>
                    <span className="rounded-full border border-slate-800 bg-slate-900/90 px-2.5 py-1 font-mono text-[11px] font-medium text-slate-300">
                      {card.tag}
                    </span>
                  </div>

                  <h3 className="mt-4 text-lg font-bold text-white">{card.title}</h3>
                  <p className="mt-2 text-sm leading-relaxed text-slate-300">{card.description}</p>
                </div>

                <ul className="mt-4 flex flex-wrap gap-2 border-t border-slate-800/80 pt-4">
                  {card.highlights.map((item) => (
                    <li
                      key={item}
                      className="rounded-lg bg-slate-900/90 px-2.5 py-1 text-xs font-medium text-slate-300 ring-1 ring-inset ring-slate-800"
                    >
                      {item}
                    </li>
                  ))}
                </ul>
              </article>
            );
          })}
        </div>

        {/* Supported Engines Strip */}
        <div className="mt-8 flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-slate-800/80 bg-[#070b12] px-5 py-4">
          <div className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            7 Supported Server Engines
          </div>
          <div className="flex flex-wrap gap-2">
            {SUPPORTED_ENGINES.map((engine) => (
              <span
                key={engine}
                className="rounded-lg border border-slate-800 bg-slate-900/90 px-3 py-1 font-mono text-xs font-semibold text-slate-200"
              >
                {engine}
              </span>
            ))}
          </div>
        </div>
      </div>
    </section>
  );
}
