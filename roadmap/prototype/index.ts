import {initRetention} from './retention.ts';
import {escape,groupPath,groups,hasFilters,inScope,inWorkspace,matchingPaths,work} from './model.ts';
import {back,changeFilter,focusAfter,focusAt,focusKey,go,navigate,noFilters,notify,openTask,pages,previousRoute,refresh,rememberProject,returnTo,revisitProject,route,selection,start,type Page,type Route,type Selection} from './session.ts';
import type {Status} from '../facts.ts';
import {chooseCategories,filterSummary,recallView,removeView,saveView} from './views.ts';
import {filters,filterFields,renderChooser,renderProjects} from '../projects/projects.ts';
import {editCategory} from '../projects/categories.ts';
import {draftMenu,header,help,launcher,locationName,masthead,projectRail,projectSwitcher,time,workspace,themeControl} from './navigation.ts';
import {renderWeek} from '../review/week.ts';
import {renderConnections} from '../connections/connections.ts';
import {renderFollowUps} from '../review/follow.ts';
import {capture,inboxCount,openCaptured,renderInbox,showPrinter} from '../inbox/inbox.ts';
import {renderTimeline} from '../timeline/timeline.ts';
import {chooseMap,renderPair,changeMap} from '../timeline/map-pair.ts';
import {boardResume,renderBoard} from '../board/board.ts';
import {renderTable} from '../board/table.ts';
import {renderDetail,resumeEdit} from '../projects/detail.ts';
import {anchorPanel} from './floating.ts';
import {closeComparison,compare,leaveComparison,renderComparison,toggleCompare} from '../projects/comparison.ts';

const surface=document.getElementById('surface')!;
const bar=document.getElementById('bar')!;
const feedback=document.getElementById('feedback')!;
const rail=document.getElementById('rail')!;
const canvas=document.getElementById('canvas')!;
const tools=document.getElementById('tools')!;
const narrow=matchMedia('(max-width:1170px)');
const compact=matchMedia('(max-width:1510px)');
const area=document.getElementById('workarea')!;
const useDrawer=()=>narrow.matches || (compact.matches && area.dataset.dock!=='closed');
let collapsed=false;
let menu=false;
let shortcuts=true;
const barSize=new ResizeObserver(([{target}])=>{
  if (target.isConnected) canvas.style.setProperty('--facets-height',target.clientHeight+'px');
});
let lastTime:Page='quarter';
let panel='';
let helpOverCapture:{range?:Selection}|undefined;
let captureDraft='';
let interrupted:{target:HTMLElement;range?:Selection;top:number}|undefined;
let closeTool:(()=>void)|undefined;
let closeLens:(()=>void)|undefined;

function locationRoute():Route {
  const [part,query]=location.hash.slice(1).split('?');
  const args=new URLSearchParams(query);
  const page=pages.find(p=>p===part) ?? 'projects';
  const scope=args.get('scope') || '';
  const month=Number(args.get('at'));
  const second=args.get('with');
  const known=(id:string)=>id==='unfiled'||groups.some(g=>g.id===id);
  const local=!['week','inbox','followups'].includes(page);
  const peer=time(page) && second && second!==scope ? second : undefined;
  const missing=local && scope && !known(scope);
  if (missing || (peer && !known(peer))) {
    return {page:'projects',scope:'',month:4,filter:noFilters(),unavailable:missing?'scope':'comparison'};
  }
  const subject=page==='connections'?work.find(w=>w.id===args.get('task'))?.id:undefined;
  return {page,peer,subject,scope:local?scope:'',month:Number.isInteger(month)&&month>=1&&month<=12?month:4,filter:noFilters()};
}
function layout() {
  const overlay=useDrawer();
  const open=overlay ? menu : !collapsed;
  rail.hidden=!open;
  surface.classList.toggle('with-rail',open&&!overlay);
  surface.classList.toggle('menu-open',open&&overlay);
  const toggle=focusKey('rail-toggle');
  if (!toggle) return;
  toggle.setAttribute('aria-expanded',String(open));
  toggle.setAttribute('aria-label',open?'Hide navigation':'Show navigation');
}
function toggleRail() {
  if (useDrawer()) menu=!menu; else collapsed=!collapsed;
  layout();
  if (useDrawer() && menu) (rail.querySelector<HTMLElement>('button[aria-current=page]') ?? rail.querySelector('button'))?.focus();
  else (surface.querySelector<HTMLElement>('#lens.sheet [data-focus="lens-close"]') ?? focusKey('rail-toggle'))?.focus();
}
let resizePair:(()=>void)|undefined;
let updatingQuery=false;
let searchOrigin='';
canvas.addEventListener('focusin',event=>{
  const target=event.target as HTMLElement;
  if (!target.matches(':focus-visible')) return;
  const pan=target.closest<HTMLElement>('.flow-columns,.mx-pan,.tl-axis-pan,.tl-pan');
  if (!pan || pan.scrollWidth<=pan.clientWidth) return;
  const rect=(target.closest('[data-card],[data-tbl-item]') ?? target).getBoundingClientRect();
  const left=pan.getBoundingClientRect().left+pan.clientLeft+5;
  const right=left+pan.clientWidth-10;
  if (rect.left<left) pan.scrollLeft+=rect.left-left;
  else if (rect.right>right && rect.width<=right-left) pan.scrollLeft+=rect.right-right;
});
function renderWork() {
  const {page,scope,filter,month}=route;
  if (time(page)) lastTime=page;
  const local=workspace(route);
  const items=local ? work.filter(t=>matchingPaths(t).length) : [];
  const filtered=hasFilters(filter);
  const total=filtered && local ? work.filter(t=>inScope(t,scope) || (route.peer && inScope(t,route.peer))).length : items.length;
  const visible=filtered && route.peer ? work.filter(t=>inWorkspace(t)).length : items.length;
  const project=groupPath(scope)[0]?.id;
  if (local && project) rememberProject(project);
  rail.innerHTML=projectRail(lastTime);
  const showQuery=local && page!=='projects';
  barSize.disconnect();
  canvas.style.removeProperty('--facets-height');
  const results=`${local&&filtered?filterSummary(visible,total):''}<div id="page"></div>`;
  if (updatingQuery) {
    // Keep the browser's text editor (IME, caret and undo stack) alive.
    canvas.querySelector('.filter-fields')!.innerHTML=filterFields();
    canvas.querySelector('.facets [data-view-tools]')?.remove();
    canvas.querySelector('.filter-summary')?.remove();
    canvas.querySelector('#page')!.outerHTML=results;
  } else canvas.innerHTML=`${header()}${showQuery?filters():''}${results}`;
  if (showQuery) barSize.observe(canvas.querySelector('.facets')!);
  const root=document.getElementById('page')!;
  if (route.unavailable) {
    root.innerHTML=`<section class="missing-scope">
      <h1 tabindex="-1" data-focus="page">${route.unavailable==='scope'?'Project or category unavailable':'Comparison unavailable'}</h1>
      <p>This link points to a project or category that isn’t in this workspace. Check the project name or return to Projects.</p>
      <button class="primary" data-global="projects">Projects</button>
      <button class="subtle" data-go="table" data-scope="">All work</button>
    </section>`;
  } else if (launcher(route)) renderChooser(root);
  else if (page==='inbox') renderInbox(root);
  else if (page==='week') renderWeek(root);
  else if (page==='followups') renderFollowUps(root);
  else if (page==='projects') renderProjects(root,scope,items);
  else if (page==='connections' && items.length) renderConnections(root,scope,items,route.subject);
  else if (page==='board' && (items.length || boardResume())) renderBoard(root,scope,items,filtered);
  else if (time(page) && route.peer) resizePair=renderPair(root,page,items,route.peer);
  else if (!items.length && (filtered || page!=='table')) root.innerHTML=`<div class="blank">${filtered?'No matching tasks.':'No tasks here yet. Use New task to add the first.'}</div>`;
  else if (page==='table') renderTable(root,scope,items,filtered);
  else if (time(page)) renderTimeline(root,page,scope,items,month);
}
function drawLens() {
  closeLens?.();
  document.getElementById('lens')?.remove();
  for (const node of surface.querySelectorAll('[data-origin]')) {
    node.removeAttribute('data-origin');node.removeAttribute('aria-controls');node.removeAttribute('aria-expanded');
  }
  for (const node of surface.querySelectorAll('[data-linked],[data-current-item]')) {
    node.removeAttribute('data-linked');node.removeAttribute('data-current-item');
  }
  const detail=route.detail;
  if (!detail) return;
  const trigger=focusKey(detail.origin);
  const target=trigger?.getClientRects().length?trigger:focusKey('page')!;
  const occurrence=trigger?.closest<HTMLElement>('[data-tbl-item],[data-card],.wk-block,.direct-task,.follow-line,.review-row');
  if (trigger) {
    trigger.dataset.origin='';trigger.setAttribute('aria-expanded','true');trigger.setAttribute('aria-controls','lens');
    if (occurrence) occurrence.dataset.currentItem='';
  }
  if (detail.id) for (const el of surface.querySelectorAll<HTMLElement>(`[data-open="${CSS.escape(detail.id)}"]:not([data-field]),[data-mirror="${CSS.escape(detail.id)}"]`)) {
    if (el!==trigger && !occurrence?.contains(el)) el.dataset.linked='';
  }
  const lens=document.createElement('section');
  lens.id='lens'; lens.tabIndex=-1; lens.dataset.focus='lens';
  lens.setAttribute('role','dialog');
  lens.setAttribute('aria-label',detail.id?'Task details':'New task');
  surface.append(lens);
  renderDetail(lens);
  if (detail.id && !lens.classList.contains('quick-chooser')) lens.classList.add('record');
  const card=target.closest<HTMLElement>('[data-tbl-item]');
  closeLens=anchorPanel(card ?? target,lens,detail.field||!detail.id?'bottom-start':'right-start',detail);
}
function render(detailOnly:boolean) {
  if (panel) hideTools(false);
  menu=false;
  document.title=locationName(route)+' · Roadmap';
  if (!detailOnly) {resizePair=undefined;leaveComparison();renderWork();}
  bar.innerHTML=masthead(!!captureDraft);
  bar.querySelector('.bar-tools')!.before(feedback);
  layout();renderComparison();drawLens();
  // Docking can stack both maps. Resolve their widths before restoring the
  // saved dates; a ResizeObserver runs only after scrollLeft was clamped.
  resizePair?.();
}
function rememberControl(node:Element|null) {
  if (node instanceof HTMLElement && node!==document.body) interrupted={target:node,range:selection(node),top:canvas.scrollTop};
}
function rememberCapture(value:string) {
  captureDraft=value;
  bar.querySelector('button.capture i')?.toggleAttribute('hidden',!value);
}
function hideTools(restore:boolean) {
  const captureHelp=helpOverCapture;
  helpOverCapture=undefined;
  if (restore && captureHelp) {
    toggleTool('capture');
    focusAt(focusKey('capture-text')!,captureHelp.range);
    return;
  }
  const prev=interrupted;
  panel=''; interrupted=undefined;
  closeTool?.(); tools.replaceChildren();
  for (const el of surface.querySelectorAll('[data-action=capture],[data-action=keys],[data-action=switch],[data-action=drafts]')) el.setAttribute('aria-expanded','false');
  if (!restore) return;
  const old=prev?.target;
  const dest=old?.isConnected ? old : old?.dataset.focus ? focusKey(old.dataset.focus) : null;
  const resume=dest?.getClientRects().length ? dest : focusKey('page')!;
  if (prev) canvas.scrollTop=prev.top;
  focusAt(resume,prev?.range);
  if (resume!==focusKey('page')) resume.scrollIntoView({block:'nearest',inline:'nearest'});
}
function toggleTool(action:string,opener?:HTMLElement) {
  if (panel===action) {hideTools(true);return;}
  helpOverCapture=panel==='capture' && action==='keys' ? {range:selection(focusKey('capture-text')!)} : undefined;
  if (!panel && (!interrupted || (!opener && !document.activeElement?.matches('[data-local-capture]')))) rememberControl(document.activeElement);
  if (panel) {
    closeTool?.();
    for (const el of surface.querySelectorAll(`[data-action="${panel}"]`)) el.setAttribute('aria-expanded','false');
  }
  panel=action;
  const switching=action==='switch';
  const drafts=action==='drafts';
  tools.setAttribute('aria-label',drafts?'Parked drafts':switching?'Switch project':action==='capture'?'Capture to Inbox':'Shortcuts');
  tools.innerHTML=drafts?draftMenu():switching?projectSwitcher():action==='capture'?`<form id="capture"><label>Capture to Inbox<input name="title" value="${escape(captureDraft)}" required pattern=".*\\S.*" data-focus="capture-text" maxlength="2048" autocomplete="off" placeholder="Action, Slack message link, Jira issue or PR…"></label>
    <div><button class="primary">Save to Inbox</button><button type="button" class="link" data-action="cancel-capture">Cancel</button></div></form>`:help(shortcuts);
  const trigger=opener ?? focusKey(action)!;
  trigger.setAttribute('aria-expanded','true');
  closeTool=anchorPanel(trigger,tools,switching?'bottom-start':'bottom-end');
  const initial=action==='capture'?focusKey('capture-text'):(tools.querySelector<HTMLElement>('[aria-current]') ?? tools.querySelector('button'));
  initial?.focus({preventScroll:true});
}
function command(action:string,opener?:HTMLElement) {
  if (action==='rail') toggleRail();
  else if (action==='theme' && opener) {
    document.documentElement.toggleAttribute('data-light');
    opener.innerHTML=themeControl();
  }
  else if (action==='compare') toggleCompare();
  else if (action==='clear') {focusAfter('search');changeFilter(noFilters());}
  else if (action==='cancel-capture') {rememberCapture('');hideTools(true);}
  else if (action==='keys' || action==='capture' || action==='switch' || action==='drafts') toggleTool(action,opener);
}
function visit(page:Page,scope:string,month=route.month,keepFilters=true,level?:'in'|'out') {
  let filter=keepFilters ? route.taskFilter ?? route.filter : noFilters();
  let parent=keepFilters && scope===route.scope ? route.parent : undefined;
  if (level==='in') {
    parent={scope:route.scope,categories:filter.categories,previous:route.parent};
  } else if (level==='out' && route.parent) {
    parent=route.parent.previous;
    if (!filter.categories.length) filter={...filter,categories:route.parent.categories};
  }
  if (scope!==route.scope && filter.categories.length) {
    // A branch cannot carry another branch's category restriction.
    const categories=filter.categories.filter(id=>!scope || (id!==scope && groupPath(id).some(g=>g.id===scope)));
    filter={...filter,categories};
  }
  // Overview shows whole-project progress without losing the task query.
  const peer=keepFilters && time(page) && scope===route.scope ? route.peer : undefined;
  const next={page,scope,month,parent,peer};
  if (page==='projects' && scope) navigate({...next,filter:noFilters(),taskFilter:filter});
  else navigate({...next,filter});
}
// Capture is an interruption, not a visit. Remember selection before a click
// or tab changes it, including when the recording began inside another edit.
surface.addEventListener('focusout',event=>{
  if (!panel && (event.relatedTarget as Element|null)?.matches?.('[data-local-capture]')) rememberControl(event.target as Element);
  const input=event.target;
  if (input instanceof HTMLInputElement && input.matches('.date-entry input')) input.toggleAttribute('data-empty',!input.value && !input.validity.badInput);
});
surface.addEventListener('focusin',event=>{
  if (menu && !(event.target as Element).closest('#rail,#tools,[data-action=rail]')) {menu=false;layout();}
});
document.addEventListener('pointerdown',event=>{
  const target=event.target as Element;
  // WebKit paints today even on an empty date. Show the native segments only
  // once the user starts interacting, not just because we focused an editor.
  if (target.matches('.date-entry input[data-empty]')) target.removeAttribute('data-empty');
  const tool=target.closest('[data-action=capture],[data-action=keys],[data-action=switch],[data-action=drafts]');
  if (panel && !tool && !tools.contains(target)) hideTools(false);
  if (!panel && tool) rememberControl(document.activeElement);
  if (menu && !target.closest('#rail,#tools,[data-action=rail]')) {menu=false;layout();}
});
surface.addEventListener('click',event=>{
  const el=event.target as Element;
  const b=el.closest('button');
  if (event.defaultPrevented) return;
  if (!b) {
    if (route.detail && !el.closest('#lens,#tools,summary,input,select,textarea,label,a,#comparison,#splitter')) back();
    return;
  }
  const d=b.dataset;
  if (d.action) command(d.action,b);
  else if (d.back!==undefined) back();
  else if (d.backVisit!==undefined) {
    const next=previousRoute();
    returnTo(r=>r===next);
  }
  else if (d.global) visit(d.global as Page,'',4,false);
  else if (d.splitMap!==undefined) chooseMap(b);
  else if (d.resumeProject) revisitProject(d.resumeProject);
  else if (d.launch) {
    if (panel==='switch' && route.page==='projects' && route.scope===d.launch && !route.detail && !hasFilters(route.filter)) hideTools(true);
    else visit('projects',d.launch,route.month,false);
  } else if (d.waiting) {
    navigate({page:'board',scope:d.waiting,month:route.month,filter:{...noFilters(),status:'waiting'}});
  } else if (d.categories!==undefined) chooseCategories(b);
  else if (d.editGroup!==undefined) editCategory(b,d.editGroup);
  else if (d.dropFilter || d.dropCategory) {
    focusAfter(d.dropFilter?'filter-'+d.dropFilter:'categories');
    changeFilter(d.dropFilter ? {[d.dropFilter]:''} : {categories:route.filter.categories.filter(id=>id!==d.dropCategory)});
  } else if (d.saveView!==undefined) saveView(b);
  else if (d.recall) recallView(d.recall);
  else if (d.removeView) removeView(d.removeView);
  else if (d.resume) resumeEdit(d.resume);
  else if (d.resumeMove!==undefined) {
    const move=boardResume()!;
    focusAfter('move-'+move.id);
    if (!returnTo(r=>r.page==='board' && r.scope===move.scope && !r.detail)) go('board',move.scope);
  } else if (d.keep) {compare(d.keep);back();}
  else if (d.conversation) {focusAfter(d.conversation);visit('followups','',4,false);}
  else if (d.thread!==undefined) showPrinter();
  else if (d.connect) {
    const subject=work.find(t=>t.id===d.connect)!;
    const inResults=workspace(route) && matchingPaths(subject).length;
    const scope=inResults?route.scope:subject.groupId || 'unfiled';
    navigate({page:'connections',scope,subject:subject.id,filter:inResults?route.filter:noFilters(),month:route.month});
  } else if (d.open) {
    if (route.detail && route.detail.origin===d.focus && route.detail.id===d.open) back();
    else openTask(d.open,d.focus,d.field,'',d.placement);
  } else if (d.weekLink) {focusAfter('week-'+d.weekLink);go('week');}
  else if (d.createIn!==undefined) {
    if (route.detail?.id==='' && route.detail.origin===d.focus) {back();return;}
    focusAfter('edit-title');openTask('',d.focus,undefined,d.createIn==='unfiled'?'':d.createIn,undefined,d.seedStatus as Status|undefined);
  } else if (d.tagFilter!==undefined) {
    focusAfter('filter-tag');changeFilter({tag:d.tagFilter===route.filter.tag?'':d.tagFilter});
  } else if (d.project!==undefined) visit('projects',d.project,route.month,workspace(route));
  else if (d.unfocus!==undefined) {
    if (route.peer) changeMap(false,d.unfocus);
    else visit(route.page,d.unfocus,route.month,true,'out');
  }
  else if (d.scopeLink!==undefined) {
    const pane=b.closest<HTMLElement>('[data-map-pane]');
    if (route.peer) return changeMap(pane?.dataset.mapPane==='secondary',d.scopeLink);
    const drilling=!route.scope || groupPath(d.scopeLink).some(g=>g.id===route.scope);
    visit(route.page,d.scopeLink,route.month,true,drilling?'in':undefined);
  }
  else if (d.go || (d.month && b.closest('.tl'))) {
    const page=(d.go as Page)||route.page;
    visit(page,d.scope ?? route.scope,Number(d.month)||route.month,workspace(route)&&d.scope===undefined);
  }
});
surface.addEventListener('input',event=>{
  const input=event.target as HTMLInputElement;
  if (input.dataset.focus==='capture-text') {input.setCustomValidity('');rememberCapture(input.value);}
  if (input.dataset.focus==='search' && !(event as InputEvent).isComposing) {
    updatingQuery=true;
    try { changeFilter({text:input.value}); } finally { updatingQuery=false; }
  }
});
surface.addEventListener('change',event=>{
  const input=event.target as HTMLInputElement;
  if (input.dataset.filter) changeFilter({[input.dataset.filter]:input.value});
  if (input.id==='shortcut-toggle') {
    shortcuts=input.checked;
    surface.classList.toggle('no-shortcuts',!shortcuts);
  }
});
tools.addEventListener('submit',event=>{
  event.preventDefault();
  const text=captureDraft.trim();
  if (!text) return;
  const result=capture(text);
  if (result?.invalid) {
    const field=tools.querySelector<HTMLInputElement>('input')!;
    field.setCustomValidity(result.message);
    field.reportValidity();
    return;
  }
  rememberCapture('');
  rail.querySelector('.rail-count')!.textContent=String(inboxCount());
  if (panel) hideTools(true);
  if (route.page==='inbox') refresh();
  const pending=result?.requestId;
  notify(result?.message ?? 'Added to Inbox: '+text,result?.undo,
    pending?{label:'Open request',run:()=>openCaptured(pending)}:result?.taskId,'Undo capture');
});
window.addEventListener('keydown',event=>{
  if (event.defaultPrevented || event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
  const active=event.target as HTMLElement;
  if (active.matches('.date-entry input[data-empty]')) active.removeAttribute('data-empty');
  const sheet=event.key==='Tab' && !panel && !menu && !canvas.inert && surface.querySelector<HTMLElement>('#lens.sheet');
  if (sheet) {
    const controls=Array.from(sheet.querySelectorAll<HTMLElement>('button,input,select,textarea,a[href],summary,[tabindex="0"]'))
      .filter(node=>!node.matches(':disabled,[tabindex="-1"]') && !node.closest('[inert]') && node.getClientRects().length);
    const start=controls[0],end=controls.at(-1);
    if (start && end && (!sheet.contains(active) || active===sheet || active===(event.shiftKey?start:end))) {
      event.preventDefault(); (event.shiftKey?end:start).focus();
    }
    return;
  }
  if (document.querySelector('#change-history:popover-open')) return;
  if (!panel && !menu && !route.detail && active.matches('.facets [data-search]')) {
    if (event.key==='Escape' && !(active as HTMLInputElement).value) {
      const origin=searchOrigin && focusKey(searchOrigin);
      const target=origin && origin.getClientRects().length ? origin : canvas.querySelector<HTMLElement>('[data-nav]') ?? focusKey('page');
      target?.focus();
      event.preventDefault();return;
    }
    if (event.key==='Enter') {
      canvas.querySelector<HTMLElement>('[data-nav]')?.focus();
      event.preventDefault();return;
    }
  }
  if (event.key==='Escape') {
    if (panel) hideTools(true);
    else if (menu) toggleRail();
    else if (active.closest('[data-ask]')) surface.querySelector<HTMLButtonElement>('[data-follow="cancel-ask"]')?.click();
    else if (canvas.inert || active.closest('#comparison')) closeComparison();
    else if (route.detail) back();
    else return;
    event.preventDefault();return;
  }
  if ((panel==='switch'||panel==='drafts') && ['ArrowUp','ArrowDown'].includes(event.key)) {
    const choices=Array.from(tools.querySelectorAll('button'));
    const i=choices.indexOf(active as HTMLButtonElement);
    choices[(i+(event.key==='ArrowUp'?-1:1)+choices.length)%choices.length].focus();
    event.preventDefault();return;
  }
  if (panel==='keys' && event.key==='?' && !event.repeat) {event.preventDefault();hideTools(true);return;}
  if (!shortcuts || active.closest('input,textarea,select,[contenteditable]')) return;
  const key=event.key.toLowerCase();
  if (event.repeat && !['j','k'].includes(key)) return;
  if (key==='c' || key==='?') command(key==='c'?'capture':'keys');
  else if (canvas.inert || panel) return;
  else if (key==='[') toggleRail();
  else if (key==='m' && !route.detail && active.closest('[data-tbl-item],[data-card],.wk-block,.tl-task,.direct-task')) {
    active.dispatchEvent(new CustomEvent('task-move',{bubbles:true,cancelable:true}));
  }
  else if (key==='f2') {
    const rename=document.querySelector<HTMLButtonElement>('#lens [data-detail-field=title]');
    if (rename) rename.click();
    else {
      const b=active.closest<HTMLElement>('[data-open]');
      if (!b?.dataset.open || route.detail) return;
      openTask(b.dataset.open,b.dataset.focus,'title','',b.dataset.placement);
    }
  }
  else if (key==='a' && workspace(route) && !route.detail) {
    const context=active.closest<HTMLElement>('[data-group-options],[data-well],[data-placement]');
    const id=context?.dataset.groupOptions ?? context?.dataset.well ?? context?.dataset.placement;
    if (id===undefined) focusKey('create')?.click();
    else {
      focusAfter('edit-title');
      openTask('',active.dataset.focus,undefined,id,undefined,active.dataset.seedStatus as Status|undefined);
    }
  }
  else if (/^[1-5]$/.test(key) && workspace(route) && !route.detail) focusKey('tab-'+['projects',lastTime,'table','board','connections'][Number(key)-1])?.click();
  else if (key==='/' && !route.detail) {
    const search=canvas.querySelector<HTMLInputElement>('[data-search]');
    if (!search) return;
    searchOrigin=active.dataset.focus ?? '';
    search.focus();search.select();
  } else if ((key==='j' || key==='k') && !route.detail && !active.closest('[popover]')) {
    const targets=[...canvas.querySelectorAll<HTMLElement>('[data-nav]')].filter(t=>t.getClientRects().length);
    if (!targets.length) return;
    const task=active.closest('[data-tbl-item],[data-card],.wk-block,.direct-task,.follow-line,.launch,.subproject')?.querySelector<HTMLElement>('[data-nav]');
    const i=targets.indexOf(task ?? active);
    targets[i<0?(key==='j'?0:targets.length-1):Math.max(0,Math.min(targets.length-1,i+(key==='j'?1:-1)))].focus();
  } else return;
  event.preventDefault();
});
for (const breakpoint of [narrow,compact]) breakpoint.addEventListener('change',()=>{menu=false;layout();});
new MutationObserver(layout).observe(area,{attributeFilter:['data-dock']});
initRetention();
start(render,locationRoute);
