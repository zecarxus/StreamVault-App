import type { SportsMatchItem, SportsStandingLeague } from '../types';

export type RustTimeFormat = 'auto' | '12h' | '24h';
export type RustCardDensity = 'comfortable' | 'compact';
export type RustKickoffReminder = 'off' | '0' | '15' | '30' | '45';

export interface RustLeagueOption {
  id: string;
  name: string;
  shortName: string;
}

export interface RustPreferences {
  timeFormat: RustTimeFormat;
  timezone: string; // 'auto' or IANA timezone string
  cardDensity: RustCardDensity;
  kickoffReminder: RustKickoffReminder;
  selectedLeagueIds: string[];
}

export const RUST_PRO_LEAGUES: RustLeagueOption[] = [
  { id: '7', name: 'Premier League', shortName: 'Premier League' },
  { id: '11', name: 'LaLiga', shortName: 'LaLiga' },
  { id: '17', name: 'Serie A', shortName: 'Serie A' },
  { id: '25', name: 'Bundesliga', shortName: 'Bundesliga' },
  { id: '35', name: 'Ligue 1', shortName: 'Ligue 1' },
  { id: '572', name: 'Champions League', shortName: 'UCL' },
  { id: '104', name: 'MLS', shortName: 'MLS' },
  { id: '113', name: 'Brasileirão Série A', shortName: 'Brasileirão' },
  { id: '102', name: 'CONMEBOL Libertadores', shortName: 'Libertadores' },
  { id: '389', name: 'CONMEBOL Sudamericana', shortName: 'Sudamericana' },
  { id: '649', name: 'Saudi Pro League', shortName: 'Saudi League' },
];

export const ALL_RUST_LEAGUE_IDS = RUST_PRO_LEAGUES.map((l) => l.id);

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
const RUST_SAUDI_MIGRATION_KEY = 'streamvault_rust_saudi_v1';

export const DEFAULT_RUST_PREFERENCES: RustPreferences = {
  timeFormat: 'auto',
  timezone: 'auto',
  cardDensity: 'comfortable',
  kickoffReminder: '15',
  selectedLeagueIds: ALL_RUST_LEAGUE_IDS,
};

export function loadRustPreferences(): RustPreferences {
  try {
    const raw = window.localStorage.getItem(RUST_PREFS_STORAGE_KEY);
    if (!raw) {
      window.localStorage.setItem(RUST_SAUDI_MIGRATION_KEY, '1');
      return DEFAULT_RUST_PREFERENCES;
    }
    const parsed = JSON.parse(raw) as Partial<RustPreferences>;
    const validIds = new Set(ALL_RUST_LEAGUE_IDS);
    let selectedLeagueIds = Array.isArray(parsed.selectedLeagueIds)
      ? parsed.selectedLeagueIds.filter((id): id is string => typeof id === 'string' && validIds.has(id))
      : ALL_RUST_LEAGUE_IDS;

    let migratedSaudi = false;
    if (!window.localStorage.getItem(RUST_SAUDI_MIGRATION_KEY)) {
      if (!selectedLeagueIds.includes('649')) {
        selectedLeagueIds = [...selectedLeagueIds, '649'];
        migratedSaudi = true;
      }
      window.localStorage.setItem(RUST_SAUDI_MIGRATION_KEY, '1');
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
    if (migratedSaudi) {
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

export function matchBelongsToLeagueIds(match: SportsMatchItem, selectedIds: Set<string>): boolean {
  if (selectedIds.size === 0) return false;
  if (match.competitionId && selectedIds.has(match.competitionId)) return true;

  const comp = match.competition.toLowerCase();
  if (selectedIds.has('7') && comp.includes('premier league')) return true;
  if (selectedIds.has('11') && (comp.includes('laliga') || comp.includes('la liga'))) return true;
  if (selectedIds.has('17') && comp.includes('serie a') && !comp.includes('brasileir')) return true;
  if (selectedIds.has('25') && comp.includes('bundesliga')) return true;
  if (selectedIds.has('35') && comp.includes('ligue 1')) return true;
  if (selectedIds.has('572') && comp.includes('champions league')) return true;
  if (selectedIds.has('104') && (comp === 'mls' || comp.includes('major league soccer'))) return true;
  if (selectedIds.has('113') && comp.includes('brasileir')) return true;
  if (selectedIds.has('102') && comp.includes('libertadores')) return true;
  if (selectedIds.has('389') && comp.includes('sudamericana')) return true;
  if (selectedIds.has('649') && (match.competitionId === '6164' || comp.includes('saudi'))) return true;
  return false;
}

export function leagueMatchesSelectedIds(
  league: SportsStandingLeague,
  selectedIds: Set<string>,
): boolean {
  if (selectedIds.size === 0) return false;
  if (selectedIds.has(String(league.id))) return true;
  const n = league.name.toLowerCase();
  if (selectedIds.has('7') && n.includes('premier league')) return true;
  if (selectedIds.has('11') && (n.includes('laliga') || n.includes('la liga'))) return true;
  if (selectedIds.has('17') && n.includes('serie a') && !n.includes('brasileir')) return true;
  if (selectedIds.has('25') && n.includes('bundesliga')) return true;
  if (selectedIds.has('35') && n.includes('ligue 1')) return true;
  if (selectedIds.has('572') && n.includes('champions league')) return true;
  if (selectedIds.has('104') && (n === 'mls' || n.includes('major league soccer'))) return true;
  if (selectedIds.has('113') && n.includes('brasileir')) return true;
  if (selectedIds.has('102') && n.includes('libertadores')) return true;
  if (selectedIds.has('389') && n.includes('sudamericana')) return true;
  if (selectedIds.has('649') && n.includes('saudi')) return true;
  return false;
}
