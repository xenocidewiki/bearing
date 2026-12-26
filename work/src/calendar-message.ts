import type { Busy } from './availability.ts';

// Only the local page sees this response. No provider tokens, calendar IDs or raw errors.
export interface CalendarReply {
  status: 'off' | 'waiting' | 'connected' | 'denied' | 'unconfigured' | 'blocked' | 'retry' | 'invalid';
  slot?: string;
  url?: string;
  busy?: Busy[];
  checked?: number;
  next?: number;
  revoked?: boolean;
}
