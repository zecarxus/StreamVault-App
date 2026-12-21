export type MediaFilter = 'all' | 'videos' | 'images';

export type AppSection = 'browse' | 'extractor' | 'friends' | 'history';

export type CatalogSourceId = 'horizon' | 'sodium' | 'rust';

export type CatalogCategory =
  | 'all'
  | 'latest'
  | 'movie'
  | 'series'
  | 'bollywood'
  | 'hollywood'
  | 'korean'
  | 'south'
  | 'british'
  | 'japanese'
  | 'live'
  | 'featured'
  | 'my-league'
  | 'football'
  | 'news';

export interface CatalogItem {
  id: string;
  title: string;
  subtitle: string;
  year?: string;
  ageRating?: string;
  qualityBadge?: string;
  seasonBadge?: string;
  languages: string[];
  kind: 'movie' | 'series';
  posterUrl?: string;
  pageUrl: string;
  source: CatalogSourceId;
}

export interface CatalogResponse {
  source: CatalogSourceId;
  sourceName: string;
  baseUrl: string;
  page: number;
  totalPages: number;
  countLabel?: string;
  query: string;
  category: CatalogCategory;
  tag?: string;
  lang?: string;
  genre?: string;
  spotlight?: CatalogItem[];
  items: CatalogItem[];
  sportsMatches?: SportsMatchItem[];
  sportsArticles?: SportsArticleItem[];
  sportsStandings?: SportsStandingLeague[];
}

export interface SportsMatchItem {
  id: string;
  homeTeam: string;
  awayTeam: string;
  homeLogo?: string;
  awayLogo?: string;
  homeScore?: number;
  awayScore?: number;
  competition: string;
  competitionId?: string;
  competitionLogo?: string;
  sport: string;
  status: 'live' | 'upcoming' | 'finished';
  statusText: string;
  startTime: string;
  label?: string;
  watchUrl?: string;
  isFeatured: boolean;
  liveStreams?: SportsStreamOption[];
}

export interface SportsStreamOption {
  id: string;
  title: string;
  label: string;
  url: string;
  backupUrl?: string;
  kind: 'embed-player' | 'direct-stream';
}

export interface SportsArticleItem {
  id: string;
  title: string;
  summary: string;
  publishedAt: string;
  thumbnailUrl?: string;
  url: string;
  category?: string;
}

export interface SportsStandingRow {
  position: number;
  team: string;
  teamLogo?: string;
  played: number;
  won: number;
  drawn: number;
  lost: number;
  points: number;
  goalDiff?: number;
}

export interface SportsStandingLeague {
  id: string;
  name: string;
  logo?: string;
  rows: SportsStandingRow[];
}

export interface SeriesSeasonLink {
  label: string;
  url: string;
  active: boolean;
}

export interface SeriesEpisodeLink {
  number: string;
  title: string;
  duration?: string;
  url: string;
  active: boolean;
}

export interface ExtractedVideo {
  id: string;
  url: string;
  proxyUrl: string;
  title: string;
  format: 'hls' | 'mp4' | 'webm' | 'dash' | 'stream';
  mimeType?: string;
  posterUrl?: string;
  qualityLabel?: string;
  sourceKind: 'direct' | 'html-video' | 'meta' | 'script-stream' | 'embed-extracted';
  host: string;
}

export interface ExtractedImage {
  id: string;
  url: string;
  proxyUrl: string;
  alt: string;
  width?: number;
  height?: number;
  sourceKind: 'og-image' | 'poster' | 'gallery' | 'json-ld';
  host: string;
}

export interface InspectResult {
  sourceUrl: string;
  finalUrl: string;
  pageTitle: string;
  siteName: string;
  description: string;
  videos: ExtractedVideo[];
  images: ExtractedImage[];
  embedCandidates: string[];
  seasons?: SeriesSeasonLink[];
  episodes?: SeriesEpisodeLink[];
  blockedAdsCount: number;
  inspectedAt: number;
}

export interface HistoryEntry {
  id?: string;
  url: string;
  pageTitle: string;
  siteName: string;
  source?: 'horizon' | 'sodium' | 'rust' | 'extractor';
  videoCount: number;
  imageCount: number;
  thumbnailUrl?: string;
  inspectedAt: number;
}

export interface UserProfile {
  uid: string;
  username: string;
  displayName: string;
  shareWatchHistory: boolean;
  avatarData?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface FriendshipItem {
  id: string;
  userA: string;
  userB: string;
  userAUsername: string;
  userBUsername: string;
  userADisplayName: string;
  userBDisplayName: string;
  requesterId: string;
  status: 'pending' | 'accepted';
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface ChatMessageItem {
  id: string;
  friendshipId: string;
  senderId: string;
  senderUsername: string;
  text: string;
  sharedMovieTitle?: string;
  sharedMovieUrl?: string;
  createdAtMs: number;
}

export interface SharedWatchActivity {
  id: string;
  ownerId: string;
  ownerUsername: string;
  ownerDisplayName: string;
  title: string;
  siteName: string;
  source: 'horizon' | 'sodium' | 'rust' | 'extractor';
  pageUrl: string;
  posterUrl?: string;
  watchedAtMs: number;
}

export interface FavoriteTeam {
  name: string;
  logo?: string;
  league?: string;
}

export interface FavoriteLeague {
  id: string;
  name: string;
}

export interface FavoritePlayer {
  id?: string;
  name: string;
  clubName?: string;
  clubId?: string;
  photo?: string;
}

export interface NotificationItem {
  id: string;
  kind: 'message' | 'match-live' | 'match-soon' | 'system';
  title: string;
  body: string;
  createdAtMs: number;
  read: boolean;
  friendshipId?: string;
  match?: SportsMatchItem;
  iconUrl?: string;
}
