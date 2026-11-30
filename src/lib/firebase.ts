import { initializeApp } from 'firebase/app';
import {
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  reauthenticateWithPopup,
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
  'https://www.googleapis.com/auth/gmail.readonly',
  'https://www.googleapis.com/auth/gmail.send',
] as const;

export const app = initializeApp(firebaseConfig);
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);

// Strictly in-memory Google Workspace OAuth token (never written to localStorage/sessionStorage)
let cachedGoogleAccessToken: string | null = null;
const tokenListeners = new Set<(token: string | null) => void>();

function setGoogleAccessToken(token: string | null) {
  cachedGoogleAccessToken = token;
  for (const listener of tokenListeners) {
    listener(token);
  }
}

export function subscribeGoogleToken(listener: (token: string | null) => void): () => void {
  tokenListeners.add(listener);
  listener(cachedGoogleAccessToken);
  return () => {
    tokenListeners.delete(listener);
  };
}

export function getGoogleAccessToken(): string | null {
  return cachedGoogleAccessToken;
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

  // When reconnecting (forceConsent), use 'consent' to force Google to re-issue
  // an access token with all Workspace scopes. Without this, Google may skip the
  // consent screen for returning users and return a credential WITHOUT an access
  // token, which silently breaks all Google API integrations.
  // For initial sign-in, 'select_account' lets the user pick their account.
  provider.setCustomParameters({
    prompt: options?.forceConsent ? 'consent' : 'select_account',
    access_type: 'online',
    include_granted_scopes: 'true',
  });

  let result;
  if (auth.currentUser && options?.forceConsent) {
    try {
      result = await reauthenticateWithPopup(auth.currentUser, provider);
    } catch (err) {
      const code = (err as { code?: string })?.code;
      if (code === 'auth/user-mismatch') {
        result = await signInWithPopup(auth, provider);
      } else {
        throw err;
      }
    }
  } else {
    result = await signInWithPopup(auth, provider);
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
