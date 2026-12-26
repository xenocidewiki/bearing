import assert from 'node:assert/strict';
import test from 'node:test';
import {taskUpdate} from '../../common/models/task-update.ts';

test('only an actual task update changes the timestamp, source or priority',()=>{
  const start=new Date('2026-12-24T11:00:00Z');
  const later=new Date('2026-12-24T11:50:00Z');
  const saved=taskUpdate(undefined,{current:' Review in progress ',next:'Ask for a sample',priority:'high'},'bearing',start)!;
  assert.equal(saved.at,start.toISOString());
  const same=taskUpdate(saved,{...saved,next:' Ask for a sample  '},'roadmap',later);
  assert.equal(same,saved);
  assert.equal(same?.source,'bearing');
  const changed=taskUpdate(saved,{...saved,priority:'low'},'roadmap',later);
  assert.deepEqual(changed,{current:'Review in progress',next:'Ask for a sample',at:later.toISOString(),source:'roadmap',priority:'low'});
  assert.equal(saved.priority,'high');
  const onlyPriority=taskUpdate(changed,{current:'',next:'',priority:'low'},'bearing',later);
  assert.equal(onlyPriority?.priority,'low');
  assert.equal(taskUpdate(onlyPriority,{current:' ',next:''},'bearing',later),undefined);
});
