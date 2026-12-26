import { randomUUID } from 'node:crypto';
import { googleBusy } from './freebusy.ts';
import type { CalendarReply } from '../../../common/models/calendar.ts';
import type { GoogleSession } from './google.ts';

type Session = Pick<GoogleSession, 'status' | 'begin' | 'freebusy' | 'disconnect'>;
const minute = 60000;

function cooldown(response: Response, now: number) {
  const value = response.headers.get('Retry-After');
  if (!value) return 0;
  if (/^\d+$/.test(value)) return now + Number(value) * 1000;
  return Date.parse(value) || 0;
}

// A browser must explicitly opt into each login. A tab for an earlier account
// can't resume against a later grant, even with a still-valid local web code.
export function calendarFeed(google: Session, clock: () => number) {
  let slot = '',
    next = 0,
    failures = 0,
    blocked = false;
  let starting: Promise<CalendarReply> | undefined;
  let flight: { from: number; to: number; task: Promise<CalendarReply> } | undefined;

  async function start(): Promise<CalendarReply> {
    if (google.status === 'connected') return { status: 'connected', slot };
    const own = (slot = randomUUID());
    next = failures = 0;
    flight = undefined;
    blocked = false;
    const url = await google.begin();
    if (slot !== own) return { status: 'off' };
    return { status: google.status, slot, url };
  }

  async function query(own: string, from: number, to: number): Promise<CalendarReply> {
    let retryAfter = 0;
    try {
      const response = await google.freebusy(from, to);
      retryAfter = cooldown(response, clock());
      const result = await response.json().catch(() => undefined);
      if (own !== slot || google.status !== 'connected') return { status: 'off' };
      if (response.ok) {
        const busy = googleBusy(result, from, to);
        if (busy) {
          failures = 0;
          return { status: 'connected', busy, checked: clock() };
        }
      } else if (response.status >= 400 && response.status < 500 && ![408, 429].includes(response.status)) {
        const quota =
          response.status === 403 &&
          (retryAfter ||
            result?.error?.errors?.some((error: { reason?: string }) =>
              /^(?:rateLimitExceeded|userRateLimitExceeded|quotaExceeded)$/.test(error.reason ?? ''),
            ));
        if (!quota) {
          blocked = true;
          return { status: 'blocked' };
        }
      }
    } catch {
      // Network and token failures are distinguished by the session's grant state.
    }
    if (own !== slot || google.status !== 'connected') return { status: 'off' };
    const delay = Math.min(15 * minute, (15000 + Math.random() * 3000) * 2 ** Math.min(failures++, 6));
    next = Math.max(clock() + Math.ceil(delay), retryAfter);
    return { status: 'retry', next };
  }

  return async function command(action: string, session?: string, range?: string): Promise<CalendarReply> {
    if (action === 'connect') {
      return (starting ??= start().finally(() => {
        starting = undefined;
      }));
    }
    if (!slot || slot !== session) return { status: 'off' };
    if (action === 'cancel') {
      // Consent may have completed since the page last checked. Never revoke
      // a granted account without the separate project-wide confirmation.
      if (google.status === 'connected') return { status: 'connected' };
      slot = '';
      await google.disconnect();
      return { status: 'off' };
    }
    if (action === 'disconnect') {
      slot = '';
      flight = undefined;
      blocked = false;
      next = failures = 0;
      return { status: 'off', revoked: await google.disconnect() };
    }
    if (action === 'status' || google.status !== 'connected') return { status: google.status };
    if (blocked) return { status: 'blocked' };
    const times = /^(\d{13}),(\d{13})$/.exec(range ?? '');
    const now = clock(),
      from = Number(times?.[1]),
      to = Number(times?.[2]);
    // One workday with at most one workday of setup on either side. No arbitrary history reads.
    if (
      !(from <= now && now < to && to - from <= 3 * 1440 * minute && from % minute === 0 && to % minute === 0)
    )
      return { status: 'invalid' };
    if (flight) {
      if (flight.from === from && flight.to === to) return flight.task;
      return { status: 'retry', next: now + 1500 };
    }
    if (now < next) return { status: 'retry', next };
    flight = {
      from,
      to,
      task: query(slot, from, to).finally(() => {
        if (slot === session) flight = undefined;
      }),
    };
    return flight.task;
  };
}
