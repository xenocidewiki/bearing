import {dateLabel,deadlineConflict,escape,outcomes,ownerName,pathText,planned,prerequisiteHint,selected,statusMark,statusName,taskContext,weekLoad,windowLabel,work} from '../prototype/model.ts';
import type {Work} from '../facts.ts';
import {launcher, locationName} from '../prototype/navigation.ts';
import {focusKey,route} from '../prototype/session.ts';

type Dock = 'beside'|'below';
type Tab = 'week'|'kept';
const area = document.getElementById('workarea')!;
const pane = document.getElementById('comparison')!;
const sash = document.getElementById('splitter')!;
const mobile = matchMedia('(max-width:700px)');
let kept = '';
let tab:Tab = 'week';
let preferred:Dock = 'beside';
let visible = false;
let zoom = false;
let touchVisit = false;
let origin = '';
const defaults = {beside:374,below:300};
const size = {...defaults};
const content = () => pane.querySelector<HTMLElement>('.ref-content');
// Keep the 672px map, a scrollbar allowance and the splitter in the work pane.
const sideRoom = () => area.clientWidth-694;
const canDockRight = () => sideRoom()>=size.beside;
const slot = ():Dock => canDockRight()?preferred:'below';
const maximum = (dock:Dock)=> dock==='below' ? Math.max(142,area.clientHeight-245) : Math.max(264,sideRoom());
const limit = (dock:Dock,value:number)=>Math.min(maximum(dock),Math.max(dock==='beside'?264:142,value));

function layout() {
  const dock = slot();
  const canSplit = !mobile.matches && (dock==='beside' || area.clientHeight>=450);
  if (canSplit) touchVisit=false;
  const notRelevant = launcher(route) || (route.page==='week' && tab==='week');
  const open = visible && !notRelevant && (canSplit || touchVisit);
  const alone = open && (zoom || !canSplit);
  pane.hidden = !open;
  sash.hidden = !open || alone;
  area.dataset.dock = !open?'closed':alone?'solo':dock;
  area.toggleAttribute('data-narrow',!canDockRight());
  const view = document.getElementById('canvas')!;
  view.inert = alone;
  // A phone comparison temporarily replaces the task sheet. Release the pane
  // before moving focus; waiting for a resize would leave focus on the toolbar.
  area.inert = !alone && !!document.querySelector('#lens.sheet');
  const length = limit(dock,size[dock]);
  area.style.setProperty('--reference-size',length+'px');
  sash.setAttribute('aria-orientation',dock==='beside'?'vertical':'horizontal');
  sash.setAttribute('aria-valuemin',String(dock==='beside'?264:142));
  sash.setAttribute('aria-valuemax',String(maximum(dock)));
  sash.setAttribute('aria-valuenow',String(length));
  for (const b of pane.querySelectorAll('button[data-place]')) b.setAttribute('aria-pressed',String(b.getAttribute('data-place')===dock));
  const maximize = pane.querySelector('[data-ref=zoom]');
  if (maximize) maximize.textContent=zoom?'Restore':'Maximize';
  const closer = pane.querySelector<HTMLButtonElement>('[data-ref=close]');
  if (closer) {
    const label=alone?`Back to ${route.detail?'task':locationName(route)}`:'×';
    if (closer.textContent!==label) closer.textContent=label;
    closer.setAttribute('aria-label',alone ? label : 'Close comparison');
  }
  for (const b of pane.querySelectorAll<HTMLButtonElement>('[data-ref=more],[data-ref=less]')) {
    const more=b.dataset.ref==='more';
    b.textContent=dock==='beside' ? (more?'Wider':'Narrower') : (more?'Taller':'Shorter');
    b.disabled=zoom || length===(more?maximum(dock):dock==='beside'?264:142);
  }
  const previous = document.querySelector<HTMLElement>('#bar .return');
  if (previous) previous.hidden=alone;
  const button = document.querySelector<HTMLButtonElement>('[data-action=compare]');
  if (!button) return;
  const label = open?'Close reference':(tab==='kept'||(route.page==='week'&&kept))?'Show pinned task':'Compare week';
  button.hidden=launcher(route) || (!open && !kept && route.page==='week');
  button.setAttribute('aria-expanded',String(open));
  button.setAttribute('aria-label',label);
  button.querySelector('span')!.textContent=label;
  button.title=label;
}
function state(t:Work) {
  return `<span class="inline-flex items-center gap-1.5">${statusMark(t.status)}${statusName(t.status)}</span>
    ${t.checkpoint?.priority === 'high' ? '<span class="text-waiting">High priority</span>' : ''}`;
}
function nextAction(t:Work) {
  const dependency=prerequisiteHint(t);
  return `${t.blocker ? `<p class="warn">${escape(t.blocker)}</p>` : ''}${dependency}
    ${!dependency && t.status !== 'done' && t.checkpoint?.next ? `<p class="ref-next"><span class="mr-2 text-accent">Next</span>${escape(t.checkpoint.next)}</p>` : ''}`;
}
function reference(t:Work) {
  const conflict=deadlineConflict(t);
  return `<section class="kept-record grid gap-4">
    <div class="kept-title grid gap-1">
      <p class="text-[13px] text-dim">${escape(taskContext(t))}</p>
      <h2 class="text-[17px] font-semibold"><button data-open="${t.id}" data-focus="ref-open" title="Open task">${escape(t.title)}</button></h2>
      ${(t.alsoIn ?? []).map(id=>`<p class="text-[13px] text-dim">Also in ${escape(pathText(id))}</p>`).join('')}
    </div>
    <dl class="grid content-start gap-x-4 gap-y-2 text-[13px]">
      <dt>Status</dt><dd class="flex flex-wrap items-center gap-x-3">${state(t)}</dd>
      <dt>Owner</dt><dd>${escape(ownerName(t.owner))}</dd>
      ${t.status !== 'done' ? `<dt>Remaining</dt><dd>${t.minutes === undefined ? 'Not estimated' : `${t.minutes} min`}</dd>` : ''}
      <dt>Target</dt><dd>${windowLabel(t)}</dd>
      <dt>Deadline</dt><dd>${t.due ? dateLabel(t.due) : 'No deadline'}${conflict ? `<div class="warn">${conflict === 'planned later' ? 'Planned after deadline' : `Plan ${conflict}`}</div>` : ''}</dd>
    </dl>
    <div class="kept-note grid content-start gap-2.5">
      ${nextAction(t)}
      ${t.checkpoint?.current ? `<p class="text-quiet">${escape(t.checkpoint.current)}</p>` : ''}
      ${t.note ? `<p class="whitespace-pre-wrap">${escape(t.note)}</p>` : ''}
    </div>
  </section>`;
}
function weekLine(t:Work) {
  return `<div class="ref-line grid gap-1 py-3" data-mirror="${t.id}">
    <div class="flex items-baseline justify-between gap-2">
      <button class="min-w-0 text-[15px] font-semibold" data-ref-task="${t.id}" data-focus="ref-task-${t.id}" title="Compare this task">${escape(t.title)}</button>
      ${t.status === 'done' ? '' : `<span class="flex-none font-mono text-[12px] text-quiet">${t.minutes === undefined ? 'No est.' : `${t.minutes} min`}</span>`}
    </div>
    ${nextAction(t)}
    <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-[13px] text-quiet">
      ${state(t)}<span>${escape(ownerName(t.owner))}</span>
      ${t.due ? `<span>Due ${dateLabel(t.due, '2027')}</span>` : ''}
    </div>
    <p class="text-[13px] text-dim">${escape(taskContext(t))}</p>
  </div>`;
}
function week() {
  const load = weekLoad();
  const tasks = new Map<string,Work>();
  for (const t of work) if (planned(t.id)) tasks.set(t.id,t);
  // Mirror plan order, including manual ranking. A shared task appears once.
  let lines = '', missing = '';
  function add(id:string) {
    for (const taskId of selected.get(id)!) {
      const task = tasks.get(taskId);
      if (!task) continue;
      lines += weekLine(task);
      tasks.delete(taskId);
    }
  }
  for (const outcome of outcomes) {
    if (selected.get(outcome.id)!.size) add(outcome.id);
    else missing += `<p class="mt-2">${escape(outcome.title)}</p>`;
  }
  add('');
  return `<section class="ref-week grid gap-4">
    <div class="ref-summary grid content-start gap-1 text-[13px] text-quiet">
      <h2 class="mb-1 text-[17px] font-semibold text-ink">5–11 April</h2>
      <p><strong class="font-mono text-ink">${load.minutes} min</strong> ${load.unestimated ? 'estimated' : 'left'} for me</p>
      ${load.tracked ? `<p>${load.tracked} not assigned to me</p>` : ''}
      ${load.unestimated ? `<p class="warn">${load.unestimated} ${load.unestimated === 1 ? 'task needs' : 'tasks need'} an estimate</p>` : ''}
      <button class="mt-1 justify-self-start text-accent" data-go="week" data-focus="compare-visit">Open my week</button>
    </div>
    <div class="ref-plan min-w-0">
      <h3>Work plan</h3>
      ${lines || '<p class="py-2 text-quiet">No tasks planned.</p>'}
      ${missing ? `<h3 class="warn mt-3">Needs a first action</h3>${missing}` : ''}
    </div>
  </section>`;
}
export function renderComparison() {
  if (!visible) {layout();return;}
  const item = work.find(t=>t.id===kept);
  if (!item) tab='week';
  const name = item ? escape(item.title) : '';
  const scroll = content()?.scrollTop ?? 0;
  const hasTabs=item && route.page!=='week';
  pane.innerHTML = `<div class="ref-head flex flex-wrap items-center gap-1 bg-pane px-2">
    <span class="ref-grip" title="Drag the header to dock beside or below" aria-hidden="true"><i></i></span>
    ${hasTabs?`<button data-ref="week" aria-pressed="${tab==='week'}">My week</button>
      <button data-ref="kept" title="${name}" aria-label="Pinned: ${name}" aria-pressed="${tab==='kept'}">Pinned</button>`:
      `<strong>${tab==='kept'?'Pinned task':'My week'}</strong>`}
    <button data-ref="layout" aria-expanded="false" aria-controls="ref-commands">Layout</button>
    <button data-ref="close" data-focus="ref-close" aria-label="Close comparison" title="Close comparison">×</button></div>
    <div class="ref-commands flex flex-wrap items-center gap-1 bg-pane px-2 py-1" id="ref-commands" hidden><button data-place="beside">Beside</button><button data-place="below">Below</button>
      <button data-ref="less">Narrower</button><button data-ref="more">Wider</button><button data-ref="zoom">Maximize</button><button data-ref="reset">Reset</button></div>
    <div class="ref-content min-h-0 overflow-auto p-4" ${tab==='kept'&&item?`data-pinned-id="${item.id}"`:''}>${tab==='kept' && item?reference(item):week()}</div>`;
  layout();
  content()!.scrollTop=scroll;
}
export function compare(id?:string) {
  if (id) {kept=id;tab='kept';}
  if (route.page==='week' && kept) tab='kept';
  const active = document.activeElement as HTMLElement;
  if (!pane.contains(active)) origin=route.detail?.origin || (id?active?.dataset.focus:'compare') || 'page';
  visible=true; zoom=false; touchVisit=true;
  renderComparison();
  content()!.scrollTop=0;
  if (area.dataset.dock==='solo') focusKey('ref-close')?.focus();
}
export function closeComparison() {
  visible=false; zoom=false; touchVisit=false;
  layout();
  (focusKey('lens-close') ?? focusKey(origin) ?? focusKey('page'))?.focus({preventScroll:true});
}
export function toggleCompare() {
  if (!pane.hidden) closeComparison();
  else {
    compare();
    if (area.dataset.dock!=='solo') pane.querySelector<HTMLElement>('.ref-head [aria-pressed=true], [data-ref=layout]')?.focus();
  }
}
export function leaveComparison() {
  if (zoom || area.dataset.dock==='solo') closeComparison();
}
function dock(side:Dock) {preferred=side; zoom=false; layout();}
function resize(delta:number) {
  const d=slot();
  size[d]=limit(d,limit(d,size[d])+delta);
  layout();
}
pane.addEventListener('click',event=>{
  const b = (event.target as Element).closest('button');
  if (!b) return;
  const {ref,place} = b.dataset;
  if (b.dataset.refTask) {
    compare(b.dataset.refTask);
    focusKey('ref-open')?.focus();
  }
  else if (b.dataset.open) leaveComparison();
  else if (place) dock(place as Dock);
  else if (ref==='layout') {
    const commands=pane.querySelector<HTMLElement>('.ref-commands')!;
    commands.hidden=!commands.hidden;
    b.setAttribute('aria-expanded',String(!commands.hidden));
  }
  else if (ref==='close') closeComparison();
  else if (ref==='week' || ref==='kept') {
    tab=ref; renderComparison(); content()!.scrollTop=0;
    pane.querySelector<HTMLButtonElement>(`[data-ref=${tab}]`)?.focus();
  } else if (ref==='more' || ref==='less') resize(ref==='more'?40:-40);
  else if (ref==='zoom') {zoom=!zoom;layout();}
  else if (ref==='reset') {Object.assign(size,defaults);dock('beside');}
});
pane.addEventListener('keydown',e=>{
  if (e.key!=='Escape') return;
  const layout=pane.querySelector<HTMLButtonElement>('[data-ref=layout][aria-expanded=true]');
  if (layout) {e.preventDefault();layout.click();layout.focus();}
});
sash.addEventListener('keydown',event=>{
  const d = slot();
  const axis = d==='beside'?['ArrowLeft','ArrowRight']:['ArrowUp','ArrowDown'];
  if (!axis.includes(event.key)) return;
  event.preventDefault();
  resize(event.key===axis[0]?24:-24);
});

// Drag the header to dock, the separator to resize. Never interpret an
// incoming task as a layout gesture.
area.addEventListener('pointerdown',event=>{
  const el=event.target as Element;
  const handle = el.closest<HTMLElement>('.ref-head,#splitter');
  if (!handle || el.closest('button') || event.button!==0 || !event.isPrimary || mobile.matches) return;
  event.preventDefault();
  if (handle===sash) sash.focus({preventScroll:true});
  const d=slot(),bounds=area.getBoundingClientRect(),initial=limit(d,size[d]);
  let drop:Dock|undefined;
  handle.setPointerCapture(event.pointerId);
  handle.onpointermove=e=>{
    if (handle===sash) {
      const diff = d==='beside'?event.clientX-e.clientX:event.clientY-e.clientY;
      size[d]=limit(d,initial+diff); layout();
    } else {
      if (Math.hypot(event.clientX-e.clientX,event.clientY-e.clientY)<3) return;
      const x=(e.clientX-bounds.left)/bounds.width,y=(e.clientY-bounds.top)/bounds.height;
      drop=x<0 || y<0 || x>1 || y>1 ? undefined : x>y && canDockRight() ? 'beside' : 'below';
      area.dataset.drop=drop ?? '';
    }
  };
  function cancel(e:KeyboardEvent) {
    if (e.key!=='Escape') return;
    e.preventDefault();e.stopImmediatePropagation();
    if (handle!.hasPointerCapture(event.pointerId)) handle!.releasePointerCapture(event.pointerId);
    end(e);
  }
  window.addEventListener('keydown',cancel,true);
  function end(e:Event) {
    window.removeEventListener('keydown',cancel,true);
    delete area.dataset.drop;
    if (e.type==='pointerup') { if (drop) dock(drop); }
    else if (handle===sash) {size[d]=initial;layout();}
    handle!.onpointermove=handle!.onpointerup=handle!.onpointercancel=handle!.onlostpointercapture=null;
  }
  handle.onpointerup=handle.onpointercancel=handle.onlostpointercapture=end;
});
new ResizeObserver(layout).observe(area);
