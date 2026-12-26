import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { existsSync, mkdtempSync, readFileSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { request, type IncomingMessage, type RequestOptions } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test, { type TestContext } from 'node:test';
import { fileURLToPath } from 'node:url';
import { start } from '../../server/main.ts';
import { Store } from '../../server/database/store.ts';

const record = { externalId: 'R-17', version: 1, lifecycle: 'open', title: 'Review' };
const proposal = { externalId: 'R-17', version: 1, intent: 'start', issuedAt: '2026-12-22T12:00:00Z' };
const initial = Date.parse(proposal.issuedAt);

async function exchange(options: RequestOptions, body?: string) {
  const req = request({ ...options, agent: false, signal: AbortSignal.timeout(5000) });
  req.end(body);
  const [res] = (await once(req, 'response')) as [IncomingMessage];
  const data: Buffer[] = [];
  for await (const part of res) data.push(part);
  assert.equal(res.headers['cache-control'], 'no-store');
  assert.equal(res.headers['access-control-allow-origin'], undefined);
  assert.equal(res.headers['set-cookie'], undefined);
  return { status: res.statusCode, headers: res.headers, data: Buffer.concat(data) };
}

async function setup(t: TestContext) {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'bearing-'));
  let now = initial;
  const app = await start({ home, port: 0, clock: () => now });
  const store = new Store(home, () => now);
  const { sourceId, key } = store.pair('Desk', { proposals: true, host: 'tasks.example' });
  const browser = { hostname: '127.0.0.1', port: new URL(app.url).port };
  const bearer = { Authorization: `Bearer ${app.webCode}` };
  const path = `/v1/sources/${sourceId}/records`;
  const headers = { Host: 'bearing.invalid', 'Content-Type': 'application/json', 'X-Bearing-Key': key };
  const sender = { socketPath: app.socketPath, method: 'POST', path, headers };
  t.after(async () => {
    store.close();
    await app.close();
    assert.equal(existsSync(app.socketPath), false);
    rmSync(home, { force: true, recursive: true });
  });
  return {
    home,
    app,
    browser,
    bearer,
    sender,
    store,
    sourceId,
    advance(ms: number) {
      now += ms;
    },
  };
}

test('private write-only channel and read-only browser channel never accept each other’s credentials', async (t) => {
  const { app, browser, bearer, sender, advance, store, sourceId } = await setup(t);
  assert.equal(statSync(app.socketPath).mode & 0o777, 0o600);
  const inbox = { ...browser, path: '/local/inbox' };
  for (const headers of [{}, { Authorization: `Bearer ${sender.headers['X-Bearing-Key']}` }]) {
    assert.equal((await exchange({ ...inbox, headers })).status, 401);
  }
  for (const headers of [
    { Host: 'localhost' },
    { Origin: 'null' },
    { Origin: 'https://example.org' },
    { 'Sec-Fetch-Site': 'cross-site' },
  ]) {
    assert.equal((await exchange({ ...inbox, headers: { ...bearer, ...headers } })).status, 403);
  }
  assert.equal((await exchange({ ...inbox, headers: bearer, method: 'POST' })).status, 400);
  assert.equal(
    (await exchange({ ...browser, method: 'POST', path: sender.path }, JSON.stringify(record))).status,
    400,
  );
  assert.equal(
    (
      await exchange({
        ...sender,
        method: 'GET',
        path: '/local/inbox',
        headers: { Host: 'bearing.invalid', ...bearer },
      })
    ).status,
    400,
  );
  const wrong = await exchange(
    { ...sender, headers: { ...sender.headers, 'X-Bearing-Key': app.webCode } },
    JSON.stringify(record),
  );
  assert.equal(wrong.status, 401);
  assert.equal(wrong.headers['www-authenticate'], 'BearingKey realm="local"');
  const empty = await exchange({ ...inbox, headers: bearer });
  assert.deepEqual(JSON.parse(empty.data.toString()), { items: [] });
  const full = {
    ...record,
    description: 'Line 1\nLine 2',
    link: 'https://tasks.example/ref/1',
    importance: 'high',
  };
  const saved = await exchange(sender, JSON.stringify(full));
  assert.equal(saved.status, 200);
  assert.deepEqual(JSON.parse(saved.data.toString()), { code: 'recorded' });
  const offered = await exchange(
    { ...sender, path: sender.path.replace('/records', '/proposals') },
    JSON.stringify(proposal),
  );
  assert.equal(offered.status, 202);
  assert.deepEqual(JSON.parse(offered.data.toString()), { code: 'received' });
  const result = await exchange({
    ...inbox,
    headers: { ...bearer, Origin: app.url, 'If-None-Match': empty.headers.etag! },
  });
  assert.equal(result.status, 200);
  const { items } = JSON.parse(result.data.toString());
  assert.deepEqual(items, [
    { id: items[0].id, source: 'Desk', received: new Date(initial).toISOString(), record: full, proposal },
  ]);
  const cached = { ...inbox, headers: { ...bearer, 'If-None-Match': result.headers.etag! } };
  assert.equal((await exchange(cached)).status, 304);
  store.withdraw(sourceId, 'revoke');
  assert.equal((await exchange(sender, JSON.stringify(full))).status, 401);
  const withdrawn = await exchange(cached);
  assert.equal(withdrawn.status, 200);
  assert.equal(JSON.parse(withdrawn.data.toString()).items[0].proposal, undefined);
  advance(30 * 60000);
  assert.equal((await exchange(cached)).status, 401);
});

test('calendar consent is local, explicit, and separate from task senders and static assets', async (t) => {
  const { browser, app, home, bearer, sender } = await setup(t);
  const path = '/local/calendar/connect';
  const headers = { ...bearer, Origin: app.url };
  const start = { ...browser, path, method: 'POST', headers };
  assert.equal((await exchange({ ...start, method: 'GET' })).status, 400);
  assert.equal((await exchange({ ...start, headers: bearer })).status, 403);
  assert.equal(
    (await exchange({ ...start, headers: { ...headers, Origin: 'https://example.org' } })).status,
    403,
  );
  assert.equal(
    (
      await exchange({
        ...start,
        headers: { ...headers, Authorization: `Bearer ${sender.headers['X-Bearing-Key']}` },
      })
    ).status,
    401,
  );
  assert.equal((await exchange({ ...sender, path })).status, 400);
  assert.equal((await exchange(start, 'unexpected body')).status, 400);
  assert.equal(JSON.parse((await exchange(start)).data.toString()).status, 'unconfigured');
  writeFileSync(
    join(home, 'google.json'),
    JSON.stringify({ installed: { client_id: 'desktop.example', client_secret: 'fixture-client-secret' } }),
    { mode: 0o600 },
  );
  assert.equal((await exchange({ ...browser, path: '/google.json' })).status, 404);
  const consent = await exchange(start);
  assert.equal(consent.status, 200);
  const { slot, url, status } = JSON.parse(consent.data.toString());
  assert.equal(status, 'waiting');
  assert.equal(new URL(url).searchParams.get('scope'), 'https://www.googleapis.com/auth/calendar.freebusy');
  assert.equal(consent.data.includes('fixture-client-secret'), false);
  const check = { ...start, path: '/local/calendar/status' };
  assert.deepEqual(JSON.parse((await exchange(check)).data.toString()), { status: 'off' });
  const attached = { ...check, headers: { ...headers, 'X-Bearing-Calendar': slot } };
  assert.deepEqual(JSON.parse((await exchange(attached)).data.toString()), { status: 'waiting' });
  await exchange({ ...attached, path: '/local/calendar/disconnect' });
  assert.deepEqual(JSON.parse((await exchange(attached)).data.toString()), { status: 'off' });
});

test('pickup-only keys and browser tickets remain outside both task feeds', async (t) => {
  const { app, browser, bearer, sender, store, advance } = await setup(t);
  const source = store.pair('Private system', { pickups: true });
  const path = `/v1/sources/${source.sourceId}/pickups`;
  const input = { ...sender, path, headers: { ...sender.headers, 'X-Bearing-Key': source.key } };
  const body = { event: 'self-claim', issuedAt: proposal.issuedAt, version: 1 };
  const send = (overrides = {}) => exchange(input, JSON.stringify({ ...body, ...overrides }));
  const headers = { ...bearer, Origin: app.url };
  const endpoint = { ...browser, method: 'POST', path: '/local/pickups', headers };
  const consume = (ticket: string) => exchange({ ...endpoint, headers: { ...headers, 'X-Bearing-Pickup': ticket } });
  const snapshot = store.inbox();
  assert.equal((await exchange({ ...sender, path: sender.path.replace(/records$/, 'pickups') }, JSON.stringify(body))).status, 403);
  assert.equal((await exchange({ ...input, path: path.replace(/pickups$/, 'records') }, JSON.stringify(record))).status, 403);
  for (const invalid of [{ case: 'case ID' }, { event: 'assignment' }, { version: 1.2 }, { issuedAt: 'today' }]) {
    assert.equal((await send(invalid)).status, 422);
  }
  for (const issuedAt of ['2026-12-22T12:00:01Z', '2026-12-22T11:45:00Z'])
    assert.equal((await send({ issuedAt })).status, 409);
  assert.equal((await send()).status, 202);
  assert.equal((await exchange({ ...endpoint, headers: bearer })).status, 403);
  for (const key of [source.key, app.roadmapCode, app.libraryCode]) {
    const reply = await exchange({ ...endpoint, headers: { Origin: app.url, Authorization: `Bearer ${key}` } });
    assert.equal(reply.status, 401);
  }
  const offer = await exchange(endpoint);
  assert.equal(offer.status, 200);
  const { offers: [ticket] } = JSON.parse(offer.data.toString());
  assert.deepEqual(JSON.parse(offer.data.toString()), { now: initial, offers: [{ id: ticket.id, expires: initial + 900000 }] });
  for (const value of [source.sourceId, source.key, 'Private system', 'self-claim']) assert.ok(!offer.data.includes(value));
  assert.deepEqual(store.inbox(), snapshot);
  for (const [key, op] of [[app.roadmapCode, 'week.plan'], [app.libraryCode, 'day.candidates']]) {
    const result = await exchange({ ...endpoint, path: '/local/library/v1/query',
      headers: { Origin: app.url, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' } }, JSON.stringify({ op }));
    assert.deepEqual(JSON.parse(result.data.toString()).data.captures, []);
    assert.ok(!result.data.includes(ticket.id));
  }
  assert.equal((await send({version:2, event:'withdrawn'})).status, 202);
  assert.equal((await consume(ticket.id)).status, 409);
  assert.equal((await send()).status, 409);
  assert.equal((await send({version:2})).status, 409);
  assert.equal((await send({version:3})).status, 202);
  const next = store.pickups()!.offers[0];
  assert.notEqual(next.id, ticket.id);
  assert.equal((await consume(next.id)).status, 200);
  assert.equal((await consume(next.id)).status, 409);
  assert.equal((await send({version:3})).status, 202);
  assert.deepEqual(store.pickups()!.offers, []);
  await send({version:4});
  const expiring = store.pickups()!.offers[0];
  advance(900000);
  assert.equal((await consume(expiring.id)).status, 409);
  assert.equal((await send({version:4})).status, 202);
  assert.deepEqual(store.pickups()!.offers, []);
  assert.deepEqual(store.inbox(), snapshot);
});

test('background polling cannot keep the other browser permission alive', async (t) => {
  const { browser, app, bearer, advance } = await setup(t);
  const cal = {
    ...browser,
    path: '/local/calendar/status',
    method: 'POST',
    headers: { ...bearer, Origin: app.url },
  };
  advance(20 * 60000);
  assert.equal((await exchange(cal)).status, 200);
  advance(10 * 60000);
  assert.equal((await exchange({ ...browser, path: '/local/inbox', headers: bearer })).status, 401);
  assert.equal((await exchange(cal)).status, 200);
});

test('serves the installed apps, not data, source, preview fixtures or project paths', async (t) => {
  const { browser, app } = await setup(t);
  for (const path of [
    '/',
    '/boards.html',
    '/bearing.css',
    '/fonts/geist.woff2',
    '/roadmap',
    '/build/roadmap.js',
    '/build/roadmap.css',
    '/tasks.schema.json',
    '/bearing.js',
    '/arcade.js',
    '/fonts/pixelify-sans.woff2',
    '/fonts/jetbrains-mono.woff2',
  ]) {
    const response = await exchange({ ...browser, path });
    assert.equal(response.status, 200, path);
    const output = path === '/' || path === '/boards.html' ? 'bearing/index.html'
      : path === '/roadmap' ? 'roadmap/index.html'
      : path.startsWith('/build/') ? 'roadmap' + path : 'bearing' + path;
    assert.deepEqual(response.data, readFileSync(new URL('../../dist/' + output, import.meta.url)));
    for (const key of [app.webCode, app.roadmapCode, app.libraryCode])
      assert.equal(response.data.includes(key), false);
    assert.equal(response.headers['x-frame-options'], 'DENY');
    assert.match(String(response.headers['content-security-policy']), /frame-ancestors 'none'/);
  }
  for (const path of [
    '/api.md',
    '/preview/sample.json',
    '/build/sample.json',
    '/roadmap?code=no',
    '/tasks.json',
    '/local/tasks',
    '/openapi.yaml',
    '/terminal.css',
    '/fonts/fraunces.woff2',
    '/server/main.ts',
    '/bearing/main.ts',
    '/roadmap/prototype/sample.json',
    '/common/models/library.ts',
    '/dist/bearing/index.html',
    '/engine/worker.ts',
    '/local/inbox?code=no',
    '/boards.html?x=1',
    '/%2e%2e/package.json',
    '/fonts/../boards.html',
    '/guard.key',
  ]) {
    assert.equal((await exchange({ ...browser, path })).status, 404, path);
  }
});

test('only the two switch pages accept same-origin framing; rejected requests stay unframeable', async (t) => {
  const { browser, app } = await setup(t);
  for (const [path, original] of [['/paired-bearing', '/'], ['/paired-roadmap', '/roadmap']]) {
    const top = await exchange({ ...browser, path: original });
    assert.match(String(top.headers['content-security-policy']), /frame-src 'self'/);
    const headers = { Origin: app.url, 'Sec-Fetch-Site': 'same-origin', 'Sec-Fetch-Dest': 'iframe' };
    const frame = await exchange({ ...browser, path, headers });
    assert.equal(frame.status, 200);
    assert.deepEqual(frame.data, top.data);
    assert.equal(frame.headers['content-type'], top.headers['content-type']);
    assert.equal(frame.headers['x-frame-options'], 'SAMEORIGIN');
    assert.equal(frame.headers['content-security-policy'],
      String(top.headers['content-security-policy']).replace("frame-ancestors 'none'", "frame-ancestors 'self'"));

    for (const [request, expected] of [
      [{ path: path + '?token=x' }, 404],
      [{ path, headers: { Origin: 'https://example.org' } }, 403],
      [{ path, headers: { Host: 'localhost' } }, 403],
      [{ path, headers: { 'Sec-Fetch-Site': 'cross-site' } }, 403],
      [{ path, headers: { 'X-Forwarded-For': '127.0.0.1' } }, 400],
      [{ path: '/local/inbox' }, 401],
    ] as [RequestOptions, number][]) {
      const rejected = await exchange({ ...browser, ...request });
      assert.equal(rejected.status, expected);
      assert.equal(rejected.headers['x-frame-options'], 'DENY');
      assert.match(String(rejected.headers['content-security-policy']), /frame-ancestors 'none'/);
    }
  }
});

test('rejects unsafe framing and metadata, enforces the byte limit, serializes concurrent ties', async (t) => {
  const { sender, store } = await setup(t);
  const body = JSON.stringify(record);
  for (const [headers, expected] of [
    [{ Host: 'localhost' }, 400],
    [{ Origin: 'null' }, 400],
    [{ Cookie: 'x=1' }, 400],
    [{ 'Content-Type': 'text/plain' }, 415],
    [{ 'Content-Encoding': 'gzip' }, 415],
    [{ 'X-Bearing-Key': [sender.headers['X-Bearing-Key'], sender.headers['X-Bearing-Key']] }, 400],
  ] as [Record<string, string | string[]>, number][]) {
    assert.equal(
      (await exchange({ ...sender, headers: { ...sender.headers, ...headers } }, body)).status,
      expected,
    );
  }
  assert.equal((await exchange({ ...sender, path: sender.path + '?id=ignored' }, body)).status, 400);
  assert.equal((await exchange(sender, body.padEnd(8193))).status, 413);
  assert.equal((await exchange(sender, '{')).status, 400);
  assert.equal((await exchange(sender, '{}')).status, 422);
  assert.deepEqual(store.inbox().items, []);
  const variants = [body.padEnd(8192), JSON.stringify({ ...record, title: 'Another' })];
  const results = await Promise.all(variants.map((value) => exchange(sender, value)));
  assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
  const winner = variants[results.findIndex((r) => r.status === 200)];
  assert.deepEqual(store.inbox().items![0].record, JSON.parse(winner));
});

test('rolling limits count replays independently and send the remaining wait', async (t) => {
  const { sender, advance, store, sourceId } = await setup(t);
  const body = JSON.stringify(record);
  for (let i = 0; i < 60; i++) {
    assert.equal(
      store.submit(sourceId, sender.headers['X-Bearing-Key'], 'records', Buffer.from(body)).code,
      'recorded',
    );
  }
  const suggest = { ...sender, path: sender.path.replace('/records', '/proposals') };
  for (let i = 0; i < 6; i++) assert.equal((await exchange(suggest, JSON.stringify(proposal))).status, 202);
  advance(30001);
  for (const endpoint of [sender, suggest]) {
    const blocked = await exchange(endpoint, endpoint === sender ? body : JSON.stringify(proposal));
    assert.equal(blocked.status, 429);
    assert.equal(blocked.headers['retry-after'], '30');
  }
  advance(29999);
  assert.equal((await exchange(sender, body)).status, 200);
  assert.equal((await exchange(suggest, JSON.stringify(proposal))).status, 202);
});

test('real CLI pairs a source and delivers from stdin without exposing credentials on list or receipt', async (t) => {
  const { home, store } = await setup(t);
  async function command(args: string[], input = '') {
    const script = fileURLToPath(new URL('../../server/source.ts', import.meta.url));
    const child = spawn(process.execPath, [script, ...args], { env: { ...process.env, BEARING_HOME: home } });
    const closed = once(child, 'close');
    child.stdin.end(input);
    child.stderr.resume();
    let text = '';
    for await (const chunk of child.stdout) text += chunk;
    assert.equal((await closed)[0], 0);
    return JSON.parse(text);
  }
  const { key, sourceId } = await command(['pair', 'My assistant', '--host', 'tasks.example']);
  assert.equal(JSON.stringify(await command(['list'])).includes(key), false);
  const receipt = await command(['send', sourceId, 'records'], key + '\n' + JSON.stringify(record));
  assert.deepEqual(receipt, { status: 200, code: 'recorded' });
  assert.equal(store.inbox().items![0].source, 'My assistant');
  await command(['purge', sourceId, '--confirm']);
  assert.deepEqual(store.inbox().items, []);
  const queue = await command(['pair', 'Queue', '--pickups']);
  const event = { event:'self-claim', version:1, issuedAt:proposal.issuedAt };
  const result = await command(['send', queue.sourceId, 'pickups'], queue.key + '\n' + JSON.stringify(event));
  assert.deepEqual(result, {status:202, code:'received'});
  assert.equal(store.pickups()!.offers[0].expires, initial + 900000);
  assert.deepEqual(store.inbox().items, []);
});

test('an unclean exit leaves a recoverable private socket; SIGTERM removes it without losing pairings', async (t) => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'bearing-restart-'));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  const socketPath = join(home, 'intake.sock');
  const script = fileURLToPath(new URL('../../server/main.ts', import.meta.url));
  const env = { ...process.env, BEARING_HOME: home, PORT: '0' };
  const store = new Store(home);
  const { sourceId, key } = store.pair('Desk');
  store.close();
  for (const signal of ['SIGKILL', 'SIGTERM'] as const) {
    const child = spawn(process.execPath, [script], { env, timeout: 10000, killSignal: 'SIGKILL' });
    child.stderr.resume();
    const closed = once(child, 'close');
    try {
      const ready = once(child.stdout, 'data', { signal: AbortSignal.timeout(5000) });
      assert.equal(await Promise.race([ready.then(() => true), closed.then(() => false)]), true);
      assert.equal(statSync(socketPath).mode & 0o777, 0o600);
      const result = await exchange({
        socketPath, method: 'POST', path: `/v1/sources/${sourceId}/records`,
        headers: { Host: 'bearing.invalid', 'Content-Type': 'application/json', 'X-Bearing-Key': key },
      }, JSON.stringify(record));
      assert.equal(result.status, 200);
      child.kill(signal);
      assert.deepEqual(await closed, signal === 'SIGTERM' ? [0, null] : [null, signal]);
      assert.equal(existsSync(socketPath), signal === 'SIGKILL');
    } finally {
      if (child.exitCode === null && !child.signalCode) child.kill('SIGKILL');
      await closed;
    }
  }
});

test('the Docker switch cannot expose an ordinary desktop home or print its codes', async (t) => {
  const home = mkdtempSync(join(realpathSync(tmpdir()), 'bearing-native-'));
  t.after(() => rmSync(home, { force: true, recursive: true }));
  const script = fileURLToPath(new URL('../../server/main.ts', import.meta.url));
  const child = spawn(process.execPath, [script, '--docker'], {
    env: { ...process.env, BEARING_HOME: home, PORT: '0' },
    timeout: 5000,
  });
  const closed = once(child, 'close');
  child.stderr.resume();
  let bytes = 0;
  for await (const data of child.stdout) bytes += data.length;
  assert.deepEqual(await closed, [1, null]);
  assert.equal(bytes, 0);
  assert.equal(existsSync(join(home, 'guard.key')), false);
});

test('a second launch cannot replace a live socket or a regular file', async (t) => {
  const { app, home, sender } = await setup(t);
  await assert.rejects(start({ home, port: 0 }));
  assert.equal((await exchange(sender, JSON.stringify(record))).status, 200);
  const other = join(home, 'other');
  new Store(other).close();
  const path = join(other, 'intake.sock');
  writeFileSync(path, 'keep', { mode: 0o600 });
  await assert.rejects(start({ home: other, port: 0 }));
  assert.equal(readFileSync(path, 'utf8'), 'keep');
  assert.equal(app.socketPath, join(home, 'intake.sock'));
});
