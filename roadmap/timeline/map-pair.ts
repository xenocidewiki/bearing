import {escape, filterFor, groups, matchingPaths, pathText, work} from '../prototype/model.ts';
import type {Work} from '../facts.ts';
import { focusAfter, navigate, route } from '../prototype/session.ts';
import { optionsAt } from '../prototype/floating.ts';
import { renderTimeline, type Period } from './timeline.ts';

// One workspace and one history entry per comparison. Never duplicate a task,
// inspector, or filter model just to look at a second slice of the roadmap.
const name = (id:string) => id ? pathText(id) : 'All work';
const state = { beside:false, stack:50, side:50 };

export function chooseMap(button:HTMLButtonElement) {
  const choices=groups.filter(g=>!g.parentId && g.id!==route.scope);
  const picker=optionsAt(button,'Open a second roadmap',`<div class="map-picks grid p-1">${choices.map(g=>
    `<button class="rounded-sm px-2.5 py-1.5" data-pair="${escape(g.id)}">${escape(g.title)}</button>`).join('')}</div>`);
  picker.addEventListener('click',event=>{
    const id=(event.target as Element).closest<HTMLElement>('[data-pair]')?.dataset.pair;
    if (!id) return;
    picker.hidePopover();
    changeMap(true,id);
  });
}

export function changeMap(secondary:boolean, id:string) {
  if (id===(secondary?route.scope:route.peer)) {
    document.querySelector<HTMLElement>(`[data-map-choice="${secondary?'primary':'secondary'}"]`)?.focus();
    return;
  }
  focusAfter(secondary?'map-secondary':'map-primary');
  navigate(secondary ? {...route,peer:id,detail:undefined} :
    {...route,scope:id,parent:undefined,filter:{...route.filter,categories:[]},detail:undefined});
}

function tile(scope:string,other:string,secondary:boolean) {
  const title=escape(name(scope));
  const key=secondary?'secondary':'primary';
  const destination=!secondary && route.filter.categories.length===1 ? route.filter.categories[0] : scope;
  const choices=groups.filter(g=>g.id!==other).map(g=>
    `<option value="${escape(g.id)}" ${scope===g.id?'selected':''}>${escape(pathText(g.id))}</option>`);
  if (other!=='unfiled') choices.unshift(`<option value="unfiled" ${scope==='unfiled'?'selected':''}>Unfiled</option>`);
  if (!secondary) choices.unshift(`<option value="" ${scope===''?'selected':''}>All work</option>`);
  return `<section class="grid min-h-0 min-w-0" data-map-tile="${key}" aria-label="${title} roadmap">
    <header class="flex min-w-0 items-center gap-1.5 bg-pane px-1.5 py-1">
      <select aria-label="Project in ${secondary?'second':'first'} map" title="${title}" data-map-choice="${key}" data-focus="map-${key}">${choices.join('')}</select>
      <button class="ml-auto px-2 text-[13px]" data-create-in="${escape(destination)}" data-focus="${secondary?'peer-create':'create'}" title="New task in ${escape(pathText(destination))}">New task</button>
      <button class="grid w-7 place-items-center" data-close-map="${key}" aria-label="Close ${title} map" title="Close ${title}">
        <svg aria-hidden="true" width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5"><path d="m3 3 10 10M3 13 13 3"/></svg>
      </button>
    </header>
    <div class="work-pane" data-map-pane="${key}" data-pan="map:${escape(scope)}" tabindex="-1"></div>
  </section>`;
}

function bindSplit(pair:HTMLElement, flip:HTMLButtonElement) {
  const separator = pair.querySelector<HTMLElement>('[role=separator]')!;
  function layout() {
    const available=pair.clientWidth>=900;
    const side=available && state.beside;
    // Reserve room for the selector, date ruler, group heading and at
    // least one full record in each pane. A ratio alone cannot do that.
    const minimum=side ? 440 : pair.clientWidth<640 ? 275 : pair.clientWidth<852 ? 224 : 192;
    const span=side ? pair.clientWidth : pair.clientHeight;
    const floor=Math.min(50,Math.max(28,Math.ceil(100*(minimum+5)/span)));
    const size=Math.min(100-floor,Math.max(floor,side?state.side:state.stack));
    separator.tabIndex=floor===50 ? -1 : 0;
    separator.setAttribute('aria-disabled',String(floor===50));
    separator.setAttribute('aria-valuemin',String(floor));
    separator.setAttribute('aria-valuemax',String(100-floor));
    flip.hidden=!available;
    flip.textContent=side?'Stack maps':'Side by side';
    pair.classList.toggle('beside',side);
    separator.setAttribute('aria-orientation',side?'vertical':'horizontal');
    separator.setAttribute('aria-valuenow',String(size));
    pair.style.setProperty('--split',size+'%');
  }
  function set(value:number) {
    const key=pair.classList.contains('beside')?'side':'stack';
    state[key]=Math.max(Number(separator.getAttribute('aria-valuemin')),Math.min(Number(separator.getAttribute('aria-valuemax')),Math.round(value)));
    layout();
  }
  flip.onclick=()=>{state.beside=!state.beside;layout();};
  separator.ondblclick=()=>set(50);
  separator.onkeydown=event=>{
    const size=Number(separator.getAttribute('aria-valuenow'));
    const side=pair.classList.contains('beside');
    if (event.key===(side?'ArrowRight':'ArrowDown')) set(size+4);
    else if (event.key===(side?'ArrowLeft':'ArrowUp')) set(size-4);
    else if (event.key==='Home') set(28);
    else if (event.key==='End') set(72);
    else if (event.key==='Enter') set(50);
    else return;
    event.preventDefault();
  };
  separator.onpointerdown=event=>{
    if (!event.isPrimary || event.button!==0 || separator.tabIndex<0) return;
    event.preventDefault();
    separator.focus({preventScroll:true});
    const box=pair.getBoundingClientRect();
    const side=pair.classList.contains('beside');
    const start=Number(separator.getAttribute('aria-valuenow'));
    separator.setPointerCapture(event.pointerId);
    const cancel=()=>{set(start);separator.releasePointerCapture(event.pointerId);};
    const escape=(e:KeyboardEvent)=>{
      if (e.key!=='Escape') return;
      e.preventDefault();e.stopPropagation();cancel();
    };
    window.addEventListener('keydown',escape,true);
    separator.onpointermove=e=>set(100*(side?(e.clientX-box.left)/box.width:(e.clientY-box.top)/box.height));
    separator.onpointercancel=cancel;
    separator.onlostpointercapture=()=>{
      separator.onpointermove=separator.onpointercancel=null;
      window.removeEventListener('keydown',escape,true);
    };
  };
  layout();
  const resize=new ResizeObserver(()=>{if (pair.isConnected) layout(); else resize.disconnect();});
  resize.observe(pair);
  return layout;
}

// A jump names a point on the calendar, not the (possibly clamped) left
// edge of either viewport. Remember what each pane actually displayed so
// that only new user or history scrolls can change that shared point.
function bindCalendarPan(pair:HTMLElement,controls:HTMLElement,period:Period,month:number) {
  const jump=controls.querySelector<HTMLElement>('.tl-jump')!;
  const views=Array.from(pair.querySelectorAll<HTMLElement>('.tl-view'),view=>({
    pan:view.querySelector<HTMLElement>('.tl-pan')!,
    ruler:view.querySelector<HTMLElement>('.tl-axis-pan')!,
    left:0,
  }));
  let anchor=0;
  function align() {
    for (const view of views) {
      const {pan}=view;
      const offset=Math.min(anchor*pan.scrollWidth,pan.scrollWidth-pan.clientWidth);
      if (Math.abs(offset-pan.scrollLeft)>=1) pan.scrollLeft=offset;
      view.left=pan.scrollLeft;
      view.ruler.scrollLeft=view.left;
    }
  }
  function panTo(n:number) {
    const tick=pair.querySelector<HTMLElement>(`.tl-axis [data-tick="${n}"]`)!;
    anchor=tick.offsetLeft/tick.parentElement!.offsetWidth;
    align();
  }
  jump.addEventListener('click',event=>{
    const tick=(event.target as Element).closest<HTMLElement>('[data-tl-pan]')?.dataset.tlPan;
    if (tick) panTo(Number(tick));
  });
  if (period==='year') panTo(month-(month-1)%3);

  function sync() {
    // Restoring a visit can move both panes at once. The farther offset
    // carries more information than the one limited by the wider pane.
    let moved:HTMLElement|undefined;
    for (const {pan,left} of views) {
      const limit=pan.scrollWidth-pan.clientWidth;
      if (Math.abs(pan.scrollLeft-Math.min(left,limit))<1) continue;
      if (!moved || pan.scrollLeft>moved.scrollLeft) moved=pan;
    }
    if (moved) anchor=moved.scrollLeft+moved.clientWidth>=moved.scrollWidth-1 ? 1 : moved.scrollLeft/moved.scrollWidth;
    align();
  }
  const resize=new ResizeObserver(()=>{
    if (!pair.isConnected) return resize.disconnect();
    jump.hidden=views.every(({pan})=>pan.scrollWidth<=pan.clientWidth);
    sync();
  });
  for (const {pan} of views) {
    resize.observe(pan);
    pan.addEventListener('scroll',sync,{passive:true});
  }
}

export function renderPair(root:HTMLElement,period:Period,items:Work[],peer:string) {
  const {scope,month}=route;
  const filter=filterFor(peer);
  const other=work.filter(t=>matchingPaths(t,filter,peer).length);
  root.innerHTML=`<div class="map-tools flex flex-wrap items-center gap-x-4 gap-y-1.5"><button class="subtle ml-auto whitespace-nowrap text-[13px]" data-arrange data-focus="map-arrange"></button></div>
    <div class="map-pair grid flex-1">${tile(scope,peer,false)}
      <div class="grid touch-none place-items-center select-none" role="separator" tabindex="0" aria-label="Resize the first map" aria-valuemin="28" aria-valuemax="72" title="Drag or use arrow keys · Double-click to balance"></div>
      ${tile(peer,scope,true)}
    </div>`;
  const pair=root.querySelector<HTMLElement>('.map-pair')!;
  const controls=root.querySelector<HTMLElement>('.map-tools')!;
  const [first,second]=pair.querySelectorAll<HTMLElement>('[data-map-pane]');
  const layout=bindSplit(pair,controls.querySelector<HTMLButtonElement>('[data-arrange]')!);
  renderTimeline(first,period,scope,items,month,controls);
  renderTimeline(second,period,peer,other,month,controls);
  for (const select of pair.querySelectorAll<HTMLSelectElement>('[data-map-choice]')) {
    select.onchange=()=>changeMap(select.dataset.mapChoice==='secondary',select.value);
  }
  pair.addEventListener('click',event=>{
    const b=(event.target as Element).closest<HTMLElement>('[data-close-map]');
    if (!b) return;
    const keepPrimary=b.dataset.closeMap==='secondary';
    focusAfter('split-map');
    navigate({page:period,scope:keepPrimary?scope:peer,month,filter:keepPrimary?route.filter:filter,parent:keepPrimary?route.parent:undefined});
  });
  bindCalendarPan(pair,controls,period,month);
  return layout;
}