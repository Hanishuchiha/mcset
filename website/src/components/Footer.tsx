import { Download, ExternalLink, Github, Shield } from 'lucide-react';
import {
  APP_VERSION,
  GITHUB_ISSUES_URL,
  GITHUB_RELEASE_TAG_URL,
  GITHUB_REPO_URL,
  LiveRepoStats,
} from '../config/releases';

interface FooterProps {
  stats: LiveRepoStats;
  onOpenAllPlatforms: () => void;
}

export function Footer({ stats, onOpenAllPlatforms }: FooterProps) {
  const version = stats.latestVersion || APP_VERSION;
  const releaseUrl = stats.releaseUrl || GITHUB_RELEASE_TAG_URL;
  return (
    <footer className="bg-[#030712] py-10">
      <div className="mx-auto max-w-6xl px-4 sm:px-6">
        <div className="flex flex-col justify-between gap-6 border-b border-slate-800/80 pb-8 sm:flex-row sm:items-center">
          <div className="flex items-center gap-3">
            <img
              src="./icon.png"
              alt="MCSet icon"
              width={32}
              height={32}
              className="h-8 w-8 rounded-lg border border-slate-700/80"
            />
            <div>
              <div className="text-sm font-bold text-white">MCSet {version}</div>
              <div className="text-xs text-slate-400">
                Free Local Minecraft Server Hosting • Java + Bedrock Crossplay • 49 MCP Tools • Rust + Tauri v2
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-4 text-xs font-medium text-slate-300">
            <button
              type="button"
              onClick={onOpenAllPlatforms}
              className="inline-flex items-center gap-1.5 text-emerald-400 transition-colors hover:text-emerald-300"
            >
              <Download className="h-3.5 w-3.5" />
              All Platforms &amp; SHA-256
            </button>
            <a
              href={GITHUB_REPO_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 transition-colors hover:text-white"
            >
              <Github className="h-3.5 w-3.5" />
              GitHub Repository
            </a>
            <a
              href={releaseUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 transition-colors hover:text-white"
            >
              Release Notes
              <ExternalLink className="h-3 w-3" />
            </a>
            <a
              href={GITHUB_ISSUES_URL}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1 transition-colors hover:text-white"
            >
              Report Issue
              <ExternalLink className="h-3 w-3" />
            </a>
          </div>
        </div>

        <div className="mt-6 flex flex-col justify-between gap-3 text-xs text-slate-500 sm:flex-row sm:items-center">
          <p className="inline-flex items-center gap-1.5">
            <Shield className="h-3.5 w-3.5 text-emerald-500/70" />
            <span>Licensed under PolyForm Noncommercial License 1.0.0 — free for personal and community SMPs.</span>
          </p>
          <p>Not an official Minecraft product. Not approved by or associated with Mojang or Microsoft.</p>
        </div>
      </div>
    </footer>
  );
}
