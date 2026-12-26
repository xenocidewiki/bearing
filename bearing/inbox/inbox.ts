import type { Controller } from '../controller.ts';
import type { PersonalPanel } from '../planning/personal/panel.ts';
import type { Capture, Project, Trace, Workspace } from '../desk/workspace.ts';
import {
  byId,
  closePanel,
  escape,
  notify,
  option,
  panel,
  projectPicker,
  revealFocus,
  returnOnCancel,
  sheet,
  submit,
  field,
  filterBox,
  text,
  error,
  invalid,
  type Choice,
} from '../desk/paper.ts';
import { bridge } from './bridge.ts';
import { acceptedProject, acceptCapture, acceptTask, suggestedAction } from './receipts.ts';
import { projectTree } from '../projects/tree.ts';
import { finished } from '../projects/steps.ts';

function https(input: string) {
  if (!URL.canParse(input)) return;
  const url = new URL(input);
  if (url.protocol === 'https:' && !url.username && !url.password) return url;
}
function sourceLine(trace?: Trace) {
  const ref = trace?.remote?.record;
  return [
    trace?.via || 'Quick capture',
    ref?.externalId,
    trace?.estimateMinutes ? `${trace.estimateMinutes} min` : '',
    ref?.deadline ? `Due ${ref.deadline}` : '',
    trace?.due ? `Due ${trace.due}` : '',
  ]
    .filter(Boolean)
    .join(' / ');
}
function evidence(trace?: Trace) {
  if (!trace) return '';
  const { remote, description, link, received } = trace;
  const record = remote?.record;
  const href = link && https(link);
  const facts = [
    record?.context,
    record?.importance ? `Priority: ${record.importance}` : '',
    record?.scheduledDate ? `Suggested day: ${record.scheduledDate}` : '',
    record?.dueAt ? `Due ${new Date(record.dueAt).toLocaleString()}` : '',
    received ? `Received ${new Date(received).toLocaleString()}` : '',
    record ? `Revision ${record.version}` : '',
  ];
  return `${description ? `<p class="description">${escape(description)}</p>` : ''}
    ${href ? `<a class="source-link" href="${escape(href.href)}" target="_blank" rel="noopener noreferrer" referrerpolicy="no-referrer">${escape(href.host + href.pathname)} (opens in a new tab)</a>` : ''}
    <small>${facts
      .filter(Boolean)
      .map((s) => escape(s!))
      .join(' / ')}</small>`;
}
export function matchesSource(trace: Trace | undefined, term: string) {
  return (
    !!trace &&
    `${sourceLine(trace)} ${trace.link ?? ''} ${trace.remote?.record.title ?? ''} ${trace.description ?? ''}`
      .toLowerCase()
      .includes(term)
  );
}

export function taskSource(p: Project, index: number) {
  const task = p.steps[index];
  const trace = task.trace ?? p.trace;
  if (!trace) return '';
  const original = trace.remote?.record.title;
  const own = !!task.trace;
  return `<details class="task-source" data-owner="${escape(p.id)}" data-task="${index}">
    <summary>${own ? 'Source' : 'Project source'} · ${escape(sourceLine(trace))}</summary>
    ${original && original !== (own ? task.action : p.title) ? `<p>${escape(original)}</p>` : ''}
    ${evidence(trace)}</details>`;
}

const shelves = { inbox: 'Inbox', later: 'Someday', archive: 'Archive' };
const batch = 50;
type Draft = { text: string; origin?: string };

function matchesCapture(item: Capture, terms: string[]) {
  if (!terms[0]) return true;
  const details = `${item.text} ${item.trace?.description ?? ''} ${sourceLine(item.trace)} ${item.trace?.link ?? ''}`.toLowerCase();
  return terms.every((term) => details.includes(term));
}

export function intake(
  app: Controller,
  schedule: (projectId?: string, captureId?: string, back?: () => void) => void,
  persist: () => void,
  personal: () => void,
  inspect: (project: Project, back: () => void) => void,
  life: PersonalPanel,
) {
  const quick = byId<HTMLFormElement>('quick'),
    thought = byId<HTMLInputElement>('thought');
  const drafts = new WeakMap<Workspace, Draft>();
  const discard = quick.querySelector<HTMLButtonElement>('[data-do=cancelCapture]')!;
  const save = quick.querySelector<HTMLButtonElement>('button[type=submit]')!;
  const captureScope = byId('captureScope');
  let scope = app.state;
  let shared = life.connected;
  let sending = 0;
  let returnTo: HTMLElement | null = null;
  let origin: string | undefined;
  let shelf: Capture['shelf'] = 'inbox',
    expanded = '',
    search = '',
    limit = batch;
  let expires = 0;
  const api = bridge(
    app,
    personal,
    () => {
      update();
      life.syncEvidence();
      const project = app.state.projects.find((p) => p.id === app.state.active)!;
      const available = project.trace || project.steps[project.current].trace;
      byId('source').hidden = !available;
      const peek = panel.querySelector<HTMLDetailsElement>('.task-source');
      if (peek) {
        const owner = app.state.projects.find((p) => p.id === peek.dataset.owner)!;
        const open = peek.open;
        peek.outerHTML = taskSource(owner, Number(peek.dataset.task));
        const updated = panel.querySelector<HTMLDetailsElement>('.task-source');
        if (updated) updated.open = open;
      }
      if (panel.dataset.view === 'source') {
        if (available) byId('sourceDetails').innerHTML = sourceDetails(project);
        else closePanel(false);
      }
    },
    () => show(),
  );
  function count() {
    const n = life.count();
    byId('count').textContent = n ? String(n) : '';
  }
  // A live refresh and a return from a nested editor should restore the same
  // control, even if another capture was inserted before it in the meantime.
  function bookmark(focused: HTMLElement) {
    const scroll = byId('dock').scrollTop;
    const projects = panel.querySelector<HTMLDetailsElement>('.life-project')?.open;
    const dispatch = focused.closest<HTMLElement>('.dispatch')?.dataset.capture;
    const query = focused.id === 'inboxSearch' ? focused as HTMLInputElement : undefined;
    const start = query?.selectionStart, end = query?.selectionEnd, direction = query?.selectionDirection;
    const label = focused.textContent;
    const title = focused.matches('.origin, .dispatch-title') || !focused.getClientRects().length;
    return () => {
      render();
      const details = panel.querySelector<HTMLDetailsElement>('.life-project');
      if (details && projects != null) details.open = projects;
      let next: HTMLElement | undefined | null;
      if (query) next = byId('inboxSearch');
      else if (dispatch) {
        const row = panel.querySelector<HTMLElement>(`[data-capture="${CSS.escape(dispatch)}"]`);
        if (row) {
          if (!title) next = [...row.querySelectorAll<HTMLElement>('a,button,summary')].find(
            (el) => el.textContent === label && el.tagName === focused.tagName,
          );
          next ??= row.querySelector<HTMLButtonElement>('.dispatch-title');
        }
      } else if (!focused.isConnected) {
        next = [...panel.querySelectorAll('button')].find(
          (el) => !el.closest('.dispatch') && el.textContent === label,
        );
      }
      if (next && start != null && end != null && next instanceof HTMLInputElement)
        next.setSelectionRange(start, end, direction ?? undefined);
      if (!quick.hidden && returnTo === focused) returnTo = next ?? null;
      else next?.focus({ preventScroll: true });
      byId('dock').scrollTop = scroll;
      if (panel.contains(document.activeElement)) revealFocus();
    };
  }
  function update() {
    count();
    persist();
    if (panel.dataset.view !== 'inbox') return;
    bookmark(returnTo ?? document.activeElement as HTMLElement)();
  }
  // Capture is an inline command line, independent of the dock. A half-written
  // schedule, proposal or draft remains mounted with its original selection.
  const captureButton = document.querySelector<HTMLElement>('[data-do=capture]')!;
  captureButton.onpointerdown = () => {
    if (quick.hidden) returnTo = document.activeElement as HTMLElement;
  };
  function capture() {
    if (!quick.hidden) return hideCapture();
    returnTo ??= document.activeElement as HTMLElement;
    if (!thought.value) origin = app.state.active;
    thought.setCustomValidity('');
    captureScope.textContent = thought.readOnly ? 'Saving to library…'
      : shared ? 'Shared with Roadmap' : app.sample ? 'Sample only' : 'Private to Bearing';
    quick.hidden = false;
    thought.focus();
  }
  function cancel() {
    thought.value = '';
    if (!quick.hidden) hideCapture();
  }
  function hideCapture(restore = true) {
    if (quick.hidden) return;
    quick.hidden = true;
    if (restore) {
      const target = returnTo && returnTo !== document.body && returnTo.getClientRects().length
        ? returnTo : document.getElementById('panelTitle') ?? captureButton;
      target.focus({ preventScroll: true });
    }
    returnTo = null;
  }
  function canDisconnect() {
    if (!shared || !thought.value.trim()) return true;
    if (quick.hidden) capture();
    else thought.focus();
    notify(thought.readOnly ? 'Wait for your capture to finish saving.' : 'Save or discard this shared capture before disconnecting.');
    return false;
  }
  function changeScope() {
    if (scope === app.state && shared === life.connected) return;
    if (!shared && thought.value) drafts.set(scope, { text: thought.value, origin });
    hideCapture(false);
    scope = app.state;
    shared = life.connected;
    // A library grant is temporary. Never carry its draft to a different
    // connection or offer a private draft for submission to a shared inbox.
    const draft = shared ? undefined : drafts.get(scope);
    if (draft) drafts.delete(scope);
    thought.value = draft?.text ?? '';
    origin = draft?.origin;
    sending++;
    thought.readOnly = save.disabled = discard.disabled = false;
    clearTimeout(expires);
    expanded = search = '';
    shelf = 'inbox';
    limit = batch;
  }
  thought.oninput = () => thought.setCustomValidity('');
  quick.onsubmit = (e) => {
    e.preventDefault();
    const value = thought.value.trim();
    if (!value) {
      thought.setCustomValidity('Write a thought first.');
      thought.reportValidity();
      return;
    }
    if (shared) {
      if (thought.readOnly) return;
      const attempt = ++sending;
      thought.readOnly = save.disabled = discard.disabled = true;
      captureScope.textContent = 'Saving to library…';
      void life.capture(value).then(() => {
        if (attempt !== sending) return;
        cancel();
        count();
        notify('Saved to library inbox.');
      }, (reason) => {
        if (attempt !== sending) return;
        // A network failure isn't a field error: allow retry without editing.
        notify(reason.message);
        if (!quick.hidden) thought.focus();
      }).finally(() => {
        if (attempt !== sending) return;
        thought.readOnly = save.disabled = discard.disabled = false;
        captureScope.textContent = 'Shared with Roadmap';
      });
      return;
    }
    app.state.inbox.unshift({
      id: crypto.randomUUID(),
      text: value,
      origin,
      shelf: 'inbox',
      trace: { received: new Date().toISOString() },
    });
    cancel();
    update();
    notify(app.sample ? 'Saved to sample inbox.' : 'Saved to personal inbox.');
  };
  function sourceDetails(project: Project) {
    function section(kind: string, title: string, trace?: Trace) {
      if (!trace) return '';
      const original = trace.remote?.record.title;
      return `<section><div class="kicker">${kind}</div>
        <strong class="summary">${escape(title)}</strong><div class="source-meta">${escape(sourceLine(trace))}</div>
        ${original && original !== title ? `<p>${escape(original)}</p>` : ''}
        ${evidence(trace)}</section>`;
    }
    const task = project.steps[project.current];
    return section('Task', task.action, task.trace) + section('Project', project.title, project.trace);
  }
  function source(project: Project) {
    sheet(
      'Source',
      (choose) =>
        `<div id="sourceDetails">${sourceDetails(project)}</div><div class="form-actions">${choose('Work', () => app.jump(project.id))}${choose('Inbox', app.inbox)}</div>`,
      undefined,
      'source',
    );
  }
  function edit(back: () => void, item?: Capture) {
    const details = item?.trace;
    const form = sheet(
      item ? 'Edit capture' : 'New task',
      () => `
      ${field('Task', 'idea', item?.text ?? '', 'autofocus required maxlength="240"')}
      <label>Details<textarea name="description" rows="4" maxlength="2000" placeholder="What is needed and why?">${escape(details?.description ?? '')}</textarea></label>
      ${field('Where it came from', 'via', details?.via ?? '', 'maxlength="120" placeholder="Team inbox / ticket 42"')}
      ${field('Due · optional', 'due', details?.due ?? '', 'type="date"')}
      ${field('Reference link', 'link', details?.link ?? '', 'type="url" maxlength="1024" placeholder="https://"')}
      ${field('Estimate in minutes', 'estimate', details?.estimateMinutes?.toString() ?? '', 'type="number" min="1" max="10080" inputmode="numeric"')}
      <div class="form-actions">${submit(item ? 'Save changes' : 'Add to inbox')}</div>`,
      (data) => {
        const title = text(data, 'idea'),
          link = text(data, 'link');
        if (!title) return invalid(form.querySelector<HTMLInputElement>('[name=idea]')!, 'Give this task a name.');
        if (link && !https(link))
          return invalid(form.querySelector<HTMLInputElement>('[name=link]')!, 'Use an HTTPS link without credentials.');
        const task: Capture = item ?? {
          id: crypto.randomUUID(),
          text: title,
          shelf: 'inbox',
          origin: app.state.active,
        };
        task.text = title;
        task.trace = {
          via: text(data, 'via'),
          description: text(data, 'description'),
          link,
          received: details?.received ?? new Date().toISOString(),
          estimateMinutes: Number(text(data, 'estimate')) || undefined,
          due: text(data, 'due') || undefined,
        };
        if (!item) app.state.inbox.unshift(task);
        shelf = task.shelf;
        expanded = task.id;
        if (!matchesCapture(task, search.toLowerCase().trim().split(/\s+/))) search = '';
        count();
        persist();
        render(task.id);
      },
    );
    form.addEventListener('invalid', (event) => {
      const field = event.target as HTMLInputElement;
      if (field.name !== 'idea' && field.name !== 'link') return;
      event.preventDefault();
      invalid(field, field.name === 'idea' ? 'Give this task a name.' : 'Use an HTTPS link without credentials.');
    }, true);
    returnOnCancel(back);
  }
  function addAsTask(item: Capture, destination: string, back: () => void) {
    const tree = projectTree(app.state.projects);
    const row = panel.querySelector('.dispatch.open');
    const neighbor = (row?.nextElementSibling ?? row?.previousElementSibling)?.getAttribute('data-capture');
    const form = sheet(
      'Add as task',
      () => `
      ${projectPicker('Project or subproject', 'project', tree.ordered.map((p) => option(p.id, tree.title(p), destination)).join(''), true)}
      ${field('Task', 'action', item.text, 'required maxlength="240"')}
      <p class="subnote" id="taskDestination" role="status"></p>
      <div class="form-actions">${submit('Add task')}</div>`,
      (data) => {
        const action = text(data, 'action');
        if (!action) return invalid(form.querySelector<HTMLInputElement>('[name=action]')!, 'Name the task first.');
        const id = text(data, 'project');
        const project = app.state.projects.find((p) => p.id === id);
        if (!project) return error('Choose a project or subproject.');
        if (!acceptTask(app.state, item, project, action))
          return error('This item changed or left the inbox. Go back to review it.');
        expanded = '';
        app.refresh();
        render();
        if (neighbor)
          panel
            .querySelector<HTMLElement>(`[data-capture="${CSS.escape(neighbor)}"] .dispatch-title`)
            ?.focus();
        notify(`Task added to ${tree.title(project)}.`);
      },
    );
    returnOnCancel(back);
    const picker = form.querySelector('select')!;
    function preview() {
      const project = tree.ordered[picker.selectedIndex];
      const effect = finished(project) ? 'Reopens this project. ' : '';
      const current = project.id === app.state.active && project.steps[project.current].done;
      byId('taskDestination').textContent =
        `${effect}${current ? 'Becomes current' : 'Keeps your place'}. No time booked.`;
    }
    picker.onchange = preview;
    preview();
  }
  function detail(item: Capture, choose: Choice, back: () => void) {
    const remote = item.trace?.remote;
    const owner = item.origin && app.state.projects.find((project) => project.id === item.origin);
    const accepted = acceptedProject(app.state, item);
    const tree = owner || accepted ? projectTree(app.state.projects) : undefined;
    function file(target: Capture['shelf']) {
      item.shelf = target;
      expanded = '';
      count();
      persist();
      render();
    }
    function accept(start: boolean, first?: string) {
      if (!app.state.inbox.includes(item)) return;
      const project = acceptCapture(app.state, item, first);
      expanded = '';
      count();
      if (start) app.jump(project.id);
      else {
        app.refresh();
        render();
        notify(accepted ? 'Kept in Projects.' : 'Project added. Current task unchanged.');
      }
    }
    if (!accepted && life.reviewing(item))
      return `<div class="expanded">${evidence(item.trace)}${life.triage(item, choose, back)}</div>`;
    const offer = api.live && !accepted ? suggestedAction(item, Date.now()) : undefined;
    if (offer) {
      expires = window.setTimeout(
        () => {
          if (panel.dataset.view === 'inbox') update();
        },
        Math.max(1, Date.parse(offer.issuedAt) + 900001 - Date.now()),
      );
    }
    const suggested = offer?.action
      ? choose(
          'New project with this task',
          async () => {
            if (
              !(await api.sync(true)) ||
              !app.state.inbox.includes(item) ||
              panel.dataset.view !== 'inbox' ||
              expanded !== item.id ||
              suggestedAction(item, Date.now())?.issuedAt !== offer.issuedAt
            ) {
              notify('Suggestion no longer current.');
              return;
            }
            accept(false, offer.action);
          },
          'soft',
        )
      : '';
    return `<div class="expanded">
      ${evidence(item.trace)}
      ${owner ? choose('Desk at capture: ' + escape(tree!.title(owner)), () => inspect(owner, back), 'origin') : ''}
      ${remote && !api.live ? '<small>Saved copy / not connected</small>' : ''}
      ${offer?.action || offer?.intent === 'start' ? `<div class="offer"><small>Suggestion from ${escape(remote!.source)}</small>${escape(offer.action ?? 'Consider working on this now.')} ${suggested}</div>` : ''}
      ${accepted ? `<small>Already in Projects: ${escape(tree!.title(accepted))}</small>` : life.triage(item, choose, back)}
      <details class="life-project"${accepted ? ' open' : ''}><summary>Project actions</summary>
      <div class="form-actions">
        ${accepted ? '' : choose('Add as task… <kbd>A</kbd>', () => addAsTask(item, owner ? owner.id : app.state.active, back), 'soft add-task')}
        ${choose(accepted ? 'Keep in Projects' : 'New project <kbd>N</kbd>', () => accept(false), 'add-work')}
      </div>
      <div class="form-actions">${choose('Schedule today', () => schedule(undefined, item.id, back), 'soft')}${choose('Switch now', () => accept(true))}</div>
      <small>${accepted ? 'Schedule or open this project.' : 'Schedule and Switch create a new project.'} ${app.state.log.running || app.state.timer.left != null ? 'Switching projects ends your round.' : 'Only Switch changes your current work.'}</small>
      </details>
      <div class="sheet-links">${!remote && !accepted ? choose('Edit', () => edit(back, item)) : ''}${shelf !== 'inbox' ? choose('Back to inbox', () => file('inbox')) : ''}${shelf !== 'later' ? choose('Someday', () => file('later')) : ''}${shelf !== 'archive' ? choose('Archive', () => file('archive')) : ''}</div>
      </div>`;
  }
  function render(reveal?: string) {
    clearTimeout(expires);
    let resume: () => void = render;
    const back = () => resume();
    const counts = { inbox: 0, later: 0, archive: 0 };
    const items: Capture[] = [];
    for (const item of app.state.inbox) {
      counts[item.shelf]++;
      if (item.shelf === shelf) items.push(item);
    }
    function row(item: Capture, choose: Choice) {
      const open = item.id === expanded;
      const summary = sourceLine(item.trace);
      const details = item.trace?.description;
      const label = `<span class="source-meta">${escape(summary)}</span><strong>${escape(item.text)}</strong>${!open && details ? `<span class="preview-line">${escape(details)}</span>` : ''}`;
      return `<article data-capture="${escape(item.id)}" class="dispatch${open ? ' open' : ''}">${choose(
        label,
        () => {
          const top = byId('dock').scrollTop;
          expanded = open ? '' : item.id;
          render();
          byId('dock').scrollTop = top;
          const target = panel.querySelector<HTMLElement>(`[data-capture="${CSS.escape(item.id)}"]`);
          if (target) {
            target.querySelector('button')!.focus({ preventScroll: true });
            target.scrollIntoView({
              block: target.offsetHeight > byId('dock').clientHeight - 100 ? 'start' : 'nearest',
            });
          }
        },
        'dispatch-title waypoint',
      )}${open ? detail(item, choose, back) : ''}</article>`;
    }
    // Filter only the letters, not the search control: preserve IME, caret and
    // phone keyboard. Each rendered item registers its actions once per view.
    const letters = new Map<Capture, string>();
    let actions: Choice;
    function matches() {
      const terms = search.toLowerCase().trim().split(/\s+/);
      const entries: string[] = [];
      let more = false;
      for (const item of items) {
        if (!matchesCapture(item, terms)) continue;
        if (entries.length === limit) {
          if (!reveal) {
            more = true;
            break;
          }
          limit += batch;
        }
        if (item.id === reveal) reveal = undefined;
        if (!letters.has(item)) letters.set(item, row(item, actions));
        entries.push(letters.get(item)!);
      }
      return (
        (entries.join('') ||
          `<div class="empty-readout">${search.trim() ? 'Nothing matches this filter.' : '<pre aria-hidden="true">   .      +      .\n      .-----.</pre>Nothing waiting here.'}</div>`) +
        (more
          ? actions('Show more', () => {
              const start = limit;
              limit += batch;
              render();
              panel.querySelectorAll<HTMLElement>('.dispatch-title')[start]?.focus();
            })
          : '')
      );
    }
    const form = sheet(
      'Inbox',
      (choose) => {
        actions = choose;
        return `<div class="shelves">${(Object.keys(shelves) as Capture['shelf'][]).map((s) => choose(`${shelves[s]} <i>${counts[s]}</i>`, () => {
          show(s);
          panel.querySelector<HTMLButtonElement>('.shelves .selected')!.focus();
        }, shelf === s ? 'selected' : '')).join('')}</div>
          <div class="inbox-tools">${filterBox('inboxSearch', 'Task or source', search)}${choose(shelf === 'inbox' ? '+ New' : '+ New in Inbox', () => edit(back), 'soft', shelf === 'inbox' ? 'New task' : 'New in Inbox')}</div>
          <div id="letters">${matches()}</div>
          <div class="key-guide"><span>↑ ↓ browse</span><span>Enter details</span>${choose('Connect library', life.connect)}${choose(api.connected ? (api.live ? 'API connected' : 'API offline') : 'Connect API', api.setup)}</div>`;
      },
      undefined,
      'inbox',
    );
    // The panel's delegated action runs after this form listener. Snapshot
    // the actual trigger, including programmatic clicks from A and N.
    form.addEventListener('click', (event) => {
      const trigger = (event.target as Element).closest<HTMLButtonElement>('.expanded button, .inbox-tools button');
      if (trigger) resume = bookmark(trigger);
    });
    function mark() {
      for (const row of form.querySelectorAll('.dispatch'))
        row.querySelector('button')!.setAttribute('aria-expanded', String(row.classList.contains('open')));
      form.querySelector('.shelves .selected')!.setAttribute('aria-current', 'true');
    }
    mark();
    const field = byId<HTMLInputElement>('inboxSearch');
    let projectsOpen: boolean | undefined;
    field.oninput = () => {
      projectsOpen = form.querySelector<HTMLDetailsElement>('.life-project')?.open ?? projectsOpen;
      search = field.value;
      limit = batch;
      byId('letters').innerHTML = matches();
      mark();
      const details = form.querySelector<HTMLDetailsElement>('.life-project');
      if (details && projectsOpen != null) details.open = projectsOpen;
    };
    form.onkeydown = (event) => {
      if (
        event.isComposing ||
        event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.repeat
      )
        return;
      const letter = (event.target as HTMLElement).closest<HTMLElement>('.dispatch');
      if (!letter) return;
      const key = event.key;
      const enabled = !app.state.noKeys;
      const open = letter.classList.contains('open');
      if (open && enabled && (key === 'a' || key === 'n')) {
        event.preventDefault();
        const task = letter.querySelector<HTMLButtonElement>('.add-task');
        if (task) (key === 'a' ? task : letter.querySelector<HTMLButtonElement>('.add-work')!).click();
      } else if (
        (open && (key === 'ArrowLeft' || (enabled && key === 'h'))) ||
        (!open && (key === 'ArrowRight' || (enabled && key === 'l')))
      ) {
        event.preventDefault();
        letter.querySelector<HTMLButtonElement>('.dispatch-title')!.click();
      }
    };
  }
  function show(next: Capture['shelf'] = 'inbox') {
    shelf = next;
    expanded = search = '';
    limit = batch;
    render();
    void api.sync();
  }
  function reset(restore?: Draft) {
    const pending = thought.value ? { text: thought.value, origin } : undefined;
    cancel();
    origin = restore?.origin;
    if (restore) thought.value = restore.text;
    clearTimeout(expires);
    expanded = search = '';
    shelf = 'inbox';
    limit = batch;
    api.disconnect();
    return pending;
  }
  return { show, resume: render, capture, count, cancel, hideCapture, source, canDisconnect, changeScope, reset,
    setup: api.setup, disconnect: api.disconnect };
}
