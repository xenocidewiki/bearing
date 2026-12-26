// Run from the repository root. Never use the operator's Compose project,
// override files, .env, credentials or volume for a destructive restart test.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { appendFileSync } from 'node:fs';
import { join } from 'node:path';

const project = `bearing-smoke-${randomUUID()}`;
const base = 'http://127.0.0.1:47372';
const compose = ['compose', '--env-file', '/dev/null', '-f', 'compose.yaml', '-p', project];
const up = [...compose, 'up', '--detach', '--wait', '--wait-timeout', '90'];

function docker(args, capture = false) {
  // Never include captured stdout (in particular unlock codes) in exceptions.
  const result = spawnSync('docker', args, {
    encoding: 'utf8', stdio: ['ignore', capture ? 'pipe' : 'inherit', 'inherit'],
  });
  assert.equal(result.status, 0, `docker ${args.join(' ')} failed`);
  return result.stdout;
}

const exec = [...compose, 'exec', '-T', 'bearing'];

function code(role) {
  const codes = docker([...exec, 'cat', '/run/bearing/codes'], true);
  const line = codes.split('\n').find(value => value.startsWith(`${role} code: `));
  assert.ok(line, `${role} code missing`);
  return line.slice(line.indexOf(': ') + 2).trim();
}

async function request(path, status, options) {
  // Recreating the service blocks this process while the first server exits.
  // A pooled socket would still point at that server on the first new probe.
  const result = await fetch(base + path, {
    ...options, headers: { ...options?.headers, Connection: 'close' },
    redirect: 'manual', signal: AbortSignal.timeout(10000),
  });
  assert.equal(result.status, status, `${path}: expected ${status}, got ${result.status}`);
  return result;
}

function library(key, action, body, status = 200) {
  return request(`/local/library/v1/${action}`, status, {
    method: 'POST', headers: { Origin: base, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
}

async function checkCalendar() {
  // Exercise only the local callback. Do not open the authorization URL.
  docker([...exec, 'sh', '-c',
    `umask 077; set -C; echo '{"installed":{"client_id":"example","client_secret":"fixture"}}' > "$BEARING_HOME/google.json"`]);
  const headers = { Origin: base, Authorization: `Bearer ${code('Web')}` };
  const connect = await request('/local/calendar/connect', 200, { method: 'POST', headers });
  const { status, url, slot } = await connect.json();
  assert.equal(status, 'waiting');
  const callback = 'http://127.0.0.1:47371/';
  assert.ok(new URL(url).searchParams.get('redirect_uri') === callback, 'Wrong callback address');
  const invalid = await fetch(callback, { redirect: 'manual', signal: AbortSignal.timeout(5000) });
  assert.equal(invalid.status, 400, 'Missing OAuth state must be rejected');
  const cancel = await request('/local/calendar/cancel', 200, {
    method: 'POST', headers: { ...headers, 'X-Bearing-Calendar': slot },
  });
  assert.equal((await cancel.json()).status, 'off');
}

try {
  docker([...up, '--build']);
  for (const port of ['47371', '47372']) {
    assert.equal(docker([...compose, 'port', 'bearing', port], true).trim(), `127.0.0.1:${port}`);
  }
  for (const [page, bundle] of [['/', 'bearing'], ['/roadmap', 'build/roadmap']]) {
    const html = await (await request(page, 200)).text();
    const pair = await request(page === '/' ? '/paired-bearing' : '/paired-roadmap', 200);
    assert.equal(pair.headers.get('x-frame-options'), 'SAMEORIGIN');
    assert.equal(await pair.text(), html, `Switch surface differs from ${page}`);
    for (const ext of ['js', 'css']) {
      const asset = `${bundle}.${ext}`;
      assert.ok(html.includes(asset), `${page} missing ${asset}`);
      const response = await request(`/${asset}`, 200);
      if (ext === 'css') {
        const urls = [...(await response.text()).matchAll(/url\(["']?([^"')]+\.woff2)["']?\)/g)];
        assert.ok(urls.length, `Missing fonts in ${asset}`);
        for (const [, url] of urls) {
          const font = await request(new URL(url, response.url).pathname, 200);
          assert.equal(font.headers.get('content-type'), 'font/woff2');
          await font.body.cancel();
        }
        continue;
      }
      const reader = response.body.getReader();
      assert.ok((await reader.read()).value?.length, `Empty ${asset}`);
      await reader.cancel();
    }
  }
  await request('/local/inbox', 401);
  await request('/guard.key', 404);
  await request('/server/main.js', 404);
  await request('/roadmap/prototype/sample.json', 404);
  await (await request('/arcade.js', 200)).body.cancel();
  await (await request('/tasks.schema.json', 200)).json();
  await checkCalendar();
  const oldCode = code('Library');
  const title = `Compose ${randomUUID()}`;
  await library(oldCode, 'command', { op: 'inbox.capture', commandId: 'smoke', input: { title } });

  // A restart alone would leave a database in the writable layer undetected.
  docker([...up, '--force-recreate', '--no-build']);
  await library(oldCode, 'query', { op: 'day.candidates' }, 401);
  const snapshot = await (await library(code('Roadmap'), 'query', { op: 'week.plan' })).json();
  assert.ok(snapshot.data.captures.some(item => item.title === title), 'Capture lost on recreation');

  if (process.argv[2] === '--export') {
    // Export the image, never a live container, writable layer or private volume.
    const id = docker([...compose, 'ps', '-q', 'bearing'], true).trim();
    const image = docker(['inspect', '--format', '{{.Image}}', id], true).trim();
    assert.match(image, /^sha256:[0-9a-f]{64}$/);
    docker(['image', 'save', '--output', join(process.env.RUNNER_TEMP, 'bearing.tar'), image]);
    appendFileSync(process.env.GITHUB_OUTPUT, `image=${image}\n`);
  }
} finally {
  docker([...compose, 'down', '--volumes', '--rmi', 'local']);
}
