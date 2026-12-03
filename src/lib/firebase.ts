import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import { doc, getDocFromServer, getFirestore } from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

export const WORKSPACE_SCOPES = [
  'https://www.googleapis.com/auth/calendar.events',
  'https://www.googleapis.com/auth/tasks',
  'https://www.googleapis.com/auth/drive.readonly',
  'https://www.googleapis.com/auth/drive.file',
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Strictly in-memory Google Workspace OAuth token (never written to localStorage/sessionStorage)
const GOOGLE_TOKEN_TTL_MS = 55 * 60 * 1000;
let cachedGoogleAccessToken: string | null = null;
let cachedGoogleTokenExpiresAt: number | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

function setGoogleAccessToken(token: string | null) {
  cachedGoogleAccessToken = token;
  cachedGoogleTokenExpiresAt = token ? Date.now() + GOOGLE_TOKEN_TTL_MS : null;
  for (const listener of tokenListeners) {
    listener(token);
  }
}

export function clearGoogleAccessToken(): void {
  if (cachedGoogleAccessToken !== null || cachedGoogleTokenExpiresAt !== null) {
    setGoogleAccessToken(null);
  }
}

export function subscribeGoogleToken(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  listener(getGoogleAccessToken());
  return () => {
    tokenListeners.delete(listener);
  };
}

export function getGoogleAccessToken(): string | null {
  if (
    cachedGoogleAccessToken &&
    cachedGoogleTokenExpiresAt !== null &&
    Date.now() >= cachedGoogleTokenExpiresAt
  ) {
    setGoogleAccessToken(null);
    return null;
  }
  return cachedGoogleAccessToken;
}

function mapGoogleAuthError(err: unknown): Error {
  const code = (err as { code?: string })?.code;
  switch (code) {
    case 'auth/popup-blocked':
      return new Error(
        'Sign-in popup was blocked by your browser. Allow popups for this site and try again.'
      );
    case 'auth/popup-closed-by-user':
    case 'auth/cancelled-popup-request':
      return new Error('Google sign-in popup was closed before authorization completed.');
    case 'auth/unauthorized-domain':
      return new Error(
        'This domain is not authorized in Firebase Authentication. Add it to Authorized Domains in Firebase Console.'
      );
    default:
      return err instanceof Error ? err : new Error('Google sign-in failed.');
  }
}

export async function signInWithGoogleWorkspace(
  options?: { forceConsent?: boolean }
): Promise<{
  user: User;
  accessToken: string | null;
}> {
  const provider = new GoogleAuthProvider();
  for (const scope of WORKSPACE_SCOPES) {
    provider.addScope(scope);
  }

  // Always include 'consent' in a single user-initiated popup so Google issues
  // a fresh Workspace-scoped access token without needing a second async popup
  // (which browsers block). On initial sign-in, 'select_account consent' also
  // lets the user choose their Google account.
  provider.setCustomParameters({
    prompt: options?.forceConsent ? 'consent' : 'select_account consent',
    access_type: 'online',
    include_granted_scopes: 'true',
  });

  let result;
  try {
    result = await signInWithPopup(auth, provider);
  } catch (err) {
    throw mapGoogleAuthError(err);
  }

  const credential = GoogleAuthProvider.credentialFromResult(result);
  const token = credential?.accessToken ?? null;

  if (!token) {
    console.warn(
      'Google sign-in succeeded but no access token was returned. ' +
      'The user may need to re-grant Workspace permissions.'
    );
  }

  setGoogleAccessToken(token);
  return { user: result.user, accessToken: token };
}

export async function signOutAranya(): Promise<void> {
  setGoogleAccessToken(null);
  await signOut(auth);
}

export function observeAuth(callback: (user: User | null) => void): () => void {
  return onAuthStateChanged(auth, (user) => {
    if (!user) {
      setGoogleAccessToken(null);
    }
    callback(user);
  });
}

// Startup Firestore connectivity validation
export async function testFirestoreConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration: client is offline.');
    }
  }
}

void testFirestoreConnection();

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
