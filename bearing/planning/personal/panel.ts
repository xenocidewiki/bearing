import type { Controller } from '../../controller.ts';
import type { calendar } from '../calendar.ts';
import { Itinerary } from '../itinerary.ts';
import { byId, error, escape, notify, panel, returnOnCancel, sheet, submit, text, type Choice } from '../../desk/paper.ts';
import { pauseRound } from '../../focus/pomodoro.ts';
import type { Capture } from '../../desk/workspace.ts';
import { planBlock, type BlockHost } from './blocks.ts';
import { editTask, updateEvidence } from './actions.ts';
import { LibraryClient } from '../../../common/library/client.ts';
import { dailyLine, showDay } from './day-view.ts';
import type { Tab } from './host.ts';
import { disposition, sharedInbox } from './inbox.ts';
import { apply, isOpen } from '../../../common/library/commands.ts';
import { emptyLibrary, localContext, target, type Change, type Library, type Result } from '../../../common/models/library.ts';
import { noteFor, resolveLocal } from './receiving.ts';
import { collision, running, showBookings } from './schedule.ts';
import { weeklyReview } from './weekly-view.ts';
import { pendingNotes } from '../../../common/library/tasks.ts';

interface Account {
  personal(): void;
  changeScope(): void;
  canDisconnect(): boolean;
  saving(): boolean;
}
export function personalPanel(app: Controller, availability: ReturnType<typeof calendar>, account: Account) {
  let shared: Library | undefined;
  let warning = '';
  let tab: Tab = 'today';
  let busy = false;
  let stamp = '';
  const empty = emptyLibrary();
  const client = new LibraryClient('bearing', (snapshot) => {
    const initial = !shared;
    shared = snapshot;
    if (initial) return;
    changed();
    if (!busy) redrawList();
  }, (message) => {
    warning = message;
    const status = document.getElementById('lifeStatus');
    if (status) status.textContent = warning;
  });
  function redrawList() {
    const list = panel.querySelector<HTMLElement>('[data-current-list]');
    if (!list) {
      updateEvidence(host);
      panel.querySelector('[data-review-root]')?.dispatchEvent(new Event('reviewchange'));
      return;
    }
    const expanded = Array.from(list.querySelectorAll<HTMLDetailsElement>('details')).map((item) => item.open);
    const focus = document.activeElement;
    const label = focus?.getAttribute('aria-label') ?? focus?.textContent;
    const parent = panel.parentElement!, scroll = parent.scrollTop;
    const inside = panel.contains(focus);
    if (list.dataset.currentList === 'inbox') {
      sharedInbox(host, connect, list.dataset.note, list.dataset.deferred === 'true');
    } else {
      show(tab);
      panel.querySelectorAll<HTMLDetailsElement>('details').forEach((item, i) => { item.open = !!expanded[i]; });
    }
    if (inside && label) Array.from(panel.querySelectorAll('button')).find((button) =>
      (button.getAttribute('aria-label') ?? button.textContent) === label)?.focus({ preventScroll: true });
    parent.scrollTop = scroll;
  }
  function changed() {
    stamp = '';
    app.refresh();
  }
  function reset() {
    client.disconnect();
    shared = undefined;
    stamp = warning = '';
    tab = 'today';
  }
  function storage() {
    if (shared) return 'Private library · stored on this computer';
    if (app.sample) return 'Sample · changes stay in this tab';
    return account.saving() ? 'My day · saved in this browser' : 'My day · tab only';
  }
  function connect(after?: () => void) {
    const back = panel.dataset.view === 'inbox' ? app.inbox : () => show(tab);
    const available = location.protocol === 'http:' && location.hostname === '127.0.0.1';
    const form = sheet('Personal library', (choose) => `<div class="life-form">${shared ? `
      <p>${escape(warning || 'Connected to the library on this computer.')}</p>
      <p>Roadmap shares the inbox and tasks. Your reminders, routines and review notes stay in Bearing.</p>
      <div class="form-actions">${choose('Refresh now', () => {
        const button = form.querySelector<HTMLButtonElement>('.soft')!;
        button.disabled = true;
        void client.refresh().then(() => {
          if (form.isConnected) back();
        }, (reason) => {
          if (!form.isConnected) return;
          button.disabled = false;
          error(reason.message);
        });
      }, 'soft')}
      ${choose('Disconnect this tab', () => {
        if (!account.canDisconnect()) return;
        reset();
        account.changeScope();
        changed();
        show();
      })}</div>` : `
      <p>Share tasks and inbox decisions with Roadmap. ${app.sample ? 'Connecting switches to My day. Your sample stays separate.' : 'Your browser list stays separate.'} Disconnect to use your local list in My day.</p>
      <p>Run <code>npm start</code> in the project folder. ${available ? 'Use the Library code, not a sender key.' : 'Open the 127.0.0.1 link it prints.'}</p>
      ${available ? `<label>Library code<input type="password" autocomplete="off" name="code" required maxlength="256" autofocus></label>
      <div class="form-actions">${submit('Connect library')}</div>` : ''}`}</div>`, (data) => {
      if (!available || shared) return;
      const button = form.querySelector<HTMLButtonElement>('button[type=submit]')!;
      button.disabled = true;
      void client.connect(text(data, 'code')).then(() => {
        if (!form.isConnected || !shared) return reset();
        if (app.sample) account.personal();
        else account.changeScope();
        changed();
        if (after) after();
        else show();
      }, (reason) => {
        if (!form.isConnected) return;
        button.disabled = false;
        error(reason.message);
      });
    }, 'upcoming', 'page');
    returnOnCancel(back);
  }
  function inbox() {
    sharedInbox(host, connect);
    byId('lifeStatus').textContent = warning;
  }
  function count() {
    return shared ? pendingNotes(shared, host.time.date).length : app.state.inbox.filter((i) => i.shelf === 'inbox').length;
  }
  function show(next: Tab = 'today', reward?: string) {
    tab = next;
    showDay(host, tab, { connect, privateDay() { account.personal(); show(); }, inbox: app.inbox,
      storage: storage(), inboxCount: count(), warning }, reward);
  }
  function report(reason: unknown) {
    const message = (reason as Error).message;
    if (document.getElementById('error')) error(message);
    else notify(message);
  }
  async function write(change: Change): Promise<Result> {
    if (!shared) {
      const result = apply(app.state.personal ??= emptyLibrary(), change, host.time);
      changed();
      return result;
    }
    if (busy) throw new Error('Still saving. Wait for confirmation.');
    const form = panel.querySelector('form');
    busy = true;
    form?.setAttribute('aria-busy', 'true');
    try { return await client.commit(change); }
    finally {
      busy = false;
      form?.removeAttribute('aria-busy');
    }
  }
  function commit(change: Change, success: (result: Result) => void) {
    const form = panel.querySelector('form');
    void write(change).then((result) => {
      if (form?.isConnected) success(result);
    }, (reason) => { if (form?.isConnected) report(reason); });
  }
  function openTask(id: string, back = () => show(tab)) {
    const task = host.data.tasks.find(item => item.id === id);
    if (!task || task.archived) {
      back();
      notify(task?.archived ? 'Task archived. Restore it from Task review.' : 'Task unavailable in this list.');
      return;
    }
    editTask(host, task, back);
  }
  function checkTime(date: string, start: number, minutes: number, except?: string) {
    const blocks = date === host.time.date ? Itinerary.layout(app.state.plan, availability.holds).blocks : [];
    const hit = collision(blocks, host.data, host.time, date, start, minutes, except);
    if (hit) return hit;
    if (date === host.time.date && availability.holds.some((h) => h.start < start + minutes && h.end > start)) return 'Calendar busy';
  }
  const host: BlockHost = {
    get data() { return shared ?? app.state.personal ?? empty; },
    get time() {
      if (!app.sample) return localContext(new Date());
      const date = new Date(`${app.state.day}T00:00:00`);
      date.setMinutes(Math.floor(app.now()));
      return localContext(date);
    },
    get quiet() { return !!app.state.noTea; },
    get still() { return app.state.still; },
    get sample() { return app.sample; },
    get connected() { return !!shared; },
    get focus() { return !!app.state.log.running; },
    get focusDeadline() {
      const { log, timer } = app.state;
      if (log.running && timer.until != null) return Math.min(timer.until, log.running.t + log.running.goal);
    },
    get verifiedHours() { return availability.uncertain ? undefined : app.state.plan; },
    commit, show, checkTime, conflict: checkTime, handleSOC: app.handleSOC,
    plan(items, date, start, minutes, back) { planBlock(host, items, date, start, minutes, undefined, back); },
    nextGap(date, minutes, except) {
      const ctx = host.time;
      if (date !== ctx.date) return;
      const raw = Itinerary.layout(app.state.plan, availability.holds);
      const lib = except ? { ...host.data, blocks: host.data.blocks.filter((b) => b.id !== except) } : host.data;
      const { blocks } = showBookings(raw, lib, date);
      for (const block of blocks) {
        const after = Math.max(ctx.minute, block.start);
        if (block.kind === 'gap' && after + minutes <= block.end) return after;
      }
      if (ctx.minute + minutes <= 1440 && !checkTime(date, ctx.minute, minutes, except)) return ctx.minute;
    },
    start(block) {
      const state = app.state;
      if (state.timer.rest || state.duty || state.regroup || state.closed) return error('Return to an open day before starting.');
      const t = host.time;
      const conflict = checkTime(block.date, t.minute, block.start + block.minutes - t.minute, block.id);
      if (conflict) return error(`Overlaps ${conflict}. Edit the time first.`);
      commit({ op: 'day.start', input: { id: block.id, revision: block.revision } }, () => {
        if (state.log.running) pauseRound(state, app.now());
        app.refresh();
        show();
      });
    },
    celebrate(title) { show('today', title); },
  };
  function tick(force: boolean) {
    const lib = host.data;
    if (!force && lib === empty && stamp) return;
    const ctx = host.time;
    const key = `${ctx.date}:${ctx.minute}:${lib.revision}`;
    if (!force && stamp === key) return;
    const moved = stamp !== '' && key !== stamp;
    stamp = key;
    document.getElementById('blockCheck')?.dispatchEvent(new Event('timechange'));
    const line = byId('personalNow');
    const summary = dailyLine(lib, ctx);
    line.hidden = !summary;
    line.textContent = summary ? 'Personal today  /  ' + summary : '';
    if (moved && !busy && panel.querySelector('[data-current-list="today"], [data-current-list="later"]')) redrawList();
  }
  function triage(item: Capture, choose: Choice, back: () => void) {
    const note = noteFor(host.data, item);
    return disposition(host, note, choose, back, (decision) => {
      try { resolveLocal(app.state, item, note, decision, host.time); }
      catch (reason) { return report(reason); }
      changed();
      if (decision.kind === 'createTask') show(decision.today ? 'today' : 'later');
      else if (decision.kind === 'makeReminder') show(decision.reminder.when <= host.time.date ? 'today' : 'later');
      else app.inbox();
    }, false);
  }
  return { get data() { return host.data; }, get connected() { return host.connected; },
    reset, inbox, show, count, connect, tick, triage, write, openTask,
    refresh: () => client.refresh(),
    resume: () => show(tab),
    weekly: () => weeklyReview(host),
    get active() { return host.data.blocks.length ? running(host.data, host.time) : undefined; },
    switchToFocus(resume: () => void) {
      const block = running(host.data, host.time);
      if (!block) return resume();
      const label = app.state.timer.left == null ? 'Stop block &amp; start focus' : 'Stop block &amp; resume';
      sheet('Stop this block?', (choose) => `<p>Unfinished tasks stay open. No time or completion is added.</p>
        <div class="form-actions">${choose(label, () => commit({ op: 'day.stop', input: target(block) }, () => {
          if (app.state.closed || app.state.duty || app.state.regroup || app.state.timer.rest || app.state.log.running) return show();
          resume();
        }), 'primary')}${choose('Return to block', () => show(), 'soft')}</div>`);
    },
    syncEvidence: () => updateEvidence(host),
    reviewing(item: Capture) {
      const id = item.trace?.remote?.id;
      return !!id && host.data.captures.some((n) => n.source?.envelopeId === id && n.result && n.result.kind !== 'dismiss');
    },
    async capture(title: string) {
      await client.commit({ op: 'inbox.capture', input: { title } });
    },
    inspect(id: string) {
      const b = host.data.blocks.find((b) => b.id === id);
      if (b && !b.started && isOpen(b, host.time) && b.start > host.time.minute) planBlock(host, b.items, b.date, b.start, b.minutes, b);
      else show();
    },
  };
}
export type PersonalPanel = ReturnType<typeof personalPanel>;
