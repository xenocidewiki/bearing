import { appVisible } from '../navigation/app-switch.ts';
import type { Change, Context, Library, Result } from '../models/library.ts';

interface Snapshot { revision: number; sourceRevision: string; data: Library }

/** An explicit, tab-only grant. No code, sender text or decision goes in URLs or browser storage. */
export class LibraryClient {
  private readonly client: Context['client'];
  private readonly update: (snapshot: Library) => void;
  private readonly report: (message: string) => void;
  private key = '';
  private epoch = 0;
  private serial = 0;
  private revision?: number;
  private sources?: string;
  private timer = 0;
  private warning = '';
  private writing = false;
  // Retain only the last unacknowledged request for intentional, identical retries.
  private pending?: { json: string; id: string };

  constructor(client: Context['client'], update: (snapshot: Library) => void, report: (message: string) => void) {
    this.client = client;
    this.update = update;
    this.report = report;
    document.addEventListener('visibilitychange', () => {
      if (!appVisible()) clearTimeout(this.timer);
      else this.check();
    });
    // Activation does one awaited refresh before resolving a task reference.
    document.addEventListener('pairchange', () => clearTimeout(this.timer));
    window.addEventListener('online', () => this.check());
    window.addEventListener('pageshow', (event) => { if (event.persisted) this.check(); });
  }

  get connected() { return !!this.key; }

  disconnect() {
    this.epoch++;
    this.key = this.warning = '';
    this.revision = this.sources = this.pending = undefined;
    this.writing = false;
    clearTimeout(this.timer);
  }

  private status(message: string) {
    if (message === this.warning) return;
    this.warning = message;
    this.report(message);
  }

  private check() {
    if (this.key && appVisible()) void this.refresh().catch(() => { /* refresh reports once per outage */ });
  }

  private async post<T>(route: 'command' | 'query', key: string, body: object, epoch: number) {
    let response: Response;
    try {
      response = await fetch('/local/library/v1/' + route, {
        method: 'POST', credentials: 'omit', referrerPolicy: 'same-origin', redirect: 'error', cache: 'no-store',
        headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
        body: JSON.stringify(body), signal: AbortSignal.timeout(8000),
      });
    } catch {
      throw new Error('Library unavailable. Check that the local server is running.');
    }
    if (epoch !== this.epoch) throw new Error('Connection changed.');
    if (response.status === 204) return;
    if (response.status === 401 || response.status === 403) {
      throw new Error(`Use the current ${this.client === 'bearing' ? 'Library' : 'Roadmap'} code from npm start.`);
    }
    if (response.status >= 500) throw new Error('Library unavailable. Try again.');
    if (!response.ok) {
      const { message } = await response.json() as { message?: string };
      throw new Error(message || (response.status === 409 ? 'Changed elsewhere. Review the latest copy.' : 'Check your input.'));
    }
    return await response.json() as T;
  }

  private async fetchSnapshot(code: string, fresh: boolean) {
    const epoch = this.epoch, sequence = ++this.serial;
    const snapshot = await this.post<Snapshot>('query', code, {
      op: this.client === 'bearing' ? 'day.candidates' : 'week.plan',
      ...(!fresh && this.revision != null ? { revision: this.revision, sourceRevision: this.sources } : {}),
    }, epoch);
    if (epoch !== this.epoch || sequence !== this.serial) return;
    if (fresh) {
      if (!snapshot) throw new Error('No library returned.');
      this.key = code;
    }
    this.status('');
    if (snapshot) {
      this.revision = snapshot.revision;
      this.sources = snapshot.sourceRevision;
      this.update(snapshot.data);
    }
  }

  private poll() {
    clearTimeout(this.timer);
    if (appVisible() && this.key) this.timer = window.setTimeout(() => this.check(), 15000);
  }

  async connect(code: string) {
    if (location.protocol !== 'http:' || location.hostname !== '127.0.0.1' || !code.trim())
      throw new Error('Open the local address printed by npm start and enter its code.');
    this.disconnect();
    await this.fetchSnapshot(code.trim(), true);
    this.poll();
  }

  async refresh() {
    if (!this.key) return;
    const before = this.epoch;
    try {
      await this.fetchSnapshot(this.key, false);
    } catch (error) {
      if (before === this.epoch) this.status((error as Error).message);
      throw error;
    } finally {
      if (before === this.epoch) this.poll();
    }
  }

  async commit(change: Change): Promise<Result> {
    if (!this.key) throw new Error('Connect the library first.');
    if (this.writing) throw new Error('Still saving. Wait for confirmation.');
    const json = JSON.stringify(change);
    if (this.pending?.json !== json) this.pending = { json, id: crypto.randomUUID() };
    const epoch = this.epoch;
    this.writing = true;
    try {
      const receipt = await this.post<{ result: Result }>('command', this.key, { commandId: this.pending.id, ...change }, epoch);
      if (epoch !== this.epoch || !receipt) throw new Error('Save not confirmed.');
      try {
        await this.refresh();
      } catch {
        throw new Error('Saved. Cannot refresh yet; reconnect before making more changes.');
      }
      if (epoch !== this.epoch) throw new Error('Connection changed.');
      this.pending = undefined;
      return receipt.result;
    } catch (error) {
      if (epoch === this.epoch) this.check();
      throw error;
    } finally {
      if (epoch === this.epoch) this.writing = false;
    }
  }
}
