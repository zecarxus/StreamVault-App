import { deleteDoc, doc, serverTimestamp, setDoc } from 'firebase/firestore';
import { Camera, Loader2, Trash2, Upload } from 'lucide-react';
import { ChangeEvent, useEffect, useRef, useState } from 'react';
import {
  OperationType,
  compressAvatarImageFile,
  db,
  handleFirestoreError,
} from '../firebase';

export const PRESET_AVATARS = [
  { id: 'crimson-glasses', label: 'Crimson', url: '/assets/aistudio/images__2__e12ad969.jpeg' },
  { id: 'midnight-jacket', label: 'Midnight', url: '/assets/aistudio/images__3__da130366.jpeg' },
  { id: 'noir-sketch', label: 'Noir', url: '/assets/aistudio/images_ffee16cc.jpeg' },
  { id: 'obsidian-coat', label: 'Obsidian', url: '/assets/aistudio/images__1__7bcc9437.jpeg' },
] as const;

interface UserAvatarProps {
  src?: string | null;
  name: string;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<UserAvatarProps['size']>, string> = {
  xs: 'h-5 w-5 text-[10px]',
  sm: 'h-8 w-8 text-xs',
  md: 'h-10 w-10 text-xs',
  lg: 'h-14 w-14 text-base',
};

function getInitials(name: string): string {
  const cleaned = name.trim();
  if (!cleaned) return 'SV';
  const parts = cleaned.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) {
    return `${parts[0][0]}${parts[1][0]}`.toUpperCase();
  }
  return cleaned.slice(0, 2).toUpperCase();
}

export function UserAvatar({ src, name, size = 'md', className = '' }: UserAvatarProps) {
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    setFailed(false);
  }, [src]);

  const sizeCls = SIZE_CLASSES[size];
  const showImage = Boolean(src && !failed);

  return (
    <span
      className={`relative inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border border-[var(--sv-border)] bg-[var(--sv-accent-soft)] font-display font-bold text-[var(--sv-accent)] select-none ${sizeCls} ${className}`}
    >
      {showImage ? (
        <img
          src={src!}
          alt={`${name} profile picture`}
          referrerPolicy="no-referrer"
          onError={() => setFailed(true)}
          className="block h-full w-full object-cover"
        />
      ) : (
        <span>{getInitials(name)}</span>
      )}
    </span>
  );
}

interface AvatarUploaderProps {
  uid: string;
  displayName: string;
  currentAvatar?: string;
  onAvatarUpdated: (nextAvatar: string | undefined) => void;
  compact?: boolean;
}

export function AvatarUploader({
  uid,
  displayName,
  currentAvatar,
  onAvatarUpdated,
  compact = false,
}: AvatarUploaderProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const saveAvatarValue = async (avatarData: string) => {
    setBusy(true);
    setError(null);
    const avatarPath = `avatars/${uid}`;
    try {
      await setDoc(doc(db, 'avatars', uid), {
        uid,
        avatarData,
        updatedAt: serverTimestamp(),
      });
      onAvatarUpdated(avatarData);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.WRITE, avatarPath);
      } catch {
        setError(err instanceof Error ? err.message : 'Unable to save profile picture.');
      }
    } finally {
      setBusy(false);
    }
  };

  const handleFileChange = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setBusy(true);
    setError(null);
    try {
      const compressed = await compressAvatarImageFile(file);
      await saveAvatarValue(compressed);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not process that image.');
      setBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    if (!currentAvatar || busy) return;
    setBusy(true);
    setError(null);
    const avatarPath = `avatars/${uid}`;
    try {
      await deleteDoc(doc(db, 'avatars', uid));
      onAvatarUpdated(undefined);
    } catch (err) {
      try {
        handleFirestoreError(err, OperationType.DELETE, avatarPath);
      } catch {
        setError(err instanceof Error ? err.message : 'Unable to remove profile picture.');
      }
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3">
      <input
        ref={fileInputRef}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif"
        onChange={(e) => void handleFileChange(e)}
        className="hidden"
        aria-label="Upload custom profile picture"
      />

      <div className="flex flex-wrap items-center gap-3">
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          disabled={busy}
          className="group relative inline-flex shrink-0 items-center justify-center rounded-full focus-visible:outline-2 focus-visible:outline-[var(--sv-accent)]"
          title="Upload custom profile picture"
        >
          <UserAvatar src={currentAvatar} name={displayName} size={compact ? 'md' : 'lg'} />
          <span className="absolute -right-0.5 -bottom-0.5 inline-flex h-5 w-5 items-center justify-center rounded-full border border-[var(--sv-border)] bg-[var(--sv-accent)] text-[var(--sv-accent-fg)] shadow-sm transition group-hover:scale-105">
            {busy ? <Loader2 className="h-3 w-3 animate-spin" /> : <Camera className="h-3 w-3" />}
          </span>
        </button>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-1.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] disabled:opacity-60"
          >
            <Upload className="h-3.5 w-3.5 text-[var(--sv-accent)]" />
            <span>{currentAvatar ? 'Change Photo' : 'Upload PFP'}</span>
          </button>

          {currentAvatar && (
            <button
              type="button"
              disabled={busy}
              onClick={() => void handleRemoveAvatar()}
              className="inline-flex items-center gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-2.5 py-1.5 text-xs text-[var(--sv-muted)] transition hover:border-red-500/40 hover:text-red-400 disabled:opacity-60"
              title="Reset to initials"
            >
              <Trash2 className="h-3.5 w-3.5" />
              <span>Reset</span>
            </button>
          )}
        </div>
      </div>

      {/* Quick Character Presets */}
      <div className="flex flex-wrap items-center gap-2">
        <span className="text-[11px] text-[var(--sv-muted)]">Presets:</span>
        {PRESET_AVATARS.map((preset) => {
          const active = currentAvatar === preset.url;
          return (
            <button
              key={preset.id}
              type="button"
              disabled={busy}
              onClick={() => void saveAvatarValue(preset.url)}
              title={`Use ${preset.label} avatar`}
              className={`inline-flex shrink-0 items-center justify-center overflow-hidden rounded-full border p-0.5 transition ${
                active
                  ? 'border-[var(--sv-accent)] ring-1 ring-[var(--sv-accent)]'
                  : 'border-[var(--sv-border)] opacity-80 hover:opacity-100'
              }`}
            >
              <img
                src={preset.url}
                alt={preset.label}
                className="block h-7 w-7 rounded-full object-cover"
              />
            </button>
          );
        })}
      </div>

      {error && (
        <p role="alert" className="text-xs text-red-400">
          {error}
        </p>
      )}
    </div>
  );
}
