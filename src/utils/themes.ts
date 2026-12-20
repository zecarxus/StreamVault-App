import { hasNativeStreamRelay } from './nativeBridge';

export interface AppTheme {
  id: string;
  label: string;
  subtitle: string;
  isLight?: boolean;
  vars: {
    bg: string;
    surface: string;
    surface2: string;
    border: string;
    text: string;
    muted: string;
    accent: string;
    accentHover: string;
    accentFg: string;
    accentSoft: string;
  };
}

export interface BannerArtwork {
  id: string;
  label: string;
  imageUrl: string | null;
}

export interface AppSettings {
  themeId: string;
  bannerId: string;
  useRelay: boolean;
  showSampleLinks: boolean;
  showDisclaimer: boolean;
  theaterGlow: boolean;
  defaultPlaybackRate: number;
}

export const APP_THEMES: AppTheme[] = [
  {
    id: 'obsidian-amber',
    label: 'Cinema Amber',
    subtitle: 'Deep obsidian with warm gold accents',
    vars: {
      bg: '#090C12',
      surface: '#111622',
      surface2: '#171E2E',
      border: '#252F42',
      text: '#F8FAFC',
      muted: '#94A3B8',
      accent: '#F59E0B',
      accentHover: '#FBBF24',
      accentFg: '#090C12',
      accentSoft: 'rgba(245, 158, 11, 0.14)',
    },
  },
  {
    id: 'cobalt-studio',
    label: 'Cobalt Studio',
    subtitle: 'Midnight slate with electric cyan highlights',
    vars: {
      bg: '#070B14',
      surface: '#0F1624',
      surface2: '#162033',
      border: '#24334D',
      text: '#F0F9FF',
      muted: '#94A3B8',
      accent: '#38BDF8',
      accentHover: '#7DD3FC',
      accentFg: '#070B14',
      accentSoft: 'rgba(56, 189, 248, 0.14)',
    },
  },
  {
    id: 'crimson-noir',
    label: 'Crimson Noir',
    subtitle: 'Dark onyx with sharp crimson contrast',
    vars: {
      bg: '#0B090E',
      surface: '#15101A',
      surface2: '#1E1726',
      border: '#32263F',
      text: '#FDF2F8',
      muted: '#A8A2B8',
      accent: '#F43F5E',
      accentHover: '#FB7185',
      accentFg: '#FFFFFF',
      accentSoft: 'rgba(244, 63, 94, 0.14)',
    },
  },
  {
    id: 'emerald-vault',
    label: 'Emerald Vault',
    subtitle: 'Dark pine slate with crisp mint accents',
    vars: {
      bg: '#070E0D',
      surface: '#0E1A18',
      surface2: '#152623',
      border: '#223C37',
      text: '#ECFDF5',
      muted: '#8DA8A1',
      accent: '#10B981',
      accentHover: '#34D399',
      accentFg: '#070E0D',
      accentSoft: 'rgba(16, 185, 129, 0.14)',
    },
  },
  {
    id: 'daylight-clean',
    label: 'Daylight Clean',
    subtitle: 'Crisp studio white with high-contrast ink',
    isLight: true,
    vars: {
      bg: '#F4F6FA', surface: '#FFFFFF', surface2: '#EEF2F7', border: '#DCE3EE',
      text: '#0F172A', muted: '#475569', accent: '#2563EB', accentHover: '#1D4ED8',
      accentFg: '#FFFFFF', accentSoft: 'rgba(37, 99, 235, 0.10)',
    },
  },
  {
    id: 'midnight-plum', label: 'Midnight Plum', subtitle: 'Deep violet-black with lavender highlights',
    vars: { bg: '#100B18', surface: '#191326', surface2: '#241B35', border: '#3A2C50', text: '#F5F0FF', muted: '#B0A2C5', accent: '#B794F6', accentHover: '#D0B7FF', accentFg: '#160D22', accentSoft: 'rgba(183, 148, 246, 0.15)' },
  },
  {
    id: 'arctic-silver', label: 'Arctic Silver', subtitle: 'Cool graphite with icy blue accents',
    vars: { bg: '#0A1118', surface: '#121D27', surface2: '#1A2935', border: '#304353', text: '#F0F7FC', muted: '#9BB0BF', accent: '#7DD3FC', accentHover: '#BAE6FD', accentFg: '#07131C', accentSoft: 'rgba(125, 211, 252, 0.14)' },
  },
  {
    id: 'sakura-dusk', label: 'Sakura Dusk', subtitle: 'Smoky charcoal with soft rose accents',
    vars: { bg: '#130D12', surface: '#20151D', surface2: '#2C1D29', border: '#493044', text: '#FFF1F7', muted: '#BCA5B2', accent: '#F0A6C2', accentHover: '#F8C4D7', accentFg: '#24111B', accentSoft: 'rgba(240, 166, 194, 0.14)' },
  },
  {
    id: 'monochrome', label: 'Monochrome', subtitle: 'Neutral black, charcoal and silver',
    vars: { bg: '#090909', surface: '#141414', surface2: '#202020', border: '#383838', text: '#F5F5F5', muted: '#A3A3A3', accent: '#D4D4D4', accentHover: '#FFFFFF', accentFg: '#111111', accentSoft: 'rgba(212, 212, 212, 0.12)' },
  },
  {
    id: 'oceanic-teal', label: 'Oceanic Teal', subtitle: 'Abyssal blue with turquoise accents',
    vars: { bg: '#061214', surface: '#0D1D20', surface2: '#14292D', border: '#254449', text: '#E8FFFC', muted: '#91B8B6', accent: '#2DD4BF', accentHover: '#5EEAD4', accentFg: '#06201D', accentSoft: 'rgba(45, 212, 191, 0.14)' },
  },
];

export const BANNER_ARTWORKS: BannerArtwork[] = [
  {
    id: 'none',
    label: 'Clean Minimal',
    imageUrl: null,
  },
  {
    id: 'wesker-crimson',
    label: 'Crimson Glasses',
    imageUrl: '/assets/aistudio/images__2__e12ad969.jpeg',
  },
  {
    id: 'leon-midnight',
    label: 'Midnight Jacket',
    imageUrl: '/assets/aistudio/images__3__da130366.jpeg',
  },
  {
    id: 'noir-ink',
    label: 'Noir Sketch',
    imageUrl: '/assets/aistudio/images_ffee16cc.jpeg',
  },
  {
    id: 'trench-obsidian',
    label: 'Obsidian Coat',
    imageUrl: '/assets/aistudio/images__1__7bcc9437.jpeg',
  },
];

export const DEFAULT_SETTINGS: AppSettings = {
  themeId: APP_THEMES[0].id,
  bannerId: 'none',
  useRelay: true,
  showSampleLinks: true,
  showDisclaimer: true,
  theaterGlow: true,
  defaultPlaybackRate: 1,
};

const SETTINGS_STORAGE_KEY = 'streamvault_settings_v3';
const LEGACY_SETTINGS_KEY = 'streamvault_settings_v2';
const NATIVE_DIRECT_MIGRATION_KEY = 'streamvault_native_direct_default_v1';

export function loadSavedSettings(): AppSettings {
  const nativeDirectAvailable = hasNativeStreamRelay();
  const baseDefaults: AppSettings = nativeDirectAvailable
    ? { ...DEFAULT_SETTINGS, useRelay: false }
    : DEFAULT_SETTINGS;

  try {
    const raw = window.localStorage.getItem(SETTINGS_STORAGE_KEY);
    if (!raw) {
      const legacyRaw = window.localStorage.getItem(LEGACY_SETTINGS_KEY);
      if (legacyRaw) {
        const legacy = JSON.parse(legacyRaw) as Partial<AppSettings>;
        const themeValid = APP_THEMES.some((t) => t.id === legacy.themeId);
        const bannerValid = BANNER_ARTWORKS.some((b) => b.id === legacy.bannerId);
        const migrated: AppSettings = {
          ...baseDefaults,
          themeId: themeValid && legacy.themeId ? legacy.themeId : baseDefaults.themeId,
          bannerId: bannerValid && legacy.bannerId ? legacy.bannerId : baseDefaults.bannerId,
          showSampleLinks:
            typeof legacy.showSampleLinks === 'boolean'
              ? legacy.showSampleLinks
              : baseDefaults.showSampleLinks,
          showDisclaimer:
            typeof legacy.showDisclaimer === 'boolean'
              ? legacy.showDisclaimer
              : baseDefaults.showDisclaimer,
          theaterGlow: baseDefaults.theaterGlow,
          defaultPlaybackRate: baseDefaults.defaultPlaybackRate,
        };
        if (nativeDirectAvailable) {
          window.localStorage.setItem(NATIVE_DIRECT_MIGRATION_KEY, '1');
        }
        saveSettings(migrated);
        return migrated;
      }
      if (nativeDirectAvailable) {
        window.localStorage.setItem(NATIVE_DIRECT_MIGRATION_KEY, '1');
      }
      return baseDefaults;
    }
    const parsed = JSON.parse(raw) as Partial<AppSettings>;
    const themeValid = APP_THEMES.some((t) => t.id === parsed.themeId);
    const bannerValid = BANNER_ARTWORKS.some((b) => b.id === parsed.bannerId);
    let useRelay =
      typeof parsed.useRelay === 'boolean' ? parsed.useRelay : baseDefaults.useRelay;

    // One-time upgrade: switch existing Android APK installs from Render Relay to native Direct mode.
    // Users can still manually toggle Relay back on later and their choice will persist.
    if (nativeDirectAvailable && !window.localStorage.getItem(NATIVE_DIRECT_MIGRATION_KEY)) {
      useRelay = false;
      window.localStorage.setItem(NATIVE_DIRECT_MIGRATION_KEY, '1');
    }

    const result: AppSettings = {
      themeId: themeValid && parsed.themeId ? parsed.themeId : baseDefaults.themeId,
      bannerId: bannerValid && parsed.bannerId ? parsed.bannerId : baseDefaults.bannerId,
      useRelay,
      showSampleLinks:
        typeof parsed.showSampleLinks === 'boolean'
          ? parsed.showSampleLinks
          : baseDefaults.showSampleLinks,
      showDisclaimer:
        typeof parsed.showDisclaimer === 'boolean'
          ? parsed.showDisclaimer
          : baseDefaults.showDisclaimer,
      theaterGlow: typeof parsed.theaterGlow === 'boolean' ? parsed.theaterGlow : baseDefaults.theaterGlow,
      defaultPlaybackRate: [0.75, 1, 1.25, 1.5, 2].includes(Number(parsed.defaultPlaybackRate))
        ? Number(parsed.defaultPlaybackRate)
        : baseDefaults.defaultPlaybackRate,
    };
    if (nativeDirectAvailable && parsed.useRelay !== useRelay) {
      saveSettings(result);
    }
    return result;
  } catch {
    return baseDefaults;
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    window.localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // Ignore storage failures
  }
}

export function applyThemeToDocument(theme: AppTheme): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.style.setProperty('--sv-bg', theme.vars.bg);
  root.style.setProperty('--sv-surface', theme.vars.surface);
  root.style.setProperty('--sv-surface-2', theme.vars.surface2);
  root.style.setProperty('--sv-border', theme.vars.border);
  root.style.setProperty('--sv-text', theme.vars.text);
  root.style.setProperty('--sv-muted', theme.vars.muted);
  root.style.setProperty('--sv-accent', theme.vars.accent);
  root.style.setProperty('--sv-accent-hover', theme.vars.accentHover);
  root.style.setProperty('--sv-accent-fg', theme.vars.accentFg);
  root.style.setProperty('--sv-accent-soft', theme.vars.accentSoft);
  root.style.colorScheme = theme.isLight ? 'light' : 'dark';

  const metaTheme = document.querySelector('meta[name="theme-color"]');
  if (metaTheme) {
    metaTheme.setAttribute('content', theme.vars.bg);
  }
}
