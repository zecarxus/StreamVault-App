import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  type Timestamp,
} from 'firebase/firestore';
import type { UserProfile } from '../types';
import { OperationType, db, handleFirestoreError } from '../firebase';

export const RELAY_OWNER_USERNAME = 'zecarxusxd';
export const RELAY_CODE_REGEX = /^[A-Z2-9]{4}-[A-Z2-9]{4}$/;
export const RELAY_CODE_NOTE_MAX = 60;

// Unambiguous uppercase alphanumeric characters (excludes 0, 1, O, I)
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

export interface RelayCodeRecord {
  code: string;
  note?: string;
  createdBy: string;
  createdAtMs: number;
  used: boolean;
  usedBy?: string;
  usedAtMs?: number;
}

export function isRelayOwnerProfile(profile?: UserProfile | null): boolean {
  if (!profile?.username) return false;
  return profile.username.trim().toLowerCase() === RELAY_OWNER_USERNAME;
}

export function normalizeRelayCode(raw: string): string {
  const compact = raw
    .trim()
    .toUpperCase()
    .replace(/[^A-Z2-9]/g, '')
    .slice(0, 8);
  if (compact.length <= 4) return compact;
  return `${compact.slice(0, 4)}-${compact.slice(4, 8)}`;
}

export function isValidRelayCodeFormat(raw: string): boolean {
  return RELAY_CODE_REGEX.test(normalizeRelayCode(raw));
}

function randomRelayCodeValue(): string {
  const bytes = new Uint8Array(8);
  if (typeof crypto !== 'undefined' && typeof crypto.getRandomValues === 'function') {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  let chars = '';
  for (let i = 0; i < 8; i += 1) {
    chars += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  }
  return `${chars.slice(0, 4)}-${chars.slice(4, 8)}`;
}

function tsToMs(val: unknown): number | undefined {
  if (val && typeof (val as Timestamp).toMillis === 'function') {
    return (val as Timestamp).toMillis();
  }
  return undefined;
}

export async function generateRelayCode(
  ownerUid: string,
  note?: string,
): Promise<RelayCodeRecord> {
  const code = randomRelayCodeValue();
  const cleanNote = (note || '').trim().slice(0, RELAY_CODE_NOTE_MAX);
  const payload: Record<string, unknown> = {
    code,
    createdBy: ownerUid,
    createdAt: serverTimestamp(),
    used: false,
  };
  if (cleanNote) {
    payload.note = cleanNote;
  }

  try {
    await setDoc(doc(db, 'relayCodes', code), payload);
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `relayCodes/${code}`);
  }

  return {
    code,
    note: cleanNote || undefined,
    createdBy: ownerUid,
    createdAtMs: Date.now(),
    used: false,
  };
}

export async function listRelayCodes(maxItems = 50): Promise<RelayCodeRecord[]> {
  try {
    const snap = await getDocs(
      query(
        collection(db, 'relayCodes'),
        orderBy('createdAt', 'desc'),
        limit(Math.max(1, Math.min(50, maxItems))),
      ),
    );
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        code: String(data.code || d.id),
        note: typeof data.note === 'string' ? data.note : undefined,
        createdBy: String(data.createdBy || ''),
        createdAtMs: tsToMs(data.createdAt) ?? Date.now(),
        used: data.used === true,
        usedBy: typeof data.usedBy === 'string' ? data.usedBy : undefined,
        usedAtMs: tsToMs(data.usedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'relayCodes');
  }
}

export async function deleteRelayCode(code: string): Promise<void> {
  const normalized = normalizeRelayCode(code);
  try {
    await deleteDoc(doc(db, 'relayCodes', normalized));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `relayCodes/${normalized}`);
  }
}

export type RedeemRelayCodeResult =
  | { ok: true; code: string }
  | { ok: false; reason: 'invalid' | 'not-found' | 'used' | 'auth' | 'error'; message: string };

export async function redeemRelayCode(
  rawCode: string,
  uid: string | null | undefined,
): Promise<RedeemRelayCodeResult> {
  if (!uid) {
    return {
      ok: false,
      reason: 'auth',
      message: 'Please sign in first to redeem a one-time Relay code.',
    };
  }

  const code = normalizeRelayCode(rawCode);
  if (!RELAY_CODE_REGEX.test(code)) {
    return {
      ok: false,
      reason: 'invalid',
      message: 'Enter a valid 8-character code (for example, K7M9-P4X2).',
    };
  }

  const codeRef = doc(db, 'relayCodes', code);
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(codeRef);
      if (!snap.exists()) {
        return {
          ok: false as const,
          reason: 'not-found' as const,
          message: 'Code not found. Check the spelling or ask @ZecarxusXD for a new code.',
        };
      }
      const data = snap.data() as Record<string, unknown>;
      if (data.used === true) {
        return {
          ok: false as const,
          reason: 'used' as const,
          message: 'This one-time code has already been used.',
        };
      }
      tx.update(codeRef, {
        used: true,
        usedBy: uid,
        usedAt: serverTimestamp(),
      });
      return { ok: true as const, code };
    });
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);
    if (rawMsg.toLowerCase().includes('permission')) {
      return {
        ok: false,
        reason: 'error',
        message: 'Could not redeem this code. Make sure it has not already been used.',
      };
    }
    return {
      ok: false,
      reason: 'error',
      message: 'Network error while verifying code. Please check your connection and try again.',
    };
  }
}
