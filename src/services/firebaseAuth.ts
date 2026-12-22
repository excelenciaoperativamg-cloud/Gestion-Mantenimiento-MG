import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  signInWithPopup,
  GoogleAuthProvider,
  onAuthStateChanged,
  signOut,
  User
} from 'firebase/auth';
import defaultFirebaseConfig from '../../firebase-applet-config.json';
import { getConfig, setConfig } from './db';

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || defaultFirebaseConfig.apiKey,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || defaultFirebaseConfig.authDomain,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || defaultFirebaseConfig.projectId,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || defaultFirebaseConfig.storageBucket,
  messagingSenderId:
    import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || defaultFirebaseConfig.messagingSenderId,
  appId: import.meta.env.VITE_FIREBASE_APP_ID || defaultFirebaseConfig.appId
};

// Initialize or reuse Firebase App
const app = getApps().length === 0 ? initializeApp(firebaseConfig) : getApp();
export const auth = getAuth(app);

export const SCOPES = [
  'https://www.googleapis.com/auth/spreadsheets',
  'https://www.googleapis.com/auth/drive.readonly'
];

export interface StoredGoogleSession {
  accessToken: string;
  expiresAt: number;
  email?: string;
  displayName?: string;
  photoURL?: string;
}

const provider = new GoogleAuthProvider();
for (const scope of SCOPES) {
  provider.addScope(scope);
}
// Do NOT force consent prompt repeatedly. Include granted scopes to reuse prior consent silently.
provider.setCustomParameters({
  include_granted_scopes: 'true'
});

// Flag to indicate if we are in the middle of a sign-in flow
let isSigningIn = false;
// Cache the access token in memory
let cachedAccessToken: string | null = null;
// Active in-flight sign-in promise to prevent multiple popups
let activeSignInPromise: Promise<{ user: User; accessToken: string } | null> | null = null;

export const getAccessToken = async (): Promise<string | null> => {
  // 1. Return in-memory cached token if present
  if (cachedAccessToken) {
    return cachedAccessToken;
  }

  // 2. Check securely stored session in local storage/IndexedDB
  try {
    const session = await getConfig<StoredGoogleSession | null>('google_auth_session', null);
    if (session?.accessToken && session.expiresAt > Date.now()) {
      cachedAccessToken = session.accessToken;
      return cachedAccessToken;
    }
  } catch (err) {
    console.warn('Error retrieving stored Google token session:', err);
  }

  return null;
};

export const initAuth = (
  onAuthSuccess?: (user: User, token: string) => void,
  onAuthFailure?: () => void
) => {
  return onAuthStateChanged(auth, async (user: User | null) => {
    if (user) {
      const token = await getAccessToken();
      if (token) {
        if (onAuthSuccess) onAuthSuccess(user, token);
      } else if (!isSigningIn) {
        if (cachedAccessToken && onAuthSuccess) {
          onAuthSuccess(user, cachedAccessToken);
        } else if (onAuthFailure) {
          onAuthFailure();
        }
      }
    } else {
      // Do not wipe google_auth_session here! That would disconnect the sheet on page refresh.
      const storedToken = await getAccessToken();
      if (storedToken && auth.currentUser && onAuthSuccess) {
        onAuthSuccess(auth.currentUser, storedToken);
      } else if (!storedToken && onAuthFailure) {
        onAuthFailure();
      }
    }
  });
};

export const googleSignIn = async (): Promise<{ user: User; accessToken: string } | null> => {
  // If we already have a valid token and current user, return immediately without popup
  const currentToken = await getAccessToken();
  if (currentToken && auth.currentUser) {
    return { user: auth.currentUser, accessToken: currentToken };
  }

  // If a popup sign-in request is already in progress, reuse the existing promise
  if (activeSignInPromise) {
    return activeSignInPromise;
  }

  activeSignInPromise = (async () => {
    isSigningIn = true;
    try {
      const result = await signInWithPopup(auth, provider);
      const credential = GoogleAuthProvider.credentialFromResult(result);
      if (!credential?.accessToken) {
        throw new Error('No se pudo obtener el token de acceso de Google');
      }

      const token = credential.accessToken;
      cachedAccessToken = token;

      // Persist token session safely for 58 minutes (Google OAuth token default lifetime is 60m)
      const session: StoredGoogleSession = {
        accessToken: token,
        expiresAt: Date.now() + 58 * 60 * 1000,
        email: result.user.email || undefined,
        displayName: result.user.displayName || undefined,
        photoURL: result.user.photoURL || undefined
      };
      await setConfig('google_auth_session', session).catch(() => {});

      return { user: result.user, accessToken: token };
    } catch (error: any) {
      // Gracefully handle cancelled or user-closed popup without throwing fatal error
      if (
        error?.code === 'auth/cancelled-popup-request' ||
        error?.code === 'auth/popup-closed-by-user' ||
        error?.message?.includes('cancelled-popup-request') ||
        error?.message?.includes('popup-closed-by-user')
      ) {
        console.warn('La ventana emergente de inicio de sesión de Google fue cerrada o cancelada.');
        return null;
      }
      console.warn('Error al iniciar sesión con Google:', error?.message || error);
      throw error;
    } finally {
      isSigningIn = false;
      activeSignInPromise = null;
    }
  })();

  return activeSignInPromise;
};

export const logoutGoogle = async () => {
  try {
    await signOut(auth);
  } finally {
    cachedAccessToken = null;
    await setConfig('google_auth_session', null).catch(() => {});
  }
};
