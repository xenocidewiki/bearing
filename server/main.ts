import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { unlinkSync, writeFileSync } from 'node:fs';
import type { Server } from 'node:http';
import { createConnection } from 'node:net';
import { privateEntry, privateHome } from './database/home.ts';
import { browserServer, senderServer } from './api/http.ts';
import { Store } from './database/store.ts';
import { calendarFeed } from './integrations/calendar/feed.ts';
import { GoogleSession } from './integrations/calendar/google.ts';
import { dockerBridge } from './api/transport.ts';

async function removeStaleSocket(path: string) {
  const before = privateEntry(path, 'socket');
  if (!before) return;
  const probe = createConnection(path);
  try {
    await once(probe, 'connect');
    throw new Error('Intake is already listening');
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ECONNREFUSED') throw error;
    const after = privateEntry(path, 'socket');
    if (after?.ino !== before.ino || after.dev !== before.dev) throw error;
    unlinkSync(path);
  } finally {
    probe.destroy();
  }
}

async function stop(server: Server) {
  if (!server.listening) return;
  const closed = once(server, 'close');
  server.close();
  server.closeAllConnections();
  await closed;
}

export async function start(
  options: { home?: string; port?: number; webCode?: string; clock?: () => number; docker?: boolean } = {},
) {
  const port = options.port ?? Number(process.env.PORT ?? '47372');
  if (!Number.isInteger(port) || port < 0 || port > 65535 || options.webCode === '')
    throw new Error('Invalid settings');
  const bridge = options.docker ? await dockerBridge() : undefined;
  const { path, socketPath } = privateHome(options.home);
  await removeStaleSocket(socketPath);
  const store = new Store(path, options.clock);
  const codes = {
    webCode: options.webCode ?? randomBytes(16).toString('base64url'),
    libraryCode: randomBytes(16).toString('base64url'),
    roadmapCode: randomBytes(16).toString('base64url'),
  };
  const sender = senderServer(store);
  const google = new GoogleSession(path, options.clock, fetch, bridge);
  const browser = browserServer(store, codes, calendarFeed(google, options.clock ?? Date.now), options.clock, bridge);
  let sweep: NodeJS.Timeout | undefined;
  async function close() {
    clearInterval(sweep);
    google.close();
    await Promise.all([stop(sender), stop(browser)]);
    store.close();
  }
  try {
    // Bind with the final permissions, even if killed before 'listening'.
    const mask = process.umask(0o177);
    try {
      sender.listen(socketPath);
    } finally {
      process.umask(mask);
    }
    await once(sender, 'listening');
    if (!privateEntry(socketPath, 'socket')) throw new Error('Missing intake socket');
    browser.listen(port, bridge ? '0.0.0.0' : '127.0.0.1');
    await once(browser, 'listening');
    const address = browser.address();
    if (!address || typeof address === 'string') throw new Error('Missing browser address');
    sweep = setInterval(() => {
      try {
        store.expire();
      } catch {
        // No stale offers can be served: each inbox read also expires them in its transaction.
        process.stderr.write('Intake cleanup unavailable. Check the local store.\n');
      }
    }, 15000).unref();
    return { url: `http://127.0.0.1:${address.port}`, socketPath, ...codes, close };
  } catch (error) {
    await close();
    throw error;
  }
}

if (import.meta.main) {
  try {
    const docker = process.argv[2] === '--docker';
    const app = await start({ docker });
    const quit = async () => {
      process.off('SIGINT', quit);
      process.off('SIGTERM', quit);
      await app.close();
    };
    process.once('SIGINT', quit);
    process.once('SIGTERM', quit);
    const display = `Bearing · ${app.url}\nLibrary code: ${app.libraryCode}\n` +
      `Roadmap · ${app.url}/roadmap\nRoadmap code: ${app.roadmapCode}\n` +
      `Inbox or Google Calendar\nWeb code: ${app.webCode}\n`;
    if (docker) {
      try {
        writeFileSync('/run/bearing/codes', display, { mode: 0o600, flag: 'wx' });
        process.stdout.write(`Bearing · ${app.url} · private codes in /run/bearing/codes\n`);
      } catch (error) {
        await quit();
        throw error;
      }
    } else {
      process.stdout.write(display + 'Keep this window open. Ctrl+C to quit.\n');
    }
  } catch {
    process.stderr.write(
      'Could not start Bearing. Check the private directory, socket, store, port and Docker bridge if applicable.\n',
    );
    process.exitCode = 1;
  }
}
