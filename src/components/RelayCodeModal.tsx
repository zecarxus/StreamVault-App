import { KeyRound, Loader2, LogIn, ShieldCheck, X } from 'lucide-react';
import { type FormEvent, useEffect, useState } from 'react';
import { normalizeRelayCode, redeemRelayCode } from '../utils/relayCodes';

interface RelayCodeModalProps {
  isOpen: boolean;
  onClose: () => void;
  userUid: string | null;
  onRequireSignIn: () => void;
  onRedeemed: (code: string) => void;
}

export function RelayCodeModal({
  isOpen,
  onClose,
  userUid,
  onRequireSignIn,
  onRedeemed,
}: RelayCodeModalProps) {
  const [codeInput, setCodeInput] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    setErrorMsg(null);
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !submitting) onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, submitting, onClose]);

  if (!isOpen) return null;

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!userUid) {
      onClose();
      onRequireSignIn();
      return;
    }

    setSubmitting(true);
    setErrorMsg(null);
    const res = await redeemRelayCode(codeInput, userUid);
    setSubmitting(false);

    if (res.ok) {
      setCodeInput('');
      onRedeemed(res.code);
      return;
    }

    setErrorMsg(res.message);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 p-4 backdrop-blur-xs"
      onClick={() => {
        if (!submitting) onClose();
      }}
      role="dialog"
      aria-modal="true"
      aria-labelledby="relay-code-modal-title"
    >
      <div
        className="w-full max-w-md rounded-2xl border border-[var(--sv-border)] bg-[var(--sv-surface)] p-5 text-[var(--sv-text)] shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] text-[var(--sv-accent)]">
              <KeyRound className="h-5 w-5" />
            </span>
            <div>
              <h2
                id="relay-code-modal-title"
                className="font-display text-lg font-semibold text-[var(--sv-text)]"
              >
                Relay Access Code
              </h2>
              <p className="text-xs text-[var(--sv-muted)]">
                Direct mode is free. Relay mode requires a 1-time code.
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={submitting}
            onClick={onClose}
            className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] p-2 text-[var(--sv-muted)] transition hover:text-[var(--sv-text)] disabled:opacity-50"
            aria-label="Close relay code modal"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <p className="mt-4 text-xs leading-relaxed text-[var(--sv-muted)]">
          Ask <span className="font-mono font-semibold text-[var(--sv-text)]">@ZecarxusXD</span>{' '}
          for a single-use code. Each code unlocks Server Relay for{' '}
          <span className="font-medium text-[var(--sv-text)]">1 watch session</span> and returns to
          Direct mode afterward.
        </p>

        {!userUid ? (
          <div className="mt-5 space-y-3 rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] p-4">
            <p className="text-xs text-[var(--sv-muted)]">
              Sign in to verify and redeem a one-time Relay access code.
            </p>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-surface)] px-3.5 py-2 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-muted)]"
              >
                Stay in Direct
              </button>
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onRequireSignIn();
                }}
                className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-4 py-2 text-xs font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)]"
              >
                <LogIn className="h-3.5 w-3.5" />
                <span>Sign In</span>
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="mt-5 space-y-4">
            <div>
              <label
                htmlFor="relay-code-input"
                className="mb-1.5 block text-xs font-medium text-[var(--sv-text)]"
              >
                One-time code
              </label>
              <input
                id="relay-code-input"
                type="text"
                autoFocus
                autoComplete="off"
                autoCapitalize="characters"
                spellCheck={false}
                maxLength={9}
                value={codeInput}
                onChange={(e) => {
                  setCodeInput(normalizeRelayCode(e.target.value));
                  if (errorMsg) setErrorMsg(null);
                }}
                placeholder="XXXX-XXXX"
                className="w-full rounded-xl border border-[var(--sv-border)] bg-[var(--sv-bg)] px-4 py-3 text-center font-mono text-lg tracking-[0.22em] text-[var(--sv-text)] placeholder:text-[var(--sv-muted)]/50 focus:border-[var(--sv-accent)] focus:outline-none"
              />
            </div>

            {errorMsg && (
              <p
                role="alert"
                className="rounded-lg border border-red-500/40 bg-red-500/10 px-3 py-2 text-xs text-red-400"
              >
                {errorMsg}
              </p>
            )}

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={submitting}
                onClick={onClose}
                className="rounded-lg border border-[var(--sv-border)] bg-[var(--sv-bg)] px-3.5 py-2.5 text-xs font-medium text-[var(--sv-text)] transition hover:border-[var(--sv-muted)] disabled:opacity-50"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting || codeInput.replace(/[^A-Z2-9]/g, '').length < 8}
                className="inline-flex min-w-[140px] items-center justify-center gap-1.5 rounded-lg bg-[var(--sv-accent)] px-4 py-2.5 text-xs font-semibold text-[var(--sv-accent-fg)] transition hover:bg-[var(--sv-accent-hover)] disabled:opacity-55"
              >
                {submitting ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    <span>Verifying…</span>
                  </>
                ) : (
                  <>
                    <ShieldCheck className="h-3.5 w-3.5" />
                    <span>Unlock 1 Watch</span>
                  </>
                )}
              </button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
