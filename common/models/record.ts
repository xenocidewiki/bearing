export interface SourceRecord {
  externalId: string;
  version: number;
  lifecycle: 'open' | 'completed' | 'deleted';
  title?: string;
  description?: string;
  link?: string;
  scheduledDate?: string;
  deadline?: string;
  dueAt?: string;
  importance?: 'high' | 'normal' | 'low';
  estimateMinutes?: number;
  context?: string;
  order?: number;
}

export interface Suggestion {
  externalId: string;
  version: number;
  intent: 'suggest' | 'start';
  issuedAt: string;
  action?: string;
}

// A dedicated sender owns one monotonic foreground-pickup stream. No case,
// actor, free text or provider credentials belong in this channel.
export interface Pickup {
  version: number;
  event: 'self-claim' | 'withdrawn';
  issuedAt: string;
}
export interface PickupFeed {
  now: number;
  offers: { id: string; expires: number }[];
}
export const pickupLifetime = 15 * 60_000;
export interface Envelope {
  id: string;
  source: string;
  received: string;
  record: SourceRecord;
  /** Most recent terminal revision before this open snapshot, even if a poll missed it. */
  closedVersion?: number;
  proposal?: Suggestion;
}
