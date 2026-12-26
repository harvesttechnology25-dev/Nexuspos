import { initializeApp, getApps, getApp } from 'firebase/app';
import {
  getAuth,
  Auth,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  GoogleAuthProvider,
} from 'firebase/auth';
import firebaseConfig from '../firebase-applet-config.json';

let cachedAuth: Auth | null = null;
function getOwnerFirebaseAuth(): Auth {
  if (!cachedAuth) {
    const app = getApps().length > 0 ? getApp() : initializeApp(firebaseConfig);
    cachedAuth = getAuth(app);
  }
  return cachedAuth;
}

export interface GoogleOwnerAuthResult {
  idToken: string;
  email: string;
  displayName: string;
}

function buildOwnerGoogleProvider(): GoogleAuthProvider {
  // Standard identity-only Google Sign-In (least privilege: no Drive/Workspace scopes requested)
  const provider = new GoogleAuthProvider();
  provider.setCustomParameters({
    prompt: 'select_account',
  });
  return provider;
}

export async function signInOwnerWithGooglePopup(): Promise<GoogleOwnerAuthResult> {
  const auth = getOwnerFirebaseAuth();
  const provider = buildOwnerGoogleProvider();
  const result = await signInWithPopup(auth, provider);
  const idToken = await result.user.getIdToken();
  const email = (result.user.email || '').trim().toLowerCase();
  const displayName = (result.user.displayName || '').trim();
  if (!idToken) {
    throw new Error('Imeshindwa kupata uthibitisho kutoka Google.');
  }
  return { idToken, email, displayName };
}

export async function signInOwnerWithGoogleRedirect(): Promise<void> {
  const auth = getOwnerFirebaseAuth();
  const provider = buildOwnerGoogleProvider();
  await signInWithRedirect(auth, provider);
}

let consumedRedirectOnce = false;
export async function consumeOwnerGoogleRedirectResult(): Promise<GoogleOwnerAuthResult | null> {
  if (consumedRedirectOnce) return null;
  consumedRedirectOnce = true;
  try {
    const auth = getOwnerFirebaseAuth();
    const result = await getRedirectResult(auth);
    if (!result?.user) return null;
    const idToken = await result.user.getIdToken();
    if (!idToken) return null;
    return {
      idToken,
      email: (result.user.email || '').trim().toLowerCase(),
      displayName: (result.user.displayName || '').trim(),
    };
  } catch {
    return null;
  }
}

export function formatOwnerGoogleAuthError(err: any, isSw: boolean): string {
  const code = String(err?.code || '');
  const host = typeof window !== 'undefined' ? window.location.hostname : '';
  const projectId = String(firebaseConfig.projectId || '');

  if (code === 'auth/unauthorized-domain') {
    return isSw
      ? `Domain "${host}" bado haijaruhusiwa kwenye Firebase Authentication (${projectId}). Ongeza "${host}" kwenye Authorized domains.`
      : `Domain "${host}" is not authorized in Firebase Authentication (${projectId}). Add "${host}" under Authorized domains.`;
  }
  if (code === 'auth/popup-blocked') {
    return isSw
      ? 'Kivinjari kimezuia pop-up ya Google. Ruhusu pop-ups au tumia "Ingia na Google Bila Pop-up (Redirect)".'
      : 'Your browser blocked the Google pop-up. Allow pop-ups or use "Sign in with Google (Redirect)".';
  }
  if (code === 'auth/popup-closed-by-user' || code === 'auth/cancelled-popup-request') {
    return isSw
      ? 'Dirisha la kuingia na Google lilifungwa kabla ya kukamilika. Jaribu tena.'
      : 'Google sign-in window was closed before completing. Please try again.';
  }
  if (code === 'auth/network-request-failed') {
    return isSw
      ? 'Hakuna muunganisho wa intaneti. Kuingia na Google kunahitaji intaneti.'
      : 'No internet connection. Signing in with Google requires an internet connection.';
  }
  return err?.message || (isSw ? 'Imeshindwa kuingia na akaunti ya Google.' : 'Failed to sign in with Google.');
}
