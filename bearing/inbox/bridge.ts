import { appVisible } from '../../common/navigation/app-switch.ts';
import type { Envelope } from '../../common/models/record.ts';
import { reconcile } from './receipts.ts';
import type { Controller } from '../controller.ts';
import { byId, closePanel, error, escape, notify, panel, sheet, submit, text } from '../desk/paper.ts';

// Never send a key from the file build, to a preview server, or across a redirect.
// This connection reads the inbox, independently of Calendar. Never give a sender the web code.
export function bridge(app: Controller, personal: () => void, changed: () => void, show: () => void) {
  const available = location.protocol === 'http:' && location.hostname === '127.0.0.1';
  let token = '',
    etag = '',
    timer = 0,
    epoch = 0,
    online = false;
  let pending: Promise<boolean> | undefined;
  let status = 'Not connected';
  function report(message: string) {
    status = message;
    const el = document.getElementById('deliveryStatus');
    if (el) el.textContent = status;
    const button = panel.querySelector<HTMLButtonElement>('.intake-tools button:last-child');
    if (button) button.textContent = token ? (online ? 'API connected' : 'API offline') : 'Connect API';
  }
  function disconnect() {
    clearTimeout(timer);
    epoch++;
    token = etag = '';
    online = false;
    pending = undefined;
    report('Tab disconnected');
  }
  async function request(code: string, connect: boolean, at: number) {
    try {
      const headers: Record<string, string> = { Authorization: `Bearer ${code}` };
      if (etag && !connect) headers['If-None-Match'] = etag;
      const response = await fetch('/local/inbox', {
        headers,
        cache: 'no-store',
        credentials: 'omit',
        redirect: 'error',
        referrerPolicy: 'no-referrer',
        signal: AbortSignal.timeout(6000),
      });
      if (at !== epoch) return false;
      if (response.status === 401) {
        disconnect();
        report('Code rejected or expired. Connect again.');
        if (!connect) {
          changed();
          if (panel.dataset.view === 'connect') setup();
        }
        return false;
      }
      if (!response.ok && response.status !== 304) throw new Error();
      if (response.status === 200) {
        const data = (await response.json()) as { items: Envelope[] };
        if (at !== epoch) return false;
        if (connect) {
          if (panel.dataset.view !== 'connect') return false;
          if (app.sample) personal();
          token = code;
        }
        if (app.sample) return false;
        reconcile(app.state, data.items);
        etag = response.headers.get('ETag') ?? '';
      }
      const refresh = response.status === 200 || !online;
      online = true;
      report('API connected');
      if (refresh) changed();
      return true;
    } catch {
      if (at === epoch) {
        const wasOnline = online;
        online = false;
        report('API offline. Showing the last copy.');
        if (wasOnline) changed();
      }
      return false;
    } finally {
      if (at === epoch) {
        pending = undefined;
        clearTimeout(timer);
        if (token && appVisible() && !app.sample) timer = window.setTimeout(() => void sync(), 15000);
      }
    }
  }
  async function sync(fresh = false) {
    // An offer must not rely on a request started before the acceptance gesture.
    if (fresh && pending) await pending;
    if (!available || !token || app.sample) return false;
    return (pending ??= request(token, false, epoch));
  }
  function visibility() {
    if (!appVisible()) clearTimeout(timer);
    else void sync();
  }
  document.addEventListener('visibilitychange', visibility);
  document.addEventListener('pairchange', visibility);
  function setup() {
    const form = sheet(
      'Local API',
      (choose) => `
      <div class="sheet-links">${choose('&lt; Inbox', show)}</div>
      ${
        !available
          ? '<p>Start the private listener from the project folder:</p><pre class="snippet">npm start</pre><p>Open its 127.0.0.1 address, then Inbox / API. The file version stays offline.</p>'
          : token
            ? `<p id="deliveryStatus">${escape(status)}</p><div class="form-actions">${choose('Refresh now', () => void sync(), 'soft')}${choose(
                'Disconnect this tab',
                () => {
                  disconnect();
                  show();
                  notify('Tab disconnected. Senders can still submit.');
                },
              )}</div>`
            : `<p>${app.sample ? 'Connect to your personal inbox, outside the sample. ' : ''}Paste the web code from <code>npm start</code>, not a sender key.</p>
      <label>Web code<input type="password" name="code" maxlength="256" required spellcheck="false" autocomplete="off" autofocus></label>
      <div class="form-actions">${submit(app.sample ? 'Connect personal inbox' : 'Connect')}</div>`
      }
      <p class="subnote">Tools can send tasks. They can’t read your work, schedule it or start timers.</p>
      <details><summary>Pair a sender</summary><pre class="snippet">npm run source -- pair Assistant --host tasks.example --proposals</pre><p>Keep its key with the local helper, not in a model prompt. See docs/integrations/api.md for the exact handoff.</p></details>`,
      async (data) => {
        const code = text(data, 'code');
        if (!available || !code || token) return;
        const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
        button.disabled = true;
        const ok = await request(code, true, ++epoch);
        if (!form.isConnected && !ok) return;
        if (ok) {
          closePanel(false);
          show();
        } else {
          button.disabled = false;
          if (byId('panel').dataset.view === 'connect') error(status);
        }
      },
      'connect',
    );
  }
  return {
    setup,
    sync,
    disconnect,
    get live() {
      return online;
    },
    get connected() {
      return !!token;
    },
  };
}
