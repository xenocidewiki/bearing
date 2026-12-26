import assert from 'node:assert/strict';
import test from 'node:test';
import {report} from '../src/roadmap/report.ts';
import type {Group,Work,Relation} from '../src/roadmap/facts.ts';

test('a project review counts shared home/reference work once and surfaces outside prerequisites, not their private notes',()=>{
  const groups:Group[]=['a','b','c'].map((id,i)=>({id,parentId:i?'a':'',kind:'project',owner:'me',summary:'',next:'',title:id}));
  const checkpoint={current:'Drafted',next:'Get sign-off',priority:'high' as const,at:'2026-12-24T11:00:00Z'};
  const tasks:Work[]=[{id:'policy',title:'Policy',owner:'me',status:'doing',groupId:'b',alsoIn:['c'],tags:['credentials','rollout'],checkpoint},
    {id:'sign',title:'Policy sign-off',groupId:'',owner:'',status:'waiting',blocker:'Private note',tags:[]}];
  const relations:Relation[]=[{from:'policy',kind:'requires',to:'sign'}];
  const plan={version:3,groups,tasks,relations};
  const result=report(plan,'a');
  assert.equal(result.total,1);
  assert.equal(result.shared,1);
  assert.deepEqual(result.rows.map(row=>[row.groupId,row.stages.doing]),[['b',['policy']],['c',['policy']]]);
  assert.deepEqual(result.counts,{ready:0,doing:1,waiting:0,done:0});
  assert.deepEqual(result.dependencies[0].needs,[{id:'sign',title:'Policy sign-off',otherScope:true}]);
  assert.deepEqual(result.updates,[{id:'policy',title:'Policy',status:'doing',checkpoint}]);
  assert.doesNotMatch(JSON.stringify(result),/Private note/);
  assert.equal(report(plan,'unfiled').total,1);
  tasks[1].status='done';
  assert.deepEqual(report(plan,'a').dependencies,[]);
  assert.throws(()=>report(plan,'unknown'),/Unknown project/);
  assert.throws(()=>report({...plan,version:2}),/version 3/);
});
