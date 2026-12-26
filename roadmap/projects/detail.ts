import {
  addWork,changeLinks,changeStage,dateLabel,escape,groupPath,groups,inScope,filterFor,matchingPaths,months,outcomes,ownerName,pathText,people,planned,
  prerequisites,prerequisiteWarning,relations,selected,statuses,statusMark,statusName,taskContext,unexpected,weekForecast,windowLabel,work
} from '../prototype/model.ts';
import type {Status, Work} from '../facts.ts';
import {taskUpdate,updateLabel,type Checkpoint,type Priority} from '../../common/models/task-update.ts';
import {back,bookmarkTask,focusAfter,focusKey,followTask,notify,parentTask,refresh,refreshLens,returnTo,route,trackEditor,type Route} from '../prototype/session.ts';
import {bindFollowUps,holdControls,taskExchanges} from '../review/follow.ts';
import {attachedSources,sourceLink} from '../inbox/inbox.ts';
import {choosePrerequisite,connectionSummary,removePrerequisite} from '../connections/connections.ts';
import {taskKey} from './filing.ts';

const fieldNames = {
  title:'Title',note:'Notes',checkpoint:'Update',owner:'Owner',placement:'Placement',status:'Status',
  window:'Roadmap target',due:'Due date',minutes:'Time left',tags:'Tags',
};
type Field = keyof typeof fieldNames;
type Draft = {
  resume:()=>void; field:Field; base:Work; value:Work; from:string; to:string;
  origin:string; link?:string; needs?:Work[];
  tag:string; reason:string; minutes:string; reference:boolean; find:string; dirty:boolean; more:boolean; secondaryChanged:boolean;
};
const drafts = new Map<string,Draft>();
// A secondary field of a new task can be cancelled without discarding the task.
const initialValues = new WeakMap<Draft,Draft>();
// Starting in another column must not reopen a parked draft from the same group.
const keyOf = (r:Route)=>r.detail!.id || `new:${r.detail!.destination}:${r.detail!.seedStatus ?? 'ready'}`;
const priorities:Record<Priority,string>={high:'High',normal:'Normal',low:'Low'};
const localCapture = '<button type="button" class="local-capture ml-auto text-[13px] text-quiet hover:text-accent" data-action="capture" data-local-capture title="Capture a separate idea without leaving this edit">Capture to Inbox</button>';
const down = '<svg aria-hidden="true" width="14" height="14" viewBox="0 0 16 16"><path d="m4 6 4 4 4-4" fill="none" stroke="currentColor" stroke-width="1.6"/></svg>';
const pencil = '<svg aria-hidden="true" width="16" height="16" viewBox="0 0 16 16"><path d="m2 14 1-4 9-9 3 3-9 9zM10 3l3 3" fill="none" stroke="currentColor" stroke-width="1.25" stroke-linejoin="round"/></svg>';
const plain = (s:string)=>s.trim().toLowerCase();
function draftFor(field:Field,item?:Work):Draft {
  const value:Work = item ? {...item,alsoIn:item.alsoIn ?? []} :
    {id:'',title:'',owner:'',status:route.detail!.seedStatus ?? 'ready',groupId:route.detail!.destination,tags:[],alsoIn:[]};
  const range = value.window?.kind==='range' ? value.window : undefined;
  const origin=route.detail!.placement ?? value.groupId;
  return {resume:bookmarkTask(),field,value,base:{...value},origin,link:origin!==value.groupId?origin:undefined,from:range?.from ?? '',to:range?.to ?? '',
    reason:'',tag:'',minutes:value.minutes?.toString() ?? '',reference:route.detail!.field==='reference',find:'',dirty:false,more:false,secondaryChanged:false};
}
export function hasDraftIn(id:string) {
  for (const d of drafts.values()) {
    if (d.value.groupId===id || d.value.alsoIn?.includes(id)) return true;
  }
  return false;
}
export function parkedEdits() {
  for (const [key,d] of drafts) if (!d.dirty && (!route.detail || key!==keyOf(route))) drafts.delete(key);
  const parked=Array.from(drafts,([key,d])=>({key,d})).filter(({key,d})=>d.dirty && (!route.detail || key!==keyOf(route)));
  return parked.map(({key,d})=>{
    const item=d.value;
    const field=item.id?fieldNames[d.field]:`New task · ${statusName(item.status)}`;
    const where=taskContext(work.find(w=>w.id===item.id) ?? item);
    return {key,field,where,label:item.title || 'Untitled task'};
  });
}
const parkedKey=(id:string,field:Field)=>`parked:${field}:${id}`;
function park(id:string,d:Draft) {
  drafts.delete(id);
  if (d.dirty) drafts.set(parkedKey(id,d.field),d);
}
function activate(id:string,key:string) {
  const d=drafts.get(key)!;
  const active=drafts.get(id);
  if (active) park(id,active);
  drafts.delete(key);
  drafts.set(id,d);
}
export function resumeEdit(key:string) {
  const d=drafts.get(key)!;
  const id=d.value.id;
  if (id && key!==id) {
    activate(id,key);
    if (route.detail?.id===id && !route.detail.field) {
      focusAfter('edit-'+d.field);refreshLens();return;
    }
  }
  d.resume();
}
function labelFor(key:Field,t:Work) {
  return key==='minutes' && t.status==='done' ? 'Time if reopened' : fieldNames[key];
}
function state(status:Status) {
  return `<span class="task-state inline-flex items-center gap-1.5 font-medium" data-state="${status}">${statusMark(status)}${statusName(status)}</span>`;
}
function property(t:Work,key:Field,text:string,empty:boolean) {
  return `<button type="button" class="task-property task-fact" data-detail-field="${key}" data-focus="fact-${key}">
    <span>${labelFor(key,t)}</span><span${empty?' class="text-dim"':''}>${escape(text)}</span></button>`;
}
const owners = [...people,{id:'',name:'Unassigned'}];
function ownerField(item:Work) {
  return `<label class="task-select task-fact"><span>Owner</span><span class="relative flex items-center">
    <select aria-label="Owner" data-detail-field="owner" data-focus="fact-owner">${owners.map(o=>`<option value="${o.id}"${o.id===item.owner?' selected':''}>${escape(o.name)}</option>`).join('')}</select>${down}
  </span></label>`;
}
function workflow(item:Work) {
  if (item.status==='waiting') return state(item.status);
  if (item.status==='done') return `<button class="subtle text-[13px]" data-detail="finish" data-focus="finish">Reopen task</button>${state('done')}`;
  const lock=prerequisites.blocked(item.id)?'disabled aria-describedby="prerequisite-reason"':'';
  return `<div class="w-full"><span class="mb-1.5 block text-[13px] text-quiet">Status</span>
  <div class="task-stages flex w-full items-stretch justify-between gap-0.5" role="group" aria-label="Task status">
    ${(['ready','doing','waiting'] as const).map(status=>`<button type="button" data-stage="${status}" ${status==='doing' && item.status!==status?lock:''}
       data-focus="${item.status===status?'fact-status':'stage-'+status}" aria-pressed="${status===item.status}">${item.status===status?state(status):statusName(status)}${status==='waiting'?'…':''}</button>`).join('')}
    <button type="button" data-detail="finish" data-focus="finish" aria-label="Finish task" ${lock}>Done</button>
  </div></div>`;
}
function properties(t:Work,creating=false) {
  return `<div class="task-properties py-2">
    ${creating?property(t,'note',t.note || 'Add notes',!t.note)+property(t,'checkpoint',t.checkpoint?describeField('checkpoint',t):'Add update or priority',!t.checkpoint):ownerField(t)}
    ${property(t,'minutes',t.minutes===undefined?'Not estimated':`${t.minutes} min`,t.minutes===undefined)}
    ${creating?'':property(t,'window',windowLabel(t),!t.window)}
    ${property(t,'due',t.due?dateLabel(t.due):'No deadline',!t.due)}
    ${property(t,'tags',t.tags.map(s=>'#'+s).join(' ') || 'Add tags',!t.tags.length)}
  </div>`;
}
function updateStamp(point:Checkpoint) {
  const source=point.source==='sample'?'Sample':point.source==='bearing'?'Bearing':point.source==='roadmap'?'Roadmap':'';
  return `<span class="text-[12px] font-normal text-quiet">${source?source+' · ':''}<time datetime="${escape(point.at)}">${escape(updateLabel(point))}</time></span>`;
}
function updateDetail(point?:Checkpoint) {
  if (!point) return `<button class="restart-detail task-link" data-detail-field="checkpoint" data-focus="fact-checkpoint">Add update or priority</button>`;
  return `<button type="button" class="restart-detail grid w-full gap-2" data-detail-field="checkpoint" data-focus="fact-checkpoint">
    <span class="flex flex-wrap items-baseline gap-x-2 gap-y-0.5"><strong class="text-[15px] font-semibold">Update</strong>${updateStamp(point)}<span class="ml-auto text-[13px] text-accent">Edit</span></span>
    ${point.current?`<span class="update-line"><span>Current</span><span>${escape(point.current)}</span></span>`:''}
    ${point.next?`<span class="update-line"><span>Next</span><span class="font-medium">${escape(point.next)}</span></span>`:''}
    ${point.priority?`<span class="update-line"><span>Priority</span><span data-priority="${point.priority}">${priorities[point.priority]}</span></span>`:''}
  </button>`;
}
function forecast(item:Work,target:string) {
  const {before,after,gap}=weekForecast(item,target);
  const effort = before.minutes===after.minutes ? `still ${after.minutes} min` : `${before.minutes} → ${after.minutes} min`;
  const missing = [
    after.unestimated && `${after.unestimated} ${after.unestimated===1?'task needs an estimate':'tasks need estimates'}`,
    after.empty && `${after.empty} ${after.empty===1?'goal needs a task':'goals need tasks'}`,
  ].filter(Boolean);
  const goal = outcomes.find(o=>o.id===target);
  return `${goal?`<span>${gap?'First task for':'For'} ${escape(goal.title)}</span>`:''}
    <strong>If planned: ${effort} for me</strong>
    ${item.owner!=='me'?`<span>${escape(ownerName(item.owner))} · tracked separately</span>`:''}
    ${item.status==='waiting'?'<span class="warn">Still waiting.</span>':''}
    ${missing.map(text=>`<span>${text}</span>`).join('')}`;
}
// An estimate edit rebuilds the inspector, not the weekly commitment.
const proposedGoal=new WeakMap<Work,string>();
function plan(item:Work) {
  const inWeek = planned(item.id);
  const wasUnexpected = unexpected.has(item.id);
  const links = inWeek ? outcomes.filter(o=>selected.get(o.id)!.has(item.id)).map(o=>`<p>${escape(o.title)}</p>`).join('') : '';
  const week=`<span class="flex items-baseline gap-2"><strong class="text-[15px] font-semibold">My week</strong><span class="text-[13px] text-quiet">5–11 Apr</span></span>`;
  return `<section class="detail-week border-t border-line py-2.5" aria-label="My week, 5–11 April">
    ${inWeek?`<div class="flex items-center justify-between gap-2"><h3>${week}</h3>
      <button class="task-link" data-focus="on-week" data-week-link="${item.id}">See plan</button></div>
      <div class="week-membership mt-1 grid gap-1">${links}${selected.get('')!.has(item.id)?'<p>Independent work</p>':''}</div>`:
    `<details data-fold="plan-${item.id}" class="plan-options"><summary class="flex flex-wrap items-center justify-between gap-x-2">${week}<span class="inline-flex items-center gap-1 text-[13px] text-accent">${wasUnexpected?'Logged as unplanned':'Plan or log work'}${down}</span></summary>
      <form id="plan-task" class="mt-2 grid items-end gap-x-3 gap-y-2"><label for="plan-outcome" class="col-span-full text-[13px] text-quiet">Weekly goal</label>
      <select class="col-span-full w-full" id="plan-outcome" name="outcome" data-focus="plan-outcome"><option value="">Independent work</option>${outcomes.map(o=>`<option value="${o.id}">${escape(o.title)}</option>`).join('')}</select>
      <p id="plan-preview" aria-live="polite" class="grid gap-0.5"></p>
      <button class="subtle justify-self-start" data-focus="plan-submit" aria-describedby="plan-preview">Plan for week</button></form>`}
    ${!inWeek || wasUnexpected?`<div class="work-log mt-3 flex flex-wrap items-center gap-x-3 gap-y-1.5 border-t border-line pt-3">
      <button class="subtle" data-focus="unexpected" data-detail="unexpected" aria-describedby="work-log-effect">${wasUnexpected?'Remove log':'Log unplanned work'}</button>
      <p id="work-log-effect" class="grow basis-[168px]">${wasUnexpected?'Logged as unplanned. Removing the log keeps the task and plan.':'Record work without planning or finishing this task.'}</p>
    </div>`:''}
    ${!inWeek?'</details>':''}
  </section>`;
}
function inspect(item:Work,requirement:string,lost:boolean) {
  const here=route.detail!.placement;
  const path = (id:string,home=false)=>`<button class="path-link" data-project="${id || 'unfiled'}"${here===id?' aria-current="location"':''}>${escape(home?taskContext(item):pathText(id))}</button>`;
  const shared = !!item.alsoIn?.length;
  const source = item.source==='printer' ? '<button class="task-link" data-thread data-focus="task-thread">Open original conversation</button>' :
    item.source ? `<div class="task-origin"><h3>Source</h3><p>${escape(item.source)}</p></div>` : '';
  const evidence=(item.intake?.url?sourceLink(item.intake.url):source)+attachedSources(item);
  const pendingNote=drafts.has(parkedKey(item.id,'note'));
  const noteAction=`<button class="task-link task-note shrink-0" data-detail-field="note" data-focus="fact-note">${pendingNote?'Resume notes':item.note?'Edit notes':'Add notes'}</button>`;
  const blocked=prerequisites.blocked(item.id);
  return `<article class="task-inspect">
    <div class="file-list grid text-[13px] text-quiet">
      ${[item.groupId,...item.alsoIn ?? []].map(id=>{
        const home=id===item.groupId;
        const selected=id===(here??item.groupId);
        return `<div class="flex items-baseline justify-between gap-x-3"><div class="min-w-0">${shared?home?'Home: ':'Linked: ':''}${path(id,home)}</div>
          ${!lost && selected?`<button class="task-link shrink-0" data-detail-field="placement" data-focus="fact-placement">${home?'Move or link':'Move link'}</button>`:''}</div>`;
      }).join('')}
    </div>
    <h2 class="task-title"><button class="flex w-full items-start justify-between gap-2" type="button" data-detail-field="title" data-focus="fact-title" title="Edit title · F2"><span>${escape(item.title)}</span>${pencil}</button></h2>
    ${item.note?`<div class="task-note mt-2 flex items-start gap-3"><p class="grow cursor-text whitespace-pre-wrap leading-normal select-text">${escape(item.note)}</p>${noteAction}</div>`:''}
    ${item.status==='waiting' && requirement?'':`<div class="task-actions mt-3 flex items-center justify-between gap-2">${workflow(item)}</div>`}
    ${blocked?`<span id="prerequisite-reason" class="sr-only">${escape(prerequisiteWarning(item))}</span>${connectionSummary(item)}`:''}
    ${requirement}
    <div class="task-updates flex flex-wrap items-center gap-x-4">
      ${updateDetail(item.checkpoint)}
      ${item.note?'':noteAction}
    </div>
    ${properties(item)}
    ${blocked?'':connectionSummary(item)}
    ${plan(item)}
    <div class="task-correspondence grid gap-2 border-t border-line py-2.5">
      ${evidence}${taskExchanges(item)}
    </div>
  </article>`;
}

function choice(action:string,value:string,label:string,on:boolean,start=false) {
  return `<button type="button" data-${action}="${escape(value)}" aria-pressed="${on}" class="choice"${start?' data-edit-start':''}>${escape(label)}</button>`;
}
function placementChange(d:Draft) {
  const before=d.base.alsoIn ?? [], after=d.value.alsoIn!;
  const changes:string[]=[];
  if (d.link!==undefined && d.link!==d.origin) {
    changes.push(d.link?`Link: ${pathText(d.origin)} → ${pathText(d.link)}`:`Remove link: ${pathText(d.origin)}`);
  }
  if (d.base.groupId!==d.value.groupId) changes.push(`Home: ${pathText(d.base.groupId)} → ${pathText(d.value.groupId)}`);
  for (const id of before) if ((d.link===undefined || id!==d.origin) && !after.includes(id)) changes.push(`Remove link: ${pathText(id)}`);
  for (const id of after) if (id!==d.link && !before.includes(id)) changes.push(`New link: ${pathText(id)}`);
  return changes.join('; ');
}
function placement(d:Draft) {
  const t = d.value;
  const linked=d.link!==undefined;
  const extra = t.alsoIn!.map(id=>{
    const remove=!linked || id===d.link || !d.base.alsoIn?.includes(id);
    return `<div class="filed"><span>${id===d.link?'Selected link':'Linked'}: ${escape(pathText(id))}</span>${remove?`<button type="button" data-remove-ref="${id}" aria-label="Remove link to ${escape(pathText(id))}">Remove</button>`:''}</div>`;
  }).join('');
  // Prefer descendants of the current home, then its closest branch. Search
  // still spans the whole workspace and always distinguishes same-name leaves.
  const home = groupPath(linked ? d.link || d.origin : t.groupId);
  const ranked = groups.filter(g=>g.id!==t.groupId && !t.alsoIn!.includes(g.id) && !(linked && d.reference && g.id===d.origin)).map(g=>{
    const path = groupPath(g.id);
    let shared=0;
    while (shared<home.length && home[shared]===path[shared]) shared++;
    return {id:g.id,shared,depth:path.length};
  });
  if (home.length) ranked.sort((a,b)=>b.shared-a.shared || (a.shared ? a.depth-b.depth : 0));
  const places = ranked.map(g=>g.id);
  if (!d.reference && !linked && t.groupId) places.push('');
  return `<div class="placement-preview"><div>${linked?'Home stays':'Home'}: <strong>${escape(pathText(t.groupId))}</strong></div>${extra}</div>
    ${t.id?`<div class="choices relation">${choice('relation',linked?'link':'home',linked?'Move link':'Move home',!d.reference)}${choice('relation','also','Also show in',d.reference)}</div>`:''}
    <input name="find" type="search" data-edit-start placeholder="Find a project or category" value="${escape(d.find)}" aria-label="Find a destination" autocomplete="off">
    <div class="destinations" data-pan="edit-places-${t.id || route.detail!.destination}-${d.link ?? t.groupId}-${d.reference}">${places.map(id=>{
      const path = groupPath(id);
      const leaf = path[path.length-1];
      const parent = leaf?.parentId ? pathText(leaf.parentId) : '';
      return `<button type="button" class="choice" data-destination="${id}"><span>${escape(leaf?.title ?? 'Unfiled')}${parent?` <small>${escape(parent)}</small>`:''}</span></button>`;
    }).join('')}<p hidden>No matching places</p></div>
    ${t.id && !d.dirty?`<p class="field-hint">${d.reference?'One task. Edits apply in every location.':linked?'Only this link moves.':'Moving replaces the home, not other links.'}</p>`:''}`;
}
function timing(d:Draft) {
  const plan = d.value.window;
  const quarters = [1,2,3,4].map(q=>choice('quarter',String(q),`Q${q}`,plan?.kind==='quarter' && plan.q===q)+
    months.slice((q-1)*3,q*3).map((label,i)=>{
      const m = (q-1)*3+i+1;
      return choice('month',String(m),label.slice(0,3),plan?.kind==='month' && plan.m===m);
    }).join('')).join('');
  return `<div class="month-matrix" aria-label="2027">${quarters}</div>
    <div class="choices">${choice('period','unscheduled','Unscheduled',!plan)}${choice('period','range','Exact dates',plan?.kind==='range')}<span class="muted">2027</span></div>
    ${plan?.kind==='range'?`<div class="exact-range"><label>From<input type="date" name="from" required value="${d.from}" min="2027-01-01" max="2027-12-31"></label><label>To<input type="date" name="to" required value="${d.to}" min="2027-01-01" max="2027-12-31"></label></div>`:''}`;
}
function reasonField(d:Draft) {
  const waiting=d.value.status==='waiting';
  return `<label class="task-reason" ${waiting?'':'hidden'}>Waiting for<input name="reason" required ${waiting?'':'disabled'} value="${escape(d.reason)}" placeholder="What’s missing?" maxlength="280"></label>`;
}
function fieldControl(d:Draft) {
  const t = d.value;
  switch (d.field) {
    case 'checkpoint': return `<div class="restart-edit grid gap-3">
        ${d.base.checkpoint?updateStamp(d.base.checkpoint):''}
        <label>Current<textarea name="current" rows="3" maxlength="640" data-focus="edit-checkpoint" placeholder="What changed?">${escape(t.checkpoint?.current ?? '')}</textarea></label>
        <label>Next<textarea name="next" rows="2" maxlength="640" placeholder="The next action">${escape(t.checkpoint?.next ?? '')}</textarea></label>
        <div class="flex flex-wrap items-end justify-between gap-2"><label>Priority<select class="min-w-[140px]" name="priority">
          <option value="">No priority</option>${Object.entries(priorities).map(([key,label])=>`<option value="${key}"${key===t.checkpoint?.priority?' selected':''}>${label}</option>`).join('')}
        </select></label>
        <button type="button" class="task-link" data-clear-update>Clear update</button></div>
      </div>`;
    case 'title': return `<textarea name="title" rows="2" aria-label="Title" required maxlength="240" autocomplete="off">${escape(t.title)}</textarea>`;
    case 'placement': return placement(d);
    case 'note': return `<textarea name="note" aria-label="Notes" data-pan="edit-note-${t.id || route.detail!.destination}" rows="5" placeholder="What should someone know when they pick this up?">${escape(t.note ?? '')}</textarea>`;
    case 'owner': return `<div class="value-list">${owners.map(p=>choice('owner',p.id,p.name,p.id===t.owner,p.id===t.owner)).join('')}</div>`;
    case 'window': return timing(d);
    case 'due': return `<label>Due in 2027<span class="date-entry"><input type="date" name="due" required ${t.due?'':'data-empty'} value="${t.due ?? ''}" min="2027-01-01" max="2027-12-31"></span></label>
      ${t.due===''?'<p class="field-alert">Incomplete date. Enter it again or cancel to keep the saved date.</p>':''}
      ${t.due || d.base.due?'<button type="button" data-no-date class="link">Clear date</button>':''}`;
    case 'status': return `<div class="value-list">${statuses.filter(s=>s!=='waiting' || d.base.status!=='done').map(s=>`<button type="button" class="choice" data-status="${s}" aria-pressed="${t.status===s}"${s===t.status?' data-edit-start':''} ${prerequisites.prevents(d.base,s)?'disabled':''}>${state(s)}${s==='waiting'?'…':''}</button>`).join('')}</div>
      ${prerequisites.blocked(t.id)?`<p class="field-alert mt-2">${escape(prerequisiteWarning(t))}</p>`:''}
      ${t.status==='waiting'?reasonField(d):''}`;
    case 'minutes': return `<div class="choices">${[15,30,45,60].map(n=>choice('minutes',String(n),`${n} min`,String(n)===d.minutes)).join('')}${choice('minutes','','No estimate',d.minutes==='')}</div><label>Other minutes<input type="number" min="1" step="1" name="minutes" value="${escape(d.minutes)}" inputmode="numeric"></label>`;
    case 'tags': {
      const tags = new Set([...work.flatMap(w=>w.tags),...t.tags]);
      return `<input name="tag" aria-label="New tags" value="${escape(d.tag)}" placeholder="New tags, separated by commas" maxlength="200" autocomplete="off">
        <div class="choices tag-choices">${[...tags].sort().map(tag=>choice('tag',tag,'#'+tag,t.tags.includes(tag))).join('')}</div>`;
    }
  }
}
function cancel(d:Draft) {
  const text = !d.value.id && d.field!=='title'?(d.secondaryChanged?'Discard changes':'Back'):d.dirty?'Discard':'Cancel';
  return `<button type="button" class="link" data-detail="cancel">${text}</button>`;
}
function composer(d:Draft) {
  const t=d.value;
  const pending=d.needs?.some(task=>task.status!=='done');
  const invalid=d.needs?.some(task=>!work.includes(task));
  const advanced=t.status==='doing'||t.status==='done';
  return `<form id="edit-task" class="task-edit new-task grid grid-cols-1">
    <input class="new-title" name="title" data-focus="edit-title" aria-label="Task title" required placeholder="What needs doing?" maxlength="240" value="${escape(t.title)}" autocomplete="off">
    <button type="button" class="destination task-fact" data-detail-field="placement" data-focus="fact-placement"><span>Location</span><span class="flex items-baseline justify-between gap-2"><strong class="font-medium">${escape(pathText(t.groupId))}</strong><span class="shrink-0 text-[13px] text-accent">Change</span></span></button>
    <label class="task-select task-fact"><span>Status</span><span class="relative flex items-center">
      <select name="status" data-focus="fact-status">${statuses.map(status=>`<option value="${status}"${status===t.status?' selected':''}${pending && (status==='doing'||status==='done')?' disabled':''}>${statusName(status)}</option>`).join('')}</select>${down}
    </span></label>
    ${reasonField(d)}
    ${ownerField(t)}${property(t,'window',windowLabel(t),!t.window)}
    <button type="button" class="details-toggle task-link mt-1 inline-flex items-center gap-1 justify-self-start" data-detail="more" aria-expanded="${d.more}" aria-controls="new-extras">${down} ${d.more?'Hide details':'More details'}</button>
    <div id="new-extras" ${d.more?'':'hidden'}>
      <button type="button" class="task-link" data-add-need data-focus="add-need" aria-haspopup="dialog">Add prerequisite</button>
      ${d.needs?.map(task=>`<div class="flex items-center gap-2 text-[13px]">${statusMark(task.status)}<span class="flex-1">${escape(task.title)}</span>
        <button type="button" class="need-remove" data-drop-need="${task.id}" aria-label="Remove prerequisite: ${escape(task.title)}">×</button></div>`).join('') ?? ''}
      ${properties(t,true)}
    </div>
    ${invalid?'<p class="field-alert">A prerequisite was undone. Remove it under More details.</p>':
      pending?`<p class="field-alert">${advanced?'Choose Not started or Waiting. ':''}Finish prerequisites before starting this task.</p>`:''}
    <div class="edit-submit"><button class="primary">Add task</button>${cancel(d)}${localCapture}</div>
  </form>`;
}
function updateAction(d:Draft) {
  const point=d.value.checkpoint;
  if (d.base.checkpoint && !point?.current.trim() && !point?.next.trim() && !point?.priority) return 'Remove update';
  return d.value.id?'Save update':'Set update';
}
function editor(d:Draft,quick:boolean,item?:Work) {
  if (!item && d.field==='title') return composer(d);
  const t=d.value;
  const title=item?.title ?? (t.title || 'New task');
  const subject = quick || d.field==='title' ? '' : `<h2>${escape(title)}</h2>`;
  const context = quick || d.field==='placement' ? '' : `<p class="edit-context">${escape(item?taskContext(item):pathText(t.groupId))}</p>`;
  const changed = item && item.status!==d.base.status ? `<p class="field-alert">Now ${statusName(item.status)}${item.blocker?': '+escape(item.blocker):''}. Only ${fieldNames[d.field].toLowerCase()} will change.</p>` : '';
  const instant = d.field==='owner' || (d.field==='status' && t.status!=='waiting') || (d.field==='window' && t.window?.kind!=='range') || (d.field==='placement' && !item);
  const verb = item?'Save':'Set';
  const label = d.field==='status'?'Mark waiting':d.field==='checkpoint'?updateAction(d):`${verb} ${fieldNames[d.field].toLowerCase()}`;
  return `<form id="edit-task" class="task-edit" data-editing="${d.field}">${subject}${context}${changed}
    ${quick && route.detail!.field?'':`<h3>${labelFor(d.field,item ?? t)}</h3>`}
    <div class="field-body">${fieldControl(d)}</div>
    <div class="edit-submit">
      ${item && d.field==='placement' && d.dirty?`<p class="move-preview" id="placement-change">${escape(placementChange(d))}</p>`:''}
      ${instant?'':`<button class="primary" data-focus="edit-save-${d.field}"${d.field==='placement'?d.dirty?' aria-describedby="placement-change"':' disabled':''}>${label}</button>`}
      ${item && d.field==='note' && !route.detail!.field?'<button type="button" data-park-note class="link" '+(d.dirty?'':'hidden')+'>Keep draft</button>':''}${cancel(d)}
      ${d.field==='title' || d.field==='note' || (d.field==='status' && t.status==='waiting') ? localCapture : ''}</div>
  </form>`;
}
function patch(d:Draft):Partial<Work> {
  const t = d.value;
  switch (d.field) {
    case 'title': return {title:t.title.trim()};
    case 'checkpoint': return {checkpoint:t.checkpoint};
    case 'note': return {note:t.note?.trim()};
    case 'status': return {status:t.status,blocker:t.status==='waiting'?d.reason.trim():undefined,prior:t.status==='waiting'?d.base.status==='doing'?'doing':'ready':undefined};
    case 'placement': return {groupId:t.groupId,alsoIn:t.alsoIn};
    case 'minutes': return {minutes:d.minutes ? Number(d.minutes) : undefined};
    case 'window': return {window:t.window?.kind==='range'?{kind:'range',from:d.from,to:d.to}:t.window};
    case 'owner': return {owner:t.owner};
    case 'due': return {due:t.due || undefined};
    case 'tags': {
      const tags = new Set(t.tags);
      const vocabulary = new Map(work.flatMap(w=>w.tags).map(tag=>[plain(tag),tag]));
      for (const name of d.tag.split(',').map(s=>s.trim()).filter(Boolean)) {
        if (!vocabulary.has(plain(name))) vocabulary.set(plain(name),name);
        tags.add(vocabulary.get(plain(name))!);
      }
      return {tags:[...tags]};
    }
  }
}
// Compare the field we actually write, not object identity. Moving a task must
// invalidate a pending refile, never an unrelated paragraph of private notes.
function sameField(field:Field,a:Partial<Work>,b:Work) {
  switch (field) {
    case 'window': {
      const x=a.window,y=b.window;
      if (!x || !y) return x===y;
      if (x.kind==='range') return y.kind==='range' && x.from===y.from && x.to===y.to;
      if (x.kind==='month') return y.kind==='month' && x.year===y.year && x.m===y.m;
      return y.kind==='quarter' && x.year===y.year && x.q===y.q;
    }
    case 'tags':
    case 'placement': {
      if (field==='placement' && a.groupId!==b.groupId) return false;
      const key=field==='tags'?'tags':'alsoIn';
      const x=a[key] ?? [],y=b[key] ?? [];
      return x.length===y.length && x.every(id=>y.includes(id));
    }
    case 'checkpoint': return a.checkpoint?.priority===b.checkpoint?.priority &&
      (a.checkpoint?.current.trim() || '')===(b.checkpoint?.current.trim() || '') &&
      (a.checkpoint?.next.trim() || '')===(b.checkpoint?.next.trim() || '');
    case 'note': case 'title': return (a[field]?.trim() || '')===(b[field]?.trim() || '');
    case 'due': return (a.due || '')===(b.due || '');
    default: return a[field]===b[field];
  }
}
function dirtyState(d:Draft) {
  const nested=!d.value.id && d.field!=='title';
  const parent=nested?initialValues.get(d):undefined;
  const original=parent?.value ?? d.base;
  const t=d.value;
  let changed:boolean;
  if (!t.id && d.field==='title') {
    changed=!!(t.title.trim() || t.owner || t.note?.trim() || t.due || t.minutes || t.window || t.tags.length || d.needs?.length ||
      t.groupId!==d.base.groupId || t.status!==d.base.status || (t.status==='waiting' && d.reason.trim()) || !sameField('checkpoint',t,d.base));
  } else if (d.field==='window' && t.window?.kind==='range') {
    const old=original.window?.kind==='range'?original.window:undefined;
    changed=d.from!==(old?.from ?? '') || d.to!==(old?.to ?? '');
  } else if (d.field==='status') changed=!!d.reason.trim();
  else changed=!sameField(d.field,d.field==='minutes' || (d.field==='tags' && d.tag) ? patch(d) : t,original);
  if (d.field==='due' && t.due==='') changed=true;
  d.secondaryChanged=nested && changed;
  d.dirty=changed || !!parent?.dirty;
}
function describeField(field:Field,t:Work) {
  switch (field) {
    case 'checkpoint': {
      const point=t.checkpoint;
      return [point?.current.trim() && `Current: ${point.current.trim()}`,point?.next.trim() && `Next: ${point.next.trim()}`,
        point?.priority && `Priority: ${priorities[point.priority]}`].filter(Boolean).join('\n') || 'No update';
    }
    case 'placement': return [pathText(t.groupId),...(t.alsoIn ?? []).map(id=>'Also in: '+pathText(id))].join('\n');
    case 'owner': return ownerName(t.owner);
    case 'status': return statusName(t.status)+(t.blocker?': '+t.blocker:'');
    case 'window': return windowLabel(t);
    case 'minutes': return t.minutes===undefined?'No estimate':`${t.minutes} min`;
    case 'tags': return t.tags.join(', ') || 'No tags';
    case 'due': return t.due?dateLabel(t.due):'No deadline';
    default: return t[field] || 'Empty';
  }
}
// A change in another view may have moved a sibling link. Preserve the live
// siblings and replay only this draft's explicit additions and removals.
function rebasePlacement(d:Draft,item:Work) {
  const current=item.alsoIn ?? [],base=d.base.alsoIn ?? [],draft=d.value.alsoIn!;
  if (d.link!==undefined ? !current.includes(d.origin) : item.groupId!==d.origin) return;
  const groupId=d.link!==undefined?item.groupId:d.value.groupId;
  const alsoIn=current.filter(id=>!base.includes(id) || draft.includes(id));
  for (const id of draft) if (!base.includes(id)) {
    if (current.includes(id)) return;
    alsoIn.push(id);
  }
  if (alsoIn.includes(groupId)) return;
  return {groupId,alsoIn};
}
function conflict(d:Draft,item:Work,requirement:string) {
  const change=patch(d);
  const draft=d.field==='window' && change.window?.kind==='range' ?
    `${d.from || 'No start date'} → ${d.to || 'No end date'}` : describeField(d.field,{...d.value,...change});
  const moved=d.field==='placement' && !rebasePlacement(d,item);
  const blocked=d.field==='status' && item.status==='waiting';
  return `<div class="task-edit"><h2>${escape(item.title)}</h2>
    <p class="field-alert" role="alert">${fieldNames[d.field]} changed while you were editing.</p>
    <h3>Current value</h3><p class="lost-draft">${escape(describeField(d.field,item))}</p>
    <h3>Your draft</h3><p class="lost-draft">${escape(draft)}</p>
    ${blocked?requirement:''}
    ${moved?'<p class="field-alert">This move no longer fits the current paths. Reload to choose again.</p>':''}
    <div class="edit-submit">${blocked || moved?'':'<button class="subtle" data-detail="review">Review draft</button>'}
      <button class="link" data-detail="reload">Discard draft and reload</button></div></div>`;
}
function finishEdit(d:Draft,item?:Work) {
  if (item && !sameField(d.field,d.base,item)) { refreshLens(); return; }
  const changed = patch(d);
  if (!item && d.field!=='title') {
    if (d.field==='checkpoint' && sameField('checkpoint',changed,d.base)) changed.checkpoint=undefined;
    Object.assign(d.value,changed);
    const field=d.field;
    d.field='title'; d.tag=''; d.find=''; dirtyState(d);
    focusAfter(field==='placement'?'edit-title':'fact-'+field); refreshLens(); return;
  }
  if (item && sameField(d.field,changed,item)) {
    // Dismissing by choosing the current value must not replace the last Undo.
    drafts.delete(keyOf(route));
    if (route.detail!.field) back();
    else { focusAfter('fact-'+d.field); refreshLens(); }
    return;
  }
  const {title,groupId,minutes,note,due,window,owner,tags,status,checkpoint} = d.value;
  // Stamp only committed updates, never a parked draft or a conflict preview.
  if (d.field==='checkpoint' || (!item && checkpoint)) {
    changed.checkpoint=taskUpdate(item?.checkpoint,checkpoint ?? {current:'',next:''},'roadmap');
  }
  const saved = item ?? addWork(title.trim(),groupId,{minutes,note,due,window,owner,tags,status,
    ...(status==='waiting'?{blocker:d.reason.trim(),prior:'ready'}:{})});
  const statusEdit=item && d.field==='status';
  const before = item && !statusEdit && Object.fromEntries(Object.keys(changed).map(k=>[k,item[k as keyof Work]]));
  const scope=route.peer && (route.detail!.origin.startsWith(`tl:${route.peer}:`) || route.detail!.origin==='peer-create') ? route.peer : route.scope;
  const filter=filterFor(scope);
  const wasHere=!item || matchingPaths(saved,filter,scope).length>0;
  const undoStage=statusEdit ? changeStage(saved,status,d.reason) : undefined;
  if (statusEdit && !undoStage) {refreshLens();return;}
  if (!statusEdit) Object.assign(saved,changed);
  const undoNeeds=!item && d.needs?.length ? changeLinks(relations.length,0,d.needs.map(t=>({kind:'requires',from:saved.id,to:t.id}))) : undefined;
  drafts.delete(keyOf(route));
  const hidden = wasHere && !['week','inbox','followups'].includes(route.page) && !matchingPaths(saved,filter,scope).length;
  const where = hidden ? (inScope(saved,scope)?' Outside the filtered results when saved.':` Moved out of ${pathText(scope)}.`) : '';
  const label = !item ? `Added in ${pathText(saved.groupId)}` : d.field==='status' ? statusName(saved.status) :
    d.field==='owner' ? `Owner: ${ownerName(saved.owner)}` : d.field==='placement'?placementChange(d):
    d.field==='checkpoint' && !saved.checkpoint?'Update removed':`${fieldNames[d.field]} saved`;
  const origin=route.detail!.origin;
  const moved=d.field==='placement' && (d.link ?? saved.groupId)!==d.origin;
  notify(`${saved.title} · ${label}.${where}`,()=>{
    if (undoStage) undoStage();
    else if (item) Object.assign(saved,before);
    else {
      undoNeeds?.();
      work.splice(work.indexOf(saved),1);
    }
    if (moved) focusAfter(origin);
  },saved.id,item?`Undo ${fieldNames[d.field]}`:'Undo new task');
  if (hidden || moved) focusAfter('result');
  else if (!item && route.page==='table') focusAfter(taskKey(saved.groupId,saved.id));
  else if (!item && route.page==='board') focusAfter('move-'+saved.id);
  else if (!item && route.page==='projects' && (saved.groupId || 'unfiled')===route.scope) focusAfter('direct-'+saved.id);
  if (!item || route.detail!.field || hidden || moved) back(true);
  else { focusAfter(d.field==='status' && saved.status==='waiting'?'fact-owner':d.field==='status' && saved.status==='done'?'finish':'fact-'+d.field); refresh(); }
}

// Arrows compare choices; only activation changes a value. Search keeps the
// caret until the user explicitly moves into the destination list.
function navigateChoices(e:KeyboardEvent,form:HTMLFormElement) {
  if (e.isComposing || e.metaKey || e.ctrlKey || e.altKey || e.shiftKey) return;
  const target=e.target as HTMLElement;
  if (target.matches('[name=find]') && (e.key==='Enter' || e.key==='ArrowDown')) {
    e.preventDefault();
    const first = form.querySelector<HTMLButtonElement>('[data-destination]:not([hidden])');
    if (e.key==='Enter') first?.click(); else first?.focus();
    return;
  }
  if (!target.matches('.choice') || !['ArrowUp','ArrowDown','ArrowLeft','ArrowRight','Home','End'].includes(e.key)) return;
  const list=target.parentElement!;
  const buttons=[...list.querySelectorAll<HTMLElement>('.choice:not([hidden],:disabled)')];
  const at=buttons.indexOf(target);
  const stride=list.matches('.month-matrix')?4:1;
  let index:number;
  switch(e.key) {
    case 'Home': index=0; break;
    case 'End': index=buttons.length-1; break;
    case 'ArrowUp': index=at-stride; break;
    case 'ArrowDown': index=at+stride; break;
    case 'ArrowLeft': index=at-1; break;
    case 'ArrowRight': index=at+1; break;
    default: return;
  }
  e.preventDefault();
  if (index<0 && target.hasAttribute('data-destination')) form.querySelector<HTMLInputElement>('[name=find]')!.focus();
  else buttons[index]?.focus();
}
function bindEdit(root:HTMLElement,d:Draft,item?:Work) {
  const form = root.querySelector<HTMLFormElement>('#edit-task')!;
  trackEditor(form,d);
  const t = d.value;
  const start = form.querySelector<HTMLElement>('[data-edit-start]') ?? form.querySelector<HTMLElement>('.choice[aria-pressed=true]');
  if (start && !start.dataset.focus) {
    start.dataset.editStart='';
    start.dataset.focus='edit-'+d.field;
  }
  function commit() {
    const invalid = (name:string,message:string)=>{
      const input = form.elements.namedItem(name) as HTMLInputElement;
      input.setCustomValidity(message); input.reportValidity();
    };
    if (d.field==='title' && !t.title.trim()) return invalid('title','Enter a task title.');
    if (!item && d.field==='title' && d.needs?.some(task=>!work.includes(task) || (task.status!=='done' && (t.status==='doing'||t.status==='done')))) {
      d.more=true;
      focusAfter('add-need');
      refreshLens();
      return;
    }
    if ((d.field==='status' || (!item && d.field==='title')) && t.status==='waiting' && !d.reason.trim()) return invalid('reason','Name the requirement.');
    if (d.field==='window' && t.window?.kind==='range' && d.from>d.to) return invalid('to','The end must be on or after the start.');
    finishEdit(d,item);
  }
  // One stop per group: Tab can always get to Save without visiting every
  // month, tag or destination. Restore the stop when a search hides it.
  function tabStop(group:HTMLElement,current?:HTMLElement) {
    const buttons=group.querySelectorAll<HTMLElement>('.choice:not([hidden],:disabled)');
    const stop=current ?? group.querySelector('.choice[aria-pressed=true]:not([hidden])') ?? buttons[0];
    for (const b of buttons) b.tabIndex=b===stop?0:-1;
  }
  for (const group of form.querySelectorAll<HTMLElement>('.choices,.month-matrix,.value-list')) tabStop(group);
  form.addEventListener('focusin',event=>{
    const button=event.target as HTMLElement;
    if (button.matches('.choice') && button.tabIndex===-1) tabStop(button.parentElement!,button);
  });
  function filterPlaces() {
    const terms=plain(d.find).split(/\s+/);
    const list=form.querySelector<HTMLElement>('.destinations')!;
    for (const b of list.querySelectorAll<HTMLButtonElement>('[data-destination]')) b.hidden=!terms.every(term=>b.textContent!.toLowerCase().includes(term));
    list.querySelector('p')!.hidden=!!list.querySelector('[data-destination]:not([hidden])');
    tabStop(list);
  }
  if (d.field==='placement') filterPlaces();
  function touch() {
    const was=d.dirty,secondary=d.secondaryChanged;
    dirtyState(d);
    if (d.field==='checkpoint' && d.base.checkpoint) {
      const save=form.querySelector<HTMLButtonElement>('[data-focus=edit-save-checkpoint]')!;
      const label=updateAction(d);
      if (save.textContent!==label) save.textContent=label;
    }
    if (was===d.dirty && secondary===d.secondaryChanged) return;
    const parkButton=form.querySelector<HTMLButtonElement>('[data-park-note]');
    if (parkButton) parkButton.hidden=!d.dirty;
    const button=form.querySelector<HTMLButtonElement>('[data-detail=cancel]')!;
    button.textContent=!item && d.field!=='title' ? (d.secondaryChanged?'Discard changes':'Back') : d.dirty?'Discard':'Cancel';
  }
  form.addEventListener('submit',event=>{event.preventDefault();commit();});
  form.addEventListener('input',event=>{
    const input = event.target as HTMLInputElement;
    input.setCustomValidity('');
    if (input.name==='find') { d.find=input.value; filterPlaces(); return; }
    const v = input.value;
    if (input.dataset.detailField==='owner') t.owner=v;
    switch (input.name) {
      case 'title': t.title=v; break;
      case 'note': t.note=v; break;
      case 'current': case 'next': case 'priority': {
        const point=t.checkpoint ?? {current:'',next:'',at:''};
        t.checkpoint=input.name==='priority'?{...point,priority:(v || undefined) as Priority|undefined}:{...point,[input.name]:v};
        break;
      }
      case 'status': {
        t.status=v as Status;
        const reason=form.elements.namedItem('reason') as HTMLInputElement;
        reason.disabled=reason.closest('label')!.hidden=t.status!=='waiting';
        break;
      }
      case 'due':
        t.due=v;
        input.toggleAttribute('data-empty',!v && !input.validity.badInput);
        if (v) form.querySelector('.field-body .field-alert')?.remove();
        break;
      case 'tag': d.tag=v; break;
      case 'reason': d.reason=v; break;
      case 'from': d.from=v; form.querySelector<HTMLInputElement>('[name=to]')!.setCustomValidity(''); break;
      case 'to': d.to=v; break;
      case 'minutes':
        d.minutes=v;
        for (const choice of form.querySelectorAll<HTMLButtonElement>('[data-minutes]')) {
          choice.setAttribute('aria-pressed',String(!input.validity.badInput && choice.dataset.minutes===v));
        }
        break;
    }
    touch();
  });
  form.addEventListener('keydown',event=>{
    if (event.isComposing) return;
    if (event.key==='Enter' && event.target instanceof HTMLTextAreaElement && (event.target.name==='title' || event.metaKey || event.ctrlKey)) {
      event.preventDefault(); form.requestSubmit(); return;
    }
    navigateChoices(event,form);
  });
  form.addEventListener('click',event=>{
    const b = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    const a = b.dataset;
    let next = '';
    if (a.detail==='more') {
      d.more=!d.more;
      form.querySelector<HTMLElement>('#new-extras')!.hidden=!d.more;
      b.setAttribute('aria-expanded',String(d.more));
      b.innerHTML=down+(d.more?' Hide details':' More details'); return;
    }
    if (a.clearUpdate!==undefined) {
      t.checkpoint=undefined;
      for (const input of form.querySelectorAll<HTMLTextAreaElement|HTMLSelectElement>('.restart-edit textarea,.restart-edit select')) input.value='';
      touch();
      form.querySelector<HTMLTextAreaElement>('[name=current]')!.focus();
      return;
    }
    if (a.relation) { d.reference=a.relation==='also'; focusAfter('edit-find'); refreshLens(); return; }
    if (a.owner!==undefined) t.owner=a.owner;
    else if (a.minutes!==undefined) d.minutes=a.minutes;
    else if (a.noDate!==undefined) t.due=undefined;
    else if (a.status) { t.status=a.status as Status; if (t.status==='waiting') next='edit-reason'; }
    else if (a.month) t.window={kind:'month',year:2027,m:Number(a.month)};
    else if (a.quarter) t.window={kind:'quarter',year:2027,q:Number(a.quarter)};
    else if (a.period==='unscheduled') t.window=undefined;
    else if (a.period==='range') { t.window={kind:'range',from:d.from,to:d.to}; next='edit-from'; }
    else if (a.destination!==undefined) {
      const dest=a.destination;
      if (dest===t.groupId || t.alsoIn!.includes(dest) || (!dest && (d.reference || d.link!==undefined))) return;
      if (d.reference) t.alsoIn=[...t.alsoIn!,dest];
      else if (d.link!==undefined) {
        t.alsoIn=d.link?t.alsoIn!.map(id=>id===d.link?dest:id):[...t.alsoIn!,dest];
        d.link=dest;
      } else t.groupId=dest;
      d.find='';
      if (item) next='edit-find';
    } else if (a.removeRef) {
      t.alsoIn=t.alsoIn!.filter(id=>id!==a.removeRef);
      if (a.removeRef===d.link) d.link='';
      next='edit-find';
    }
    else if (a.tag) {
      const chosen = !t.tags.includes(a.tag);
      t.tags = chosen ? [...t.tags,a.tag] : t.tags.filter(tag=>tag!==a.tag);
      b.setAttribute('aria-pressed',String(chosen)); touch(); return;
    } else return;
    if (next) {
      dirtyState(d);
      focusAfter(d.field==='placement' && d.dirty?'edit-save-placement':next);
      refreshLens();
    } else commit();
  });
}
export function renderDetail(root:HTMLElement) {
  const {id,field:action,origin,placement:here} = route.detail!;
  const field=action==='reference'?'placement':action;
  const item = work.find(t=>t.id===id);
  const key = keyOf(route);
  if (item && field && !drafts.has(key) && drafts.has(parkedKey(id,field as Field))) activate(key,parkedKey(id,field as Field));
  let d = drafts.get(key);
  if (id && !item) {
    root.innerHTML = `<div class="task-edit">This task was undone. ${d?.dirty?`<p class="lost-draft">${escape(describeField(d.field,{...d.value,...patch(d)}))}</p><button class="link" data-detail="cancel">Discard draft</button>`:''} <button class="link" data-back>Close</button></div>`;
    root.querySelector<HTMLButtonElement>('[data-detail=cancel]')?.addEventListener('click',()=>{drafts.delete(key); back();});
    return;
  }
  const lost=!!item && here!==undefined && here!==item.groupId && !item.alsoIn?.includes(here);
  if (d?.field==='placement' && !d.dirty && (lost || d.origin!==(here ?? item?.groupId)) && item) {
    drafts.delete(key); d=undefined;
  }
  if (d && item && !d.dirty && ((field && d.field!==field) || !sameField(d.field,d.base,item))) {
    const next = field as Field || d.field;
    drafts.delete(key);
    d=next==='status' && item.status==='waiting' ? undefined : draftFor(next,item);
    if (d) drafts.set(key,d);
  }
  if (!d && (!id || field) && !(item?.status==='waiting' && field==='status') && !(lost && field==='placement')) {
    d = draftFor((field as Field) || 'title',item);
    drafts.set(key,d);
  }
  const stale = d && item && !sameField(d.field,d.base,item);
  const requirement = item?.status==='waiting' && (!d || stale) ? `<section class="task-requirement" aria-label="Waiting for"><h3>Waiting for</h3><p>${escape(item.blocker!)}</p>${holdControls(item)}</section>` : '';
  const missing = item && origin!=='page' && origin!=='result' && !focusKey(origin);
  const quick = !!(item && d && field===d.field && field!=='title' && field!=='note' && field!=='checkpoint' && !stale);
  root.classList.toggle('quick-chooser',quick);
  if (quick) {
    root.dataset.chooser=d!.field;
    root.setAttribute('aria-label',`${labelFor(d!.field,item!)}: ${item!.title}`);
  }
  const inline = item && d && !field && !stale && ['minutes','due','tags','window'].includes(d.field);
  const heading = quick?`${labelFor(d!.field,item!)} · ${escape(item!.title)}`:!id?'New task':d?.dirty?'Task draft':'Task';
  const parent=parentTask();
  const prior=parent && !d ? work.find(t=>t.id===parent) : undefined;
  root.innerHTML = `<header class="lens-heading sticky top-0 z-10 flex items-center gap-3 border-b border-edge bg-sheet text-[13px]" ${quick?'':'data-lens-grip'}>
    ${prior?`<button type="button" class="task-link mr-auto min-w-0 truncate" data-back data-focus="back-to-task" title="Back to ${escape(prior.title)}">← ${escape(prior.title)}</button>`:`<span class="mr-auto min-w-0 truncate font-semibold">${heading}</span>`}
    ${item && !d?'<button class="shrink-0 text-quiet hover:text-accent" data-keep="'+id+'">Keep as reference</button>':''}
    <button class="shrink-0 text-center text-[20px] leading-none text-quiet hover:bg-raised hover:text-ink" ${parent?'data-close-tasks':'data-back'} data-focus="lens-close" aria-label="Close task" title="${parent?'Close all task details':'Close · Escape'}">×</button></header>
    ${lost?`<p class="field-alert">No longer in ${escape(pathText(here!))}.</p>`:missing?`<p class="field-alert">${origin.startsWith('week-related-') && item.status!=='waiting'?'No longer waiting.':'Original position no longer visible.'} ${escape(pathText(item.groupId))}</p>`:''}
    ${d?.dirty && d.field==='placement' && here!==undefined && here!==d.origin?`<p class="field-alert">This draft is for ${escape(pathText(d.origin))}.</p>`:''}
    ${d?.dirty && field && field!==d.field?`<p class="field-alert">Finish or discard your ${fieldNames[d.field].toLowerCase()} draft before changing ${fieldNames[field as Field].toLowerCase()}.</p>`:''}
    ${stale?conflict(d!,item!,requirement):d && !inline?editor(d,quick,item):inspect(item!,requirement,lost)}`;
  root.querySelector<HTMLButtonElement>('[data-close-tasks]')?.addEventListener('click',()=>returnTo(r=>!r.detail));
  if (inline) {
    const active=root.querySelector<HTMLElement>(`[data-detail-field="${d!.field}"]`)!;
    for (const sibling of root.querySelectorAll<HTMLElement>('.task-inspect>:not(.task-properties),.task-properties>*')) sibling.inert=true;
    active.outerHTML=editor(d!,true,item);
  }
  if (item && !quick && !prior) {
    const bar=root.querySelector<HTMLElement>('.lens-heading')!;
    const name=bar.querySelector('span')!;
    const title=root.querySelector<HTMLElement>('h2');
    if (title) root.addEventListener('scroll',()=>{
      const scrolled=root.scrollTop+bar.offsetHeight>=title.offsetTop+title.offsetHeight;
      if (scrolled===name.hasAttribute('title')) return;
      name.textContent=scrolled?item.title:heading;
      if (scrolled) name.title=item.title; else name.removeAttribute('title');
    },{passive:true});
  }
  if (d && !stale) {
    bindEdit(root,d,item);
    if (d.field==='placement') {
      const list=root.querySelector<HTMLElement>('.destinations')!;
      const input=root.querySelector<HTMLInputElement>('[name=find]')!;
      const showList=()=>{
        const body=list.parentElement!;
        const entry=list.querySelector<HTMLElement>('button:not([hidden])') ?? list;
        const overlap=entry.getBoundingClientRect().bottom-body.getBoundingClientRect().bottom;
        if (overlap>0) body.scrollTop+=Math.min(overlap+4,input.getBoundingClientRect().top-body.getBoundingClientRect().top);
      };
      input.addEventListener('focus',showList);
      input.addEventListener('input',showList);
    }
    const keep=root.querySelector<HTMLButtonElement>('[data-park-note]');
    if (keep) keep.onclick=()=>{park(key,d);focusAfter('fact-note');refreshLens();};
    root.addEventListener('keydown',event=>{
      if (event.defaultPrevented || event.isComposing || event.key!=='Escape' || field) return;
      if (keep && d.dirty) {event.preventDefault();keep.click();return;}
      if ((item && !d.dirty) || (!item && d.field!=='title' && !d.secondaryChanged)) {
        event.preventDefault();
        root.querySelector<HTMLButtonElement>('[data-detail=cancel]')!.click();
      }
    });
  }
  bindFollowUps(root);
  if (!d && item) root.addEventListener('change',event=>{
    const select=event.target as HTMLSelectElement;
    if (select.dataset.detailField!=='owner') return;
    const edit=draftFor('owner',item);
    edit.value.owner=select.value;
    finishEdit(edit,item);
  });
  root.addEventListener('click',event=>{
    const b = (event.target as Element).closest<HTMLButtonElement>('button');
    if (!b) return;
    const action = b.dataset.detail;
    if (b.dataset.linkedTask) {
      followTask(b.dataset.linkedTask,b.dataset.focus!);
      return;
    }
    if (b.hasAttribute('data-add-need') || b.dataset.dropNeed) {
      event.preventDefault();
      const remove=b.dataset.dropNeed;
      if (item) {
        if (remove) {
          if (event.detail<2) removePrerequisite(item,remove);
        } else choosePrerequisite(b,item);
      } else if (d) {
        const needs=d.needs ??= [];
        const changed=()=>{dirtyState(d);focusAfter('add-need');refreshLens();};
        if (remove) {
          if (event.detail>1) return;
          d.needs=needs.filter(t=>t.id!==remove);
          changed();
        } else choosePrerequisite(b,d.value,{needs,add:other=>{needs.push(other);changed();}});
      }
      return;
    }
    if (b.dataset.stage && item && !d) {
      const status=b.dataset.stage as Status;
      if (status===item.status) return;
      const edit=draftFor('status',item);
      edit.value.status=status;
      if (status==='waiting') {
        drafts.set(key,edit); focusAfter('edit-reason'); refreshLens();
      } else finishEdit(edit,item);
      return;
    }
    const fieldKey = b.dataset.detailField as Field|undefined;
    if (fieldKey) {
      // A shortcut can dispatch a click even while the record is inert.
      if (d && item) return;
      if (d) {
        initialValues.set(d,{...d,value:{...d.value}});
        d.field=fieldKey;
      } else if (drafts.has(parkedKey(id,fieldKey))) activate(key,parkedKey(id,fieldKey));
      else drafts.set(key,draftFor(fieldKey,item));
      focusAfter('edit-'+(fieldKey==='placement'?'find':fieldKey));
      refreshLens();
      if (fieldKey==='minutes') document.querySelector<HTMLInputElement>('#edit-task [name=minutes]')?.select();
      return;
    }
    if (action==='review' || action==='reload') {
      const edit=d!;
      if (action==='review') {
        if (edit.field==='placement') {
          const rebased=rebasePlacement(edit,item!);
          if (!rebased) { refreshLens(); return; }
          Object.assign(edit.value,rebased);
        }
        edit.base={...item!};
        if (edit.field==='status') edit.value.status=item!.status;
        dirtyState(edit);
      } else if ((edit.field==='status' && item!.status==='waiting') || (edit.field==='placement' && lost)) drafts.delete(key);
      else drafts.set(key,draftFor(edit.field,item));
      focusAfter('edit-'+(edit.field==='placement'?'find':edit.field)); refreshLens(); return;
    }
    if (action==='cancel') {
      if (d && !id && d.field!=='title') {
        const field=d.field;
        Object.assign(d,initialValues.get(d)!);
        focusAfter('fact-'+field); refreshLens(); return;
      }
      drafts.delete(key);
      if (!id || field) { back(); return; }
      focusAfter('fact-'+d!.field); refreshLens(); return;
    }
    if (action==='unexpected') {
      const was=unexpected.has(id);
      if (was) unexpected.delete(id); else unexpected.add(id);
      notify(`${item!.title} — ${was?'Removed the unplanned work log':'Logged unplanned work'} for 5–11 Apr. Task and plan unchanged.`,()=>was?unexpected.add(id):unexpected.delete(id));
      focusAfter('unexpected');
    } else if (item && action==='finish') {
      if (event.detail>1 || event.defaultPrevented) return;
      const edit=draftFor('status',item);
      edit.value.status=item.status==='done'?'ready':'done';
      return finishEdit(edit,item);
    } else return;
    refresh();
  });
  const form = root.querySelector<HTMLFormElement>('#plan-task');
  if (!form || !item) return;
  const outcome = form.querySelector('select')!;
  const preview = form.querySelector('p')!;
  outcome.value=proposedGoal.get(item) ?? '';
  let previewed=forecast(item,outcome.value);
  preview.innerHTML=previewed;
  outcome.onchange=()=>{
    proposedGoal.set(item,outcome.value);
    preview.innerHTML=previewed=forecast(item,outcome.value);
  };
  form.onsubmit=event=>{
    event.preventDefault();
    const ids = selected.get(outcome.value);
    if (!ids || planned(id)) { refreshLens(); return; }
    const next = forecast(item,outcome.value);
    if (next!==previewed) {preview.innerHTML=previewed=next;return;}
    ids.add(id);
    notify(`${item.title} · Planned for ${outcome.selectedOptions[0].text} · 5–11 Apr.`,()=>ids.delete(id));
    focusAfter('on-week'); refresh();
  };
}
