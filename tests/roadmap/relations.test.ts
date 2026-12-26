import test from 'node:test';
import assert from 'node:assert/strict';
import type {Relation, Work} from '../../roadmap/facts.ts';
import {connectionsFor, prerequisiteIndex, relationFor, relationIssue} from '../../roadmap/connections/relations.ts';

const tasks=['spec','draft','review','release','other'].map(id=>({id}));
const chain:Relation[]=[
  {from:'release',to:'review',kind:'requires'},
  {from:'review',to:'draft',kind:'requires'},
  {from:'draft',to:'spec',kind:'requires'},
];

test('a task shows only direct neighbors and the original edge from either side',()=>{
  const links:Relation[]=[...chain,{from:'spec',to:'review',kind:'related'},
    {from:'review',to:'draft',kind:'arose-from'}];
  assert.deepEqual(connectionsFor('review',links),{
    needs:[{id:'draft',relation:links[1]}],neededBy:[{id:'release',relation:links[0]}],
    aroseFrom:[{id:'draft',relation:links[4]}],ledTo:[],related:[{id:'spec',relation:links[3]}],
  });
  assert.deepEqual(connectionsFor('other',links),{needs:[],neededBy:[],aroseFrom:[],ledTo:[],related:[]});
  assert.deepEqual(connectionsFor('spec',links).related,[{id:'review',relation:links[3]}]);
  assert.deepEqual(connectionsFor('draft',links).ledTo,[{id:'review',relation:links[4]}]);
  assert.deepEqual(relationFor('draft','ledTo','review'),links[4]);
  assert.deepEqual(relationFor('draft','neededBy','review'),links[1]);
});

test('reject self-links, unknown endpoints and duplicate labels, including reverse related work',()=>{
  for (const kind of ['requires','related','arose-from'] as const) {
    const link={from:'draft',to:'review',kind};
    assert.equal(relationIssue(tasks,[],{...link,to:'draft'}),'self');
    assert.equal(relationIssue(tasks,[],{...link,to:'gone'}),'missing');
    assert.equal(relationIssue(tasks,[],{...link,from:'gone'}),'missing');
    assert.equal(relationIssue(tasks,[link],link),'duplicate');
  }
  const related=relationFor('draft','related','review');
  assert.equal(relationIssue(tasks,[related],relationFor('review','related','draft')),'duplicate');
  assert.equal(relationIssue(tasks,[related],relationFor('review','aroseFrom','draft')),undefined);
});

test('detect direct reversals and longer prerequisite cycles without following context links',()=>{
  assert.equal(relationIssue(tasks,chain,relationFor('draft','needs','review')),'cycle');
  assert.equal(relationIssue(tasks,chain,relationFor('release','neededBy','spec')),'cycle');
  assert.equal(relationIssue(tasks,chain,relationFor('release','needs','spec')),undefined);
  for (const role of ['aroseFrom','related'] as const) {
    const context=relationFor('spec',role,'release');
    assert.equal(relationIssue(tasks,chain,context),undefined);
    const links=[chain[0],relationFor('review',role,'draft'),chain[2]];
    assert.equal(relationIssue(tasks,links,relationFor('spec','needs','release')),undefined);
  }
});

function task(id:string,status:Work['status']='ready'):Work {
  return {id,title:id,owner:'me',groupId:'one',tags:[],status};
}

test('all required results must finish, including a task outside the current project',()=>{
  const release=task('release'),review=task('review','doing'),proof=task('proof','waiting');
  proof.groupId='other';
  proof.alsoIn=['third'];
  proof.blocker='Missing sample';
  const index=prerequisiteIndex([release,review,proof],[
    relationFor('release','needs','review'),relationFor('proof','neededBy','release'),
  ]);
  assert.deepEqual(index.open(release.id),[review,proof]);
  assert.equal(index.availability(release),'blocked');
  assert.equal(index.prevents(release,'waiting'),false);
  assert.equal(index.prevents(release,'doing'),true);
  assert.equal(index.prevents(release,'done'),true);
  review.status='done';
  assert.deepEqual(index.open(release.id),[proof]);
  proof.status='ready'; // Receiving the sample is not the same as finishing verification.
  assert.equal(index.prevents(release,'done'),true);
  proof.status='done';
  assert.equal(index.availability(release),'available');
  assert.equal(index.prevents(release,'doing'),false);
  assert.equal(index.prevents(release,'done'),false);
  release.status='doing';
  review.status='ready';
  assert.equal(index.prevents(release,'doing'),false); // Refiling, not starting.
  assert.equal(index.prevents(release,'done'),true);
  assert.deepEqual(index.open(release.id),[review]);
});

test('a chain unlocks one step at a time; unrelated context and manual holds stay independent',()=>{
  const spec=task('spec'),draft=task('draft'),review=task('review'),release=task('release'),other=task('other','waiting');
  const work=[spec,draft,review,release,other];
  const index=prerequisiteIndex(work,[...chain,relationFor('draft','related','other'),
    relationFor('spec','aroseFrom','other'),relationFor('other','needs','spec')]);
  const available=()=>work.filter(t=>index.availability(t)==='available').map(t=>t.id);
  assert.deepEqual(available(),['spec']);
  spec.status='done';
  assert.deepEqual(available(),['draft']);
  assert.equal(index.blocked(other.id),false);
  assert.equal(index.availability(other),undefined);
  draft.status='done';
  assert.deepEqual(available(),['review']);
  assert.equal(index.prevents(release,'done'),true);
  review.status='done';
  assert.deepEqual(available(),['release']);
});

test('reject retroactive unfinished requirements from either end, not historical or contextual links',()=>{
  const work=[task('finished','done'),task('open'),task('past','done')];
  assert.equal(relationIssue(work,[],relationFor('finished','needs','open')),'finished');
  assert.equal(relationIssue(work,[],relationFor('open','neededBy','finished')),'finished');
  assert.equal(relationIssue(work,[],relationFor('finished','needs','past')),undefined);
  assert.equal(relationIssue(work,[],relationFor('finished','related','open')),undefined);
  assert.throws(()=>prerequisiteIndex(work,[relationFor('open','needs','missing')]),/Unknown task/);
});

test('a completed prerequisite remains visible; adding or removing a link does not release a hold',()=>{
  const work:Work[]=[
    {id:'draft',title:'Draft',owner:'me',groupId:'docs',tags:[],status:'done'},
    {id:'review',title:'Review',owner:'',groupId:'other',tags:[],status:'waiting',prior:'doing',blocker:'Need access'},
  ];
  const before=structuredClone(work);
  const link=relationFor('review','needs','draft');
  assert.equal(relationIssue(work,[],link),undefined);
  assert.equal(relationIssue(work,[link],relationFor('draft','needs','review')),'cycle');
  assert.equal(connectionsFor('review',[link]).needs[0].id,'draft');
  assert.deepEqual(connectionsFor('review',[]).needs,[]);
  assert.deepEqual(work,before);
});
