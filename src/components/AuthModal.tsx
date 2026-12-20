import {
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  signInWithPopup,
  signInWithRedirect,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDoc, serverTimestamp, setDoc } from 'firebase/firestore';
import { AlertCircle, KeyRound, Loader2, LogIn, UserCheck, UserPlus, X } from 'lucide-react';
import { FormEvent, useState } from 'react';
import {
  BLUEPRINT_LIMITS,
  OperationType,
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  isValidUsernameFormat,
  normalizeUsername,
  usernameToSynthEmail,
} from '../firebase';
import type { UserProfile } from '../types';

interface AuthPanelProps {
  firebaseUser: User | null;
  profile: UserProfile | null;
  needsUsernameSetup: boolean;
  onProfileReady: (profile: UserProfile) => void;
  onNeedsUsernameSetup?: () => void;
  externalError?: string | null;
  onClose?: () => void;
  isModal?: boolean;
}

function mapAuthError(err: unknown): string {
  const code =
    typeof err === 'object' && err !== null && 'code' in err
      ? String((err as { code: unknown }).code)
      : '';
  const msg = err instanceof Error ? err.message : String(err);

  if (code === 'auth/operation-not-allowed') {
    return 'This sign-in provider is not enabled in Firebase Console (Authentication -> Sign-in method). Enable Google / Email-Password there.';
  }
  if (code === 'auth/unauthorized-domain') {
    const host = typeof window !== 'undefined' ? window.location.hostname : 'this domain';
    return `Google Sign-In is not authorized for "${host}". Add "${host}" under Firebase Console -> Authentication -> Settings -> Authorized domains.`;
  }
  if (code === 'auth/popup-blocked') {
    return 'Sign-in popup was blocked by your browser (check Brave Shields or popup settings), then try again.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Sign-in was interrupted because another sign-in request started. Tap Continue with Google again.';
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return 'Google popup sign-in is blocked in this embedded window. Open StreamVault in a regular browser tab to sign in with Google.';
  }
  if (code === 'auth/account-exists-with-different-credential') {
    return 'An account with this email already exists using a different sign-in method.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while reaching Google Sign-In. Check your connection or browser tracker blocker.';
  }
  if (code === 'auth/user-not-found' || code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
    return 'Incorrect username or password.';
  }
  if (code === 'auth/email-already-in-use') {
    return 'That username is already registered. Switch to Sign In or pick another username.';
  }
  if (code === 'auth/weak-password') {
    return 'Password must be at least 6 characters.';
  }
  if (code === 'auth/too-many-requests') {
    return 'Too many attempts. Wait a moment and try again.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Google sign-in window was closed before completing.';
  }
  return msg || 'Authentication failed. Please try again.';
}

export function AuthPanel({
  firebaseUser,
  profile,
  needsUsernameSetup,
  onProfileReady,
  onNeedsUsernameSetup,
  externalError,
  onClose,
  isModal = false,
}: AuthPanelProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [usernameInput, setUsernameInput] = useState('');
  const [displayNameInput, setDisplayNameInput] = useState('');
  const [passwordInput, setPasswordInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [localNeedsUsername, setLocalNeedsUsername] = useState(false);

  const claimUsernameAndProfile = async (
    uid: string,
    rawUsername: string,
    rawDisplayName: string,
  ): Promise<UserProfile> => {
    const cleanUsername = normalizeUsername(rawUsername);
    if (!isValidUsernameFormat(cleanUsername)) {
      throw new Error(
        `Username must be ${BLUEPRINT_LIMITS.usernameMin}–${BLUEPRINT_LIMITS.usernameMax} characters using lowercase letters, numbers, or underscores.`,
      );
    }

    const displayName = (rawDisplayName.trim() || cleanUsername).slice(0, BLUEPRINT_LIMITS.displayNameMax);
    const usernamePath = `usernames/${cleanUsername}`;
    const userPath = `users/${uid}`;

    let existingIndexSnap;
    try {
      existingIndexSnap = await getDoc(doc(db, 'usernames', cleanUsername));
    } catch (err) {
      handleFirestoreError(err, OperationType.GET, usernamePath);
    }

    if (existingIndexSnap.exists() && existingIndexSnap.data()?.uid !== uid) {
      throw new Error(`Username "@${cleanUsername}" is already taken. Try another one.`);
    }

    try {
      await setDoc(doc(db, 'users', uid), {
        uid,
        username: cleanUsername,
        displayName,
        shareWatchHistory: true,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.CREATE, userPath);
    }

    if (!existingIndexSnap.exists()) {
      try {
        await setDoc(doc(db, 'usernames', cleanUsername), {
          uid,
          username: cleanUsername,
          displayName,
          createdAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.CREATE, usernamePath);
      }
    }

    const nextProfile: UserProfile = {
      uid,
      username: cleanUsername,
      displayName,
      shareWatchHistory: true,
    };
    onProfileReady(nextProfile);
    return nextProfile;
  };

  const handleUsernamePasswordSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const cleanUsername = normalizeUsername(usernameInput);
    if (!isValidUsernameFormat(cleanUsername)) {
      setError('Username must be 3–24 characters (letters, numbers, or _).');
      return;
    }
    if (passwordInput.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setBusy(true);
    try {
      const synthEmail = usernameToSynthEmail(cleanUsername);
      if (mode === 'login') {
        const cred = await signInWithEmailAndPassword(auth, synthEmail, passwordInput);
        const userRef = doc(db, 'users', cred.user.uid);
        let snap;
        try {
          snap = await getDoc(userRef);
        } catch (err) {
          handleFirestoreError(err, OperationType.GET, `users/${cred.user.uid}`);
        }
        if (snap.exists()) {
          onProfileReady(snap.data() as UserProfile);
        } else {
          await claimUsernameAndProfile(cred.user.uid, cleanUsername, cleanUsername);
        }
        onClose?.();
      } else {
        // Check username availability first if creating
        const cred = await createUserWithEmailAndPassword(auth, synthEmail, passwordInput);
        await claimUsernameAndProfile(
          cred.user.uid,
          cleanUsername,
          displayNameInput || cleanUsername,
        );
        onClose?.();
      }
    } catch (err) {
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const handleCompleteGoogleUsername = async (e: FormEvent) => {
    e.preventDefault();
    const activeUser = firebaseUser || auth.currentUser;
    if (!activeUser) return;
    setError(null);
    setBusy(true);
    try {
      await claimUsernameAndProfile(
        activeUser.uid,
        usernameInput,
        displayNameInput || activeUser.displayName || usernameInput,
      );
      setLocalNeedsUsername(false);
      onClose?.();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to claim username.');
    } finally {
      setBusy(false);
    }
  };

  const handleGoogleSignIn = async () => {
    setError(null);
    setBusy(true);
    try {
      const cred = await signInWithPopup(auth, googleProvider);
      let snap;
      try {
        snap = await getDoc(doc(db, 'users', cred.user.uid));
      } catch (err) {
        handleFirestoreError(err, OperationType.GET, `users/${cred.user.uid}`);
      }
      if (snap.exists()) {
        const baseProfile = snap.data() as UserProfile;
        let avatarData: string | undefined;
        try {
          const avatarSnap = await getDoc(doc(db, 'avatars', cred.user.uid));
          if (avatarSnap.exists()) {
            const raw = (avatarSnap.data() as { avatarData?: unknown }).avatarData;
            if (typeof raw === 'string') avatarData = raw;
          }
        } catch {
          // Optional avatar doc
        }
        onProfileReady({ ...baseProfile, avatarData });
        onClose?.();
      } else {
        setLocalNeedsUsername(true);
        onNeedsUsernameSetup?.();
      }
    } catch (err) {
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code: unknown }).code)
          : '';
      const inIframe = typeof window !== 'undefined' && window.self !== window.top;
      if (
        !inIframe &&
        (code === 'auth/popup-blocked' ||
          code === 'auth/operation-not-supported-in-this-environment')
      ) {
        try {
          await signInWithRedirect(auth, googleProvider);
          return;
        } catch (redirectErr) {
          setError(mapAuthError(redirectErr));
          return;
        }
      }
      setError(mapAuthError(err));
    } finally {
      setBusy(false);
    }
  };

  const effectiveUser = firebaseUser || auth.currentUser;
  const showUsernameStep = (needsUsernameSetup || localNeedsUsername) && Boolean(effectiveUser);

  if (effectiveUser && profile && !showUsernameStep) {
    return null;
  }

  return (
    <div
      className={
        isModal
          ? 'w-full max-w-md rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-6 shadow-2xl'
          : 'mx-auto w-full max-w-md rounded-xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-6'
      }
    >
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-lg font-bold text-[var(--sv-text)]">
            {showUsernameStep
              ? 'Choose Your Username'
              : mode === 'login'
                ? 'Sign In to StreamVault'
                : 'Create StreamVault Account'}
          </h2>
          <p className="mt-1 text-xs text-[var(--sv-muted)]">
            {showUsernameStep
              ? 'Pick a unique handle so friends can add you and chat.'
              : 'Use your username and password to sync watch history, friends, and chat.'}
          </p>
        </div>
        {onClose && (
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-1.5 text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
            aria-label="Close sign in"
          >
            <X className="h-4 w-4" />
          </button>
        )}
      </div>

      {showUsernameStep && effectiveUser ? (
        <form onSubmit={handleCompleteGoogleUsername} className="mt-5 space-y-3.5">
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--sv-text)]">
              Username
            </label>
            <input
              type="text"
              required
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              value={usernameInput}
              onChange={(e) => setUsernameInput(e.target.value)}
              placeholder="e.g. alex_noir"
              className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-2.5 font-mono text-sm text-[var(--sv-text)] focus:border-[var(--sv-accent)] focus:outline-none"
            />
          </div>
          <div>
            <label className="mb-1.5 block text-xs font-medium text-[var(--sv-text)]">
              Display Name
            </label>
            <input
              type="text"
              value={displayNameInput}
              onChange={(e) => setDisplayNameInput(e.target.value)}
              placeholder={effectiveUser.displayName || 'Your name'}
              className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-2.5 text-sm text-[var(--sv-text)] focus:border-[var(--sv-accent)] focus:outline-none"
            />
          </div>

          {error && (
            <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs text-red-400">
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="submit"
              disabled={busy}
              className="inline-flex flex-1 items-center justify-center gap-2 rounded-lg bg-[var(--sv-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-60"
            >
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <UserCheck className="h-4 w-4" />}
              <span>Save Username</span>
            </button>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3 py-2.5 text-xs font-medium text-[var(--sv-muted)] hover:text-[var(--sv-text)]"
            >
              Sign Out
            </button>
          </div>
        </form>
      ) : (
        <>
          <div className="mt-4 grid grid-cols-2 gap-1 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-1">
            <button
              type="button"
              onClick={() => {
                setMode('login');
                setError(null);
              }}
              className={`rounded-md px-3 py-2 text-xs font-semibold transition ${
                mode === 'login'
                  ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                  : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('register');
                setError(null);
              }}
              className={`rounded-md px-3 py-2 text-xs font-semibold transition ${
                mode === 'register'
                  ? 'bg-[var(--sv-accent)] text-[var(--sv-accent-fg)]'
                  : 'text-[var(--sv-muted)] hover:text-[var(--sv-text)]'
              }`}
            >
              Create Account
            </button>
          </div>

          <form onSubmit={handleUsernamePasswordSubmit} className="mt-4 space-y-3.5">
            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--sv-text)]">
                Username
              </label>
              <input
                type="text"
                required
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                value={usernameInput}
                onChange={(e) => setUsernameInput(e.target.value)}
                placeholder="letters, numbers, underscore"
                className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-2.5 font-mono text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 focus:border-[var(--sv-accent)] focus:outline-none"
              />
            </div>

            {mode === 'register' && (
              <div>
                <label className="mb-1.5 block text-xs font-medium text-[var(--sv-text)]">
                  Display Name
                </label>
                <input
                  type="text"
                  value={displayNameInput}
                  onChange={(e) => setDisplayNameInput(e.target.value)}
                  placeholder="How friends see you (optional)"
                  className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-2.5 text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 focus:border-[var(--sv-accent)] focus:outline-none"
                />
              </div>
            )}

            <div>
              <label className="mb-1.5 block text-xs font-medium text-[var(--sv-text)]">
                Password
              </label>
              <div className="relative">
                <KeyRound className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--sv-muted)]" />
                <input
                  type="password"
                  required
                  minLength={6}
                  value={passwordInput}
                  onChange={(e) => setPasswordInput(e.target.value)}
                  placeholder="At least 6 characters"
                  className="w-full rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] py-2.5 pr-3.5 pl-9 text-sm text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/60 focus:border-[var(--sv-accent)] focus:outline-none"
                />
              </div>
            </div>

            {(error || externalError) && (
              <div className="flex items-start gap-2 rounded-lg border border-red-500/40 bg-red-500/10 p-3 text-xs leading-relaxed text-red-400">
                <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{error || externalError}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={busy}
              className="inline-flex w-full items-center justify-center gap-2 rounded-lg bg-[var(--sv-accent)] px-4 py-2.5 text-sm font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-60"
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : mode === 'login' ? (
                <LogIn className="h-4 w-4" />
              ) : (
                <UserPlus className="h-4 w-4" />
              )}
              <span>{mode === 'login' ? 'Sign In' : 'Create Account'}</span>
            </button>
          </form>

          <div className="my-4 flex items-center gap-3 text-[11px] text-[var(--sv-muted)]">
            <span className="h-px flex-1 bg-[var(--sv-border)]" />
            <span>OR</span>
            <span className="h-px flex-1 bg-[var(--sv-border)]" />
          </div>

          <button
            type="button"
            disabled={busy}
            onClick={handleGoogleSignIn}
            className="inline-flex w-full items-center justify-center gap-2.5 rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-4 py-2.5 text-xs font-semibold text-[var(--sv-text)] transition hover:border-[var(--sv-accent)] disabled:opacity-60"
          >
            {busy ? (
              <Loader2 className="h-4 w-4 animate-spin" />
            ) : (
              <svg className="h-4 w-4 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                <path
                  fill="#EA4335"
                  d="M12 10.2v3.9h5.4c-.2 1.3-1.5 3.8-5.4 3.8-3.3 0-6-2.7-6-6s2.7-6 6-6c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5 6.8 2.5 2.5 6.8 2.5 12S6.8 21.5 12 21.5c6.9 0 9.1-4.8 9.1-7.3 0-.5 0-.9-.1-1.3H12z"
                />
                <path
                  fill="#34A853"
                  d="M3.6 7.5l3.2 2.3C7.7 7.6 9.7 6.1 12 6.1c1.9 0 3.1.8 3.8 1.5l2.6-2.5C16.8 3.4 14.6 2.5 12 2.5 8.3 2.5 5.1 4.6 3.6 7.5z"
                />
                <path
                  fill="#FBBC05"
                  d="M12 21.5c2.5 0 4.6-.8 6.1-2.2l-2.9-2.3c-.8.5-1.8.9-3.2.9-2.5 0-4.6-1.7-5.4-4l-3.2 2.5c1.5 3 4.7 5.1 8.6 5.1z"
                />
                <path
                  fill="#4285F4"
                  d="M21.1 14.2c.1-.5.2-1 .2-1.7 0-.5 0-.9-.1-1.3H12v3.9h5.4c-.3 1.4-1 2.4-2.2 3.1l2.9 2.3c1.7-1.6 3-3.9 3-6.3z"
                />
              </svg>
            )}
            <span>Continue with Google</span>
          </button>
        </>
      )}
    </div>
  );
}

interface AuthModalProps extends AuthPanelProps {
  isOpen: boolean;
}

export function AuthModal({ isOpen, onClose, ...rest }: AuthModalProps) {
  if (!isOpen) return null;
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Account sign in"
    >
      <div className="w-full max-w-md" onClick={(e) => e.stopPropagation()}>
        <AuthPanel {...rest} onClose={onClose} isModal />
      </div>
    </div>
  );
}
