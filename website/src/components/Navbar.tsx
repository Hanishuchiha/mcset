import { useState } from 'react';
import { Download, Github, Menu, Star, X } from 'lucide-react';
import { APP_VERSION, GITHUB_REPO_URL, LiveRepoStats } from '../config/releases';

interface NavbarProps {
  stats: LiveRepoStats;
  onOpenAllPlatforms: () => void;
}

const NAV_LINKS = [
  { href: '#features', label: 'Why MCSet' },
  { href: '#preview', label: 'Live Preview & Prompt' },
  { href: '#install-guide', label: 'Install Guide' },
];

export function Navbar({ stats, onOpenAllPlatforms }: NavbarProps) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const version = stats.latestVersion || APP_VERSION;

  return (
    <header className="sticky top-0 z-40 border-b border-slate-800/70 bg-[#030712]/85 backdrop-blur-md">
      <div className="mx-auto flex max-w-6xl items-center justify-between gap-4 px-4 py-3 sm:px-6">
        <a href="#top" className="flex items-center gap-2.5 rounded-lg focus-visible:outline-none">
          <img
            src="./icon.png"
            alt="MCSet Logo"
            width={32}
            height={32}
            className="h-8 w-8 rounded-lg border border-slate-700/80 object-cover"
          />
          <div className="flex items-center gap-2">
            <span className="text-lg font-bold tracking-tight text-white">MCSet</span>
            <span className="rounded-full border border-emerald-500/40 bg-emerald-500/15 px-2 py-0.5 font-mono text-[11px] font-semibold text-emerald-300">
              {version}
            </span>
          </div>
        </a>

        <nav className="hidden items-center gap-6 md:flex" aria-label="Primary navigation">
          {NAV_LINKS.map((item) => (
            <a
              key={item.href}
              href={item.href}
              className="text-sm font-medium text-slate-300 transition-colors hover:text-emerald-400"
            >
              {item.label}
            </a>
          ))}
        </nav>

        <div className="hidden items-center gap-2.5 md:flex">
          <a
            href={GITHUB_REPO_URL}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 rounded-lg border border-slate-700/80 bg-slate-900/80 px-3 py-1.5 text-xs font-medium text-slate-200 transition-colors hover:border-slate-500 hover:bg-slate-800"
          >
            <Github className="h-3.5 w-3.5 text-slate-300" />
            <span>GitHub</span>
            {stats.stars !== null && stats.stars > 0 && (
              <span className="ml-0.5 inline-flex items-center gap-1 rounded bg-slate-800 px-1.5 py-0.5 font-mono text-[11px] text-amber-300">
                <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                {stats.stars.toLocaleString()}
              </span>
            )}
          </a>
          <button
            type="button"
            onClick={onOpenAllPlatforms}
            className="inline-flex items-center gap-1.5 rounded-lg bg-emerald-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 transition-colors hover:bg-emerald-400"
          >
            <Download className="h-3.5 w-3.5" />
            All Platforms
          </button>
        </div>

        <button
          type="button"
          onClick={() => setMobileOpen((prev) => !prev)}
          aria-expanded={mobileOpen}
          aria-label="Toggle navigation menu"
          className="inline-flex items-center justify-center rounded-lg border border-slate-800 bg-slate-900/80 p-2 text-slate-300 hover:border-slate-700 hover:text-white md:hidden"
        >
          {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
        </button>
      </div>

      {mobileOpen && (
        <div className="border-t border-slate-800/80 bg-[#070d18] px-4 py-4 md:hidden">
          <div className="flex flex-col gap-3">
            {NAV_LINKS.map((item) => (
              <a
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className="rounded-lg px-2 py-1.5 text-sm font-medium text-slate-200 hover:bg-slate-800/70"
              >
                {item.label}
              </a>
            ))}
            <div className="mt-1 flex flex-wrap gap-2 border-t border-slate-800/80 pt-3">
              <a
                href={GITHUB_REPO_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg border border-slate-700 bg-slate-900 px-3 py-2 text-xs font-medium text-slate-200"
              >
                <Github className="h-4 w-4" />
                GitHub
              </a>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  onOpenAllPlatforms();
                }}
                className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-emerald-500 px-3 py-2 text-xs font-semibold text-slate-950"
              >
                <Download className="h-4 w-4" />
                All Platforms
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
