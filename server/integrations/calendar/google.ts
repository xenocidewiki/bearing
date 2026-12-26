import { createHash, randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { readFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { join } from 'node:path';
import { privateEntry } from '../../database/home.ts';
import { localHost, validMetadata, type Bridge } from '../../api/transport.ts';

const scope = 'https://www.googleapis.com/auth/calendar.freebusy';
const consentMs = 5 * 60_000;
const requestMs = 20_000;
type Status = 'off' | 'waiting' | 'connected' | 'denied' | 'unconfigured';
type Client = { client_id: string; client_secret: string };
type Grant = { client: Client; access: string; refresh?: string; expires: number };

function credential(value: unknown): value is string {
  return typeof value === 'string' && /^[!-~]+$/.test(value);
}

function readClient(home: string): Client | undefined {
  const path = join(home, 'google.json');
  try {
    if (!privateEntry(path, 'file')) return;
    const { client_id, client_secret } = JSON.parse(readFileSync(path, 'utf8')).installed;
    if (credential(client_id) && credential(client_secret)) return { client_id, client_secret };
  } catch {
    // A missing, unsafe or malformed client file must not affect local work.
    return undefined;
  }
}

function callback(req: IncomingMessage, state: string, bridge?: Bridge) {
  // A real return from Google is a cross-site top-level navigation.
  if (
    req.method !== 'GET' ||
    !validMetadata(req) ||
    !localHost(req, bridge) ||
    req.headers['transfer-encoding'] !== undefined ||
    Number(req.headers['content-length'] ?? 0) !== 0 ||
    !req.url?.startsWith('/?') ||
    /#|%(?![a-f0-9]{2})/i.test(req.url)
  )
    return;
  const params = new URLSearchParams(req.url.slice(2));
  if (params.get('state') !== state || params.getAll('state').length !== 1) return;
  const codes = params.getAll('code');
  const errors = params.getAll('error');
  if (codes.length + errors.length !== 1 || !credential(codes[0] ?? errors[0])) return;
  return { code: codes[0], error: errors[0] };
}

function reply(res: ServerResponse, status: number, message: string) {
  res
    .writeHead(status, {
      'Cache-Control': 'no-store',
      'Content-Type': 'text/plain; charset=utf-8',
      'Content-Security-Policy': "default-src 'none'; frame-ancestors 'none'",
      'X-Frame-Options': 'DENY',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
      Connection: 'close',
    })
    .end(message);
}

export class GoogleSession {
  #home: string;
  #clock: () => number;
  #send: typeof fetch;
  #bridge?: Bridge;
  #status: Status = 'off';
  #controller = new AbortController();
  #grant?: Grant;
  #closed = false;
  #revoking?: Promise<boolean>;

  constructor(home: string, clock: () => number = Date.now, send: typeof fetch = fetch, bridge?: Bridge) {
    this.#home = home;
    this.#clock = clock;
    this.#send = send;
    this.#bridge = bridge;
  }

  get status(): Status {
    return this.#status;
  }

  #stop(status: 'off' | 'denied' = 'off') {
    this.#controller.abort();
    this.#grant = undefined;
    this.#status = status;
  }

  async begin(): Promise<string | undefined> {
    if (this.#closed || this.#grant || this.#revoking) return;
    this.#stop();
    const client = readClient(this.#home);
    if (!client) {
      this.#status = 'unconfigured';
      return;
    }
    this.#status = 'waiting';
    this.#controller = new AbortController();
    const { signal } = this.#controller;
    const state = randomBytes(32).toString('base64url');
    const verifier = randomBytes(32).toString('base64url');
    const expires = this.#clock() + consentMs;
    let redirect: string;
    const server = createServer(async (req, res) => {
      const result = server.listening && !signal.aborted && callback(req, state, this.#bridge);
      if (!result) return reply(res, 400, 'Invalid sign-in response.');
      // Consume the state before starting any asynchronous work.
      server.close();
      clearTimeout(timer);
      signal.removeEventListener('abort', cancel);
      if (this.#clock() >= expires) {
        this.#stop();
        return reply(res, 400, 'Sign-in expired. Return to Bearing.');
      }
      if (result.error) {
        this.#stop(['access_denied', 'admin_policy_enforced'].includes(result.error) ? 'denied' : 'off');
        return reply(res, 200, 'Calendar not connected. Return to Bearing.');
      }
      try {
        await this.#exchange(signal, client, {
          grant_type: 'authorization_code',
          code: result.code,
          redirect_uri: redirect,
          code_verifier: verifier,
        });
        signal.throwIfAborted();
        reply(res, 200, 'Calendar connected. You can close this tab.');
      } catch {
        if (!signal.aborted) this.#stop();
        reply(res, 502, 'Calendar not connected. Return to Bearing.');
      }
    });
    server.maxHeadersCount = 0;
    server.setTimeout(requestMs + 5000);
    const timer = setTimeout(() => this.#stop(), consentMs).unref();
    const cancel = () => {
      clearTimeout(timer);
      server.closeAllConnections();
    };
    signal.addEventListener('abort', cancel, { once: true });
    try {
      // Docker publishes one fixed callback on host loopback. Do not bind it
      // outside of this consent window; native consent gets an ephemeral port.
      server.listen({ host: this.#bridge?.address ?? '127.0.0.1', port: this.#bridge ? 47371 : 0, signal });
      await once(server, 'listening', { signal });
      const address = server.address();
      if (!address || typeof address === 'string') throw new Error('Missing callback address');
      redirect = `http://127.0.0.1:${address.port}/`;
      const params = new URLSearchParams({
        client_id: client.client_id,
        response_type: 'code',
        redirect_uri: redirect,
        scope,
        state,
        code_challenge: createHash('sha256').update(verifier).digest('base64url'),
        code_challenge_method: 'S256',
        access_type: 'offline',
        prompt: 'consent',
      });
      return `https://accounts.google.com/o/oauth2/v2/auth?${params}`;
    } catch {
      if (!signal.aborted) this.#stop();
      return undefined;
    }
  }

  async #post(signal: AbortSignal, url: string, body: URLSearchParams | string, bearer?: string) {
    const deadline = AbortSignal.any([signal, AbortSignal.timeout(requestMs)]);
    deadline.throwIfAborted();
    const response = await this.#send(url, {
      method: 'POST',
      body,
      headers: bearer ? { Authorization: `Bearer ${bearer}`, 'Content-Type': 'application/json' } : undefined,
      redirect: 'error',
      signal: deadline,
    });
    deadline.throwIfAborted();
    return response;
  }

  async #exchange(signal: AbortSignal, client: Client, fields: Record<string, string>) {
    const start = this.#clock();
    const form = new URLSearchParams({ ...client, ...fields });
    const response = await this.#post(signal, 'https://oauth2.googleapis.com/token', form);
    if (!response.ok) {
      signal.throwIfAborted();
      void response.body?.cancel();
      if ([400, 401, 403].includes(response.status)) this.#stop('denied');
      throw new Error('Google token exchange failed');
    }
    const data = await response.json();
    signal.throwIfAborted();
    if (data?.scope !== scope) {
      this.#stop('denied');
      throw new Error('Unexpected Calendar permissions');
    }
    if (
      data.token_type !== 'Bearer' ||
      !credential(data.access_token) ||
      (data.refresh_token !== undefined && !credential(data.refresh_token)) ||
      !Number.isSafeInteger(data.expires_in) ||
      data.expires_in <= 0
    )
      throw new Error('Invalid Google token response');
    const grant: Grant = {
      client,
      access: data.access_token,
      refresh: data.refresh_token ?? fields.refresh_token,
      expires: start + data.expires_in * 1000,
    };
    this.#grant = grant;
    this.#status = 'connected';
    return grant;
  }

  async #refresh(signal: AbortSignal, grant: Grant) {
    if (!grant.refresh) {
      this.#stop('denied');
      throw new Error('Calendar sign-in expired');
    }
    return this.#exchange(signal, grant.client, { grant_type: 'refresh_token', refresh_token: grant.refresh });
  }

  async freebusy(from: number, to: number): Promise<Response> {
    let grant = this.#grant;
    if (!grant) throw new Error('Calendar not connected');
    const { signal } = this.#controller;
    const url = 'https://www.googleapis.com/calendar/v3/freeBusy';
    const body = JSON.stringify({
      timeMin: new Date(from).toISOString(),
      timeMax: new Date(to).toISOString(),
      timeZone: 'UTC',
      items: [{ id: 'primary' }],
    });
    if (this.#clock() >= grant.expires) grant = await this.#refresh(signal, grant);
    let response = await this.#post(signal, url, body, grant.access);
    if (response.status === 401 && grant.refresh) {
      void response.body?.cancel();
      grant = await this.#refresh(signal, grant);
      response = await this.#post(signal, url, body, grant.access);
    }
    signal.throwIfAborted();
    if (response.status === 401) {
      // Forget the grant without aborting the response body the caller still owns.
      this.#grant = undefined;
      this.#status = 'denied';
    }
    return response;
  }

  async #revoke(token: string) {
    this.#controller = new AbortController();
    try {
      const response = await this.#post(
        this.#controller.signal,
        'https://oauth2.googleapis.com/revoke',
        new URLSearchParams({ token }),
      );
      void response.body?.cancel();
      return response.status === 200;
    } catch {
      return false;
    }
  }

  async disconnect(): Promise<boolean> {
    if (this.#revoking) return this.#revoking;
    const token = this.#grant?.refresh ?? this.#grant?.access;
    this.#stop();
    if (!token) return true;
    this.#revoking = this.#revoke(token);
    try {
      return await this.#revoking;
    } finally {
      this.#revoking = undefined;
    }
  }

  close(): void {
    this.#closed = true;
    this.#stop();
  }
}
