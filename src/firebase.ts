import {initializeApp} from 'firebase/app';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
} from 'firebase/auth';
import {doc, getDocFromServer, getFirestore} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const resolvedAuthDomain = firebaseConfig.projectId
  ? `${firebaseConfig.projectId}.firebaseapp.com`
  : firebaseConfig.authDomain;

const app = initializeApp({
  ...firebaseConfig,
  authDomain: resolvedAuthDomain,
});

// CRITICAL: explicitly pass firestoreDatabaseId from firebase-applet-config.json
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
// The long-term fix is to set authDomain to a custom domain on the same site as
// the app (through Firebase Hosting custom-domain setup), so Firebase's auth
// helper is first-party instead of a third-party iframe/storage context. See
// https://firebase.google.com/docs/auth/web/redirect-best-practices
function createAuth() {
  try {
    return initializeAuth(app, {
      persistence: [indexedDBLocalPersistence, browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return initializeAuth(app, {
      persistence: [browserLocalPersistence],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  }
}

export const auth = createAuth();
export {browserPopupRedirectResolver};
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({prompt: 'select_account'});

// Validation constants synchronized verbatim with firebase-blueprint.json
export const ALLOWED_REACTIONS = ['👍', '❤️', '😂', '😮', '😢', '🙏'] as const;
export const ALLOWED_IMAGE_MIME_TYPES = [
  'image/jpeg',
  'image/png',
  'image/webp',
  'image/gif',
] as const;
export const MAX_TEXT_LENGTH = 4000;
export const MAX_IMAGE_NAME_LENGTH = 200;
export const MAX_REPLY_TEXT_LENGTH = 200;
export const MAX_MEDIA_DATA_URL_LENGTH = 700000;
export const ID_PATTERN = /^[a-zA-Z0-9_-]+$/;
export const FIXED_HOST_EMAIL = 'r25427467@gmail.com';

export function isFixedHostEmail(email?: string | null): boolean {
  return Boolean(email && email.trim().toLowerCase() === FIXED_HOST_EMAIL);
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
  path: string | null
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
