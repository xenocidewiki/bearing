import {escape,groupPath,groups,pathText} from './model.ts';
import {savedViews} from './views.ts';
import {lastView,previousRoute,route,type Page,type Route} from './session.ts';
import {breadcrumbs,scopeTitle} from '../projects/projects.ts';
import {inboxCount} from '../inbox/inbox.ts';
import {boardResume} from '../board/board.ts';
import {parkedEdits} from '../projects/detail.ts';
import {icon,logo} from '../../common/components/icons.ts';

const labels={week:'My week',followups:'Follow-ups',inbox:'Inbox',projects:'Overview',year:'Year',quarter:'Quarter',month:'Month',table:'Task matrix',board:'Board',connections:'Connections'};
export const time=(p:Page):p is 'year'|'quarter'|'month'=>p==='quarter'||p==='year'||p==='month';
export const launcher=(r:Route)=>r.page==='projects'&&!r.scope;
export const workspace=(r:Route)=>!launcher(r) && r.page!=='inbox' && r.page!=='week' && r.page!=='followups';
export function locationName(r:Route) {
  if (launcher(r)) return 'Projects';
  if (!workspace(r)) return labels[r.page];
  return `${r.scope && r.scope!=='unfiled'?pathText(r.scope):scopeTitle(r.scope)} · ${r.page==='quarter'?`Q${Math.ceil(r.month/3)}`:labels[r.page]}`;
}

const current=(yes:boolean)=>yes?' aria-current="page"':'';
export function themeControl() {
  const dark=document.documentElement.hasAttribute('data-light');
  return `${icon(dark?'moon':'sun')}<span class="sr-only">${dark?'Dark':'Light'} mode</span>`;
}
export function draftMenu() {
  return `<div class="draft-menu grid gap-1 p-1.5"><h2>Resume a draft</h2>${parkedEdits().map(e=>`<button class="grid gap-0.5" data-resume="${escape(e.key)}">
    <span class="text-[13px] text-accent">${escape(e.field)} · ${escape(e.where)}</span><strong>${escape(e.label)}</strong>
  </button>`).join('')}</div>`;
}
export function masthead(hasCapture:boolean) {
  const prev=previousRoute();
  const move=boardResume();
  const paused=move && (route.page!=='board' || route.scope!==move.scope);
  const count=parkedEdits().length;
  const drafts=count?`<button data-action="drafts" data-focus="drafts" class="resume" aria-haspopup="dialog" aria-expanded="false">Drafts (${count})</button>`:'';
  const returnLink=prev && !launcher(route) && !launcher(prev) &&
    (workspace(prev)!==workspace(route) || prev.detail || (route.page==='connections' && prev.page!==route.page) || (!route.parent && prev.scope!==route.scope) || (!workspace(route)&&prev.page!==route.page));
  return `<div class="wordmark flex items-center justify-between">
      <button data-global="projects" aria-label="Roadmap projects">${logo}<span>Roadmap</span></button>
      <button data-action="rail" data-focus="rail-toggle" aria-controls="rail" title="Toggle navigation  [">${icon('rail')}</button>
    </div>
    <div class="trail flex min-w-0 items-center gap-1.5">${returnLink?`<button ${route.detail?'data-back-visit':'data-back'} class="return" title="Back to ${escape(locationName(prev))}" aria-label="Back to ${escape(locationName(prev))}">${icon('back')}<span>${escape(locationName(prev))}</span></button>`:''}
      ${drafts}${paused?`<button class="resume" data-resume-move title="${escape(move.title)}"><span>Resume move: ${escape(move.title)}</span></button>`:''}</div>
    <div class="bar-tools flex items-center gap-1">
      <button data-action="compare" data-focus="compare" aria-controls="comparison" aria-label="Compare week" title="Compare week">${icon('compare')}<span>Compare week</span></button>
      <button data-action="theme" data-focus="theme" title="Switch light / dark">${themeControl()}</button>
      <button data-action="keys" data-focus="keys" aria-label="Keyboard shortcuts and help" title="Shortcuts  ?" aria-expanded="false">${icon('help')}</button>
      <button data-action="capture" class="capture" data-focus="capture" aria-expanded="false" aria-label="Capture to Inbox" title="Capture to Inbox">${icon('capture')}<span>Capture</span><kbd>C</kbd><i ${hasCapture?'':'hidden'} aria-label="Unsaved capture"></i></button>
    </div>`;
}
export function projectRail(lastTime:Page) {
  const {scope,page}=route;
  const root=groupPath(scope)[0]?.id ?? scope;
  const local=workspace(route);
  const nav=(p:'week'|'inbox'|'projects'|'followups')=>`<button data-global="${p}" data-focus="rail-${p}"${current(!local && page===p)}>${icon(p)}${p==='projects'?'Projects':labels[p]}${p==='inbox'?`<span class="rail-count ml-auto font-mono">${inboxCount()}</span>`:''}</button>`;
  const overview=`<nav aria-label="Workspace">${nav('projects')}${nav('inbox')}${nav('week')}${nav('followups')}</nav>`;
  const views=([['projects','overview','Overview'],[lastTime,'timeline','Roadmap'],['table','table','Task matrix'],['board','board','Board'],['connections','connections','Connections']] as const).map(([p,id,name],i)=>{
    if (p==='projects'&&!scope) return '';
    return `<button data-go="${p}" data-view data-focus="tab-${p}"${current(page===p)}>${icon(id)}${name}<kbd>${i+1}</kbd></button>`;
  }).join('');
  const project=`<section class="project-select">
    <button class="switch-project" data-action="switch" data-focus="switch" aria-haspopup="dialog" aria-expanded="false" title="Switch project"><strong>${escape(scopeTitle(root))}</strong>${icon('switch')}</button>
    <nav aria-label="Project views">${views}</nav>
    ${savedViews()}</section>`;
  return `${overview}${local?project:`<section class="project-select"><h2 class="rail-label">Across projects</h2><nav aria-label="All projects"><button data-go="table" data-scope="">${icon('table')}All tasks</button><button data-go="quarter" data-scope="">${icon('timeline')}Roadmap</button><button data-go="connections" data-scope="">${icon('connections')}Connections</button></nav></section>`}
    ${launcher(route)?'':'<div class="rail-foot mt-auto flex flex-col gap-0.5"><span>Sample workspace</span><span class="font-mono">5–11 Apr 2027</span></div>'}`;
}
export function projectSwitcher() {
  const currentId=groupPath(route.scope)[0]?.id ?? route.scope;
  return `<div class="project-switcher"><h2>Switch project</h2>${groups.filter(g=>!g.parentId).map(g=>{
    const r=lastView(g.id);
    const last=r && (r.page!=='projects' || r.scope!==g.id) && (g.id!==currentId || r.scope!==route.scope || r.page!==route.page) ? `<button data-resume-project="${g.id}" class="resume-project">Resume ${escape(locationName(r))}</button>`:'';
    return `<button data-launch="${g.id}"${current(g.id===currentId)}><span>${escape(g.title)}</span></button>${last}`;
  }).join('')}
    <button data-go="table" data-scope="">All work</button>
    <button data-global="projects">Browse all projects</button></div>`;
}
export function header() {
  const {page,scope,filter}=route;
  if (launcher(route)) return '';
  const title=`<h1 tabindex="-1" data-focus="page">${page==='projects'?escape(scopeTitle(scope)):time(page)?'Roadmap':labels[page]}</h1>`;
  if (!workspace(route)) return `<div class="day-heading flex flex-wrap items-baseline gap-3">${title}${page==='week'?'<span class="text-quiet">5–11 April 2027</span>':''}</div>`;
  const destination=filter.categories.length===1?filter.categories[0]!:scope;
  const parent=route.parent?.scope;
  const back=parent!==undefined && !groupPath(scope).some(g=>g.id===parent) ? `<button class="scope-back" data-unfocus="${parent}" data-focus="scope-back">${icon('back')} Up to ${escape(scopeTitle(parent))}</button>` : '';
  return `<div class="project-heading flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
    <div class="page-identity flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">${breadcrumbs(scope)}${page==='projects'?title:`<div class="flex min-w-0 items-center gap-2"><span aria-hidden="true">/</span>${title}</div>`}${back}</div>
    <div class="project-tools ml-auto flex flex-wrap items-center gap-2">${time(page) && !route.peer ? '<button class="subtle" data-split-map data-focus="split-map" aria-haspopup="dialog" aria-expanded="false">'+icon('compare')+'Split map</button>' : ''}${scope==='unfiled'||!groups.length?'':`<button data-edit-group="${scope}" data-focus="edit-categories" aria-haspopup="dialog" aria-expanded="false">${page==='projects' ? groupPath(scope).length>1 ? 'Edit category':'Edit project' : 'Edit categories'}</button>`}
    ${route.peer?'':`<button class="primary" data-create-in="${destination}" data-focus="create" title="New task in ${escape(scopeTitle(destination))}">${icon('add')}New task<kbd>A</kbd></button>`}</div></div>`;
}
export function help(shortcuts:boolean) {
  const commands=[['[','Toggle navigation'],['C','Capture to Inbox'],['Esc','Close one layer'],['?','Shortcuts']];
  const {page,detail}=route;
  const canvas=document.getElementById('canvas')!;
  if (!detail) {
    if (workspace(route)) commands.unshift(route.scope?['1–5','Overview, Roadmap, Task matrix, Board, Connections']:['2–5','Roadmap, Task matrix, Board, Connections']);
    if (canvas.querySelector('[data-create-in]')) commands.push(['A','New task']);
    if (canvas.querySelector('[data-search]')) commands.push(['/','Find in this view']);
    if (canvas.querySelector('[data-nav]')) commands.push(['J / K','Next / previous item']);
    if (page==='table') commands.push(['← ↑ ↓ →','Navigate the matrix']);
    if (canvas.querySelector('[data-tbl-item],[data-card],.wk-block,.tl-task,.direct-task')) {
      commands.push(['M',time(page)?'Change roadmap target':'Move focused task'],['Shift + F10','Task actions']);
    }
  }
  if (detail?document.querySelector('#lens [data-detail-field=title]'):canvas.querySelector('[data-open]')) commands.push(['F2','Rename task']);
  commands.push(['Enter','Activate focused control'],['⌘ / Ctrl + Z','Undo last change']);
  const hint=page==='table'?'Drag across columns to change status or between rows to change category. Right-click a task or an empty cell for actions.':
    page==='board'?'Drag a task to change its status. Right-click a task for actions.':
    time(page)?'Drag a task to change its roadmap target. Its due date stays separate.':'';
  return `<section class="key-help"><div><strong>Shortcuts</strong><button class="link" data-action="keys">Close</button></div>
    ${commands.map(([key,name])=>`<div><span>${name}</span><kbd>${key}</kbd></div>`).join('')}
    <label><input type="checkbox" data-focus="shortcut-toggle" id="shortcut-toggle" ${shortcuts?'checked':''}> Single-key shortcuts</label>
    ${hint && !detail?`<p>${hint}</p>`:''}
    ${detail && !document.querySelector('#lens.sheet')?'<p>Drag the task inspector by its header. Double-click the header to dock again.</p>':''}</section>`;
}
