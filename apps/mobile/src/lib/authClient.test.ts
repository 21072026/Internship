import { afterEach, test } from 'node:test';
import assert from 'node:assert/strict';
import { getSession, restoreSession, resumeSession, signInWithPassword, signOut } from './authClient.ts';
import { fetchWithTimeout, HttpError, requestJson, SessionLostError } from './http.ts';

// The networked half of the sign-in, driven against a stubbed server: which
// answers mean "signed out" and which only mean "nobody answered".

const ORIGIN = 'https://interncrm.com';
const USER = { id: 'u1', name: 'Ada', email: 'ada@example.test', role: 'MENTOR' };
const realFetch = globalThis.fetch;
afterEach(() => {
  globalThis.fetch = realFetch;
});

type Answer = Response | Error;
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

/** Answers per `METHOD /path`, consumed in order; the last one repeats. */
function serve(routes: Record<string, Answer | Answer[]>): string[] {
  const calls: string[] = [];
  const queues = new Map(Object.entries(routes).map(([k, v]) => [k, Array.isArray(v) ? [...v] : [v]]));
  globalThis.fetch = (async (url: string, init?: RequestInit) => {
    const key = `${init?.method ?? 'GET'} ${new URL(url).pathname}`;
    calls.push(key);
    const queue = queues.get(key);
    if (!queue) throw new Error(`unexpected ${key}`);
    const answer = queue.length > 1 ? queue.shift()! : queue[0];
    if (answer instanceof Error) throw answer;
    return answer.clone();
  }) as typeof fetch;
  return calls;
}

const OFFLINE = new TypeError('Network request failed');
const CALLBACK_OK = json({ url: `${ORIGIN}/` });
const REMEMBERED = {
  'POST /api/auth/remember/refresh': json({ grant: 'g' }),
  'GET /api/auth/csrf': json({ csrfToken: 't' }),
  'POST /api/auth/callback/remember': CALLBACK_OK,
};

test('only an answered "no session" counts as signed out', async () => {
  serve({ 'GET /api/auth/session': json({ user: USER }) });
  assert.deepEqual(await getSession(ORIGIN), { status: 'signed-in', user: USER });
  serve({ 'GET /api/auth/session': json({}) });
  assert.equal((await getSession(ORIGIN)).status, 'signed-out');
  serve({ 'GET /api/auth/session': OFFLINE });
  assert.equal((await getSession(ORIGIN)).status, 'unreachable');
  serve({ 'GET /api/auth/session': new Response('Bad gateway', { status: 502 }) });
  assert.equal((await getSession(ORIGIN)).status, 'unreachable');
  serve({ 'GET /api/auth/session': new Response('<html>Hotel Wi-Fi</html>') });
  assert.equal((await getSession(ORIGIN)).status, 'unreachable');
});

test('a remembered device is given up only when the server refuses it', async () => {
  serve({ 'POST /api/auth/remember/refresh': new Response(null, { status: 204 }) });
  assert.equal((await resumeSession(ORIGIN)).status, 'signed-out');
  serve({ 'POST /api/auth/remember/refresh': json({ error: 'expired' }, 401) });
  assert.equal((await resumeSession(ORIGIN)).status, 'signed-out');
  for (const status of [429, 500, 503]) {
    serve({ 'POST /api/auth/remember/refresh': json({}, status) });
    assert.equal((await resumeSession(ORIGIN)).status, 'unreachable', String(status));
  }
  serve({ 'POST /api/auth/remember/refresh': OFFLINE });
  assert.equal((await resumeSession(ORIGIN)).status, 'unreachable');
});

test('an offline launch never spends the remembered device', async () => {
  const calls = serve({ 'GET /api/auth/session': OFFLINE });
  assert.equal((await restoreSession(ORIGIN)).status, 'unreachable');
  assert.deepEqual(calls, ['GET /api/auth/session']);
});

test('screens that notice an expired session together renew it once', async () => {
  const calls = serve({ ...REMEMBERED, 'GET /api/auth/session': [json({}), json({ user: USER })] });
  const all = await Promise.all([restoreSession(ORIGIN), restoreSession(ORIGIN), restoreSession(ORIGIN)]);
  assert.ok(all.every((s) => s.status === 'signed-in'));
  assert.equal(calls.filter((c) => c === 'POST /api/auth/remember/refresh').length, 1);
  // …and the next expiry is a new attempt, not the old answer.
  serve({ 'GET /api/auth/session': json({ user: USER }) });
  assert.equal((await restoreSession(ORIGIN)).status, 'signed-in');
});

test('a request after 12 hours renews the session and is sent again', async () => {
  const calls = serve({
    ...REMEMBERED,
    'GET /api/auth/session': [json({}), json({ user: USER })],
    'GET /api/conversations': [json({ error: 'Unauthorized' }, 401), json({ threads: [] })],
  });
  const body = await requestJson(`${ORIGIN}/api/conversations`, {}, () => restoreSession(ORIGIN));
  assert.deepEqual(body, { threads: [] });
  assert.equal(calls.filter((c) => c === 'GET /api/conversations').length, 2);
  // Renewing is not signing out: the remembered device is never revoked.
  assert.ok(!calls.includes('DELETE /api/auth/remember'));
});

test('a request ends the session only when the server says it is over', async () => {
  const unauthorized = { 'GET /api/x': json({}, 401) };
  serve(unauthorized);
  await assert.rejects(requestJson(`${ORIGIN}/api/x`, {}, async () => ({ status: 'signed-out' })), SessionLostError);
  serve(unauthorized);
  await assert.rejects(requestJson(`${ORIGIN}/api/x`, {}, async () => ({ status: 'unreachable' })), HttpError);
  // A live session that is still refused: an error, and no endless retry.
  const calls = serve(unauthorized);
  await assert.rejects(requestJson(`${ORIGIN}/api/x`, {}, async () => ({ status: 'signed-in' })), HttpError);
  assert.equal(calls.length, 2);
});

test('sign-in remembers the device after the session exists, and tells a lost network from a wrong password', async () => {
  const input = { email: 'ada@example.test', password: 'pw', remember: true };
  const calls = serve({
    'GET /api/auth/csrf': json({ csrfToken: 't' }),
    'POST /api/auth/callback/credentials': CALLBACK_OK,
    'GET /api/auth/session': json({ user: USER }),
    'POST /api/auth/remember': json({ ok: true }),
  });
  assert.deepEqual(await signInWithPassword(ORIGIN, input), { ok: true, user: USER });
  assert.equal(calls.at(-1), 'POST /api/auth/remember');

  serve({
    'GET /api/auth/csrf': json({ csrfToken: 't' }),
    'POST /api/auth/callback/credentials': json({ url: `${ORIGIN}/auth/signin?error=CredentialsSignin` }),
  });
  assert.deepEqual(await signInWithPassword(ORIGIN, input), { ok: false, error: 'INVALID' });

  serve({
    'GET /api/auth/csrf': json({ csrfToken: 't' }),
    'POST /api/auth/callback/credentials': CALLBACK_OK,
    'GET /api/auth/session': OFFLINE,
  });
  assert.deepEqual(await signInWithPassword(ORIGIN, input), { ok: false, error: 'NETWORK' });
});

test('signing out revokes the remembered device before the session', async () => {
  const calls = serve({
    'DELETE /api/auth/remember': json({}),
    'GET /api/auth/csrf': json({ csrfToken: 't' }),
    'POST /api/auth/signout': json({}),
  });
  await signOut(ORIGIN);
  assert.deepEqual(calls, ['DELETE /api/auth/remember', 'GET /api/auth/csrf', 'POST /api/auth/signout']);
});

test('a request that gets no answer is abandoned', async () => {
  globalThis.fetch = ((_url: string, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener('abort', () => reject(new Error('aborted')));
    })) as typeof fetch;
  await assert.rejects(fetchWithTimeout(`${ORIGIN}/api/x`, {}, 5), /aborted/);
});
