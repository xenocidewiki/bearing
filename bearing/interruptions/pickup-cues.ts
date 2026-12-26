import { appVisible } from '../../common/navigation/app-switch.ts';
import type { Controller } from '../controller.ts';
import { byId, error, notify, returnOnCancel, sheet, submit, text } from '../desk/paper.ts';
import { pickupLifetime, type PickupFeed } from '../../common/models/record.ts';

// The adapter reports an explicit self-claim, not a page visit or an inference
// from inbox text. Only the user can enter response mode. No payload is saved
// in the workspace, copied into a draft or included in an effort record.
export function pickupCues(app: Controller, handle: () => void, settings: () => void) {
  const prompt = byId('pickupPrompt');
  const available = location.protocol === 'http:' && location.hostname === '127.0.0.1';
  let token = '', ticket = '', epoch = 0, timer = 0;
  let watching = false;
  let since: number | undefined;
  const baseline = new Set<string>();

  function eligible() {
    const state = app.state;
    return !app.sample && state.onQueue && !state.duty && !state.regroup && !state.closed && !state.timer.rest;
  }
  function hide() {
    ticket = '';
    prompt.hidden = true;
    clearTimeout(timer);
  }
  function stop() {
    epoch++;
    watching = false;
    since = undefined;
    baseline.clear();
    hide();
  }
  function disconnect() {
    token = '';
    stop();
  }
  async function read(key: string, consume?: string): Promise<PickupFeed> {
    const headers: Record<string, string> = {Authorization: `Bearer ${key}`};
    if (consume) headers['X-Bearing-Pickup'] = consume;
    const response = await fetch('/local/pickups', {
      method: 'POST', headers, credentials: 'omit', cache: 'no-store', redirect: 'error',
      referrerPolicy: 'no-referrer', signal: AbortSignal.timeout(6000),
    });
    if (!response.ok) throw new Error(String(response.status));
    return response.json();
  }
  function present(feed: PickupFeed) {
    if (since === undefined) {
      // A fresh opt-in or coverage shift never sweeps up earlier cases.
      since = Math.floor(feed.now / 1000) * 1000;
      for (const offer of feed.offers) baseline.add(offer.id);
    }
    const offer = feed.offers.find(item => !baseline.has(item.id) && item.expires - pickupLifetime >= since!);
    if (offer) {
      ticket = offer.id;
      prompt.hidden = false;
    } else hide();
    clearTimeout(timer);
    timer = window.setTimeout(() => void poll(), offer ? Math.min(15000, offer.expires - feed.now) : 15000);
  }
  async function poll(choice?: 'handle' | 'dismiss') {
    if (!watching || (choice && !ticket)) return;
    const current = ++epoch;
    const consume = choice ? ticket : undefined;
    if (choice) hide();
    try {
      // Atomically spend this exact ticket, not whichever claim is now newest.
      // Dismiss and Handle are indistinguishable outside this tab.
      const feed = await read(token, consume);
      if (current !== epoch || !appVisible() || !eligible()) return;
      if (choice === 'handle') {
        if (byId('dock').hidden && byId('quick').hidden && byId('commands').hidden &&
            !document.body.classList.contains('cinema') && !document.querySelector(':modal')) handle();
        else notify('Your view changed. Use SOC item when ready.');
      }
      if (current === epoch) present(feed);
    } catch (reason) {
      if (current !== epoch) return;
      hide();
      if ((reason as Error).message === '401') {
        disconnect();
        notify('SOC cues disconnected. Reconnect with the current Web code.');
        return;
      }
      if (choice) notify('Pickup unavailable or already handled. Use SOC item if needed.');
      timer = window.setTimeout(() => void poll(), 15000);
    }
  }
  function sync() {
    if (!token) return;
    if (app.sample) return disconnect();
    if (!eligible()) {
      if (watching || since !== undefined) stop();
      return;
    }
    const active = navigator.onLine && appVisible();
    if (watching === active) return;
    watching = active;
    epoch++;
    hide();
    if (watching) void poll();
  }
  document.addEventListener('visibilitychange', sync);
  document.addEventListener('pairchange', sync);
  window.addEventListener('offline', () => { if (token) stop(); });
  window.addEventListener('online', sync);
  prompt.onmousedown = event => event.preventDefault();
  byId('pickupHandle').onclick = () => void poll('handle');
  byId('pickupDismiss').onclick = () => void poll('dismiss');
  byId('pickupMute').onclick = () => { disconnect(); notify('Pickup cues off. SOC cover is unchanged.'); };

  function show() {
    const form = sheet('SOC pickup cues', choose => `
      <p>While SOC cover is on, show a quiet suggestion on Desk when a paired tool reports that you claimed a case. You still choose whether to park work.</p>
      <p class="subnote">No case details, screen monitoring or automatic timers. Requires a pickup-only sender. This is not an alerting service.</p>
      ${!available || app.sample ? '<p>Use My day on the local server to enable pickup cues.</p>' : token ?
        `<p>Connected in this tab. ${app.state.onQueue ? 'Cover is on.' : 'Turn on SOC cover to listen.'}</p>
         ${choose('Disconnect pickup cues', () => { disconnect(); settings(); })}` :
        `<label>Web code<input type="password" name="code" autocomplete="off" spellcheck="false" required maxlength="256" autofocus></label>
         <div class="form-actions">${submit('Enable for this tab')}</div>`}
      <p class="subnote">Pair the authorized local adapter separately with <code>npm run source -- pair SOC --pickups</code>. Never give it a browser code.</p>`,
      async data => {
        if (!available || app.sample || token) return;
        const value = text(data, 'code');
        const button = form.querySelector<HTMLButtonElement>('[type=submit]')!;
        if (!value || button.disabled) return;
        button.disabled = true;
        try {
          const feed = await read(value);
          if (!form.isConnected || app.sample) return;
          token = value;
          if (eligible() && appVisible()) {
            watching = true;
            present(feed);
          }
          settings();
          notify(app.state.onQueue ? 'Pickup cues enabled for this tab.' : 'Ready. Turn on SOC cover to listen.');
        } catch {
          if (form.isConnected) error('Check the local server and the current Web code.');
        } finally { button.disabled = false; }
      }, 'pickup');
    returnOnCancel(settings);
  }
  return { show, sync, get enabled() { return !!token; } };
}
