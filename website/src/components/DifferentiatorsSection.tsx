import { Activity, Clock, Globe, ShieldCheck, Smartphone, Sparkles } from 'lucide-react';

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
    tag: '49 MCP Tools + OpenRouter',
    title: 'Free AI Technician & Crash Triage',
    description:
      '1-click OpenRouter OAuth (works with :free models or local Ollama) backed by SHA-256 single-use approval gates—plus automatic AI crash log diagnosis with a 1-click Disable Mod & Restart fix.',
    highlights: ['Auto-diagnoses latest.log & crash reports', 'Diff previews before writing files', 'Single-use UUID approval gates'],
  },
  {
    icon: Smartphone,
    accent: 'text-indigo-400 border-indigo-500/30 bg-indigo-500/10',
    tag: 'GeyserMC + Floodgate',
    title: '1-Click Java + Bedrock Crossplay',
    description:
      'Enable GeyserMC and Floodgate with a single switch across Paper, Purpur, Velocity, BungeeCord, Fabric, and NeoForge so Xbox, PlayStation, Switch, iOS, and Android players join seamlessly.',
    highlights: ['SHA-256 verified official builds', 'Enable right at server creation', 'Automatic .jar toggle & updates'],
  },
  {
    icon: Activity,
    accent: 'text-sky-400 border-sky-500/30 bg-sky-500/10',
    tag: 'Auto-Sleep + Live Graphs',
    title: 'Wake-on-Join & Real-Time Telemetry',
    description:
      'Stop wasting RAM when empty: Auto-Sleep frees the JVM and answers server pings with a custom sleeping MOTD—waking Java the instant a player joins—while streaming live RAM, CPU, and TPS/MSPT graphs.',
    highlights: ['VarInt ping & wake proxy', '1.5s Tauri Channel sparklines', 'Console TPS / overload parsing'],
  },
  {
    icon: Clock,
    accent: 'text-amber-400 border-amber-500/30 bg-amber-500/10',
    tag: 'Watchdog + Cron + Retention',
    title: 'Self-Healing Automation & Pruning',
    description:
      'Protected by a 3-in-60s Crash Loop Guard, multi-step cron task chains (Broadcast -> Delay -> Save -> Stop -> Backup -> Start), and automatic SSD snapshot retention pruning by count or age.',
    highlights: ['Multi-step SQLite cron chains', 'Zero-SSD-bloat backup pruning', 'Auto-Start proxies & backends'],
  },
  {
    icon: ShieldCheck,
    accent: 'text-purple-400 border-purple-500/30 bg-purple-500/10',
    tag: 'LAN Web + Stacks + Daemon',
    title: 'LAN Web Panel, Stacks & System Tray',
    description:
      'Manage Velocity/BungeeCord + backend stacks with shared memory budgets, monitor from your phone over the optional Axum LAN Web Dashboard (JWT + RBAC), and keep servers alive minimized in the system tray.',
    highlights: ['Viewer / Operator / Admin RBAC', 'Launch minimized at OS login', 'Built in Rust + Tauri v2'],
  },
];

const SUPPORTED_ENGINES = [
  'Paper',
  'Purpur',
  'Velocity',
  'BungeeCord',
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

        <div className="mt-8 grid gap-5 md:grid-cols-2 lg:grid-cols-3">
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
            9 Supported Engines &amp; Proxies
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
