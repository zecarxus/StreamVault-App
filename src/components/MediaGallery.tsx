import {
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Download,
  Film,
  Image as ImageIcon,
  Maximize2,
  Play,
  Search,
  Tv,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import type { ExtractedImage, ExtractedVideo, MediaFilter } from '../types';

interface MediaGalleryProps {
  videos: ExtractedVideo[];
  images: ExtractedImage[];
  activeVideoId: string | null;
  filter: MediaFilter;
  onFilterChange: (next: MediaFilter) => void;
  onSelectVideo: (video: ExtractedVideo) => void;
  onCastVideo: (video: ExtractedVideo) => void;
}

function SafeImage({
  image,
  className,
}: {
  image: ExtractedImage;
  className?: string;
}) {
  const [src, setSrc] = useState(image.url);
  const [failedBoth, setFailedBoth] = useState(false);

  useEffect(() => {
    setSrc(image.url);
    setFailedBoth(false);
  }, [image.url]);

  if (failedBoth) {
    return (
      <div className="flex h-full w-full flex-col items-center justify-center bg-[var(--sv-bg)] p-3 text-center text-[var(--sv-muted)]">
        <ImageIcon className="h-6 w-6 opacity-50" />
        <span className="mt-1.5 text-xs">Preview blocked by host</span>
      </div>
    );
  }

  return (
    <img
      src={src}
      alt={image.alt}
      loading="lazy"
      referrerPolicy="no-referrer"
      onError={() => {
        if (src !== image.proxyUrl) {
          setSrc(image.proxyUrl);
        } else {
          setFailedBoth(true);
        }
      }}
      className={className}
    />
  );
}

export function MediaGallery({
  videos,
  images,
  activeVideoId,
  filter,
  onFilterChange,
  onSelectVideo,
  onCastVideo,
}: MediaGalleryProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [lightboxIndex, setLightboxIndex] = useState<number | null>(null);

  const normalizedQuery = searchQuery.trim().toLowerCase();

  const filteredVideos = useMemo(() => {
    if (filter === 'images') return [];
    if (!normalizedQuery) return videos;
    return videos.filter(
      (v) =>
        v.title.toLowerCase().includes(normalizedQuery) ||
        v.host.toLowerCase().includes(normalizedQuery) ||
        v.format.toLowerCase().includes(normalizedQuery),
    );
  }, [videos, filter, normalizedQuery]);

  const filteredImages = useMemo(() => {
    if (filter === 'videos') return [];
    if (!normalizedQuery) return images;
    return images.filter(
      (img) =>
        img.alt.toLowerCase().includes(normalizedQuery) ||
        img.host.toLowerCase().includes(normalizedQuery),
    );
  }, [images, filter, normalizedQuery]);

  useEffect(() => {
    if (lightboxIndex === null) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setLightboxIndex(null);
      if (e.key === 'ArrowRight') {
        setLightboxIndex((prev) =>
          prev === null ? null : (prev + 1) % Math.max(1, filteredImages.length),
        );
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIndex((prev) =>
          prev === null
            ? null
            : (prev - 1 + Math.max(1, filteredImages.length)) % Math.max(1, filteredImages.length),
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIndex, filteredImages.length]);

  const copyUrl = async (id: string, url: string) => {
    try {
      await navigator.clipboard.writeText(url);
      setCopiedId(id);
      window.setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore clipboard failure
    }
  };

  const activeLightboxImage =
    lightboxIndex !== null && filteredImages[lightboxIndex] ? filteredImages[lightboxIndex] : null;

  return (
    <section className="space-y-6" aria-label="Extracted media results">
      {/* Filter + Search Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[var(--sv-border)] pb-4">
        <div className="inline-flex rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] p-1">
          {(
            [
              { id: 'all', label: `All Media (${videos.length + images.length})` },
              { id: 'videos', label: `Videos (${videos.length})` },
              { id: 'images', label: `Images (${images.length})` },
            ] as const
          ).map((tab) => {
            const active = filter === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => onFilterChange(tab.id)}
                className={`rounded-md px-3 py-1.5 text-xs font-medium transition ${
                  active
                    ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                    : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
                }`}
              >
                {tab.label}
              </button>
            );
          })}
        </div>

        <div className="relative w-full sm:w-64">
          <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-[var(--sv-muted)]" />
          <input
            type="text"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Filter by title, host, format…"
            className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] py-2 pr-3 pl-8 text-xs text-[var(--sv-text)] placeholder:text-[var(--sv-muted)] focus:border-[var(--sv-accent)] focus:outline-none"
          />
        </div>
      </div>

      {/* Videos Section */}
      {filteredVideos.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-[var(--sv-text)]">
              Extracted Video Streams
            </h3>
            <span className="font-mono text-xs text-[var(--sv-muted)]">
              {filteredVideos.length} found
            </span>
          </div>

          <div className="grid gap-3 md:grid-cols-2">
            {filteredVideos.map((vid) => {
              const isSelected = vid.id === activeVideoId;
              return (
                <div
                  key={vid.id}
                  className={`flex flex-col justify-between gap-4 rounded-xl border p-4 transition ${
                    isSelected
                      ? 'border-[var(--sv-accent)] bg-[var(--sv-surface-2)]'
                      : 'border-[var(--sv-border)] bg-[var(--sv-surface)] hover:border-[var(--sv-muted)]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <div className="flex h-16 w-24 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)]">
                      {vid.posterUrl ? (
                        <img
                          src={vid.posterUrl}
                          alt={vid.title}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      ) : (
                        <Film className="h-5 w-5 text-[var(--sv-muted)]" />
                      )}
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="line-clamp-2 text-sm font-semibold text-[var(--sv-text)]">
                        {vid.title}
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-x-2 text-xs text-[var(--sv-muted)]">
                        <span className="font-mono uppercase text-[var(--sv-accent)]">{vid.format}</span>
                        <span>·</span>
                        <span className="truncate">{vid.host}</span>
                        {vid.qualityLabel && (
                          <>
                            <span>·</span>
                            <span className="font-mono text-[var(--sv-text)]">{vid.qualityLabel}</span>
                          </>
                        )}
                      </div>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[var(--sv-border)] pt-3">
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => onSelectVideo(vid)}
                        className={`inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                          isSelected
                            ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                            : 'bg-[var(--sv-surface-2)] text-[var(--sv-text)] hover:bg-[var(--sv-accent)] hover:text-[var(--sv-accent-fg)]'
                        }`}
                      >
                        <Play className="h-3.5 w-3.5" />
                        <span>{isSelected ? 'Playing' : 'Load Player'}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => onCastVideo(vid)}
                        className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                      >
                        <Tv className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
                        <span>Cast</span>
                      </button>
                    </div>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => copyUrl(vid.id, vid.url)}
                        className="inline-flex items-center gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-2.5 py-1.5 text-xs text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                      >
                        {copiedId === vid.id ? (
                          <Check className="h-3.5 w-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        <span>{copiedId === vid.id ? 'Copied' : 'Copy'}</span>
                      </button>

                      {vid.format !== 'hls' && (
                        <a
                          href={vid.proxyUrl}
                          download
                          className="inline-flex items-center gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-2.5 py-1.5 text-xs text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
                        >
                          <Download className="h-3.5 w-3.5" />
                          <span>Save</span>
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Images Section */}
      {filteredImages.length > 0 && (
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <h3 className="font-display text-base font-semibold text-[var(--sv-text)]">
              Related Images &amp; Posters
            </h3>
            <span className="font-mono text-xs text-[var(--sv-muted)]">
              {filteredImages.length} assets
            </span>
          </div>

          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {filteredImages.map((img, idx) => (
              <div
                key={img.id}
                className="group overflow-hidden rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] transition hover:border-[var(--sv-accent)]"
              >
                <button
                  type="button"
                  onClick={() => setLightboxIndex(idx)}
                  className="relative block aspect-[4/3] w-full overflow-hidden bg-[var(--sv-bg)]"
                >
                  <SafeImage
                    image={img}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-[1.03]"
                  />
                  <span className="absolute right-2 bottom-2 inline-flex h-7 w-7 items-center justify-center rounded-md border border-slate-700 bg-black/75 text-slate-200 opacity-0 transition group-hover:opacity-100">
                    <Maximize2 className="h-3.5 w-3.5" />
                  </span>
                </button>

                <div className="flex items-center justify-between gap-2 border-t border-[var(--sv-border)] px-3 py-2">
                  <div className="min-w-0">
                    <div className="truncate text-xs font-medium text-[var(--sv-text)]">{img.alt}</div>
                    <div className="truncate font-mono text-[11px] text-[var(--sv-muted)]">{img.host}</div>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    <button
                      type="button"
                      onClick={() => copyUrl(img.id, img.url)}
                      className="rounded-md p-1.5 text-[var(--sv-muted)] transition hover:bg-[var(--sv-surface-2)] hover:text-[var(--sv-text)]"
                      title="Copy image URL"
                      aria-label="Copy image URL"
                    >
                      {copiedId === img.id ? (
                        <Check className="h-3.5 w-3.5 text-emerald-500" />
                      ) : (
                        <Copy className="h-3.5 w-3.5" />
                      )}
                    </button>
                    <a
                      href={img.proxyUrl}
                      download
                      className="rounded-md p-1.5 text-[var(--sv-muted)] transition hover:bg-[var(--sv-surface-2)] hover:text-[var(--sv-text)]"
                      title="Download image"
                      aria-label="Download image"
                    >
                      <Download className="h-3.5 w-3.5" />
                    </a>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {filteredVideos.length === 0 && filteredImages.length === 0 && (
        <div className="rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] px-6 py-10 text-center">
          <p className="text-sm text-[var(--sv-muted)]">No media items match the current filter.</p>
        </div>
      )}

      {/* Image Lightbox */}
      {activeLightboxImage && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/90 p-4"
          onClick={() => setLightboxIndex(null)}
          role="dialog"
          aria-modal="true"
        >
          <div
            className="relative flex max-h-[90vh] w-full max-w-4xl flex-col overflow-hidden rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)]"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-[var(--sv-border)] px-4 py-3">
              <div className="min-w-0">
                <div className="truncate text-sm font-semibold text-[var(--sv-text)]">
                  {activeLightboxImage.alt}
                </div>
                <div className="truncate font-mono text-xs text-[var(--sv-muted)]">
                  {activeLightboxImage.host} · {(lightboxIndex ?? 0) + 1} / {filteredImages.length}
                </div>
              </div>
              <div className="flex items-center gap-2">
                <a
                  href={activeLightboxImage.proxyUrl}
                  download
                  className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-text)] hover:border-[var(--sv-accent)]"
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>Download</span>
                </a>
                <button
                  type="button"
                  onClick={() => setLightboxIndex(null)}
                  className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-2 text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
                  aria-label="Close preview"
                >
                  <X className="h-4 w-4" />
                </button>
              </div>
            </div>

            <div className="relative flex flex-1 items-center justify-center overflow-hidden bg-black p-4">
              <SafeImage
                image={activeLightboxImage}
                className="max-h-[70vh] w-auto max-w-full rounded object-contain"
              />

              {filteredImages.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((prev) =>
                        prev === null
                          ? 0
                          : (prev - 1 + filteredImages.length) % filteredImages.length,
                      )
                    }
                    className="absolute left-3 rounded-lg border border-slate-700 bg-black/75 p-2 text-white hover:border-slate-500"
                    aria-label="Previous image"
                  >
                    <ChevronLeft className="h-5 w-5" />
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setLightboxIndex((prev) =>
                        prev === null ? 0 : (prev + 1) % filteredImages.length,
                      )
                    }
                    className="absolute right-3 rounded-lg border border-slate-700 bg-black/75 p-2 text-white hover:border-slate-500"
                    aria-label="Next image"
                  >
                    <ChevronRight className="h-5 w-5" />
                  </button>
                </>
              )}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
