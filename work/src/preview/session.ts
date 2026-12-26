import type {Status} from '../roadmap/facts.ts';

export type Page = 'inbox' | 'week' | 'followups' | 'projects' | 'month' | 'quarter' | 'year' | 'table' | 'board' | 'connections';
export type Filter = {text:string;owner:string;status:string;tag:string;timing:string;categories:readonly string[]};
export type Detail = {id:string;destination:string;origin:string;field?:string;placement?:string;seedStatus?:Status};
type ParentScope = {scope:string; categories:readonly string[]; previous?:ParentScope};
export type Route = {page:Page;scope:string;subject?:string;unavailable?:'scope'|'comparison';peer?:string;month:number;filter:Filter;taskFilter?:Filter;parent?:ParentScope;detail?:Detail};
export const noFilters = ():Filter => ({text:'',owner:'',status:'',tag:'',timing:'',categories:[]});
export const pages:Page[] = ['inbox','week','followups','projects','month','quarter','year','table','board','connections'];
export const viewport = document.getElementById('viewport')!;
const canvas = ()=>document.getElementById('canvas')!;

export type Selection = [number,number,'forward'|'backward'|'none'];
export function selection(node:Element|null):Selection|undefined {
  if ((node instanceof HTMLInputElement || node instanceof HTMLTextAreaElement) && node.selectionStart!==null) {
    return [node.selectionStart,node.selectionEnd!,node.selectionDirection ?? 'none'];
  }
}
export function focusAt(node:HTMLElement,range?:Selection) {
  node.focus({preventScroll:true});
  if (range && (node instanceof HTMLTextAreaElement || node instanceof HTMLInputElement) && node.selectionStart!==null &&
      (node.selectionStart!==range[0] || node.selectionEnd!==range[1] || node.selectionDirection!==range[2])) node.setSelectionRange(...range);
}

type Cursor = {anchor:string;range?:Selection};
type Place = Cursor & {
  route:Route; surface:number; previous?:Place; top:number; lensTop:number;
  pans:Map<string,[number,number]>; folds:Map<string,boolean>;
};
const places = new Map<number,Place>();
let serial = 0;
let place:Place;
let nextFocus = '';
let nextSelection: Selection | undefined;
let painted = 0;
let paint:(detailOnly:boolean)=>void;
export let route:Route;

// A draft follows the task across views. Its position belongs to the draft,
// not the page the person happens to visit when they resume it.
const cursors = new WeakMap<object,Cursor>();
let editor:object|undefined;
function rememberCursor(node:Element|null) {
  if (!editor || !(node instanceof HTMLElement) || !node.dataset.focus || !node.closest('#edit-task')) return;
  if (node.matches('input,textarea,select')) cursors.set(editor,{anchor:node.dataset.focus,range:selection(node)});
}
export function trackEditor(form:HTMLFormElement,draft:object) {
  editor = draft;
  for (const control of form.querySelectorAll<HTMLElement>('[name]')) control.dataset.focus ??= 'edit-'+control.getAttribute('name');
  form.addEventListener('focusout',e=>rememberCursor(e.target as Element));
}
function savedCursor() { return editor && cursors.get(editor); }
function address(next:Route) {
  if (next.unavailable) return location.hash;
  const query = new URLSearchParams();
  if (next.scope && !['week','inbox','followups'].includes(next.page)) query.set('scope',next.scope);
  if (next.month!==4 && ['quarter','month','year'].includes(next.page)) query.set('at',String(next.month));
  if (next.peer) query.set('with',next.peer);
  if (next.page==='connections' && next.subject) query.set('task',next.subject);
  return '#' + next.page + (query.size ? '?' + query : '');
}
export function focusAfter(key:string,range?:Selection) { nextFocus=key; nextSelection=range; }
export function focusKey(key:string) {
  return document.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`);
}
function surfacePlace() {
  let at=place;
  while (at.route.detail && at.previous) at=at.previous;
  return at;
}
export function surfaceRoute() { return surfacePlace().route; }
export function selectGraphTask(id:string) {
  surfaceRoute().subject=route.subject=id;
  history.replaceState(history.state,'',address(route));
}
export function previousRoute() { return surfacePlace().previous?.route; }
export function parentTask() { return place.previous?.route.detail?.id; }

// Each project switch restores the last work surface, never an old editor.
// A fresh history entry keeps browser Back pointed at the other project.
const lastProject=new Map<string,Place>();
export function rememberProject(id:string) {
  if (!route.detail) lastProject.set(id,place);
}
export function lastView(id:string) {return lastProject.get(id)?.route;}
// A visit can outlive a just-created category. Undo must not leave Back, a
// filter or a project shortcut pointing at a destination that no longer exists.
export function forgetGroup(id:string,parent:string) {
  lastProject.delete(id);
  for (const {route:r} of places.values()) {
    if (r.scope===id) {r.scope=parent;r.parent=r.parent?.previous;}
    if (r.peer===id || r.peer===r.scope) delete r.peer;
    for (const filter of [r.filter,r.taskFilter]) {
      if (filter?.categories.includes(id)) filter.categories=filter.categories.filter(g=>g!==id);
    }
    if (r.detail?.destination===id) r.detail.destination=parent;
  }
  history.replaceState(history.state,'',address(route));
}
export function revisitProject(id:string) {
  const saved=lastProject.get(id);
  if (!saved) return false;
  remember();
  create({...saved.route,filter:{...saved.route.filter}});
  place.pans=new Map(saved.pans);
  place.folds=new Map(saved.folds);
  place.top=saved.top;
  place.anchor=saved.anchor;
  place.range=saved.range;
  render(true);
  return true;
}
function remember() {
  place.top = canvas().scrollTop;
  place.lensTop = document.getElementById('lens')?.scrollTop ?? 0;
  const active = document.activeElement;
  rememberCursor(active);
  if (active instanceof HTMLElement && active.dataset.focus && active.closest('#canvas,#lens')) {
    place.anchor = active.dataset.focus;
    place.range = selection(active);
  }
  for (const el of viewport.querySelectorAll<HTMLElement>('[data-pan]')) {
    if (el.hasAttribute('data-stick-end') && !el.clientHeight) continue;
    const atEnd=el.hasAttribute('data-stick-end') && el.scrollHeight>el.clientHeight && el.scrollHeight-el.clientHeight-el.scrollTop<2;
    place.pans.set(el.dataset.pan!,[el.scrollLeft,atEnd ? -1 : el.scrollTop]);
  }
  for (const el of viewport.querySelectorAll<HTMLDetailsElement>('details[data-fold]')) place.folds.set(el.dataset.fold!,el.open);
}
function render(restore:boolean,force=false) {
  let requested = nextFocus;
  const requestedRange = nextSelection;
  nextFocus = '';
  nextSelection = undefined;
  editor = undefined;
  paint(!force && painted===place.surface);
  painted = place.surface;
  const cursor = restore && savedCursor();
  if (cursor) {
    Object.assign(place,cursor);
    requested = cursor.anchor;
  }
  for (const el of viewport.querySelectorAll<HTMLDetailsElement>('details[data-fold]')) {
    const open = place.folds.get(el.dataset.fold!);
    if (open!==undefined) el.open = open;
  }
  for (const el of viewport.querySelectorAll<HTMLElement>('[data-pan]')) {
    const pan = place.pans.get(el.dataset.pan!);
    if (pan) el.scrollTo(pan[0],pan[1]===-1 ? el.scrollHeight : pan[1]);
  }
  canvas().scrollTop = place.top;
  const lens = document.getElementById('lens');
  if (lens) lens.scrollTop = place.lensTop;
  if (lens?.classList.contains('docked')) {
    canvas().querySelector('[data-current-item]:is([data-card],[data-tbl-item])')?.scrollIntoView({block:'nearest',inline:'nearest'});
  }
  const key = requested || place.anchor;
  const el = lens?.querySelector<HTMLElement>(`[data-focus="${CSS.escape(key)}"]`) ?? focusKey(key);
  const edit = lens?.querySelector<HTMLElement>('#edit-task [data-edit-start]') ??
    lens?.querySelector<HTMLElement>('#edit-task [aria-pressed=true],#edit-task input,#edit-task textarea,#edit-task .choice');
  const target = canvas().inert ? focusKey('ref-close') :
    edit && (key==='lens' || !el) ? edit : el?.getClientRects().length ? el : lens ?? focusKey('page');
  if (!target) return;
  focusAt(target,requestedRange ?? (key===place.anchor?place.range:undefined));
  // A click on the activity strip can happen before another control in the canvas
  // receives focus. Remember the new row, not the form that just disappeared.
  if (requested && target.dataset.focus && target.closest('#canvas,#lens')) {
    place.anchor=target.dataset.focus;
    place.range=selection(target);
  }
  if ((requested || restore) && target!==focusKey('page')) {
    const group=target.closest<HTMLElement>('[data-reveal]');
    const chooser=group?.matches('.wk-chooser,.conn-picker') && target.matches('input,select');
    if (group && chooser) group.scrollIntoView({block:'start',inline:'nearest'});
    else {
      const reveal=group && group.offsetHeight+28<=canvas().clientHeight ? group : target;
      reveal.scrollIntoView({block:'nearest',inline:'nearest'});
    }
  }
}
export function refresh() { remember(); render(false,true); }
export function refreshLens() { remember(); render(false); }
export function changeFilter(change:Partial<Filter>) {
  route.filter={...route.filter,...change};
  // A floating inspector shares its work surface with the underlying visit.
  for (let at=place;at.route.detail && at.previous;at=at.previous) at.previous.route.filter=route.filter;
  refresh();
}

// A task is a history entry over the existing surface. Stepping between two
// titles replaces that entry, so closing a peek never replays a trail of peeks.
function create(next:Route,replace=false) {
  const old = place;
  route = next;
  const id = ++serial;
  place = next.detail && old ? {
    // The inspector may stack paired maps or clamp their horizontal range.
    // Keep the original visit's pan offsets for closing the inspector.
    ...old,route,pans:new Map(old.pans),previous:replace ? old.previous : old,anchor:'lens',range:undefined,lensTop:0,
  } : {route,previous:replace ? undefined : old,surface:id,top:0,lensTop:0,anchor:'page',pans:new Map(),folds:new Map()};
  if (old && !next.detail && (next.peer || old.route.peer) && ['month','quarter','year'].includes(next.page)) {
    // Keys include the scope and time scale. Removing one pane keeps the other in place.
    for (const [key,position] of old.pans) if (key.startsWith('tl:') || key.startsWith('map:')) place.pans.set(key,position);
    for (const [key,open] of old.folds) if (key.startsWith('tl:')) place.folds.set(key,open);
    if (!next.peer) place.top=old.pans.get('map:'+next.scope)?.[1] ?? 0;
    else if (!old.route.peer) place.pans.set('map:'+old.route.scope,[0,old.top]);
  }
  places.set(id,place);
  if (replace) history.replaceState({road:id},'',address(next));
  else history.pushState({road:id},'',address(next));
}
export function navigate(next:Route,returnKey?:string) {
  remember();
  if (returnKey) {
    const prior = route.detail && next.detail ? place.previous! : place;
    prior.anchor = returnKey;
    prior.range = undefined;
    prior.top = place.top;
  }
  create(next,!!route.detail && !!next.detail);
  render(true);
}
export function go(page:Page,scope=route.scope) {
  navigate({...route,page,scope,peer:undefined,detail:undefined});
}
export function openTask(id:string,returnKey?:string,field?:string,destination='',placement?:string,seedStatus?:Status) {
  const origin = returnKey ?? (document.activeElement as HTMLElement|null)?.dataset.focus ?? 'page';
  // Opening a changed record from history returns to the work under it.
  navigate({...route,detail:{id,destination,origin,field,placement,seedStatus}},origin==='result'?undefined:origin);
}
// Following a dependency is a drill-down, unlike sampling the next card on
// the board. Escape returns to the result whose prerequisites we were fixing.
export function followTask(id:string,source:string) {
  remember();
  place.anchor=source;
  const node=canvas().querySelector<HTMLElement>(`[data-open="${CSS.escape(id)}"][data-nav]`);
  create({...route,detail:{id,destination:'',origin:node?.dataset.focus ?? 'page',placement:node?.dataset.placement}});
  render(true);
}
export function back(changed=false) {
  if (changed) painted = 0;
  if (place.previous) history.back();
  else go('projects','');
}
export function returnTo(test:(r:Route)=>boolean) {
  let distance = 1;
  for (let at=place.previous;at;at=at.previous,distance++) {
    if (test(at.route)) { history.go(-distance); return true; }
  }
  return false;
}
// Closing a draft, then visiting another project, cuts its forward history.
// Keep the source visit with the draft so Resume can reconstruct that pair.
export function bookmarkTask() {
  const source = place;
  const original = source.route;
  return () => {
    if (returnTo(r=>r===original)) return;
    remember();
    if (route.detail || place.surface!==source.surface || route.filter!==original.filter) {
      create({...original,detail:undefined});
    }
    place.anchor = original.detail!.origin;
    place.range = undefined;
    place.top = source.top;
    place.folds = source.folds;
    place.pans = source.pans;
    create(original);
    place.lensTop = source.lensTop;
    render(true,true);
  };
}
export function start(renderPage:typeof paint,parse:()=>Route) {
  paint = renderPage;
  history.scrollRestoration = 'manual';
  create(parse(),true);
  window.addEventListener('popstate',event=>{
    remember();
    const saved = places.get(event.state?.road);
    if (saved) {
      place=saved;route=saved.route;
      const url=address(route);
      if (location.hash!==url) history.replaceState(event.state,'',url);
    }
    else create(parse(),true);
    render(true);
  });
  render(true);
}

let persist:(()=>void)|undefined;
export function onCommit(callback:()=>void) { persist=callback; }
const feedback = document.getElementById('feedback')!;
const result = feedback.querySelector<HTMLElement>('[role=status]')!;
const undo = feedback.querySelector<HTMLButtonElement>('#undo')!;
const show = feedback.querySelector<HTMLButtonElement>('#show')!;
const recent=feedback.querySelector<HTMLButtonElement>('#recent')!;
const log=document.getElementById('change-history')!;
const historyUndo=log.querySelector<HTMLButtonElement>('#history-undo')!;
const changes:string[]=[];
const reversals:{message:string;label:string;origin:string;reverse:()=>void}[]=[];
const historyDepth=32;
function nextUndo() {
  const next=reversals.at(-1);
  undo.disabled=!next;
  undo.title=next ? `${next.label}: ${next.message} · ⌘/Ctrl+Z` : 'Nothing to undo';
  undo.setAttribute('aria-label',undo.title);
  historyUndo.hidden=!next;
  if (next) historyUndo.textContent=next.label;
}
log.addEventListener('beforetoggle',event=>{
  if ((event as ToggleEvent).newState!=='open') return;
  const list=log.querySelector('ol')!;
  const next=reversals.at(-1);
  const index=next ? changes.indexOf(next.message):-1;
  list.replaceChildren(...(changes.length ? changes : ['No changes in this visit.']).map((text,i)=>{
    const row=document.createElement('li');
    row.textContent=text;
    if (index===i) row.append(historyUndo);
    return row;
  }));
  if (index<0 && next) {
    historyUndo.textContent=next.label+': '+next.message;
    list.before(historyUndo);
  }
});
function undoChange(keyboard:boolean) {
  const entry=reversals.pop();
  if (!entry) return;
  if (log.matches(':popover-open')) log.hidePopover();
  focusAfter(entry.origin);
  const previous=changes[0];
  entry.reverse();
  // Some moves supply a precise restoration message, including the returned rank.
  if (changes[0]===previous) notify('Undone. '+entry.message);
  const cursor=savedCursor();
  if (cursor) focusAfter(cursor.anchor,cursor.range);
  else if (keyboard && !route.detail) focusAfter('result');
  refresh();
}
undo.onclick=historyUndo.onclick=e=>undoChange(!e.detail);
window.addEventListener('keydown',e=>{
  if (e.defaultPrevented || e.isComposing || e.altKey || e.shiftKey || !(e.ctrlKey || e.metaKey) || e.key.toLowerCase()!=='z') return;
  if ((e.target as Element).closest('input,textarea,select,[contenteditable]') || !reversals.length) return;
  e.preventDefault();
  if (!e.repeat) undoChange(false);
});
type ResultAction={label:string;run:()=>void};
export function notify(message:string,reverse?:()=>void,action?:string|ResultAction,undoLabel='Undo') {
  persist?.();
  changes.unshift(message);
  if (changes.length>historyDepth) changes.pop();
  const origin=(document.activeElement as HTMLElement|null)?.dataset.focus || place.anchor;
  if (reverse) {
    reversals.push({message,label:undoLabel,origin,reverse});
    if (reversals.length>historyDepth) reversals.shift();
  }
  nextUndo();
  feedback.dataset.result='';
  recent.title=message;
  recent.setAttribute('aria-label','Recent changes. '+message);
  result.textContent=message;
  show.hidden=!action;
  const label=typeof action==='object'?action.label:'Open affected task';
  show.title=label;
  show.setAttribute('aria-label',label);
  show.querySelector('span')!.textContent=typeof action==='object'?label:'Open task';
  show.onclick=typeof action==='object'?action.run:action?()=>openTask(action,'result'):null;
}
