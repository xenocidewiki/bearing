import type {Relation,Status,Work} from '../facts.ts';

type Neighbor = {id:string; relation:Relation};
export type Role = 'needs'|'neededBy'|'aroseFrom'|'ledTo'|'related';

// Each row retains the original edge, even when viewed from the opposite end.
export function connectionsFor(id:string,links:readonly Relation[]) {
  const groups:Record<Role,Neighbor[]> = {needs:[],neededBy:[],aroseFrom:[],ledTo:[],related:[]};
  for (const relation of links) {
    const {from,to,kind}=relation;
    if (from!==id && to!==id) continue;
    const outgoing=from===id;
    const role=kind==='related' ? 'related' : kind==='requires' ?
      (outgoing ? 'needs':'neededBy') : (outgoing ? 'aroseFrom':'ledTo');
    groups[role].push({id:outgoing ? to:from,relation});
  }
  return groups;
}

export function relationFor(id:string,role:Role,other:string):Relation {
  switch (role) {
    case 'needs': return {from:id,to:other,kind:'requires'};
    case 'neededBy': return {from:other,to:id,kind:'requires'};
    case 'aroseFrom': return {from:id,to:other,kind:'arose-from'};
    case 'ledTo': return {from:other,to:id,kind:'arose-from'};
    case 'related': return {from:id,to:other,kind:'related'};
  }
}

// Index canonical results, not placements or the current filtered selection.
// The edges change infrequently; status and title are read live, including on Undo.
export function prerequisiteIndex(tasks:readonly Work[],links:readonly Relation[]) {
  const byId=new Map(tasks.map(task=>[task.id,task]));
  const required=new Map<string,Work[]>();
  const none:readonly Work[]=[];
  for (const link of links) {
    if (link.kind!=='requires') continue;
    const task=byId.get(link.to);
    if (!task || !byId.has(link.from)) throw new Error('Unknown task in prerequisite: '+link.from+' → '+link.to);
    const list=required.get(link.from);
    if (list) list.push(task); else required.set(link.from,[task]);
  }
  const unfinished=(t:Work)=>t.status!=='done';
  const blocked=(id:string)=>required.get(id)?.some(unfinished) ?? false;
  function open(id:string):readonly Work[] {
    const list=required.get(id);
    if (!list) return none;
    if (list.every(unfinished)) return list;
    return list.filter(unfinished);
  }
  // Refiling, planning and explicit holds remain possible. Never rewind a
  // recorded start or completion because someone added or reopened a link.
  function prevents(task:Work,to:Status) {
    return task.status!==to && (to==='doing'||to==='done') && blocked(task.id);
  }
  function availability(task:Work) {
    if (task.status==='done') return;
    if (blocked(task.id)) return 'blocked';
    if (task.status!=='waiting') return 'available';
  }
  return {open,blocked,prevents,availability};
}

// One traversal per picker, including tasks outside the displayed project.
// A task cannot need one of its own dependents (or the inverse).
export function cycleTargets(links:readonly Relation[],current:string,role:'needs'|'neededBy') {
  const adjacent=new Map<string,string[]>();
  for (const link of links) {
    if (link.kind!=='requires') continue;
    const key=role==='needs'?link.to:link.from;
    const next=role==='needs'?link.from:link.to;
    const list=adjacent.get(key);
    if (list) list.push(next); else adjacent.set(key,[next]);
  }
  const reached=new Set([current]);
  for (const id of reached) {
    const next=adjacent.get(id);
    if (next) for (const task of next) reached.add(task);
  }
  return reached;
}

// Validate against previously accepted edges. Only prerequisites constrain order;
// a task's current state (even Done) cannot make a circular requirement valid.
export function relationIssue(tasks:readonly {id:string;status?:Status}[],links:readonly Relation[],candidate:Relation) {
  const {from,to,kind}=candidate;
  if (from===to) return 'self';
  const result=tasks.find(t=>t.id===from),required=tasks.find(t=>t.id===to);
  if (!result || !required) return 'missing';
  if (links.some(r=>r.kind===kind && ((r.from===from && r.to===to) ||
      (kind==='related' && r.from===to && r.to===from)))) return 'duplicate';
  if (kind!=='requires') return;

  if (cycleTargets(links,to,'neededBy').has(from)) return 'cycle';
  if (result.status==='done' && required.status!=='done') return 'finished';
}
