import {retention,restored} from './data.ts';
import {optionsAt} from './floating.ts';
import {escape,groupPath,groups,matchingPaths,months,ownerName,pathText,statusFilterName,work} from './model.ts';
import {changeFilter,focusAfter,navigate,notify,pages,refresh,route,type Route} from './session.ts';

export const timingOptions:[string,string][]=[['week','This week'],['unscheduled','No roadmap target'],['due','Has deadline'],['conflict','Date conflict']];
const rootOf=(scope:string)=>groupPath(scope)[0]?.id ?? scope;
const taskCount=(n:number)=>`${n} ${n===1?'task':'tasks'}`;
const descendants=(scope:string)=>groups.filter(g=>!scope || (g.id!==scope && groupPath(g.id).some(branch=>branch.id===scope)));

function branchLabel(id:string,scope:string) {
  return groupPath(id).slice(groupPath(scope).length).map(g=>g.title).join(' / ') || pathText(id);
}
export function categoryButton() {
  const {scope,filter}=route;
  if (scope && !groups.some(g=>g.parentId===scope)) return '';
  const count=filter.categories.length;
  return `<button class="subtle categories" data-focus="categories" data-categories aria-haspopup="dialog" aria-expanded="false" data-active="${!!count}">${route.peer?escape(pathText(scope))+' · ':''}Categories${count?` · ${count}`:''}<i></i></button>`;
}

// The facets constrain *paths*, not whole tasks. Count each ID only once per
// ancestor even when two links appear under it, and only on paths in scope.
export function chooseCategories(trigger:HTMLButtonElement) {
  const {scope,filter}=route;
  const other={...filter,categories:[]};
  const counts=new Map<string,number>();
  for (const item of work) {
    const seen=new Set<string>();
    for (const path of matchingPaths(item,other)) for (const group of groupPath(path)) seen.add(group.id);
    for (const id of seen) counts.set(id,(counts.get(id)??0)+1);
  }
  const entries=descendants(scope);
  const rows=entries.map(group=>{
    const parent=group.parentId && group.parentId!==scope ? branchLabel(group.parentId,scope) : '';
    return `<label class="category-row"><input type="checkbox" value="${group.id}" ${filter.categories.includes(group.id)?'checked':''}>
      <span><b>${escape(group.title)}</b>${parent?`<small>${escape(parent)}</small>`:''}</span><span class="category-total">${counts.get(group.id)??0}</span></label>`;
  }).join('');
  const box=optionsAt(trigger,'Filter by category',`<form class="category-form">
    <input type="search" placeholder="Find a category or project" aria-label="Find a category or project" autocomplete="off">
    <p>Match any selected branch, including its children.</p>
    <div class="category-list">${rows}<p hidden>No matching categories.</p></div>
    <footer><button class="link" type="button" data-reset-categories>Clear selection</button><button class="primary" type="submit" aria-live="polite"></button></footer></form>`);
  const form=box.querySelector('form')!;
  const input=box.querySelector('input')!;
  const choices=[...form.querySelectorAll<HTMLInputElement>('input[type=checkbox]')];
  const reset=form.querySelector<HTMLButtonElement>('[data-reset-categories]')!;
  const submit=form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const selection=new Set(filter.categories);
  const selected=()=>choices.filter(c=>selection.has(c.value)).map(c=>c.value);
  function update() {
    for (const c of choices) {
      const parent=groupPath(c.value).find(g=>g.id!==c.value && selection.has(g.id));
      if (parent) selection.delete(c.value);
      c.disabled=!!parent;
      c.checked=!!parent || selection.has(c.value);
      c.closest('label')!.title=parent?`Included in ${parent.title}`:pathText(c.value);
    }
    reset.disabled=selection.size===0;
    const proposed={...other,categories:selected()};
    const total=work.reduce((n,t)=>n+Number(matchingPaths(t,proposed).length>0),0);
    submit.textContent=`Show ${taskCount(total)}`;
  }
  input.oninput=()=>{
    const terms=input.value.trim().toLowerCase().split(/\s+/);
    let any=false;
    for (const c of choices) {
      const label=c.closest('label')!;
      const path=pathText(c.value).toLowerCase();
      label.hidden=!terms.every(term=>path.includes(term));
      any ||= !label.hidden;
    }
    form.querySelector<HTMLElement>('.category-list p')!.hidden=any;
  };
  input.onkeydown=event=>{
    if (event.key!=='Enter' || event.isComposing) return;
    event.preventDefault();
    const next=choices.find(c=>!c.disabled && !c.closest('label')!.hidden);
    next?.focus();next?.click();
  };
  form.onchange=event=>{
    const choice=event.target as HTMLInputElement;
    if (choice.type!=='checkbox') return;
    if (choice.checked) selection.add(choice.value); else selection.delete(choice.value);
    update();
  };
  reset.onclick=()=>{selection.clear();update();input.focus();};
  form.onsubmit=event=>{
    event.preventDefault();
    box.hidePopover();
    focusAfter('categories');changeFilter({categories:selected()});
  };
  update();
}

// View definitions contain no task IDs. The fixture is deliberately tab-local.
type Saved={id:number;name:string;target:Route};
export const views:Saved[]=restored?.views.filter(v=>pages.includes(v.target.page)) ?? [];
let serial=views.at(-1)?.id ?? 0;
function matches({target}:Saved) {
  const {page,scope,month,filter:f}=route;
  const other=target.filter;
  return target.scope===scope && target.peer===route.peer && target.page===page &&
    (page!=='month'||target.month===month) && (page!=='quarter'||Math.ceil(target.month/3)===Math.ceil(month/3)) &&
    f.text===other.text && f.owner===other.owner && f.tag===other.tag && f.status===other.status && f.timing===other.timing &&
    f.categories.length===other.categories.length && f.categories.every((id,i)=>id===other.categories[i]);
}
function location({scope,page,month,peer}:Route) {
  const type=page==='table'?'Task matrix':page==='board'?'Board':page==='connections'?'Connections':page==='month'?months[month-1]:page==='year'?'2027':`Q${Math.ceil(month/3)}`;
  return `${scope?pathText(scope):'All work'}${peer?' + '+pathText(peer):''} · ${type}`;
}
function conditions({filter:f,scope}:Route) {
  return [f.text.trim() && `“${f.text.trim()}”`,f.owner && ownerName(f.owner),f.status && statusFilterName(f.status),f.tag && `#${f.tag}`,
    timingOptions.find(([value])=>value===f.timing)?.[1],f.categories.map(id=>branchLabel(id,scope)).join(' or ')].filter(Boolean).join(' · ');
}
export function filterSummary(count:number,total:number) {
  const {scope,filter}=route;
  const chips:string[]=[];
  for (const id of filter.categories) {
    const path=escape(branchLabel(id,scope));
    chips.push(`<button data-drop-category="${id}" data-focus="drop-category-${id}" aria-label="Remove ${path} filter">${path} <span aria-hidden="true">×</span></button>`);
  }
  const active=views.find(matches);
  const save=active?`<strong class="saved-name">${escape(active.name)}</strong>`:'<button class="link" data-save-view data-focus="save-view" aria-haspopup="dialog" aria-expanded="false">Save view</button>';
  return `<div class="filter-summary" role="group" aria-label="Active filters">${chips.join('')}
    <span class="measure" role="status">${count} of ${total} tasks</span>${save}<button class="link filter-clear" data-action="clear">Clear filters</button></div>`;
}
export function saveView(trigger:HTMLButtonElement) {
  const box=optionsAt(trigger,'Save view',`<form class="save-view"><p>${escape(location(route))}</p><p>${escape(conditions(route))}</p>
    <label>View name<input required maxlength="54" autocomplete="off" placeholder="Name this view"></label>
    <footer><span>${retention==='device'?'In this browser':retention==='tab'?'In this tab':'Until reload'}</span><button type="submit" class="primary">Save view</button></footer></form>`);
  const form=box.querySelector('form')!;
  const input=form.querySelector('input')!;
  input.oninput=()=>input.setCustomValidity('');
  form.onsubmit=e=>{
    e.preventDefault();
    const name=input.value.trim();
    const taken=views.some(v=>rootOf(v.target.scope)===rootOf(route.scope) && v.name.toLowerCase()===name.toLowerCase());
    if (!name || taken) {
      input.setCustomValidity(taken?'Choose a different name for this project.':'Enter a name.');
      input.reportValidity();return;
    }
    const {scope,page,month,filter,peer}=route;
    // Every filter edit replaces the object; the saved query stays unchanged.
    const saved={id:++serial,name,target:{scope,page,month,filter,peer}};
    views.push(saved);
    box.hidePopover();focusAfter('search');refresh();
    notify(`Saved “${name}” in Projects and the Views sidebar.`,()=>{views.splice(views.indexOf(saved),1);},undefined,'Undo save');
  };
}
export function savedViews(all=false) {
  const visible=all?views:views.filter(v=>rootOf(v.target.scope)===rootOf(route.scope));
  if (!visible.length) return '';
  return `<section class="saved-views"><h2>Saved views</h2>${visible.map(v=>{
    const title=escape(v.name);
    const hint=escape(location(v.target));
    return `<div><button data-recall="${v.id}" data-focus="view-${v.id}" title="${hint} · ${escape(conditions(v.target))}" ${matches(v)?'aria-current="true"':''}>${title}${all || v.target.scope!==route.scope || v.target.page!==route.page?`<small>${hint}</small>`:''}</button>
      <button data-remove-view="${v.id}" aria-label="Remove view: ${title}" title="Remove view">×</button></div>`;
  }).join('')}</section>`;
}
export function recallView(id:string) {
  const view=views.find(v=>v.id===Number(id))!;
  navigate({...view.target});
}
export function removeView(id:string) {
  const index=views.findIndex(v=>v.id===Number(id));
  const removed=views.splice(index,1)[0]!;
  focusAfter('page');refresh();
  notify(`Removed view “${removed.name}”. Tasks unchanged.`,()=>{views.splice(index,0,removed);});
}
