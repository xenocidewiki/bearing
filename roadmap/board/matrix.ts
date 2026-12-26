import type {Group, Status, Work} from '../facts.ts';

export type Lane = {
  id: string;
  path: readonly Group[];
  cards: Record<Status, Work[]>;
};

// A task is counted once, but has one draggable occurrence for each matching
// category. Direct work belongs to its real parent, never to a synthetic leaf.
export function taskMatrix(
  groups: readonly Group[], tasks: readonly Work[], scope: string,
  placements: (task:Work)=>readonly string[] = t=>[t.groupId, ...t.alsoIn ?? []],
  showEmpty = true,
) {
  const children = new Map<string,Group[]>();
  const direct = new Map<string,Work[]>();
  for (const group of groups) {
    const row = children.get(group.parentId);
    if (row) row.push(group); else children.set(group.parentId, [group]);
  }
  for (const task of tasks) for (const id of placements(task)) {
    const row = direct.get(id);
    if (row) row.push(task); else direct.set(id, [task]);
  }
  const lanes: Lane[] = [];
  const members = new Map<string,Work>();
  const shared = new Set<string>();
  const counts: Record<Status,number> = {ready:0, doing:0, waiting:0, done:0};
  function visit(id:string, path:Group[]) {
    const nested = scope==='unfiled' ? undefined : children.get(id);
    const here = direct.get(id);
    if (here || (!nested && showEmpty)) {
      const lane:Lane = {id,path,cards:{ready:[],doing:[],waiting:[],done:[]}};
      lanes.push(lane);
      if (here) for (const task of here) {
        lane.cards[task.status].push(task);
        if (members.has(task.id)) shared.add(task.id);
        else {members.set(task.id,task); counts[task.status]++;}
      }
    }
    if (nested) for (const child of nested) visit(child.id,[...path,child]);
  }
  visit(scope==='unfiled'?'':scope,[]);
  return {lanes,members,shared:shared.size,counts};
}
