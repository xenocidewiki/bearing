import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { EventEmitter, once } from 'node:events';
import { chmodSync, linkSync, mkdtempSync, renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { request, type IncomingMessage } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { GoogleSession } from '../../server/integrations/calendar/google.ts';

const scope = 'https://www.googleapis.com/auth/calendar.freebusy';
const client = { client_id: 'desktop.example', client_secret: 'fixture-secret' };
const config = JSON.stringify({ installed: { ...client, token_uri: 'https://example.invalid/' } });
const from = Date.parse('2026-12-22T08:00:00Z');
const to = from + 8 * 3600_000;

function tokens(access_token = 'first', refresh_token?: string, permission = scope) {
  return Response.json({
    access_token,
    refresh_token,
    scope: permission,
    token_type: 'Bearer',
    expires_in: 60,
  });
}

type Replies = (Response | (() => Promise<Response>))[];

function setup(t: TestContext, configured = true) {
  const home = mkdtempSync(join(tmpdir(), 'bearing-google-'));
  const path = join(home, 'google.json');
  if (configured) writeFileSync(path, config, { mode: 0o600 });
  let now = from;
  const calls: Request[] = [];
  const replies: Replies = [];
  const session = new GoogleSession(
    home,
    () => now,
    async (url, init) => {
      calls.push(new Request(String(url), init));
      const reply = replies.shift();
      assert.ok(reply, 'Unexpected Google request');
      return typeof reply === 'function' ? reply() : reply;
    },
  );
  t.after(() => {
    session.close();
    rmSync(home, { recursive: true, force: true });
  });
  return {
    session,
    calls,
    replies,
    path,
    advance: (ms: number) => {
      now += ms;
    },
  };
}

async function start(session: GoogleSession) {
  const url = await session.begin();
  assert.ok(url);
  const auth = new URL(url);
  assert.equal(auth.origin + auth.pathname, 'https://accounts.google.com/o/oauth2/v2/auth');
  const params = auth.searchParams;
  const redirect = params.get('redirect_uri')!;
  assert.match(redirect, /^http:\/\/127\.0\.0\.1:\d+\/$/);
  const state = params.get('state')!;
  const query = `?state=${state}&code=fixture%2Fcode`;
  return { params, redirect, state, query };
}

async function navigate(redirect: string, query: string, headers: Record<string, string> = {}) {
  const req = request(redirect + query, {
    agent: false,
    signal: AbortSignal.timeout(5000),
    headers: { 'Sec-Fetch-Site': 'cross-site', 'Sec-Fetch-Mode': 'navigate', ...headers },
  });
  req.end();
  const [res] = (await once(req, 'response')) as [IncomingMessage];
  let text = '';
  for await (const part of res) text += part;
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['referrer-policy'], 'no-referrer');
  assert.equal(res.headers['x-frame-options'], 'DENY');
  assert.match(String(res.headers['content-security-policy']), /frame-ancestors 'none'/);
  assert.equal(res.headers['access-control-allow-origin'], undefined);
  assert.doesNotMatch(text, /fixture|desktop\.example|first|refresh|<script/i);
  return res.statusCode!;
}

async function connect(
  { session, replies }: { session: GoogleSession; replies: Replies },
  response = tokens('first', 'refresh'),
) {
  const auth = await start(session);
  replies.push(response);
  assert.equal(await navigate(auth.redirect, auth.query), 200);
  assert.equal(session.status, 'connected');
}

function delayed() {
  const events = new EventEmitter();
  const sent = once(events, 'sent', { signal: AbortSignal.timeout(5000) });
  async function send(): Promise<Response> {
    events.emit('sent');
    const [response] = await once(events, 'response');
    return response;
  }
  return { sent, send, resolve: (response: Response) => events.emit('response', response) };
}

test('no credentials needed at startup; only a private regular desktop client works on opt-in', async (t) => {
  const { session, path, calls } = setup(t, false);
  assert.equal(session.status, 'off');
  assert.equal(await session.begin(), undefined);
  assert.equal(session.status, 'unconfigured');
  writeFileSync(path, JSON.stringify({ web: client }), { mode: 0o600 });
  assert.equal(await session.begin(), undefined);
  writeFileSync(path, config);
  chmodSync(path, 0o644);
  assert.equal(await session.begin(), undefined);
  chmodSync(path, 0o600);
  renameSync(path, path + '.other');
  symlinkSync(path + '.other', path);
  assert.equal(await session.begin(), undefined);
  rmSync(path);
  linkSync(path + '.other', path);
  assert.equal(await session.begin(), undefined);
  rmSync(path + '.other');
  await start(session);
  assert.equal(session.status, 'waiting');
  assert.equal(calls.length, 0);
});

test('exact loopback, single-use state and S256 bind the code to the initiating client', async (t) => {
  const { session, calls, replies, path } = setup(t);
  const { params, redirect, state, query } = await start(session);
  assert.equal(params.get('response_type'), 'code');
  assert.equal(params.get('client_id'), client.client_id);
  assert.equal(params.has('client_secret'), false);
  assert.equal(params.get('scope'), scope);
  assert.equal(params.get('code_challenge_method'), 'S256');
  assert.match(state, /^[\w-]{43}$/);
  for (const invalid of [
    `wrong${query}`,
    '?code=fixture',
    '?state=wrong&error=access_denied',
    `?state=${state}&code=`,
    `?state=${state}&code=%zz`,
    `${query}&state=${state}`,
    `${query}&code=other`,
    `${query}&error=access_denied`,
  ])
    assert.equal(await navigate(redirect, invalid), 400);
  assert.equal(await navigate(redirect, query, { Host: 'attacker.invalid' }), 400);
  assert.equal(await navigate(redirect, query, { Forwarded: 'for=127.0.0.1' }), 400);
  assert.equal(await navigate(redirect, query, { 'X-Forwarded-Host': new URL(redirect).host }), 400);
  assert.equal(session.status, 'waiting');
  assert.equal(calls.length, 0);
  rmSync(path);
  replies.push(tokens());
  assert.equal(await navigate(redirect, query + '&authuser=0'), 200);
  assert.equal(session.status, 'connected');
  await assert.rejects(navigate(redirect, query));
  assert.equal(await session.begin(), undefined);
  assert.equal(calls.length, 1);
  const [exchange] = calls;
  assert.equal(exchange.url, 'https://oauth2.googleapis.com/token');
  assert.equal(exchange.method, 'POST');
  assert.equal(exchange.redirect, 'error');
  assert.match(exchange.headers.get('content-type')!, /^application\/x-www-form-urlencoded/);
  const fields = new URLSearchParams(await exchange.text());
  const verifier = fields.get('code_verifier')!;
  assert.equal(createHash('sha256').update(verifier).digest('base64url'), params.get('code_challenge'));
  assert.deepEqual(Object.fromEntries(fields), {
    ...client,
    grant_type: 'authorization_code',
    code: 'fixture/code',
    redirect_uri: redirect,
    code_verifier: verifier,
  });
});

test('denial, late consent and failed exchange leave manual mode without reading availability', async (t) => {
  const { session, calls, replies, advance } = setup(t);
  const first = await start(session);
  assert.equal(await navigate(first.redirect, `?state=${first.state}&error=access_denied`), 200);
  assert.equal(session.status, 'denied');
  const second = await start(session);
  assert.notEqual(second.state, first.state);
  assert.notEqual(second.params.get('code_challenge'), first.params.get('code_challenge'));
  assert.equal(await navigate(second.redirect, first.query), 400);
  advance(10 * 60_000);
  assert.equal(await navigate(second.redirect, second.query), 400);
  assert.equal(session.status, 'off');
  assert.equal(calls.length, 0);
  for (const [response, status] of [
    [new Response(null, { status: 503 }), 'off'],
    [tokens('first', 'refresh', `${scope} email`), 'denied'],
    [tokens('first', 'refresh', ''), 'denied'],
  ] as const) {
    const { redirect, query } = await start(session);
    replies.push(response);
    assert.equal(await navigate(redirect, query), 502);
    assert.equal(session.status, status);
    await assert.rejects(session.freebusy(from, to));
  }
  assert.equal(calls.length, 3);
});

test('a superseded exchange cannot install its token or disconnect the next session', async (t) => {
  const fixture = setup(t);
  const { session, calls, replies } = fixture;
  const { redirect, query } = await start(session);
  const old = delayed();
  replies.push(old.send);
  const navigation = navigate(redirect, query);
  await old.sent;
  await assert.rejects(navigate(redirect, query));
  await connect(fixture);
  assert.ok(calls[0].signal.aborted);
  old.resolve(tokens('obsolete'));
  assert.equal(await navigation, 502);
  replies.push(new Response());
  await session.freebusy(from, to);
  assert.equal(calls[2].headers.get('authorization'), 'Bearer first');
});

test('expiry and one 401 replay use fresh tokens without changing the primary UTC query', async (t) => {
  const fixture = setup(t);
  const { session, calls, replies, advance } = fixture;
  await connect(fixture);
  advance(60_000);
  replies.push(
    tokens('second'),
    new Response(null, { status: 401 }),
    tokens('third', 'rotated'),
    Response.json({ calendars: { primary: { busy: [] } } }),
  );
  const response = await session.freebusy(from, to);
  assert.deepEqual(await response.json(), { calendars: { primary: { busy: [] } } });
  for (const req of [calls[1], calls[3]]) {
    assert.equal(req.url, 'https://oauth2.googleapis.com/token');
    assert.deepEqual(Object.fromEntries(new URLSearchParams(await req.text())), {
      ...client,
      grant_type: 'refresh_token',
      refresh_token: 'refresh',
    });
  }
  for (const [req, token] of [
    [calls[2], 'second'],
    [calls[4], 'third'],
  ] as const) {
    assert.equal(req.url, 'https://www.googleapis.com/calendar/v3/freeBusy');
    assert.equal(req.headers.get('authorization'), `Bearer ${token}`);
    assert.equal(req.headers.get('content-type'), 'application/json');
    assert.deepEqual(await req.json(), {
      timeMin: '2026-12-22T08:00:00.000Z',
      timeMax: '2026-12-22T16:00:00.000Z',
      timeZone: 'UTC',
      items: [{ id: 'primary' }],
    });
  }
  replies.push(new Response(null, { status: 403 }), new Response());
  assert.equal((await session.freebusy(from, to)).status, 403);
  assert.equal(await session.disconnect(), true);
  const revoke = calls[6];
  assert.equal(revoke.url, 'https://oauth2.googleapis.com/revoke');
  assert.equal(await revoke.text(), 'token=rotated');
  assert.ok(calls.every((req) => req.method === 'POST' && req.redirect === 'error'));
});

test('repeated 401, revoked refresh or broader refreshed scope stops further reads', async (t) => {
  for (const [response, replay] of [
    [tokens('second'), true],
    [Response.json({ error: 'invalid_grant' }, { status: 400 }), false],
    [tokens('second', undefined, 'email'), false],
  ] as const) {
    const fixture = setup(t);
    const { session, calls, replies } = fixture;
    await connect(fixture);
    replies.push(new Response(null, { status: 401 }), response, new Response(null, { status: 401 }));
    if (replay) {
      assert.equal((await session.freebusy(from, to)).status, 401);
      assert.equal(calls.length, 4);
    } else {
      await assert.rejects(session.freebusy(from, to));
      assert.equal(calls.length, 3);
    }
    assert.equal(session.status, 'denied');
    await assert.rejects(session.freebusy(from, to));
    assert.equal(await session.disconnect(), true);
  }
});

test('disconnect stops reads immediately, coalesces revocation, and never saves a token to retry', async (t) => {
  const fixture = setup(t);
  const { session, calls, replies } = fixture;
  await connect(fixture, tokens());
  const busy = delayed();
  const revoke = delayed();
  replies.push(busy.send, revoke.send);
  const stale = session.freebusy(from, to);
  const first = session.disconnect();
  const second = session.disconnect();
  assert.equal(session.status, 'off');
  assert.ok(calls[1].signal.aborted);
  await assert.rejects(session.freebusy(from, to));
  assert.equal(await session.begin(), undefined);
  assert.equal(await calls[2].text(), 'token=first');
  revoke.resolve(new Response(null, { status: 400 }));
  assert.deepEqual(await Promise.all([first, second]), [false, false]);
  assert.equal(await session.disconnect(), true);
  assert.equal(calls.length, 3);
  busy.resolve(new Response());
  await assert.rejects(stale);
});

test('cancelling consent closes the port, and shutdown interrupts an unacknowledged revocation', async (t) => {
  const fixture = setup(t);
  const { session, calls, replies } = fixture;
  const { redirect, query } = await start(session);
  assert.equal(await session.disconnect(), true);
  await assert.rejects(navigate(redirect, query));
  assert.equal(calls.length, 0);
  await connect(fixture);
  const revoke = delayed();
  replies.push(revoke.send);
  const result = session.disconnect();
  session.close();
  assert.ok(calls[1].signal.aborted);
  revoke.resolve(new Response());
  assert.equal(await result, false);
});

test('shutdown cancels listening or refreshing without revoking or accepting late results', async (t) => {
  const pending = setup(t);
  const { redirect, query } = await start(pending.session);
  pending.session.close();
  await assert.rejects(navigate(redirect, query));
  const fixture = setup(t);
  const { session, calls, replies, advance } = fixture;
  await connect(fixture);
  advance(60_000);
  const refresh = delayed();
  replies.push(refresh.send);
  const read = session.freebusy(from, to);
  session.close();
  assert.ok(calls[1].signal.aborted);
  refresh.resolve(tokens('late'));
  await assert.rejects(read);
  assert.equal(session.status, 'off');
  assert.equal(await session.begin(), undefined);
  assert.equal(calls.length, 2);
});
