import {sample,restored} from './data.ts';
import {focusAfter, notify, refresh, route, type Filter} from './session.ts';
export {focusAfter, go, notify, openTask, refresh} from './session.ts';

import type {Group, Outcome, Relation, Status, Work} from '../roadmap/facts.ts';
import {prerequisiteIndex} from '../roadmap/relations.ts';

export const statuses:Status[] = ['ready','doing','waiting','done'];
export const people = sample.people;
// Filing a request doesn't answer it, and recording a reply doesn't file it.
export const replyRecords = sample.replies as Array<typeof sample.replies[number] & { resolution?: 'Replied elsewhere' | 'No reply needed' }>;
export const groups = sample.groups as Group[];
export const work = sample.tasks as Work[];
const links=sample.relations as Relation[];
export const relations:readonly Relation[]=links;
export let prerequisites=prerequisiteIndex(work,links);

// One reversible edit, including a batch of links made while creating a task.
export function changeLinks(index:number,remove:number,add:readonly Relation[]) {
  const old=links.splice(index,remove,...add);
  const hard=old.some(r=>r.kind==='requires') || add.some(r=>r.kind==='requires');
  if (hard) prerequisites=prerequisiteIndex(work,links);
  return ()=>{
    links.splice(index,add.length,...old);
    if (hard) prerequisites=prerequisiteIndex(work,links);
  };
}
export function prerequisiteLabel(item:Work) {
  if (item.status==='done') return '';
  const open=prerequisites.open(item.id);
  return open.length ? `Needs: ${open[0].title}${open.length>1?` · +${open.length-1} more`:''}` : '';
}
export function prerequisiteWarning(item:Work) {
  const open=prerequisites.open(item.id);
  return open.length ? `Finish ${open.map(t=>`“${t.title}”`).join(' and ')} first.` : '';
}
export function prerequisiteHint(item:Work,label=prerequisiteLabel(item)) {
  return label?`<span class="task-dependency" title="${escape(prerequisiteWarning(item))}">${escape(label)}</span>`:'';
}
export const attachmentText = new Map<string,string>();
export const outcomes:Outcome[] = sample.week.outcomes;
export const selected = new Map(['',...outcomes.map(o=>o.id)].map(id=>[id,new Set<string>()]));
for (const {outcomeId,taskId} of sample.week.selections) selected.get(outcomeId)!.add(taskId);
export const unexpected = new Set(sample.week.unexpected);
export function planned(id:string) {
  for (const ids of selected.values()) if (ids.has(id)) return true;
  return false;
}

// Membership tracks commitments, not ownership. A delegated task can cover
// an outcome without consuming my time. Count each task only once.
export function weekLoad() {
  let minutes = 0, unestimated = 0, empty = 0, tracked = 0;
  for (const item of work) {
    if (!planned(item.id)) continue;
    if (item.status==='done') continue;
    if (item.owner!=='me') {tracked++;continue;}
    if (item.minutes===undefined) unestimated++;
    else minutes += item.minutes;
  }
  for (const o of outcomes) if (!selected.get(o.id)!.size) empty++;
  return {minutes,unestimated,empty,tracked};
}

type Candidate = Pick<Work,'id'|'minutes'|'status'|'owner'>;
export function weekForecast(item:Candidate, target:string, action:'add'|'remove'='add') {
  const here = selected.get(target)!;
  const adding = action==='add';
  const other = [...selected].some(([id,set])=>id!==target && set.has(item.id));
  const before = weekLoad();
  const delta = here.has(item.id)===adding ? 0 : adding ? 1 : -1;
  const gap = !!delta && !!target && here.size===(adding?0:1);
  const change = other || item.status==='done' ? 0 : delta;
  const mine = item.owner==='me' ? change : 0;
  const after = {
    minutes:before.minutes+mine*(item.minutes ?? 0),
    unestimated:before.unestimated+(item.minutes===undefined?mine:0),
    tracked:before.tracked+change-mine,
    empty:before.empty-(gap?delta:0),
  };
  return {before,after,adding,other,gap};
}
const names:Record<Status,string>={ready:'Not started',doing:'In progress',waiting:'Waiting',done:'Done'};
export function statusName(status:Status) { return names[status]; }
export function statusFilterName(filter:string) {
  return filter==='blocked'?'Blocked by tasks':filter==='available'?'Can work now':names[filter as Status];
}
export function matchesStatus(item:Work,filter:string) {
  return !filter || filter===item.status || filter===prerequisites.availability(item);
}
const marks:Record<Status,string>={
  ready:'<circle cx="8" cy="8" r="5.9" stroke-dasharray="2.35 2.25"/>',
  doing:'<circle cx="8" cy="8" r="5.9"/><path d="M8 4a4 4 0 0 1 0 8z" fill="currentColor" stroke="none"/>',
  waiting:'<rect x="2" y="2" width="12" height="12" rx="3"/><path d="M6.3 5.9v4.2m3.4-4.2v4.2"/>',
  done:'<circle cx="8" cy="8" r="6.3" fill="currentColor" stroke="none"/><path d="m5 8 2 2 3.9-4.2" stroke="var(--bg)"/>',
};
export function statusMark(status:Status) {
  return `<svg class="status-mark" data-state="${status}" width="14" height="14" viewBox="0 0 16 16" stroke="currentColor" stroke-width="1.45" stroke-linecap="round" fill="none" aria-hidden="true">${marks[status]}</svg>`;
}
export function ownerName(id:string) { return people.find(p=>p.id===id)?.name ?? 'Unassigned'; }
export function ownerShort(id:string) { return people.find(p=>p.id===id)?.handle ?? 'Unassigned'; }
export function escape(raw:string) {
  return raw.replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'",'&#39;');
}
export function addWork(title:string,groupId:string,options:Partial<Work>={}) {
  const item:Work = {id:crypto.randomUUID(),title,groupId,status:'ready',owner:'',tags:[],...options};
  work.push(item);
  return item;
}
export const months = ['January','February','March','April','May','June','July','August','September','October','November','December'];
export function dateLabel(date:string, omitYear?:string) {
  const [year,month,day]=date.split('-');
  return `${Number(day)} ${months[Number(month)-1].slice(0,3)}${year===omitYear?'':' '+year}`;
}
export function windowLabel(item:Work) {
  const w = item.window;
  if (!w) return 'No target';
  if (w.kind === 'month') return `${months[w.m-1]} ${w.year}`;
  if (w.kind === 'quarter') return `Q${w.q} ${w.year}`;
  if (w.from===w.to) return dateLabel(w.from);
  return `${dateLabel(w.from,w.to.slice(0,4))} – ${dateLabel(w.to)}`;
}

// Paths cache references to the canonical groups, never copied titles.
// Renaming one node immediately updates every occurrence of its children.
const byGroup = new Map(groups.map(g=>[g.id,g]));
const paths = new Map<string,Group[]>();
function register(group:Group) {
  byGroup.set(group.id,group);
  groups.push(group);
  return group;
}
export function unregisterEmptyGroup(group:Group) {
  if (groups.some(g=>g.parentId===group.id) || outcomes.some(o=>o.groupId===group.id) ||
      work.some(t=>t.groupId===group.id || t.alsoIn?.includes(group.id))) return false;
  groups.splice(groups.indexOf(group),1);
  byGroup.delete(group.id);
  paths.delete(group.id);
  return true;
}
export function createProject(title:string,summary:string) {
  return register({id:crypto.randomUUID(),parentId:'',title,summary,owner:'',kind:'project',next:''});
}
export function createCategory(parent:Group,title:string,owner:string) {
  const kind=parent.kind==='category'||parent.kind==='subcategory'?'subcategory':'category';
  return register({id:crypto.randomUUID(),parentId:parent.id,title,owner,kind,summary:'',next:''});
}
export function groupPath(id:string):Group[] {
  const group = byGroup.get(id);
  if (!group) return [];
  if (!paths.has(id)) paths.set(id,[...groupPath(group.parentId),group]);
  return paths.get(id)!;
}
export function pathText(id:string) { return groupPath(id).map(g=>g.title).join(' / ') || 'Unfiled'; }
export function groupOptions(current:string) {
  return ['',...groups.map(g=>g.id)].map(id=>`<option value="${id}" ${id===current?'selected':''}>${escape(pathText(id))}</option>`).join('');
}
export function taskContext(item:Work) {
  const path=pathText(item.groupId);
  const matches=(other:Work)=>other!==item && other.groupId===item.groupId && other.title===item.title;
  if (!work.some(matches)) return path;
  const origin=item.intake;
  const source=origin ? `${origin.from} · ${origin.title}` : item.source;
  const identical=!source || work.some(other=>matches(other) && (origin
    ? other.intake?.from===origin.from && other.intake.title===origin.title
    : !other.intake && other.source===source));
  return path + (source ? ` · ${source}` : '') + (identical ? ` · ${item.id.slice(0,8)}` : '');
}
function within(id:string,scope:string) {
  return !scope || (scope==='unfiled' ? !id : groupPath(id).some(g=>g.id===scope));
}
export function inScope(item:Work,scope:string) {
  return within(item.groupId,scope) || !!item.alsoIn?.some(id=>within(id,scope));
}
// Broad targets don't establish work dates. A month overlapping a deadline
// could still fit; flag it only when even its first day would be too late.
export function deadlineConflict({window:plan,due}:Pick<Work,'window'|'due'>) {
  if (!plan || !due) return '';
  if (plan.kind==='range') return plan.to<=due ? '' : plan.from>due ? 'starts later' : 'ends later';
  const month=plan.kind==='month'?plan.m:plan.q*3-2;
  return Date.UTC(plan.year,month-1,1)>Date.parse(due) ? 'planned later' : '';
}
export function hasFilters(f:Filter) { return !!(f.text.trim() || f.tag || f.owner || f.status || f.timing || f.categories.length); }
export function matchingPaths(item:Work,f=route.filter,scope=route.scope) {
  if ((f.owner && f.owner !== (item.owner || 'unassigned')) || !matchesStatus(item,f.status) || (f.tag && !item.tags.includes(f.tag))) return [];
  if ((f.timing==='week' && !planned(item.id)) || (f.timing==='unscheduled' && item.window) ||
      (f.timing==='due' && !item.due) || (f.timing==='conflict' && !deadlineConflict(item))) return [];
  const text = f.text.trim().toLowerCase();
  const anyPath = !text || [item.title,item.note,item.blocker,ownerName(item.owner),ownerShort(item.owner),item.intake?.title,item.intake?.from,
    item.intake?.url,attachmentText.get(item.id),item.checkpoint?.current,item.checkpoint?.next,item.checkpoint?.priority]
    .some(s=>s?.toLowerCase().includes(text)) || item.tags.some(tag=>tag.toLowerCase().includes(text)) ||
    sample.questions.some(q=>q.taskId===item.id && q.text.toLowerCase().includes(text)) ||
    sample.asks.some(a=>a.taskId===item.id && (a.text.toLowerCase().includes(text) || ownerName(a.person).toLowerCase().includes(text)));
  return [item.groupId,...item.alsoIn ?? []].filter(id=>within(id,scope) &&
    (!f.categories.length || f.categories.some(branch=>within(id,branch))) &&
    (anyPath || pathText(id).toLowerCase().includes(text)));
}
// A side-by-side view has one set of task filters. A branch restriction
// belongs to its own tree, never to the other project.
export function filterFor(scope:string,filter=route.filter) {
  return route.peer===scope && filter.categories.length ? {...filter,categories:[]} : filter;
}
export function inWorkspace(item:Work,filter=route.filter) {
  return matchingPaths(item,filter).length>0 || !!(route.peer && matchingPaths(item,filterFor(route.peer,filter),route.peer).length);
}
export function lanes(scope:string,items:Work[],filter=route.filter) {
  const depth = groupPath(scope).length;
  const buckets = new Map<string,Set<Work>>();
  for (const item of items) {
    for (const placement of matchingPaths(item,filter,scope)) {
      const id = groupPath(placement)[depth]?.id ?? scope;
      if (!buckets.has(id)) buckets.set(id,new Set());
      buckets.get(id)!.add(item);
    }
  }
  return [...buckets].map(([id,members])=>({id,items:[...members],title:id && id!=='unfiled' ? byGroup.get(id)!.title : 'Unfiled'}));
}

// Only a board gesture writes rank. Other scopes keep their relative order;
// a new member there follows the last explicitly placed card.
export const ranks = new Map<string,string[]>(restored?.board);
const column = (scope:string,status:Status)=>`${scope}:${status}`;
export function boardOrder(scope:string,status:Status) {
  const members = new Set(work.filter(w=>w.status===status && inScope(w,scope)).map(w=>w.id));
  const explicit = ranks.get(column(scope,status))?.filter(id=>members.delete(id)) ?? [];
  return [...explicit,...members];
}
// Both boards change the same task. Hold resolution is part of this operation:
// filing and status must not leave different histories or require two Undos.
export function changeStage(item:Work,status:Status,reason?:string,resolve?:()=>()=>void) {
  const from=item.status;
  if (from===status || prerequisites.prevents(item,status) || (from==='waiting' && !resolve) ||
      (status==='waiting' && (from==='done' || !reason?.trim()))) return;
  const prior={status:from,blocker:item.blocker,prior:item.prior};
  const undoResolution=from==='waiting'?resolve!():undefined;
  if (status==='waiting') {
    item.prior=from==='doing'?'doing':'ready';
    item.blocker=reason!.trim();
  }
  item.status=status;
  return ()=>{
    undoResolution?.();
    Object.assign(item,prior);
  };
}
export function moveTask(id:string,status:Status,beforeId?:string,reason?:string,resolve?:()=>()=>void) {
  const item = work.find(w=>w.id===id)!;
  const {scope,filter} = route;
  const from = item.status;
  const filtered = hasFilters(filter);
  const changing = status !== from;
  if (!changing && filtered) return false;
  const source = column(scope,from);
  const target = column(scope,status);
  const before = new Map([[source,ranks.get(source)],[target,ranks.get(target)]]);
  const dest = boardOrder(scope,status).filter(taskId=>taskId!==id);
  const at = !filtered && beforeId ? dest.indexOf(beforeId) : dest.length;
  if (at<0 || (!changing && boardOrder(scope,from).indexOf(id)===at)) return false;
  const undoStage=changing ? changeStage(item,status,reason,resolve) : undefined;
  if (changing) {
    if (!undoStage) return false;
    ranks.set(source,boardOrder(scope,from));
  }
  dest.splice(at,0,id);
  ranks.set(target,dest);
  const visible = !!matchingPaths(item).length;
  const change = changing ? `${statusName(from)} → ${statusName(status)}` : statusName(status);
  const position = filtered ? '' : `, ${at+1} of ${dest.length}`;
  const hidden = visible ? '' : ` Hidden when moved (${statusFilterName(filter.status)} filter).`;
  focusAfter(visible ? `move-${id}` : 'result');
  notify(`${item.title} · ${change}${position}.${hidden}`,()=>{
    undoStage?.();
    for (const [key,value] of before) {
      if (value) ranks.set(key,value); else ranks.delete(key);
    }
    focusAfter(`move-${id}`);
    const restored = filtered ? '' : `, position ${boardOrder(scope,from).indexOf(id)+1}`;
    notify(`${item.title} · Restored to ${statusName(from)}${restored}.`);
  },visible ? undefined : id,'Undo move');
  refresh();
  return true;
}
