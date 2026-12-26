import type { Controller } from '../controller.ts';
import { blockPrefix } from './personal/schedule.ts';
import type { calendar } from './calendar.ts';
import { Itinerary, type Block, type Item, type Plan } from './itinerary.ts';
import { clock, dateKey, minutes, revise, type Capture } from '../desk/workspace.ts';
import { acceptCapture, restoreCapture } from '../inbox/receipts.ts';
import { dayScore } from './priorities.ts';
import { projectTree, type ProjectTree } from '../projects/tree.ts';
import {
  byId,
  error,
  escape,
  field,
  icon,
  option,
  keepEdit,
  position,
  projectPicker,
  returnOnCancel,
  sheet,
  submit,
  text,
  type Choice,
} from '../desk/paper.ts';

const names = {
  work: 'Work',
  meeting: 'Calendar',
  break: 'Break',
  close: 'Wrap up',
  pad: 'Transition',
  gap: 'Free',
};
const range = ({ start, end }: { start: number; end: number }) => `${clock(start)}–${clock(end)}`;

// A break can appear on both sides of a meeting; one meeting band can represent several originals.
function placements(blocks: Block[]) {
  const times = new Map<string, string>();
  for (const block of blocks) {
    for (const id of block.ids) {
      const previous = times.get(id);
      times.set(id, previous ? `${previous}, ${range(block)}` : range(block));
    }
  }
  return times;
}

function dayBar(blocks: Block[], proposed?: string) {
  return `<div class="day-bar" aria-hidden="true">${blocks.map((b) => `<span data-kind="${b.kind}"${proposed && b.ids.includes(proposed) ? ' data-proposed' : ''} style="flex:${b.end - b.start}"></span>`).join('')}</div>`;
}

type Editable = Item & { kind: 'work' | 'break' };

function editable(item: Item): item is Editable {
  return item.kind === 'work' || item.kind === 'break';
}

interface Proposal {
  plan: Plan;
  item?: Editable;
  original?: Item;
}
interface Undo {
  day: string;
  before: (current: Block[], now: number) => Plan;
  after: Plan;
  capture?: Capture;
  id?: string;
  at?: number;
}

// A split break has one editable request but several keyboard destinations.
function legKey(block: Block) {
  return block.kind === 'break' ? `${block.ids[0]}:${block.start}` : block.ids[0] ?? `${block.kind}:${block.start}`;
}

function openings(gaps: Block[], now: number) {
  let total = 0;
  let count = 0;
  let next = '';
  for (const gap of gaps) {
    if (gap.end <= now) continue;
    const start = Math.max(now, gap.start);
    if (!count) next = start === now ? `Open until ${clock(gap.end)}` : `Next ${range(gap)}`;
    total += gap.end - start;
    count++;
  }
  return count ? `${total} min left in ${count} ${count === 1 ? 'gap' : 'gaps'} · ${next}` : 'No openings left today';
}

function placement(item: Item, placed?: string) {
  const request = range(item);
  return placed === request
    ? `${request} · ${item.end - item.start} min`
    : `${placed ? 'Scheduled ' + placed : 'Unplaced'} · Requested ${request}`;
}

export function dayEditor(app: Controller, availability: ReturnType<typeof calendar>) {
  let undo: Undo | undefined;
  let inspected: { minute: number; fromPlan: boolean } | undefined;
  let gaps: Block[] = [];

  function current(day: string, plan: Plan) {
    // A sleeping tab can receive input before its midnight tick runs.
    if (!app.sample && dateKey(new Date()) !== app.state.day) {
      app.refresh();
      return false;
    }
    if (app.state.day === day && app.state.plan === plan) return true;
    show();
    error('The day changed. Pick a time again.');
    return false;
  }

  function restore() {
    if (!undo || !current(undo.day, undo.after)) return;
    const state = app.state;
    // Undo the booking, never the project: it may already have notes, steps or time against it.
    if (undo.capture) restoreCapture(state, undo.capture);
    const { id, at } = undo;
    state.plan = undo.before(availability.layout(state.plan).blocks, Math.floor(app.now()));
    for (const item of state.plan.items) {
      const project = item.project && state.projects.find((p) => p.id === item.project);
      if (project) item.title = project.title;
    }
    undo = undefined;
    app.refresh();
    show(id, at, 'Plan edit undone.');
  }

  function change(
    title: string,
    action: string,
    fields: (choose: Choice, tree: ProjectTree) => string,
    propose: (data: FormData, tree: ProjectTree) => Proposal | string,
    back: (() => void) | undefined,
    capture?: Capture,
  ) {
    const { day, plan, projects } = app.state;
    const tree = projectTree(projects);
    let holds = availability.holds;
    let original = availability.layout(plan).blocks;
    let before = placements(original);
    const form = sheet(
      title,
      (choose) => `
      ${capture ? `<div class="sheet-links">${choose('Day plan', () => { if (!keepEdit()) show(); })}</div>` : ''}
      ${fields(choose, tree)}
      <div id="planPreview" role="status" aria-atomic="true"></div>
      <div class="form-actions">${submit(action)}</div>`,
      (data) => {
        if (!current(day, plan)) return;
        const displayed = result.textContent;
        const minute = Math.floor(app.now());
        const next = preview(data, minute);
        if (!next) return;
        if (displayed !== result.textContent) {
          error('Time moved. Check the new fit before saving.');
          return;
        }
        const state = app.state;
        if (capture) {
          const index = state.inbox.indexOf(capture);
          if (index < 0 || !next.item) {
            error('This capture is no longer waiting.');
            return;
          }
          const project = acceptCapture(state, capture);
          const booking = next.plan.items.find((entry) => entry.id === next.item!.id)!;
          booking.project = project.id;
        }
        const { item, original: prior } = next;
        const at = prior
          ? original.find((b) => b.ids.includes(prior.id))?.start ?? prior.start
          : item && next.blocks.find((b) => b.ids.includes(item.id))?.start;
        undo = {
          day,
          before: Itinerary.undoPoint(original, plan, minute),
          after: next.plan,
          capture,
          id: prior?.id,
          at,
        };
        state.plan = next.plan;
        app.refresh();
        const message = capture ? 'Scheduled. Current work unchanged.'
          : item ? 'Booking saved.' : prior ? 'Block removed.' : 'Work hours saved.';
        show(item?.id, at, message);
      },
    );
    returnOnCancel(back);
    const result = byId('planPreview');
    const apply = form.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    function preview(data: FormData, minute = Math.floor(app.now())) {
      const next = propose(data, tree);
      apply.disabled = true;
      if (typeof next === 'string') {
        result.textContent = next;
        return;
      }
      const { item } = next;
      if (holds !== availability.holds) {
        holds = availability.holds;
        original = availability.layout(plan).blocks;
        before = placements(original);
      }
      next.plan = Itinerary.atEdit(original, next.plan, minute, next.original);
      const { blocks } = availability.layout(next.plan);
      const after = placements(blocks);
      let summary;
      if (item) {
        const placed = after.get(item.id);
        if (!placed) {
          let room = 0;
          for (const b of blocks)
            if (b.kind === 'gap') room = Math.max(room, b.end - Math.max(item.start, b.start));
          result.textContent =
            item.kind === 'work'
              ? `No full ${item.end - item.start} min window. ${room ? `Largest opening from ${clock(item.start)}: ${room} min.` : 'No open time left from that start.'} Try earlier, shorten it or change work hours.`
              : 'No room here. Pick a time inside the day that isn’t already covered.';
          return;
        }
        if (item.kind === 'work' && availability.uncertain && placed !== range(item) && placed !== before.get(item.id)) {
          result.textContent = 'Google Calendar not current. Pick a known opening yourself.';
          return;
        }
        summary = `${availability.uncertain ? 'Check this time yourself: ' : ''}${placement(item, placed)}`;
      } else if (next.original) {
        summary = placement(next.original, before.get(next.original.id));
      } else {
        const open = blocks.reduce((sum, b) => b.kind === 'gap' ? sum + b.end - b.start : sum, 0);
        summary = `${range(next.plan)} · ${open} min unbooked in the day`;
      }
      const shifts = [];
      for (const other of next.plan.items) {
        if (other.id === item?.id) continue;
        const from = before.get(other.id),
          to = after.get(other.id);
        if (from !== to)
          shifts.push(`${escape(tree.label(other))}: ${from ?? 'Unplaced'} → ${to ?? 'Unplaced'}`);
      }
      result.innerHTML = `<p><strong>${summary}</strong></p>${dayBar(blocks, item?.id)}<p class="subnote">${shifts.join('<br>') || 'No other blocks move.'}</p>`;
      apply.disabled = false;
      return { ...next, blocks };
    }
    form.oninput = () => preview(new FormData(form));
    preview(new FormData(form));
  }

  function hours() {
    const plan = app.state.plan;
    change(
      'Work hours',
      'Save hours',
      () => `
      <div class="inline">${field('Start', 'start', clock(plan.start), 'type="time" required autofocus')}${field('End', 'end', clock(plan.end), 'type="time" required')}</div>
      ${field('Minutes before and after calendar busy time', 'pad', String(plan.pad), 'type="number" min="0" required')}
      <p class="subnote">The last 10 minutes are for wrapping up.</p>`,
      (data) => {
        const start = minutes(text(data, 'start')),
          end = minutes(text(data, 'end')),
          pad = Number(text(data, 'pad'));
        if (!(end - start >= 15)) return 'Choose at least 15 minutes within the same day.';
        if (!text(data, 'pad') || !Number.isInteger(pad) || pad < 0 || pad > end - start)
          return 'Use whole minutes from zero up to the length of the day.';
        const items = plan.items.map((item) =>
          item.kind === 'close' ? { ...item, start: end - 10, end } : item,
        );
        return { plan: { start, end, pad, items } };
      },
      show,
    );
  }

  function remove(item: Editable, back: (() => void) | undefined) {
    const plan = app.state.plan;
    const keep = () => edit(item, back);
    change(
      'Remove block?',
      'Remove block',
      (choose, tree) => `
      <p class="stamp">${escape(tree.label(item))}</p>
      ${choose('Keep it', keep, 'soft')}`,
      () => ({ plan: revise(plan, undefined, item.id), original: item }),
      keep,
    );
  }

  function edit(item: Editable, back: (() => void) | undefined, capture?: Capture) {
    const { plan, day } = app.state;
    const { kind, id, project } = item;
    const index = plan.items.findIndex((entry) => entry.id === id);
    const existing = index >= 0;
    const work = kind === 'work';
    const title = `${existing ? 'Edit' : 'Add'} ${names[kind].toLowerCase()}`;
    change(
      title,
      existing ? 'Save changes' : `Schedule ${names[kind].toLowerCase()}`,
      (choose, tree) => {
        const subject = capture
          ? `<p class="stamp">${escape(capture.text)}</p><p class="subnote">Adds to Projects without switching.</p>`
          : work
            ? projectPicker('Project', 'project', tree.ordered
                .filter((p) => !p.steps[p.current].done || (existing && p.id === project))
                .map((p) => option(p.id, tree.title(p) + (p.steps[p.current].waiting ? ' · On hold' : ''), project))
                .join(''))
            : field('Name', 'title', item.title, 'required maxlength="160"');
        const target = existing && project ? tree.byId.get(project) : undefined;
        const here = project === app.state.active;
        const verb = target?.steps[target.current].waiting ? 'Resume held task in' : here ? 'Return to' : 'Switch to';
        const label = here ? verb
          : `<span class="stop-switch">End round &amp; ${verb.toLowerCase()}</span><span class="switch-only">${verb}</span>`;
        return `${subject}<div class="inline">
        ${field('Requested start', 'start', clock(item.start), 'type="time" required autofocus')}
        ${field('Minutes', 'duration', String(item.end - item.start), 'type="number" min="1" required')}</div>
        ${work ? `<label class="tick"><input type="checkbox" name="flexible" ${!existing || item.flexible ? 'checked' : ''}>Allow this block to move earlier</label>` : ''}
        ${
          existing
            ? `<div class="sheet-links">
          ${
            target
              ? choose(`${icon('arrow')} ${label} ${escape(tree.title(target))}`, () => {
                  if (!keepEdit() && current(day, plan)) app.jump(target.id);
                })
              : ''
          }
          ${choose(
            'Remove block',
            () => {
              if (!keepEdit() && current(day, plan)) remove(item, back);
            },
            'danger',
          )}</div>`
            : ''
        }`;
      },
      (data, tree) => {
        const start = minutes(text(data, 'start')),
          duration = Number(text(data, 'duration'));
        if (!Number.isInteger(start) || !Number.isSafeInteger(duration) || duration < 1)
          return 'Choose a start and a whole number of minutes.';
        if (!work && start + duration > 1440)
          return 'Finish by midnight. Choose an earlier start or fewer minutes.';
        const projectId = text(data, 'project');
        const linked = work && !capture ? tree.byId.get(projectId) : undefined;
        const title = work ? (capture?.text ?? linked?.title) : text(data, 'title');
        if (!title) return work ? 'Choose a project.' : 'Give this block a name.';
        const updated: Editable = { kind, id, title, start, end: start + duration };
        if (linked) updated.project = linked.id;
        if (work && data.has('flexible')) updated.flexible = true;
        if (!existing) return { plan: revise(plan, updated, id), item: updated };
        // A calendar refresh may have anchored the request while this form
        // was open. An untouched field must not roll that placement back.
        const original = plan.items[index];
        const items = plan.items.slice();
        items[index] = start === item.start && original.start !== start
          ? { ...updated, start: original.start, end: original.start + duration }
          : updated;
        return { plan: { ...plan, items }, item: updated, original };
      },
      back,
      capture,
    );
  }

  function opening(requested: number, duration: number) {
    const start = Math.max(requested, Math.floor(app.now()));
    if (availability.uncertain) return start;
    // Default to a real opening. Moving existing work should require a visible choice.
    const gap = availability.layout(app.state.plan).blocks.find(
      (block) => block.kind === 'gap' && block.end - Math.max(start, block.start) >= duration,
    );
    return gap ? Math.max(start, gap.start) : start;
  }

  function addBreak(requested = app.state.plan.start) {
    const duration = app.state.timer.short;
    const start = opening(requested, duration);
    edit({ id: crypto.randomUUID(), kind: 'break', title: names.break, start, end: start + duration }, show);
  }

  function create(requested: number, project: string, capture?: Capture, back?: () => void) {
    if (!capture) {
      const { projects } = app.state;
      const target = projects.find((p) => p.id === project)!;
      if (target.steps[target.current].done) {
        const available = dayScore(app.state).first?.project
          ?? projects.find((p) => !p.steps[p.current].done && !p.steps[p.current].waiting)
          ?? projects.find((p) => !p.steps[p.current].done);
        if (!available) {
          sheet('No open tasks', () => `<p>Add a task before scheduling work.</p>
            <div class="form-actions"><button type="button" class="primary" data-do="addStep">Add task</button><button type="button" data-do="newProject">New project</button></div>`);
          returnOnCancel(back ?? show);
          return;
        }
        project = available.id;
      }
    }
    const duration = capture?.trace?.estimateMinutes ?? app.state.pace;
    const start = opening(requested, duration);
    edit(
      { id: crypto.randomUUID(), kind: 'work', title: names.work, start, end: start + duration, project },
      back ?? (capture ? app.inbox : show),
      capture,
    );
  }

  function add(projectId?: string, captureId?: string, back?: () => void) {
    const { inbox, active, plan } = app.state;
    const capture = captureId ? inbox.find((item) => item.id === captureId) : undefined;
    if (captureId && !capture) {
      (back ?? app.inbox)();
      return;
    }
    create(plan.start, projectId ?? active, capture, back);
  }

  function inspect(block: Block | undefined, t: number, fromPlan = false) {
    const id = block?.ids[0];
    if (id?.startsWith(blockPrefix)) return app.inspectBlock(id.slice(blockPrefix.length));
    const { plan } = app.state;
    t = Math.floor(t);
    inspected = { minute: t, fromPlan };
    if (block) position('plan').id = legKey(block);
    if (!block || block.kind === 'close' || block.kind === 'pad' || block.kind === 'gap') {
      const free = block?.kind === 'gap';
      const detail = !block
        ? `Outside work hours · ${range(plan)}`
        : free
          ? availability.uncertain
            ? 'Google Calendar unverified. Check before planning here.'
            : `${block.end - t} min free from here.`
          : block.kind === 'close'
            ? 'The last 10 minutes are for wrapping up.'
            : 'Time to switch around calendar busy time.';
      sheet(
        `${clock(t)} · ${block ? names[block.kind] : 'Off hours'}`,
        (choose) => `
        ${block ? `<p class="summary">${range(block)} · ${block.end - block.start} min</p>` : ''}
        <p>${detail}</p>
        ${free ? `<div class="sheet-links">${choose('Schedule work', () => create(t, app.state.active), 'soft')}${choose('Schedule break', () => addBreak(t))}</div>` : ''}
        <div class="form-actions">${choose('Work hours', hours)}${choose('Whole day', show)}</div>`,
        undefined,
        'plan',
        fromPlan ? 'page' : 'drawer',
      );
      if (fromPlan) returnOnCancel(show);
      return;
    }
    if (block.kind !== 'meeting') {
      const item = plan.items.find((entry) => entry.id === block.ids[0]);
      if (item && editable(item)) edit(item, fromPlan ? show : undefined);
      else show();
      return;
    }
    const source = app.sample ? 'Sample calendar' : 'Google Calendar';
    sheet(
      'Busy time',
      (choose) => `<p>${source} · ${block.end - block.start} min</p>
      ${
        block.ids.length > 1
          ? availability.holds
              .filter((item) => item.start < block.end && item.end > block.start && block.ids.includes(item.id))
              .map((item) => {
                const start = Math.max(block.start, item.start);
                const end = Math.min(block.end, item.end);
                return `<p class="stamp">${app.sample ? escape(item.title) : 'Busy'} · ${range({ start, end })}</p>`;
              })
              .join('')
          : `<p class="stamp">${app.sample ? escape(block.title) : 'Busy'} · ${range(block)}</p>`
      }
      <p class="subnote">Read only.${app.sample ? '' : ' Make changes in Google Calendar.'}</p>
      <div class="form-actions">${app.sample ? '' : choose('Calendar connection', availability.show)}${choose('Whole day', show)}</div>`,
      undefined,
      'plan',
      fromPlan ? 'page' : 'drawer',
    );
    if (fromPlan) returnOnCancel(show);
  }

  function show(focusId?: string, at?: number, confirmation?: string) {
    inspected = undefined;
    const { plan, day } = app.state;
    const now = Math.floor(app.now());
    if (undo && (undo.day !== day || undo.after !== plan)) undo = undefined;
    const { blocks } = availability.layout(plan);
    const tree = projectTree(app.state.projects);
    const placed = new Set<string>();
    for (const block of blocks) for (const id of block.ids) placed.add(id);
    const missing = plan.items.filter((i) => !placed.has(i.id));
    const requests = new Map<string, Item>();
    for (const item of plan.items) requests.set(item.id, item);
    gaps = blocks.filter((b) => b.kind === 'gap');
    const place = position('plan');
    const cursor = focusId ?? (at === undefined ? place.id : undefined);
    const unplaced = missing.find((item) => item.id === cursor);
    let selected = blocks.findIndex((b) => legKey(b) === cursor);
    if (focusId && selected < 0) {
      selected = blocks.findIndex((b) => b.ids.includes(focusId) && legKey(b) === place.id);
      if (selected < 0) selected = blocks.findIndex((b) => b.ids.includes(focusId));
    }
    if (selected < 0 && !unplaced) {
      const t = at ?? now;
      selected = blocks.findIndex((b) => b.end > t);
      if (selected < 0) selected = blocks.length - 1;
    }
    if (unplaced) place.id = unplaced.id;
    else if (selected >= 0) place.id = legKey(blocks[selected]);
    const form = sheet(
      'Day plan',
      (choose) => {
        const receipt = `<div class="plan-receipt"><span role="status">${confirmation ?? ''}</span>
          ${undo ? choose(`${icon('undo')} Undo plan edit`, restore, 'soft') : ''}
          ${undo?.capture ? '<small>Undo returns the capture and keeps the project.</small>' : ''}</div>`;
        return `<div class="plan-layout">
      <div class="plan-tools">
      <div class="plan-clock"><span>Now <time id="planTime">${clock(now)}</time></span>${choose('Upcoming', app.upcoming, 'soft')}</div>
      ${availability.uncertain
        ? '<p class="subnote">Google Calendar not current. Check openings yourself.</p>'
        : `<p class="summary" id="planOpen">${openings(gaps, now)}</p>`}
      ${dayBar(blocks)}
      <div class="sheet-links">${choose('Schedule work', add, 'soft')}${choose('Schedule break', addBreak)}${app.state.closed ? '' : '<button type="button" data-do="priorities">Main work <kbd>!</kbd></button>'}</div>
      <div class="sheet-links">${choose(`${icon('settings')} Work hours · ${range(plan)}`, hours)}
        ${choose(`${icon('calendar')} Google Calendar`, availability.show)}</div>
      ${undo && !confirmation ? receipt : ''}
      ${
        missing.length
          ? `<h3 class="kicker">Unplaced · choose a new time</h3>${missing
              .map((item) => {
                const row = `<div class="row" data-entry="${escape(item.id)}" data-kind="${item.kind}"><span class="swatch"></span>
                ${choose(
                  `${escape(tree.label(item))}<small>${range(item)} · ${item.end - item.start} min requested</small>`,
                  () => {
                    if (!current(day, plan)) return;
                    place.id = item.id;
                    if (editable(item)) edit(item, show);
                    else hours();
                  },
                  `main waypoint${unplaced === item ? ' picked' : ''}`,
                )}</div>`;
                return confirmation && unplaced === item ? `<div class="plan-result">${row}${receipt}</div>` : row;
              })
              .join('')}`
          : ''
      }
      </div>
      <div class="plan-agenda">
      <div class="time-route">
      ${blocks
        .map((block, index) => {
          const active = block.start <= now && now < block.end;
          const label =
            block.kind === 'gap'
              ? availability.uncertain
                ? 'Unverified'
                : 'Free time'
              : block.kind === 'meeting'
                ? block.ids.length > 1
                  ? 'Combined busy time'
                  : app.sample
                    ? block.title
                    : 'Busy time'
                : tree.label(block);
          const kind = names[block.kind];
          const duration = block.end - block.start;
          const item = requests.get(block.ids[0]);
          const requested = item && (item.start !== block.start || item.end !== block.end)
            ? ` · Requested ${range(item)}` : '';
          const row = `<span class="leg-clock"><time>${clock(block.start)}</time><time>${clock(block.end)}</time></span>
          <i class="leg-point" aria-hidden="true"></i>
          <span class="leg-name">${escape(label)}<small><span ${active ? '' : 'hidden'}>Now · </span>${kind !== label && block.ids.length === 1 ? kind + ' · ' : ''}${duration} min${requested}</small></span>`;
          const leg = `<div class="row${active ? ' selected' : ''}" ${active ? 'aria-current="time"' : ''} data-leg="${index}" data-entry="${escape(legKey(block))}" data-kind="${block.kind}">
          ${choose(
            row,
            () => {
              if (!current(day, plan)) return;
              const t = Math.floor(app.now());
              inspect(block, block.start <= t && t < block.end ? t : block.start, true);
            },
            `waypoint leg-button${selected === index ? ' picked' : ''}`,
          )}</div>`;
          return confirmation && selected === index ? `<div class="plan-result">${leg}${receipt}</div>` : leg;
        })
        .join('')}</div></div></div>`;
      },
      undefined,
      'plan',
    );
    form.addEventListener('focusin', (e) => {
      const entry = (e.target as Element).closest<HTMLElement>('[data-entry]');
      if (entry) place.id = entry.dataset.entry;
    });
    // In the stacked layout, scrolling straight to Now hides all scheduling
    // actions. Only a first visit starts at the top; edits retain their row.
    if (!cursor && at === undefined && !confirmation &&
        getComputedStyle(form.querySelector('.plan-layout')!).display === 'block') {
      byId('panelTitle').focus({ preventScroll: true });
      byId('dock').scrollTop = 0;
    }
    // Reveal both the changed row and Undo after the shared sheet restores its scroll.
    if (confirmation) queueMicrotask(() => {
      form.querySelector('.plan-result')?.scrollIntoView({ block: 'nearest' });
    });
  }

  function updateClock(minute: number, index: number) {
    const stamp = document.getElementById('planTime');
    if (!stamp || stamp.textContent === clock(minute)) return;
    stamp.textContent = clock(minute);
    const summary = document.getElementById('planOpen');
    if (summary) summary.textContent = openings(gaps, minute);
    for (const row of byId('panel').querySelectorAll<HTMLElement>('[data-leg]')) {
      const active = Number(row.dataset.leg) === index;
      row.classList.toggle('selected', active);
      if (active) row.setAttribute('aria-current', 'time');
      else row.removeAttribute('aria-current');
      row.querySelector<HTMLElement>('small span')!.hidden = !active;
    }
  }

  // Refresh the map without dismissing a half-written request or pulling
  // focus away from the draft. A changed preview requires a second submit.
  function update() {
    const preview = document.getElementById('planPreview');
    if (preview) {
      preview.textContent = 'Calendar changed. Check the fit again.';
      const apply = preview.closest('form')!.querySelector<HTMLButtonElement>('button[type=submit]')!;
      apply.disabled = false;
      return;
    }
    const panel = byId('panel');
    if (panel.dataset.view !== 'plan') return;
    const dock = byId('dock');
    const scroll = dock.scrollTop;
    const focus = panel.contains(document.activeElement) ? document.activeElement?.textContent : null;
    if (!inspected) show();
    else {
      const { minute, fromPlan } = inspected;
      const at = availability.layout(app.state.plan).blocks.find((b) => b.start <= minute && minute < b.end);
      // A refreshed inspection must never launch an edit on the user's behalf.
      if (at?.kind === 'work' || at?.kind === 'break') show(undefined, minute);
      else inspect(at, minute, fromPlan);
    }
    if (focus)
      Array.from(panel.querySelectorAll('button'))
        .find((b) => b.textContent === focus)
        ?.focus({ preventScroll: true });
    dock.scrollTop = scroll;
  }

  return {
    show,
    update,
    updateClock,
    inspect,
    add,
    reset: () => {
      undo = undefined;
    },
  };
}
