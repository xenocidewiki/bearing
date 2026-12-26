import { switchApp, type DeskOverview, type DeskRow, type Reference } from '../../common/navigation/app-switch.ts';
import { escape } from './fields.ts';

// This scope has no edit authority. Each activation asks the live Desk for a
// fresh index; closing the view drops even the rendered task names.
export function deskOverview(root: HTMLElement) {
  root.innerHTML = `<div class="lib-toolbar">
    <h1 tabindex="-1">Desk overview</h1>
    <input type="search" aria-label="Find Desk work" placeholder="Search Desk  /" autocomplete="off">
    <select aria-label="Desk status"><option value="all">All tasks</option><option value="open">Ready</option><option value="waiting">Waiting</option><option value="done">Done</option></select>
    <button class="subtle" data-switch-app="review">Review in Bearing</button>
  </div>
  <p class="desk-scope"></p>
  <div class="desk-index" tabindex="-1"></div>`;
  const heading = root.querySelector('h1')!;
  const list = root.querySelector<HTMLElement>('.desk-index')!;
  const search = root.querySelector('input')!;
  const filter = root.querySelector('select')!;
  const status = root.querySelector('p')!;
  let rows: DeskRow[] = [];
  let sample: boolean | undefined;
  let selected: string | undefined;
  const id = (row: DeskRow) => `${row.kind}:${row.id}`;
  const describe = { waiting: 'Waiting', open: 'Ready', done: 'Done' };
  function render() {
    const term = search.value.trim().toLowerCase();
    const groups = new Map<string, string[]>();
    for (const row of rows) {
      if (filter.value !== 'all' && filter.value !== row.status) continue;
      if (term && !row.title.toLowerCase().includes(term) && !row.project.toLowerCase().includes(term)) continue;
      const name = `${row.kind === 'step' ? 'Desk' : 'Upcoming'} · ${row.project}`;
      if (!groups.has(name)) groups.set(name, []);
      groups.get(name)!.push(`<button type="button" data-local="${escape(id(row))}" ${selected === id(row) ? 'aria-current="true"' : ''}>
        <span data-state="${row.status}">${describe[row.status]}</span><strong>${escape(row.title)}</strong>
        <small>See in Bearing</small></button>`);
    }
    list.innerHTML = [...groups].map(([name, items]) => `<section class="lib-group"><h2>${escape(name)} <span>${items.length}</span></h2>${items.join('')}</section>`).join('')
      || '<p class="blank">No matches in this Desk view.</p>';
  }
  search.oninput = filter.onchange = render;
  list.onclick = event => {
    const key = (event.target as Element).closest<HTMLElement>('[data-local]')?.dataset.local;
    const row = rows.find(item => id(item) === key);
    if (row) switchApp({kind: row.kind, id: row.id});
  };
  return {
    search,
    update(desk: DeskOverview, target?: Reference) {
      const focused = (document.activeElement as HTMLElement)?.dataset.local;
      const scroll = list.scrollTop;
      const reset = sample !== desk.sample || !!target;
      if (reset) {
        search.value = '';
        filter.value = 'all';
        selected = undefined;
      }
      sample = desk.sample;
      rows = desk.rows();
      const scope = desk.sample ? 'Sample day' : 'My day';
      status.textContent = `${scope} · This tab only. Edit in Bearing. Nothing here is copied into the shared library.`;
      if (target && 'id' in target) selected = `${target.kind}:${target.id}`;
      render();
      const key = reset ? selected : focused;
      const button = key ? list.querySelector<HTMLButtonElement>(`[data-local="${CSS.escape(key)}"]`) : null;
      if (reset && selected && !button) status.textContent = 'That task is no longer in the current Desk view.';
      if (button) {
        button.focus({preventScroll:true});
        if (reset) button.scrollIntoView({block:'center'});
      } else if (reset) heading.focus();
      if (!reset) list.scrollTop = scroll;
      else if (!button) list.scrollTop = 0;
    },
    clear() {
      rows = [];
      sample = selected = undefined;
      search.value = status.textContent = '';
      list.replaceChildren();
    },
  };
}
