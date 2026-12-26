import { timingSafeEqual } from 'node:crypto';
import { readFileSync, realpathSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { fileURLToPath } from 'node:url';
import type { Store, Receipt } from './store.ts';
import type { calendarFeed } from './calendar.ts';
import { DecisionError } from '../personal/model.ts';
import { libraryRequest, RecordConflict } from './library.ts';
import { localHost, validMetadata, type Bridge } from './transport.ts';

const status: Record<Receipt['code'], number> = {
  recorded: 200,
  received: 202,
  malformed: 400,
  unauthorized: 401,
  forbidden: 403,
  stale_version: 409,
  version_conflict: 409,
  source_full: 409,
  record_required: 409,
  record_closed: 409,
  proposal_conflict: 409,
  outside_window: 409,
  invalid_record: 422,
  rate_limited: 429,
};

function reply(res: ServerResponse, http: number, code: string, error?: DecisionError) {
  if (http === 503) res.setHeader('Retry-After', '2');
  const ids = error instanceof RecordConflict ? error.ids : undefined;
  res.writeHead(http, { 'Content-Type': 'application/json' }).end(JSON.stringify({ code, message: error?.message, ids }));
}

const jsonType = /^application\/json(?:\s*;\s*charset\s*=\s*(?:utf-8|"utf-8"))?$/i;

function readBody(req: IncomingMessage, res: ServerResponse, limit: number, accept: (bytes: Buffer) => void) {
  // Drain oversize bodies without retaining them. Closing an AF_UNIX connection
  // while its peer is still writing can lose the 413 behind a broken pipe.
  const parts: Buffer[] = [];
  let size = 0;
  req.on('data', (part: Buffer) => {
    size += part.length;
    if (size <= limit) parts.push(part);
  });
  req.on('end', () => {
    if (size > limit) return reply(res, 413, 'too_large');
    if (req.rawTrailers.length) return reply(res, 400, 'malformed');
    accept(parts.length === 1 ? parts[0] : Buffer.concat(parts, size));
  });
}

const denied = "frame-ancestors 'none'";
const appPolicy = "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src blob:; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; frame-src 'self'; object-src 'none'; base-uri 'none'; form-action 'none'; ";

function noFraming(res: ServerResponse) {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Content-Security-Policy', denied);
}

function localServer(handle: (req: IncomingMessage, res: ServerResponse) => void) {
  const server = createServer(
    { maxHeaderSize: 8192, requestTimeout: 10000, headersTimeout: 5000 },
    (req, res) => {
      noFraming(res);
      res.setHeader('X-Content-Type-Options', 'nosniff');
      res.setHeader('Referrer-Policy', 'no-referrer');
      res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
      if (!validMetadata(req)) {
        reply(res, 400, 'malformed');
        return;
      }
      handle(req, res);
    },
  );
  server.setTimeout(10000);
  server.maxHeadersCount = 0; // Never let header truncation hide duplicates or an Origin.
  function rejectExpectation(_: IncomingMessage, res: ServerResponse) {
    noFraming(res);
    reply(res, 400, 'malformed');
  }
  server.on('checkContinue', rejectExpectation);
  server.on('checkExpectation', rejectExpectation);
  server.on('clientError', (_, stream) => {
    if (stream.writable && !stream.writableEnded) {
      stream.end(
        'HTTP/1.1 400 Bad Request\r\nConnection: close\r\nCache-Control: no-store\r\nX-Frame-Options: DENY\r\n' +
        `Content-Security-Policy: ${denied}\r\nContent-Type: application/json\r\n\r\n{"code":"malformed"}`,
      );
    } else stream.destroy();
  });
  return server;
}

export function senderServer(store: Store) {
  return localServer((req, res) => {
    const path = /^\/v1\/sources\/(src_[a-f0-9]{32})\/(records|proposals|pickups)$/.exec(req.url ?? '');
    const headers = req.headers;
    if (
      !path ||
      req.method !== 'POST' ||
      headers.host !== 'bearing.invalid' ||
      headers.origin !== undefined ||
      headers.cookie !== undefined ||
      headers.authorization !== undefined ||
      headers['sec-fetch-site'] !== undefined ||
      (headers['transfer-encoding'] !== undefined && headers['transfer-encoding'].toLowerCase() !== 'chunked')
    ) {
      return reply(res, 400, 'malformed');
    }
    if (headers['content-encoding'] !== undefined || !jsonType.test(headers['content-type'] ?? '')) {
      return reply(res, 415, 'unsupported_media');
    }
    const key = headers['x-bearing-key'];
    if (typeof key !== 'string' || !/^[A-Za-z0-9_-]{43}$/.test(key)) {
      res.setHeader('WWW-Authenticate', 'BearingKey realm="local"');
      return reply(res, 401, 'unauthorized');
    }
    readBody(req, res, 8192, (bytes) => {
      let receipt: Receipt;
      try {
        receipt = store.submit(path[1], key, path[2] === 'records' ? 'records' : path[2] === 'pickups' ? 'pickups' : 'proposals', bytes);
      } catch {
        return reply(res, 503, 'unavailable');
      }
      if (receipt.code === 'unauthorized') res.setHeader('WWW-Authenticate', 'BearingKey realm="local"');
      if (receipt.code === 'rate_limited') res.setHeader('Retry-After', receipt.retry);
      reply(res, status[receipt.code], receipt.code);
    });
  });
}

const assets: Record<string, string> = {
  '/boards.html': 'text/html; charset=utf-8',
  '/bearing.js': 'text/javascript; charset=utf-8',
  '/arcade.js': 'text/javascript; charset=utf-8',
  '/bearing.css': 'text/css; charset=utf-8',
  '/fonts/geist.woff2': 'font/woff2',
  '/roadmap': 'text/html; charset=utf-8',
  '/build/roadmap.js': 'text/javascript; charset=utf-8',
  '/build/roadmap.css': 'text/css; charset=utf-8',
  '/build/geist-latin-wght-normal-T72VVCUW.woff2': 'font/woff2',
  '/build/jetbrains-mono-VBS632QH.woff2': 'font/woff2',
  '/tasks.schema.json': 'application/schema+json; charset=utf-8',
  '/fonts/pixelify-sans.woff2': 'font/woff2',
  '/fonts/jetbrains-mono.woff2': 'font/woff2',
};

export function browserServer(
  store: Store,
  codes: { webCode: string; libraryCode: string; roadmapCode: string },
  calendar: ReturnType<typeof calendarFeed>,
  clock = Date.now,
  bridge?: Bridge,
) {
  const expected = Buffer.from(`Bearer ${codes.webCode}`);
  const bearing = Buffer.from(`Bearer ${codes.libraryCode}`);
  const roadmap = Buffer.from(`Bearer ${codes.roadmapCode}`);
  const idleLimit = 30 * 60000;
  const initial = clock() + idleLimit;
  const expires = { inbox: initial, calendar: initial, pickups: initial, bearing: initial, roadmap: initial };
  return localServer((req, res) => {
    const host = localHost(req, bridge);
    const { origin, authorization } = req.headers;
    if (
      !host ||
      (origin !== undefined && origin !== `http://${host}`) ||
      (req.headers['sec-fetch-site'] !== undefined &&
        !['same-origin', 'none'].includes(String(req.headers['sec-fetch-site'])))
    ) {
      return reply(res, 403, 'forbidden');
    }
    const paired = req.url === '/paired-bearing' || req.url === '/paired-roadmap';
    const route = req.url === '/' || req.url === '/paired-bearing' ? '/boards.html'
      : req.url === '/paired-roadmap' ? '/roadmap' : req.url!;
    const api = /^\/local\/library\/v1\/(query|command)$/.exec(route)?.[1];
    if (api) {
      const headers = req.headers;
      if (
        origin !== `http://${host}` ||
        (headers['sec-fetch-site'] !== undefined && headers['sec-fetch-site'] !== 'same-origin')
      ) return reply(res, 403, 'forbidden');
      if (
        req.method !== 'POST' || headers.cookie !== undefined || headers['x-bearing-key'] !== undefined ||
        (headers['transfer-encoding'] !== undefined && headers['transfer-encoding'].toLowerCase() !== 'chunked')
      ) return reply(res, 400, 'malformed');
      if (headers['content-encoding'] !== undefined || !jsonType.test(headers['content-type'] ?? ''))
        return reply(res, 415, 'unsupported_media');

      const provided = Buffer.from(authorization ?? '');
      const client = provided.length === bearing.length && timingSafeEqual(bearing, provided) ? 'bearing'
        : provided.length === roadmap.length && timingSafeEqual(roadmap, provided) ? 'roadmap' : undefined;
      if (!client || clock() >= expires[client]) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="library"');
        return reply(res, 401, 'unauthorized');
      }
      return readBody(req, res, api === 'query' ? 1024 : 32768, (bytes) => {
        const now = clock();
        if (now >= expires[client]) {
          res.setHeader('WWW-Authenticate', 'Bearer realm="library"');
          return reply(res, 401, 'unauthorized');
        }
        try {
          const data = store.library(libraryRequest(client, api === 'query' ? 'query' : 'command', bytes));
          expires[client] = now + idleLimit;
          if (!data) res.writeHead(204).end();
          else res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(data));
        } catch (error) {
          if (!(error instanceof DecisionError)) return reply(res, 503, 'unavailable');
          const code = error.status === 409 ? 'conflict' : error.status === 403 ? 'forbidden'
            : error.status === 400 ? 'malformed' : 'invalid_request';
          reply(res, error.status, code, error);
        }
      });
    }
    const action = /^\/local\/calendar\/(connect|status|busy|cancel|disconnect)$/.exec(route)?.[1];
    const pickup = route === '/local/pickups';
    if (
      req.method !== (action || pickup ? 'POST' : 'GET') ||
      req.headers['transfer-encoding'] ||
      Number(req.headers['content-length'] ?? 0) !== 0
    ) {
      return reply(res, 400, 'malformed');
    }
    if (action || pickup || route === '/local/inbox') {
      if ((action || pickup) && origin !== `http://${host}`) return reply(res, 403, 'forbidden');
      if (pickup && (req.headers.cookie !== undefined || req.headers['x-bearing-key'] !== undefined))
        return reply(res, 400, 'malformed');
      const provided = Buffer.from(authorization ?? '');
      const now = clock();
      const channel = action ? 'calendar' : pickup ? 'pickups' : 'inbox';
      if (
        now >= expires[channel] ||
        provided.length !== expected.length ||
        !timingSafeEqual(expected, provided)
      ) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="local"');
        return reply(res, 401, 'unauthorized');
      }
      expires[channel] = now + idleLimit;
      if (pickup) {
        const ticket = req.headersDistinct['x-bearing-pickup']?.[0];
        if (ticket !== undefined && !/^[a-f0-9-]{36}$/.test(ticket)) return reply(res, 400, 'malformed');
        try {
          const feed = store.pickups(ticket);
          if (!feed) return reply(res, 409, 'unavailable');
          res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(feed));
        } catch {
          reply(res, 503, 'unavailable');
        }
        return;
      }
      if (action) {
        // A busy request may include two 20s token exchanges and one 401 replay.
        res.setTimeout(action === 'busy' ? 85000 : 25000);
        const slot = req.headersDistinct['x-bearing-calendar']?.[0];
        const range = req.headersDistinct['x-bearing-window']?.[0];
        void calendar(action, slot, range).then(
          (result) => res.writeHead(200, { 'Content-Type': 'application/json' }).end(JSON.stringify(result)),
          () => reply(res, 503, 'unavailable'),
        );
        return;
      }
      let data: string | undefined;
      try {
        const { etag, items } = store.inbox(req.headers['if-none-match']);
        if (items) data = JSON.stringify({ items });
        res.setHeader('ETag', etag);
      } catch {
        return reply(res, 503, 'unavailable');
      }
      if (data === undefined) res.writeHead(304).end();
      else res.writeHead(200, { 'Content-Type': 'application/json' }).end(data);
      return;
    }
    if (!Object.hasOwn(assets, route)) return reply(res, 404, 'not_found');
    const path = route === '/roadmap' ? '/preview/index.html'
      : route.startsWith('/build/') ? '/preview' + route : route;
    const file = fileURLToPath(new URL('../..' + path, import.meta.url));
    try {
      if (realpathSync.native(file) !== file) return reply(res, 404, 'not_found');
      const bytes = readFileSync(file);
      if (paired) res.setHeader('X-Frame-Options', 'SAMEORIGIN');
      res.setHeader('Content-Security-Policy', appPolicy + (paired ? "frame-ancestors 'self'" : denied));
      res.writeHead(200, { 'Content-Type': assets[route] }).end(bytes);
    } catch {
      reply(res, 404, 'not_found');
    }
  });
}
