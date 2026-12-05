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
}

export const SITE_URL = 'https://hanishuchiha.github.io/mcset/';
export const APP_VERSION = 'v0.1.0';
export const GITHUB_REPO_URL = 'https://github.com/Hanishuchiha/mcset';
export const GITHUB_RELEASE_TAG_URL = `${GITHUB_REPO_URL}/releases/tag/${APP_VERSION}`;
export const GITHUB_ISSUES_URL = `${GITHUB_REPO_URL}/issues`;
export const GITHUB_SOURCE_ZIP_URL = `${GITHUB_REPO_URL}/archive/refs/tags/${APP_VERSION}.zip`;
export const GITHUB_SOURCE_TAR_URL = `${GITHUB_REPO_URL}/archive/refs/tags/${APP_VERSION}.tar.gz`;

export const GITHUB_API_RELEASE_URL = `https://api.github.com/repos/Hanishuchiha/mcset/releases/tags/${APP_VERSION}`;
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
    filename: 'mcset_0.1.0_x64-setup.exe',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.1.0_x64-setup.exe`,
    sizeBytes: 5013935,
    sizeLabel: '4.8 MB',
    sha256: 'd55539a6776b62afed0c0a7f6ba4d05e773a40d3abe2ef364df1caa0a52db580',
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
    sha256: '9cb96f445410c006ea60dc44f5952f44cce4ba9e8144d19daa19ac98c0b35082',
    archNote: 'Standalone Portable (x64)',
  },
  {
    id: 'win-msi',
    platform: 'windows',
    label: 'Windows Installer (.msi)',
    ctaLabel: 'Download Windows MSI (.msi)',
    shortLabel: '.msi Installer',
    filename: 'mcset_0.1.0_x64_en-US.msi',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.1.0_x64_en-US.msi`,
    sizeBytes: 7237632,
    sizeLabel: '6.9 MB',
    sha256: '3cd74e1d31ea7ab73435aedc0a5f7939c1f4bf0624cfcd20869a959ee8a04823',
    archNote: 'Enterprise / MSI (x64)',
  },
  {
    id: 'mac-dmg',
    platform: 'macos',
    label: 'macOS Disk Image (.dmg)',
    ctaLabel: 'Download for macOS (Apple Silicon .dmg)',
    shortLabel: 'Apple Silicon (.dmg)',
    filename: 'mcset_0.1.0_aarch64.dmg',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.1.0_aarch64.dmg`,
    sizeBytes: 7584514,
    sizeLabel: '7.2 MB',
    sha256: '8174d888bac15d686e6598bf370435f385ebfb350a6165a350f1ae2b20ffa6ff',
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
    sha256: '45b259f0c335ec579a00bb7ddc5964e8cfcebb152c97b3900a56eaffc40e45a3',
    archNote: 'Apple Silicon Bundle Archive',
  },
  {
    id: 'linux-appimage',
    platform: 'linux',
    label: 'Linux Portable (.AppImage)',
    ctaLabel: 'Download for Linux (.AppImage)',
    shortLabel: '.AppImage (x86_64)',
    filename: 'mcset_0.1.0_amd64.AppImage',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.1.0_amd64.AppImage`,
    sizeBytes: 88738296,
    sizeLabel: '84.6 MB',
    sha256: 'ab4571d78cc0cac5575c332742d0777cbc8548d98e8406c892945fee6afd67c2',
    archNote: 'Universal Linux (x86_64)',
    isPrimary: true,
  },
  {
    id: 'linux-deb',
    platform: 'linux',
    label: 'Debian / Ubuntu Package (.deb)',
    ctaLabel: 'Download .deb Package',
    shortLabel: '.deb (Debian / Ubuntu)',
    filename: 'mcset_0.1.0_amd64.deb',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset_0.1.0_amd64.deb`,
    sizeBytes: 9114324,
    sizeLabel: '8.7 MB',
    sha256: '4f675443f6fcde986ef71870a27b683d7e7a8240fd2e50ba4078eab2782792f6',
    archNote: 'Ubuntu / Debian (amd64)',
  },
  {
    id: 'linux-rpm',
    platform: 'linux',
    label: 'Fedora / RHEL Package (.rpm)',
    ctaLabel: 'Download .rpm Package',
    shortLabel: '.rpm (Fedora / RHEL)',
    filename: 'mcset-0.1.0-1.x86_64.rpm',
    url: `${GITHUB_REPO_URL}/releases/download/${APP_VERSION}/mcset-0.1.0-1.x86_64.rpm`,
    sizeBytes: 9119384,
    sizeLabel: '8.7 MB',
    sha256: '2cdd257ec6e20b0df817c07347aefeab278c819e7bbe63ce26fed49673e28154',
    archNote: 'Fedora / RHEL (x86_64)',
  },
];

export const PLATFORM_LABELS: Record<PlatformId, string> = {
  windows: 'Windows',
  macos: 'macOS',
  linux: 'Linux',
};

export function getPlatformAssets(platform: PlatformId): {
  primary: ReleaseAsset;
  secondary: ReleaseAsset[];
} {
  const matching = RELEASE_ASSETS.filter((asset) => asset.platform === platform);
  const primary = matching.find((asset) => asset.isPrimary) ?? matching[0];
  const secondary = matching.filter((asset) => asset.id !== primary.id);
  return { primary, secondary };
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
    if (releaseRes.ok) {
      const releaseJson = (await releaseRes.json()) as {
        assets?: Array<{ download_count?: number }>;
      };
      if (Array.isArray(releaseJson.assets)) {
        totalDownloads = releaseJson.assets.reduce(
          (sum, item) => sum + (typeof item.download_count === 'number' ? item.download_count : 0),
          0
        );
      }
    }

    let stars: number | null = null;
    if (repoRes.ok) {
      const repoJson = (await repoRes.json()) as { stargazers_count?: number };
      if (typeof repoJson.stargazers_count === 'number') {
        stars = repoJson.stargazers_count;
      }
    }

    const result: LiveRepoStats = { totalDownloads, stars, loaded: true };
    if (totalDownloads !== null || stars !== null) {
      cachedStats = result;
    }
    return result;
  } catch {
    return { totalDownloads: null, stars: null, loaded: true };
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
