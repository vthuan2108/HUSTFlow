/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import { initializeApp } from 'firebase/app';
import { getAuth, signInWithCredential, signInWithPopup, GoogleAuthProvider, onAuthStateChanged, User } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY || "AIzaSyAlntdHi0IY4xqwfohHjfAxZLcRT23Crm0",
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN || "tien-lo-kyv1.firebaseapp.com",
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID || "tien-lo-kyv1",
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET || "tien-lo-kyv1.firebasestorage.app",
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID || "731937394818",
  appId: import.meta.env.VITE_FIREBASE_APP_ID || "1:731937394818:web:f782c88918ca186bd2a49b"
};

const app = initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);

export const provider = new GoogleAuthProvider();
// Request Google Tasks, Sheets & Calendar scope
provider.addScope('https://www.googleapis.com/auth/tasks');
provider.addScope('https://www.googleapis.com/auth/spreadsheets');
provider.addScope('https://www.googleapis.com/auth/calendar');
provider.setCustomParameters({
  prompt: 'select_account'
});

export class GoogleAuthError extends Error {}
type Session = { uid: string; token: string; expires: number };
let session: Session | undefined;
let refreshing: { uid: string; promise: Promise<string> } | undefined;
let configured: boolean | undefined;
let generation = 0;
const redirectKey = 'hf_google_oauth';
const config = async () => {
  if (configured !== undefined) return configured;
  const res = await fetch('/api/google', { cache: 'no-store' });
  if (!res.ok) throw new Error('Không kiểm tra được cấu hình Google.');
  configured = (await res.json()).enabled === true;
  return configured;
};

function clearSession() {
  generation++;
  session = undefined;
  refreshing = undefined;
  for (const key of ['access_token', 'refresh_token', 'token_expires_at']) localStorage.removeItem('tlk_google_' + key);
}

async function api(body: object, user?: User) {
  const headers = new Headers({ 'Content-Type': 'application/json' });
  if (user) headers.set('Authorization', 'Bearer ' + await user.getIdToken());
  const response = await fetch('/api/google', {
    method: 'POST', headers, body: JSON.stringify(body), cache: 'no-store', signal: AbortSignal.timeout(30000)
  });
  const data = await response.json();
  if (response.ok) return data;
  if (['RECONNECT', 'SESSION', 'GRANT', 'IDENTITY'].includes(data.error)) {
    throw new GoogleAuthError('Cần kết nối lại Google và cấp đủ quyền Tasks, Calendar, Sheets.');
  }
  throw new Error('Không kết nối được dịch vụ Google. Hãy kiểm tra cấu hình máy chủ.');
}

const encode = (bytes: Uint8Array) => btoa(String.fromCharCode(...bytes))
  .replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
const random = () => encode(crypto.getRandomValues(new Uint8Array(32)));

export async function googleSignIn() {
  if (!await config()) {
    // Local preview without server credentials. Keep this short-lived token in memory only.
    const result = await signInWithPopup(auth, provider);
    const token = GoogleAuthProvider.credentialFromResult(result)?.accessToken;
    if (!token) throw new GoogleAuthError('Chưa được cấp quyền Google.');
    session = { uid: result.user.uid, token, expires: Date.now() + 3500000 };
    window.dispatchEvent(new Event('hf:google-connected'));
    return;
  }
  const state = random();
  const verifier = random();
  const challenge = encode(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier))));
  const { url } = await api({ action: 'start', state, challenge });
  sessionStorage.setItem(redirectKey, JSON.stringify({ state, verifier, time: Date.now() }));
  location.assign(url);
}

async function finishRedirect() {
  const query = new URLSearchParams(location.search);
  if (!query.has('state') || !(query.has('code') || query.has('error'))) return;
  const saved = sessionStorage.getItem(redirectKey);
  sessionStorage.removeItem(redirectKey);
  history.replaceState(null, '', location.pathname);
  const flow = JSON.parse(saved || 'null');
  if (!flow || flow.state !== query.get('state') || Date.now() - flow.time > 600000 || query.has('error')) {
    throw new GoogleAuthError('Kết nối Google bị hủy hoặc đã hết hạn.');
  }
  const { idToken } = await api({ action: 'exchange', code: query.get('code'), verifier: flow.verifier });
  await signInWithCredential(auth, GoogleAuthProvider.credential(idToken));
}

// One callback exchange even under StrictMode and with multiple tab components.
let startup: Promise<void> | undefined;
export function initAuth(onLogin: (user: User) => void, onLogout: () => void) {
  if (!startup) {
    clearSession();
    startup = finishRedirect().catch(e => alert(e.message));
    void config().catch(() => {});
  }
  let disposed = false;
  let off: (() => void) | undefined;
  void startup.then(() => {
    if (disposed) return;
    off = onAuthStateChanged(auth, user => {
      if (session && session.uid !== user?.uid) clearSession();
      if (user) onLogin(user);
      else onLogout();
    });
  });
  return () => { disposed = true; off?.(); };
}

export const temporaryGoogleSession = () => configured === false;
export async function accessToken(uid: string, rejected?: string): Promise<string> {
  const user = auth.currentUser;
  if (!user || user.uid !== uid) throw new GoogleAuthError('Tài khoản đã thay đổi.');
  if (session?.uid === uid && session.expires > Date.now() + 60000 && session.token !== rejected) return session.token;
  if (refreshing?.uid === uid) return refreshing.promise;
  const start = generation;
  const promise = (async () => {
    if (!await config()) throw new GoogleAuthError('Chưa cấu hình tự gia hạn Google. Kết nối lại để dùng phiên tạm.');
    const data = await api({ action: 'token' }, user);
    if (auth.currentUser?.uid !== uid || start !== generation) throw new GoogleAuthError('Tài khoản đã thay đổi.');
    session = { uid, token: data.token, expires: Date.now() + data.expiresIn * 1000 };
    return session.token;
  })();
  refreshing = { uid, promise };
  try { return await promise; }
  finally { if (refreshing?.promise === promise) refreshing = undefined; }
}

// The service helpers receive the Firebase UID as their session handle, never a saved bearer.
export async function authenticatedGoogleFetch(url: string, uid: string, options: RequestInit = {}) {
  const send = async (rejected?: string) => {
    const token = await accessToken(uid, rejected);
    const headers = new Headers(options.headers);
    headers.set('Authorization', 'Bearer ' + token);
    headers.set('Content-Type', 'application/json');
    const response = await fetch(url, { ...options, headers, signal: AbortSignal.timeout(30000) });
    return { token, response };
  };
  let result = await send();
  if (result.response.status === 401) result = await send(result.token);
  if (result.response.status === 401) {
    if (session?.token === result.token) session = undefined;
    throw new GoogleAuthError('Cần kết nối lại Google.');
  }
  return result.response;
}

export async function disconnectGoogle() {
  const user = auth.currentUser;
  if (user && await config()) await api({ action: 'revoke' }, user);
  await logout();
}

export async function logout() {
  clearSession();
  await auth.signOut();
}
