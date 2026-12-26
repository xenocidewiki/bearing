import {test} from 'node:test';
import assert from 'node:assert/strict';
import {taskMatrix} from '../../roadmap/board/matrix.ts';
import type {Group, Work} from '../../roadmap/facts.ts';

const groups:Group[]=[['leaf','parent'],['parent','root'],['empty','root'],['root','']].map(([id,parentId])=>({id,parentId,kind:'category',title:id,next:'',summary:'',owner:''}));
const direct:Work={id:'d',groupId:'parent',status:'doing',title:'Write instructions',owner:'',tags:[]};
const shared:Work={...direct,id:'s',groupId:'leaf',alsoIn:['parent'],status:'waiting'};
const loose:Work={...direct,id:'l',groupId:''};
const items=[direct,shared,loose];

test('a parent with work, its child and an empty destination survive in tree order without creating fake categories',()=>{
  const {lanes,counts,shared:links}=taskMatrix(groups,items,'root');
  assert.deepEqual(lanes.map(l=>l.path.map(p=>p.id)),[['parent'],['parent','leaf'],['empty']]);
  assert.deepEqual(lanes[0].cards.doing,[direct]);
  assert.equal(lanes[0].cards.waiting[0],lanes[1].cards.waiting[0]);
  assert.equal(links,1);
  assert.deepEqual(counts,{ready:0,doing:1,waiting:1,done:0});
  assert.deepEqual([...taskMatrix(groups,items,'unfiled').members.values()],[loose]);
});

test('filtering to a secondary placement neither leaks the home location nor counts the reference twice',()=>{
  const {lanes,members,shared:links}=taskMatrix(groups,items,'root',t=>t.alsoIn ?? [],false);
  assert.deepEqual(lanes.map(l=>l.id),['parent']);
  assert.deepEqual(lanes[0].cards.waiting,[shared]);
  assert.deepEqual([...members.keys()],['s']);
  assert.equal(links,0);
  assert.deepEqual(taskMatrix(groups,[], 'leaf').lanes.map(l=>l.id),['leaf']);
});
