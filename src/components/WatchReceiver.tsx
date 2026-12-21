import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { Component, type ErrorInfo, type ReactNode, useEffect, useState } from 'react';
import type { ExtractedVideo } from '../types';
import { APP_THEMES, applyThemeToDocument, loadSavedSettings } from '../utils/themes';
import { CastModal } from './CastModal';
import { VideoTheater } from './VideoTheater';

class ReceiverErrorBoundary extends Component<
  { children: ReactNode; streamUrl: string; onExit: () => void },
  { errorMessage: string | null }
> {
  state = { errorMessage: null as string | null };

  static getDerivedStateFromError(error: Error) {
    return { errorMessage: error.message || 'Unexpected playback error on this TV browser.' };
  }

  componentDidCatch(_error: Error, _info: ErrorInfo) {
    // Handled cleanly in fallback UI
  }

  render() {
    if (this.state.errorMessage) {
      return (
        <div className="mx-auto max-w-xl rounded-xl border border-red-500/40 bg-red-500/10 p-6 text-center text-sm text-[var(--sv-text)]">
          <p className="font-semibold text-red-400">Unable to initialize TV player</p>
          <p className="mt-2 text-xs text-[var(--sv-muted)]">{this.state.errorMessage}</p>
          <div className="mt-4 flex flex-wrap justify-center gap-2">
            <a
              href={this.props.streamUrl}
              target="_blank"
              rel="noreferrer"
              className="rounded-lg bg-[var(--sv-accent)] px-4 py-2 text-xs font-semibold text-[var(--sv-accent-fg)]"
            >
              Open Stream Directly
            </a>
            <button
              type="button"
              onClick={this.props.onExit}
              className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-4 py-2 text-xs font-medium text-[var(--sv-text)]"
            >
              Back to Extractor
            </button>
          </div>
        </div>
      );
    }
    return this.props.children;
  }
}

interface WatchReceiverProps {
  streamUrl: string;
  title: string;
  initialUseRelay: boolean;
  initialFormat?: ExtractedVideo['format'];
  initialRef?: string;
  onExitReceiver: () => void;
}

export function WatchReceiver({
  streamUrl,
  title,
  initialUseRelay,
  initialFormat,
  initialRef,
  onExitReceiver,
}: WatchReceiverProps) {
  const [savedSettings] = useState(() => loadSavedSettings());
  const [useRelay, setUseRelay] = useState(initialUseRelay);
  const [castOpen, setCastOpen] = useState(false);
  const [videoEl, setVideoEl] = useState<HTMLVideoElement | null>(null);

  useEffect(() => {
    const theme = APP_THEMES.find((t) => t.id === savedSettings.themeId) || APP_THEMES[0];
    applyThemeToDocument(theme);
  }, [savedSettings.themeId]);

  let host = 'stream';
  try {
    host = new URL(streamUrl).hostname;
  } catch {
    host = 'stream';
  }

  const lower = streamUrl.toLowerCase();
  const format: ExtractedVideo['format'] =
    initialFormat ||
    (lower.includes('.m3u8')
      ? 'hls'
      : lower.includes('.webm')
        ? 'webm'
        : lower.includes('.mpd')
          ? 'dash'
          : 'mp4');

  const proxyParams = new URLSearchParams({ url: streamUrl });
  if (initialRef) proxyParams.set('ref', initialRef);
  if (format === 'hls') proxyParams.set('hls', '1');

  const video: ExtractedVideo = {
    id: 'watch_receiver',
    url: streamUrl,
    proxyUrl: `/api/proxy?${proxyParams.toString()}`,
    title: title || 'Clean Stream Receiver',
    format,
    sourceKind: 'direct',
    host,
  };

  return (
    <div className="min-h-screen bg-[var(--sv-bg)] text-[var(--sv-text)]">
      <header className="border-b border-[var(--sv-border)] bg-[var(--sv-surface)] px-4 py-3 sm:px-6">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={onExitReceiver}
              className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)]"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              <span>Link Extractor</span>
            </button>
            <div className="hidden items-center gap-2 text-xs text-emerald-500 sm:inline-flex">
              <ShieldCheck className="h-4 w-4" />
              <span>TV / Second-Device Ad-Free Receiver</span>
            </div>
          </div>

          <span className="font-mono text-xs uppercase text-[var(--sv-muted)]">{format}</span>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-6 sm:px-6">
        <ReceiverErrorBoundary streamUrl={streamUrl} onExit={onExitReceiver}>
          <VideoTheater
            video={video}
            useRelay={useRelay}
            theaterGlow={savedSettings.theaterGlow}
            defaultPlaybackRate={savedSettings.defaultPlaybackRate}
            onToggleRelay={() => {
              if (useRelay) setUseRelay(false);
            }}
            onOpenCast={(el) => {
              setVideoEl(el);
              setCastOpen(true);
            }}
            onVideoElementReady={setVideoEl}
          />
        </ReceiverErrorBoundary>
      </main>

      <CastModal
        isOpen={castOpen}
        onClose={() => setCastOpen(false)}
        video={video}
        useRelay={useRelay}
        videoElement={videoEl}
        onOpenWatchMode={() => setCastOpen(false)}
      />
    </div>
  );
}
