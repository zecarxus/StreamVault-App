import { getRedirectResult, onAuthStateChanged, type User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  where,
} from 'firebase/firestore';
import {
  ArrowRight,
  CircleHelp,
  ClipboardPaste,
  Compass,
  Heart,
  History,
  Link2,
  Loader2,
  MessageSquare,
  Settings,
  Tv,
  UserCircle2,
  X,
} from 'lucide-react';
import { FormEvent, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { AppUpdateModal } from './components/AppUpdateModal';
import { AuthModal } from './components/AuthModal';
import { BrandLogo } from './components/BrandLogo';
import { BrowseSection } from './components/BrowseSection';
import { CastModal } from './components/CastModal';
import { FriendsSection } from './components/FriendsSection';
import { HistorySection } from './components/HistorySection';
import { MediaGallery } from './components/MediaGallery';
import { NetflixIntro, shouldShowNetflixIntro } from './components/NetflixIntro';
import {
  NotificationBell,
  NotificationToasts,
  getBrowserNotificationPermission,
  requestAppNotificationPermission,
  showBrowserNotification,
  syncAppNotificationPermission,
  type BrowserNotifPermission,
} from './components/NotificationCenter';
import {
  OfflineIndicator,
  PWAInstallButton,
  PWAInstallGuideModal,
} from './components/PWAInstallButton';
import { RelayCodeModal } from './components/RelayCodeModal';
import { SettingsModal } from './components/SettingsModal';
import { SupportModal } from './components/SupportModal';
import { UserAvatar } from './components/UserAvatar';
import { VideoTheater } from './components/VideoTheater';
import { WatchReceiver } from './components/WatchReceiver';
import {
  BLUEPRINT_LIMITS,
  OperationType,
  auth,
  db,
  handleFirestoreError,
  urlToItemId,
} from './firebase';
import type {
  AppSection,
  CatalogResponse,
  CatalogSourceId,
  ExtractedVideo,
  FavoriteLeague,
  FavoritePlayer,
  FavoriteTeam,
  FriendshipItem,
  HistoryEntry,
  InspectResult,
  MediaFilter,
  NotificationItem,
  SportsMatchItem,
  UserProfile,
} from './types';
import {
  APP_THEMES,
  BANNER_ARTWORKS,
  applyThemeToDocument,
  loadSavedSettings,
  saveSettings,
  type AppSettings,
} from './utils/themes';
import {
  ALL_RUST_LEAGUE_IDS,
  DEFAULT_RUST_PREFERENCES,
  doesFavoriteTeamMatch,
  loadRustPreferences,
  saveRustPreferences,
  type RustPreferences,
} from './utils/rustPreferences';
import { safeFetchJson } from './utils/safeFetchJson';
import {
  addNativeNotificationTapListener,
  hasNativeStreamRelay,
  scheduleNativeNotification,
} from './utils/nativeBridge';
import { checkForAppUpdate, type AppUpdateInfo } from './utils/appUpdate';
import { isRelayOwnerProfile } from './utils/relayCodes';

const HISTORY_STORAGE_KEY = 'streamvault_link_history_v1';
const FAV_TEAMS_STORAGE_KEY = 'streamvault_favorite_teams_v1';
const FAV_LEAGUES_STORAGE_KEY = 'streamvault_favorite_leagues_v1';
const FAV_PLAYERS_STORAGE_KEY = 'streamvault_favorite_players_v1';
const NOTIFIED_MATCHES_STORAGE_KEY = 'streamvault_notified_matches_v1';
const NOTIFICATIONS_STORAGE_KEY = 'streamvault_notifications_v1';

function loadNotifications(): NotificationItem[] {
  try {
    const raw = window.localStorage.getItem(NOTIFICATIONS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed
          .filter((n) => n && typeof n.id === 'string' && typeof n.title === 'string')
          .slice(0, 40)
      : [];
  } catch {
    return [];
  }
}

function saveNotifications(items: NotificationItem[]): void {
  try {
    window.localStorage.setItem(NOTIFICATIONS_STORAGE_KEY, JSON.stringify(items.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

function loadFavoriteTeams(): FavoriteTeam[] {
  try {
    const raw = window.localStorage.getItem(FAV_TEAMS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((t) => t && typeof t.name === 'string' && t.name.trim())
      : [];
  } catch {
    return [];
  }
}

function saveFavoriteTeams(teams: FavoriteTeam[]): void {
  try {
    window.localStorage.setItem(FAV_TEAMS_STORAGE_KEY, JSON.stringify(teams.slice(0, 30)));
  } catch {
    // Ignore quota errors
  }
}

function loadFavoriteLeagues(): FavoriteLeague[] {
  try {
    const raw = window.localStorage.getItem(FAV_LEAGUES_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter(
          (l) => l && typeof l.id === 'string' && l.id.trim() && typeof l.name === 'string' && l.name.trim(),
        )
      : [];
  } catch {
    return [];
  }
}

function saveFavoriteLeagues(leagues: FavoriteLeague[]): void {
  try {
    window.localStorage.setItem(FAV_LEAGUES_STORAGE_KEY, JSON.stringify(leagues.slice(0, 36)));
  } catch {
    // Ignore quota errors
  }
}

function loadFavoritePlayers(): FavoritePlayer[] {
  try {
    const raw = window.localStorage.getItem(FAV_PLAYERS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? parsed.filter((p) => p && typeof p.name === 'string' && p.name.trim())
      : [];
  } catch {
    return [];
  }
}

function saveFavoritePlayers(players: FavoritePlayer[]): void {
  try {
    window.localStorage.setItem(FAV_PLAYERS_STORAGE_KEY, JSON.stringify(players.slice(0, 30)));
  } catch {
    // Ignore quota errors
  }
}

const VALID_RUST_LEAGUE_ID_SET = new Set(ALL_RUST_LEAGUE_IDS);

function sanitizeFavoriteTeams(raw: unknown): FavoriteTeam[] {
  if (!Array.isArray(raw)) return [];
  const out: FavoriteTeam[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
    if (!name) continue;
    const entry: FavoriteTeam = { name };
    if (typeof rec.logo === 'string' && rec.logo.trim()) {
      entry.logo = rec.logo.trim().slice(0, 500);
    }
    if (typeof rec.league === 'string' && rec.league.trim()) {
      entry.league = rec.league.trim().slice(0, 80);
    }
    out.push(entry);
    if (out.length >= 30) break;
  }
  return out;
}

function sanitizeFavoriteLeagues(raw: unknown): FavoriteLeague[] {
  if (!Array.isArray(raw)) return [];
  const out: FavoriteLeague[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const id =
      typeof rec.id === 'string' || typeof rec.id === 'number'
        ? String(rec.id).trim().slice(0, 32)
        : '';
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
    if (!id || !name) continue;
    out.push({ id, name });
    if (out.length >= 36) break;
  }
  return out;
}

function sanitizeFavoritePlayers(raw: unknown): FavoritePlayer[] {
  if (!Array.isArray(raw)) return [];
  const out: FavoritePlayer[] = [];
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const name = typeof rec.name === 'string' ? rec.name.trim().slice(0, 80) : '';
    if (!name) continue;
    const entry: FavoritePlayer = { name };
    if (typeof rec.id === 'string' && rec.id.trim()) entry.id = rec.id.trim().slice(0, 48);
    if (typeof rec.clubName === 'string' && rec.clubName.trim()) {
      entry.clubName = rec.clubName.trim().slice(0, 80);
    }
    if (typeof rec.clubId === 'string' && rec.clubId.trim()) {
      entry.clubId = rec.clubId.trim().slice(0, 32);
    }
    if (typeof rec.photo === 'string' && rec.photo.trim()) {
      entry.photo = rec.photo.trim().slice(0, 500);
    }
    out.push(entry);
    if (out.length >= 30) break;
  }
  return out;
}

function sanitizeRustPrefsFromCloud(raw: Record<string, unknown>): RustPreferences {
  const timeFormat =
    raw.timeFormat === 'auto' || raw.timeFormat === '12h' || raw.timeFormat === '24h'
      ? raw.timeFormat
      : DEFAULT_RUST_PREFERENCES.timeFormat;
  const timezone =
    typeof raw.timezone === 'string' && raw.timezone.trim() && raw.timezone.trim().length <= 64
      ? raw.timezone.trim()
      : DEFAULT_RUST_PREFERENCES.timezone;
  const cardDensity =
    raw.cardDensity === 'comfortable' || raw.cardDensity === 'compact'
      ? raw.cardDensity
      : DEFAULT_RUST_PREFERENCES.cardDensity;
  const kickoffReminder =
    raw.kickoffReminder === 'off' ||
    raw.kickoffReminder === '0' ||
    raw.kickoffReminder === '15' ||
    raw.kickoffReminder === '30' ||
    raw.kickoffReminder === '45'
      ? raw.kickoffReminder
      : DEFAULT_RUST_PREFERENCES.kickoffReminder;
  const selectedLeagueIds = Array.isArray(raw.selectedLeagueIds)
    ? Array.from(
        new Set(
          raw.selectedLeagueIds
            .map((id) =>
              typeof id === 'string' || typeof id === 'number' ? String(id).trim() : '',
            )
            .filter((id) => id && VALID_RUST_LEAGUE_ID_SET.has(id)),
        ),
      ).slice(0, 50)
    : [...DEFAULT_RUST_PREFERENCES.selectedLeagueIds];
  return {
    timeFormat,
    timezone,
    cardDensity,
    kickoffReminder,
    selectedLeagueIds,
  };
}

function loadNotifiedMatchKeys(): Set<string> {
  try {
    const raw = window.localStorage.getItem(NOTIFIED_MATCHES_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? new Set(parsed.filter((x) => typeof x === 'string')) : new Set();
  } catch {
    return new Set();
  }
}

function saveNotifiedMatchKeys(keys: Set<string>): void {
  try {
    window.localStorage.setItem(
      NOTIFIED_MATCHES_STORAGE_KEY,
      JSON.stringify(Array.from(keys).slice(-120)),
    );
  } catch {
    // Ignore quota errors
  }
}

const SAMPLE_LINKS = [
  {
    label: 'HLS Multi-Quality Stream',
    url: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
  },
  {
    label: 'Blender Open Movie (MP4)',
    url: 'https://commondatastorage.googleapis.com/gtv-videos-bucket/sample/BigBuckBunny.mp4',
  },
  {
    label: 'Sintel Movie Page',
    url: 'https://archive.org/details/Sintel',
  },
] as const;

function loadHistory(): HistoryEntry[] {
  try {
    const raw = window.localStorage.getItem(HISTORY_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function saveHistory(entries: HistoryEntry[]): void {
  try {
    window.localStorage.setItem(HISTORY_STORAGE_KEY, JSON.stringify(entries.slice(0, 40)));
  } catch {
    // Ignore storage quota errors
  }
}

export function App() {
  const [watchParams, setWatchParams] = useState<{
    streamUrl: string;
    title: string;
    useRelay: boolean;
    format?: ExtractedVideo['format'];
    ref?: string;
  } | null>(() => {
    if (typeof window === 'undefined') return null;
    const params = new URLSearchParams(window.location.search);
    const watch = params.get('watch');
    if (!watch) return null;
    const fmt = params.get('fmt') as ExtractedVideo['format'] | null;
    const ref = params.get('ref') || undefined;
    return {
      streamUrl: watch,
      title: params.get('title') || 'Ad-Free Stream',
      useRelay: params.get('relay') === '1',
      format: fmt || undefined,
      ref,
    };
  });

  const [section, setSection] = useState<AppSection>('browse');
  const [settings, setSettings] = useState<AppSettings>(() => loadSavedSettings());

  // Auth & profile state
  const [firebaseUser, setFirebaseUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [needsUsernameSetup, setNeedsUsernameSetup] = useState(false);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authRedirectError, setAuthRedirectError] = useState<string | null>(null);

  // Extractor state
  const [urlInput, setUrlInput] = useState('');
  const [loading, setLoading] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [result, setResult] = useState<InspectResult | null>(null);
  const [activeVideo, setActiveVideo] = useState<ExtractedVideo | null>(null);
  const [filter, setFilter] = useState<MediaFilter>('all');

  // Watch history state
  const [history, setHistory] = useState<HistoryEntry[]>(() => loadHistory());

  // Modals & Live links state
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [supportOpen, setSupportOpen] = useState(false);
  const [installGuideOpen, setInstallGuideOpen] = useState(false);
  const [castModalOpen, setCastModalOpen] = useState(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [asyncBoundaryError, setAsyncBoundaryError] = useState<Error | null>(null);
  const [showIntro, setShowIntro] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    if (new URLSearchParams(window.location.search).get('watch')) return false;
    return shouldShowNetflixIntro();
  });
  const [pendingUpdate, setPendingUpdate] = useState<AppUpdateInfo | null>(null);
  const [relayCodeModalOpen, setRelayCodeModalOpen] = useState(false);
  const [relayPass, setRelayPass] = useState<{ active: boolean; boundUrl: string | null }>({
    active: false,
    boundUrl: null,
  });
  const pendingRelayVideoUrlRef = useRef<string | null>(null);
  const relayReleaseTimerRef = useRef<number | null>(null);

  // Check GitHub Releases for app updates quietly after the opening intro finishes
  useEffect(() => {
    if (watchParams || showIntro || !settings.showUpdates) return;
    let active = true;
    const timer = window.setTimeout(() => {
      void checkForAppUpdate().then((info) => {
        if (active && info?.hasUpdate) {
          setPendingUpdate(info);
        }
      });
    }, 900);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [watchParams, showIntro, settings.showUpdates]);

  const handleManualUpdateCheck = useCallback(async (): Promise<
    'found' | 'up-to-date' | 'unavailable'
  > => {
    const info = await checkForAppUpdate();
    if (!info) return 'unavailable';
    if (info.hasUpdate) {
      setPendingUpdate(info);
      return 'found';
    }
    return 'up-to-date';
  }, []);
  const [liveLinkInput, setLiveLinkInput] = useState('');
  const [liveResult, setLiveResult] = useState<InspectResult | null>(null);
  const [liveVideo, setLiveVideo] = useState<ExtractedVideo | null>(null);
  const [liveLinkError, setLiveLinkError] = useState<string | null>(null);
  const [liveLinkLoading, setLiveLinkLoading] = useState(false);
  const [castTargetVideo, setCastTargetVideo] = useState<ExtractedVideo | null>(null);
  const [videoElement, setVideoElement] = useState<HTMLVideoElement | null>(null);

  // Cross-section navigation helpers
  const [browsePlayRequest, setBrowsePlayRequest] = useState<{
    url: string;
    title?: string;
    source?: CatalogSourceId;
    posterUrl?: string;
    nonce: number;
  } | null>(null);
  const [pendingShareMovie, setPendingShareMovie] = useState<{
    title: string;
    url: string;
  } | null>(null);
  const [externalRustMatchRequest, setExternalRustMatchRequest] = useState<{
    match: SportsMatchItem;
    nonce: number;
  } | null>(null);
  const [pendingFriendshipId, setPendingFriendshipId] = useState<string | null>(null);
  const activeChatFriendshipIdRef = useRef<string | null>(null);
  const sectionRef = useRef<AppSection>(section);

  useEffect(() => {
    sectionRef.current = section;
  }, [section]);

  // Favorite Teams/Leagues/Players, Rust Preferences & Notifications state
  const [favoriteTeams, setFavoriteTeams] = useState<FavoriteTeam[]>(() => loadFavoriteTeams());
  const [favoriteLeagues, setFavoriteLeagues] = useState<FavoriteLeague[]>(() =>
    loadFavoriteLeagues(),
  );
  const [favoritePlayers, setFavoritePlayers] = useState<FavoritePlayer[]>(() =>
    loadFavoritePlayers(),
  );
  const [rustPreferences, setRustPreferences] = useState<RustPreferences>(() =>
    loadRustPreferences(),
  );
  const [notifications, setNotifications] = useState<NotificationItem[]>(() =>
    loadNotifications(),
  );
  const [toasts, setToasts] = useState<NotificationItem[]>([]);
  const [browserPermission, setBrowserPermission] = useState<BrowserNotifPermission>(() =>
    getBrowserNotificationPermission(),
  );
  const [acceptedFriendships, setAcceptedFriendships] = useState<FriendshipItem[]>([]);
  const seenMessageIdsRef = useRef<Set<string>>(new Set());
  const initializedChatIdsRef = useRef<Set<string>>(new Set());
  const notifiedMatchKeysRef = useRef<Set<string>>(loadNotifiedMatchKeys());
  const sportsPrefsHydratedUidRef = useRef<string | null>(null);
  const sportsPrefsSaveTimerRef = useRef<number | null>(null);
  const suppressNextSportsPrefsSyncRef = useRef(false);

  useEffect(() => {
    saveNotifications(notifications);
  }, [notifications]);

  const pushNotification = useCallback((item: Omit<NotificationItem, 'read'>) => {
    const fullItem: NotificationItem = { ...item, read: false };
    setNotifications((prev) => {
      if (prev.some((n) => n.id === fullItem.id)) return prev;
      return [fullItem, ...prev].slice(0, 40);
    });
    setToasts((prev) => {
      if (prev.some((t) => t.id === fullItem.id)) return prev;
      return [fullItem, ...prev].slice(0, 3);
    });
    window.setTimeout(() => {
      setToasts((prev) => prev.filter((t) => t.id !== fullItem.id));
    }, 7500);
  }, []);

  const handleSendTestNotification = useCallback(() => {
    const title = 'StreamVault Alerts Active';
    const body = hasNativeStreamRelay()
      ? 'Native phone notifications are working for live matches, kickoffs, and messages.'
      : 'Notifications are working for favorite team kickoffs, live matches, and messages.';
    const key = `test_${Date.now()}`;
    pushNotification({
      id: key,
      kind: 'system',
      title,
      body,
      createdAtMs: Date.now(),
    });
    showBrowserNotification(title, body, {
      tag: 'sv_test_alert',
      channel: 'streamvault_alerts',
    });
  }, [pushNotification]);

  const handleSyncPermission = useCallback(() => {
    void syncAppNotificationPermission()
      .then((perm) => setBrowserPermission(perm))
      .catch(() => {});
  }, []);

  const handleRequestBrowserPermission = useCallback(() => {
    void requestAppNotificationPermission()
      .then((perm) => {
        setBrowserPermission(perm);
        if (perm === 'granted') {
          const title = 'Notifications Enabled';
          const body = hasNativeStreamRelay()
            ? 'You will now receive phone alerts for favorite team kickoffs and messages.'
            : 'You will now receive alerts for favorite team kickoffs and messages.';
          pushNotification({
            id: `enabled_${Date.now()}`,
            kind: 'system',
            title,
            body,
            createdAtMs: Date.now(),
          });
          showBrowserNotification(title, body, {
            tag: 'sv_alerts_enabled',
            channel: 'streamvault_alerts',
          });
        }
      })
      .catch(() => setBrowserPermission(getBrowserNotificationPermission()));
  }, [pushNotification]);

  // Keep native Android notification permission state synced & wire tap deep-linking
  useEffect(() => {
    if (!hasNativeStreamRelay()) return;
    let active = true;
    void syncAppNotificationPermission().then((perm) => {
      if (active) setBrowserPermission(perm);
    });
    let cleanup: (() => void) | null = null;
    void addNativeNotificationTapListener((payload) => {
      if (!active) return;
      if (payload.kind === 'message') {
        if (payload.friendshipId) {
          setPendingFriendshipId(payload.friendshipId);
        }
        setSection('friends');
      } else if (payload.matchId && payload.homeTeam && payload.awayTeam) {
        setSection('browse');
        setExternalRustMatchRequest({
          match: {
            id: payload.matchId,
            homeTeam: payload.homeTeam,
            awayTeam: payload.awayTeam,
            competition: payload.competition || 'Football',
            sport: 'Football',
            status: payload.kind === 'match-live' ? 'live' : 'upcoming',
            statusText: payload.kind === 'match-live' ? 'LIVE' : 'Upcoming',
            startTime: payload.startTime || new Date().toISOString(),
            isFeatured: false,
          },
          nonce: Date.now(),
        });
      }
    }).then((unsub) => {
      if (active) {
        cleanup = unsub;
      } else {
        unsub?.();
      }
    });
    return () => {
      active = false;
      cleanup?.();
    };
  }, []);

  const handleToggleFavoriteTeam = useCallback((team: FavoriteTeam) => {
    setFavoriteTeams((prev) => {
      const exists = prev.some((t) => t.name.toLowerCase() === team.name.toLowerCase());
      const next = exists
        ? prev.filter((t) => t.name.toLowerCase() !== team.name.toLowerCase())
        : [team, ...prev].slice(0, 30);
      saveFavoriteTeams(next);
      return next;
    });
  }, []);

  const handleToggleFavoriteLeague = useCallback((league: FavoriteLeague) => {
    setFavoriteLeagues((prev) => {
      const exists = prev.some((l) => l.id === league.id);
      const next = exists
        ? prev.filter((l) => l.id !== league.id)
        : [league, ...prev].slice(0, 36);
      saveFavoriteLeagues(next);
      return next;
    });
  }, []);

  const handleToggleFavoritePlayer = useCallback((player: FavoritePlayer) => {
    setFavoritePlayers((prev) => {
      const key = (player.id || player.name).toLowerCase();
      const exists = prev.some((p) => (p.id || p.name).toLowerCase() === key);
      const next = exists
        ? prev.filter((p) => (p.id || p.name).toLowerCase() !== key)
        : [player, ...prev].slice(0, 30);
      saveFavoritePlayers(next);
      return next;
    });
  }, []);

  const handleUpdateRustPreferences = useCallback((next: RustPreferences) => {
    setRustPreferences(next);
    saveRustPreferences(next);
  }, []);

  const handleOpenNotification = useCallback((item: NotificationItem) => {
    setNotifications((prev) => prev.map((n) => (n.id === item.id ? { ...n, read: true } : n)));
    setToasts((prev) => prev.filter((t) => t.id !== item.id));
    if (item.kind === 'message') {
      if (item.friendshipId) {
        setPendingFriendshipId(item.friendshipId);
      }
      setSection('friends');
    } else if (item.match) {
      setSection('browse');
      setExternalRustMatchRequest({ match: item.match, nonce: Date.now() });
    }
  }, []);

  const unreadCount = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications],
  );
  const unreadChatCount = useMemo(
    () => notifications.filter((n) => !n.read && n.kind === 'message').length,
    [notifications],
  );

  const activeTheme = APP_THEMES.find((t) => t.id === settings.themeId) || APP_THEMES[0];
  const activeBanner =
    BANNER_ARTWORKS.find((b) => b.id === settings.bannerId) || BANNER_ARTWORKS[0];

  useEffect(() => {
    applyThemeToDocument(activeTheme);
  }, [activeTheme]);

  // Handle mobile redirect sign-in results cleanly on page return
  useEffect(() => {
    void getRedirectResult(auth)
      .then((res) => {
        if (res?.user) {
          setAuthRedirectError(null);
        }
      })
      .catch((err: unknown) => {
        const msg = err instanceof Error ? err.message : String(err);
        if (msg) {
          setAuthRedirectError(msg);
          setAuthModalOpen(true);
        }
      });
  }, []);

  // Auth listener + user profile, avatar & watch history hydration
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (user) => {
      setFirebaseUser(user);
      if (!user) {
        setProfile(null);
        setNeedsUsernameSetup(false);
        setHistory(loadHistory());
        sportsPrefsHydratedUidRef.current = null;
        if (sportsPrefsSaveTimerRef.current !== null) {
          window.clearTimeout(sportsPrefsSaveTimerRef.current);
          sportsPrefsSaveTimerRef.current = null;
        }
        setAuthReady(true);
        return;
      }

      try {
        const userSnap = await getDoc(doc(db, 'users', user.uid));
        if (userSnap.exists()) {
          const baseProfile = userSnap.data() as UserProfile;
          let avatarData: string | undefined;
          try {
            const avatarSnap = await getDoc(doc(db, 'avatars', user.uid));
            if (avatarSnap.exists()) {
              const raw = (avatarSnap.data() as { avatarData?: unknown }).avatarData;
              if (typeof raw === 'string') avatarData = raw;
            }
          } catch {
            // Optional avatar doc
          }
          setProfile({ ...baseProfile, avatarData });
          setNeedsUsernameSetup(false);
        } else {
          setProfile(null);
          setNeedsUsernameSetup(true);
        }

        try {
          const histSnap = await getDocs(
            query(
              collection(db, 'users', user.uid, 'watchHistory'),
              where('ownerId', '==', user.uid),
              limit(40),
            ),
          );
          const cloudHistory: HistoryEntry[] = histSnap.docs.map((d) => {
            const data = d.data() as Record<string, unknown>;
            const ts = data.watchedAt as { toMillis?: () => number } | undefined;
            return {
              id: String(data.id || d.id),
              url: String(data.url || ''),
              pageTitle: String(data.title || 'Untitled'),
              siteName: String(data.siteName || 'StreamVault'),
              source:
                data.source === 'horizon' || data.source === 'sodium' || data.source === 'rust'
                  ? data.source
                  : 'extractor',
              videoCount: Number(data.videoCount || 0),
              imageCount: Number(data.imageCount || 0),
              thumbnailUrl: typeof data.posterUrl === 'string' ? data.posterUrl : undefined,
              inspectedAt: ts?.toMillis ? ts.toMillis() : Date.now(),
            };
          });
          cloudHistory.sort((a, b) => b.inspectedAt - a.inspectedAt);
          setHistory(cloudHistory);
          saveHistory(cloudHistory);
        } catch {
          // Keep local history fallback if cloud history query fails transiently
        }

        // Hydrate favorite clubs, leagues, players & sports preferences from Firestore (survives reinstalls & syncs across devices)
        try {
          const prefsRef = doc(db, 'users', user.uid, 'sportsPrefs', 'default');
          const prefsSnap = await getDoc(prefsRef);
          if (prefsSnap.exists()) {
            const data = prefsSnap.data() as Record<string, unknown>;
            const cloudTeams = sanitizeFavoriteTeams(data.favoriteTeams);
            const cloudLeagues = sanitizeFavoriteLeagues(data.favoriteLeagues);
            const cloudPlayers = sanitizeFavoritePlayers(data.favoritePlayers);
            const cloudRustPrefs = sanitizeRustPrefsFromCloud(data);
            suppressNextSportsPrefsSyncRef.current = true;
            setFavoriteTeams(cloudTeams);
            saveFavoriteTeams(cloudTeams);
            setFavoriteLeagues(cloudLeagues);
            saveFavoriteLeagues(cloudLeagues);
            setFavoritePlayers(cloudPlayers);
            saveFavoritePlayers(cloudPlayers);
            setRustPreferences(cloudRustPrefs);
            saveRustPreferences(cloudRustPrefs);
          } else {
            const localTeams = sanitizeFavoriteTeams(loadFavoriteTeams());
            const localLeagues = sanitizeFavoriteLeagues(loadFavoriteLeagues());
            const localPlayers = sanitizeFavoritePlayers(loadFavoritePlayers());
            const localPrefs = sanitizeRustPrefsFromCloud(
              loadRustPreferences() as unknown as Record<string, unknown>,
            );
            const hasLocalData =
              localTeams.length > 0 ||
              localLeagues.length > 0 ||
              localPlayers.length > 0 ||
              localPrefs.timeFormat !== DEFAULT_RUST_PREFERENCES.timeFormat ||
              localPrefs.timezone !== DEFAULT_RUST_PREFERENCES.timezone ||
              localPrefs.cardDensity !== DEFAULT_RUST_PREFERENCES.cardDensity ||
              localPrefs.kickoffReminder !== DEFAULT_RUST_PREFERENCES.kickoffReminder ||
              localPrefs.selectedLeagueIds.join(',') !==
                DEFAULT_RUST_PREFERENCES.selectedLeagueIds.join(',');
            if (hasLocalData) {
              await setDoc(prefsRef, {
                ownerId: user.uid,
                favoriteTeams: localTeams,
                favoriteLeagues: localLeagues,
                favoritePlayers: localPlayers,
                timeFormat: localPrefs.timeFormat,
                timezone: localPrefs.timezone,
                cardDensity: localPrefs.cardDensity,
                kickoffReminder: localPrefs.kickoffReminder,
                selectedLeagueIds: localPrefs.selectedLeagueIds,
                updatedAt: serverTimestamp(),
              });
            }
          }
          sportsPrefsHydratedUidRef.current = user.uid;
        } catch {
          // Keep localStorage favorites working if offline or rules not yet updated
          sportsPrefsHydratedUidRef.current = user.uid;
        }
      } catch (err) {
        try {
          handleFirestoreError(err, OperationType.GET, `users/${user.uid}`);
        } catch (wrapped) {
          setAsyncBoundaryError(
            wrapped instanceof Error ? wrapped : new Error(String(wrapped)),
          );
        }
      } finally {
        setAuthReady(true);
      }
    });

    return unsub;
  }, []);

  // Debounced cloud sync whenever favorites or sports preferences change while signed in
  useEffect(() => {
    const uid = firebaseUser?.uid;
    if (!uid || sportsPrefsHydratedUidRef.current !== uid) return;
    if (suppressNextSportsPrefsSyncRef.current) {
      suppressNextSportsPrefsSyncRef.current = false;
      return;
    }

    if (sportsPrefsSaveTimerRef.current !== null) {
      window.clearTimeout(sportsPrefsSaveTimerRef.current);
    }

    sportsPrefsSaveTimerRef.current = window.setTimeout(() => {
      sportsPrefsSaveTimerRef.current = null;
      const prefsPath = `users/${uid}/sportsPrefs/default`;
      const cleanTeams = sanitizeFavoriteTeams(favoriteTeams);
      const cleanLeagues = sanitizeFavoriteLeagues(favoriteLeagues);
      const cleanPlayers = sanitizeFavoritePlayers(favoritePlayers);
      const cleanPrefs = sanitizeRustPrefsFromCloud(
        rustPreferences as unknown as Record<string, unknown>,
      );

      void setDoc(doc(db, 'users', uid, 'sportsPrefs', 'default'), {
        ownerId: uid,
        favoriteTeams: cleanTeams,
        favoriteLeagues: cleanLeagues,
        favoritePlayers: cleanPlayers,
        timeFormat: cleanPrefs.timeFormat,
        timezone: cleanPrefs.timezone,
        cardDensity: cleanPrefs.cardDensity,
        kickoffReminder: cleanPrefs.kickoffReminder,
        selectedLeagueIds: cleanPrefs.selectedLeagueIds,
        updatedAt: serverTimestamp(),
      }).catch((err) => {
        try {
          handleFirestoreError(err, OperationType.WRITE, prefsPath);
        } catch {
          // Keep localStorage copy safe if offline
        }
      });
    }, 1200);

    return () => {
      if (sportsPrefsSaveTimerRef.current !== null) {
        window.clearTimeout(sportsPrefsSaveTimerRef.current);
        sportsPrefsSaveTimerRef.current = null;
      }
    };
  }, [firebaseUser?.uid, favoriteTeams, favoriteLeagues, favoritePlayers, rustPreferences]);

  // Watch accepted friendships (bounded) to power real-time chat message notifications
  useEffect(() => {
    if (!authReady || !firebaseUser || !profile) {
      setAcceptedFriendships([]);
      seenMessageIdsRef.current.clear();
      initializedChatIdsRef.current.clear();
      return;
    }

    const uid = firebaseUser.uid;
    const mapA = new Map<string, FriendshipItem>();
    const mapB = new Map<string, FriendshipItem>();

    const syncAccepted = () => {
      const merged = new Map<string, FriendshipItem>();
      mapA.forEach((v, k) => merged.set(k, v));
      mapB.forEach((v, k) => merged.set(k, v));
      const list = Array.from(merged.values())
        .filter((f) => f.status === 'accepted')
        .slice(0, 10);
      setAcceptedFriendships(list);
    };

    const unsubA = onSnapshot(
      query(collection(db, 'friendships'), where('userA', '==', uid), limit(25)),
      (snap) => {
        mapA.clear();
        for (const d of snap.docs) {
          const item = d.data() as FriendshipItem;
          mapA.set(item.id, item);
        }
        syncAccepted();
      },
      () => {
        // Silently ignore background listener errors
      },
    );

    const unsubB = onSnapshot(
      query(collection(db, 'friendships'), where('userB', '==', uid), limit(25)),
      (snap) => {
        mapB.clear();
        for (const d of snap.docs) {
          const item = d.data() as FriendshipItem;
          mapB.set(item.id, item);
        }
        syncAccepted();
      },
      () => {
        // Silently ignore background listener errors
      },
    );

    return () => {
      unsubA();
      unsubB();
    };
  }, [authReady, firebaseUser, profile]);

  // Listen for NEW incoming messages on accepted friendships and trigger in-app + browser notifications
  useEffect(() => {
    if (!authReady || !firebaseUser || acceptedFriendships.length === 0) return;

    const myUid = firebaseUser.uid;
    const unsubs = acceptedFriendships.map((f) => {
      const fid = f.id;
      const friendName = f.userA === myUid ? f.userBDisplayName : f.userADisplayName;
      const q = query(
        collection(db, 'friendships', fid, 'messages'),
        where('friendshipId', '==', fid),
        limit(20),
      );

      return onSnapshot(
        q,
        (snap) => {
          const initialized = initializedChatIdsRef.current.has(fid);
          if (!initialized) {
            for (const d of snap.docs) {
              seenMessageIdsRef.current.add(d.id);
            }
            initializedChatIdsRef.current.add(fid);
            return;
          }

          for (const change of snap.docChanges()) {
            if (change.type !== 'added') continue;
            const docId = change.doc.id;
            if (seenMessageIdsRef.current.has(docId)) continue;
            seenMessageIdsRef.current.add(docId);

            const data = change.doc.data() as Record<string, unknown>;
            const senderId = String(data.senderId || '');
            if (!senderId || senderId === myUid) continue;

            // Skip popping an alert if user is already actively reading this exact conversation
            if (
              sectionRef.current === 'friends' &&
              activeChatFriendshipIdRef.current === fid &&
              !document.hidden
            ) {
              continue;
            }

            const text = String(data.text || '').trim();
            const sharedTitle =
              typeof data.sharedMovieTitle === 'string' ? data.sharedMovieTitle.trim() : '';
            const body = sharedTitle ? `Shared "${sharedTitle}"${text ? ` · ${text}` : ''}` : text || 'Sent a message';
            const title = `Message from ${friendName || `@${String(data.senderUsername || 'friend')}`}`;

            pushNotification({
              id: `msg_${docId}`,
              kind: 'message',
              title,
              body,
              createdAtMs: Date.now(),
              friendshipId: fid,
            });
            showBrowserNotification(title, body, {
              tag: `sv_msg_${fid}`,
              channel: 'streamvault_alerts',
              payload: { kind: 'message', friendshipId: fid },
              onClick: () => {
                setPendingFriendshipId(fid);
                setSection('friends');
              },
            });
          }
        },
        () => {
          // Silently skip transient message listener denials
        },
      );
    });

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [authReady, firebaseUser, acceptedFriendships, pushNotification]);

  // Clear unread chat notifications when the user opens Friends
  useEffect(() => {
    if (section !== 'friends') return;
    setNotifications((prev) =>
      prev.map((n) => (n.kind === 'message' && !n.read ? { ...n, read: true } : n)),
    );
  }, [section]);

  // Check Rust live & upcoming matches for Favorite Team & Player kickoff alerts (on mount + every 3 mins)
  useEffect(() => {
    const hasPlayerClubs = favoritePlayers.some((p) => Boolean(p.clubName));
    if ((favoriteTeams.length === 0 && !hasPlayerClubs) || rustPreferences.kickoffReminder === 'off') {
      return;
    }

    let cancelled = false;
    const favClubNames = [
      ...favoriteTeams.map((t) => t.name),
      ...favoritePlayers.map((p) => p.clubName).filter((c): c is string => Boolean(c)),
    ];
    const leadMins = Number(rustPreferences.kickoffReminder);

    const checkFavoriteMatches = async () => {
      try {
        const data = await safeFetchJson<CatalogResponse>(
          '/api/catalog?source=rust&category=all',
        );
        if (cancelled) return;
        const matches = data.sportsMatches || [];
        const now = Date.now();
        let keysChanged = false;

        for (const match of matches) {
          const matchedTeam = favClubNames.find(
            (name) =>
              doesFavoriteTeamMatch(name, match.homeTeam) ||
              doesFavoriteTeamMatch(name, match.awayTeam),
          );
          if (!matchedTeam) continue;
          const canWatch = match.isFeatured || Boolean(match.liveStreams?.length);

          if (match.status === 'live') {
            const key = `live_${match.id}`;
            if (!notifiedMatchKeysRef.current.has(key)) {
              notifiedMatchKeysRef.current.add(key);
              keysChanged = true;
              const title = `LIVE NOW: ${match.homeTeam} vs ${match.awayTeam}`;
              const body = canWatch
                ? `${match.competition} · Tap to watch live channels`
                : `${match.competition} · Live score update`;
              pushNotification({
                id: key,
                kind: 'match-live',
                title,
                body,
                createdAtMs: now,
                match,
                iconUrl: match.homeLogo || match.awayLogo,
              });
              showBrowserNotification(title, body, {
                tag: key,
                icon: match.homeLogo || match.awayLogo,
                channel: 'streamvault_matches',
                payload: {
                  kind: 'match-live',
                  matchId: match.id,
                  homeTeam: match.homeTeam,
                  awayTeam: match.awayTeam,
                  competition: match.competition,
                  startTime: match.startTime,
                },
                onClick: () => {
                  setSection('browse');
                  setExternalRustMatchRequest({ match, nonce: Date.now() });
                },
              });
            }
          } else if (match.status === 'upcoming' && leadMins > 0) {
            const startMs = Date.parse(match.startTime);
            const minsUntil = (startMs - now) / 60000;
            if (Number.isFinite(startMs) && minsUntil > 0 && minsUntil <= leadMins) {
              const key = `soon_${match.id}`;
              if (!notifiedMatchKeysRef.current.has(key)) {
                notifiedMatchKeysRef.current.add(key);
                keysChanged = true;
                const minsLabel = Math.max(1, Math.round(minsUntil));
                const title = `Starting in ${minsLabel}m: ${match.homeTeam} vs ${match.awayTeam}`;
                const body = canWatch
                  ? `${match.competition} · Featured live stream ready soon`
                  : `${match.competition} · Get ready for kickoff`;
                pushNotification({
                  id: key,
                  kind: 'match-soon',
                  title,
                  body,
                  createdAtMs: now,
                  match,
                  iconUrl: match.homeLogo || match.awayLogo,
                });
                showBrowserNotification(title, body, {
                  tag: key,
                  icon: match.homeLogo || match.awayLogo,
                  channel: 'streamvault_matches',
                  payload: {
                    kind: 'match-soon',
                    matchId: match.id,
                    homeTeam: match.homeTeam,
                    awayTeam: match.awayTeam,
                    competition: match.competition,
                    startTime: match.startTime,
                  },
                  onClick: () => {
                    setSection('browse');
                    setExternalRustMatchRequest({ match, nonce: Date.now() });
                  },
                });
              }
            } else if (
              hasNativeStreamRelay() &&
              Number.isFinite(startMs) &&
              leadMins >= 0 &&
              minsUntil > leadMins &&
              minsUntil <= 24 * 60
            ) {
              // Schedule a native Android kickoff alarm (including at-kickoff when leadMins === 0)
              const schedKey = `sched_${match.id}_${leadMins}`;
              if (!notifiedMatchKeysRef.current.has(schedKey)) {
                notifiedMatchKeysRef.current.add(schedKey);
                keysChanged = true;
                const triggerAtMs = startMs - leadMins * 60000;
                void scheduleNativeNotification({
                  key: schedKey,
                  title:
                    leadMins > 0
                      ? `Starting in ${leadMins}m: ${match.homeTeam} vs ${match.awayTeam}`
                      : `Kickoff now: ${match.homeTeam} vs ${match.awayTeam}`,
                  body: canWatch
                    ? `${match.competition} · Featured live stream ready`
                    : `${match.competition} · Match is starting now`,
                  triggerAtMs,
                  channel: 'streamvault_matches',
                  payload: {
                    kind: leadMins === 0 ? 'match-live' : 'match-soon',
                    matchId: match.id,
                    homeTeam: match.homeTeam,
                    awayTeam: match.awayTeam,
                    competition: match.competition,
                    startTime: match.startTime,
                  },
                });
              }
            }
          }
        }

        if (keysChanged) {
          saveNotifiedMatchKeys(notifiedMatchKeysRef.current);
        }
      } catch {
        // Ignore transient network errors during background alert check
      }
    };

    void checkFavoriteMatches();
    const timer = window.setInterval(() => void checkFavoriteMatches(), 3 * 60 * 1000);
    return () => {
      cancelled = true;
      window.clearInterval(timer);
    };
  }, [favoriteTeams, favoritePlayers, rustPreferences.kickoffReminder, pushNotification]);

  const handleUpdateSettings = useCallback((next: AppSettings) => {
    setSettings(next);
    saveSettings(next);
  }, []);

  const isRelayOwner = isRelayOwnerProfile(profile);
  const effectiveUseRelay = isRelayOwner ? settings.useRelay : relayPass.active;

  const consumeRelayPass = useCallback(
    (notify = true) => {
      if (relayReleaseTimerRef.current !== null) {
        window.clearTimeout(relayReleaseTimerRef.current);
        relayReleaseTimerRef.current = null;
      }
      setRelayPass((prev) => {
        if (!prev.active) return prev;
        if (notify) {
          pushNotification({
            id: `relay_ended_${Date.now()}`,
            kind: 'system',
            title: 'Back in Direct mode',
            body: 'Your one-time Server Relay watch has ended.',
            createdAtMs: Date.now(),
          });
        }
        return { active: false, boundUrl: null };
      });
    },
    [pushNotification],
  );

  const handleToggleRelay = useCallback(
    (videoUrl?: string) => {
      if (isRelayOwner) {
        handleUpdateSettings({ ...settings, useRelay: !settings.useRelay });
        return;
      }
      if (relayPass.active) {
        consumeRelayPass(true);
        return;
      }
      pendingRelayVideoUrlRef.current = videoUrl ?? null;
      setRelayCodeModalOpen(true);
    },
    [isRelayOwner, settings, handleUpdateSettings, relayPass.active, consumeRelayPass],
  );

  const handleSettingsRelayToggle = useCallback(
    (nextRelay: boolean) => {
      if (isRelayOwner) {
        handleUpdateSettings({ ...settings, useRelay: nextRelay });
        return;
      }
      if (!nextRelay) {
        consumeRelayPass(false);
        return;
      }
      pendingRelayVideoUrlRef.current = null;
      setSettingsOpen(false);
      setRelayCodeModalOpen(true);
    },
    [isRelayOwner, settings, handleUpdateSettings, consumeRelayPass],
  );

  const handleRelaySessionBind = useCallback(
    (videoUrl: string) => {
      if (isRelayOwner) return;
      if (relayReleaseTimerRef.current !== null) {
        window.clearTimeout(relayReleaseTimerRef.current);
        relayReleaseTimerRef.current = null;
      }
      setRelayPass((prev) => {
        if (!prev.active) return prev;
        if (!prev.boundUrl) {
          return { active: true, boundUrl: videoUrl };
        }
        if (prev.boundUrl !== videoUrl) {
          pushNotification({
            id: `relay_switched_${Date.now()}`,
            kind: 'system',
            title: 'Back in Direct mode',
            body: 'Your one-time Server Relay code applied to the previous watch only.',
            createdAtMs: Date.now(),
          });
          return { active: false, boundUrl: null };
        }
        return prev;
      });
    },
    [isRelayOwner, pushNotification],
  );

  const handleRelaySessionEnd = useCallback(
    (videoUrl: string) => {
      if (isRelayOwner) return;
      if (relayReleaseTimerRef.current !== null) {
        window.clearTimeout(relayReleaseTimerRef.current);
      }
      relayReleaseTimerRef.current = window.setTimeout(() => {
        relayReleaseTimerRef.current = null;
        setRelayPass((prev) => {
          if (!prev.active || prev.boundUrl !== videoUrl) return prev;
          return { active: false, boundUrl: null };
        });
      }, 700);
    },
    [isRelayOwner],
  );

  const recordWatchedItem = useCallback(
    (
      payload: InspectResult,
      sourceOrigin: 'horizon' | 'sodium' | 'rust' | 'extractor',
      posterOverride?: string,
    ) => {
      const targetUrl = (payload.finalUrl || payload.sourceUrl).slice(0, BLUEPRINT_LIMITS.urlMax);
      const itemId = urlToItemId(targetUrl);
      const title = (payload.pageTitle?.trim() || 'Untitled').slice(0, BLUEPRINT_LIMITS.titleMax);
      const siteName = (payload.siteName?.trim() || 'StreamVault').slice(
        0,
        BLUEPRINT_LIMITS.siteNameMax,
      );
      const posterUrl = (
        posterOverride ||
        payload.images[0]?.url ||
        payload.videos[0]?.posterUrl ||
        ''
      ).slice(0, BLUEPRINT_LIMITS.urlMax);

      const nextEntry: HistoryEntry = {
        id: itemId,
        url: targetUrl,
        pageTitle: title,
        siteName,
        source: sourceOrigin,
        videoCount: payload.videos.length,
        imageCount: payload.images.length,
        thumbnailUrl: posterUrl || undefined,
        inspectedAt: Date.now(),
      };

      setHistory((prev) => {
        const deduped = prev.filter((item) => item.url !== nextEntry.url);
        const updated = [nextEntry, ...deduped].slice(0, 40);
        saveHistory(updated);
        return updated;
      });

      if (firebaseUser && profile) {
        const histDoc: Record<string, unknown> = {
          id: itemId,
          ownerId: firebaseUser.uid,
          url: targetUrl,
          title,
          siteName,
          source: sourceOrigin,
          videoCount: Math.min(1000, payload.videos.length),
          imageCount: Math.min(1000, payload.images.length),
          watchedAt: serverTimestamp(),
        };
        if (posterUrl) histDoc.posterUrl = posterUrl;

        void setDoc(doc(db, 'users', firebaseUser.uid, 'watchHistory', itemId), histDoc).catch(
          (err) => {
            try {
              handleFirestoreError(
                err,
                OperationType.WRITE,
                `users/${firebaseUser.uid}/watchHistory/${itemId}`,
              );
            } catch {
              // History still saved locally
            }
          },
        );

        if (profile.shareWatchHistory) {
          const sharedDoc: Record<string, unknown> = {
            id: itemId,
            ownerId: firebaseUser.uid,
            ownerUsername: profile.username,
            title,
            siteName,
            source: sourceOrigin,
            pageUrl: targetUrl,
            watchedAt: serverTimestamp(),
          };
          if (posterUrl) sharedDoc.posterUrl = posterUrl;

          void setDoc(doc(db, 'users', firebaseUser.uid, 'sharedWatches', itemId), sharedDoc).catch(
            (err) => {
              try {
                handleFirestoreError(
                  err,
                  OperationType.WRITE,
                  `users/${firebaseUser.uid}/sharedWatches/${itemId}`,
                );
              } catch {
                // Shared feed sync is best-effort
              }
            },
          );
        }
      }
    },
    [firebaseUser, profile],
  );

  const handleDeleteOneHistory = useCallback(
    async (entry: HistoryEntry) => {
      const itemId = entry.id || urlToItemId(entry.url);
      setHistory((prev) => {
        const next = prev.filter((item) => item.url !== entry.url && (item.id || '') !== itemId);
        saveHistory(next);
        return next;
      });

      if (firebaseUser) {
        try {
          await deleteDoc(doc(db, 'users', firebaseUser.uid, 'watchHistory', itemId));
        } catch (err) {
          try {
            handleFirestoreError(
              err,
              OperationType.DELETE,
              `users/${firebaseUser.uid}/watchHistory/${itemId}`,
            );
          } catch {
            // Best-effort cloud delete
          }
        }

        // Also clean up corresponding sharedWatches entry if any
        await deleteDoc(doc(db, 'users', firebaseUser.uid, 'sharedWatches', itemId)).catch(() => {
          // Ignore if not present
        });
      }
    },
    [firebaseUser],
  );

  const handleClearAllHistory = useCallback(async () => {
    const snapshot = [...history];
    setHistory([]);
    saveHistory([]);

    if (firebaseUser && snapshot.length > 0) {
      await Promise.all(
        snapshot.map(async (entry) => {
          const itemId = entry.id || urlToItemId(entry.url);
          try {
            await deleteDoc(doc(db, 'users', firebaseUser.uid, 'watchHistory', itemId));
          } catch (err) {
            try {
              handleFirestoreError(
                err,
                OperationType.DELETE,
                `users/${firebaseUser.uid}/watchHistory/${itemId}`,
              );
            } catch {
              // Best-effort cloud clear
            }
          }
          await deleteDoc(doc(db, 'users', firebaseUser.uid, 'sharedWatches', itemId)).catch(
            () => {},
          );
        }),
      );
    }
  }, [firebaseUser, history]);

  const inspectUrl = useCallback(
    async (rawTarget: string) => {
      const target = rawTarget.trim();
      if (!target) {
        setErrorMessage('Paste or enter a movie, casting, video, or webpage link first.');
        return;
      }

      setSection('extractor');
      setUrlInput(target);
      setLoading(true);
      setErrorMessage(null);

      try {
        const payload = await safeFetchJson<InspectResult>(
          '/api/inspect',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: target }),
          },
          'Could not extract media from that link.',
        );

        setResult(payload);
        setActiveVideo(payload.videos[0] || null);
        setFilter(payload.videos.length === 0 && payload.images.length > 0 ? 'images' : 'all');

        recordWatchedItem(payload, 'extractor');
      } catch (err) {
        setErrorMessage(err instanceof Error ? err.message : 'Unable to inspect link.');
      } finally {
        setLoading(false);
      }
    },
    [recordWatchedItem],
  );

  const inspectLiveUrl = useCallback(
    async (rawTarget: string) => {
      const target = rawTarget.trim();
      if (!target) {
        setLiveLinkError('Paste a webpage or direct stream URL first.');
        return;
      }

      setLiveLinkInput(target);
      setLiveLinkLoading(true);
      setLiveLinkError(null);
      setLiveResult(null);
      setLiveVideo(null);

      try {
        const payload = await safeFetchJson<InspectResult>(
          '/api/inspect',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: target }),
          },
          'StreamVault could not inspect that link.',
        );

        setLiveResult(payload);

        if (payload.videos?.length) {
          setLiveVideo(payload.videos[0]);
          recordWatchedItem(payload, 'extractor');
        } else if (payload.embedCandidates?.length) {
          setLiveLinkError(
            'No top-level stream found yet — click an embedded player link below to scan inside it.',
          );
        } else {
          throw new Error(
            'No playable video stream was found on that page. Live links sometimes expire after the broadcast ends or block automated inspection.',
          );
        }
      } catch (err) {
        setLiveLinkError(err instanceof Error ? err.message : 'Unable to inspect this live link.');
      } finally {
        setLiveLinkLoading(false);
      }
    },
    [recordWatchedItem],
  );

  const handleLiveLinkSubmit = (e: FormEvent) => {
    e.preventDefault();
    void inspectLiveUrl(liveLinkInput);
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    void inspectUrl(urlInput);
  };

  const handlePasteClipboard = async () => {
    try {
      const clipText = await navigator.clipboard.readText();
      if (clipText.trim()) {
        setUrlInput(clipText.trim());
        void inspectUrl(clipText.trim());
      }
    } catch {
      setErrorMessage('Clipboard access was denied. Paste the link directly into the box.');
    }
  };

  const openCastForVideo = (video: ExtractedVideo, el?: HTMLVideoElement | null) => {
    setCastTargetVideo(video);
    if (el !== undefined) setVideoElement(el);
    setCastModalOpen(true);
  };

  const openWatchMode = (
    streamUrl: string,
    title: string,
    format?: ExtractedVideo['format'],
    ref?: string,
  ) => {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.set('watch', streamUrl);
    nextUrl.searchParams.set('title', title);
    nextUrl.searchParams.set('relay', effectiveUseRelay ? '1' : '0');
    if (format) nextUrl.searchParams.set('fmt', format);
    else nextUrl.searchParams.delete('fmt');
    if (ref) nextUrl.searchParams.set('ref', ref);
    else nextUrl.searchParams.delete('ref');
    window.history.pushState({}, '', nextUrl.toString());
    setWatchParams({ streamUrl, title, useRelay: effectiveUseRelay, format, ref });
  };

  const exitWatchMode = () => {
    const nextUrl = new URL(window.location.href);
    nextUrl.searchParams.delete('watch');
    nextUrl.searchParams.delete('title');
    nextUrl.searchParams.delete('relay');
    nextUrl.searchParams.delete('fmt');
    nextUrl.searchParams.delete('ref');
    window.history.pushState({}, '', nextUrl.toString());
    setWatchParams(null);
  };

  const handlePlayFromHistoryOrFriend = (
    url: string,
    title?: string,
    source?: 'horizon' | 'sodium' | 'rust' | 'extractor',
    posterUrl?: string,
  ) => {
    if (source === 'horizon' || source === 'sodium' || source === 'rust') {
      setSection('browse');
      setBrowsePlayRequest({
        url,
        title,
        source,
        posterUrl,
        nonce: Date.now(),
      });
    } else {
      void inspectUrl(url);
    }
  };

  if (asyncBoundaryError) {
    throw asyncBoundaryError;
  }

  if (watchParams) {
    return (
      <WatchReceiver
        streamUrl={watchParams.streamUrl}
        title={watchParams.title}
        initialUseRelay={watchParams.useRelay}
        initialFormat={watchParams.format}
        initialRef={watchParams.ref}
        onExitReceiver={exitWatchMode}
      />
    );
  }

  const navItems: Array<{ id: AppSection; label: string; icon: typeof Compass; badge?: number }> = [
    { id: 'browse', label: 'Browse', icon: Compass },
    { id: 'extractor', label: 'Extractor', icon: Link2 },
    { id: 'friends', label: 'Friends', icon: MessageSquare, badge: unreadChatCount },
    { id: 'history', label: 'History', icon: History, badge: history.length },
  ];

  return (
    <div className="min-h-screen bg-[var(--sv-bg)] text-[var(--sv-text)] transition-colors duration-200">
      {/* Clean Single-Row Top Bar */}
      <header className="sticky top-0 z-30 border-b border-[var(--sv-border)] bg-[var(--sv-bg)]/95 px-4 py-3 backdrop-blur-sm sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-2.5">
            <BrandLogo size={32} className="shrink-0" />
            <span className="font-display text-lg font-bold tracking-tight whitespace-nowrap text-[var(--sv-text)]">
              StreamVault
            </span>
          </div>

          {/* Desktop Section Tabs */}
          <nav
            aria-label="Primary sections"
            className="hidden items-center gap-1 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 md:flex"
          >
            {navItems.map((tab) => {
              const Icon = tab.icon;
              const active = section === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setSection(tab.id)}
                  className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                    active
                      ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                      : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
                  }`}
                >
                  <Icon className="h-3.5 w-3.5" />
                  <span>{tab.label}</span>
                  {typeof tab.badge === 'number' && tab.badge > 0 && (
                    <span
                      className={`font-mono text-[10px] tabular-nums ${
                        active ? 'opacity-85' : 'text-[var(--sv-muted)]'
                      }`}
                    >
                      ({tab.badge})
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          <div className="flex shrink-0 items-center gap-1.5 sm:gap-2">
            <PWAInstallButton onOpenGuide={() => setInstallGuideOpen(true)} />

            <NotificationBell
              notifications={notifications}
              unreadCount={unreadCount}
              browserPermission={browserPermission}
              favoriteTeamsCount={favoriteTeams.length}
              onRequestBrowserPermission={handleRequestBrowserPermission}
              onSyncPermission={handleSyncPermission}
              onSendTestNotification={handleSendTestNotification}
              onSelectNotification={handleOpenNotification}
              onMarkAllRead={() =>
                setNotifications((prev) => prev.map((n) => ({ ...n, read: true })))
              }
              onClearAll={() => setNotifications([])}
            />

            <button
              type="button"
              onClick={() => {
                if (profile && !needsUsernameSetup) {
                  setSection('friends');
                } else {
                  setAuthModalOpen(true);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-2 text-xs font-medium whitespace-nowrap text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] sm:px-3"
              title={profile ? `Signed in as @${profile.username}` : 'Sign in with username & password'}
            >
              {profile ? (
                <UserAvatar src={profile.avatarData} name={profile.displayName} size="xs" />
              ) : (
                <UserCircle2 className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
              )}
              <span className="hidden sm:inline">
                {profile ? `@${profile.username}` : 'Sign In'}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setSupportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-2 text-xs font-medium whitespace-nowrap text-[var(--sv-text)] transition hover:border-rose-500/50 sm:px-3"
              title="Support StreamVault"
              aria-label="Open support QR"
            >
              <Heart className="h-3.5 w-3.5 text-rose-400" />
              <span className="hidden lg:inline">Support</span>
            </button>

            <button
              type="button"
              onClick={() => setSettingsOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-2 text-xs font-medium whitespace-nowrap text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] sm:px-3"
              title="Themes, banner art & interface settings"
              aria-label="Open settings"
            >
              <Settings className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
              <span className="hidden lg:inline">Settings</span>
            </button>

            {section === 'extractor' && activeVideo && (
              <button
                type="button"
                onClick={() => openCastForVideo(activeVideo, videoElement)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] sm:px-3.5"
              >
                <Tv className="h-3.5 w-3.5" />
                <span>Cast</span>
              </button>
            )}
          </div>
        </div>

        {/* Mobile Section Switcher */}
        <nav
          aria-label="Mobile sections"
          className="mx-auto mt-2.5 grid max-w-6xl grid-cols-4 gap-1 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1 md:hidden"
        >
          {navItems.map((tab) => {
            const Icon = tab.icon;
            const active = section === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setSection(tab.id)}
                className={`flex items-center justify-center gap-1 rounded-lg px-2 py-1.5 text-[11px] font-semibold whitespace-nowrap transition ${
                  active
                    ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                    : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
                }`}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{tab.label}</span>
                {tab.id === 'friends' && typeof tab.badge === 'number' && tab.badge > 0 && (
                  <span className="inline-flex min-w-[15px] items-center justify-center rounded-full bg-rose-500 px-1 font-mono text-[9px] font-bold leading-4 text-white tabular-nums">
                    {tab.badge > 9 ? '9+' : tab.badge}
                  </span>
                )}
              </button>
            );
          })}
        </nav>
      </header>

      <main className="mx-auto max-w-6xl space-y-6 px-4 py-6 sm:px-6 sm:py-8">
        {/* SECTION 1 (MAIN): Horizon & Sodium Catalog Browser */}
        {section === 'browse' && (
          <BrowseSection
            useRelay={effectiveUseRelay}
            theaterGlow={settings.theaterGlow}
            defaultPlaybackRate={settings.defaultPlaybackRate}
            onToggleRelay={handleToggleRelay}
            onRelaySessionBind={handleRelaySessionBind}
            onRelaySessionEnd={handleRelaySessionEnd}
            onOpenCast={openCastForVideo}
            onVideoElementReady={setVideoElement}
            onRecordHistory={recordWatchedItem}
            onOpenInExtractor={(url) => void inspectUrl(url)}
            onOpenHistory={() => setSection('history')}
            onShareMovieToChat={(title, url) => {
              setPendingShareMovie({ title, url });
              setSection('friends');
            }}
            favoriteTeams={favoriteTeams}
            onToggleFavoriteTeam={handleToggleFavoriteTeam}
            favoriteLeagues={favoriteLeagues}
            onToggleFavoriteLeague={handleToggleFavoriteLeague}
            favoritePlayers={favoritePlayers}
            onToggleFavoritePlayer={handleToggleFavoritePlayer}
            rustPreferences={rustPreferences}
            onUpdateRustPreferences={handleUpdateRustPreferences}
            browserPermission={browserPermission}
            onRequestBrowserPermission={handleRequestBrowserPermission}
            onSendTestNotification={handleSendTestNotification}
            externalPlayRequest={browsePlayRequest}
            onConsumeExternalPlayRequest={() => setBrowsePlayRequest(null)}
            externalRustMatchRequest={externalRustMatchRequest}
            onConsumeExternalRustMatchRequest={() => setExternalRustMatchRequest(null)}
          />
        )}

        {/* SECTION 2: Link Extractor & Live Links */}
        {section === 'extractor' && (
          <>
            <section className="relative overflow-hidden rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-5 sm:p-6">
              {activeBanner.imageUrl && (
                <>
                  <img
                    src={activeBanner.imageUrl}
                    alt=""
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-y-0 right-0 h-full w-48 object-cover opacity-20 sm:w-72 sm:opacity-25"
                  />
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-0"
                    style={{
                      background:
                        'linear-gradient(90deg, var(--sv-surface) 0%, var(--sv-surface) 62%, transparent 100%)',
                    }}
                  />
                </>
              )}

              <div className="relative z-10">
                <div className="max-w-2xl">
                  <div className="flex items-center justify-between gap-3">
                    <h1 className="font-display text-xl font-bold tracking-tight text-[var(--sv-text)] sm:text-2xl">
                      Paste a link to get started
                    </h1>
                    <button
                      type="button"
                      onClick={() => setHelpOpen((open) => !open)}
                      aria-expanded={helpOpen}
                      aria-label={helpOpen ? 'Hide help' : 'Show help'}
                      className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full border border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-muted)] transition hover:border-[var(--sv-accent)] hover:text-[var(--sv-accent)]"
                      title="How StreamVault works"
                    >
                      <CircleHelp className="h-4 w-4" />
                    </button>
                  </div>
                </div>

                <form onSubmit={handleSubmit} className="mt-5 flex flex-col gap-2.5 sm:flex-row">
                  <div className="relative flex-1">
                    <Link2 className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-[var(--sv-muted)]" />
                    <input
                      type="text"
                      inputMode="url"
                      autoCapitalize="none"
                      autoCorrect="off"
                      spellCheck={false}
                      value={urlInput}
                      onChange={(e) => setUrlInput(e.target.value)}
                      placeholder="Paste any video, movie, or stream link (https://...)"
                      aria-label="Media or webpage link"
                      className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] py-3 pr-24 pl-10 font-mono text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/70 focus:border-[var(--sv-accent)] focus:outline-none"
                    />
                    <div className="absolute top-1/2 right-2 flex -translate-y-1/2 items-center gap-1">
                      {urlInput && (
                        <button
                          type="button"
                          onClick={() => setUrlInput('')}
                          className="rounded p-1.5 text-[var(--sv-muted)] hover:bg-[var(--sv-surface-2)] hover:text-[var(--sv-text)]"
                          aria-label="Clear link"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handlePasteClipboard}
                        className="inline-flex items-center gap-1 rounded border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                        title="Paste link from clipboard"
                      >
                        <ClipboardPaste className="h-3 w-3" />
                        <span>Paste</span>
                      </button>
                    </div>
                  </div>

                  <button
                    type="submit"
                    disabled={loading}
                    className="inline-flex items-center justify-center gap-2 rounded-lg bg-[var(--sv-accent)] px-5 py-3 text-sm font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-60"
                  >
                    {loading ? (
                      <>
                        <Loader2 className="h-4 w-4 animate-spin" />
                        <span>Inspecting…</span>
                      </>
                    ) : (
                      <>
                        <span>Fetch Media</span>
                        <ArrowRight className="h-4 w-4" />
                      </>
                    )}
                  </button>
                </form>

                {helpOpen && (
                  <div className="mt-4 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-3.5 text-xs leading-relaxed text-[var(--sv-muted)]">
                    <p className="font-semibold text-[var(--sv-text)]">How it works</p>
                    <p className="mt-1">
                      Paste a video page, embed, or direct stream URL, then tap Fetch Media.
                      StreamVault scans the page for playable video and related images.
                    </p>
                    <p className="mt-2">
                      <span className="font-semibold text-[var(--sv-text)]">Formats:</span> MP4,
                      WebM, and HLS may be detected. Some sites restrict playback with DRM, sign-in,
                      or other protections.
                    </p>
                    <p className="mt-2">
                      <span className="font-semibold text-[var(--sv-text)]">TV:</span> Use Cast
                      after a playable video is found to open the available casting options.
                    </p>
                  </div>
                )}

                {settings.showSampleLinks && (
                  <div className="mt-3.5 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-[var(--sv-muted)]">
                    <span>Examples:</span>
                    {SAMPLE_LINKS.map((sample, idx) => (
                      <span key={sample.url} className="inline-flex items-center gap-3">
                        {idx > 0 && <span aria-hidden="true">·</span>}
                        <button
                          type="button"
                          onClick={() => void inspectUrl(sample.url)}
                          disabled={loading}
                          className="font-medium text-[var(--sv-text)]/85 underline-offset-4 transition hover:text-[var(--sv-accent)] hover:underline disabled:opacity-50"
                        >
                          {sample.label}
                        </button>
                      </span>
                    ))}
                  </div>
                )}

                {errorMessage && (
                  <div className="mt-4 rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-500">
                    {errorMessage}
                  </div>
                )}
              </div>
            </section>

            {/* Separate direct live-stream input */}
            <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-5 sm:p-6">
              <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-[var(--sv-text)]">
                    Live Links
                  </h2>
                  <p className="mt-1 text-xs text-[var(--sv-muted)]">
                    Inspect a live match page, embedded player, or direct HLS stream separately.
                  </p>
                </div>
                <span className="font-mono text-[11px] font-medium whitespace-nowrap text-[var(--sv-muted)]">
                  HLS · MP4 · Embeds
                </span>
              </div>
              <form onSubmit={handleLiveLinkSubmit} className="flex flex-col gap-2.5 sm:flex-row">
                <input
                  type="text"
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  value={liveLinkInput}
                  onChange={(e) => setLiveLinkInput(e.target.value)}
                  placeholder="Paste a live stream page, match link, or .m3u8 URL"
                  aria-label="Direct live stream URL"
                  className="min-w-0 flex-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-3 font-mono text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/70 focus:border-[var(--sv-accent)] focus:outline-none"
                />
                <button
                  type="submit"
                  disabled={liveLinkLoading}
                  className="inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--sv-accent)] bg-[var(--sv-accent)] px-5 py-3 text-sm font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-60"
                >
                  {liveLinkLoading ? (
                    <>
                      <Loader2 className="h-4 w-4 animate-spin" /> Checking…
                    </>
                  ) : (
                    <>
                      Fetch Live Link <ArrowRight className="h-4 w-4" />
                    </>
                  )}
                </button>
              </form>
              {liveLinkError && (
                <p
                  role="alert"
                  className="mt-3 rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400"
                >
                  {liveLinkError}
                </p>
              )}

              {liveVideo && (
                <div className="mt-5">
                  <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex min-w-0 flex-wrap items-center gap-2">
                      <p className="truncate text-xs font-medium text-[var(--sv-text)]">
                        {liveResult?.pageTitle || liveVideo.title}
                      </p>
                      {liveResult && liveResult.videos.length > 1 && (
                        <div className="flex flex-wrap items-center gap-1.5">
                          {liveResult.videos.slice(0, 6).map((vid, idx) => {
                            const selected = vid.id === liveVideo.id;
                            return (
                              <button
                                key={vid.id}
                                type="button"
                                onClick={() => setLiveVideo(vid)}
                                className={`rounded-md border px-2 py-1 font-mono text-[11px] font-semibold whitespace-nowrap transition ${
                                  selected
                                    ? 'border-[var(--sv-accent)] bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                                    : 'border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
                                }`}
                              >
                                Stream {idx + 1} · {vid.format.toUpperCase()}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setLiveVideo(null);
                        setLiveResult(null);
                      }}
                      className="shrink-0 rounded-md border border-[var(--sv-border)] px-2.5 py-1 text-xs whitespace-nowrap text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
                    >
                      Close live player
                    </button>
                  </div>
                  <VideoTheater
                    video={liveVideo}
                    useRelay={effectiveUseRelay}
                    theaterGlow={settings.theaterGlow}
                    defaultPlaybackRate={settings.defaultPlaybackRate}
                    onToggleRelay={handleToggleRelay}
                    onRelaySessionBind={handleRelaySessionBind}
                    onRelaySessionEnd={handleRelaySessionEnd}
                    onOpenCast={(el) => openCastForVideo(liveVideo, el)}
                    onVideoElementReady={setVideoElement}
                  />
                </div>
              )}

              {liveResult && liveResult.embedCandidates.length > 0 && (
                <div className="mt-4 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-3.5">
                  <p className="text-xs font-semibold text-[var(--sv-text)]">
                    Detected Embedded Live Players
                  </p>
                  <p className="mt-0.5 text-[11px] text-[var(--sv-muted)]">
                    Tap any clean embed host below to inspect deeper if the main stream failed or expired.
                  </p>
                  <div className="mt-2.5 flex flex-wrap gap-2">
                    {liveResult.embedCandidates.slice(0, 6).map((embedUrl) => {
                      let hostLabel = embedUrl;
                      try {
                        hostLabel = new URL(embedUrl).hostname;
                      } catch {
                        // fallback
                      }
                      return (
                        <button
                          key={embedUrl}
                          type="button"
                          onClick={() => void inspectLiveUrl(embedUrl)}
                          className="max-w-xs truncate rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-3 py-1.5 font-mono text-xs text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                          title={embedUrl}
                        >
                          Inspect {hostLabel}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </section>

            {/* Loading Skeleton */}
            {loading && (
              <div className="space-y-4">
                <div className="h-16 animate-pulse rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)]" />
                <div className="aspect-video animate-pulse rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)]" />
              </div>
            )}

            {/* Active Inspection Results */}
            {!loading && result && (
              <>
                <section className="flex flex-wrap items-center justify-between gap-4 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="truncate font-display text-base font-semibold text-[var(--sv-text)]">
                      {result.pageTitle}
                    </div>
                    {result.description && (
                      <p className="mt-0.5 line-clamp-1 text-xs text-[var(--sv-muted)]">
                        {result.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 font-mono text-xs text-[var(--sv-muted)] tabular-nums">
                    <span className="text-[var(--sv-accent)]">{result.videos.length} videos</span>
                    <span>·</span>
                    <span>{result.images.length} images</span>
                    <span>·</span>
                    <span className="text-emerald-500">
                      {result.blockedAdsCount} ad/tracker URLs stripped
                    </span>
                  </div>
                </section>

                {activeVideo && (
                  <VideoTheater
                    video={activeVideo}
                    useRelay={effectiveUseRelay}
                    theaterGlow={settings.theaterGlow}
                    defaultPlaybackRate={settings.defaultPlaybackRate}
                    onToggleRelay={handleToggleRelay}
                    onRelaySessionBind={handleRelaySessionBind}
                    onRelaySessionEnd={handleRelaySessionEnd}
                    onOpenCast={(el) => openCastForVideo(activeVideo, el)}
                    onVideoElementReady={setVideoElement}
                  />
                )}

                {result.embedCandidates.length > 0 && (
                  <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4">
                    <div>
                      <h2 className="font-display text-sm font-semibold text-[var(--sv-text)]">
                        Detected Embedded Player Sources
                      </h2>
                      <p className="text-xs text-[var(--sv-muted)]">
                        Click any clean sub-link below to scan deeper without loading page ads.
                      </p>
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2">
                      {result.embedCandidates.map((embedUrl) => (
                        <button
                          key={embedUrl}
                          type="button"
                          onClick={() => void inspectUrl(embedUrl)}
                          className="max-w-xs truncate rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 font-mono text-xs text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                          title={embedUrl}
                        >
                          Inspect {new URL(embedUrl).hostname}
                        </button>
                      ))}
                    </div>
                  </section>
                )}

                {result.videos.length > 0 || result.images.length > 0 ? (
                  <MediaGallery
                    videos={result.videos}
                    images={result.images}
                    activeVideoId={activeVideo?.id || null}
                    filter={filter}
                    onFilterChange={setFilter}
                    onSelectVideo={(vid) => {
                      setActiveVideo(vid);
                      window.scrollTo({ top: 0, behavior: 'smooth' });
                    }}
                    onCastVideo={(vid) => openCastForVideo(vid)}
                  />
                ) : (
                  <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] px-6 py-10 text-center">
                    <p className="text-sm font-medium text-[var(--sv-text)]">
                      No playable media streams or images were exposed in the page markup.
                    </p>
                    <p className="mt-1 text-xs text-[var(--sv-muted)]">
                      Some websites gate video behind interactive CAPTCHA challenges, login
                      sessions, or DRM encryption. If an embedded player link appeared above, click
                      it to scan deeper.
                    </p>
                  </section>
                )}
              </>
            )}
          </>
        )}

        {/* SECTION 3: Friends, Chat & Movies Watched by Friends */}
        {section === 'friends' && (
          <FriendsSection
            firebaseUser={firebaseUser}
            authReady={authReady}
            profile={profile}
            needsUsernameSetup={needsUsernameSetup}
            onProfileChange={(next) => {
              setProfile((prev) =>
                next
                  ? {
                      ...next,
                      avatarData:
                        'avatarData' in next
                          ? next.avatarData
                          : prev?.uid === next.uid
                            ? prev.avatarData
                            : undefined,
                    }
                  : null,
              );
              setNeedsUsernameSetup(false);
            }}
            onWatchSharedMovie={(url, title, source, posterUrl) =>
              handlePlayFromHistoryOrFriend(url, title, source, posterUrl)
            }
            pendingShareMovie={pendingShareMovie}
            onClearPendingShareMovie={() => setPendingShareMovie(null)}
            initialFriendshipId={pendingFriendshipId}
            onClearInitialFriendshipId={() => setPendingFriendshipId(null)}
            onActiveFriendshipChange={(fid) => {
              activeChatFriendshipIdRef.current = fid;
            }}
          />
        )}

        {/* SECTION 4: Watch History with 1-by-1 removal */}
        {section === 'history' && (
          <HistorySection
            history={history}
            isSignedIn={Boolean(firebaseUser && profile)}
            onPlayEntry={(entry) =>
              handlePlayFromHistoryOrFriend(
                entry.url,
                entry.pageTitle,
                entry.source,
                entry.thumbnailUrl,
              )
            }
            onDeleteOne={(entry) => void handleDeleteOneHistory(entry)}
            onClearAll={() => void handleClearAllHistory()}
            onShareMovie={(title, url) => {
              setPendingShareMovie({ title, url });
              setSection('friends');
            }}
            onGoToBrowse={() => setSection('browse')}
          />
        )}
      </main>

      {/* Sign In Modal */}
      <AuthModal
        isOpen={authModalOpen}
        onClose={() => {
          setAuthModalOpen(false);
          setAuthRedirectError(null);
        }}
        firebaseUser={firebaseUser}
        profile={profile}
        needsUsernameSetup={needsUsernameSetup}
        externalError={authRedirectError}
        onNeedsUsernameSetup={() => setNeedsUsernameSetup(true)}
        onProfileReady={(next) => {
          setProfile((prev) => ({
            ...next,
            avatarData:
              'avatarData' in next
                ? next.avatarData
                : prev?.uid === next.uid
                  ? prev.avatarData
                  : undefined,
          }));
          setAuthRedirectError(null);
          setNeedsUsernameSetup(false);
          setAuthModalOpen(false);
        }}
      />

      {/* Settings Drawer */}
      <SettingsModal
        isOpen={settingsOpen}
        onClose={() => setSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        onOpenInstallGuide={() => setInstallGuideOpen(true)}
        onOpenSupport={() => setSupportOpen(true)}
        onCheckForUpdates={handleManualUpdateCheck}
        profile={profile}
        onUpdateAvatar={(nextAvatar) =>
          setProfile((prev) => (prev ? { ...prev, avatarData: nextAvatar } : prev))
        }
        isOwner={isRelayOwner}
        ownerUid={firebaseUser?.uid || null}
        effectiveUseRelay={effectiveUseRelay}
        relayPassArmed={!isRelayOwner && relayPass.active && !relayPass.boundUrl}
        onRequestRelayToggle={handleSettingsRelayToggle}
      />

      {/* One-Time Relay Access Code Modal */}
      <RelayCodeModal
        isOpen={relayCodeModalOpen}
        onClose={() => setRelayCodeModalOpen(false)}
        userUid={firebaseUser?.uid || null}
        onRequireSignIn={() => setAuthModalOpen(true)}
        onRedeemed={(redeemedCode) => {
          const boundUrl = pendingRelayVideoUrlRef.current;
          pendingRelayVideoUrlRef.current = null;
          setRelayPass({ active: true, boundUrl });
          setRelayCodeModalOpen(false);
          pushNotification({
            id: `relay_ok_${redeemedCode}`,
            kind: 'system',
            title: 'Server Relay unlocked (1 watch)',
            body: boundUrl
              ? 'Playing this stream via Server Relay. Returns to Direct mode afterward.'
              : 'Your next video will play via Server Relay, then return to Direct mode.',
            createdAtMs: Date.now(),
          });
        }}
      />

      {/* Support QR Modal */}
      <SupportModal
        isOpen={supportOpen}
        onClose={() => setSupportOpen(false)}
      />

      {/* Cast Modal */}
      {castTargetVideo && (
        <CastModal
          isOpen={castModalOpen}
          onClose={() => setCastModalOpen(false)}
          video={castTargetVideo}
          useRelay={effectiveUseRelay}
          videoElement={videoElement}
          onOpenWatchMode={openWatchMode}
        />
      )}

      {/* PWA Install Guide */}
      <PWAInstallGuideModal
        isOpen={installGuideOpen}
        onClose={() => setInstallGuideOpen(false)}
      />

      {/* Floating In-App Notification Toasts */}
      <NotificationToasts
        toasts={toasts}
        onOpen={handleOpenNotification}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />

      {/* Offline Status Banner */}
      <OfflineIndicator />

      {/* GitHub Update Available Modal */}
      <AppUpdateModal
        update={showIntro ? null : pendingUpdate}
        onClose={() => setPendingUpdate(null)}
      />

      {/* Netflix-style Cinematic Opening Intro */}
      {showIntro && <NetflixIntro onComplete={() => setShowIntro(false)} />}
    </div>
  );
}

export default App;
