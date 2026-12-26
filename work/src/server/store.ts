import { createHash, createHmac, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { pickupLifetime, type Envelope, type Pickup, type PickupFeed, type SourceRecord, type Suggestion } from '../record.ts';
import { privateEntry, privateHome } from './home.ts';
import { executeLibrary, initializeLibrary, type LibraryRequest } from './library.ts';
import { parse, plain, validHost, type Operation } from './validate.ts';

const schema = `
  CREATE TABLE state (fingerprint TEXT NOT NULL, revision TEXT NOT NULL) STRICT;
  CREATE TABLE sources (
    id TEXT PRIMARY KEY, label TEXT NOT NULL, host TEXT, verifier BLOB,
    proposals INTEGER NOT NULL, expires INTEGER
  ) STRICT;
  CREATE TABLE records (
    source TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE, external TEXT NOT NULL,
    id TEXT NOT NULL, received TEXT NOT NULL, version INTEGER NOT NULL, lifecycle TEXT NOT NULL,
    snapshot TEXT NOT NULL, digest TEXT NOT NULL, proposal TEXT, offer_digest TEXT, until INTEGER,
    closed_version INTEGER,
    PRIMARY KEY (source, external)
  ) STRICT;
  CREATE INDEX pending ON records(until) WHERE until IS NOT NULL;
  CREATE TABLE hits (
    source TEXT NOT NULL REFERENCES sources(id) ON DELETE CASCADE, operation TEXT NOT NULL, at INTEGER NOT NULL
  ) STRICT;
  CREATE INDEX recent ON hits(source, operation, at);
`;

export type Receipt =
  | {
      code:
        | 'unauthorized'
        | 'forbidden'
        | 'malformed'
        | 'invalid_record'
        | 'stale_version'
        | 'version_conflict'
        | 'source_full'
        | 'recorded'
        | 'record_required'
        | 'record_closed'
        | 'proposal_conflict'
        | 'outside_window'
        | 'received';
    }
  | { code: 'rate_limited'; retry: number };

type Grant = {
  id: string;
  verifier: Uint8Array;
  proposals: number;
  pickups: number;
  host: string | null;
  expires: number | null;
};
type Guard = { id: string; version: number; lifecycle: string; digest: string; offer_digest: string | null };
type Permission = { proposals?: boolean; expires?: number };

export class Store {
  private readonly db: DatabaseSync;
  private readonly secret: Buffer;
  private readonly clock: () => number;

  constructor(home?: string, clock = Date.now) {
    this.clock = clock;
    const { path } = privateHome(home);
    const key = join(path, 'guard.key');
    const file = join(path, 'intake.sqlite');
    const fresh = !privateEntry(file, 'file');
    if (fresh === !!privateEntry(key, 'file')) throw new Error('Incomplete store');
    for (const suffix of ['-journal', '-wal', '-shm']) {
      if (privateEntry(file + suffix, 'file') && fresh) throw new Error('Missing database');
    }
    if (fresh) {
      writeFileSync(key, randomBytes(32), { mode: 0o600, flag: 'wx' });
      writeFileSync(file, '', { mode: 0o600, flag: 'wx' });
    }
    this.secret = readFileSync(key);
    if (this.secret.length !== 32) throw new Error('Invalid guard key');
    const fingerprint = createHash('sha256').update(this.secret).digest('hex');
    this.db = new DatabaseSync(file);
    try {
      this.db.exec(
        'PRAGMA busy_timeout = 1000; PRAGMA foreign_keys = ON; PRAGMA secure_delete = ON; PRAGMA synchronous = FULL;',
      );
      this.transaction(() => {
        if (fresh) {
          this.db.exec(schema);
          this.db.prepare('INSERT INTO state VALUES (?, ?)').run(fingerprint, randomUUID());
        }
        if (this.db.prepare('SELECT fingerprint FROM state').get()?.fingerprint !== fingerprint)
          throw new Error('Mismatched guard key');
        const now = this.clock();
        this.db.exec(`CREATE TABLE IF NOT EXISTS pickup_sources (
          source TEXT PRIMARY KEY REFERENCES sources(id) ON DELETE CASCADE,
          version INTEGER NOT NULL DEFAULT 0, digest TEXT, ticket TEXT UNIQUE, until INTEGER
        ) STRICT`);
        initializeLibrary(this.db, now);
        this.expireAt(now);
      });
    } catch (error) {
      this.close();
      throw error;
    }
  }

  close() {
    this.secret.fill(0);
    this.db.close();
  }

  private transaction<T>(work: () => T): T {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      const result = work();
      this.db.exec('COMMIT');
      return result;
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private changed() {
    this.db.prepare('UPDATE state SET revision = ?').run(randomUUID());
  }

  private expireAt(now: number) {
    const result = this.db
      .prepare('UPDATE records SET proposal = NULL, until = NULL WHERE until <= ?')
      .run(now);
    if (result.changes) this.changed();
    this.db
      .prepare('UPDATE sources SET verifier = NULL, proposals = 0 WHERE verifier IS NOT NULL AND expires <= ?')
      .run(now);
    this.db.prepare(`UPDATE pickup_sources SET ticket = NULL, until = NULL WHERE ticket IS NOT NULL AND
      (until <= ? OR source IN (SELECT id FROM sources WHERE verifier IS NULL))`).run(now);
  }

  expire() {
    this.transaction(() => this.expireAt(this.clock()));
  }

  pair(label: string, options: Permission & { host?: string; pickups?: boolean } = {}) {
    if (!plain(label, 120) || (options.host !== undefined && !validHost(options.host)) ||
        (options.pickups && (options.proposals || options.host !== undefined))) throw new Error('Invalid source');
    return this.issue('src_' + randomBytes(16).toString('hex'), options,
      { label, host: options.host ?? null, pickups: options.pickups });
  }

  rotate(sourceId: string, options: Permission = {}) {
    return this.issue(sourceId, options);
  }

  private issue(sourceId: string, options: Permission, pairing?: { label: string; host: string | null; pickups?: boolean }) {
    return this.transaction(() => {
      if (
        options.expires !== undefined &&
        (!Number.isSafeInteger(options.expires) || options.expires <= this.clock())
      ) {
        throw new Error('Invalid expiry');
      }
      if (pairing) {
        this.db
          .prepare('INSERT INTO sources (id, label, host, proposals) VALUES (?, ?, ?, 0)')
          .run(sourceId, pairing.label, pairing.host);
        if (pairing.pickups) this.db.prepare('INSERT INTO pickup_sources (source) VALUES (?)').run(sourceId);
      } else {
        if (options.proposals && this.db.prepare('SELECT 1 FROM pickup_sources WHERE source = ?').get(sourceId))
          throw new Error('Pickup-only sender');
        this.cancelOffers(sourceId);
      }
      const key = randomBytes(32).toString('base64url');
      const verifier = createHash('sha256').update(key).digest();
      const result = this.db
        .prepare('UPDATE sources SET verifier = ?, proposals = ?, expires = ? WHERE id = ?')
        .run(verifier, Number(options.proposals ?? false), options.expires ?? null, sourceId);
      if (!result.changes) throw new Error('Unknown source');
      return { sourceId, key };
    });
  }

  private cancelOffers(sourceId: string) {
    this.db.prepare('UPDATE pickup_sources SET ticket = NULL, until = NULL WHERE source = ?').run(sourceId);
    const result = this.db
      .prepare('UPDATE records SET proposal = NULL, until = NULL WHERE source = ? AND proposal IS NOT NULL')
      .run(sourceId);
    if (result.changes) this.changed();
  }

  withdraw(sourceId: string, command: 'disable-proposals' | 'revoke' | 'purge') {
    this.transaction(() => {
      const update = command === 'disable-proposals' ? 'proposals = 0' : 'proposals = 0, verifier = NULL';
      if (!this.db.prepare(`UPDATE sources SET ${update} WHERE id = ?`).run(sourceId).changes)
        throw new Error('Unknown source');
      if (command === 'purge') {
        this.db.prepare('DELETE FROM sources WHERE id = ?').run(sourceId);
        this.changed();
      } else this.cancelOffers(sourceId);
    });
  }

  list() {
    return this.db
      .prepare(
        `SELECT id AS sourceId, label, host, verifier IS NOT NULL AS enabled, proposals, expires,
        EXISTS(SELECT 1 FROM pickup_sources WHERE source = id) AS pickups
      FROM sources ORDER BY rowid`,
      )
      .all();
  }

  submit(source: string, key: string, operation: Operation, bytes: Uint8Array): Receipt {
    const verifier = createHash('sha256').update(key).digest();
    return this.transaction((): Receipt => {
      const now = this.clock();
      this.expireAt(now);
      let grant: Grant | undefined;
      const grants = this.db.prepare(
        `SELECT id, verifier, proposals, host, expires, EXISTS(SELECT 1 FROM pickup_sources WHERE source = id) AS pickups
         FROM sources WHERE verifier IS NOT NULL`,
      );
      for (const candidate of grants.iterate()) {
        if (timingSafeEqual(verifier, candidate.verifier as Uint8Array)) grant = candidate as Grant;
      }
      if (!grant) return { code: 'unauthorized' };
      if (source !== grant.id || (operation === 'proposals' && !grant.proposals) ||
          (operation === 'pickups') !== !!grant.pickups) return { code: 'forbidden' };

      this.db
        .prepare('DELETE FROM hits WHERE source = ? AND operation = ? AND at <= ?')
        .run(source, operation, now - 60000);
      const rate = this.db
        .prepare('SELECT COUNT(*) AS total, MIN(at) AS oldest FROM hits WHERE source = ? AND operation = ?')
        .get(source, operation) as { total: number; oldest: number };
      if (rate.total >= (operation === 'proposals' ? 6 : 60)) {
        return { code: 'rate_limited', retry: Math.ceil((rate.oldest + 60000 - now) / 1000) };
      }
      this.db.prepare('INSERT INTO hits VALUES (?, ?, ?)').run(source, operation, now);
      const body = parse(operation, bytes, grant.host);
      if (typeof body === 'string') return { code: body };
      // All three wire schemas are flat. Sort once for replay comparison.
      const canonical = JSON.stringify(body, Object.keys(body).sort());
      const digest = createHmac('sha256', this.secret).update(source).update(canonical).digest('hex');
      if ('event' in body) return this.pickup(source, body, digest, now);
      const { externalId, version } = body;
      const current = this.db
        .prepare(
          `SELECT id, version, lifecycle, digest, offer_digest FROM records
        WHERE source = ? AND external = ?`,
        )
        .get(source, externalId) as Guard | undefined;
      if (current && version < current.version) return { code: 'stale_version' };
      if ('lifecycle' in body) return this.record(source, body, current, canonical, digest, now);
      if (!current || version > current.version) return { code: 'record_required' };
      if (current.lifecycle !== 'open') return { code: 'record_closed' };
      if (current.offer_digest)
        return { code: current.offer_digest === digest ? 'received' : 'proposal_conflict' };
      const issued = Date.parse(body.issuedAt);
      if (issued > now || now >= issued + 900000) return { code: 'outside_window' };
      const until = Math.min(issued + 900000, grant.expires ?? Infinity);
      this.db
        .prepare(
          'UPDATE records SET proposal = ?, offer_digest = ?, until = ? WHERE source = ? AND external = ?',
        )
        .run(canonical, digest, until, source, externalId);
      this.changed();
      return { code: 'received' };
    });
  }

  // Keep the newest version guard, not a log of cases or acceptance. The
  // opaque ticket is spent by either user choice, never revealed to senders.
  private pickup(source: string, body: Pickup, digest: string, now: number): Receipt {
    const current = this.db.prepare('SELECT version, digest FROM pickup_sources WHERE source = ?').get(source)!;
    if (body.version < Number(current.version)) return {code:'stale_version'};
    if (body.version === current.version)
      return {code: current.digest === digest ? 'received' : 'version_conflict'};
    const issued = Date.parse(body.issuedAt);
    if (issued > now || now >= issued + pickupLifetime) return {code:'outside_window'};
    const active = body.event === 'self-claim';
    this.db.prepare('UPDATE pickup_sources SET version = ?, digest = ?, ticket = ?, until = ? WHERE source = ?')
      .run(body.version, digest, active ? randomUUID() : null, active ? issued + pickupLifetime : null, source);
    return {code:'received'};
  }

  pickups(consume?: string): PickupFeed | undefined {
    return this.transaction(() => {
      const now = this.clock();
      this.expireAt(now);
      if (consume && !this.db.prepare(`UPDATE pickup_sources SET ticket = NULL, until = NULL
          WHERE ticket = ? AND until <= ?`).run(consume, now + pickupLifetime).changes) return;
      const offers = this.db.prepare(`SELECT ticket AS id, until AS expires FROM pickup_sources
        WHERE ticket IS NOT NULL AND until <= ? ORDER BY until DESC`).all(now + pickupLifetime);
      return { now, offers: offers as PickupFeed['offers'] };
    });
  }

  private record(
    source: string,
    body: SourceRecord,
    current: Guard | undefined,
    snapshot: string,
    digest: string,
    now: number,
  ): Receipt {
    if (body.version === current?.version)
      return { code: current.digest === digest ? 'recorded' : 'version_conflict' };
    if (!current && this.db.prepare('SELECT 1 FROM records WHERE source = ? LIMIT 1 OFFSET 9999').get(source)) {
      return { code: 'source_full' };
    }
    this.db
      .prepare(
        `INSERT INTO records (source, external, id, received, version, lifecycle, snapshot, digest)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?) ON CONFLICT(source, external) DO UPDATE SET
      closed_version = CASE WHEN records.lifecycle != 'open' THEN records.version ELSE records.closed_version END,
      received = excluded.received, version = excluded.version, lifecycle = excluded.lifecycle,
      snapshot = excluded.snapshot, digest = excluded.digest, proposal = NULL, offer_digest = NULL, until = NULL`,
      )
      .run(
        source,
        body.externalId,
        current?.id ?? randomUUID(),
        new Date(now).toISOString(),
        body.version,
        body.lifecycle,
        snapshot,
        digest,
      );
    this.changed();
    return { code: 'recorded' };
  }

  private sourceRevision(now: number) {
    this.expireAt(now);
    return this.db.prepare('SELECT revision FROM state').get()!.revision as string;
  }

  private envelopes() {
    const items: Envelope[] = [];
    const rows = this.db
      .prepare(`SELECT r.id, s.label, r.received, r.snapshot, r.proposal, r.closed_version FROM records r
        JOIN sources s ON s.id = r.source ORDER BY r.received DESC, r.rowid DESC`);
    for (const row of rows.iterate()) {
      const item: Envelope = {
        id: row.id as string,
        source: row.label as string,
        received: row.received as string,
        record: JSON.parse(row.snapshot as string) as SourceRecord,
      };
      if (row.closed_version && item.record.lifecycle === 'open')
        item.closedVersion = row.closed_version as number;
      if (row.proposal) item.proposal = JSON.parse(row.proposal as string) as Suggestion;
      items.push(item);
    }
    return items;
  }

  inbox(previous?: string): { etag: string; items?: Envelope[] } {
    return this.transaction(() => {
      const etag = `"${this.sourceRevision(this.clock())}"`;
      return previous === etag ? { etag } : { etag, items: this.envelopes() };
    });
  }

  library(request: LibraryRequest) {
    return this.transaction(() => {
      const now = this.clock();
      return executeLibrary(this.db, this.secret, request, now, this.sourceRevision(now), () => this.envelopes());
    });
  }
}
