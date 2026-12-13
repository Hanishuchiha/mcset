export type PlatformId = 'windows' | 'macos' | 'linux';

export interface ReleaseAsset {
  id: string;
  platform: PlatformId;
  label: string;
  ctaLabel: string;
  shortLabel: string;
  filename: string;
  url: string;
  sizeBytes: number;
  sizeLabel: string;
  sha256: string;
  archNote: string;
  isPrimary?: boolean;
}

export interface VisitorEnvironment {
  desktopOs: PlatformId;
  isMobile: boolean;
  mobilePlatform: 'android' | 'ios' | null;
}

export interface LiveRepoStats {
  totalDownloads: number | null;
  stars: number | null;
  loaded: boolean;
  latestVersion: string | null;
  releaseUrl: string | null;
  assets: readonly ReleaseAsset[] | null;
}

export const SITE_URL = 'https://hanishuchiha.github.io/mcset/';
export const APP_VERSION = 'v0.2.0';
export const GITHUB_REPO_URL = 'https://github.com/Hanishuchiha/mcset';
export const GITHUB_LATEST_RELEASE_URL = `${GITHUB_REPO_URL}/releases/latest`;
export const GITHUB_RELEASE_TAG_URL = GITHUB_LATEST_RELEASE_URL;
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;
export const GITHUB_SOURCE_ZIP_URL = `${GITHUB_REPO_URL}/archive/refs/tags/${APP_VERSION}.zip`;
export const GITHUB_SOURCE_TAR_URL = `${GITHUB_REPO_URL}/archive/refs/tags/${APP_VERSION}.tar.gz`;

export const GITHUB_API_RELEASE_URL = 'https://api.github.com/repos/Hanishuchiha/mcset/releases/latest';
export const GITHUB_API_REPO_URL = 'https://api.github.com/repos/Hanishuchiha/mcset';

export const RECOMMENDED_PROMPT =
  "Diagnose my server TPS, apply Aikar's flags, install VeinMiner, and start the public tunnel";

export const RELEASE_ASSETS: readonly ReleaseAsset[] = [
  {
    id: 'win-setup',
    platform: 'windows',
    label: 'Windows Installer (.exe)',
    ctaLabel: 'Download for Windows (x64 Installer)',
    shortLabel: 'x64 Installer (.exe)',
    filename: 'mcset_0.2.0_x64-setup.exe',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.2.0_x64-setup.exe`,
    sizeBytes: 5013935,
    sizeLabel: '4.8 MB',
    sha256: 'Verify on GitHub Releases (v0.2.0)',
    archNote: 'Windows 10 / 11 (x64)',
    isPrimary: true,
  },
  {
    id: 'win-portable',
    platform: 'windows',
    label: 'Portable mcset.exe',
    ctaLabel: 'Download Portable mcset.exe',
    shortLabel: 'Portable mcset.exe',
    filename: 'mcset.exe',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset.exe`,
    sizeBytes: 20678656,
    sizeLabel: '19.7 MB',
    sha256: 'Verify on GitHub Releases (v0.2.0)',
    archNote: 'Standalone Portable (x64)',
  },
  {
    id: 'win-msi',
    platform: 'windows',
    label: 'Windows Installer (.msi)',
    ctaLabel: 'Download Windows MSI (.msi)',
    shortLabel: '.msi Installer',
    filename: 'mcset_0.2.0_x64_en-US.msi',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.2.0_x64_en-US.msi`,
    sizeBytes: 7237632,
    sizeLabel: '6.9 MB',
    sha256: 'Verify on GitHub Releases (v0.2.0)',
    archNote: 'Enterprise / MSI (x64)',
  },
  {
    id: 'mac-dmg',
    platform: 'macos',
    label: 'macOS Disk Image (.dmg)',
    ctaLabel: 'Download for macOS (Apple Silicon .dmg)',
    shortLabel: 'Apple Silicon (.dmg)',
    filename: 'mcset_0.2.0_aarch64.dmg',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.2.0_aarch64.dmg`,
    sizeBytes: 7584514,
    sizeLabel: '7.2 MB',
    sha256: 'Verify on GitHub Releases (v0.2.0)',
    archNote: 'Apple Silicon (M1–M4 / aarch64)',
    isPrimary: true,
  },
  {
    id: 'mac-tar',
    platform: 'macos',
    label: 'macOS App Tarball (.app.tar.gz)',
    ctaLabel: 'Download macOS Archive (.app.tar.gz)',
    shortLabel: '.app.tar.gz',
    filename: 'mcset_aarch64.app.tar.gz',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_aarch64.app.tar.gz`,
    sizeBytes: 7315427,
    sizeLabel: '7.0 MB',
    sha256: 'Verify on GitHub Releases (v0.2.0)',
    archNote: 'Apple Silicon Bundle Archive',
  },
  {
    id: 'linux-appimage',
    platform: 'linux',
    label: 'Linux Portable (.AppImage)',
    ctaLabel: 'Download for Linux (.AppImage)',
    shortLabel: '.AppImage (x86_64)',
    filename: 'mcset_0.2.0_amd64.AppImage',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.2.0_amd64.AppImage`,
    sizeBytes: 88738296,
    sizeLabel: '84.6 MB',
    sha256: 'Verify on GitHub Releases (v0.2.0)',
    archNote: 'Universal Linux (x86_64)',
    isPrimary: true,
  },
  {
    id: 'linux-deb',
    platform: 'linux',
    label: 'Debian / Ubuntu Package (.deb)',
    ctaLabel: 'Download .deb Package',
    shortLabel: '.deb (Debian / Ubuntu)',
    filename: 'mcset_0.2.0_amd64.deb',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.2.0_amd64.deb`,
    sizeBytes: 9114324,
    sizeLabel: '8.7 MB',
    sha256: 'Verify on GitHub Releases (v0.2.0)',
    archNote: 'Ubuntu / Debian (amd64)',
  },
  {
    id: 'linux-rpm',
    platform: 'linux',
    label: 'Fedora / RHEL Package (.rpm)',
    ctaLabel: 'Download .rpm Package',
    shortLabel: '.rpm (Fedora / RHEL)',
    filename: 'mcset-0.2.0-1.x86_64.rpm',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset-0.2.0-1.x86_64.rpm`,
    sizeBytes: 9119384,
    sizeLabel: '8.7 MB',
    sha256: 'Verify on GitHub Releases (v0.2.0)',
    archNote: 'Fedora / RHEL (x86_64)',
  },
];

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
};

export function getPlatformAssets(
  platform: PlatformId,
  assets: readonly ReleaseAsset[] = RELEASE_ASSETS
): {
  primary: ReleaseAsset;
  secondary: ReleaseAsset[];
} {
  const matching = assets.filter((asset) => asset.platform === platform);
  const fallbackMatching = RELEASE_ASSETS.filter((asset) => asset.platform === platform);
  const pool = matching.length > 0 ? matching : fallbackMatching;
  const primary = pool.find((asset) => asset.isPrimary) ?? pool[0];
  const secondary = pool.filter((asset) => asset.id !== primary.id);
  return { primary, secondary };
}

interface GithubReleaseAssetApi {
  name?: string;
  browser_download_url?: string;
  size?: number;
  download_count?: number;
  digest?: string | null;
}

interface AssetSpec {
  id: string;
  platform: PlatformId;
  label: string;
  ctaLabel: string;
  shortLabel: string;
  archNote: string;
  isPrimary?: boolean;
  match: (name: string) => boolean;
}

const ASSET_SPECS: readonly AssetSpec[] = [
  {
    id: 'win-setup',
    platform: 'windows',
    label: 'Windows Installer (.exe)',
    ctaLabel: 'Download for Windows (x64 Installer)',
    shortLabel: 'x64 Installer (.exe)',
    archNote: 'Windows 10 / 11 (x64)',
    isPrimary: true,
    match: (n) => n.endsWith('_x64-setup.exe') || n.endsWith('-setup.exe'),
  },
  {
    id: 'win-portable',
    platform: 'windows',
    label: 'Portable mcset.exe',
    ctaLabel: 'Download Portable mcset.exe',
    shortLabel: 'Portable mcset.exe',
    archNote: 'Standalone Portable (x64)',
    match: (n) => n === 'mcset.exe',
  },
  {
    id: 'win-msi',
    platform: 'windows',
    label: 'Windows Installer (.msi)',
    ctaLabel: 'Download Windows MSI (.msi)',
    shortLabel: '.msi Installer',
    archNote: 'Enterprise / MSI (x64)',
    match: (n) => n.endsWith('.msi'),
  },
  {
    id: 'mac-dmg',
    platform: 'macos',
    label: 'macOS Disk Image (.dmg)',
    ctaLabel: 'Download for macOS (Apple Silicon .dmg)',
    shortLabel: 'Apple Silicon (.dmg)',
    archNote: 'Apple Silicon (M1–M4 / aarch64)',
    isPrimary: true,
    match: (n) => n.endsWith('.dmg'),
  },
  {
    id: 'mac-tar',
    platform: 'macos',
    label: 'macOS App Tarball (.app.tar.gz)',
    ctaLabel: 'Download macOS Archive (.app.tar.gz)',
    shortLabel: '.app.tar.gz',
    archNote: 'Apple Silicon Bundle Archive',
    match: (n) => n.endsWith('.app.tar.gz'),
  },
  {
    id: 'linux-appimage',
    platform: 'linux',
    label: 'Linux Portable (.AppImage)',
    ctaLabel: 'Download for Linux (.AppImage)',
    shortLabel: '.AppImage (x86_64)',
    archNote: 'Universal Linux (x86_64)',
    isPrimary: true,
    match: (n) => n.endsWith('.AppImage'),
  },
  {
    id: 'linux-deb',
    platform: 'linux',
    label: 'Debian / Ubuntu Package (.deb)',
    ctaLabel: 'Download .deb Package',
    shortLabel: '.deb (Debian / Ubuntu)',
    archNote: 'Ubuntu / Debian (amd64)',
    match: (n) => n.endsWith('.deb'),
  },
  {
    id: 'linux-rpm',
    platform: 'linux',
    label: 'Fedora / RHEL Package (.rpm)',
    ctaLabel: 'Download .rpm Package',
    shortLabel: '.rpm (Fedora / RHEL)',
    archNote: 'Fedora / RHEL (x86_64)',
    match: (n) => n.endsWith('.rpm'),
  },
];

function formatSizeMb(bytes: number): string {
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function mapGithubAssets(rawAssets: GithubReleaseAssetApi[], tagName: string): ReleaseAsset[] {
  const mapped: ReleaseAsset[] = [];
  for (const spec of ASSET_SPECS) {
    const found = rawAssets.find((item) => typeof item.name === 'string' && spec.match(item.name));
    if (!found || !found.name || !found.browser_download_url) continue;
    const sizeBytes = typeof found.size === 'number' ? found.size : 0;
    const rawDigest = typeof found.digest === 'string' ? found.digest.replace(/^sha256:/i, '') : '';
    mapped.push({
      id: spec.id,
      platform: spec.platform,
      label: spec.label,
      ctaLabel: spec.ctaLabel,
      shortLabel: spec.shortLabel,
      filename: found.name,
      url: found.browser_download_url,
      sizeBytes,
      sizeLabel: sizeBytes > 0 ? formatSizeMb(sizeBytes) : 'Installer',
      sha256: rawDigest || `Verify on GitHub Releases (${tagName})`,
      archNote: spec.archNote,
      isPrimary: spec.isPrimary,
    });
  }
  return mapped;
}

export function detectVisitorEnvironment(): VisitorEnvironment {
  if (typeof navigator === 'undefined') {
    return { desktopOs: 'windows', isMobile: false, mobilePlatform: null };
  }

  const nav = navigator as Navigator & {
    userAgentData?: { platform?: string; mobile?: boolean };
  };
  const ua = (navigator.userAgent || '').toLowerCase();
  const uaPlatform = (nav.userAgentData?.platform || '').toLowerCase();
  const maxTouchPoints = typeof navigator.maxTouchPoints === 'number' ? navigator.maxTouchPoints : 0;

  const isAndroid = ua.includes('android') || uaPlatform.includes('android');
  const isIosDevice =
    /iphone|ipad|ipod/.test(ua) || (uaPlatform === 'macos' && maxTouchPoints > 1) || (ua.includes('macintosh') && maxTouchPoints > 1);
  const isMobile = Boolean(nav.userAgentData?.mobile) || isAndroid || isIosDevice || /mobile|tablet/.test(ua);

  let desktopOs: PlatformId = 'windows';
  if (uaPlatform.includes('mac') || (!isIosDevice && ua.includes('mac os'))) {
    desktopOs = 'macos';
  } else if (!isAndroid && (uaPlatform.includes('linux') || ua.includes('x11') || ua.includes('linux'))) {
    desktopOs = 'linux';
  } else if (uaPlatform.includes('win') || ua.includes('windows')) {
    desktopOs = 'windows';
  }

  return {
    desktopOs,
    isMobile,
    mobilePlatform: isAndroid ? 'android' : isIosDevice ? 'ios' : null,
  };
}

let cachedStats: LiveRepoStats | null = null;

export async function fetchLiveRepoStats(signal?: AbortSignal): Promise<LiveRepoStats> {
  if (cachedStats) {
    return cachedStats;
  }

  try {
    const [releaseRes, repoRes] = await Promise.all([
      fetch(GITHUB_API_RELEASE_URL, {
        headers: { Accept: 'application/vnd.github+json' },
        signal,
      }),
      fetch(GITHUB_API_REPO_URL, {
        headers: { Accept: 'application/vnd.github+json' },
        signal,
      }),
    ]);

    let totalDownloads: number | null = null;
    let latestVersion: string | null = null;
    let releaseUrl: string | null = null;
    let assets: readonly ReleaseAsset[] | null = null;

    if (releaseRes.ok) {
      const releaseJson = (await releaseRes.json()) as {
        tag_name?: string;
        html_url?: string;
        assets?: GithubReleaseAssetApi[];
      };
      if (typeof releaseJson.tag_name === 'string' && releaseJson.tag_name.trim()) {
        latestVersion = releaseJson.tag_name.trim();
      }
      if (typeof releaseJson.html_url === 'string' && releaseJson.html_url.trim()) {
        releaseUrl = releaseJson.html_url.trim();
      }
      if (Array.isArray(releaseJson.assets)) {
        totalDownloads = releaseJson.assets.reduce(
          (sum, item) => sum + (typeof item.download_count === 'number' ? item.download_count : 0),
          0
        );
        const mapped = mapGithubAssets(releaseJson.assets, latestVersion || APP_VERSION);
        if (mapped.length > 0) {
          assets = mapped;
        }
      }
    }

    let stars: number | null = null;
    if (repoRes.ok) {
      const repoJson = (await repoRes.json()) as { stargazers_count?: number };
      if (typeof repoJson.stargazers_count === 'number') {
        stars = repoJson.stargazers_count;
      }
    }

    const result: LiveRepoStats = {
      totalDownloads,
      stars,
      loaded: true,
      latestVersion,
      releaseUrl,
      assets,
    };
    if (totalDownloads !== null || stars !== null || assets !== null) {
      cachedStats = result;
    }
    return result;
  } catch {
    return {
      totalDownloads: null,
      stars: null,
      loaded: true,
      latestVersion: null,
      releaseUrl: null,
      assets: null,
    };
  }
}

export async function copyToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fallback below for restricted / non-HTTPS contexts
    }
  }

  if (typeof document === 'undefined') {
    return false;
  }

  try {
    const textarea = document.createElement('textarea');
    textarea.value = text;
    textarea.setAttribute('readonly', '');
    textarea.style.position = 'fixed';
    textarea.style.top = '-9999px';
    document.body.appendChild(textarea);
    textarea.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(textarea);
    return ok;
  } catch {
    return false;
  }
}
