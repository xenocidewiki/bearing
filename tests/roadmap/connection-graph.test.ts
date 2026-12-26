import test from 'node:test';
import assert from 'node:assert/strict';
import type {Relation} from '../../roadmap/facts.ts';
import {arrangeGraph, projectGraph} from '../../roadmap/connections/connection-graph.ts';

const chain:Relation[]=[
  {from:'release',to:'review',kind:'requires'},
  {from:'review',to:'draft',kind:'requires'},
  {from:'draft',to:'evidence',kind:'arose-from'},
  {from:'evidence',to:'external',kind:'related'},
];

test('filters keep boundary dependencies; exploring a guest does not open the whole outside project',()=>{
  const visible=new Set(['release','review','unlinked']);
  const network=projectGraph(chain,visible,'release','network');
  assert.deepEqual(network.shown,new Set(['release','review','draft']));
  assert.deepEqual(projectGraph(chain,visible,'release','direct').shown,new Set(['release','review']));
  assert.deepEqual(projectGraph(chain,visible,'draft','network').shown,new Set(['release','review','draft','evidence']));
  assert.deepEqual(projectGraph(chain,visible,'release','all').isolated,['unlinked']);
  assert.deepEqual(projectGraph(chain,visible,'unlinked','direct').isolated,['unlinked']);
});

test('layout points from origin to consequence and prerequisite to dependent, including on narrow screens',()=>{
  const projection=projectGraph(chain,new Set(['draft','review','release']),'draft','network');
  for (const vertical of [false,true]) {
    const {nodes,wires,nodeWidth,nodeHeight}=arrangeGraph(projection,vertical);
    const axis=vertical?'y':'x';
    const size=vertical?nodeHeight:nodeWidth;
    for (const {from,to,kind} of projection.edges) {
      assert.ok(wires.some(w=>w.source===to && w.target===from && w.kind===kind));
      assert.ok(nodes.get(to)![axis]+size<nodes.get(from)![axis]);
    }
  }
});

test('a three-rank graph and its unlinked tasks fit a laptop viewport at full size without overlapping',()=>{
  const links:Relation[]=[
    {from:'walk',to:'draft',kind:'requires'},
    {from:'walk',to:'verify',kind:'requires'},
    {from:'review',to:'formats',kind:'requires'},
    {from:'review',to:'verify',kind:'related'},
    {from:'route',to:'other',kind:'related'},
    {from:'verify',to:'route',kind:'related'},
  ];
  const scope=new Set(['draft','verify','walk','formats','review','policy','owner']);
  const projection=projectGraph(links,scope,'route','all');
  const {nodes,width,height,nodeWidth,nodeHeight}=arrangeGraph(projection,false,true);
  assert.equal(nodes.size,9);
  // The 1280×720 workspace leaves 754×458 for the graph, including its inset.
  assert.ok(width<=710 && height<=414);
  for (const [id,a] of nodes) {
    assert.ok(a.x>=nodeWidth/2 && a.x<=width-nodeWidth/2);
    assert.ok(a.y>=nodeHeight/2 && a.y<=height-nodeHeight/2);
    for (const [other,b] of nodes) if (id!==other) {
      assert.ok(Math.abs(b.x-a.x)>nodeWidth || Math.abs(b.y-a.y)>nodeHeight);
    }
  }
});

test('an opposing origin and an undirected link neither flip nor obscure a prerequisite',()=>{
  const links:Relation[]=[chain[0],{from:'review',to:'release',kind:'arose-from'},{from:'review',to:'release',kind:'related'}];
  const projection=projectGraph(links,new Set(['release']),'release','network');
  const {nodes,wires}=arrangeGraph(projection,false);
  assert.ok(nodes.get('review')!.x<nodes.get('release')!.x);
  assert.equal(wires.find(w=>w.kind==='arose-from')?.source,'release');
  assert.equal(new Set(wires.map(w=>w.path)).size,3);
});
