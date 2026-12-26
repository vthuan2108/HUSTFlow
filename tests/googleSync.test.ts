import test from 'node:test';
import * as crypto from 'node:crypto';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { transformSync } from 'esbuild';
import { queue, overlay } from '../src/lib/syncQueue';
import * as timetable from '../src/lib/timetable';

// Load the real modules with isolated platform adapters. No network, user credentials or real writes.
function load(file: string, adapters: Record<string, any>, globals: Record<string, any> = {}) {
  const module = { exports: {} as any };
  const { code } = transformSync(readFileSync(file, 'utf8'), {
    loader: 'ts', format: 'cjs', define: { 'import.meta.env': '{}' }
  });
  const run = new Function('module', 'require', ...Object.keys(globals), code);
  run(module, (name: string) => {
    if (!(name in adapters)) throw new Error('Unexpected module ' + name);
    return adapters[name];
  }, ...Object.values(globals));
  return module.exports;
}

const memory = Object.create(null);
Object.defineProperties(memory, {
  getItem: { value: (k: string) => memory[k] ?? null },
  setItem: { value: (k: string, v: string) => { memory[k] = v; } },
  removeItem: { value: (k: string) => { delete memory[k]; } }
});
Object.defineProperty(globalThis, 'localStorage', { value: memory, configurable: true });

test('offline changes survive reload, acknowledge only matching revisions and isolate users', () => {
  const q = queue<{ id: string; title: string }>('alice', 'tasks');
  const a = { id: 'one', title: 'a' };
  const b = { ...a, title: 'b' };
  q.record([], [a]);
  const first = q.list();
  q.record([a], [b]);
  q.complete(first);
  assert.deepEqual(overlay([], queue('alice', 'tasks').list()), [b]);
  assert.equal(queue('bob', 'tasks').list().length, 0);
  q.record([b], []);
  assert.deepEqual(overlay([a], q.list()), []);
});

test('Firebase stays logged in, one refresh per burst, retry once on 401, refuse a changed user', async () => {
  let count = 0, now = 100;
  const auth = { currentUser: { uid: 'u', getIdToken: async () => 'firebase-id' } };
  const calls: string[] = [];
  const api = load('src/lib/firebase.ts', {
    'firebase/app': { initializeApp: () => ({}) },
    'firebase/firestore': { getFirestore: () => ({}) },
    'firebase/auth': { getAuth: () => auth, GoogleAuthProvider: class { addScope() {} setCustomParameters() {} } }
  }, {
    Date: { now: () => now },
    fetch: async (url: string, req: RequestInit) => {
      if (url === '/api/google') {
        if (!req.method) return Response.json({ enabled: true });
        assert.equal(new Headers(req.headers).get('Authorization'), 'Bearer firebase-id');
        return Response.json({ token: 'token-' + ++count, expiresIn: 3600 });
      }
      const header = new Headers(req.headers).get('Authorization')!;
      calls.push(header);
      return new Response(null, { status: header === 'Bearer token-2' ? 401 : 200 });
    }
  });
  await Promise.all([api.accessToken('u'), api.accessToken('u'), api.accessToken('u')]);
  assert.equal(count, 1);
  now += 3600001;
  await api.authenticatedGoogleFetch('https://tasks.googleapis.com/', 'u');
  assert.deepEqual(calls, ['Bearer token-2', 'Bearer token-3']);
  auth.currentUser.uid = 'other';
  await assert.rejects(api.accessToken('u'), /Tài khoản/);
});

function service(name: string, handler: (url: string, opts: RequestInit) => Response) {
  return load('src/lib/google' + name + '.ts', {
    './firebase': { authenticatedGoogleFetch: async (url: string, _uid: string, opts = {}) => handler(url, opts) },
    './timetable': timetable
  });
}

test('failed task list pages stop sync before local removal or Google writes', async () => {
  const api = service('Tasks', (url, options) => {
    assert.equal(options.method, 'GET');
    if (url.includes('/users/')) return Response.json(url.includes('@default') ? { id: 'one' } : { items: [{ id: 'one' }] });
    return url.includes('pageToken') ? new Response(null, { status: 503 }) : Response.json({ nextPageToken: 'two' });
  });
  await assert.rejects(api.syncGoogleTasks('u', [{ id: 't' }], [], ['x']), /503/);
});

test('edit from another list patches only changed fields, pull title, clear due date, reopen', async () => {
  const before = { id: 'local', title: 'old', googleTaskId: 't', isCompleted: true, dueDate: '2026-08-01' };
  const after = { ...before, dueDate: undefined };
  const api = service('Tasks', (url, opts) => {
    if (url.includes('/users/')) return Response.json(url.includes('@default') ? { id: 'one' } : { items: [{ id: 'two' }] });
    if (url.includes('/lists/one/')) return Response.json({});
    const task = { id: 't', title: 'remote', status: 'needsAction' };
    if (opts.method === 'PATCH') {
      assert.ok(url.endsWith('/lists/two/tasks/t'));
      assert.deepEqual(JSON.parse(String(opts.body)), { due: null });
      return Response.json(task);
    }
    return Response.json({ items: [task] });
  });
  const [result] = await api.syncGoogleTasks('u', [after], [{ id: 'local', before, after }], []);
  assert.equal(result.title, 'remote');
  assert.equal(result.isCompleted, false);
  assert.equal(result.dueDate, undefined);
});

test('classes go to Uni calendar once, and never to Tasks', async () => {
  let posted: any;
  const api = service('Calendar', (url, opts) => {
    if (url.includes('calendarList')) return Response.json({ items: [
      { id: 'uni@group', summary: 'Uni calendar', accessRole: 'owner' }
    ] });
    assert.ok(url.includes('/uni%40group/events'));
    if (opts.method === 'POST') {
      assert.equal(posted, undefined);
      posted = JSON.parse(String(opts.body));
      return Response.json(posted);
    }
    return Response.json({ items: posted ? [posted] : [] });
  });
  const event = { id: timetable.classCalendarPrefix + '26_1', summary: 'Course',
    calendarId: timetable.classCalendarId, start: { date: '2026-08-01' }, end: { date: '2026-08-02' } };
  for (let i = 0; i < 2; i++) {
    const result = await api.syncGoogleCalendarData('u', [], [event], '2026-06-01', '2026-09-01');
    assert.equal(result.syncedEvents.length, 1);
    assert.equal(result.syncedEvents[0].calendarId, 'uni@group');
  }
});

test('Sheets detects concurrent changes and uses a single write including trailing blanks', async () => {
  let writes = 0;
  const api = service('Sheets', (url, opts) => {
    if (opts.method === 'POST') {
      writes++;
      assert.ok(url.endsWith('/values:batchUpdate'));
      const data = JSON.parse(String(opts.body));
      assert.equal(data.valueInputOption, 'RAW');
      assert.equal(data.data[0].values.length, 99);
      assert.deepEqual(data.data[0].values[98], ['', '', '', '', '', '']);
      return Response.json({});
    }
    return Response.json({ values: [['2026.1', 'Google', '3']] });
  });
  const rows = [{ semester: '2026.1', name: 'local', credits: 3 }];
  await assert.rejects(api.syncGrades('u', 'sheet', rows, true, false, () => true), /Bảng điểm/);
  assert.equal(writes, 0);
  await api.saveGradesToGoogle('sheet', 'u', rows);
  assert.equal(writes, 1);
});

test('backend encrypts grants, trusts verified provider identity only, rejects foreign origins and revoked access', async () => {
  const env = {
    GOOGLE_APP_ORIGIN: 'http://localhost:5178', GOOGLE_CLIENT_ID: 'app', GOOGLE_CLIENT_SECRET: 'secret',
    FIREBASE_SERVICE_ACCOUNT_JSON: '{}', GOOGLE_TOKEN_KEY: crypto.randomBytes(32).toString('base64')
  };
  const store = new Map();
  let invalid = false;
  const adminAuth = {
    verifyIdToken: async (jwt: string, checkRevoked: boolean) => {
      assert.ok(checkRevoked);
      return { uid: 'firebase-' + jwt, firebase: { sign_in_provider: 'google.com', identities: { 'google.com': [jwt] } } };
    }
  };
  class Client {
    credentials = {};
    async getToken() {
      const scope = ['tasks','calendar','spreadsheets'].map(s => 'https://www.googleapis.com/auth/' + s).join(' ');
      return { tokens: { scope, refresh_token: 'private-grant', id_token: 'google-id' } };
    }
    async verifyIdToken() { return { getPayload: () => ({ sub: 'alice', email_verified: true }) }; }
    setCredentials(data: any) { assert.equal(data.refresh_token, 'private-grant'); }
    async getAccessToken() {
      if (invalid) throw { response: { data: { error: 'invalid_grant' } } };
      return { token: 'short-lived' };
    }
    async revokeToken(value: string) { assert.equal(value, 'private-grant'); }
  }
  const api = load('api/google.ts', {
    'node:crypto': crypto,
    'firebase-admin/app': { getApps: () => [{ name: 'hustflow-google' }] },
    'firebase-admin/auth': { getAuth: () => adminAuth },
    'firebase-admin/firestore': { getFirestore: () => ({ collection: (name: string) => {
      assert.equal(name, 'googleGrants');
      return { doc: (id: string) => ({
        set: (obj: object) => store.set(id, obj),
        get: () => ({ exists: store.has(id), get: (k: string) => store.get(id)?.[k] }),
        delete: () => store.delete(id)
      }) };
    } }) },
    'google-auth-library': { OAuth2Client: Client }
  }, { process: { env } }).default;
  async function invoke(action: string, jwt = '', origin = env.GOOGLE_APP_ORIGIN, method = 'POST') {
    const req = { method, headers: { origin, 'content-type': 'application/json', authorization: 'Bearer ' + jwt },
      body: { action, code: 'abc', verifier: 'a'.repeat(43), uid: 'alice' } };
    const headers: Record<string, string> = {};
    const res = {
      statusCode: 0,
      headers,
      payload: {} as any,
      setHeader(k: string, v: string) { headers[k] = v; },
      end(json?: string) { this.payload = json ? JSON.parse(json) : undefined; }
    };
    await api(req, res);
    return res;
  }
  const preflight = await invoke('exchange', '', 'https://localhost', 'OPTIONS');
  assert.equal(preflight.statusCode, 204);
  assert.equal(preflight.headers['Access-Control-Allow-Origin'], 'https://localhost');
  const nativeExchange = await invoke('exchange', '', 'https://localhost');
  assert.equal(nativeExchange.statusCode, 200);
  assert.equal(nativeExchange.headers['Access-Control-Allow-Origin'], 'https://localhost');
  assert.equal((await invoke('exchange', '', 'https://wrong.test')).statusCode, 403);
  assert.equal((await invoke('exchange')).payload.idToken, 'google-id');
  assert.equal(JSON.stringify(store.get('alice')).includes('private-grant'), false);
  assert.equal((await invoke('token')).statusCode, 401);
  assert.equal((await invoke('token', 'bob')).statusCode, 409);
  assert.equal((await invoke('token', 'alice')).payload.token, 'short-lived');
  invalid = true;
  assert.equal((await invoke('token', 'alice')).payload.error, 'RECONNECT');
  assert.equal((await invoke('revoke', 'alice')).statusCode, 200);
  assert.equal(store.size, 0);
});
