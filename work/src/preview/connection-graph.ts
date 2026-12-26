import {Graph, layout, graphlib, type GraphLabel, type NodeLabel, type EdgeLabel, type Point} from '@dagrejs/dagre';
import type {Relation} from '../roadmap/facts.ts';

export type GraphMode='network'|'direct'|'all';
export type Projection={shown:Set<string>;edges:Relation[];isolated:string[];unlinked:number};

// Filters choose roots, not an induced subgraph: a match must still show the
// work it depends on. A detour adds one more boundary without lifting filters.
export function projectGraph(links:readonly Relation[],visible:Set<string>,subject:string,mode:GraphMode):Projection {
  const linked=new Set<string>();
  const shown=new Set<string>();
  const edges:Relation[]=[];
  for (const link of links) {
    const {from,to}=link;
    const match=visible.has(from) || visible.has(to);
    if (match) {linked.add(from);linked.add(to);}
    if (from!==subject && to!==subject && (!match || mode==='direct')) continue;
    shown.add(from);shown.add(to);
    edges.push(link);
  }
  const isolated:string[]=[];
  let unlinked=0;
  for (const id of visible) if (!linked.has(id)) {
    unlinked++;
    if (mode==='all') isolated.push(id);
  }
  if (!shown.has(subject) && !isolated.includes(subject)) isolated.push(subject);
  return {shown,edges,isolated,unlinked};
}

type Wire={source:string;target:string;kind:Relation['kind'];path:string};
export type Arrangement={
  nodes:Map<string,Point>;wires:Wire[];width:number;height:number;vertical:boolean;
  compact:boolean;nodeWidth:number;nodeHeight:number;
};

// Follow the empty channels Dagre reserved between ranks. Run straight past
// intermediate boxes and bend only in the gap, never through a task title.
function connector(points:Point[],start:Point,end:Point,gap:number,vertical:boolean) {
  const along=(p:Point)=>vertical?p.y:p.x;
  const across=(p:Point)=>vertical?p.x:p.y;
  const pair=(a:number,b:number)=>vertical?`${b},${a}`:`${a},${b}`;
  let offset=across(start);
  let path=`M${start.x},${start.y}`;
  const direction=Math.sign(along(end)-along(start));
  for (let i=1;i<points.length-1;i+=2) {
    const mid=along(points[i]);
    const tail=i+2>=points.length;
    const next=tail ? across(end):across(points[i+1]);
    const to=tail ? along(end):mid+direction*gap/2;
    if (i>1) path+=` L${pair(mid-direction*gap/2,offset)}`;
    path+=` C${pair(mid,offset)} ${pair(mid,next)} ${pair(to,next)}`;
    offset=next;
  }
  return path;
}

export function arrangeGraph(projection:Projection,vertical:boolean,compact=false):Arrangement {
  const {shown,edges,isolated}=projection;
  const graph=new Graph<GraphLabel,NodeLabel,EdgeLabel>({multigraph:true});
  // Compact the channels as well as the cards, keeping ports and arrowheads
  // attached to the actual card edges rather than scaling down the type.
  const nodeWidth=compact?200:244,nodeHeight=compact?82:108;
  const gap=compact?(vertical?40:48):(vertical?68:108);
  graph.setGraph({rankdir:vertical?'TB':'LR',nodesep:compact?16:vertical?28:52,ranksep:gap,edgesep:compact?16:26});
  // Internal keys keep user IDs separate from Dagre's dummy/compound nodes.
  const keys=new Map<string,string>();
  for (const id of shown) {
    const key=`t${keys.size}`;
    keys.set(id,key);
    graph.setNode(key,{width:nodeWidth,height:nodeHeight});
  }
  const arcs:{source:string;target:string;kind:Relation['kind'];label:EdgeLabel;reverse:boolean}[]=[];
  function add(link:Relation,reverse=false) {
    // Both stored directed kinds are statements about a predecessor.
    const source=link.to,target=link.from;
    const v=keys.get(source)!,w=keys.get(target)!;
    const label:EdgeLabel={weight:link.kind==='requires'?4:1};
    graph.setEdge(reverse?w:v,reverse?v:w,label,`e${arcs.length}`);
    arcs.push({source,target,kind:link.kind,label,reverse});
  }
  for (const edge of edges) if (edge.kind==='requires') add(edge);
  for (const edge of edges) if (edge.kind==='arose-from') {
    // Context can form a cycle. Reverse only the layout constraint, never
    // the meaning of its arrow or the direction of a prerequisite.
    const start=keys.get(edge.from)!,goal=keys.get(edge.to)!;
    const seen=new Set([start]);
    for (const id of seen) {
      if (id===goal) break;
      for (const next of graph.successors(id)!) seen.add(next);
    }
    add(edge,seen.has(goal));
  }
  if (edges.some(e=>e.kind==='related')) {
    // Orient undirected layout constraints with the existing flow, breaking
    // ties stably. The rendered wire has no arrow in either direction.
    const depth=new Map<string,number>();
    for (const id of graphlib.alg.topsort(graph)) {
      let d=0;
      for (const parent of graph.predecessors(id)!) d=Math.max(d,depth.get(parent)!+1);
      depth.set(id,d);
    }
    for (const edge of edges) if (edge.kind==='related') {
      const a=keys.get(edge.to)!,b=keys.get(edge.from)!;
      const delta=depth.get(a)!-depth.get(b)!;
      add(edge,delta>0 || (delta===0 && a>b));
    }
  }
  const nodes=new Map<string,Point>();
  const wires:Wire[]=[];
  if (shown.size) {
    layout(graph);
    for (const [id,key] of keys) {
      const {x,y}=graph.node(key);
      nodes.set(id,{x:x!,y:y!});
    }
    // Spread parallel links and branches over separate ports on each face.
    const ports=new Map<string,Point[]>();
    function port(id:string,forward:boolean,guide:Point) {
      const side=id+(forward?'+':'-');
      const center=nodes.get(id)!;
      const sign=forward?1:-1;
      const p=vertical ? {x:guide.x,y:center.y+sign*(nodeHeight/2+4)} : {x:center.x+sign*(nodeWidth/2+4),y:guide.y};
      const group=ports.get(side);
      if (group) group.push(p); else ports.set(side,[p]);
      return p;
    }
    const ends=arcs.map(({source,target,reverse,label})=>{
      const points=label.points!;
      if (reverse) points.reverse();
      return [port(source,!reverse,points[1]),port(target,reverse,points.at(-2)!)];
    });
    for (const [side,group] of ports) {
      const axis=vertical?'x':'y';
      const center=nodes.get(side.slice(0,-1))![axis];
      const pitch=Math.min(30,((vertical?nodeWidth:nodeHeight)-28)/Math.max(1,group.length-1));
      group.sort((a,b)=>a[axis]-b[axis]);
      group.forEach((p,i)=>{p[axis]=center+pitch*(i-(group.length-1)/2);});
    }
    arcs.forEach(({source,target,kind,label},i)=>{
      const [start,end]=ends[i];
      wires.push({source,target,kind,path:connector(label.points!,start,end,gap,vertical)});
    });
  }
  let {width=0,height=0}=graph.graph();
  if (isolated.length) {
    const space=compact?16:24;
    const stepX=nodeWidth+space,stepY=nodeHeight+space;
    const columns=vertical?1:Math.min(isolated.length,Math.max(2,Math.floor((width+space)/stepX),Math.ceil(Math.sqrt(isolated.length))));
    const top=height+(height?(compact?20:60):0);
    isolated.forEach((id,i)=>nodes.set(id,{x:nodeWidth/2+(i%columns)*stepX,y:top+nodeHeight/2+Math.floor(i/columns)*stepY}));
    width=Math.max(width,columns*stepX-space);
    height=top+Math.ceil(isolated.length/columns)*stepY-space;
  }
  return {nodes,wires,width,height,vertical,compact,nodeWidth,nodeHeight};
}
