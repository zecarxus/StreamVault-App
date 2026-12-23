import type {
  FavoriteLeague,
  FavoritePlayer,
  FavoriteTeam,
  SportsMatchItem,
  SportsStandingLeague,
} from '../types';

export type RustTimeFormat = 'auto' | '12h' | '24h';
export type RustCardDensity = 'comfortable' | 'compact';
export type RustKickoffReminder = 'off' | '0' | '15' | '30' | '45';
export type RustLeagueGroup = 'major' | 'more';

export interface RustLeagueOption {
  id: string;
  name: string;
  shortName: string;
  group: RustLeagueGroup;
  defaultEnabled: boolean;
}

export interface RustPreferences {
  timeFormat: RustTimeFormat;
  timezone: string; // 'auto' or IANA timezone string
  cardDensity: RustCardDensity;
  kickoffReminder: RustKickoffReminder;
  selectedLeagueIds: string[];
}

export const RUST_PRO_LEAGUES: RustLeagueOption[] = [
  // Major & default-ON leagues (21 total)
  { id: '7', name: 'Premier League', shortName: 'Premier League', group: 'major', defaultEnabled: true },
  { id: '11', name: 'LaLiga', shortName: 'LaLiga', group: 'major', defaultEnabled: true },
  { id: '17', name: 'Serie A', shortName: 'Serie A', group: 'major', defaultEnabled: true },
  { id: '25', name: 'Bundesliga', shortName: 'Bundesliga', group: 'major', defaultEnabled: true },
  { id: '35', name: 'Ligue 1', shortName: 'Ligue 1', group: 'major', defaultEnabled: true },
  { id: '572', name: 'Champions League', shortName: 'UCL', group: 'major', defaultEnabled: true },
  { id: '104', name: 'MLS', shortName: 'MLS', group: 'major', defaultEnabled: true },
  { id: '113', name: 'Brasileirão Série A', shortName: 'Brasileirão', group: 'major', defaultEnabled: true },
  { id: '649', name: 'Saudi Pro League', shortName: 'Saudi League', group: 'major', defaultEnabled: true },
  { id: '573', name: 'UEFA Europa League', shortName: 'Europa League', group: 'major', defaultEnabled: true },
  { id: '7685', name: 'UEFA Conference League', shortName: 'Conference League', group: 'major', defaultEnabled: true },
  { id: '472', name: 'UEFA Super Cup', shortName: 'UEFA Super Cup', group: 'major', defaultEnabled: true },
  { id: '7016', name: 'UEFA Nations League', shortName: 'Nations League', group: 'major', defaultEnabled: true },
  { id: '6316', name: 'UEFA Euro', shortName: 'Euro', group: 'major', defaultEnabled: true },
  { id: '5930', name: 'FIFA World Cup', shortName: 'World Cup', group: 'major', defaultEnabled: true },
  { id: '5096', name: 'FIFA Club World Cup', shortName: 'Club World Cup', group: 'major', defaultEnabled: true },
  { id: '595', name: 'Copa América', shortName: 'Copa América', group: 'major', defaultEnabled: true },
  { id: '102', name: 'CONMEBOL Libertadores', shortName: 'Libertadores', group: 'major', defaultEnabled: true },
  { id: '389', name: 'CONMEBOL Sudamericana', shortName: 'Sudamericana', group: 'major', defaultEnabled: true },
  { id: '623', name: 'AFC Champions League Elite', shortName: 'AFC Champions', group: 'major', defaultEnabled: true },
  { id: '6164', name: 'Saudi Super Cup', shortName: 'Saudi Super Cup', group: 'major', defaultEnabled: true },

  // More Leagues & Cups (OFF by default)
  { id: '6172', name: 'Indian Super League', shortName: 'ISL', group: 'more', defaultEnabled: false },
  { id: '8', name: 'FA Cup', shortName: 'FA Cup', group: 'more', defaultEnabled: false },
  { id: '9', name: 'EFL Cup', shortName: 'EFL Cup', group: 'more', defaultEnabled: false },
  { id: '1', name: 'EFL Championship', shortName: 'Championship', group: 'more', defaultEnabled: false },
  { id: '13', name: 'Copa del Rey', shortName: 'Copa del Rey', group: 'more', defaultEnabled: false },
  { id: '20', name: 'Coppa Italia', shortName: 'Coppa Italia', group: 'more', defaultEnabled: false },
  { id: '28', name: 'DFB-Pokal', shortName: 'DFB-Pokal', group: 'more', defaultEnabled: false },
  { id: '37', name: 'Coupe de France', shortName: 'Coupe de France', group: 'more', defaultEnabled: false },
  { id: '73', name: 'Liga Portugal', shortName: 'Liga Portugal', group: 'more', defaultEnabled: false },
  { id: '57', name: 'Eredivisie', shortName: 'Eredivisie', group: 'more', defaultEnabled: false },
  { id: '78', name: 'Süper Lig', shortName: 'Süper Lig', group: 'more', defaultEnabled: false },
  { id: '61', name: 'Scottish Premiership', shortName: 'Scottish Prem', group: 'more', defaultEnabled: false },
  { id: '98', name: 'Jupiler Pro League', shortName: 'Jupiler Pro', group: 'more', defaultEnabled: false },
  { id: '141', name: 'Liga MX', shortName: 'Liga MX', group: 'more', defaultEnabled: false },
  { id: '570', name: 'International Friendlies', shortName: 'Friendlies', group: 'more', defaultEnabled: false },
];

export const ALL_RUST_LEAGUE_IDS = RUST_PRO_LEAGUES.map((l) => l.id);
const ALL_RUST_LEAGUE_ID_SET = new Set(ALL_RUST_LEAGUE_IDS);
export const DEFAULT_RUST_LEAGUE_IDS = RUST_PRO_LEAGUES.filter((l) => l.defaultEnabled).map(
  (l) => l.id,
);

export const RUST_TIMEZONE_OPTIONS: Array<{ value: string; label: string }> = [
  { value: 'auto', label: 'Auto (device timezone)' },
  { value: 'UTC', label: 'UTC (GMT+0)' },
  { value: 'Asia/Kolkata', label: 'India (IST · UTC+5:30)' },
  { value: 'Europe/London', label: 'London (UK)' },
  { value: 'Europe/Madrid', label: 'Madrid / Central Europe' },
  { value: 'Europe/Berlin', label: 'Berlin' },
  { value: 'Europe/Paris', label: 'Paris' },
  { value: 'America/New_York', label: 'New York (Eastern)' },
  { value: 'America/Chicago', label: 'Chicago (Central)' },
  { value: 'America/Los_Angeles', label: 'Los Angeles (Pacific)' },
  { value: 'America/Sao_Paulo', label: 'São Paulo (BRT)' },
  { value: 'Asia/Dubai', label: 'Dubai (GST)' },
  { value: 'Asia/Tokyo', label: 'Tokyo (JST)' },
  { value: 'Australia/Sydney', label: 'Sydney (AEST)' },
];

export const RUST_PREFS_STORAGE_KEY = 'streamvault_rust_prefs_v1';
const RUST_LEAGUES_MIGRATION_KEY = 'streamvault_rust_leagues_v3';

export const DEFAULT_RUST_PREFERENCES: RustPreferences = {
  timeFormat: 'auto',
  timezone: 'auto',
  cardDensity: 'comfortable',
  kickoffReminder: '15',
  selectedLeagueIds: DEFAULT_RUST_LEAGUE_IDS,
};

export function loadRustPreferences(): RustPreferences {
  try {
    const raw = window.localStorage.getItem(RUST_PREFS_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(RUST_LEAGUES_MIGRATION_KEY, '1');
      return DEFAULT_RUST_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<RustPreferences>;
    let selectedLeagueIds = Array.isArray(parsed.selectedLeagueIds)
      ? parsed.selectedLeagueIds
          .map((id) => (typeof id === 'string' || typeof id === 'number' ? String(id).trim() : ''))
          .filter((id) => id && ALL_RUST_LEAGUE_ID_SET.has(id))
      : [...DEFAULT_RUST_LEAGUE_IDS];

    let migrated = false;
    if (!window.localStorage.getItem(RUST_LEAGUES_MIGRATION_KEY)) {
      const merged = new Set([...selectedLeagueIds, ...DEFAULT_RUST_LEAGUE_IDS]);
      selectedLeagueIds = ALL_RUST_LEAGUE_IDS.filter((lid) => merged.has(lid));
      migrated = true;
      window.localStorage.setItem(RUST_LEAGUES_MIGRATION_KEY, '1');
    }

    const result: RustPreferences = {
      timeFormat:
        parsed.timeFormat === '12h' || parsed.timeFormat === '24h' || parsed.timeFormat === 'auto'
          ? parsed.timeFormat
          : 'auto',
      timezone:
        typeof parsed.timezone === 'string' && parsed.timezone.trim()
          ? parsed.timezone.trim()
          : 'auto',
      cardDensity:
        parsed.cardDensity === 'compact' || parsed.cardDensity === 'comfortable'
          ? parsed.cardDensity
          : 'comfortable',
      kickoffReminder:
        parsed.kickoffReminder === 'off' ||
        parsed.kickoffReminder === '0' ||
        parsed.kickoffReminder === '15' ||
        parsed.kickoffReminder === '30' ||
        parsed.kickoffReminder === '45'
          ? parsed.kickoffReminder
          : '15',
      selectedLeagueIds,
    };
    if (migrated) {
      saveRustPreferences(result);
    }
    return result;
  } catch {
    return DEFAULT_RUST_PREFERENCES;
  }
}

export function saveRustPreferences(prefs: RustPreferences): void {
  try {
    window.localStorage.setItem(RUST_PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota errors
  }
}

function getSafeTimeZone(tz: string): string | undefined {
  if (!tz || tz === 'auto') return undefined;
  try {
    Intl.DateTimeFormat(undefined, { timeZone: tz });
    return tz;
  } catch {
    return undefined;
  }
}

export function formatRustKickoffClock(iso: string, prefs: RustPreferences): {
  time: string;
  dayLabel: string | null;
} {
  const ms = Date.parse(iso);
  if (!Number.isFinite(ms)) return { time: 'TBD', dayLabel: null };
  const date = new Date(ms);
  const now = new Date();
  const timeZone = getSafeTimeZone(prefs.timezone);

  const timeOpts: Intl.DateTimeFormatOptions = {
    hour: '2-digit',
    minute: '2-digit',
    ...(timeZone ? { timeZone } : {}),
    ...(prefs.timeFormat === '12h'
      ? { hour12: true }
      : prefs.timeFormat === '24h'
        ? { hour12: false }
        : {}),
  };

  let time = '';
  try {
    time = date.toLocaleTimeString([], timeOpts);
  } catch {
    time = date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });
  }

  const dayKeyOpts: Intl.DateTimeFormatOptions = {
    year: 'numeric',
    month: 'numeric',
    day: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  };

  const todayKey = now.toLocaleDateString('en-CA', dayKeyOpts);
  const matchKey = date.toLocaleDateString('en-CA', dayKeyOpts);

  if (todayKey === matchKey) {
    return { time, dayLabel: null };
  }

  const tomorrow = new Date(now.getTime() + 24 * 60 * 60 * 1000);
  if (tomorrow.toLocaleDateString('en-CA', dayKeyOpts) === matchKey) {
    return { time, dayLabel: 'Tomorrow' };
  }

  const dayLabel = date.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(timeZone ? { timeZone } : {}),
  });
  return { time, dayLabel };
}

export function formatRustCountdown(iso: string, nowMs: number): string | null {
  const startMs = Date.parse(iso);
  if (!Number.isFinite(startMs)) return null;
  const diffMs = startMs - nowMs;
  if (diffMs <= 0) return 'STARTING SOON';

  const totalMins = Math.floor(diffMs / 60000);
  if (totalMins < 1) return 'STARTING SOON';
  if (totalMins < 60) return `IN ${totalMins}M`;

  const totalHours = Math.floor(totalMins / 60);
  const remMins = totalMins % 60;
  if (totalHours < 24) {
    return remMins > 0 ? `IN ${totalHours}H ${remMins}M` : `IN ${totalHours}H`;
  }

  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `IN ${days}D ${remHours}H` : `IN ${days}D`;
}

function competitionNameMatchesSelected(rawName: string, selectedIds: Set<string>): boolean {
  const n = rawName.toLowerCase();
  if (selectedIds.has('7') && (n === 'premier league' || (n.includes('premier league') && !n.includes('indian') && !n.includes('scottish')))) return true;
  if (selectedIds.has('11') && (n.includes('laliga') || n.includes('la liga'))) return true;
  if (selectedIds.has('17') && n.includes('serie a') && !n.includes('brasileir')) return true;
  if (selectedIds.has('25') && n.includes('bundesliga')) return true;
  if (selectedIds.has('35') && n.includes('ligue 1')) return true;
  if (selectedIds.has('572') && n.includes('champions league') && !n.includes('afc')) return true;
  if (selectedIds.has('104') && (n === 'mls' || n.includes('major league soccer'))) return true;
  if (selectedIds.has('113') && n.includes('brasileir')) return true;
  if (selectedIds.has('649') && n.includes('saudi') && !n.includes('super cup')) return true;
  if (selectedIds.has('573') && n.includes('europa league')) return true;
  if (selectedIds.has('7685') && n.includes('conference league')) return true;
  if (selectedIds.has('472') && n.includes('uefa super cup')) return true;
  if (selectedIds.has('7016') && n.includes('nations league')) return true;
  if (selectedIds.has('6316') && (n === 'euro' || n.includes('uefa euro'))) return true;
  if (selectedIds.has('5930') && n.includes('world cup') && !n.includes('club world cup')) return true;
  if (selectedIds.has('5096') && n.includes('club world cup')) return true;
  if (selectedIds.has('595') && n.includes('copa am')) return true;
  if (selectedIds.has('102') && n.includes('libertadores')) return true;
  if (selectedIds.has('389') && n.includes('sudamericana')) return true;
  if (selectedIds.has('623') && n.includes('afc') && n.includes('champions')) return true;
  if (selectedIds.has('6164') && n.includes('saudi') && n.includes('super cup')) return true;
  if (selectedIds.has('6172') && n.includes('indian super league')) return true;
  if (selectedIds.has('8') && n === 'fa cup') return true;
  if (selectedIds.has('9') && (n === 'efl cup' || n.includes('carabao'))) return true;
  if (selectedIds.has('1') && (n === 'championship' || n.includes('efl championship'))) return true;
  if (selectedIds.has('13') && n.includes('copa del rey')) return true;
  if (selectedIds.has('20') && n.includes('coppa italia')) return true;
  if (selectedIds.has('28') && (n.includes('dfb-pokal') || n.includes('dfb pokal'))) return true;
  if (selectedIds.has('37') && n.includes('coupe de france')) return true;
  if (selectedIds.has('73') && (n.includes('liga portugal') || n.includes('primeira liga'))) return true;
  if (selectedIds.has('57') && n.includes('eredivisie')) return true;
  if (selectedIds.has('78') && (n.includes('süper lig') || n.includes('super lig'))) return true;
  if (selectedIds.has('61') && n.includes('scottish premiership')) return true;
  if (selectedIds.has('98') && n.includes('jupiler')) return true;
  if (selectedIds.has('141') && n.includes('liga mx')) return true;
  if (selectedIds.has('570') && (n.includes('friendly international') || n.includes('international friendlies'))) return true;
  return false;
}

export function matchBelongsToLeagueIds(match: SportsMatchItem, selectedIds: Set<string>): boolean {
  if (selectedIds.size === 0) return false;
  const compId = match.competitionId != null ? String(match.competitionId).trim() : '';
  if (compId && ALL_RUST_LEAGUE_ID_SET.has(compId)) {
    return selectedIds.has(compId);
  }
  return competitionNameMatchesSelected(match.competition, selectedIds);
}

export function leagueMatchesSelectedIds(
  league: SportsStandingLeague,
  selectedIds: Set<string>,
): boolean {
  if (selectedIds.size === 0) return false;
  const id = league.id != null ? String(league.id).trim() : '';
  if (id && ALL_RUST_LEAGUE_ID_SET.has(id)) {
    return selectedIds.has(id);
  }
  return competitionNameMatchesSelected(league.name, selectedIds);
}

const CLUB_NOISE_WORDS = new Set(['fc', 'cf', 'sc', 'ac', 'fk', 'cd', 'afc', 'club', 'de', 'la', 'the', 'sv', 'rb']);

function normalizeClubTokens(raw: string): string {
  return raw
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9\s]/g, ' ')
    .split(/\s+/)
    .filter((tok) => tok && !CLUB_NOISE_WORDS.has(tok))
    .join(' ');
}

export function doesFavoriteTeamMatch(favTeamOrClub: string, candidateTeam: string): boolean {
  const aRaw = favTeamOrClub.trim().toLowerCase();
  const bRaw = candidateTeam.trim().toLowerCase();
  if (!aRaw || !bRaw) return false;
  if (aRaw === bRaw) return true;

  const aNorm = normalizeClubTokens(favTeamOrClub);
  const bNorm = normalizeClubTokens(candidateTeam);
  if (!aNorm || !bNorm) return false;
  if (aNorm === bNorm) return true;

  if (aNorm.length >= 4 && bNorm.length >= 4) {
    // Allow prefix / phrase containment (e.g. "al nassr" <-> "al nassr riyadh", "inter miami" <-> "inter miami cf")
    if (aNorm.includes(bNorm) || bNorm.includes(aNorm)) {
      return true;
    }
  }
  return false;
}

export interface MatchFavoriteSummary {
  matched: boolean;
  reasons: string[];
  hasTeam: boolean;
  hasLeague: boolean;
  hasPlayer: boolean;
}

export function getMatchFavoriteInfo(
  match: SportsMatchItem,
  favoriteTeams: FavoriteTeam[],
  favoriteLeagues: FavoriteLeague[],
  favoritePlayers: FavoritePlayer[],
): MatchFavoriteSummary {
  const reasons: string[] = [];
  let hasTeam = false;
  let hasLeague = false;
  let hasPlayer = false;

  for (const team of favoriteTeams) {
    if (
      doesFavoriteTeamMatch(team.name, match.homeTeam) ||
      doesFavoriteTeamMatch(team.name, match.awayTeam)
    ) {
      hasTeam = true;
      reasons.push(team.name);
      break;
    }
  }

  for (const player of favoritePlayers) {
    if (
      player.clubName &&
      (doesFavoriteTeamMatch(player.clubName, match.homeTeam) ||
        doesFavoriteTeamMatch(player.clubName, match.awayTeam))
    ) {
      hasPlayer = true;
      reasons.push(player.name);
      break;
    }
  }

  if (favoriteLeagues.length > 0) {
    const favLeagueIds = new Set(favoriteLeagues.map((l) => String(l.id)));
    if (matchBelongsToLeagueIds(match, favLeagueIds)) {
      hasLeague = true;
      if (reasons.length === 0) {
        const matchedLeague =
          favoriteLeagues.find((l) => l.id === match.competitionId) ||
          favoriteLeagues.find((l) =>
            matchBelongsToLeagueIds(match, new Set([String(l.id)])),
          );
        if (matchedLeague) {
          reasons.push(matchedLeague.name);
        }
      }
    }
  }

  return {
    matched: hasTeam || hasLeague || hasPlayer,
    reasons,
    hasTeam,
    hasLeague,
    hasPlayer,
  };
}

export function leagueMatchesAnyFavorite(
  league: SportsStandingLeague,
  favoriteTeams: FavoriteTeam[],
  favoriteLeagues: FavoriteLeague[],
  favoritePlayers: FavoritePlayer[],
): boolean {
  if (favoriteLeagues.length > 0) {
    const favLeagueIds = new Set(favoriteLeagues.map((l) => String(l.id)));
    if (leagueMatchesSelectedIds(league, favLeagueIds)) return true;
  }
  for (const row of league.rows) {
    if (favoriteTeams.some((t) => doesFavoriteTeamMatch(t.name, row.team))) {
      return true;
    }
    if (
      favoritePlayers.some(
        (p) => p.clubName && doesFavoriteTeamMatch(p.clubName, row.team),
      )
    ) {
      return true;
    }
  }
  return false;
}
