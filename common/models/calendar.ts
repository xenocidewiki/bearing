export interface Busy {
  start: number;
  end: number;
}

// Date.parse normalizes some impossible dates (e.g. February 30).
export function midnight(day: string): number {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return NaN;
  const date = new Date(day);
  return Number.isFinite(date.getTime()) && date.toISOString().startsWith(day) ? date.getTime() : NaN;
}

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
