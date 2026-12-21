import { initializeApp } from 'firebase/app';
import {
  GoogleAuthProvider,
  browserLocalPersistence,
  getAuth,
  setPersistence,
} from 'firebase/auth';
import { doc, getDocFromServer, initializeFirestore } from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);
export const db = initializeFirestore(
  app,
  {
    experimentalAutoDetectLongPolling: true,
  },
  firebaseConfig.firestoreDatabaseId,
);
export const auth = getAuth(app);
void setPersistence(auth, browserLocalPersistence).catch(() => {
  // Fallback to default persistence if restricted by browser storage settings
});
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export const USERNAME_REGEX = /^[a-z0-9_]+$/;
export const VALID_ID_REGEX = /^[a-zA-Z0-9_-]+$/;

export const BLUEPRINT_LIMITS = {
  usernameMin: 3,
  usernameMax: 24,
  displayNameMax: 48,
  titleMax: 200,
  siteNameMax: 100,
  urlMax: 1000,
  messageMax: 1000,
  avatarMax: 24000,
} as const;

export async function compressAvatarImageFile(file: File): Promise<string> {
  if (!file.type.startsWith('image/')) {
    throw new Error('Please choose a valid image file (PNG, JPG, or WebP).');
  }
  if (file.size > 10 * 1024 * 1024) {
    throw new Error('Image file is too large (max 10 MB).');
  }

  const objectUrl = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode that image file.'));
      el.src = objectUrl;
    });

    const renderSquare = (dim: number, quality: number): string => {
      const canvas = document.createElement('canvas');
      canvas.width = dim;
      canvas.height = dim;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Image processing is not supported in this browser.');

      const minSide = Math.min(img.naturalWidth || dim, img.naturalHeight || dim);
      const sx = Math.max(0, ((img.naturalWidth || dim) - minSide) / 2);
      const sy = Math.max(0, ((img.naturalHeight || dim) - minSide) / 2);
      ctx.drawImage(img, sx, sy, minSide, minSide, 0, 0, dim, dim);
      return canvas.toDataURL('image/jpeg', quality);
    };

    let dataUrl = renderSquare(96, 0.8);
    if (dataUrl.length > BLUEPRINT_LIMITS.avatarMax) {
      dataUrl = renderSquare(80, 0.68);
    }
    if (dataUrl.length > BLUEPRINT_LIMITS.avatarMax) {
      dataUrl = renderSquare(64, 0.58);
    }
    if (dataUrl.length > BLUEPRINT_LIMITS.avatarMax) {
      throw new Error('Compressed image is still too large. Please try a simpler image.');
    }
    return dataUrl;
  } finally {
    URL.revokeObjectURL(objectUrl);
  }
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

void testConnection();

export function normalizeUsername(raw: string): string {
  return raw.trim().toLowerCase().replace(/[^a-z0-9_]/g, '');
}

export function isValidUsernameFormat(raw: string): boolean {
  const cleaned = raw.trim().toLowerCase();
  return (
    cleaned.length >= BLUEPRINT_LIMITS.usernameMin &&
    cleaned.length <= BLUEPRINT_LIMITS.usernameMax &&
    USERNAME_REGEX.test(cleaned)
  );
}

export function usernameToSynthEmail(username: string): string {
  return `${normalizeUsername(username)}@users.streamvault.app`;
}

export function canonicalFriendshipId(uid1: string, uid2: string): string {
  return uid1 < uid2 ? `${uid1}_${uid2}` : `${uid2}_${uid1}`;
}

export function urlToItemId(url: string): string {
  let hash = 2166136261;
  for (let i = 0; i < url.length; i++) {
    hash ^= url.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  const hex = (hash >>> 0).toString(16).padStart(8, '0');
  let hash2 = 5381;
  for (let i = 0; i < url.length; i++) {
    hash2 = ((hash2 << 5) + hash2 + url.charCodeAt(i)) >>> 0;
  }
  return `m_${hex}_${hash2.toString(36)}`;
}
