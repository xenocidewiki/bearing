import { designs } from '../worlds/catalog.ts';
import type { Site } from '../worlds/world.ts';
import type { Controller } from '../controller.ts';
import { Display } from '../worlds/display.ts';
import { handoffFor } from '../desk/handoff.ts';
import { matchesSource } from '../inbox/inbox.ts';
import { byId, escape, position, sheet } from '../desk/paper.ts';
import { dayScore, prioritize } from '../planning/priorities.ts';
import { finished, move } from './steps.ts';
import { switchTo } from '../desk/switchboard.ts';
import { projectTree } from './tree.ts';
import type { Project, Step } from '../desk/workspace.ts';

const perChart = 8;

// This is a spatial index of local projects, not inferred project dependencies.
// Names remain native, focusable text, including when the art is unavailable.
export function atlas(
  app: Controller,
  path: (p: Project, step?: Step) => void,
  add: (p: Project) => void,
  initial?: string,
) {
  const state = app.state;
  const place = position('atlas');
  if (initial && initial !== place.id) place.query = '';
  const home = initial ?? place.id ?? state.active;
  const action = initial ? undefined : place.atlasAction;
  delete place.atlasAction;
  const tree = projectTree(state.projects);
  const projects = tree.ordered.filter((p) => !finished(p));
  const open = projects.length;
  let remaining = 0;
  for (const p of projects) for (const step of p.steps) if (!step.done) remaining++;
  const form = sheet(
    'Work atlas',
    () => `
    <div class="atlas-bar"><strong>${open} open ${open === 1 ? 'project' : 'projects'} · ${remaining} ${remaining === 1 ? 'task' : 'tasks'} left</strong>
      <div class="filter-line"><kbd>/</kbd><input id="atlasSearch" type="search" placeholder="Find a project or task" aria-label="Find an open project or task"></div>
    </div>
    <div class="atlas-body">
      <section class="atlas-region" aria-label="Open projects">
        <div class="atlas-strip"><b id="atlasRegion"></b><span id="atlasPages"></span></div>
        <div id="chart"><canvas aria-hidden="true"></canvas><div id="sites"></div></div>
        <button type="button" id="inspectSite" aria-controls="atlasProject"></button>
        <div class="key-guide"><span>${state.noKeys ? '↑↓' : 'J/K'} explore</span><span>Enter inspect</span><span>|&gt; Main work</span><button type="button" data-do="priorities" ${state.closed ? 'hidden' : ''}>Main work <kbd>!</kbd></button></div>
      </section>
      <section id="atlasProject" aria-live="polite"></section>
    </div>`,
    undefined,
    'atlas',
  );
  const chart = byId('chart'),
    sites = byId('sites'),
    detail = byId('atlasProject'),
    pages = byId('atlasPages');
  const search = byId<HTMLInputElement>('atlasSearch');
  const display = new Display(chart.querySelector('canvas')!);
  let matches = projects;
  let index = Math.max(
    0,
    matches.findIndex((p) => p.id === home),
  );
  let page = -1;
  let places: Site[] = [];
  let buttons: HTMLButtonElement[] = [];
  let route: Step[] = [];
  let query = '';
  const matchesProject = (p: Project) => !query || tree.title(p).toLowerCase().includes(query) || matchesSource(p.trace, query);
  const matchesTask = (s: Step) => !s.done && (
    `${s.action} ${s.label} ${s.hint} ${s.waiting ?? ''}`.toLowerCase().includes(query) || matchesSource(s.trace, query)
  );

  function projectInfo() {
    const p = matches[index];
    const inspectLink = byId('inspectSite');
    inspectLink.hidden = !p;
    if (p) inspectLink.textContent = `View tasks · ${tree.title(p)} ↓`;
    if (!p) {
      route = [];
      detail.innerHTML = `<h3>${open ? 'No matches' : 'All paths complete'}</h3><p>${open ? 'Try another project or task.' : 'New work will appear here.'}</p>`;
      return;
    }
    const context = handoffFor(p, state.day);
    const active = p.id === state.active;
    const score = dayScore(state);
    const whole = matchesProject(p);
    let done = 0;
    route = p.steps.filter(s => {
      if (s.done) done++;
      return whole ? !s.done : matchesTask(s);
    });
    const matching = whole ? '' : `${route.length} matching ${route.length === 1 ? 'task' : 'tasks'} · `;
    const line = (label: string, value: string) =>
      value ? `<p class="preview-fact"><b>${label}</b><span>${escape(value)}</span></p>` : '';
    detail.innerHTML = `<div class="atlas-ident"><small>${active ? 'Active project' : 'Preview'} · ${done}/${p.steps.length} done</small><button type="button" data-chart>↑ Map</button></div>
      <h3 tabindex="-1">${escape(tree.title(p))}</h3>
      <div class="sheet-links">
        ${state.closed ? '' : `<button type="button" class="soft" data-add-task${state.noKeys ? '' : ' aria-keyshortcuts="A"'}>Add task <kbd>A</kbd></button>`}
        <button type="button" data-path>Project tasks →</button>
      </div>
      ${line('Goal', p.aim)}${line('Current state', context.now)}${line('Next', context.next)}
      <div class="route-caption">${matching}${!route.length ? 'Last known task done' : state.closed ? 'Still to do' : 'Select a task to switch work'}</div>
      ${!active && !state.closed ? '<p class="subtle stop-switch">Switching projects ends the current round.</p>' : ''}
      ${route
        .map((s, i) => {
          const current = p.steps[p.current] === s;
          const marked = s.rank !== undefined;
          return `<div class="atlas-step" data-index="${i}"><button type="button" class="atlas-open"><i>${s.waiting ? '[-]' : current ? '[@]' : '[ ]'}</i><span>${escape(move(s))}${s.waiting ? `<small>Resume · ${escape(s.waiting)}</small>` : ''}</span></button>
         ${score.won || state.closed ? '' : `<button type="button" class="atlas-toggle" aria-pressed="${marked}" aria-label="${marked ? 'Remove from' : 'Add to'} main work: ${escape(s.action)}">${marked ? '|> Main' : '+ Main'}</button>`}</div>`;
        })
        .join('')}
      ${!route.length ? '<button type="button" class="soft" data-follow>Decide what’s next</button>' : ''}
      ${state.closed ? '<p class="subtle">Reopen the day to work on a task.</p>' : ''}`;
    if (state.closed)
      for (const button of detail.querySelectorAll<HTMLButtonElement>('button:not([data-chart], [data-path])'))
        button.disabled = true;
  }
  let cols = 1;
  function paint() {
    if (!form.isConnected) return;
    const atlas = designs[state.world].atlas;
    byId('atlasRegion').textContent = atlas.region;
    if (!places.length || !display.cols || !display.rows) return;
    const start = page * perChart;
    const height = display.rows / Math.ceil(places.length / cols);
    for (let i = 0; i < places.length; i++) {
      const site = places[i],
        button = buttons[i];
      const r = Math.floor(i / cols),
        c = i % cols;
      const span = display.cols / Math.min(cols, places.length - r * cols);
      const offset = span > 48 ? 0.106 : 0.035;
      site.x = Math.floor((c + 0.5 + Math.sin(2.7 * i + 0.7 * r + 1) * offset) * span);
      site.y = Math.floor((r + 0.5) * height - 2 + Math.cos(2.4 * i + 1) * Math.max(0, height - 19) * 0.2);
      site.selected = start + i === index;
      const p = matches[start + i];
      site.main = p.steps.some((s) => s.rank !== undefined && !s.done);
      button.style.left = `${(100 * (site.x + 0.5)) / display.cols}%`;
      button.style.top = `${(100 * (site.y + 4)) / display.rows}%`;
      button.style.width = `min(24ch,${Math.min(88, (span * (span > 48 ? 74 : 91)) / display.cols)}%)`;
      button.setAttribute('aria-pressed', String(site.selected));
      button.tabIndex = site.selected ? 0 : -1;
      button.querySelector('i')!.textContent = site.main ? '|> ' : '';
    }
    display.begin();
    atlas.draw(display, places);
    // Reserve only the native labels, not a rectangle around each landmark.
    for (const { x, y } of places)
      for (let row = y + 4; row <= y + 9; row++) display.line(x - 13, row, x + 13, row, ' ', '');
    display.flush();
  }
  function layout() {
    const width = chart.clientWidth;
    if (!width) {
      paint();
      return;
    }
    const n = places.length;
    // Leave room for the parent, local name and progress under each landmark.
    const size = Math.min(12, Math.max(7, width / 118));
    cols = Math.max(1, Math.min(4, Math.floor(width / Math.max(142, size * 20)), Math.ceil(n / 2)));
    chart.style.setProperty('--rows', String(Math.ceil(n / cols)));
    const nested = sites.querySelector('.site-parent');
    chart.style.setProperty(
      '--pitch',
      `${Math.max(nested ? 178 : 152, Math.ceil(size * (nested ? 22 : 19)))}px`,
    );
    chart.style.setProperty('--glyph', `${size}px`);
    display.resize(size);
    paint();
  }
  function refreshPage() {
    const nextPage = Math.floor(index / perChart);
    if (nextPage === page) {
      paint();
      return;
    }
    page = nextPage;
    const start = page * perChart;
    const section = matches.slice(start, start + perChart);
    const count = Math.ceil(matches.length / perChart);
    pages.innerHTML =
      count < 2
        ? ''
        : `<button type="button" data-delta="-1" aria-label="Previous region" ${page === 0 ? 'disabled' : ''}>←</button> ${page + 1} / ${count} <button type="button" data-delta="1" aria-label="Next region" ${page + 1 === count ? 'disabled' : ''}>→</button>`;
    places = section.map((p) => ({
      x: 0,
      y: 0,
      active: p.id === state.active,
      selected: false,
      main: false,
      done: p.steps.reduce((n, s) => n + Number(!!s.done), 0),
      total: p.steps.length,
    }));
    sites.innerHTML = section
      .map((p, i) => {
        const s = places[i];
        const name = escape(tree.title(p));
        const progress = `${s.active ? 'Active · ' : ''}${s.done}/${s.total} done`;
        const parent = tree.parent(p);
        return `<button type="button" class="site" data-site="${start + i}" title="${name}" aria-label="${name} · ${progress}">${parent ? `<small class="site-parent">${escape(tree.title(parent))} /</small>` : ''}<span><i></i>${escape(tree.name(p))}</span><small>${progress}</small></button>`;
      })
      .join('');
    buttons = Array.from(sites.querySelectorAll('button'));
    chart.hidden = !section.length;
    layout();
  }
  function focusSite() {
    const button = buttons[index % perChart];
    if (!button) return;
    button.focus({ preventScroll: true });
    button.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }
  function pick(i: number, focus = false) {
    index = i;
    place.id = matches[i]?.id;
    refreshPage();
    projectInfo();
    if (focus) focusSite();
  }
  function inspect() {
    const task = matches[index] && !matchesProject(matches[index])
      ? detail.querySelector<HTMLButtonElement>('.atlas-open:enabled') : null;
    const target = task ?? detail.querySelector<HTMLElement>('h3')!;
    target.focus({ preventScroll: true });
    (task ?? detail).scrollIntoView({ block: task ? 'nearest' : 'start' });
  }
  byId('inspectSite').onclick = inspect;
  sites.onclick = (e) => {
    const node = (e.target as Element).closest<HTMLElement>('[data-site]');
    if (!node) return;
    const i = Number(node.dataset.site);
    if (i !== index) pick(i);
    // A second tap must still land on the map, never on a switch-work action.
    if (e.detail === 0) inspect();
    else node.focus({ preventScroll: true });
  };
  pages.onclick = (e) => {
    const delta = Number((e.target as HTMLElement).dataset.delta);
    if (delta) pick((page + delta) * perChart, true);
  };
  detail.onclick = (e) => {
    const button = (e.target as HTMLElement).closest('button');
    if (!button) return;
    if (button.hasAttribute('data-chart')) return focusSite();
    const project = matches[index];
    if (button.hasAttribute('data-path')) {
      place.atlasAction = 'path';
      return path(project, matchesProject(project) ? undefined : route[0]);
    }
    if (state.closed) return;
    if (button.hasAttribute('data-add-task')) {
      place.atlasAction = 'add';
      return add(project);
    }
    if (button.hasAttribute('data-follow')) return app.jump(project.id);
    const slot = button.closest<HTMLElement>('[data-index]')!;
    const step = route[Number(slot.dataset.index)];
    if (button.classList.contains('atlas-open')) return switchTo(app, { project, step });
    prioritize(state, step, step.rank === undefined ? 'add' : 'drop');
    app.refresh();
    projectInfo();
    paint();
    detail
      .querySelector<HTMLButtonElement>(`[data-index="${slot.dataset.index}"] .atlas-toggle`)
      ?.focus({ preventScroll: true });
  };
  function filter(restore?: string) {
    place.query = search.value;
    query = search.value.trim().toLowerCase();
    matches = query ? projects.filter(p => matchesProject(p) || p.steps.some(matchesTask)) : projects;
    page = -1;
    pick(restore ? Math.max(0, matches.findIndex((p) => p.id === restore)) : 0);
  }
  search.oninput = () => filter(search.value.trim() ? undefined : place.id ?? home);
  form.onkeydown = (e) => {
    if (e.defaultPrevented || e.isComposing || e.altKey || e.metaKey || e.ctrlKey) return;
    const key = e.key.toLowerCase();
    if (e.target === search) {
      if (key === 'escape' && !open && !search.value) return;
      if (key === 'escape' || key === 'enter' || key === 'arrowdown' || key === 'arrowup') {
        e.preventDefault();
        if (key === 'escape' && search.value) {
          search.value = '';
          filter(place.id ?? home);
        }
        if (key === 'arrowup' && matches.length) pick(matches.length - 1, true);
        else focusSite();
      }
      return;
    }
    const target = e.target as HTMLElement;
    const row = target.closest<HTMLElement>('.atlas-step');
    if (key === 'a' && !state.noKeys && !state.closed && matches[index]) {
      e.preventDefault();
      if (!e.repeat) {
        if (row) place.atlasAction = { step: route[Number(row.dataset.index)], toggle: target.classList.contains('atlas-toggle') };
        else if (detail.contains(target)) place.atlasAction = 'add';
        add(matches[index]);
      }
      return;
    }
    if (key === '/' && !state.noKeys) {
      e.preventDefault();
      byId('dock').scrollTop = 0;
      search.focus({ preventScroll: true });
      search.select();
      return;
    }
    if (detail.contains(target)) {
      if (key === 'arrowleft') {
        e.preventDefault();
        focusSite();
      } else if (
        key === 'arrowdown' ||
        key === 'arrowup' ||
        (!state.noKeys && (key === 'j' || key === 'k'))
      ) {
        if (state.closed || !route.length) return;
        e.preventDefault();
        const next = key === 'arrowdown' || key === 'j';
        const pos = row ? Number(row.dataset.index) : next ? -1 : 0;
        const to = (pos + route.length + (next ? 1 : -1)) % route.length;
        detail.querySelector<HTMLButtonElement>(`[data-index="${to}"] .atlas-open`)!.focus();
      }
      return;
    }
    const forward = key === 'arrowright' || key === 'arrowdown' || (!state.noKeys && key === 'j');
    const back = key === 'arrowleft' || key === 'arrowup' || (!state.noKeys && key === 'k');
    if ((forward || back) && matches.length) {
      e.preventDefault();
      pick((index + matches.length + (forward ? 1 : -1)) % matches.length, true);
    }
  };
  if (place.query) {
    search.value = place.query;
    filter(home);
  } else pick(index);
  const resize = new ResizeObserver(() => {
    if (!form.isConnected) {
      resize.disconnect();
      return;
    }
    layout();
  });
  resize.observe(chart);
  const theme = new MutationObserver(() => paint());
  theme.observe(document.documentElement, { attributes: true, attributeFilter: ['data-world'] });
  const exit = new MutationObserver(() => {
    if (form.isConnected) return;
    theme.disconnect();
    resize.disconnect();
    exit.disconnect();
  });
  exit.observe(byId('panel'), { childList: true });
  let control: HTMLButtonElement | null = null;
  if (action && place.id === home && (action === 'path' || !state.closed)) {
    const selector = typeof action === 'object'
      ? `[data-index="${route.indexOf(action.step)}"] ${action.toggle ? '.atlas-toggle' : '.atlas-open'}`
      : action === 'add' ? '[data-add-task]' : '[data-path]';
    control = detail.querySelector<HTMLButtonElement>(selector);
  }
  if (control) control.focus();
  else if (matches.length) focusSite();
  else if (search.value) search.focus();
}
