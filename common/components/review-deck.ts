import { dateOf, monday, shiftDay } from '../models/library.ts';
import {
  followUpAge, needsCheck, periodStart, quadrants, recommendation, reviewRank,
  type Period, type Quadrant, type ReviewAction, type Reviewable,
} from '../priorities/triage.ts';

export interface ReviewCard extends Reviewable {
  id: string;
  revision?: number;
  title: string;
  project: string;
  source: string;
  next?: string;
  guard?: string;
}
export interface ReviewOptions {
  today: () => string;
  items: () => ReviewCard[];
  decide: (item: ReviewCard, decision: ReviewAction) => Promise<void>;
  open: (item: ReviewCard, view: View) => void;
  moveToWeek?: (item: ReviewCard, week: string) => Promise<void>;
  period?: Period;
  mode?: 'review' | 'checks' | 'archive';
  still?: () => boolean;
}

const views = { week: 'Week', month: 'Month', checks: 'Checks', archive: 'Archive' };
type View = keyof typeof views;
const choices: [Quadrant, string][] = [
  ['do', 'Important · urgent'], ['plan', 'Important · not urgent'],
  ['delegate', 'Less important · urgent'], ['drop', 'Less important · not urgent'],
];
const dates = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const months = new Intl.DateTimeFormat('en-GB', { month: 'long', year: 'numeric', timeZone: 'UTC' });
let serial = 0;

function el<K extends keyof HTMLElementTagNameMap>(tag: K, style: string, text?: string) {
  const node = document.createElement(tag);
  node.className = style;
  if (text) node.textContent = text;
  return node;
}

function button(text: string, run: () => void, style = '') {
  const node = el('button', style, text);
  node.type = 'button';
  node.onclick = run;
  return node;
}

function identity(item: ReviewCard) {
  const block = el('div', 'rd-identity');
  block.append(el('div', 'rd-source', [item.source, item.project].filter(Boolean).join(' / ')),
    el('h3', 'rd-title', item.title));
  return block;
}

function reminders(item: ReviewCard, today: string) {
  const box = el('div', 'rd-reminders');
  if (item.waiting && !item.done) box.append(el('div', '',
    `Waiting${item.waitingSince ? ` since ${item.waitingSince}` : ''}: ${item.waiting}`));
  if (item.followUp) box.append(el('div', '', `Follow up${item.done ? ' on completed task' : ''}: ${item.followUp.detail}`));
  if (needsCheck(item, today)) {
    box.append(el('strong', '', `Check due · ${followUpAge(item, today)} days without a check`));
    if (item.waiting && !item.done) box.append(el('div', '', 'Prioritize the check, not the blocked work.'));
  }
  return box;
}

// Only the card surface owns a gesture. Vertical scroll, cancelled touches and
// short drags never reach an action, even if the pointer ends over a button.
function swipe(card: HTMLElement, guarded: boolean, archive: () => void, keep: () => void) {
  const hint = el('span', 'rd-swipe');
  hint.setAttribute('aria-hidden', 'true');
  card.append(hint);
  let start: { id: number; x: number; y: number; threshold: number } | undefined;
  function reset() {
    start = undefined;
    card.style.removeProperty('--rd-drag');
    delete card.dataset.swipe;
  }
  card.onpointerdown = e => {
    if (!e.isPrimary || e.button !== 0 || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return reset();
    card.setPointerCapture(e.pointerId);
    start = { id: e.pointerId, x: e.clientX, y: e.clientY, threshold: Math.min(110, Math.max(64, card.clientWidth * .24)) };
  };
  function distance(e: PointerEvent) {
    if (!start || e.pointerId !== start.id) return 0;
    const dx = e.clientX - start.x;
    const dy = Math.abs(e.clientY - start.y);
    if (dy > 12 && dy >= Math.abs(dx)) reset();
    return Math.abs(dx) > dy * 1.6 ? dx : 0;
  }
  card.onpointermove = e => {
    const dx = distance(e);
    if (!start) return;
    card.style.setProperty('--rd-drag', `${Math.max(-28, Math.min(28, dx / 5))}px`);
    const side = Math.abs(dx) < start.threshold ? undefined : dx > 0 ? 'keep' : 'archive';
    if (side === card.dataset.swipe) return;
    if (!side) delete card.dataset.swipe;
    else {
      card.dataset.swipe = side;
      hint.textContent = side === 'keep' ? 'Release to keep' : guarded ? 'Archive unavailable' : 'Release to archive';
    }
  };
  card.onpointercancel = card.onlostpointercapture = reset;
  card.onpointerup = e => {
    const dx = distance(e);
    const commit = start && Math.abs(dx) >= start.threshold;
    reset();
    if (commit) (dx > 0 ? keep : archive)();
  };
}

export function mountReview(root: HTMLElement, options: ReviewOptions): () => void {
  const deck = el('fieldset', 'review-deck');
  deck.setAttribute('aria-label', 'Task review');
  const nav = el('div', 'rd-tabs');
  nav.setAttribute('role', 'tablist');
  nav.setAttribute('aria-label', 'Review period and lists');
  const panel = el('div', 'rd-panel');
  panel.id = `review-panel-${++serial}`;
  panel.setAttribute('role', 'tabpanel');
  const message = el('div', 'rd-message');
  message.setAttribute('role', 'status');
  const error = el('div', 'rd-error');
  error.setAttribute('role', 'alert');
  deck.append(nav, message, error, panel);
  root.replaceChildren(deck);

  let view: View = options.mode && options.mode !== 'review' ? options.mode : options.period ?? 'week';
  let start = '';
  let revisiting = false;
  const passed = new Set<string>();
  let current: string | undefined;
  let undo: {id: string; revision?: number} | undefined;
  const search = el('input', 'rd-search');
  search.type = 'search';
  search.placeholder = 'Search by task, project or source';
  search.setAttribute('aria-label', 'Search archive');
  search.autocomplete = 'off';
  deck.onkeydown = e => {
    if (e.key === 'Enter' && e.target === search && !e.isComposing) e.preventDefault();
    if (e.key === 'Enter' || e.key === ' ') e.stopPropagation();
  };

  function newPass(revisit: boolean) {
    revisiting = revisit;
    current = undefined;
    passed.clear();
    error.textContent = '';
  }
  const tabs = (Object.keys(views) as View[]).map(key => {
    const tab = button(views[key], () => {
      if (view === key) return;
      view = key;
      newPass(false);
      render();
    });
    tab.setAttribute('role', 'tab');
    tab.setAttribute('aria-controls', panel.id);
    tab.id = `${panel.id}-${key}`;
    const count = el('span', 'rd-count');
    count.setAttribute('aria-hidden', 'true');
    tab.append(count);
    nav.append(tab);
    return { key, tab, count };
  });
  nav.onkeydown = e => {
    if (e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.defaultPrevented) return;
    const i = tabs.findIndex(({ tab }) => tab === e.target);
    const next = e.key === 'Home' ? 0 : e.key === 'End' ? tabs.length - 1 :
      e.key === 'ArrowLeft' ? (i + tabs.length - 1) % tabs.length : e.key === 'ArrowRight' ? (i + 1) % tabs.length : -1;
    if (next < 0) return;
    e.preventDefault();
    e.stopPropagation();
    tabs[next].tab.focus();
    tabs[next].tab.click();
  };

  function focusNext(index = 0) {
    if (document.activeElement !== document.body && !deck.contains(document.activeElement)) return;
    const targets = panel.querySelectorAll<HTMLElement>('[tabindex]');
    targets[Math.min(index, targets.length - 1)]?.focus();
  }

  async function save(item: ReviewCard, action: ReviewAction | {kind: 'carry'}, index = 0) {
    if (deck.disabled || (action.kind === 'archive' && item.guard)) return;
    if (action.kind === 'classify' && periodStart(action.period, options.today()) !== start) {
      render();
      error.textContent = `A new ${action.period} has started. Review the current card before choosing.`;
      return;
    }
    deck.disabled = true;
    message.textContent = 'Saving…';
    error.textContent = '';
    try {
      // Submit exactly the revision the person reviewed, including on Undo.
      if (action.kind === 'carry') {
        await options.moveToWeek!(item, monday(options.today()));
      } else {
        await options.decide(item, action);
        if (action.kind === 'archive') undo = {id: item.id, revision: item.revision === undefined ? undefined : item.revision + 1};
        if (action.kind === 'restore') passed.delete(item.id);
        if (action.kind === 'classify' && revisiting) passed.add(item.id);
        current = undefined;
      }
    } catch (e) {
      error.textContent = e instanceof Error && e.message ? e.message : 'Could not save this choice. Try again.';
    } finally {
      deck.disabled = false;
    }
    render();
    focusNext(index);
  }

  function showList(items: ReviewCard[], archived: boolean, today: string) {
    const list = el('div', 'rd-list');
    function filter() {
      const query = archived ? search.value.trim().toLowerCase() : '';
      list.replaceChildren();
      for (const item of items) {
        if (query && ![item.title, item.project, item.source].some(value => value.toLowerCase().includes(query))) continue;
        const row = el('article', 'rd-row');
        row.tabIndex = -1;
        const content = identity(item);
        const index = list.childElementCount;
        const actions = el('div', 'rd-actions');
        if (archived) {
          const date = item.archived!;
          content.append(el('div', 'rd-meta', `Archived ${date.length === 10 ? date : dateOf(new Date(date))}`));
          actions.append(button('Restore', () => save(item, { kind: 'restore' }, index), 'rd-accent'));
        } else {
          content.append(reminders(item, today));
          actions.append(button('Details', () => options.open(item, view)),
            button('Checked', () => save(item, { kind: 'check' }, index), 'rd-accent'));
        }
        row.append(content, actions);
        list.append(row);
      }
      if (!list.childElementCount) {
        const empty = el('div', 'rd-empty', !archived ? 'No checks due.' : query ? 'No matching tasks.' : 'Archive is empty.');
        empty.tabIndex = -1;
        list.append(empty);
      }
    }
    panel.append(el('div', 'rd-note', archived ? 'Archived tasks aren’t done or deleted. Restore reopens a task, not its time bookings.' :
      'After three days without a check, holds and reminders appear here. Checked restarts the three-day reminder without clearing a hold, resuming work or sending a message.'));
    if (archived) {
      search.oninput = filter;
      panel.append(search);
    }
    filter();
    panel.append(list);
  }

  function showReview(items: ReviewCard[], period: Period, today: string) {
    const boundary = periodStart(period, today);
    if (start !== boundary) newPass(false);
    start = boundary;
    let reviewed = 0, total = 0, skipped = 0, rank = Infinity;
    let card: ReviewCard | undefined;
    for (const item of items) {
      if (item.archived || item.done || (item.later && item.later > today)) continue;
      total++;
      const seen = item.triage?.[period] === start;
      if (seen) reviewed++;
      if (seen !== revisiting) continue;
      if (passed.has(item.id)) { skipped++; continue; }
      // A refresh can update the facts on a card, not silently swap its subject.
      if (card && card.id === current) continue;
      if (item.id === current) { card = item; continue; }
      const score = reviewRank(item, today);
      if (score < rank) { card = item; rank = score; }
    }
    current = card?.id;
    const header = el('div', 'rd-line');
    const date = new Date(start);
    const range = period === 'month' ? months.format(date) : dates.formatRange(date, new Date(shiftDay(start, 6)));
    const summary = el('div', '');
    summary.append(el('strong', '', range), el('div', 'rd-meta', revisiting ?
      `Revisiting · ${reviewed - skipped} of ${reviewed} left` :
      `${reviewed} of ${total} open tasks reviewed${skipped ? ` · ${skipped} skipped` : ''}`));
    header.append(summary);
    function restart(again: boolean) {
      newPass(again);
      render();
      focusNext();
    }
    if (reviewed || revisiting) header.append(button(revisiting ? 'Back to review' : 'Revisit', () => restart(!revisiting)));
    panel.append(header);
    const max = revisiting ? reviewed : total;
    if (max) {
      const progress = el('progress', 'rd-progress');
      progress.setAttribute('aria-label', revisiting ? 'Revisit progress' : 'Open tasks reviewed');
      progress.max = max;
      progress.value = revisiting ? skipped : reviewed;
      panel.append(progress);
    }
    if (!card) {
      const empty = el('div', 'rd-empty', revisiting ? 'End of this pass.' : !total ? 'No open tasks to review.' :
        skipped ? 'Skipped tasks are still open.' : `All open tasks reviewed for this ${period}.`);
      empty.tabIndex = -1;
      if (!revisiting && skipped) empty.append(button('Review skipped', () => restart(false), 'rd-accent'));
      panel.append(empty);
      return;
    }
    showCard(card, period, today);
  }

  function showCard(item: ReviewCard, period: Period, today: string) {
    const suggestion = recommendation(item, today);
    const guard = item.guard;
    const shortcuts = !document.body.matches('.no-keys, .lib-no-keys');
    const classify = (quadrant: Quadrant) => save(item, { kind: 'classify', period, quadrant });
    const keep = () => classify(suggestion);
    const archive = () => save(item, { kind: 'archive' });
    function skip() {
      passed.add(item.id);
      error.textContent = '';
      render();
      focusNext();
    }
    const card = el('article', 'review-card');
    card.tabIndex = 0;
    card.setAttribute('aria-label', item.title);
    card.setAttribute('aria-describedby', `${panel.id}-keys`);
    card.append(identity(item));
    if (item.next) card.append(el('div', 'rd-next', `Next: ${item.next}`));
    const facts = [];
    if (item.week) facts.push(`${item.week < monday(today) ? 'Earlier intention' : 'Intention'} · week of ${item.week}`);
    if (item.due) facts.push(`Due ${item.due.length === 10 ? item.due : dateOf(new Date(item.due))}`);
    if (item.checkpoint?.priority) facts.push(`Priority: ${item.checkpoint.priority}`);
    if (item.triage?.quadrant) facts.push(`Last choice: ${quadrants[item.triage.quadrant]}`);
    if (facts.length) card.append(el('div', 'rd-meta', facts.join(' · ')));
    if (item.waiting || item.followUp) card.append(reminders(item, today));
    card.append(el('div', 'rd-suggestion', `Suggested: ${quadrants[suggestion]}`));
    swipe(card, !!guard, archive, keep);
    card.onkeydown = e => {
      if (!shortcuts || e.target !== card || e.isComposing || e.defaultPrevented || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
      const quadrant = choices[Number(e.key) - 1]?.[0];
      const run = e.key === 'ArrowLeft' ? archive : e.key === 'ArrowRight' ? keep : e.key === ' ' ? skip :
        quadrant ? () => classify(quadrant) : undefined;
      if (!run) return;
      e.preventDefault();
      e.stopPropagation();
      if (!deck.disabled && !e.repeat) run();
    };
    const track = el('div', 'rd-track');
    track.append(card);
    const actions = el('div', 'rd-decisions');
    const discard = button('Archive', archive, 'rd-archive');
    discard.disabled = !!guard;
    discard.setAttribute('aria-label', 'Archive');
    const accept = button('Keep', keep, 'rd-accent');
    accept.setAttribute('aria-label', 'Keep');
    accept.title = `Keep as ${quadrants[suggestion]}`;
    actions.append(discard, button('Skip', skip), accept);
    panel.append(track, actions);
    if (guard || item.revision !== undefined) {
      const note = guard ? el('div', 'rd-guard', `Can’t archive: ${guard}`) :
        el('div', 'rd-note', 'Archive removes bookings. Restore brings back the task, not its time slot.');
      note.id = `${panel.id}-archive-note`;
      discard.setAttribute('aria-describedby', note.id);
      card.setAttribute('aria-describedby', `${note.id} ${panel.id}-keys`);
      panel.append(note);
    }
    const heading = el('div', 'rd-line');
    heading.append(el('strong', '', 'Eisenhower matrix'));
    if (options.moveToWeek && item.week && item.week < monday(today))
      heading.append(button('Move to this week', () => save(item, {kind:'carry'}), 'rd-accent'));
    heading.append(button('Details', () => options.open(item, view)));
    const matrix = el('div', 'rd-matrix');
    choices.forEach(([choice, reason], i) => {
      const pick = button('', () => classify(choice));
      pick.setAttribute('aria-label', quadrants[choice]);
      pick.setAttribute('aria-description', reason);
      pick.append(el('kbd', '', String(i + 1)), el('strong', '', quadrants[choice]), el('span', '', reason));
      matrix.append(pick);
    });
    const keys = el('div', 'rd-note', 'Swipe left to archive or right to keep the suggestion.' +
      (shortcuts ? ' On the focused card: ← / →, 1–4 to choose, Space to skip.' : ''));
    keys.id = `${panel.id}-keys`;
    panel.append(heading, matrix, el('div', 'rd-note', 'Choices only label work. Nothing starts, gets booked or is sent. Even “Let go” stays open until you archive it.'), keys);
  }

  function render() {
    if (deck.disabled || deck.parentNode !== root) return;
    const today = options.today();
    const items = options.items();
    const list: ReviewCard[] = [];
    let archiveCount = 0, checkCount = 0;
    let last: ReviewCard | undefined;
    for (const item of items) {
      if (item.archived) {
        archiveCount++;
        if (item.id === undo?.id && item.revision === undo.revision) last = item;
        if (view === 'archive') list.push(item);
      } else if (needsCheck(item, today)) {
        checkCount++;
        if (view === 'checks') list.push(item);
      }
    }
    deck.toggleAttribute('data-still', !!options.still?.());
    for (const { key, tab, count } of tabs) {
      tab.tabIndex = view === key ? 0 : -1;
      tab.setAttribute('aria-selected', String(view === key));
      if (key === view) panel.setAttribute('aria-labelledby', tab.id);
      if (key === 'checks' || key === 'archive') count.textContent = String(key === 'checks' ? checkCount : archiveCount);
    }
    message.replaceChildren();
    if (last) {
      const archived = last;
      message.append(el('span', '', `Archived: ${archived.title}`), button('Undo archive', () => save(archived, { kind: 'restore' })));
    } else undo = undefined;
    const active = document.activeElement;
    const focused = panel.contains(active);
    panel.replaceChildren();
    if (view === 'archive') showList(list.sort((a, b) => b.archived!.localeCompare(a.archived!)), true, today);
    else if (view === 'checks') showList(list.sort((a, b) => followUpAge(b, today)! - followUpAge(a, today)!), false, today);
    else showReview(items, view, today);
    if (focused && active === search && view === 'archive') search.focus({ preventScroll: true });
    else if (focused) focusNext();
  }
  render();
  return render;
}
