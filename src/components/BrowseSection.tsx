import {
  Bell,
  BellOff,
  Bookmark,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Clapperboard,
  Clock,
  ExternalLink,
  Film,
  Flame,
  Home,
  Languages,
  Layers,
  Loader2,
  Menu,
  Play,
  Plus,
  Radio,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Sparkles,
  Star,
  Tag,
  Trophy,
  Tv,
  User,
  X,
} from 'lucide-react';
import {
  type CSSProperties,
  FormEvent,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import type {
  CatalogCategory,
  CatalogItem,
  CatalogResponse,
  CatalogSourceId,
  ExtractedVideo,
  FavoriteLeague,
  FavoritePlayer,
  FavoriteTeam,
  InspectResult,
  SportsMatchItem,
  SportsStreamOption,
} from '../types';
import { RUST_PRO_LEAGUES, type RustPreferences } from '../utils/rustPreferences';
import { safeFetchJson } from '../utils/safeFetchJson';
import type { BrowserNotifPermission } from './NotificationCenter';
import { RustPreferencesDrawer } from './RustPreferencesDrawer';
import { RUST_BG_IMAGE, RustSportsView } from './RustSportsView';
import { VideoTheater } from './VideoTheater';

interface BrowseSectionProps {
  useRelay: boolean;
  theaterGlow: boolean;
  defaultPlaybackRate: number;
  onToggleRelay: (videoUrl?: string) => void;
  onRelaySessionBind?: (videoUrl: string) => void;
  onRelaySessionEnd?: (videoUrl: string) => void;
  onOpenCast: (video: ExtractedVideo, el?: HTMLVideoElement | null) => void;
  onVideoElementReady: (el: HTMLVideoElement | null) => void;
  onRecordHistory: (
    result: InspectResult,
    source: CatalogSourceId,
    posterOverride?: string,
  ) => void;
  onOpenInExtractor: (url: string) => void;
  onOpenHistory?: () => void;
  onShareMovieToChat?: (title: string, url: string) => void;
  favoriteTeams: FavoriteTeam[];
  onToggleFavoriteTeam: (team: FavoriteTeam) => void;
  favoriteLeagues: FavoriteLeague[];
  onToggleFavoriteLeague: (league: FavoriteLeague) => void;
  favoritePlayers: FavoritePlayer[];
  onToggleFavoritePlayer: (player: FavoritePlayer) => void;
  rustPreferences: RustPreferences;
  onUpdateRustPreferences: (next: RustPreferences) => void;
  browserPermission: BrowserNotifPermission;
  onRequestBrowserPermission: () => void;
  onSendTestNotification?: () => void;
  externalPlayRequest: {
    url: string;
    title?: string;
    source?: CatalogSourceId;
    posterUrl?: string;
    nonce: number;
  } | null;
  onConsumeExternalPlayRequest?: () => void;
  externalRustMatchRequest?: {
    match: SportsMatchItem;
    nonce: number;
  } | null;
  onConsumeExternalRustMatchRequest?: () => void;
}

interface ActiveCatalogFilter {
  category: CatalogCategory;
  tag?: string;
  lang?: string;
  genre?: string;
  label: string;
}

const DEFAULT_FILTER: ActiveCatalogFilter = {
  category: 'all',
  label: 'Now playing',
};

const SOURCE_THEME_VARS: Record<CatalogSourceId, CSSProperties> = {
  horizon: {
    '--sv-bg': '#090B10',
    '--sv-surface': '#11141D',
    '--sv-surface-2': '#181C28',
    '--sv-border': '#242A3A',
    '--sv-text': '#F8FAFC',
    '--sv-muted': '#94A3B8',
    '--sv-accent': '#EF4444',
    '--sv-accent-hover': '#F87171',
    '--sv-accent-fg': '#FFFFFF',
    '--sv-accent-soft': 'rgba(239, 68, 68, 0.14)',
  } as CSSProperties,
  sodium: {
    '--sv-bg': '#070C15',
    '--sv-surface': '#0E1626',
    '--sv-surface-2': '#152036',
    '--sv-border': '#223250',
    '--sv-text': '#F0F9FF',
    '--sv-muted': '#94A3B8',
    '--sv-accent': '#3B82F6',
    '--sv-accent-hover': '#60A5FA',
    '--sv-accent-fg': '#FFFFFF',
    '--sv-accent-soft': 'rgba(59, 130, 246, 0.16)',
  } as CSSProperties,
  rust: {
    '--sv-bg': '#0B0714',
    '--sv-surface': '#140E24',
    '--sv-surface-2': '#1E1535',
    '--sv-border': '#34245C',
    '--sv-text': '#F5F3FF',
    '--sv-muted': '#A99BC8',
    '--sv-accent': '#A855F7',
    '--sv-accent-hover': '#C084FC',
    '--sv-accent-fg': '#FFFFFF',
    '--sv-accent-soft': 'rgba(168, 85, 247, 0.18)',
  } as CSSProperties,
};

const SOURCE_LABELS: Record<CatalogSourceId, string> = {
  horizon: 'Horizon',
  sodium: 'Sodium',
  rust: 'Rust',
};

const RUST_QUICK_CATEGORIES: Array<{ id: string; label: string; filter: ActiveCatalogFilter }> = [
  { id: 'all', label: 'All Matches', filter: { category: 'all', label: 'All Matches' } },
  { id: 'live', label: 'Live', filter: { category: 'live', label: 'Live Now' } },
  { id: 'featured', label: 'Featured', filter: { category: 'featured', label: 'Featured Matches' } },
  { id: 'my-league', label: 'My League', filter: { category: 'my-league', label: 'My League' } },
];

const RUST_LEAGUE_CHIPS: Array<{ id: string; label: string; filter: ActiveCatalogFilter }> = [
  { id: 'premier-league', label: 'Premier League', filter: { category: 'all', tag: 'premier-league', label: 'Premier League' } },
  { id: 'laliga', label: 'LaLiga', filter: { category: 'all', tag: 'laliga', label: 'LaLiga' } },
  { id: 'serie-a', label: 'Serie A', filter: { category: 'all', tag: 'serie-a', label: 'Serie A' } },
  { id: 'bundesliga', label: 'Bundesliga', filter: { category: 'all', tag: 'bundesliga', label: 'Bundesliga' } },
  { id: 'ligue-1', label: 'Ligue 1', filter: { category: 'all', tag: 'ligue-1', label: 'Ligue 1' } },
  { id: 'champions-league', label: 'UCL', filter: { category: 'all', tag: 'champions-league', label: 'Champions League' } },
  { id: 'mls', label: 'MLS', filter: { category: 'all', tag: 'mls', label: 'MLS' } },
  { id: 'brasileirao', label: 'Brasileirão', filter: { category: 'all', tag: 'brasileir', label: 'Brasileirão Série A' } },
  { id: 'conmebol', label: 'CONMEBOL', filter: { category: 'all', tag: 'conmebol', label: 'CONMEBOL' } },
  { id: 'saudi-pro-league', label: 'Saudi League', filter: { category: 'all', tag: 'saudi', label: 'Saudi Pro League' } },
];

const QUICK_PLATFORMS: Array<{
  id: string;
  label: string;
  shortCode: string;
  badgeColor: string;
  filter: ActiveCatalogFilter;
}> = [
  {
    id: 'netflix',
    label: 'Netflix',
    shortCode: 'N',
    badgeColor: 'text-red-500',
    filter: { category: 'all', tag: 'netflix', label: 'Netflix' },
  },
  {
    id: 'prime-video',
    label: 'Prime Video',
    shortCode: 'Prime',
    badgeColor: 'text-sky-400',
    filter: { category: 'all', tag: 'prime-video', label: 'Prime Video' },
  },
  {
    id: 'jiohotstar',
    label: 'JioHotstar',
    shortCode: 'Hotstar',
    badgeColor: 'text-indigo-400',
    filter: { category: 'all', tag: 'jiohotstar', label: 'JioHotstar' },
  },
  {
    id: 'zee5',
    label: 'ZEE5',
    shortCode: 'Z5',
    badgeColor: 'text-zinc-200',
    filter: { category: 'all', tag: 'zee5', label: 'ZEE5' },
  },
  {
    id: 'sonyliv',
    label: 'SonyLIV',
    shortCode: 'LIV',
    badgeColor: 'text-amber-400',
    filter: { category: 'all', tag: 'sonyliv', label: 'SonyLIV' },
  },
];

const QUICK_CATEGORIES: Array<{ id: string; label: string; filter: ActiveCatalogFilter }> = [
  { id: 'all', label: 'Featured', filter: { category: 'all', label: 'Now playing' } },
  { id: 'latest', label: 'Latest', filter: { category: 'latest', label: 'Latest Releases' } },
  { id: 'movie', label: 'Movies', filter: { category: 'movie', label: 'Movies' } },
  { id: 'series', label: 'Series', filter: { category: 'series', label: 'Series' } },
  { id: 'bollywood', label: 'Bollywood', filter: { category: 'bollywood', label: 'Bollywood' } },
  { id: 'hollywood', label: 'Hollywood', filter: { category: 'hollywood', label: 'Hollywood' } },
  { id: 'south', label: 'South', filter: { category: 'south', label: 'South Cinema' } },
  { id: 'korean', label: 'Korean', filter: { category: 'korean', label: 'Korean' } },
];

const DRAWER_ACCORDIONS: Array<{
  id: 'categories' | 'industry' | 'languages' | 'genres';
  title: string;
  icon: typeof Tag;
  items: Array<{ id: string; label: string; filter: ActiveCatalogFilter }>;
}> = [
  {
    id: 'categories',
    title: 'PLATFORMS',
    icon: Tag,
    items: [
      { id: 'netflix', label: 'Netflix', filter: { category: 'all', tag: 'netflix', label: 'Netflix' } },
      { id: 'prime-video', label: 'Prime Video', filter: { category: 'all', tag: 'prime-video', label: 'Prime Video' } },
      { id: 'jiohotstar', label: 'JioHotstar', filter: { category: 'all', tag: 'jiohotstar', label: 'JioHotstar' } },
      { id: 'zee5', label: 'ZEE5', filter: { category: 'all', tag: 'zee5', label: 'ZEE5' } },
      { id: 'sonyliv', label: 'SonyLIV', filter: { category: 'all', tag: 'sonyliv', label: 'SonyLIV' } },
      { id: 'apple-tv', label: 'Apple TV+', filter: { category: 'all', tag: 'apple-tv', label: 'Apple TV+' } },
      { id: 'aha', label: 'Aha', filter: { category: 'all', tag: 'aha', label: 'Aha' } },
      { id: 'sun-nxt', label: 'Sun NXT', filter: { category: 'all', tag: 'sun-nxt', label: 'Sun NXT' } },
    ],
  },
  {
    id: 'industry',
    title: 'INDUSTRY',
    icon: Layers,
    items: [
      { id: 'hollywood', label: 'Hollywood', filter: { category: 'hollywood', label: 'Hollywood' } },
      { id: 'bollywood', label: 'Bollywood', filter: { category: 'bollywood', label: 'Bollywood' } },
      { id: 'south', label: 'South Indian', filter: { category: 'south', label: 'South Cinema' } },
      { id: 'korean', label: 'Korean', filter: { category: 'korean', label: 'Korean' } },
      { id: 'british', label: 'British', filter: { category: 'british', label: 'British' } },
      { id: 'japanese', label: 'Japanese', filter: { category: 'japanese', label: 'Japanese' } },
    ],
  },
  {
    id: 'languages',
    title: 'LANGUAGES',
    icon: Languages,
    items: [
      { id: 'hi', label: 'Hindi', filter: { category: 'all', lang: 'hi', label: 'Hindi' } },
      { id: 'en', label: 'English', filter: { category: 'all', lang: 'en', label: 'English' } },
      { id: 'ta', label: 'Tamil', filter: { category: 'all', lang: 'ta', label: 'Tamil' } },
      { id: 'te', label: 'Telugu', filter: { category: 'all', lang: 'te', label: 'Telugu' } },
      { id: 'ml', label: 'Malayalam', filter: { category: 'all', lang: 'ml', label: 'Malayalam' } },
      { id: 'kn', label: 'Kannada', filter: { category: 'all', lang: 'kn', label: 'Kannada' } },
      { id: 'ko', label: 'Korean', filter: { category: 'all', lang: 'ko', label: 'Korean Audio' } },
      { id: 'ja', label: 'Japanese', filter: { category: 'all', lang: 'ja', label: 'Japanese' } },
    ],
  },
  {
    id: 'genres',
    title: 'GENRES',
    icon: Sparkles,
    items: [
      { id: 'action', label: 'Action', filter: { category: 'all', genre: 'action', label: 'Action' } },
      { id: 'drama', label: 'Drama', filter: { category: 'all', genre: 'drama', label: 'Drama' } },
      { id: 'thriller', label: 'Thriller', filter: { category: 'all', genre: 'thriller', label: 'Thriller' } },
      { id: 'crime', label: 'Crime', filter: { category: 'all', genre: 'crime', label: 'Crime' } },
      { id: 'comedy', label: 'Comedy', filter: { category: 'all', genre: 'comedy', label: 'Comedy' } },
      { id: 'adventure', label: 'Adventure', filter: { category: 'all', genre: 'adventure', label: 'Adventure' } },
      { id: 'romance', label: 'Romance', filter: { category: 'all', genre: 'romance', label: 'Romance' } },
      { id: 'mystery', label: 'Mystery', filter: { category: 'all', genre: 'mystery', label: 'Mystery' } },
      { id: 'science-fiction', label: 'Sci-Fi', filter: { category: 'all', genre: 'science-fiction', label: 'Sci-Fi' } },
      { id: 'fantasy', label: 'Fantasy', filter: { category: 'all', genre: 'fantasy', label: 'Fantasy' } },
      { id: 'horror', label: 'Horror', filter: { category: 'all', genre: 'horror', label: 'Horror' } },
      { id: 'animation', label: 'Animation', filter: { category: 'all', genre: 'animation', label: 'Animation' } },
    ],
  },
];

function isFilterEqual(a: ActiveCatalogFilter, b: ActiveCatalogFilter): boolean {
  return (
    a.category === b.category &&
    (a.tag || '') === (b.tag || '') &&
    (a.lang || '') === (b.lang || '') &&
    (a.genre || '') === (b.genre || '')
  );
}

interface RustLiveApiResponse {
  updated: string | null;
  checkedAt?: string;
  streams: SportsStreamOption[];
  matched: SportsStreamOption[];
}

function inferStreamFormat(url: string): ExtractedVideo['format'] {
  if (/\.m3u8(\?|$)/i.test(url)) return 'hls';
  if (/\.mpd(\?|$)/i.test(url)) return 'dash';
  if (/\.webm(\?|$)/i.test(url)) return 'webm';
  if (/\.mp4(\?|$)/i.test(url)) return 'mp4';
  return 'stream';
}

function buildDirectStreamVideo(stream: SportsStreamOption, rawUrl: string): ExtractedVideo {
  let host = 'Live Feed';
  try {
    host = new URL(rawUrl).hostname;
  } catch {
    // Ignore malformed URL
  }
  return {
    id: `rust_live_${stream.id}`,
    url: rawUrl,
    proxyUrl: `/api/proxy?url=${encodeURIComponent(rawUrl)}`,
    title: `${stream.title} · ${stream.label}`,
    format: inferStreamFormat(rawUrl),
    sourceKind: 'direct',
    host,
  };
}

export function BrowseSection({
  useRelay,
  theaterGlow,
  defaultPlaybackRate,
  onToggleRelay,
  onRelaySessionBind,
  onRelaySessionEnd,
  onOpenCast,
  onVideoElementReady,
  onRecordHistory,
  onOpenInExtractor,
  onOpenHistory,
  onShareMovieToChat,
  favoriteTeams,
  onToggleFavoriteTeam,
  favoriteLeagues,
  onToggleFavoriteLeague,
  favoritePlayers,
  onToggleFavoritePlayer,
  rustPreferences,
  onUpdateRustPreferences,
  browserPermission,
  onRequestBrowserPermission,
  onSendTestNotification,
  externalPlayRequest,
  onConsumeExternalPlayRequest,
  externalRustMatchRequest,
  onConsumeExternalRustMatchRequest,
}: BrowseSectionProps) {
  const [source, setSource] = useState<CatalogSourceId>('horizon');
  const [activeFilter, setActiveFilter] = useState<ActiveCatalogFilter>(DEFAULT_FILTER);
  const [searchInput, setSearchInput] = useState('');
  const [activeQuery, setActiveQuery] = useState('');
  const [page, setPage] = useState(1);

  const [drawerOpen, setDrawerOpen] = useState(false);
  const [prefsOpen, setPrefsOpen] = useState(false);
  const [openAccordion, setOpenAccordion] = useState<string | null>('categories');
  const [favTab, setFavTab] = useState<'teams' | 'leagues' | 'players'>('teams');
  const [favTeamSearch, setFavTeamSearch] = useState('');
  const [favLeagueSearch, setFavLeagueSearch] = useState('');
  const [favPlayerSearch, setFavPlayerSearch] = useState('');
  const [playerResults, setPlayerResults] = useState<FavoritePlayer[]>([]);
  const [playerSearching, setPlayerSearching] = useState(false);
  const [playerSearchError, setPlayerSearchError] = useState<string | null>(null);
  const playerSearchSeqRef = useRef(0);

  const [catalog, setCatalog] = useState<CatalogResponse | null>(null);
  const [catalogLoading, setCatalogLoading] = useState(true);
  const [catalogError, setCatalogError] = useState<string | null>(null);

  const [selectedTitle, setSelectedTitle] = useState<string | null>(null);
  const [selectedSource, setSelectedSource] = useState<CatalogSourceId>('horizon');
  const [inspectLoading, setInspectLoading] = useState(false);
  const [inspectError, setInspectError] = useState<string | null>(null);
  const [inspectData, setInspectData] = useState<InspectResult | null>(null);
  const [activeVideo, setActiveVideo] = useState<ExtractedVideo | null>(null);

  const [brokenPosters, setBrokenPosters] = useState<Record<string, boolean>>({});

  const [selectedMatch, setSelectedMatch] = useState<SportsMatchItem | null>(null);
  const [matchLiveStreams, setMatchLiveStreams] = useState<SportsStreamOption[]>([]);
  const [globalLiveStreams, setGlobalLiveStreams] = useState<SportsStreamOption[]>([]);
  const [activeRustStream, setActiveRustStream] = useState<SportsStreamOption | null>(null);
  const [useBackupStream, setUseBackupStream] = useState(false);
  const [rustLiveLoading, setRustLiveLoading] = useState(false);
  const [rustLiveError, setRustLiveError] = useState<string | null>(null);
  const [rustLiveUpdated, setRustLiveUpdated] = useState<string | null>(null);
  const [rustLiveCheckedAt, setRustLiveCheckedAt] = useState<string | null>(null);

  // Cancellation & stale-response guards so closed/old movies never pop back up on another tab
  const inspectSeqRef = useRef(0);
  const inspectAbortRef = useRef<AbortController | null>(null);
  const catalogSeqRef = useRef(0);
  const rustLiveSeqRef = useRef(0);
  const sourceRef = useRef<CatalogSourceId>(source);
  const lastPlayNonceRef = useRef<number | null>(null);
  const lastMatchNonceRef = useRef<number | null>(null);

  useEffect(() => {
    sourceRef.current = source;
  }, [source]);

  const closeMoviePlayer = useCallback(() => {
    inspectSeqRef.current += 1;
    if (inspectAbortRef.current) {
      inspectAbortRef.current.abort();
      inspectAbortRef.current = null;
    }
    setInspectLoading(false);
    setInspectData(null);
    setActiveVideo(null);
    setInspectError(null);
    setSelectedTitle(null);
    onVideoElementReady(null);
  }, [onVideoElementReady]);

  const closeRustPlayer = useCallback(() => {
    rustLiveSeqRef.current += 1;
    setSelectedMatch(null);
    setActiveRustStream(null);
    setMatchLiveStreams([]);
    setRustLiveError(null);
    setRustLiveLoading(false);
    setUseBackupStream(false);
    onVideoElementReady(null);
  }, [onVideoElementReady]);

  // Abort any in-flight inspect request when leaving Browse
  useEffect(() => {
    return () => {
      inspectSeqRef.current += 1;
      rustLiveSeqRef.current += 1;
      catalogSeqRef.current += 1;
      if (inspectAbortRef.current) {
        inspectAbortRef.current.abort();
        inspectAbortRef.current = null;
      }
    };
  }, []);

  const availableTeams = useMemo<FavoriteTeam[]>(() => {
    const map = new Map<string, FavoriteTeam>();
    for (const league of catalog?.sportsStandings || []) {
      for (const row of league.rows) {
        const key = row.team.toLowerCase();
        if (!map.has(key)) {
          map.set(key, { name: row.team, logo: row.teamLogo, league: league.name });
        }
      }
    }
    for (const m of catalog?.sportsMatches || []) {
      const hKey = m.homeTeam.toLowerCase();
      if (!map.has(hKey)) {
        map.set(hKey, { name: m.homeTeam, logo: m.homeLogo, league: m.competition });
      }
      const aKey = m.awayTeam.toLowerCase();
      if (!map.has(aKey)) {
        map.set(aKey, { name: m.awayTeam, logo: m.awayLogo, league: m.competition });
      }
    }
    return Array.from(map.values()).sort((a, b) => a.name.localeCompare(b.name));
  }, [catalog]);

  const filteredFavoriteOptions = useMemo(() => {
    const q = favTeamSearch.trim().toLowerCase();
    const list = q
      ? availableTeams.filter(
          (t) =>
            t.name.toLowerCase().includes(q) ||
            (t.league || '').toLowerCase().includes(q),
        )
      : availableTeams;
    return list.slice(0, 40);
  }, [availableTeams, favTeamSearch]);

  const favoriteNameSet = useMemo(
    () => new Set(favoriteTeams.map((t) => t.name.toLowerCase())),
    [favoriteTeams],
  );

  const favoriteLeagueIdSet = useMemo(
    () => new Set(favoriteLeagues.map((l) => String(l.id))),
    [favoriteLeagues],
  );

  const favoritePlayerKeySet = useMemo(
    () => new Set(favoritePlayers.map((p) => (p.id || p.name).toLowerCase())),
    [favoritePlayers],
  );

  const totalFavoritesCount =
    favoriteTeams.length + favoriteLeagues.length + favoritePlayers.length;

  const filteredFavoriteLeagues = useMemo(() => {
    const q = favLeagueSearch.trim().toLowerCase();
    return q
      ? RUST_PRO_LEAGUES.filter(
          (l) =>
            l.name.toLowerCase().includes(q) || l.shortName.toLowerCase().includes(q),
        )
      : RUST_PRO_LEAGUES;
  }, [favLeagueSearch]);

  // Live player search for Favorite Players tab
  useEffect(() => {
    if (!drawerOpen || openAccordion !== 'favorites' || favTab !== 'players') return;
    const q = favPlayerSearch.trim();
    if (q.length < 2) {
      setPlayerResults([]);
      setPlayerSearching(false);
      setPlayerSearchError(null);
      return;
    }
    const seq = ++playerSearchSeqRef.current;
    const timer = window.setTimeout(async () => {
      setPlayerSearching(true);
      setPlayerSearchError(null);
      try {
        const res = await safeFetchJson<{ players?: FavoritePlayer[] }>(
          `/api/sports-players?q=${encodeURIComponent(q)}`,
          undefined,
          'Could not search players right now.',
        );
        if (playerSearchSeqRef.current !== seq) return;
        setPlayerResults(Array.isArray(res.players) ? res.players : []);
      } catch (err) {
        if (playerSearchSeqRef.current !== seq) return;
        setPlayerResults([]);
        setPlayerSearchError(
          err instanceof Error ? err.message : 'Could not search players.',
        );
      } finally {
        if (playerSearchSeqRef.current === seq) {
          setPlayerSearching(false);
        }
      }
    }, 300);
    return () => window.clearTimeout(timer);
  }, [drawerOpen, openAccordion, favTab, favPlayerSearch]);

  const openFavoritesDrawer = useCallback((tab: 'teams' | 'leagues' | 'players' = 'teams') => {
    setFavTab(tab);
    setOpenAccordion('favorites');
    setDrawerOpen(true);
  }, []);

  useEffect(() => {
    if (!drawerOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDrawerOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [drawerOpen]);

  const fetchCatalog = useCallback(
    async (
      nextSource: CatalogSourceId,
      nextFilter: ActiveCatalogFilter,
      nextQuery: string,
      nextPage: number,
    ) => {
      const reqId = ++catalogSeqRef.current;
      setCatalogLoading(true);
      setCatalogError(null);
      try {
        const params = new URLSearchParams({
          source: nextSource,
          category: nextFilter.category,
          page: String(nextPage),
        });
        if (nextFilter.tag) params.set('tag', nextFilter.tag);
        if (nextFilter.lang) params.set('lang', nextFilter.lang);
        if (nextFilter.genre) params.set('genre', nextFilter.genre);
        if (nextQuery) params.set('q', nextQuery);

        const payload = await safeFetchJson<CatalogResponse>(
          `/api/catalog?${params.toString()}`,
          undefined,
          'Could not load titles from this source.',
        );
        if (catalogSeqRef.current !== reqId) return;
        setCatalog(payload);
        setBrokenPosters({});
      } catch (err) {
        if (catalogSeqRef.current !== reqId) return;
        setCatalogError(err instanceof Error ? err.message : 'Unable to load catalog.');
      } finally {
        if (catalogSeqRef.current === reqId) {
          setCatalogLoading(false);
        }
      }
    },
    [],
  );

  const refreshRustLiveFeeds = useCallback(
    async (match?: SportsMatchItem | null, force = false) => {
      const reqId = ++rustLiveSeqRef.current;
      setRustLiveLoading(true);
      setRustLiveError(null);
      try {
        const params = new URLSearchParams();
        if (force) params.set('refresh', '1');
        if (match) {
          params.set('home', match.homeTeam);
          params.set('away', match.awayTeam);
        }
        const qs = params.toString();
        const data = await safeFetchJson<RustLiveApiResponse>(
          `/api/rust-live${qs ? `?${qs}` : ''}`,
          undefined,
          'Could not check live feeds right now.',
        );
        if (rustLiveSeqRef.current !== reqId) return;
        setGlobalLiveStreams(Array.isArray(data.streams) ? data.streams : []);
        setRustLiveUpdated(data.updated || null);
        setRustLiveCheckedAt(data.checkedAt || new Date().toISOString());

        if (match) {
          const nextMatched = Array.isArray(data.matched) ? data.matched : [];
          setMatchLiveStreams(nextMatched);
          setActiveRustStream((prev) => {
            if (prev && nextMatched.some((s) => s.id === prev.id)) return prev;
            return nextMatched[0] || null;
          });
        }
      } catch (err) {
        if (rustLiveSeqRef.current !== reqId) return;
        setRustLiveError(
          err instanceof Error ? err.message : 'Could not check live feeds right now.',
        );
      } finally {
        if (rustLiveSeqRef.current === reqId) {
          setRustLiveLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    void fetchCatalog(source, activeFilter, activeQuery, page);
  }, [source, activeFilter, activeQuery, page, fetchCatalog]);

  const applyFilter = (nextFilter: ActiveCatalogFilter) => {
    setActiveFilter(nextFilter);
    setActiveQuery('');
    setSearchInput('');
    setPage(1);
    setDrawerOpen(false);
    if (source === 'rust' && nextFilter.category === 'live') {
      void refreshRustLiveFeeds(null, false);
    }
  };

  const loadPlayablePage = useCallback(
    async (
      targetUrl: string,
      displayTitle?: string,
      sourceOrigin?: CatalogSourceId,
      posterOverride?: string,
    ) => {
      const origin = sourceOrigin || sourceRef.current;
      const reqId = ++inspectSeqRef.current;
      if (inspectAbortRef.current) {
        inspectAbortRef.current.abort();
      }
      const controller = new AbortController();
      inspectAbortRef.current = controller;

      closeRustPlayer();
      setInspectData(null);
      setActiveVideo(null);
      setSelectedTitle(displayTitle || 'Loading stream…');
      setSelectedSource(origin);
      setInspectLoading(true);
      setInspectError(null);

      try {
        const payload = await safeFetchJson<InspectResult>(
          '/api/inspect',
          {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ url: targetUrl }),
            signal: controller.signal,
          },
          'Could not load video stream.',
        );

        // Ignore stale or cancelled responses so closed movies never reappear
        if (controller.signal.aborted || inspectSeqRef.current !== reqId) return;

        setInspectData(payload);
        setSelectedTitle(payload.pageTitle || displayTitle || 'Stream');
        setActiveVideo(payload.videos[0] || null);

        if (!payload.videos.length) {
          setInspectError(
            'No direct video stream was exposed on this page yet. Try switching episode or opening in Extractor.',
          );
        }

        onRecordHistory(payload, origin, posterOverride);
      } catch (err) {
        if (controller.signal.aborted || inspectSeqRef.current !== reqId) return;
        setInspectError(err instanceof Error ? err.message : 'Failed to load video.');
      } finally {
        if (inspectSeqRef.current === reqId) {
          inspectAbortRef.current = null;
          setInspectLoading(false);
        }
      }
    },
    [closeRustPlayer, onRecordHistory],
  );

  useEffect(() => {
    if (!externalPlayRequest) return;
    if (lastPlayNonceRef.current === externalPlayRequest.nonce) return;
    lastPlayNonceRef.current = externalPlayRequest.nonce;
    const reqSource = externalPlayRequest.source || 'horizon';
    setSource(reqSource);
    setOpenAccordion(reqSource === 'rust' ? 'favorites' : 'categories');
    void loadPlayablePage(
      externalPlayRequest.url,
      externalPlayRequest.title,
      reqSource,
      externalPlayRequest.posterUrl,
    );
    onConsumeExternalPlayRequest?.();
    window.scrollTo({ top: 0, behavior: 'smooth' });
  }, [externalPlayRequest, loadPlayablePage, onConsumeExternalPlayRequest]);

  const handleSelectItem = (item: CatalogItem) => {
    void loadPlayablePage(item.pageUrl, item.title, item.source, item.posterUrl);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPage(1);
    setActiveQuery(searchInput.trim());
  };

  const isRust = source === 'rust';
  const activeSourceName = SOURCE_LABELS[source];
  const sourceStyle = SOURCE_THEME_VARS[source];
  const spotlightItems = catalog?.spotlight || [];
  const showSpotlight = !isRust && !activeQuery && spotlightItems.length > 0;

  const switchSource = (nextSource: CatalogSourceId) => {
    if (nextSource === source) return;
    // Always stop and clear any open movie/series or live match player when changing sources
    closeMoviePlayer();
    closeRustPlayer();
    setSource(nextSource);
    setActiveFilter(DEFAULT_FILTER);
    setActiveQuery('');
    setSearchInput('');
    setPage(1);
    setOpenAccordion(nextSource === 'rust' ? 'favorites' : 'categories');
  };

  const handlePlayRustMatch = useCallback(
    (match: SportsMatchItem) => {
      closeMoviePlayer();
      setSelectedMatch(match);
      setRustLiveError(null);
      setUseBackupStream(false);
      const initialStreams = match.liveStreams || [];
      setMatchLiveStreams(initialStreams);
      setActiveRustStream(initialStreams[0] || null);
      window.scrollTo({ top: 0, behavior: 'smooth' });
      void refreshRustLiveFeeds(match, false);
    },
    [closeMoviePlayer, refreshRustLiveFeeds],
  );

  useEffect(() => {
    if (!externalRustMatchRequest) return;
    if (lastMatchNonceRef.current === externalRustMatchRequest.nonce) return;
    lastMatchNonceRef.current = externalRustMatchRequest.nonce;
    setSource('rust');
    setOpenAccordion('favorites');
    handlePlayRustMatch(externalRustMatchRequest.match);
    onConsumeExternalRustMatchRequest?.();
  }, [externalRustMatchRequest, handlePlayRustMatch, onConsumeExternalRustMatchRequest]);

  const activeRustStreamUrl = activeRustStream
    ? useBackupStream && activeRustStream.backupUrl
      ? activeRustStream.backupUrl
      : activeRustStream.url
    : null;
  const activeRustDirectVideo =
    activeRustStream && activeRustStreamUrl && activeRustStream.kind === 'direct-stream'
      ? buildDirectStreamVideo(activeRustStream, activeRustStreamUrl)
      : null;
  const otherLiveStreams = globalLiveStreams.filter(
    (s) => !matchLiveStreams.some((m) => m.id === s.id),
  );

  return (
    <div style={sourceStyle} className="relative space-y-5 text-[var(--sv-text)]">
      {/* Full-viewport purple atmospheric background photo when Rust is active */}
      {isRust && (
        <div
          aria-hidden="true"
          className="pointer-events-none fixed inset-0 z-0 overflow-hidden bg-[#0B0714]"
        >
          <img
            src={RUST_BG_IMAGE}
            alt=""
            className="h-full w-full object-cover object-[center_16%] opacity-30 brightness-90 contrast-115 saturate-115"
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'radial-gradient(circle at 65% 22%, rgba(168, 85, 247, 0.34) 0%, rgba(76, 29, 149, 0.62) 45%, rgba(11, 7, 20, 0.94) 88%)',
            }}
          />
          <div
            className="absolute inset-0"
            style={{
              background:
                'linear-gradient(180deg, rgba(11, 7, 20, 0.65) 0%, rgba(20, 14, 36, 0.72) 50%, rgba(11, 7, 20, 0.96) 100%)',
            }}
          />
        </div>
      )}

      <div className="relative z-10 space-y-5">
      {/* Slide-out Horizon / Sodium Navigation Drawer */}
      {drawerOpen && (
        <div
          className="fixed inset-0 z-50 flex bg-black/75 backdrop-blur-xs"
          onClick={() => setDrawerOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label={`${activeSourceName} navigation menu`}
        >
          <aside
            style={sourceStyle}
            className="flex h-full w-72 max-w-[85vw] flex-col border-r border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-text)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--sv-border)] px-4 py-3.5">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setDrawerOpen(false)}
                  className="inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
                  aria-label="Close navigation menu"
                >
                  <X className="h-4 w-4" />
                </button>
                <span className="font-display text-lg font-extrabold tracking-tight uppercase">
                  <span className="text-[var(--sv-accent)]">{activeSourceName.slice(0, 2)}</span>
                  <span className="text-[var(--sv-text)]">{activeSourceName.slice(2)}</span>
                </span>
              </div>
            </div>

            <div className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
              {/* Primary Navigation Rows */}
              {(isRust
                ? [
                    { label: 'All Matches', icon: Home, filter: DEFAULT_FILTER },
                    {
                      label: 'Live Now',
                      icon: Radio,
                      filter: { category: 'live' as CatalogCategory, label: 'Live Now' },
                    },
                    {
                      label: 'Featured',
                      icon: Trophy,
                      filter: { category: 'featured' as CatalogCategory, label: 'Featured Matches' },
                    },
                    {
                      label: 'My League',
                      icon: Star,
                      filter: { category: 'my-league' as CatalogCategory, label: 'My League' },
                    },
                  ]
                : [
                    { label: 'Home', icon: Home, filter: DEFAULT_FILTER },
                    {
                      label: 'Latest',
                      icon: Clock,
                      filter: { category: 'latest' as CatalogCategory, label: 'Latest Releases' },
                    },
                    {
                      label: 'Movies',
                      icon: Film,
                      filter: { category: 'movie' as CatalogCategory, label: 'Movies' },
                    },
                    {
                      label: 'Series',
                      icon: Tv,
                      filter: { category: 'series' as CatalogCategory, label: 'Series' },
                    },
                  ]
              ).map((nav) => {
                const Icon = nav.icon;
                const active = !activeQuery && isFilterEqual(activeFilter, nav.filter);
                return (
                  <button
                    key={nav.label}
                    type="button"
                    onClick={() => applyFilter(nav.filter)}
                    className={`flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold transition ${
                      active
                        ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm'
                        : 'text-[var(--sv-muted)] hover:bg-[var(--sv-surface)] hover:text-[var(--sv-text)]'
                    }`}
                  >
                    <Icon className="h-4 w-4 shrink-0" />
                    <span>{nav.label}</span>
                  </button>
                );
              })}

              {onOpenHistory && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    onOpenHistory();
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[var(--sv-muted)] transition hover:bg-[var(--sv-surface)] hover:text-[var(--sv-text)]"
                >
                  <Bookmark className="h-4 w-4 shrink-0" />
                  <span>Watch History</span>
                </button>
              )}

              {isRust && (
                <button
                  type="button"
                  onClick={() => {
                    setDrawerOpen(false);
                    setPrefsOpen(true);
                  }}
                  className="flex w-full items-center gap-3 rounded-xl px-3.5 py-2.5 text-sm font-semibold text-[var(--sv-muted)] transition hover:bg-[var(--sv-surface)] hover:text-[var(--sv-text)]"
                >
                  <SlidersHorizontal className="h-4 w-4 shrink-0" />
                  <span>Preferences</span>
                </button>
              )}

              <div className="my-3 border-t border-[var(--sv-border)]" />

              {isRust ? (
                <div className="space-y-2">
                  {/* Favorites Picker: Teams, Leagues & Players */}
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() =>
                        setOpenAccordion(openAccordion === 'favorites' ? null : 'favorites')
                      }
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold tracking-wider text-[var(--sv-muted)] transition hover:bg-[var(--sv-surface)] hover:text-[var(--sv-text)]"
                    >
                      <span className="flex items-center gap-2.5">
                        <Star className="h-3.5 w-3.5 shrink-0 text-amber-300" />
                        <span>FAVORITES</span>
                        {totalFavoritesCount > 0 && (
                          <span className="rounded-full bg-amber-400/20 px-1.5 py-0.5 font-mono text-[9px] text-amber-300 tabular-nums">
                            {totalFavoritesCount}
                          </span>
                        )}
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${openAccordion === 'favorites' ? 'rotate-180' : ''}`}
                      />
                    </button>

                    {openAccordion === 'favorites' && (
                      <div className="space-y-2.5 px-2 pb-2">
                        {/* Segmented Tabs: Teams | Leagues | Players */}
                        <div className="grid grid-cols-3 gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-0.5">
                          {(
                            [
                              { id: 'teams', label: 'Teams', count: favoriteTeams.length },
                              { id: 'leagues', label: 'Leagues', count: favoriteLeagues.length },
                              { id: 'players', label: 'Players', count: favoritePlayers.length },
                            ] as const
                          ).map((tab) => {
                            const active = favTab === tab.id;
                            return (
                              <button
                                key={tab.id}
                                type="button"
                                onClick={() => setFavTab(tab.id)}
                                className={`rounded-md px-1.5 py-1.5 text-[11px] font-semibold transition ${
                                  active
                                    ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                                    : 'text-[var(--sv-muted)] hover:text-white'
                                }`}
                              >
                                {tab.label}
                                {tab.count > 0 ? ` (${tab.count})` : ''}
                              </button>
                            );
                          })}
                        </div>

                        {/* Browser Alerts Permission Toggle */}
                        {favTab === 'teams' && browserPermission === 'default' && (
                          <button
                            type="button"
                            onClick={onRequestBrowserPermission}
                            className="flex w-full items-center justify-center gap-1.5 rounded-lg bg-[#A855F7] px-2.5 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#C084FC]"
                          >
                            <Bell className="h-3 w-3" />
                            <span>Enable Kickoff Alerts</span>
                          </button>
                        )}
                        {favTab === 'teams' && browserPermission === 'granted' && (
                          <div className="flex items-center gap-1.5 rounded-lg border border-emerald-500/30 bg-emerald-500/10 px-2.5 py-1.5 text-[11px] text-emerald-300">
                            <Bell className="h-3 w-3 shrink-0" />
                            <span>Match alerts enabled</span>
                          </div>
                        )}
                        {favTab === 'teams' && browserPermission === 'denied' && (
                          <div className="flex items-center gap-1.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2.5 py-1.5 text-[11px] text-amber-200">
                            <BellOff className="h-3 w-3 shrink-0" />
                            <span>In-app alerts only (notifications blocked)</span>
                          </div>
                        )}

                        {favTab === 'teams' && (
                          <>
                            {favoriteTeams.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {favoriteTeams.map((team) => (
                                  <button
                                    key={team.name}
                                    type="button"
                                    onClick={() => onToggleFavoriteTeam(team)}
                                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-400/25"
                                    title={`Remove ${team.name}`}
                                  >
                                    {team.logo && (
                                      <img
                                        src={team.logo}
                                        alt=""
                                        referrerPolicy="no-referrer"
                                        className="h-3.5 w-3.5 shrink-0 object-contain"
                                      />
                                    )}
                                    <span className="truncate">{team.name}</span>
                                    <X className="h-3 w-3 shrink-0 opacity-80" />
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="relative">
                              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--sv-muted)]" />
                              <input
                                type="text"
                                value={favTeamSearch}
                                onChange={(e) => setFavTeamSearch(e.target.value)}
                                placeholder="Search or add any team…"
                                aria-label="Search favorite teams"
                                className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] py-1.5 pr-7 pl-7 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/70 focus:border-[var(--sv-accent)] focus:outline-none"
                              />
                              {favTeamSearch && (
                                <button
                                  type="button"
                                  onClick={() => setFavTeamSearch('')}
                                  className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--sv-muted)] hover:text-white"
                                  aria-label="Clear team search"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>

                            {favTeamSearch.trim().length >= 2 &&
                              !filteredFavoriteOptions.some(
                                (t) => t.name.toLowerCase() === favTeamSearch.trim().toLowerCase(),
                              ) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onToggleFavoriteTeam({ name: favTeamSearch.trim() });
                                    setFavTeamSearch('');
                                  }}
                                  className="flex w-full items-center gap-1.5 rounded-lg border border-dashed border-[#A855F7]/60 bg-[#A855F7]/10 px-2.5 py-1.5 text-left text-xs font-medium text-purple-200 transition hover:bg-[#A855F7]/20"
                                >
                                  <Plus className="h-3.5 w-3.5 shrink-0" />
                                  <span className="truncate">
                                    Follow &ldquo;{favTeamSearch.trim()}&rdquo;
                                  </span>
                                </button>
                              )}

                            <div className="max-h-48 space-y-0.5 overflow-y-auto pr-0.5">
                              {filteredFavoriteOptions.length === 0 ? (
                                <p className="px-2 py-2 text-[11px] text-[var(--sv-muted)]">
                                  No club matched. Type any name above to follow it.
                                </p>
                              ) : (
                                filteredFavoriteOptions.map((team) => {
                                  const isFav = favoriteNameSet.has(team.name.toLowerCase());
                                  return (
                                    <button
                                      key={team.name}
                                      type="button"
                                      onClick={() => onToggleFavoriteTeam(team)}
                                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                                        isFav
                                          ? 'bg-amber-400/15 text-amber-200'
                                          : 'text-[var(--sv-muted)] hover:bg-[var(--sv-surface)] hover:text-white'
                                      }`}
                                    >
                                      <span className="flex min-w-0 items-center gap-2">
                                        {team.logo ? (
                                          <img
                                            src={team.logo}
                                            alt=""
                                            referrerPolicy="no-referrer"
                                            className="h-4 w-4 shrink-0 object-contain"
                                          />
                                        ) : (
                                          <Trophy className="h-3.5 w-3.5 shrink-0 opacity-60" />
                                        )}
                                        <span className="min-w-0">
                                          <span className="block truncate font-medium">
                                            {team.name}
                                          </span>
                                          {team.league && (
                                            <span className="block truncate text-[10px] opacity-65">
                                              {team.league}
                                            </span>
                                          )}
                                        </span>
                                      </span>
                                      <Star
                                        className={`h-3.5 w-3.5 shrink-0 ${
                                          isFav ? 'fill-amber-300 text-amber-300' : 'opacity-40'
                                        }`}
                                      />
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </>
                        )}

                        {favTab === 'leagues' && (
                          <>
                            {favoriteLeagues.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {favoriteLeagues.map((league) => (
                                  <button
                                    key={league.id}
                                    type="button"
                                    onClick={() => onToggleFavoriteLeague(league)}
                                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-400/25"
                                    title={`Remove ${league.name}`}
                                  >
                                    <span className="truncate">{league.name}</span>
                                    <X className="h-3 w-3 shrink-0 opacity-80" />
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="relative">
                              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--sv-muted)]" />
                              <input
                                type="text"
                                value={favLeagueSearch}
                                onChange={(e) => setFavLeagueSearch(e.target.value)}
                                placeholder="Search leagues or cups…"
                                aria-label="Search favorite leagues"
                                className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] py-1.5 pr-7 pl-7 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/70 focus:border-[var(--sv-accent)] focus:outline-none"
                              />
                              {favLeagueSearch && (
                                <button
                                  type="button"
                                  onClick={() => setFavLeagueSearch('')}
                                  className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--sv-muted)] hover:text-white"
                                  aria-label="Clear league search"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>

                            <div className="max-h-52 space-y-0.5 overflow-y-auto pr-0.5">
                              {filteredFavoriteLeagues.length === 0 ? (
                                <p className="px-2 py-2 text-[11px] text-[var(--sv-muted)]">
                                  No league matched your search.
                                </p>
                              ) : (
                                filteredFavoriteLeagues.map((league) => {
                                  const isFav = favoriteLeagueIdSet.has(league.id);
                                  return (
                                    <button
                                      key={league.id}
                                      type="button"
                                      onClick={() =>
                                        onToggleFavoriteLeague({
                                          id: league.id,
                                          name: league.name,
                                        })
                                      }
                                      className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                                        isFav
                                          ? 'bg-amber-400/15 text-amber-200'
                                          : 'text-[var(--sv-muted)] hover:bg-[var(--sv-surface)] hover:text-white'
                                      }`}
                                    >
                                      <span className="flex min-w-0 items-center gap-2">
                                        <Trophy className="h-3.5 w-3.5 shrink-0 opacity-70" />
                                        <span className="truncate font-medium">{league.name}</span>
                                      </span>
                                      <Star
                                        className={`h-3.5 w-3.5 shrink-0 ${
                                          isFav ? 'fill-amber-300 text-amber-300' : 'opacity-40'
                                        }`}
                                      />
                                    </button>
                                  );
                                })
                              )}
                            </div>
                          </>
                        )}

                        {favTab === 'players' && (
                          <>
                            {favoritePlayers.length > 0 && (
                              <div className="flex flex-wrap gap-1.5">
                                {favoritePlayers.map((player) => (
                                  <button
                                    key={player.id || player.name}
                                    type="button"
                                    onClick={() => onToggleFavoritePlayer(player)}
                                    className="inline-flex max-w-full items-center gap-1.5 rounded-full border border-amber-400/50 bg-amber-400/15 px-2.5 py-1 text-[11px] font-semibold text-amber-200 transition hover:bg-amber-400/25"
                                    title={`Remove ${player.name}`}
                                  >
                                    {player.photo && (
                                      <img
                                        src={player.photo}
                                        alt=""
                                        referrerPolicy="no-referrer"
                                        className="h-3.5 w-3.5 shrink-0 rounded-full object-cover"
                                      />
                                    )}
                                    <span className="truncate">{player.name}</span>
                                    <X className="h-3 w-3 shrink-0 opacity-80" />
                                  </button>
                                ))}
                              </div>
                            )}

                            <div className="relative">
                              <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-[var(--sv-muted)]" />
                              <input
                                type="text"
                                value={favPlayerSearch}
                                onChange={(e) => setFavPlayerSearch(e.target.value)}
                                placeholder="Search players (e.g. Messi, Ronaldo)…"
                                aria-label="Search favorite players"
                                className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] py-1.5 pr-7 pl-7 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/70 focus:border-[var(--sv-accent)] focus:outline-none"
                              />
                              {favPlayerSearch && (
                                <button
                                  type="button"
                                  onClick={() => setFavPlayerSearch('')}
                                  className="absolute top-1/2 right-2 -translate-y-1/2 text-[var(--sv-muted)] hover:text-white"
                                  aria-label="Clear player search"
                                >
                                  <X className="h-3 w-3" />
                                </button>
                              )}
                            </div>

                            {playerSearching && (
                              <div className="flex items-center gap-2 px-2 py-2 text-[11px] text-[var(--sv-muted)]">
                                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--sv-accent)]" />
                                <span>Searching players…</span>
                              </div>
                            )}

                            {!playerSearching && playerSearchError && (
                              <p className="px-2 py-1 text-[11px] text-amber-200/85">
                                {playerSearchError}
                              </p>
                            )}

                            {!playerSearching && favPlayerSearch.trim().length < 2 && (
                              <p className="px-2 py-1 text-[11px] text-[var(--sv-muted)]">
                                Type a player name to follow their club matches in My League.
                              </p>
                            )}

                            {!playerSearching && favPlayerSearch.trim().length >= 2 && (
                              <div className="max-h-52 space-y-0.5 overflow-y-auto pr-0.5">
                                {playerResults.length === 0 ? (
                                  <p className="px-2 py-2 text-[11px] text-[var(--sv-muted)]">
                                    No footballers found for &ldquo;{favPlayerSearch.trim()}&rdquo;.
                                  </p>
                                ) : (
                                  playerResults.map((player) => {
                                    const key = (player.id || player.name).toLowerCase();
                                    const isFav = favoritePlayerKeySet.has(key);
                                    return (
                                      <button
                                        key={player.id || player.name}
                                        type="button"
                                        onClick={() => onToggleFavoritePlayer(player)}
                                        className={`flex w-full items-center justify-between gap-2 rounded-lg px-2 py-1.5 text-left text-xs transition ${
                                          isFav
                                            ? 'bg-amber-400/15 text-amber-200'
                                            : 'text-[var(--sv-muted)] hover:bg-[var(--sv-surface)] hover:text-white'
                                        }`}
                                      >
                                        <span className="flex min-w-0 items-center gap-2">
                                          {player.photo ? (
                                            <img
                                              src={player.photo}
                                              alt=""
                                              referrerPolicy="no-referrer"
                                              className="h-6 w-6 shrink-0 rounded-full bg-black/40 object-cover"
                                            />
                                          ) : (
                                            <span className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-purple-500/20 text-purple-200">
                                              <User className="h-3.5 w-3.5" />
                                            </span>
                                          )}
                                          <span className="min-w-0">
                                            <span className="block truncate font-medium">
                                              {player.name}
                                            </span>
                                            {player.clubName && (
                                              <span className="block truncate text-[10px] opacity-65">
                                                {player.clubName}
                                              </span>
                                            )}
                                          </span>
                                        </span>
                                        <Star
                                          className={`h-3.5 w-3.5 shrink-0 ${
                                            isFav ? 'fill-amber-300 text-amber-300' : 'opacity-40'
                                          }`}
                                        />
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </>
                        )}
                      </div>
                    )}
                  </div>

                  {/* Pro Leagues Filter */}
                  <div className="space-y-1">
                    <button
                      type="button"
                      onClick={() => setOpenAccordion(openAccordion === 'leagues' ? null : 'leagues')}
                      className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold tracking-wider text-[var(--sv-muted)] transition hover:bg-[var(--sv-surface)] hover:text-[var(--sv-text)]"
                    >
                      <span className="flex items-center gap-2.5">
                        <Trophy className="h-3.5 w-3.5 shrink-0" />
                        <span>LEAGUES</span>
                      </span>
                      <ChevronDown
                        className={`h-3.5 w-3.5 transition-transform ${openAccordion === 'leagues' ? 'rotate-180' : ''}`}
                      />
                    </button>
                    {openAccordion === 'leagues' && (
                      <div className="grid grid-cols-1 gap-1 px-2 pb-2">
                        {RUST_LEAGUE_CHIPS.map((league) => {
                          const isCurrent = !activeQuery && isFilterEqual(activeFilter, league.filter);
                          return (
                            <button
                              key={league.id}
                              type="button"
                              onClick={() => applyFilter(league.filter)}
                              className={`truncate rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                                isCurrent
                                  ? 'bg-[var(--sv-accent-soft)] text-[var(--sv-accent)]'
                                  : 'text-[var(--sv-muted)] hover:bg-[var(--sv-surface)] hover:text-[var(--sv-text)]'
                              }`}
                            >
                              {league.label}
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                </div>
              ) : (
                DRAWER_ACCORDIONS.map((group) => {
                  const Icon = group.icon;
                  const expanded = openAccordion === group.id;
                  return (
                    <div key={group.id} className="space-y-1">
                      <button
                        type="button"
                        onClick={() => setOpenAccordion(expanded ? null : group.id)}
                        className="flex w-full items-center justify-between rounded-lg px-3 py-2 text-xs font-semibold tracking-wider text-[var(--sv-muted)] transition hover:bg-[var(--sv-surface)] hover:text-[var(--sv-text)]"
                      >
                        <span className="flex items-center gap-2.5">
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span>{group.title}</span>
                        </span>
                        <ChevronDown
                          className={`h-3.5 w-3.5 transition-transform ${expanded ? 'rotate-180' : ''}`}
                        />
                      </button>

                      {expanded && (
                        <div className="grid grid-cols-2 gap-1 px-2 pb-2">
                          {group.items.map((item) => {
                            const isCurrent = !activeQuery && isFilterEqual(activeFilter, item.filter);
                            return (
                              <button
                                key={item.id}
                                type="button"
                                onClick={() => applyFilter(item.filter)}
                                className={`truncate rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${
                                  isCurrent
                                    ? 'bg-[var(--sv-accent-soft)] text-[var(--sv-accent)]'
                                    : 'text-[var(--sv-muted)] hover:bg-[var(--sv-surface)] hover:text-[var(--sv-text)]'
                                }`}
                              >
                                {item.label}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Direct Rust Live Match Player (Language / Channel Selector) */}
      {selectedMatch && (
        <section className="overflow-hidden rounded-2xl border border-[#5B36A8]/80 bg-[#140E24]/92 p-4 shadow-xl shadow-purple-950/40 backdrop-blur-md sm:p-5">
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2 text-xs font-semibold text-purple-300">
                <Radio className="h-3.5 w-3.5 text-[#A855F7]" />
                <span>Rust Live</span>
                {selectedMatch.competition && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-purple-200/80">{selectedMatch.competition}</span>
                  </>
                )}
                {selectedMatch.status === 'live' && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-red-500/20 px-2 py-0.5 font-mono text-[10px] font-bold text-red-300 ring-1 ring-red-500/40">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-400" />
                    LIVE
                  </span>
                )}
              </div>
              <h2 className="mt-1 truncate font-display text-lg font-bold text-white sm:text-xl">
                {selectedMatch.homeTeam} vs {selectedMatch.awayTeam}
              </h2>
            </div>

            <div className="flex shrink-0 items-center gap-2">
              <button
                type="button"
                disabled={rustLiveLoading}
                onClick={() => void refreshRustLiveFeeds(selectedMatch, true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-[#34245C] bg-[#0B0714]/85 px-3 py-1.5 text-xs font-semibold text-purple-100 transition hover:border-[#A855F7] disabled:opacity-60"
              >
                <RefreshCw className={`h-3.5 w-3.5 ${rustLiveLoading ? 'animate-spin' : ''}`} />
                <span>{rustLiveLoading ? 'Checking…' : 'Check Live Feeds'}</span>
              </button>

              <button
                type="button"
                onClick={closeRustPlayer}
                className="rounded-lg border border-[#34245C] bg-[#0B0714]/85 p-1.5 text-purple-200/80 transition hover:border-[#A855F7] hover:text-white"
                aria-label="Close live player"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {/* Language & Channel Picker */}
          {matchLiveStreams.length > 0 && (
            <div className="mb-3 flex flex-wrap items-center gap-2">
              <span className="text-[11px] font-semibold tracking-wider text-purple-300/80 uppercase">
                Channels:
              </span>
              {matchLiveStreams.map((stream) => {
                const isSelected = activeRustStream?.id === stream.id;
                return (
                  <button
                    key={stream.id}
                    type="button"
                    onClick={() => {
                      setActiveRustStream(stream);
                      setUseBackupStream(false);
                    }}
                    className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                      isSelected
                        ? 'border-[#A855F7] bg-[#A855F7] text-white shadow-sm'
                        : 'border-[#34245C] bg-[#0B0714]/85 text-purple-100 hover:border-[#A855F7]'
                    }`}
                  >
                    {stream.label}
                  </button>
                );
              })}

              {activeRustStream?.backupUrl && (
                <button
                  type="button"
                  onClick={() => setUseBackupStream((prev) => !prev)}
                  className={`ml-auto rounded-lg border px-2.5 py-1.5 text-xs font-semibold transition ${
                    useBackupStream
                      ? 'border-amber-400/70 bg-amber-500/20 text-amber-200'
                      : 'border-[#34245C] bg-[#0B0714]/85 text-purple-200/85 hover:border-[#A855F7]'
                  }`}
                >
                  {useBackupStream ? 'Using Backup' : 'Backup Server'}
                </button>
              )}
            </div>
          )}

          {rustLiveError && (
            <div className="mb-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-3.5 py-2.5 text-xs text-amber-200">
              {rustLiveError}
            </div>
          )}

          {/* Direct Playback Viewport */}
          {activeRustStream && activeRustStreamUrl ? (
            activeRustDirectVideo ? (
              <VideoTheater
                key={`${activeRustDirectVideo.id}:${activeRustDirectVideo.url}`}
                video={activeRustDirectVideo}
                useRelay={useRelay}
                theaterGlow={theaterGlow}
                defaultPlaybackRate={defaultPlaybackRate}
                onToggleRelay={onToggleRelay}
                onRelaySessionBind={onRelaySessionBind}
                onRelaySessionEnd={onRelaySessionEnd}
                onOpenCast={(el) => onOpenCast(activeRustDirectVideo, el)}
                onVideoElementReady={onVideoElementReady}
              />
            ) : (
              <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[#34245C] bg-black">
                <iframe
                  key={activeRustStreamUrl}
                  src={activeRustStreamUrl}
                  title={`${selectedMatch.homeTeam} vs ${selectedMatch.awayTeam} — ${activeRustStream.label}`}
                  allow="autoplay; fullscreen; encrypted-media; picture-in-picture"
                  allowFullScreen
                  referrerPolicy="no-referrer"
                  className="h-full w-full border-0"
                />
              </div>
            )
          ) : (
            <div className="rounded-xl border border-[#34245C] bg-[#0B0714]/80 px-5 py-8 text-center">
              {rustLiveLoading ? (
                <div className="flex flex-col items-center gap-2.5 text-sm text-purple-200/85">
                  <Loader2 className="h-6 w-6 animate-spin text-[#A855F7]" />
                  <span>Looking for active language channels…</span>
                </div>
              ) : (
                <>
                  <Radio className="mx-auto h-7 w-7 text-purple-300/60" />
                  <p className="mt-2.5 text-sm font-semibold text-white">
                    No live feed is broadcasting for this match right now.
                  </p>
                  <p className="mx-auto mt-1 max-w-md text-xs leading-relaxed text-purple-200/75">
                    Language &amp; channel links usually appear about 15 minutes before kickoff and close shortly after full time.
                  </p>
                  {(rustLiveCheckedAt || rustLiveUpdated) && (
                    <p className="mt-2 font-mono text-[10px] text-purple-300/65">
                      {rustLiveCheckedAt && (
                        <span>
                          Last checked: {new Date(rustLiveCheckedAt).toLocaleString()}
                        </span>
                      )}
                      {rustLiveCheckedAt && rustLiveUpdated && <span aria-hidden="true"> · </span>}
                      {rustLiveUpdated && (
                        <span>
                          Schedule updated: {new Date(rustLiveUpdated).toLocaleString()}
                        </span>
                      )}
                    </p>
                  )}
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2">
                    <button
                      type="button"
                      onClick={() => void refreshRustLiveFeeds(selectedMatch, true)}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-[#A855F7] px-4 py-2 text-xs font-semibold text-white transition hover:bg-[#C084FC]"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      <span>Check Live Feeds</span>
                    </button>
                    {selectedMatch.watchUrl && (
                      <button
                        type="button"
                        onClick={() =>
                          void loadPlayablePage(
                            selectedMatch.watchUrl!,
                            `${selectedMatch.homeTeam} vs ${selectedMatch.awayTeam}`,
                            'rust',
                            selectedMatch.homeLogo || selectedMatch.awayLogo,
                          )
                        }
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[#34245C] bg-[#140E24] px-3.5 py-2 text-xs font-semibold text-purple-100 transition hover:border-[#A855F7]"
                      >
                        <ExternalLink className="h-3.5 w-3.5" />
                        <span>Try Match Page</span>
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {/* Other Live Broadcasts On Air Right Now */}
          {otherLiveStreams.length > 0 && (
            <div className="mt-4 border-t border-[#34245C]/80 pt-3">
              <div className="mb-2 text-[11px] font-semibold tracking-wider text-purple-300/80 uppercase">
                Live Right Now
              </div>
              <div className="flex flex-wrap gap-2">
                {otherLiveStreams.slice(0, 8).map((stream) => (
                  <button
                    key={stream.id}
                    type="button"
                    onClick={() => {
                      setMatchLiveStreams(globalLiveStreams.filter((s) => s.title === stream.title));
                      setActiveRustStream(stream);
                      setUseBackupStream(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-[#34245C] bg-[#0B0714]/85 px-2.5 py-1.5 text-xs font-medium text-purple-100 transition hover:border-[#A855F7]"
                  >
                    <span className="h-1.5 w-1.5 rounded-full bg-red-400" />
                    <span className="max-w-[180px] truncate">{stream.title}</span>
                    <span className="rounded bg-purple-500/25 px-1.5 py-0.5 font-mono text-[10px] text-purple-200">
                      {stream.label}
                    </span>
                  </button>
                ))}
              </div>
            </div>
          )}
        </section>
      )}

      {/* Active Movie / Series Theater Player */}
      {(inspectLoading || inspectData || inspectError) && (
        <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-4 sm:p-5">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="flex items-center gap-2 text-xs font-medium text-[var(--sv-accent)]">
                <Flame className="h-3.5 w-3.5" />
                <span>{SOURCE_LABELS[selectedSource]} Stream</span>
              </div>
              <h2 className="mt-0.5 truncate font-display text-lg font-bold text-[var(--sv-text)]">
                {selectedTitle || inspectData?.pageTitle}
              </h2>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {inspectData && onShareMovieToChat && (
                <button
                  type="button"
                  onClick={() =>
                    onShareMovieToChat(
                      inspectData.pageTitle || selectedTitle || 'Movie',
                      inspectData.finalUrl,
                    )
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                >
                  <Send className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
                  <span>Send to Friend</span>
                </button>
              )}

              {inspectData && (
                <button
                  type="button"
                  onClick={() => onOpenInExtractor(inspectData.finalUrl)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                >
                  <ExternalLink className="h-3.5 w-3.5 text-[var(--sv-muted)]" />
                  <span>Extractor View</span>
                </button>
              )}

              <button
                type="button"
                onClick={closeMoviePlayer}
                className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-1.5 text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
                aria-label="Close player"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          {inspectLoading ? (
            <div className="flex aspect-video flex-col items-center justify-center gap-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] text-sm text-[var(--sv-muted)]">
              <Loader2 className="h-6 w-6 animate-spin text-[var(--sv-accent)]" />
              <span>Fetching ad-free stream from {SOURCE_LABELS[selectedSource]}…</span>
            </div>
          ) : (
            <>
              {inspectError && (
                <div className="mb-4 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-amber-300">
                  {inspectError}
                </div>
              )}

              {activeVideo && (
                <VideoTheater
                  key={`${activeVideo.id}:${activeVideo.url}`}
                  video={activeVideo}
                  useRelay={useRelay}
                  theaterGlow={theaterGlow}
                  defaultPlaybackRate={defaultPlaybackRate}
                  onToggleRelay={onToggleRelay}
                  onRelaySessionBind={onRelaySessionBind}
                  onRelaySessionEnd={onRelaySessionEnd}
                  onOpenCast={(el) => onOpenCast(activeVideo, el)}
                  onVideoElementReady={onVideoElementReady}
                />
              )}

              {inspectData && inspectData.videos.length > 1 && (
                <div className="mt-3 flex flex-wrap items-center gap-2">
                  <span className="text-xs text-[var(--sv-muted)]">Sources:</span>
                  {inspectData.videos.map((v, idx) => (
                    <button
                      key={v.id}
                      type="button"
                      onClick={() => setActiveVideo(v)}
                      className={`rounded-lg border px-2.5 py-1 text-xs font-medium transition ${
                        activeVideo?.id === v.id
                          ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)] text-[var(--sv-accent)]'
                          : 'border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-text)] hover:border-[var(--sv-accent)]'
                      }`}
                    >
                      {v.qualityLabel || `Stream ${idx + 1}`} ({v.format.toUpperCase()})
                    </button>
                  ))}
                  {activeVideo && (
                    <button
                      type="button"
                      onClick={() => onOpenCast(activeVideo)}
                      className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-3 py-1.5 text-xs font-semibold text-[var(--sv-accent-fg)]"
                    >
                      <Tv className="h-3.5 w-3.5" />
                      <span>Cast</span>
                    </button>
                  )}
                </div>
              )}

              {inspectData && (inspectData.seasons?.length || inspectData.episodes?.length) ? (
                <div className="mt-4 space-y-3 border-t border-[var(--sv-border)] pt-4">
                  {inspectData.seasons && inspectData.seasons.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-xs font-semibold text-[var(--sv-muted)]">Seasons:</span>
                      {inspectData.seasons.map((s) => (
                        <button
                          key={s.url}
                          type="button"
                          onClick={() => void loadPlayablePage(s.url, `${selectedTitle} · ${s.label}`, selectedSource)}
                          className={`rounded-lg border px-3 py-1.5 text-xs font-semibold transition ${
                            s.active
                              ? 'border-[var(--sv-accent)] bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                              : 'border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-text)] hover:border-[var(--sv-accent)]'
                          }`}
                        >
                          {s.label}
                        </button>
                      ))}
                    </div>
                  )}

                  {inspectData.episodes && inspectData.episodes.length > 0 && (
                    <div>
                      <div className="mb-2 text-xs font-semibold text-[var(--sv-muted)]">
                        Episodes ({inspectData.episodes.length})
                      </div>
                      <div className="grid max-h-60 grid-cols-1 gap-2 overflow-y-auto pr-1 sm:grid-cols-2 lg:grid-cols-3">
                        {inspectData.episodes.map((ep) => (
                          <button
                            key={ep.url}
                            type="button"
                            onClick={() => void loadPlayablePage(ep.url, `${ep.number} · ${ep.title}`, selectedSource)}
                            className={`flex items-center justify-between gap-2 rounded-lg border px-3 py-2 text-left text-xs transition ${
                              ep.active
                                ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)] text-[var(--sv-text)]'
                                : 'border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-text)] hover:border-[var(--sv-accent)]'
                            }`}
                          >
                            <div className="min-w-0 flex-1">
                              <span className="font-mono font-semibold text-[var(--sv-accent)]">
                                E{ep.number}
                              </span>{' '}
                              <span className="truncate">{ep.title}</span>
                            </div>
                            {ep.duration && (
                              <span className="shrink-0 font-mono text-[11px] text-[var(--sv-muted)] tabular-nums">
                                {ep.duration}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : null}
            </>
          )}
        </section>
      )}

      {/* Horizon / Sodium / Rust Shell Header + Search + Quick Strip */}
      <section
        className={`relative overflow-hidden rounded-2xl border border-[var(--sv-border)] p-4 sm:p-5 ${
          isRust
            ? 'bg-gradient-to-br from-[#190D33]/92 via-[#2E1065]/78 to-[#140E24]/92 backdrop-blur-md'
            : 'bg-[var(--sv-surface)]'
        }`}
      >
        {/* Featured Ronaldo/Messi/Neymar banner layer inside Rust header */}
        {isRust && (
          <>
            <img
              src={RUST_BG_IMAGE}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 h-full w-full object-cover object-[center_18%] opacity-45 mix-blend-multiply sm:w-3/4"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, rgba(20, 14, 36, 0.92) 0%, rgba(20, 14, 36, 0.65) 48%, rgba(46, 16, 101, 0.25) 100%)',
              }}
            />
          </>
        )}

        <div className="relative z-10">
          {/* Top Source Bar: Hamburger + Stylized Wordmark + Horizon/Sodium Switcher */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setDrawerOpen(true)}
                className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/85 text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] hover:text-[var(--sv-accent)]"
                aria-label="Open browse categories menu"
                title={isRust ? 'Matches, Leagues & News' : 'Categories, Platforms, Languages & Genres'}
              >
                <Menu className="h-4.5 w-4.5" />
              </button>

              <button
                type="button"
                onClick={() => applyFilter(DEFAULT_FILTER)}
                className="group flex items-center gap-2 text-left"
              >
                <span className="relative inline-flex items-center border-y border-l border-[var(--sv-accent)]/70 px-2 py-0.5 font-display text-lg font-extrabold tracking-tight uppercase sm:text-xl">
                  <span className="text-[var(--sv-accent)]">
                    {isRust ? activeSourceName.slice(0, 2) : activeSourceName.slice(0, 3)}
                  </span>
                  <span className="text-[var(--sv-text)]">
                    {isRust ? activeSourceName.slice(2) : activeSourceName.slice(3)}
                  </span>
                </span>
              </button>
            </div>

            {/* 2-Source Top Switcher: Horizon (Red) | Sodium (Blue) */}
            <div
              role="tablist"
              aria-label="Catalog source"
              className="grid grid-cols-2 gap-1 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)]/90 p-1"
            >
              <button
                type="button"
                role="tab"
                aria-selected={source === 'horizon'}
                onClick={() => switchSource('horizon')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition sm:px-4 ${
                  source === 'horizon'
                    ? 'bg-[#EF4444] text-white shadow-sm'
                    : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
                }`}
              >
                Horizon
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={source === 'sodium'}
                onClick={() => switchSource('sodium')}
                className={`rounded-lg px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition sm:px-4 ${
                  source === 'sodium'
                    ? 'bg-[#3B82F6] text-white shadow-sm'
                    : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
                }`}
              >
                Sodium
              </button>
            </div>
          </div>

          {/* Rust Sports Bar positioned cleanly below Horizon & Sodium */}
          <button
            type="button"
            role="tab"
            aria-selected={isRust}
            onClick={() => switchSource('rust')}
            className={`group relative mt-2.5 flex w-full items-center justify-between gap-3 overflow-hidden rounded-xl border px-3.5 py-2 text-left transition ${
              isRust
                ? 'border-[#A855F7] bg-[#A855F7]/24 text-white shadow-sm shadow-purple-950/50'
                : 'border-[#34245C]/80 bg-[#130C24]/75 text-purple-100 hover:border-[#A855F7]/80 hover:bg-[#1B1133]/85'
            }`}
          >
            <img
              src={RUST_BG_IMAGE}
              alt=""
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 h-full w-1/2 object-cover object-[center_20%] opacity-25 transition duration-300 group-hover:opacity-40 sm:w-2/5"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-0"
              style={{
                background:
                  'linear-gradient(90deg, rgba(19, 12, 36, 0.96) 0%, rgba(19, 12, 36, 0.85) 55%, rgba(88, 28, 135, 0.25) 100%)',
              }}
            />
            <div className="relative z-10 flex min-w-0 items-center gap-2.5">
              <span
                className={`inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg ${
                  isRust ? 'bg-[#A855F7] text-white' : 'bg-[#A855F7]/20 text-purple-300'
                }`}
              >
                <Trophy className="h-3.5 w-3.5" />
              </span>
              <span className="truncate text-xs font-bold tracking-wide text-white">Rust</span>
              <span className="hidden truncate text-[11px] text-purple-200/75 sm:inline">
                Live Football, Cricket &amp; Scores
              </span>
            </div>
            <span
              className={`relative z-10 shrink-0 rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold tracking-wider uppercase ${
                isRust
                  ? 'bg-[#A855F7] text-white'
                  : 'border border-[#A855F7]/40 bg-[#A855F7]/15 text-purple-200'
              }`}
            >
              {isRust ? 'Active' : 'Sports'}
            </span>
          </button>

          {/* Search Input */}
          <form onSubmit={handleSearchSubmit} className="mt-4 flex gap-2">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-[var(--sv-muted)]" />
              <input
                type="text"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                placeholder={
                  isRust
                    ? 'Search teams, leagues, or matches on Rust…'
                    : `Title, year, IMDb, genre, lang on ${activeSourceName}…`
                }
                aria-label={`Search ${activeSourceName}`}
                className="w-full rounded-full border border-[var(--sv-border)] bg-[var(--sv-bg)]/90 py-2.5 pr-10 pl-10 text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/70 focus:border-[var(--sv-accent)] focus:outline-none"
              />
              {(searchInput || activeQuery) && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchInput('');
                    setActiveQuery('');
                    setPage(1);
                  }}
                  className="absolute top-1/2 right-3 -translate-y-1/2 rounded-full p-1 text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
                  aria-label="Clear search"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <button
              type="submit"
              disabled={catalogLoading}
              className="inline-flex shrink-0 items-center justify-center rounded-full bg-[var(--sv-accent)] px-5 py-2.5 text-xs font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-60"
            >
              Search
            </button>
          </form>

          {/* Quick Category & Platform / League Row */}
          {isRust ? (
            <div className="mt-3.5 flex items-center gap-2 overflow-x-auto pb-1">
              {RUST_QUICK_CATEGORIES.map((cat) => {
                const active = !activeQuery && isFilterEqual(activeFilter, cat.filter);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => applyFilter(cat.filter)}
                    className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                      active
                        ? 'border-[var(--sv-accent)] bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                        : 'border-[var(--sv-border)] bg-[var(--sv-bg)]/85 text-[var(--sv-text)] hover:border-[var(--sv-accent)]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}

              <span className="h-4 w-px shrink-0 bg-[var(--sv-border)]" aria-hidden="true" />

              {RUST_LEAGUE_CHIPS.map((league) => {
                const active = !activeQuery && isFilterEqual(activeFilter, league.filter);
                return (
                  <button
                    key={league.id}
                    type="button"
                    onClick={() => applyFilter(league.filter)}
                    className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                      active
                        ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)] text-white'
                        : 'border-[var(--sv-border)] bg-[var(--sv-bg)]/80 text-[var(--sv-muted)] hover:border-[var(--sv-accent)] hover:text-white'
                    }`}
                  >
                    {league.label}
                  </button>
                );
              })}
            </div>
          ) : (
            <div className="mt-3.5 flex items-center gap-2 overflow-x-auto pb-1">
              {QUICK_CATEGORIES.slice(0, 4).map((cat) => {
                const active = !activeQuery && isFilterEqual(activeFilter, cat.filter);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => applyFilter(cat.filter)}
                    className={`shrink-0 rounded-full border px-3.5 py-1.5 text-xs font-semibold whitespace-nowrap transition ${
                      active
                        ? 'border-[var(--sv-accent)] bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                        : 'border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-text)] hover:border-[var(--sv-accent)]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}

              <span className="h-4 w-px shrink-0 bg-[var(--sv-border)]" aria-hidden="true" />

              {QUICK_PLATFORMS.map((plat) => {
                const active = !activeQuery && isFilterEqual(activeFilter, plat.filter);
                return (
                  <button
                    key={plat.id}
                    type="button"
                    onClick={() => applyFilter(plat.filter)}
                    title={plat.label}
                    className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-bold whitespace-nowrap transition ${
                      active
                        ? 'border-[var(--sv-accent)] bg-[var(--sv-accent-soft)] text-[var(--sv-text)]'
                        : 'border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-muted)] hover:border-[var(--sv-accent)] hover:text-[var(--sv-text)]'
                    }`}
                  >
                    <span className={active ? 'text-[var(--sv-accent)]' : plat.badgeColor}>
                      {plat.shortCode}
                    </span>
                  </button>
                );
              })}

              {QUICK_CATEGORIES.slice(4).map((cat) => {
                const active = !activeQuery && isFilterEqual(activeFilter, cat.filter);
                return (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => applyFilter(cat.filter)}
                    className={`shrink-0 rounded-full border px-3 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                      active
                        ? 'border-[var(--sv-accent)] bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                        : 'border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-muted)] hover:border-[var(--sv-accent)] hover:text-[var(--sv-text)]'
                    }`}
                  >
                    {cat.label}
                  </button>
                );
              })}
            </div>
          )}

          <p className="mt-2.5 text-xs text-[var(--sv-muted)]">
            {isRust ? (
              <>
                Live &amp; upcoming matches and tables for top pro leagues on{' '}
                <span className="font-semibold text-[var(--sv-text)]">Rust</span>.
              </>
            ) : (
              <>
                Live movies &amp; series fetched cleanly from{' '}
                <span className="font-semibold text-[var(--sv-text)]">{activeSourceName}</span>{' '}
                without popups or ads.
              </>
            )}
          </p>
        </div>
      </section>

      {/* Dedicated Rust Sports View */}
      {isRust ? (
        <>
          <RustSportsView
            category={activeFilter.category}
            tag={activeFilter.tag}
            query={activeQuery}
            matches={catalog?.sportsMatches || []}
            articles={catalog?.sportsArticles || []}
            standings={catalog?.sportsStandings || []}
            loading={catalogLoading}
            error={catalogError}
            favoriteTeams={favoriteTeams}
            favoriteLeagues={favoriteLeagues}
            favoritePlayers={favoritePlayers}
            preferences={rustPreferences}
            onOpenPreferences={() => setPrefsOpen(true)}
            onOpenFavorites={openFavoritesDrawer}
            onToggleFavoriteTeam={onToggleFavoriteTeam}
            onRetry={() => void fetchCatalog(source, activeFilter, activeQuery, page)}
            onResetFilter={() => applyFilter(DEFAULT_FILTER)}
            onPlayMatch={handlePlayRustMatch}
            onOpenArticle={(article) => {
              onOpenInExtractor(article.url);
            }}
          />
          <RustPreferencesDrawer
            open={prefsOpen}
            preferences={rustPreferences}
            browserPermission={browserPermission}
            onRequestBrowserPermission={onRequestBrowserPermission}
            onSendTestNotification={onSendTestNotification}
            onUpdate={onUpdateRustPreferences}
            onClose={() => setPrefsOpen(false)}
          />
        </>
      ) : (
        <>

      {/* Catalog Error State */}
      {catalogError && (
        <section className="rounded-xl border border-red-500/40 bg-red-500/10 p-5 text-center">
          <p className="text-sm font-medium text-red-400">{catalogError}</p>
          <button
            type="button"
            onClick={() => void fetchCatalog(source, activeFilter, activeQuery, page)}
            className="mt-3 inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-[var(--sv-bg)] px-3.5 py-2 text-xs font-semibold text-[var(--sv-text)] hover:border-[var(--sv-accent)]"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            <span>Retry</span>
          </button>
        </section>
      )}

      {/* Catalog Loading Skeleton */}
      {catalogLoading && (
        <div className="grid grid-cols-3 gap-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div
              key={idx}
              className="overflow-hidden rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)]"
            >
              <div className="aspect-[2/3] animate-pulse bg-[var(--sv-surface-2)]" />
              <div className="space-y-1.5 p-2.5">
                <div className="h-3 w-4/5 animate-pulse rounded bg-[var(--sv-surface-2)]" />
                <div className="h-2.5 w-1/2 animate-pulse rounded bg-[var(--sv-surface-2)]" />
              </div>
            </div>
          ))}
        </div>
      )}

      {/* Catalog Content: Spotlight + Main Grid */}
      {!catalogLoading && !catalogError && catalog && (
        <div className="space-y-6">
          {/* New Releases HDCam Spotlight Rail */}
          {showSpotlight && (
            <section className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-base font-bold tracking-tight text-[var(--sv-text)] sm:text-lg">
                  New Releases HDCam
                </h2>
              </div>

              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {spotlightItems.map((spot) => {
                  const showSpotImg = spot.posterUrl && !brokenPosters[spot.id];
                  return (
                    <button
                      key={spot.pageUrl}
                      type="button"
                      onClick={() => handleSelectItem(spot)}
                      className="group text-left"
                    >
                      <div className="relative aspect-video w-full overflow-hidden rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] transition group-hover:border-[var(--sv-accent)]">
                        {showSpotImg ? (
                          <img
                            src={spot.posterUrl}
                            alt={spot.title}
                            referrerPolicy="no-referrer"
                            onError={() =>
                              setBrokenPosters((prev) => ({ ...prev, [spot.id]: true }))
                            }
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full items-center justify-center bg-[var(--sv-surface-2)] text-[var(--sv-muted)]">
                            <Clapperboard className="h-8 w-8 opacity-60" />
                          </div>
                        )}
                        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/80 via-black/20 to-transparent" />
                        {spot.languages.length > 0 && (
                          <div className="absolute bottom-2.5 left-2.5 flex items-center gap-1.5">
                            {spot.languages.slice(0, 3).map((lang) => (
                              <span
                                key={lang}
                                className="rounded bg-black/75 px-1.5 py-0.5 font-mono text-[10px] font-semibold uppercase text-white"
                              >
                                {lang}
                              </span>
                            ))}
                          </div>
                        )}
                        <span className="absolute right-3 bottom-2.5 inline-flex h-8 w-8 items-center justify-center rounded-full bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-md transition group-hover:scale-105">
                          <Play className="ml-0.5 h-3.5 w-3.5 fill-current" />
                        </span>
                      </div>
                      <div className="mt-2 truncate text-sm font-semibold text-[var(--sv-text)] group-hover:text-[var(--sv-accent)]">
                        {spot.title}
                      </div>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Now Playing / Filtered Row Header */}
          <section className="space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <h1 className="font-display text-lg font-bold tracking-tight text-[var(--sv-text)] sm:text-xl">
                  {activeQuery ? `Results for "${activeQuery}"` : activeFilter.label}
                </h1>
                {(!isFilterEqual(activeFilter, DEFAULT_FILTER) || activeQuery) && (
                  <button
                    type="button"
                    onClick={() => applyFilter(DEFAULT_FILTER)}
                    className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-2.5 py-1 text-[11px] font-medium text-[var(--sv-muted)] transition hover:border-[var(--sv-accent)] hover:text-[var(--sv-text)]"
                  >
                    Reset
                  </button>
                )}
              </div>

              <span className="font-mono text-xs text-[var(--sv-muted)] tabular-nums">
                {catalog.countLabel || `Page ${catalog.page} of ${catalog.totalPages}`}
              </span>
            </div>

            {catalog.items.length === 0 ? (
              <div className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] px-6 py-12 text-center">
                <Film className="mx-auto h-8 w-8 text-[var(--sv-muted)]" />
                <p className="mt-3 text-sm font-semibold text-[var(--sv-text)]">
                  No titles matched {activeQuery ? `"${activeQuery}"` : 'this filter'} on{' '}
                  {activeSourceName}.
                </p>
                <button
                  type="button"
                  onClick={() => applyFilter(DEFAULT_FILTER)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-4 py-2 text-xs font-semibold text-[var(--sv-accent-fg)]"
                >
                  Back to Home
                </button>
              </div>
            ) : (
              <div className="grid grid-cols-3 gap-2.5 sm:grid-cols-4 sm:gap-3.5 md:grid-cols-5 lg:grid-cols-6">
                {catalog.items.map((item) => {
                  const showImg = item.posterUrl && !brokenPosters[item.id];
                  return (
                    <button
                      key={item.pageUrl}
                      type="button"
                      onClick={() => handleSelectItem(item)}
                      className="group flex flex-col text-left"
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] transition group-hover:border-[var(--sv-accent)]">
                        {showImg ? (
                          <img
                            src={item.posterUrl}
                            alt={item.title}
                            referrerPolicy="no-referrer"
                            loading="lazy"
                            onError={() =>
                              setBrokenPosters((prev) => ({ ...prev, [item.id]: true }))
                            }
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="flex h-full w-full flex-col items-center justify-center gap-2 bg-[var(--sv-surface-2)] p-3 text-center text-[var(--sv-muted)]">
                            <Clapperboard className="h-6 w-6 opacity-60" />
                            <span className="line-clamp-2 text-[11px] font-semibold">
                              {item.title}
                            </span>
                          </div>
                        )}

                        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-16 bg-gradient-to-t from-black/85 via-black/35 to-transparent" />

                        {item.qualityBadge && (
                          <span className="absolute top-1.5 left-1.5 rounded bg-black/80 px-1.5 py-0.5 font-mono text-[9px] font-bold tracking-wider uppercase text-white">
                            {item.qualityBadge}
                          </span>
                        )}

                        {item.ageRating && (
                          <span className="absolute top-1.5 right-1.5 rounded bg-amber-400/95 px-1.5 py-0.5 font-mono text-[9px] font-bold text-slate-950">
                            {item.ageRating}
                          </span>
                        )}

                        {(item.seasonBadge || item.languages.length > 0) && (
                          <div className="absolute right-1.5 bottom-1.5 left-1.5 flex flex-wrap items-center gap-1">
                            {item.seasonBadge && (
                              <span className="rounded bg-[var(--sv-accent)] px-1.5 py-0.5 font-mono text-[9px] font-bold text-[var(--sv-accent-fg)]">
                                {item.seasonBadge}
                              </span>
                            )}
                            {item.languages.slice(0, 4).map((lang) => (
                              <span
                                key={lang}
                                className="rounded bg-black/75 px-1 py-0.5 font-mono text-[9px] font-semibold uppercase text-white/95"
                              >
                                {lang}
                              </span>
                            ))}
                          </div>
                        )}

                        <div className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/0 opacity-0 transition group-hover:bg-black/40 group-hover:opacity-100">
                          <span className="inline-flex h-10 w-10 items-center justify-center rounded-full bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-lg">
                            <Play className="ml-0.5 h-4.5 w-4.5 fill-current" />
                          </span>
                        </div>
                      </div>

                      <div className="mt-1.5 space-y-0.5 px-0.5">
                        <div className="line-clamp-1 text-xs font-semibold text-[var(--sv-text)] transition group-hover:text-[var(--sv-accent)] sm:text-[13px]">
                          {item.title}
                        </div>
                        <div className="truncate font-mono text-[11px] text-[var(--sv-muted)] tabular-nums">
                          {item.subtitle || (item.kind === 'series' ? 'Series' : 'Movie')}
                        </div>
                      </div>
                    </button>
                  );
                })}
              </div>
            )}
          </section>

          {/* Pagination */}
          {catalog.totalPages > 1 && (
            <div className="flex items-center justify-between rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] px-4 py-3">
              <button
                type="button"
                disabled={page <= 1 || catalogLoading}
                onClick={() => setPage((p) => Math.max(1, p - 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] disabled:opacity-40"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                <span>Previous</span>
              </button>

              <span className="font-mono text-xs text-[var(--sv-muted)] tabular-nums">
                Page {catalog.page} of {catalog.totalPages}
              </span>

              <button
                type="button"
                disabled={page >= catalog.totalPages || catalogLoading}
                onClick={() => setPage((p) => Math.min(catalog.totalPages, p + 1))}
                className="inline-flex items-center gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] disabled:opacity-40"
              >
                <span>Next</span>
                <ChevronRight className="h-3.5 w-3.5" />
              </button>
            </div>
          )}
        </div>
      )}
        </>
      )}
      </div>
    </div>
  );
}
