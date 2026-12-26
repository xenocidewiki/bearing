import {retention} from '../prototype/data.ts';
import {locationName} from '../prototype/navigation.ts';
import {activeRequest} from '../review/follow.ts';
import {taskMenu} from '../prototype/actions.ts';
import {clearGroupError,editCategory,groupName,notes,recordCreation} from './categories.ts';
import {createProject, dateLabel, deadlineConflict, escape, groupPath, groups, inScope, inWorkspace, lanes, matchesStatus, matchingPaths, ownerName, pathText, people, planned, prerequisiteHint, prerequisites, statuses, statusFilterName, statusMark, statusName, windowLabel, work} from '../prototype/model.ts';
import type {Group, Status, Work} from '../facts.ts';
import {focusAfter, lastView, navigate, noFilters, notify, openTask, refresh, route, type Route} from '../prototype/session.ts';
import {categoryButton,savedViews,timingOptions} from '../prototype/views.ts';

export function scopeTitle(scope:string) {
  return groups.find(g=>g.id===scope)?.title ?? (scope==='unfiled'?'Unfiled':'All work');
}
const magnifier='<svg width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true" viewBox="0 0 18 18"><circle cx="7.5" cy="7.5" r="5.4"/><path d="m11.5 11.5 4.4 4.4"/></svg>';
export function breadcrumbs(scope:string) {
  const path=groupPath(scope);
  const overview=route.page==='projects';
  if (path.length<2) return overview?'':`<span class="scope-root">${escape(scopeTitle(scope))}</span>`;
  const parents=path.slice(0,-1).map(g=>{
    const up=route.parent?.scope===g.id;
    return `<span><button data-scope-link="${g.id}" ${up?`data-unfocus="${g.id}"`:''} data-focus="${up?'scope-back':'path-'+g.id}" aria-label="Up to ${escape(g.title)}">${escape(g.title)}</button><span aria-hidden="true">/</span></span>`;
  });
  return `<nav class="scope-path" aria-label="Project path">${parents.join('')}${overview?'':`<strong>${escape(path.at(-1)!.title)}</strong>`}</nav>`;
}
export function filters() {
  return `<div class="facets" role="search" aria-label="Filter tasks">
    <label class="query">${magnifier}<input type="search" data-search data-focus="search" aria-label="Task, person or category" placeholder="${route.peer?'Find work on both maps':'Find work'}" autocomplete="off" value="${escape(route.filter.text)}"><kbd>/</kbd></label>
    <div class="filter-fields">${filterFields()}</div>
  </div>`;
}
export function filterFields() {
  const f=route.filter;
  const tags=new Set<string>();
  const owners=new Map<string,number>(),states=new Map<string,number>();
  // A choice's count is the result of replacing that field, not an attempt
  // to intersect two owners. Count shared work once, even across both paths.
  const other={...f,owner:'',status:''};
  for (const item of work) {
    if (!inScope(item,route.scope) && !(route.peer && inScope(item,route.peer))) continue;
    for (const tag of item.tags) tags.add(tag);
    if (!inWorkspace(item,other)) continue;
    const owner=item.owner || 'unassigned';
    if (matchesStatus(item,f.status)) owners.set(owner,(owners.get(owner)??0)+1);
    if (!f.owner || owner===f.owner) {
      states.set(item.status,(states.get(item.status)??0)+1);
      const availability=prerequisites.availability(item);
      if (availability) states.set(availability,(states.get(availability)??0)+1);
    }
  }
  if (f.tag) tags.add(f.tag);
  function facet(key:'owner'|'status'|'tag'|'timing',label:string,options:[string,string][],counts?:Map<string,number>) {
    const value=f[key];
    return `<div class="facet ${value?'active':''}">
      <select data-focus="filter-${key}" data-filter="${key}" aria-label="Filter by ${key}">
        <option value="">${label}</option>${options.map(([id,name])=>`<option value="${escape(id)}" ${value===id?'selected':''}>${escape(name)}${counts?` · ${counts.get(id)??0}`:''}</option>`).join('')}
      </select>${value?`<button data-drop-filter="${key}" data-focus="drop-${key}" aria-label="Clear ${key} filter">×</button>`:''}</div>`;
  }
  const choices:[string,string][]=people.map(p=>[p.id,p.name]);
  choices.push(['unassigned','Unassigned']);
  return `${categoryButton()}
      ${facet('owner','Owner',choices,owners)}${facet('status','Status',['available','blocked',...statuses].map(s=>[s,statusFilterName(s)]),states)}
      ${facet('tag','Tag',[...tags].sort().map(tag=>[tag,tag]))}${facet('timing','Timing',timingOptions)}`;
}
type Counts=Record<Status,number>;
const zero=():Counts=>({ready:0,doing:0,waiting:0,done:0});
function tally(items:Work[]) {
  const counts=zero();
  for (const t of items) counts[t.status]++;
  return counts;
}
// Build once per visit, not on each keystroke. A shared task contributes to
// both branches, but only once to their common ancestors.
function projectCounts() {
  const counts=new Map<Group,Counts>();
  const ancestors=new Set<Group>();
  for (const t of work) {
    ancestors.clear();
    for (const g of groupPath(t.groupId)) ancestors.add(g);
    if (t.alsoIn) for (const id of t.alsoIn) for (const g of groupPath(id)) ancestors.add(g);
    for (const g of ancestors) {
      let row=counts.get(g);
      if (!row) counts.set(g,row=zero());
      row[t.status]++;
    }
  }
  return counts;
}

const order:Status[]=['done','doing','waiting','ready'];
function track(counts:Counts,total:number) {
  const label=order.filter(s=>counts[s]).map(s=>`${counts[s]} ${statusName(s).toLowerCase()}`).join(', ');
  const segments=order.map(s=>counts[s]?`<span style="flex-grow:${counts[s]};background:var(--${s})"></span>`:'').join('');
  return `<div class="scope-track flex" style="--units:${total<=32?total:1}" role="img" aria-label="${label}" title="${label}">${segments}</div>`;
}
function progress(group:Group,counts:Counts) {
  const {done,doing,waiting,ready}=counts;
  const open=doing+waiting+ready;
  const total=open+done;
  if (!total) return '<span class="scope-empty text-dim text-[13px]">No tasks</span>';
  const held=waiting?`<button class="work-wait inline-flex items-center gap-1.5 text-waiting" data-waiting="${group.id}" data-focus="wait-${group.id}" aria-label="Show ${waiting} waiting in ${escape(group.title)}">${statusMark('waiting')}${waiting} waiting</button>`:'';
  return `<div class="scope-progress grid gap-2 tabular-nums text-[13px]">
    <div class="flex items-center justify-between gap-2 flex-wrap"><strong>${open} open</strong><span class="text-quiet">${done} of ${total} done</span></div>
    ${track(counts,total)}
    ${doing||waiting?`<div class="scope-activity flex flex-wrap items-center gap-x-3 gap-y-1">
      ${doing?`<span class="inline-flex items-center gap-1.5 text-quiet">${statusMark('doing')}${doing} in progress</span>`:''}${held}</div>`:''}
  </div>`;
}
const chevron='<svg width="15" height="15" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="m6 3.5 4.5 4.5L6 12.5"/></svg>';
function projectRow(group:Group,counts:Counts,launch:boolean) {
  const {id,summary,next}=group;
  const title=escape(group.title);
  const previous=launch && !group.parentId && lastView(id);
  const last=previous && (previous.page!=='projects' || previous.scope!==id) && previous;
  const parent=launch && group.parentId ? `<span class="scope-parent">${escape(pathText(group.parentId))} / </span>`:'';
  const target=launch?`data-launch="${id}" data-focus="launch-${id}"`:`data-scope-link="${id}" data-focus="group-${id}"`;
  return `<article class="scope-row ${launch?'launch':'subproject'}">
    <div class="min-w-0">
      <div class="launch-title flex flex-wrap items-center gap-x-3 gap-y-1">
        <button class="scope-name inline-flex items-center gap-1" data-nav ${target}><span>${parent}${title}</span>${chevron}</button>
        <span class="text-dim text-[13px]">${escape(ownerName(group.owner))}</span>
        ${last?`<button class="scope-return text-[13px] text-accent" data-resume-project="${id}" data-focus="return-${id}">Return to ${escape(locationName(last))}</button>`:''}
      </div>
      ${summary?`<p class="text-quiet mt-1">${escape(summary)}</p>`:''}
      ${next?`<p class="scope-next mt-1.5"><span class="text-accent text-[13px] font-medium mr-2">Next</span>${escape(next)}</p>`:''}
    </div>
    ${progress(group,counts)}
  </article>`;
}
function breakdown(scope:string,items:Work[]) {
  const counts=tally(items);
  const label=scope?'All tasks':'All work';
  return `<section class="scope-breakdown">
    <h2><button class="scope-link" data-go="table" data-scope="${scope}" data-focus="all-work">${label}<span class="ml-auto">${items.length}</span>${chevron}</button></h2>
    ${items.length?`${track(counts,items.length)}
    <div class="mt-2">${statuses.map(s=>{
      const content=`${statusMark(s)}${statusName(s)}<span class="ml-auto font-mono text-[12px]">${counts[s]}</span>`;
      return counts[s]?`<button class="scope-count" data-show-status="${s}" data-focus="show-status-${s}">${content}</button>`:`<div class="scope-count text-dim">${content}</div>`;
    }).join('')}</div>`:''}
  </section>`;
}
function bindBreakdown(root:HTMLElement,scope:string) {
  root.querySelectorAll<HTMLButtonElement>('[data-show-status]').forEach(button=>{
    button.onclick=()=>navigate({page:'board',scope,month:route.month,filter:{...noFilters(),status:button.dataset.showStatus!}});
  });
}
// Search belongs to a particular visit. An unfinished project is available
// even when Projects is reopened from elsewhere instead of via Back.
const searches=new WeakMap<Route,string>();
let projectDraft:{title:string;summary:string;collapsed:boolean}|undefined;
function bindNewProject(root:HTMLElement) {
  const toggle=root.querySelector<HTMLButtonElement>('[data-new-project]')!;
  const form=root.querySelector<HTMLFormElement>('#new-project')!;
  const title=form.querySelector<HTMLInputElement>('[name=title]')!;
  const summary=form.querySelector<HTMLInputElement>('[name=summary]')!;
  const cancel=form.querySelector<HTMLButtonElement>('[data-cancel-project]')!;
  function display(open:boolean) {
    form.hidden=!open;
    toggle.setAttribute('aria-expanded',String(open));
    toggle.classList.toggle('primary',!open);
    toggle.classList.toggle('subtle',open);
    toggle.querySelector('small')!.hidden=open || !projectDraft;
    cancel.textContent=projectDraft?'Discard draft':'Cancel';
  }
  function collapse() {
    if (projectDraft) projectDraft.collapsed=true;
    display(false);
    toggle.focus();
  }
  display(!!projectDraft && !projectDraft.collapsed);
  toggle.onclick=()=>{
    if (!form.hidden) {collapse();return;}
    if (projectDraft) projectDraft.collapsed=false;
    display(true);
    title.focus();
  };
  form.oninput=e=>{
    if (e.target===title) clearGroupError(title);
    projectDraft=title.value || summary.value ? {title:title.value,summary:summary.value,collapsed:false} : undefined;
    cancel.textContent=projectDraft?'Discard draft':'Cancel';
  };
  form.onkeydown=e=>{
    if (e.key!=='Escape' || e.isComposing || e.defaultPrevented) return;
    e.preventDefault();
    collapse();
  };
  cancel.onclick=()=>{
    projectDraft=undefined;
    title.value=summary.value='';
    clearGroupError(title);
    collapse();
  };
  form.onsubmit=e=>{
    e.preventDefault();
    const name=groupName(title,'');
    if (!name) return;
    const project=createProject(name,summary.value.trim());
    projectDraft=undefined;
    searches.delete(route);
    navigate({page:'projects',scope:project.id,filter:noFilters(),month:route.month},`launch-${project.id}`);
    recordCreation(project);
  };
}
export function renderChooser(root:HTMLElement) {
  const top=groups.filter(g=>!g.parentId);
  let unfiled=0;
  for (const t of work) if (!t.groupId) unfiled++;
  const counts=projectCounts();
  root.innerHTML=`<div class="chooser">
    <header class="chooser-head grid items-center gap-3">
      <h1 tabindex="-1" data-focus="page">Projects</h1>
      <label class="query">${magnifier}<span class="sr-only">Find a project or category</span><input data-search data-focus="project-search" placeholder="Find a project or category" type="search" autocomplete="off" value="${escape(searches.get(route) ?? '')}"><kbd>/</kbd></label>
      <button class="primary" data-new-project data-focus="new-project" aria-controls="new-project"><span class="text-[18px] leading-none" aria-hidden="true">+</span> New project<small hidden>Draft</small></button>
    </header>
    <form id="new-project" class="grid items-end gap-x-4 gap-y-3 bg-pane border border-edge rounded-[4px] p-4 mb-4" aria-label="New project" novalidate hidden>
      <label>Project name<input name="title" data-focus="project-name" autocomplete="off" required maxlength="90" aria-describedby="project-error" value="${escape(projectDraft?.title ?? '')}"></label>
      <label>Current state (optional)<input name="summary" data-focus="project-summary" autocomplete="off" maxlength="260" value="${escape(projectDraft?.summary ?? '')}"></label>
      <footer class="flex flex-wrap items-center gap-3"><button class="primary" type="submit" data-focus="project-save">Create project</button>
        <button type="button" class="link" data-cancel-project data-focus="project-cancel"></button></footer>
      <p id="project-error" role="alert"></p>
    </form>
    <div class="portfolio-layout">
      <section class="min-w-0" aria-label="Choose a project">
        <p class="sr-only" role="status" data-match-count></p>
        <div class="launch-list"></div>
      </section>
      <aside class="scope-sidebar" aria-label="Across all projects">
        <div>
          ${breakdown('',work)}
          <nav class="scope-destinations mt-3 pt-2 border-t border-line" aria-label="Workspace views">
            <button class="scope-link" data-go="table" data-scope="unfiled" data-focus="group-unfiled">Unfiled <span class="ml-auto font-mono text-[12px] text-quiet">${unfiled}</span>${chevron}</button>
            <button class="scope-link justify-between" data-go="connections" data-scope="" data-focus="all-connections">Connections${chevron}</button>
          </nav>
        </div>
        ${savedViews(true)}
        <section class="trial-note text-[13px] text-quiet">
          <h2>Sample workspace</h2>
          <p class="text-dim mt-1">5–11 Apr 2027</p>
          <label class="grid gap-1 my-3">Keep changes
            <select id="keep-work" data-focus="keep-work">
              <option value="off" ${retention==='off'?'selected':''}>Until reload</option>
              <option value="tab" ${retention==='tab'?'selected':''}>Until I close this tab</option>
              <option value="device" ${retention==='device'?'selected':''}>In this browser</option>
            </select>
          </label>
          <button class="link" data-export-plan data-focus="export-plan" aria-describedby="export-includes">Export plan JSON</button>
          <details data-fold="privacy"><summary class="py-1" data-focus="privacy">Privacy &amp; export</summary>
            <p class="mt-1 leading-relaxed" id="export-includes">Saving keeps committed changes, including inbox and task updates, but not drafts or Undo. Browser storage is local, not encrypted. Choose “Until reload” to remove the saved copy. Export includes task text, source links, plans and follow-ups, not the Inbox queue or thread history. Nothing is sent.</p>
          </details>
        </section>
      </aside>
    </div>
  </div>`;
  bindNewProject(root);
  bindBreakdown(root,'');
  const input=root.querySelector<HTMLInputElement>('[data-search]')!;
  const list=root.querySelector<HTMLElement>('.launch-list')!;
  const count=root.querySelector<HTMLElement>('[data-match-count]')!;
  function results() {
    const query=input.value.trim().toLowerCase();
    const terms=query.split(/[\s/]+/).filter(Boolean);
    const matches=terms.length?groups.filter(g=>{
      const path=pathText(g.id).toLowerCase();
      return terms.every(t=>path.includes(t));
    }):top;
    list.innerHTML=matches.map(g=>projectRow(g,counts.get(g)??zero(),true)).join('') || `<p class="blank">${query?'No project or category found.':'No projects yet.'}</p>`;
    count.textContent=`${matches.length} ${matches.length===1?'result':'results'}`;
  }
  results();
  input.addEventListener('input',()=>{searches.set(route,input.value);results();});
  root.addEventListener('keydown',event=>{
    if (event.defaultPrevented || event.isComposing || event.metaKey || event.altKey || event.ctrlKey) return;
    const active=event.target as HTMLElement;
    if (active!==input && !active.matches('[data-launch]')) return;
    const rows=Array.from(list.querySelectorAll<HTMLButtonElement>('[data-launch]'));
    if (active===input && event.key==='Enter') {event.preventDefault();rows[0]?.click();return;}
    if (!['ArrowDown','ArrowUp'].includes(event.key)) return;
    const i=rows.indexOf(active as HTMLButtonElement)+(event.key==='ArrowUp'?-1:1);
    event.preventDefault();
    if (i<0) input.focus(); else rows[Math.min(i,rows.length-1)]?.focus();
  });
}
function directTask(t:Work,nested:boolean) {
  const placement=nested?matchingPaths(t)[0]:route.scope==='unfiled'?'':route.scope;
  const task=`data-open="${t.id}" data-placement="${placement}"`;
  const owner=escape(ownerName(t.owner));
  const timing=escape(windowLabel(t));
  const context=nested?groupPath(placement).slice(groupPath(route.scope).length).map(g=>g.title).join(' / '):'';
  return `<div class="direct-task">
    <button ${task} data-focus="direct-${t.id}" data-nav aria-haspopup="dialog">${escape(t.title)}
      ${prerequisiteHint(t)}
      ${context?`<small class="block text-[12px] text-dim mt-0.5 font-normal">${escape(context)}</small>`:''}</button>
    <button class="inline-flex items-center gap-1.5" ${task} data-field="status" data-focus="direct-status-${t.id}" aria-label="Status: ${statusName(t.status)}">${statusMark(t.status)}${statusName(t.status)}</button>
    <button ${task} data-field="owner" data-focus="direct-owner-${t.id}" aria-label="Owner: ${owner}">${owner}</button>
    <button ${task} data-field="window" data-focus="direct-window-${t.id}" aria-label="Roadmap target: ${timing}">${timing}</button>
    ${planned(t.id)?`<button class="link" data-week-link="${t.id}" data-focus="direct-week-${t.id}">This week</button>`:''}
    <button data-direct-options data-focus="direct-actions-${t.id}" aria-haspopup="dialog" aria-expanded="false" aria-label="Actions for ${escape(t.title)}">…</button>
  </div>`;
}
function bindDirectTasks(root:HTMLElement,items:Work[]) {
  function actions(event:MouseEvent|KeyboardEvent) {
    if (event.defaultPrevented || (event instanceof KeyboardEvent && !(event.shiftKey && event.key==='F10'))) return;
    const trigger=(event.target as Element).closest<HTMLButtonElement>('.direct-task [data-nav], [data-direct-options]');
    if (!trigger || (event.type==='click' && !trigger.hasAttribute('data-direct-options'))) return;
    const title=trigger.parentElement!.querySelector<HTMLButtonElement>('[data-nav]')!;
    const item=items.find(t=>t.id===title.dataset.open)!;
    taskMenu(trigger,item,title.dataset.placement!,event);
  }
  root.addEventListener('contextmenu',actions);
  root.addEventListener('keydown',actions);
  root.addEventListener('click',actions);
  root.addEventListener('task-move',event=>{
    const trigger=(event.target as Element).closest<HTMLButtonElement>('.direct-task button');
    if (!trigger) return;
    event.preventDefault();
    const title=trigger.parentElement!.querySelector<HTMLButtonElement>('[data-nav]')!;
    openTask(title.dataset.open!,trigger.dataset.focus,'placement','',title.dataset.placement);
  });
}
function account(group:Group) {
  const draft=notes.get(group.id);
  const editing=draft && !draft.collapsed;
  return `<section class="account">
    <div class="flex items-center flex-wrap justify-between gap-x-4 text-[13px]">
      <span class="text-dim">Owner <strong class="ml-1 text-ink">${escape(ownerName(group.owner))}</strong></span>
      ${editing?'':`<button class="text-accent" data-note="edit" data-focus="edit-project-note">${draft?'Resume state &amp; next change':'Edit state &amp; next change'}</button>`}
    </div>
    ${editing?`<form id="edit-account" class="account-fields">
      <label>Current state<textarea data-focus="summary" rows="3" name="summary" maxlength="260">${escape(draft.summary)}</textarea></label>
      <label>Next change<textarea data-focus="next-note" rows="3" name="next" maxlength="260">${escape(draft.next)}</textarea></label>
      <div class="col-span-full flex items-center gap-3"><button class="primary" data-focus="note-save">Save note</button><button class="link" type="button" data-focus="note-cancel" data-note="cancel">Cancel</button></div></form>` :
      group.summary||group.next?`<div class="account-fields">
        ${group.summary?`<div><h2>Current state</h2><p>${escape(group.summary)}</p></div>`:''}
        ${group.next?`<div><h2 class="text-accent">Next</h2><p>${escape(group.next)}</p></div>`:''}</div>`:''}
  </section>`;
}
function review(items:Work[]) {
  const rows:string[]=[];
  for (const t of items) {
    const ask=activeRequest(t.id);
    const points:string[]=[];
    if (ask) points.push(`${ownerName(ask.person)} · ${ask.text} · check ${dateLabel(ask.check,'2027')}`);
    else if (t.status==='waiting') points.push(t.blocker!);
    if (t.status!=='done' && deadlineConflict(t)) points.push(`Due ${dateLabel(t.due!,'2027')} · planned ${windowLabel(t)}`);
    if (!points.length) continue;
    rows.push(`<div class="review-row mt-2"><button class="block w-full font-medium" data-nav data-open="${t.id}" data-focus="review-${t.id}">${escape(t.title)}</button>
      <p class="text-[13px] text-quiet leading-relaxed">${escape(points.join(' · '))}</p></div>`);
  }
  return rows.length?`<section><h2 class="text-waiting">Needs a check</h2>${rows.join('')}</section>`:'';
}
export function renderProjects(root:HTMLElement,scope:string,items:Work[]) {
  const group=groups.find(g=>g.id===scope);
  const rows=new Map(lanes(scope,items).map(l=>[l.id,l.items]));
  const direct=rows.get(scope) ?? [];
  const children=groups.filter(g=>g.parentId===scope);
  const empty=!children.length && !direct.length;
  const active=children.length?items.filter(t=>t.groupId!==scope && !t.alsoIn?.includes(scope) && t.status!=='done' && (t.status==='doing'||planned(t.id))):[];
  const add=group?`<button class="subtle" data-add-category data-focus="add-category" aria-haspopup="dialog" aria-expanded="false">Add ${group.kind==='category'||group.kind==='subcategory'?'subcategory':'category'}</button>`:'';
  root.innerHTML=`<div class="overview portfolio-layout">
    <div class="min-w-0 grid content-start gap-6">
      ${group?account(group):''}
      ${empty?`<section class="project-start"><h2>No tasks yet</h2>
        <div class="flex flex-wrap items-center gap-3 mt-3"><button class="subtle" data-create-in="${scope}" data-focus="first-task">Add first task</button>${add}</div></section>`:''}
      ${direct.length?`<section class="direct-list"><div class="scope-heading"><h2>${children.length?'Filed here':'Tasks'}</h2>${children.length?'':add}</div>${direct.map(t=>directTask(t,false)).join('')}</section>`:''}
      ${active.length?`<section class="direct-list"><div class="scope-heading"><h2>Current tasks</h2></div>${active.map(t=>directTask(t,true)).join('')}</section>`:''}
      ${children.length?`<section><div class="scope-heading"><h2>Inside ${escape(scopeTitle(scope))}</h2>${add}</div>
        <div class="branches">${children.map(g=>projectRow(g,tally(rows.get(g.id)??[]),false)).join('')}</div></section>`:''}
    </div>
    <aside class="scope-sidebar" aria-label="Task summary">${breakdown(scope,items)}${review(items)}</aside>
  </div>`;
  bindBreakdown(root,scope);
  if (direct.length || active.length) bindDirectTasks(root,items);
  if (!group) return;
  const create=root.querySelector<HTMLButtonElement>('[data-add-category]')!;
  create.onclick=()=>editCategory(create,scope,true);
  root.addEventListener('click',event=>{
    const action=(event.target as Element).closest<HTMLElement>('[data-note]')?.dataset.note;
    if (!action) return;
    if (action==='edit') {
      const draft=notes.get(scope);
      if (draft) draft.collapsed=false;
      else notes.set(scope,{summary:group.summary,next:group.next});
    } else notes.delete(scope);
    focusAfter(action==='edit'?'summary':'edit-project-note');
    refresh();
  });
  const form=root.querySelector<HTMLFormElement>('#edit-account');
  if (!form) return;
  form.addEventListener('input',event=>{
    const input=event.target as HTMLTextAreaElement;
    if (input.name==='summary' || input.name==='next') notes.get(scope)![input.name]=input.value;
  });
  form.addEventListener('keydown',e=>{
    if (e.key!=='Escape' || e.isComposing || e.defaultPrevented) return;
    e.preventDefault();
    const draft=notes.get(scope)!;
    if (draft.summary===group.summary && draft.next===group.next) notes.delete(scope);
    else draft.collapsed=true;
    focusAfter('edit-project-note');
    refresh();
  });
  form.addEventListener('submit',event=>{
    event.preventDefault();
    const old={summary:group.summary,next:group.next};
    const draft=notes.get(scope)!;
    group.summary=draft.summary.trim();
    group.next=draft.next.trim();
    notes.delete(scope);
    notify(`Updated ${group.title}’s note.`,()=>Object.assign(group,old));
    focusAfter('edit-project-note');
    refresh();
  });
}
