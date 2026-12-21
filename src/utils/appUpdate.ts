import {
  getNativeAppInfo,
  hasNativeStreamRelay,
  openExternalUrlNative,
} from './nativeBridge';

export interface AppUpdateInfo {
  currentVersion: string;
  latestVersion: string;
  tagName: string;
  title: string;
  releaseNotes: string;
  downloadUrl: string;
  releasePageUrl: string;
  assetName?: string;
  assetSizeBytes?: number;
  publishedAt?: string;
  hasUpdate: boolean;
}

const GITHUB_REPO = 'zecarxus/StreamVault-App';

export function normalizeVersion(raw: string): string {
  return raw.trim().replace(/^v/i, '').split('-')[0] || '0.0.0';
}

export function compareVersions(a: string, b: string): number {
  const partsA = normalizeVersion(a)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const partsB = normalizeVersion(b)
    .split('.')
    .map((n) => Number.parseInt(n, 10) || 0);
  const maxLen = Math.max(partsA.length, partsB.length, 3);
  for (let i = 0; i < maxLen; i += 1) {
    const va = partsA[i] || 0;
    const vb = partsB[i] || 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

export function formatBytes(bytes?: number): string | null {
  if (!bytes || !Number.isFinite(bytes) || bytes <= 0) return null;
  const mb = bytes / (1024 * 1024);
  if (mb >= 1) return `${mb.toFixed(1)} MB`;
  return `${Math.round(bytes / 1024)} KB`;
}

export async function getCurrentAppVersion(): Promise<string> {
  if (hasNativeStreamRelay()) {
    const info = await getNativeAppInfo();
    if (info?.versionName) {
      return normalizeVersion(info.versionName);
    }
  }
  const viteVer = import.meta.env.VITE_APP_VERSION as string | undefined;
  return normalizeVersion(viteVer || '1.0.0');
}

interface RawUpdateApiResponse {
  available?: boolean;
  tagName?: string;
  version?: string;
  title?: string;
  releaseNotes?: string;
  downloadUrl?: string;
  releasePageUrl?: string;
  assetName?: string;
  assetSizeBytes?: number;
  publishedAt?: string;
}

async function fetchLatestReleaseFromApi(): Promise<RawUpdateApiResponse | null> {
  try {
    const res = await fetch('/api/app-update', {
      headers: { Accept: 'application/json' },
    });
    if (!res.ok) return null;
    return (await res.json()) as RawUpdateApiResponse;
  } catch {
    return null;
  }
}

async function fetchLatestReleaseDirectFallback(): Promise<RawUpdateApiResponse | null> {
  try {
    const res = await fetch(`https://api.github.com/repos/${GITHUB_REPO}/releases/latest`, {
      headers: { Accept: 'application/vnd.github+json' },
    });
    if (!res.ok) return null;
    const data = (await res.json()) as {
      tag_name?: string;
      name?: string;
      body?: string;
      html_url?: string;
      published_at?: string;
      assets?: Array<{ name?: string; browser_download_url?: string; size?: number }>;
    };
    const tagName = data.tag_name || '';
    if (!tagName) return null;
    const apkAsset = (data.assets || []).find((a) => (a.name || '').toLowerCase().endsWith('.apk'));
    return {
      available: true,
      tagName,
      version: normalizeVersion(tagName),
      title: data.name || `StreamVault ${tagName}`,
      releaseNotes: data.body || '',
      downloadUrl: apkAsset?.browser_download_url || data.html_url || '',
      releasePageUrl: data.html_url || '',
      assetName: apkAsset?.name,
      assetSizeBytes: apkAsset?.size,
      publishedAt: data.published_at,
    };
  } catch {
    return null;
  }
}

export async function checkForAppUpdate(): Promise<AppUpdateInfo | null> {
  const currentVersion = await getCurrentAppVersion();
  const apiPayload = await fetchLatestReleaseFromApi();
  const payload =
    apiPayload?.available && apiPayload.tagName
      ? apiPayload
      : await fetchLatestReleaseDirectFallback();

  if (!payload?.available || !payload.tagName) {
    return null;
  }

  const latestVersion = normalizeVersion(payload.version || payload.tagName);
  const hasUpdate = compareVersions(latestVersion, currentVersion) > 0;
  if (!hasUpdate) {
    return {
      currentVersion,
      latestVersion,
      tagName: payload.tagName,
      title: payload.title || `StreamVault v${latestVersion}`,
      releaseNotes: payload.releaseNotes || '',
      downloadUrl: payload.downloadUrl || payload.releasePageUrl || '',
      releasePageUrl: payload.releasePageUrl || payload.downloadUrl || '',
      assetName: payload.assetName,
      assetSizeBytes: payload.assetSizeBytes,
      publishedAt: payload.publishedAt,
      hasUpdate: false,
    };
  }

  const downloadUrl = payload.downloadUrl || payload.releasePageUrl || '';
  if (!downloadUrl) return null;

  return {
    currentVersion,
    latestVersion,
    tagName: payload.tagName,
    title: payload.title || `StreamVault v${latestVersion}`,
    releaseNotes: payload.releaseNotes || '',
    downloadUrl,
    releasePageUrl: payload.releasePageUrl || downloadUrl,
    assetName: payload.assetName,
    assetSizeBytes: payload.assetSizeBytes,
    publishedAt: payload.publishedAt,
    hasUpdate: true,
  };
}

export async function openUpdateDownload(url: string): Promise<void> {
  if (!url) return;
  if (hasNativeStreamRelay()) {
    const opened = await openExternalUrlNative(url);
    if (opened) return;
  }
  const link = document.createElement('a');
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
}
