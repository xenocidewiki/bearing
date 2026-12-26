import { appVisible } from '../../common/navigation/app-switch.ts';
import type { Controller } from '../controller.ts';
import { showBookings } from './personal/schedule.ts';
import type { CalendarReply } from '../../common/models/calendar.ts';
import { busyItems, workWindow } from './availability.ts';
import { Itinerary, type Meeting, type Plan } from './itinerary.ts';
import { byId, escape, field, icon, panel, returnOnCancel, sheet, submit, text } from '../desk/paper.ts';
import { clock, sampleMeetings } from '../desk/workspace.ts';

const permissions =
  '<a class="source-link" href="https://myaccount.google.com/permissions" target="_blank" rel="noopener noreferrer">Review Google permissions -&gt;</a>';
const empty: readonly Meeting[] = [];
const available = location.protocol === 'http:' && location.hostname === '127.0.0.1';

// Opt-in and the busy overlay belong to this tab, never to the saved work plan.
export function calendar(app: Controller, day: () => void, pickDay: () => void, changed: () => void) {
  const indicator = byId('sync');
  let code = '',
    slot = '',
    signIn = '',
    reason = '',
    report = '';
  let connected = false,
    uncertain = false,
    blocked = false;
  let items = empty,
    checked = 0,
    retry = 0,
    wake = 0;
  let active = '',
    origin = 0,
    due = 0,
    generation = 0;
  let request: AbortController | undefined;
  let coverage:
    | {
        day: string;
        start: number;
        end: number;
        pad: number;
        zone: number;
        window: ReturnType<typeof workWindow>;
      }
    | undefined;

  function status() {
    if (!connected) return reason || (signIn ? 'Waiting for Google.' : 'Not connected');
    if (report) return report;
    const date = new Date(checked);
    const last = checked ? clock(date.getHours() * 60 + date.getMinutes()) : '';
    if (uncertain)
      return `${reason || 'Checking availability.'}${last ? ` Last check ${last}.` : ''} Check times yourself.`;
    return `Checked at ${last}. Busy times only.`;
  }
  function draw() {
    const message = status();
    indicator.hidden = (!connected && !uncertain) || app.sample;
    indicator.textContent = uncertain ? 'Check GCal' : report ? 'GCal paused' : 'GCal on';
    indicator.title = message;
    indicator.classList.toggle('fast', uncertain);
    const note = document.getElementById('calendarNote');
    if (note && note.textContent !== message) note.textContent = message;
    const refresh = panel.querySelector<HTMLButtonElement>('button.calendar-refresh');
    if (refresh) refresh.disabled = !active || !!request || retry > Date.now() || blocked;
  }
  function cancel() {
    clearTimeout(wake);
    wake = 0;
    generation++;
    request?.abort();
    request = undefined;
  }
  function reset(message = '') {
    cancel();
    code = slot = signIn = report = active = '';
    reason = message;
    items = empty;
    checked = due = retry = 0;
    coverage = undefined;
    blocked = connected = uncertain = false;
    draw();
  }
  function reopen() {
    if (panel.dataset.view === 'calendar') show();
  }
  async function call(action: string, range?: string) {
    const controller = (request = new AbortController());
    const headers: Record<string, string> = { Authorization: `Bearer ${code}` };
    if (slot) headers['X-Bearing-Calendar'] = slot;
    if (range) headers['X-Bearing-Window'] = range;
    try {
      const response = await fetch(`/local/calendar/${action}`, {
        method: 'POST',
        headers,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.any([controller.signal, AbortSignal.timeout(action === 'busy' ? 87000 : 27000)]),
      });
      if (response.status === 401) return 'expired';
      if (response.ok) return (await response.json()) as CalendarReply;
    } catch {
      // Never present a transport failure as an empty schedule.
    } finally {
      if (controller === request) request = undefined;
    }
  }
  function stop(message: string, lost = connected || uncertain) {
    reset(message);
    uncertain = lost;
    draw();
    changed();
    reopen();
  }
  async function connect(key: string, check = false) {
    if (request || app.sample) return;
    code = key;
    const at = generation;
    const data = await call(check ? 'status' : 'connect');
    if (at !== generation) return;
    if (!data) return stop('Local service unavailable. Check npm start.');
    if (data === 'expired') return stop('Web code rejected or expired. Use the current terminal code.');
    if (data.slot) slot = data.slot;
    if (data.status === 'waiting') {
      signIn = data.url ?? signIn;
      reason = '';
      if (!check) reopen();
      wake = window.setTimeout(() => void connect(key, true), 1500);
    } else if (data.status === 'connected') {
      connected = true;
      signIn = reason = '';
      watch();
      reopen();
    } else if (data.status === 'unconfigured') {
      stop(
        'Install the approved desktop client as ~/.bearing/google.json with mode 600, then try again. See docs/integrations/connectors.md.',
      );
    } else stop('Not connected. Sign-in declined or expired. Manual planning still works.');
  }
  async function cancelSignIn() {
    cancel();
    const at = generation;
    const result = await call('cancel');
    if (at !== generation) return;
    if (result && result !== 'expired' && result.status === 'connected') {
      signIn = '';
      connected = true;
      watch();
      if (panel.dataset.view === 'calendar') confirmDisconnect();
      return;
    }
    stop(
      result && result !== 'expired' ? 'Sign-in cancelled.' : 'Cancel not confirmed. Check access at Google.',
    );
  }
  async function disconnect() {
    cancel();
    const at = generation;
    const retiring = call('disconnect');
    connected = uncertain = false;
    items = empty;
    code = slot = '';
    reason = 'Stopping calendar access…';
    changed();
    reopen();
    const result = await retiring;
    if (at !== generation) return;
    stop(
      result && result !== 'expired' && result.revoked
        ? 'Disconnected.'
        : 'Stopped in this tab. Revocation unconfirmed. Remove access at Google.',
    );
  }
  function schedule(next: number) {
    clearTimeout(wake);
    due = next;
    wake = window.setTimeout(() => {
      wake = 0;
      watch();
    }, Math.min(Math.max(1, next - Date.now() + 1), 2_000_000_000));
  }
  function stale(message: string) {
    reason = message;
    const was = uncertain;
    uncertain = true;
    draw();
    if (!was) changed();
  }
  async function read(range: string, origin: number) {
    const at = generation;
    const result = call('busy', range);
    draw();
    const data = await result;
    if (at !== generation) return;
    if (data === 'expired') return stop('Web code expired. Restart the service or remove access at Google.');
    if (data?.status === 'off' || data?.status === 'denied')
      return stop('Google access ended. Connect again to check availability.');
    if (!data?.busy || !data.checked) {
      blocked = data?.status === 'blocked' || data?.status === 'invalid';
      retry = data?.next ?? Date.now() + 15000;
      if (!blocked) schedule(retry);
      stale(blocked ? 'Access unavailable. Check permissions and reconnect.' : 'Calendar unavailable.');
      return;
    }
    const next = busyItems(data.busy, origin);
    const moved = next.length !== items.length || next.some((item, i) => item.id !== items[i].id);
    const redraw = moved || uncertain;
    if (moved) items = next.length ? next : empty;
    checked = data.checked;
    uncertain = false;
    retry = 0;
    reason = '';
    schedule(Date.now() + 115000 + Math.random() * 10000);
    draw();
    if (redraw) changed();
  }
  function watch() {
    if (!connected || app.sample) return;
    const { day, plan, closed } = app.state;
    const t = app.now();
    const { start, end, pad } = plan;
    const zone = new Date().getTimezoneOffset();
    if (
      !coverage ||
      day !== coverage.day ||
      start !== coverage.start ||
      end !== coverage.end ||
      pad !== coverage.pad ||
      zone !== coverage.zone
    )
      coverage = { day, start, end, pad, zone, window: workWindow(day, plan) };
    const { window } = coverage;
    const paused = closed
      ? 'Day closed.'
      : !window
        ? 'Clock change. Choose hours on one side of it.'
        : t < plan.start || t >= plan.end
          ? 'Outside work hours.'
          : '';
    if (!window || paused) {
      if (report === paused && uncertain === (!closed && t < plan.end)) return;
      cancel();
      active = '';
      checked = 0;
      report = paused;
      uncertain = !closed && t < plan.end;
      if (closed || !window || origin !== window.origin || t >= plan.end) items = empty;
      draw();
      return;
    }
    const range = `${window.from},${window.to}`;
    if (active !== range) {
      cancel();
      if (origin !== window.origin) items = empty;
      origin = window.origin;
      active = range;
      report = '';
      if (!blocked && Date.now() >= retry) reason = '';
      uncertain = true;
      checked = due = 0;
      draw();
    }
    if (!uncertain && (Date.now() - checked > 180000 || Date.now() < checked)) {
      due = 0;
      uncertain = true;
      draw();
    }
    // An active round still needs to stop at a newly reported busy boundary.
    if (blocked || request || !navigator.onLine || (!appVisible() && !app.state.log.running)) return;
    const next = Math.max(due, retry);
    if (Date.now() < next) {
      // Changing hours invalidates the old request, not the provider cooldown.
      if (!wake) schedule(next);
      return;
    }
    void read(range, origin);
  }
  function refresh() {
    due = 0;
    watch();
    draw();
  }
  window.addEventListener('offline', () => {
    if (!connected || !active) return;
    cancel();
    stale('Offline.');
  });
  window.addEventListener('online', refresh);
  document.addEventListener('visibilitychange', () => {
    if (appVisible() && connected) refresh();
  });

  function show() {
    const { start, end, pad } = app.state.plan;
    const form = sheet(
      'Google Calendar',
      (choose) => {
        const back = `<div class="sheet-links">${choose(`${icon('left')} Day`, day)}</div>`;
        if (!available)
          return `${back}<p>The file stays offline. For Calendar, run <code>npm start</code> and open its local address.</p><p>Setup: docs/integrations/connectors.md</p>`;
        if (app.sample)
          return `${back}<p>The sample uses fictional meetings. Calendar works on your own day.</p>${choose('Choose day', pickDay, 'primary')}`;
        const note = `<p id="calendarNote" role="status">${escape(status())}</p>`;
        if (connected)
          return `${back}${note}<p class="subnote">Primary calendar / ${clock(start)}–${clock(end)} local / ${pad} min each side. Busy blocks can pause focus. They never start it.</p>
        <div class="form-actions">${choose('Refresh now', refresh, 'calendar-refresh soft')}${choose('Disconnect…', confirmDisconnect)}</div>`;
        if (signIn)
          return `${back}${note}<a class="source-link" target="_blank" rel="noopener noreferrer" href="${escape(signIn)}">Continue to Google -&gt;</a><p class="subnote">Return here after consent. Leave this tab open.</p>${choose('Cancel sign-in', () => void cancelSignIn())}`;
        if (request) return note;
        return `${back}<p>Primary calendar · busy times only. No titles, attendees, writes or tracking.</p>
        <p class="subnote">With workplace approval, check ${clock(start)}–${clock(end)} local plus ${pad} min each side every two minutes during work. Stored in memory only.</p>
        ${reason ? note : ''}${field('Web code from npm start', 'code', '', 'type="password" required maxlength="256" autocomplete="off" spellcheck="false"')}
        <div class="form-actions">${submit('Connect calendar')}${uncertain ? choose('Plan manually', () => stop('', false)) : ''}</div><details><summary>Setup & privacy</summary><p>Use a dedicated desktop OAuth client. See docs/integrations/connectors.md. Closing this tab stops its checks; stopping the server forgets its login.</p></details>${permissions}`;
      },
      (data) => {
        const key = text(data, 'code');
        if (!key || app.sample || !available || request) return;
        form.querySelector<HTMLButtonElement>('button[type=submit]')!.disabled = true;
        void connect(key);
      },
      'calendar',
    );
    returnOnCancel(day, 'Day plan');
    draw();
  }
  function confirmDisconnect() {
    sheet(
      'Disconnect calendar?',
      (
        choose,
      ) => `<p>Clear busy times and revoke this Google project’s access for the account. Other tabs and apps using that project may lose access too.</p>
      ${permissions}<div class="form-actions">${choose('Keep connected', show)}${choose('Disconnect calendar', () => void disconnect(), 'danger')}</div>`,
      undefined,
      'calendar',
    );
    returnOnCancel(show);
  }
  return {
    show,
    watch,
    reset,
    get holds() {
      return app.sample ? sampleMeetings : items;
    },
    get uncertain() {
      return uncertain;
    },
    layout(plan: Plan) {
      return showBookings(Itinerary.layout(plan, this.holds), app.library, app.state.day);
    },
  };
}
