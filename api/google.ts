import { randomBytes, createCipheriv, createDecipheriv } from 'node:crypto';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { cert, getApps, initializeApp } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { getFirestore } from 'firebase-admin/firestore';
import { OAuth2Client, CodeChallengeMethod } from 'google-auth-library';

const scopes = ['tasks', 'calendar', 'spreadsheets'].map(s => 'https://www.googleapis.com/auth/' + s);
const required = ['GOOGLE_APP_ORIGIN', 'GOOGLE_CLIENT_ID', 'GOOGLE_CLIENT_SECRET', 'FIREBASE_SERVICE_ACCOUNT_JSON', 'GOOGLE_TOKEN_KEY'];

function key() {
  const bytes = Buffer.from(process.env.GOOGLE_TOKEN_KEY!, 'base64');
  if (bytes.length !== 32) throw new Error('Invalid key');
  return bytes;
}

// Bind the ciphertext to its owner and OAuth client. Never put a grant in users/{uid}.
function seal(value: string, owner: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key(), iv);
  cipher.setAAD(Buffer.from(owner));
  return Buffer.concat([iv, cipher.update(value, 'utf8'), cipher.final(), cipher.getAuthTag()]).toString('base64');
}

function open(value: string, owner: string) {
  const bytes = Buffer.from(value, 'base64');
  const decipher = createDecipheriv('aes-256-gcm', key(), bytes.subarray(0, 12));
  decipher.setAAD(Buffer.from(owner));
  decipher.setAuthTag(bytes.subarray(-16));
  return Buffer.concat([decipher.update(bytes.subarray(12, -16)), decipher.final()]).toString('utf8');
}

async function readBody(req: IncomingMessage & { body?: any }) {
  if (req.body !== undefined) return typeof req.body === 'string' ? JSON.parse(req.body) : req.body;
  let raw = '';
  for await (const part of req) {
    raw += part;
    if (raw.length > 16384) throw new Error('Oversized');
  }
  return JSON.parse(raw);
}

const isNativeOrigin = (o?: string) => o === 'https://localhost' || o === 'capacitor://localhost';

export default async function google(req: IncomingMessage, res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Content-Type', 'application/json');
  const reqOrigin = req.headers.origin;
  if (isNativeOrigin(reqOrigin)) {
    res.setHeader('Access-Control-Allow-Origin', reqOrigin!);
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    return res.end();
  }
  const send = (status: number, payload: object) => {
    res.statusCode = status;
    res.end(JSON.stringify(payload));
  };
  const enabled = required.every(k => Boolean(process.env[k]));
  if (req.method === 'GET') return send(200, { enabled });
  if (req.method !== 'POST') return send(405, { error: 'METHOD' });
  if (!enabled) return send(503, { error: 'CONFIG' });
  const origin = process.env.GOOGLE_APP_ORIGIN!;
  if ((reqOrigin !== origin && !isNativeOrigin(reqOrigin)) || !req.headers['content-type']?.startsWith('application/json')) {
    return send(403, { error: 'ORIGIN' });
  }

  try {
    const body = await readBody(req);
    const clientId = process.env.GOOGLE_CLIENT_ID!;
    const google = new OAuth2Client(clientId, process.env.GOOGLE_CLIENT_SECRET, origin + '/');
    const admin = getApps().find(app => app.name === 'hustflow-google') ??
      initializeApp({ credential: cert(JSON.parse(process.env.FIREBASE_SERVICE_ACCOUNT_JSON!)) }, 'hustflow-google');
    key();
    const grants = getFirestore(admin).collection('googleGrants');
    const valid = (input: unknown) => typeof input === 'string' && /^[a-zA-Z0-9_-]{43}$/.test(input);
    if (body.action === 'start') {
      if (!valid(body.state) || !valid(body.challenge)) return send(400, { error: 'STATE' });
      return send(200, { url: google.generateAuthUrl({
        access_type: 'offline', prompt: 'consent', scope: ['openid', 'email', 'profile', ...scopes],
        state: body.state, code_challenge: body.challenge, code_challenge_method: CodeChallengeMethod.S256
      }) });
    }
    if (body.action === 'exchange') {
      if (!valid(body.verifier) || typeof body.code !== 'string') return send(400, { error: 'CODE' });
      const { tokens } = await google.getToken({ code: body.code, codeVerifier: body.verifier });
      if (!tokens.id_token || !tokens.refresh_token || !scopes.every(s => tokens.scope?.split(' ').includes(s))) {
        return send(403, { error: 'GRANT' });
      }
      const identity = (await google.verifyIdToken({ idToken: tokens.id_token, audience: clientId })).getPayload();
      if (!identity?.sub || !identity.email_verified) return send(403, { error: 'IDENTITY' });
      // Both the Google ID token here and Firebase's Google provider identity below
      // must attest to the same subject. No user ID supplied by the browser is trusted.
      const sub = identity.sub;
      await grants.doc(sub).set({ encrypted: seal(tokens.refresh_token, clientId + '/' + sub) });
      return send(200, { idToken: tokens.id_token });
    }

    if (!['token', 'revoke'].includes(body.action)) return send(400, { error: 'ACTION' });
    const bearer = req.headers.authorization?.match(/^Bearer (\S+)$/)?.[1];
    if (!bearer) return send(401, { error: 'SESSION' });
    const user = await getAuth(admin).verifyIdToken(bearer, true).catch(() => null);
    if (!user || user.firebase.sign_in_provider !== 'google.com') return send(401, { error: 'SESSION' });
    const sub = user.firebase.identities?.['google.com']?.[0];
    if (!sub) return send(403, { error: 'IDENTITY' });
    const ref = grants.doc(sub);
    const snapshot = await ref.get();
    if (!snapshot.exists) return send(409, { error: 'RECONNECT' });
    const refresh = open(snapshot.get('encrypted'), clientId + '/' + sub);
    if (body.action === 'revoke') {
      await google.revokeToken(refresh);
      await ref.delete({ lastUpdateTime: snapshot.updateTime! });
      return send(200, { revoked: true });
    }
    google.setCredentials({ refresh_token: refresh });
    const { token } = await google.getAccessToken();
    if (!token) return send(409, { error: 'RECONNECT' });
    return send(200, { token, expiresIn: Math.floor(((google.credentials.expiry_date ?? Date.now() + 3300000) - Date.now()) / 1000) });
  } catch (err: any) {
    // Do not log SDK errors containing request headers, codes or tokens.
    if (err?.response?.data?.error === 'invalid_grant') return send(409, { error: 'RECONNECT' });
    return send(503, { error: 'UNAVAILABLE' });
  }
}
