import {readFile} from 'node:fs/promises';
import {taskMatrix} from './board/matrix.ts';
import {prerequisiteIndex} from './connections/relations.ts';
import type {Group,Work,Relation} from './facts.ts';

type Plan={version:number;groups:Group[];tasks:Work[];relations:Relation[]};

// Use the same projection as the matrix. Dependencies can cross the requested
// boundary; never pull a colleague's notes into this project's report.
export function report({version,groups,tasks,relations}:Plan,scope='') {
  if (version!==3) throw new Error('Expected a version 3 Roadmap plan.');
  if (scope && scope!=='unfiled' && !groups.some(group=>group.id===scope)) throw new Error('Unknown project or category: '+scope);
  const requirements=prerequisiteIndex(tasks,relations);
  const {members,shared,counts,lanes}=taskMatrix(groups,tasks,scope);
  const rows=lanes.map(({id,cards})=>({groupId:id,stages:Object.fromEntries(
    Object.entries(cards).map(([stage,items])=>[stage,items.map(task=>task.id)])
  )}));
  const updates=[], dependencies=[];
  for (const {id,title,status,checkpoint} of members.values()) {
    if (checkpoint) updates.push({id,title,status,checkpoint});
    if (status==='done') continue;
    const needs=requirements.open(id).map(({id,title})=>({id,title,otherScope:!members.has(id)}));
    if (needs.length) dependencies.push({id,title,needs});
  }
  return {scope,total:members.size,shared,counts,rows,dependencies,updates};
}

if (import.meta.main) {
  const [file,scope]=process.argv.slice(2);
  if (!file) throw new Error('Usage: node roadmap/report.ts <plan.json> [group-id]');
  console.log(JSON.stringify(report(JSON.parse(await readFile(file,'utf8')),scope),null,2));
}
