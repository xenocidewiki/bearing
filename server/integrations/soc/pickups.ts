import { randomUUID } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { pickupLifetime, type Pickup, type PickupFeed } from '../../../common/models/record.ts';
import type { Receipt } from '../../api/receipt.ts';

// The caller authenticates the source, expires stale offers and owns the
// transaction. Keep a version guard, never a log of cases or acceptance.
export function recordPickup(db: DatabaseSync, source: string, body: Pickup, digest: string, now: number): Receipt {
  const current = db.prepare('SELECT version, digest FROM pickup_sources WHERE source = ?').get(source)!;
  if (body.version < Number(current.version)) return { code: 'stale_version' };
  if (body.version === current.version)
    return { code: current.digest === digest ? 'received' : 'version_conflict' };
  const issued = Date.parse(body.issuedAt);
  if (issued > now || now >= issued + pickupLifetime) return { code: 'outside_window' };
  const active = body.event === 'self-claim';
  db.prepare('UPDATE pickup_sources SET version = ?, digest = ?, ticket = ?, until = ? WHERE source = ?')
    .run(body.version, digest, active ? randomUUID() : null, active ? issued + pickupLifetime : null, source);
  return { code: 'received' };
}

// Either user choice spends the opaque ticket, which is never revealed to senders.
export function pickupFeed(db: DatabaseSync, now: number, consume?: string): PickupFeed | undefined {
  if (consume && !db.prepare(`UPDATE pickup_sources SET ticket = NULL, until = NULL
      WHERE ticket = ? AND until <= ?`).run(consume, now + pickupLifetime).changes) return;
  const offers = db.prepare(`SELECT ticket AS id, until AS expires FROM pickup_sources
    WHERE ticket IS NOT NULL AND until <= ? ORDER BY until DESC`).all(now + pickupLifetime);
  return { now, offers: offers as PickupFeed['offers'] };
}
