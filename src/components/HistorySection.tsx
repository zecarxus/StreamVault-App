import { Clapperboard, History, Play, Search, Send, Trash2, X } from 'lucide-react';
import { useMemo, useState } from 'react';
import type { HistoryEntry } from '../types';

interface HistorySectionProps {
  history: HistoryEntry[];
  isSignedIn: boolean;
  onPlayEntry: (entry: HistoryEntry) => void;
  onDeleteOne: (entry: HistoryEntry) => void;
  onClearAll: () => void;
  onShareMovie?: (title: string, url: string) => void;
  onGoToBrowse?: () => void;
}

type HistorySourceFilter = 'all' | 'horizon' | 'sodium' | 'rust' | 'extractor';

function formatRelativeTime(timestampMs: number): string {
  const diffSec = Math.max(0, Math.floor((Date.now() - timestampMs) / 1000));
  if (diffSec < 60) return 'Just now';
  const diffMin = Math.floor(diffSec / 60);
  if (diffMin < 60) return `${diffMin}m ago`;
  const diffHr = Math.floor(diffMin / 60);
  if (diffHr < 24) return `${diffHr}h ago`;
  const diffDay = Math.floor(diffHr / 24);
  if (diffDay === 1) return 'Yesterday';
  if (diffDay < 7) return `${diffDay}d ago`;
  return new Date(timestampMs).toLocaleDateString();
}

function formatSourceName(source?: HistoryEntry['source']): string {
  if (source === 'horizon') return 'Horizon';
  if (source === 'sodium') return 'Sodium';
  if (source === 'rust') return 'Rust';
  return 'Extractor';
}

export function HistorySection({
  history,
  isSignedIn,
  onPlayEntry,
  onDeleteOne,
  onClearAll,
  onShareMovie,
  onGoToBrowse,
}: HistorySectionProps) {
  const [brokenThumbs, setBrokenThumbs] = useState<Record<string, boolean>>({});
  const [searchQuery, setSearchQuery] = useState('');
  const [sourceFilter, setSourceFilter] = useState<HistorySourceFilter>('all');
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const counts = useMemo(() => {
    let horizon = 0;
    let sodium = 0;
    let rust = 0;
    let extractor = 0;
    for (const item of history) {
      if (item.source === 'horizon') horizon += 1;
      else if (item.source === 'sodium') sodium += 1;
      else if (item.source === 'rust') rust += 1;
      else extractor += 1;
    }
    return { total: history.length, horizon, sodium, rust, extractor };
  }, [history]);

  const filteredHistory = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return history.filter((item) => {
      const normalizedSource = item.source || 'extractor';
      if (sourceFilter !== 'all' && normalizedSource !== sourceFilter) return false;
      if (!q) return true;
      return (
        item.pageTitle.toLowerCase().includes(q) ||
        item.siteName.toLowerCase().includes(q) ||
        item.url.toLowerCase().includes(q)
      );
    });
  }, [history, searchQuery, sourceFilter]);

  const filterTabs: Array<{ id: HistorySourceFilter; label: string; count: number }> = [
    { id: 'all', label: 'All', count: counts.total },
    { id: 'horizon', label: 'Horizon', count: counts.horizon },
    { id: 'sodium', label: 'Sodium', count: counts.sodium },
    { id: 'rust', label: 'Rust', count: counts.rust },
    { id: 'extractor', label: 'Extractor', count: counts.extractor },
  ];

  return (
    <div className="space-y-5">
      <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-5 sm:p-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div>
            <h1 className="font-display text-xl font-bold tracking-tight text-[var(--sv-text)]">
              Watch History
            </h1>
            <p className="mt-1 text-xs text-[var(--sv-muted)]">
              {isSignedIn
                ? 'Synced to your account. Resume playback, share with friends, or remove titles 1 by 1.'
                : 'Saved on this device. Resume playback or remove titles 1 by 1.'}
            </p>
            {history.length > 0 && (
              <div className="mt-2.5 flex flex-wrap items-center gap-2 font-mono text-xs text-[var(--sv-muted)] tabular-nums">
                <span>{counts.total} watched</span>
                <span aria-hidden="true">·</span>
                <span>{counts.horizon} Horizon</span>
                <span aria-hidden="true">·</span>
                <span>{counts.sodium} Sodium</span>
                <span aria-hidden="true">·</span>
                <span>{counts.rust} Rust</span>
                <span aria-hidden="true">·</span>
                <span>{counts.extractor} Extractor</span>
              </div>
            )}
          </div>

          {history.length > 0 && (
            <div className="flex items-center gap-2">
              {confirmClearAll ? (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      onClearAll();
                      setConfirmClearAll(false);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/60 bg-red-500/15 px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-red-300 transition hover:bg-red-500/25"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    <span>Confirm Clear ({history.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2 text-xs font-medium text-[var(--sv-muted)] transition hover:text-[var(--sv-text)]"
                  >
                    Cancel
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-2 text-xs font-semibold whitespace-nowrap text-[var(--sv-muted)] transition hover:border-red-500/50 hover:text-red-400"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  <span>Clear All ({history.length})</span>
                </button>
              )}
            </div>
          )}
        </div>

        {history.length > 0 && (
          <div className="mt-4 flex flex-col gap-3 border-t border-[var(--sv-border)] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <div className="relative flex-1 sm:max-w-sm">
              <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sv-muted)]" />
              <input
                type="text"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter history by title or site…"
                aria-label="Filter watch history"
                className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] py-2 pr-8 pl-9 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/70 focus:border-[var(--sv-accent)] focus:outline-none"
              />
              {searchQuery && (
                <button
                  type="button"
                  onClick={() => setSearchQuery('')}
                  className="absolute top-1/2 right-2 -translate-y-1/2 rounded p-1 text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
                  aria-label="Clear filter"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>

            <div
              role="group"
              aria-label="Filter by source"
              className="flex flex-wrap items-center gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-1"
            >
              {filterTabs.map((tab) => {
                const active = sourceFilter === tab.id;
                return (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSourceFilter(tab.id)}
                    className={`rounded-md px-2.5 py-1 text-xs font-medium whitespace-nowrap transition ${
                      active
                        ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                        : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
                    }`}
                  >
                    {tab.label}{' '}
                    <span className="font-mono text-[10px] opacity-80 tabular-nums">
                      ({tab.count})
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </section>

      {history.length === 0 ? (
        <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] px-6 py-14 text-center">
          <History className="mx-auto h-9 w-9 text-[var(--sv-muted)] opacity-60" />
          <p className="mt-3 text-sm font-semibold text-[var(--sv-text)]">
            Your watch history is empty
          </p>
          <p className="mt-1 text-xs text-[var(--sv-muted)]">
            Open any title from Horizon, Sodium, Rust, or the Link Extractor and it will appear here.
          </p>
          {onGoToBrowse && (
            <button
              type="button"
              onClick={onGoToBrowse}
              className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-4 py-2 text-xs font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
            >
              <Play className="h-3.5 w-3.5 fill-current" />
              <span>Browse Catalog</span>
            </button>
          )}
        </section>
      ) : filteredHistory.length === 0 ? (
        <section className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] px-6 py-12 text-center">
          <Search className="mx-auto h-8 w-8 text-[var(--sv-muted)] opacity-60" />
          <p className="mt-3 text-sm font-semibold text-[var(--sv-text)]">
            No matching watched titles
          </p>
          <p className="mt-1 text-xs text-[var(--sv-muted)]">
            Try another keyword or switch back to All sources.
          </p>
          <button
            type="button"
            onClick={() => {
              setSearchQuery('');
              setSourceFilter('all');
            }}
            className="mt-4 inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-4 py-2 text-xs font-semibold text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
          >
            Reset Filters
          </button>
        </section>
      ) : (
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {filteredHistory.map((item) => {
            const thumbKey = item.id || item.url;
            const showThumb = Boolean(item.thumbnailUrl && !brokenThumbs[thumbKey]);
            return (
              <div
                key={thumbKey}
                className="group flex items-center gap-3.5 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-3.5 transition hover:border-[var(--sv-accent)]/60"
              >
                <button
                  type="button"
                  onClick={() => onPlayEntry(item)}
                  className="relative flex h-20 w-14 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)]"
                  title={`Watch ${item.pageTitle}`}
                >
                  {showThumb ? (
                    <img
                      src={item.thumbnailUrl}
                      alt={item.pageTitle}
                      referrerPolicy="no-referrer"
                      onError={() => setBrokenThumbs((prev) => ({ ...prev, [thumbKey]: true }))}
                      className="h-full w-full object-cover transition duration-200 group-hover:scale-105"
                    />
                  ) : (
                    <Clapperboard className="h-5 w-5 text-[var(--sv-muted)]" />
                  )}
                  <span className="pointer-events-none absolute inset-0 flex items-center justify-center bg-black/50 opacity-0 transition group-hover:opacity-100">
                    <Play className="h-4 w-4 fill-current text-white" />
                  </span>
                </button>

                <div className="min-w-0 flex-1">
                  <button
                    type="button"
                    onClick={() => onPlayEntry(item)}
                    className="block w-full truncate text-left font-display text-sm font-semibold text-[var(--sv-text)] transition hover:text-[var(--sv-accent)]"
                  >
                    {item.pageTitle}
                  </button>
                  <div className="mt-1 flex items-center gap-1.5 truncate text-[11px] text-[var(--sv-muted)]">
                    <span className="font-medium text-[var(--sv-accent)]">
                      {formatSourceName(item.source)}
                    </span>
                    <span aria-hidden="true">·</span>
                    <span className="truncate">{item.siteName}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-2 font-mono text-[11px] text-[var(--sv-muted)] tabular-nums">
                    <span>{formatRelativeTime(item.inspectedAt)}</span>
                    <span aria-hidden="true">·</span>
                    <span>
                      {item.videoCount} {item.videoCount === 1 ? 'stream' : 'streams'}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => onPlayEntry(item)}
                    className="inline-flex items-center gap-1 rounded-lg bg-[var(--sv-accent)] px-3 py-2 text-xs font-semibold whitespace-nowrap text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
                    title={`Play ${item.pageTitle}`}
                  >
                    <Play className="h-3.5 w-3.5 fill-current" />
                    <span className="hidden sm:inline">Watch</span>
                  </button>

                  {onShareMovie && (
                    <button
                      type="button"
                      onClick={() => onShareMovie(item.pageTitle, item.url)}
                      className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-2 text-[var(--sv-muted)] transition hover:border-[var(--sv-accent)] hover:text-[var(--sv-accent)]"
                      title={`Send "${item.pageTitle}" to a friend`}
                      aria-label={`Send ${item.pageTitle} to a friend`}
                    >
                      <Send className="h-3.5 w-3.5" />
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onDeleteOne(item)}
                    className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-2 text-[var(--sv-muted)] transition hover:border-red-500/50 hover:text-red-400"
                    title={`Remove "${item.pageTitle}" from history`}
                    aria-label={`Remove ${item.pageTitle} from watch history`}
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
