import {dateLabel,deadlineConflict,escape,focusAfter,groupPath,groups,matchingPaths,ownerName,ownerShort,pathText,planned,prerequisiteHint,prerequisiteLabel,refresh,statusMark,statusName,statuses,windowLabel} from '../prototype/model.ts';
import {taskMatrix,type Lane} from './matrix.ts';
import type {Status,Work} from '../facts.ts';
import {taskMenu} from '../prototype/actions.ts';
import {bindDrag} from '../prototype/drag.ts';
import {file,filingPlan,rank,taskKey,type Filing,type Picked} from '../projects/filing.ts';
import {groupOptions,moveOptions} from './table-options.ts';
import {optionsAt} from '../prototype/floating.ts';

const sorts={manual:'Manual order',priority:'Priority',title:'Title A–Z',owner:'Owner A–Z',due:'Deadline first'};
const fields={owner:'Owner',window:'Roadmap target',due:'Deadline',week:'This week',context:'Next action or blocker',tags:'Tags'};
const visible=new Set<keyof typeof fields>(['owner','window','due','week','context']);
const folded=new Set<string>();
const searchFolds=new Set<string>();
let order:keyof typeof sorts='manual';
let layout:'matrix'|'rows'='matrix';
const priority=(task:Work)=>({high:0,normal:1,low:2})[task.checkpoint?.priority ?? 'normal'];
function compare(group:string,a:Work,b:Work) {
  switch (order) {
    case 'priority': return priority(a)-priority(b);
    case 'title': return a.title.localeCompare(b.title);
    case 'owner': return ownerName(a.owner).localeCompare(ownerName(b.owner));
    case 'due': return (a.due??'z').localeCompare(b.due??'z');
    case 'manual': return rank(group,a.id)-rank(group,b.id);
  }
}
const linkIcon='<svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M7 4 8.5 2.5A3.5 3.5 0 0 1 13.5 7.5L12 9M9 12l-1.5 1.5A3.5 3.5 0 1 1 2.5 8.5L4 7M5.5 10.5l5-5"/></svg>';
const optionsIcon='<svg viewBox="0 0 16 16" width="15" height="15" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"><path d="M1.5 5h13m-13 6h13M5 3v4m6 2v4"/></svg>';
function card(item:Work,group:string) {
  const key=taskKey(group,item.id);
  const title=escape(item.title);
  const name=escape(statusName(item.status));
  const shared=item.alsoIn?.length ? (group===item.groupId?`Also in ${item.alsoIn.map(pathText).join('; ')}`:`Linked from ${pathText(item.groupId)}`):'';
  const common=`data-open="${item.id}" data-placement="${group}"`;
  const owners=ownerName(item.owner);
  const blocked=prerequisiteLabel(item);
  const brief=item.status==='waiting'?item.blocker:item.status==='done'||blocked?undefined:item.checkpoint?.next;
  const timing=item.window?windowLabel(item):'';
  const high=item.status!=='done' && item.checkpoint?.priority==='high';
  const edit=(field:string,caption:string,value:string,tone='')=>`<button ${common} data-focus="${key}.${field}" data-field="${field}" title="${escape(caption)}" class="mx-quick ${tone}" aria-label="${escape(caption)} for ${title}" tabindex="-1">${value}</button>`;
  const status=edit('status',`Status: ${name}`,`${statusMark(item.status)}<span>${name}</span>`,'mx-state');
  const owner=visible.has('owner')?edit('owner',`Owner: ${owners}`,escape(item.owner?ownerShort(item.owner):'No owner'),'mx-owner'):'';
  const target=visible.has('window')&&timing?edit('window',`Roadmap: ${timing}`,timing.replace(/ 2027$/,'')):'';
  const due=visible.has('due')&&item.due?edit('due',`Deadline: ${dateLabel(item.due)}`,`Due ${dateLabel(item.due,'2027')}`,deadlineConflict(item)?'mx-conflict':''):'';
  const tags=visible.has('tags')&&item.tags.length?edit('tags','Tags',escape(item.tags.map(t=>'#'+t).join(' '))):'';
  return `<article data-tbl-item="${item.id}" data-placement="${group}" class="mx-card" data-state="${item.status}">
    <button class="tbl-open" ${common} data-nav data-focus="${key}" tabindex="-1" aria-label="${title} · ${name} · ${escape(owners)} · ${escape(pathText(group))}${shared?' · '+escape(shared):''}${blocked?' · '+escape(blocked):''}">
      <span class="tbl-name">${title}</span>
      ${prerequisiteHint(item,blocked)}
      ${visible.has('context') && brief?`<span class="mx-context" title="${escape(brief)}">${escape(brief)}</span>`:''}
    </button>
    <button class="mx-menu" data-task-menu data-focus="${key}.options" aria-label="Actions for ${title}" title="Task actions · Shift + F10" aria-haspopup="dialog" tabindex="-1">•••</button>
    <div class="mx-meta">${status}${owner}${target}${due}${high?'<span class="mx-high">High</span>':''}${visible.has('week')&&planned(item.id)?'<span>This week</span>':''}${tags}${shared?`<span class="mx-link" aria-label="${escape(shared)}" title="${escape(shared)}">${linkIcon}</span>`:''}</div>
  </article>`;
}

function well(id:string,items:Work[],status?:Status) {
  const key=`well:${id}:${status??'all'}`;
  const label=`New task in ${pathText(id)}${status?' · '+statusName(status):''}`;
  return `<td class="drop-well mx-cell" data-well="${id}" ${status?`data-stage="${status}" data-column="${statusName(status)}"`:''}>
    <div class="mx-stack">${items.map(item=>card(item,id)).join('')}</div>
    <button data-create-in="${id}" ${status?`data-seed-status="${status}"`:''} data-focus="${key}" class="mx-new" tabindex="-1" aria-label="${escape(label)}" title="${escape(label)}">New task</button>
  </td>`;
}
function branch(id:string,title:string,fold?:'collapse'|'expand',key=id) {
  return `<button data-group-options="${id}" ${fold?`data-fold-group="${fold}"`:''} data-focus="group:${key}" aria-haspopup="dialog" title="${escape(pathText(id))} · Category actions" aria-label="${escape(pathText(id))} actions">${escape(title)}</button>`;
}
function matrix(lanes:Lane[],counts:Record<Status,number>,folds:Set<string>) {
  const list=layout==='rows';
  const grouped=lanes.some(l=>l.path.length>1);
  const depth=grouped?2:1;
  const outer=grouped?'<col class="mx-group">':'';
  const heads=list?`<th scope="col">Tasks <span>${Object.values(counts).reduce((a,b)=>a+b,0)}</span></th>`:statuses.map(stage=>
    `<th scope="col" data-stage="${stage}"><div class="flex items-center gap-2">${statusMark(stage)}${statusName(stage)}<span>${counts[stage]}</span></div></th>`).join('');
  const rowGroup=lanes.map(l=>l.path[0]?.id??l.id);
  const body:string[]=[];
  let foldCount=0;
  for (let i=0;i<lanes.length;) {
    const first=lanes[i];
    const top=rowGroup[i];
    let end=i+1;
    while (end<lanes.length && rowGroup[end]===top) end++;
    const hasChildren=first.path.length>1 || end-i>1;
    const collapsible=hasChildren && end-i>1;
    const closed=collapsible && folds.has(top);
    const title=first.path[0]?.title ?? groupPath(top).at(-1)?.title ?? 'Unfiled';
    const label=branch(top,title,collapsible?closed?'expand':'collapse':undefined);
    if (closed) {
      foldCount++;
      body.push(`<tbody><tr><th class="mx-branch drop-well" data-bucket="${top}" colspan="${depth}">${label}</th><td class="mx-closed" colspan="${list?1:4}"><button data-tbl-fold="${top}" class="link">Show ${end-i} rows</button></td></tr></tbody>`);
    } else {
      const rows:string[]=[];
      for (let j=i;j<end;j++) {
        const {id,path,cards}=lanes[j];
        const parent=j!==i?'':`<th scope="rowgroup" data-bucket="${top}" class="mx-branch drop-well" rowspan="${end-i}" colspan="${hasChildren?1:depth}">${label}</th>`;
        let category='';
        if (hasChildren) {
          const leaf=path.at(-1)!;
          const direct=path.length===1;
          const parents=path.slice(1,-1).map(g=>branch(g.id,g.title,undefined,`${id}.${g.id}`)).join('');
          category=`<th scope="row" data-bucket="${id}" class="mx-leaf drop-well">${parents?`<div class="mx-parent">${parents}</div>`:''}${branch(id,direct?`In ${title}`:leaf.title,undefined,`leaf:${id}`)}</th>`;
        }
        const cells=list?well(id,statuses.flatMap(s=>cards[s]).sort((a,b)=>compare(id,a,b))):statuses.map(s=>well(id,cards[s].sort((a,b)=>compare(id,a,b)),s)).join('');
        rows.push(`<tr data-lane="${id}">${parent}${category}${cells}</tr>`);
      }
      body.push(`<tbody>${rows.join('')}</tbody>`);
    }
    i=end;
  }
  return {foldCount,html:`<table class="mx-grid" data-layout="${layout}" aria-label="Tasks by category${list?'':' and status'}"><colgroup>${outer}<col class="mx-category"><col span="${list?1:4}"></colgroup><thead><tr>${grouped?'<th scope="col">Group</th>':''}<th scope="col">Category</th>${heads}</tr></thead>${body.join('')}</table>`};
}

function bindKeys(view:HTMLElement) {
  const cells=[...view.querySelectorAll<HTMLElement>('.mx-cell')];
  const entry=(cell:HTMLElement,last=false)=>{
    const items=cell.querySelectorAll<HTMLButtonElement>('.tbl-open');
    return items[last?items.length-1:0] ?? cell.querySelector<HTMLButtonElement>('.mx-new')!;
  };
  const grid=view.querySelector<HTMLElement>('.mx-grid')!;
  let active=view.querySelector<HTMLButtonElement>('.tbl-open') ?? view.querySelector<HTMLButtonElement>('.mx-new');
  if (!active) return;
  // Tab through the active card's controls, not every button in the matrix.
  function tabStops(button:HTMLButtonElement,index:number) {
    button.tabIndex=index;
    const card=button.closest('.mx-card');
    if (card) for (const control of card.querySelectorAll<HTMLButtonElement>('.mx-quick,.mx-menu')) control.tabIndex=index;
  }
  tabStops(active,0);
  view.addEventListener('focusin',event=>{
    const el=event.target as Element;
    const target=el.closest<HTMLButtonElement>('.mx-new') ?? el.closest('.mx-card')?.querySelector<HTMLButtonElement>('.tbl-open');
    if (target && active!==target) {tabStops(active!,-1);tabStops(target,0);active=target;}
  });
  view.addEventListener('keydown',event=>{
    if (event.metaKey || event.altKey || event.ctrlKey || event.shiftKey) return;
    const at=(event.target as Element).closest<HTMLElement>('.mx-cell');
    if (!at) return;
    const index=cells.indexOf(at);
    if (index<0) return;
    const cols=layout==='rows'?1:getComputedStyle(grid).display==='block'?2:4;
    const up=event.key==='ArrowUp';
    let next:HTMLElement|undefined;
    if (up || event.key==='ArrowDown') {
      const row=(event.target as Element).closest('.mx-card');
      const sibling=row && (up?row.previousElementSibling:row.nextElementSibling);
      const adjacent=cells[index+(up?-cols:cols)];
      next=sibling?.querySelector<HTMLElement>('.tbl-open') ?? (adjacent ? entry(adjacent,up) : undefined);
    } else if (event.key==='ArrowLeft' && index%cols) next=entry(cells[index-1]);
    else if (event.key==='ArrowRight' && index%cols<cols-1) next=entry(cells[index+1]);
    else if (event.key==='Home' || event.key==='End') next=entry(cells[index-index%cols+(event.key==='End'?cols-1:0)]);
    if (next) {event.preventDefault();next.focus();}
  });
}

function bindMoves(view:HTMLElement,items:Map<string,Work>,folds:Set<string>,filtered:boolean) {
  const plan=filingPlan(order==='manual'?'':sorts[order],filtered);
  const pick=(row:HTMLElement):Picked=>({item:items.get(row.dataset.tblItem!)!,from:row.dataset.placement!});
  const commit:typeof file=(origin,move,reason,resolve)=>{
    for (const group of groupPath(move.to)) folds.delete(group.id);
    file(origin,move,reason,resolve);
  };
  const btn=(row:HTMLElement)=>row.querySelector<HTMLButtonElement>('.tbl-open')!;
  bindDrag<Filing>(view,{
    source:'[data-tbl-item]',ignore:'[data-task-menu]',pan:'.mx-pan',
    label:source=>pick(source).item.title,
    locate(source,hit) {
      const target=hit.closest<HTMLElement>('.mx-parent [data-group-options],[data-well],[data-bucket]');
      if (!target) return;
      const from=pick(source);
      const to=target.dataset.groupOptions ?? target.dataset.well ?? target.dataset.bucket!;
      const stage=(target.dataset.stage as Status) ?? from.item.status;
      const peer=hit.closest<HTMLElement>('[data-tbl-item]');
      const move=plan.propose(from,to,stage,peer?pick(peer).item:undefined);
      return typeof move==='string'?{target,label:move}:{target,value:move,label:move.label};
    },
    drop(source,move) {
      const origin=pick(source);
      const stage=origin.item.status;
      if (stage===move.stage || (stage!=='done' && stage!=='waiting' && move.stage!=='waiting')) {
        commit(origin,move);
        return;
      }
      // A drag can start on a different button than the popover invoker.
      // Finish native pointer light-dismiss before opening the review.
      requestAnimationFrame(()=>{
        if (source.isConnected) moveOptions(btn(source),origin,plan,commit,move);
      });
    },
  });
  function options(event:MouseEvent|KeyboardEvent) {
    const target=event.target as HTMLElement;
    const row=target.closest<HTMLElement>('[data-tbl-item]');
    if (row) {
      const origin=pick(row);
      const trigger=target.closest('button') ?? btn(row);
      const label=origin.from===origin.item.groupId?'Move task…':'Move link…';
      taskMenu(trigger,origin.item,origin.from,event,{label,run:()=>moveOptions(trigger,origin,plan,commit),changesCategory:true});
      return;
    }
    const cell=target.closest<HTMLElement>('[data-bucket],[data-well]');
    const button=target.closest<HTMLButtonElement>('button[data-group-options]') ?? cell?.querySelector<HTMLButtonElement>('[data-group-options],.mx-new');
    if (button) groupOptions(button,button.dataset.groupOptions??cell!.dataset.well!,event,cell?.dataset.stage as Status|undefined);
  }
  view.addEventListener('task-move',event=>{
    const row=(event.target as Element).closest<HTMLElement>('[data-tbl-item]');
    if (!row) return;
    event.preventDefault();moveOptions(btn(row),pick(row),plan,commit);
  });
  view.addEventListener('contextmenu',options);
  view.addEventListener('keydown',event=>{
    if (event.key==='ContextMenu' || (event.shiftKey && event.key==='F10')) options(event);
  });
  view.addEventListener('click',event=>{
    const target=event.target as Element;
    if (target.closest('[data-task-menu],[data-group-options]')) return options(event);
    if (target.closest('button')) return;
    const row=target.closest<HTMLElement>('[data-tbl-item]');
    if (row) btn(row).click();
  });
}
function configure(button:HTMLButtonElement) {
  const box=optionsAt(button,'Task cards',`<div class="mx-config grid gap-3 p-3">
    <label>Sort within each cell<select data-focus="tbl-sort">${Object.entries(sorts).map(([key,label])=>`<option value="${key}" ${key===order?'selected':''}>${label}</option>`).join('')}</select></label>
    <fieldset><legend>Show on cards</legend>${(Object.keys(fields) as (keyof typeof fields)[]).map(id=>`<label><input type="checkbox" value="${id}" ${visible.has(id)?'checked':''}>${fields[id]}</label>`).join('')}</fieldset>
    <button class="primary" type="button">Update cards</button>
  </div>`,'bottom-end');
  box.querySelector<HTMLButtonElement>('.primary')!.onclick=()=>{
    order=box.querySelector('select')!.value as keyof typeof sorts;
    visible.clear();
    for (const el of box.querySelectorAll<HTMLInputElement>('input:checked')) visible.add(el.value as keyof typeof fields);
    box.hidePopover();focusAfter('tbl-columns');refresh();
  };
}
export function renderTable(root:HTMLElement,scope:string,items:Work[],filtered:boolean) {
  const folds=filtered?searchFolds:folded;
  const model=taskMatrix(groups,items,scope,item=>matchingPaths(item),!filtered);
  const grid=matrix(model.lanes,model.counts,folds);
  const n=model.members.size;
  const count=`${n} ${n===1?'task':'tasks'}${model.shared?` · ${model.shared} shared`:''}`;
  root.innerHTML=`<section class="tbl" aria-label="Task matrix">
    <div class="mx-tools flex flex-wrap items-center gap-2" data-view-tools>
      <div class="mx-layout flex items-center gap-3" role="group" aria-label="Task layout">
        <button data-tbl-view="matrix" data-focus="tbl-matrix" aria-pressed="${layout==='matrix'}">Matrix</button>
        <button data-tbl-view="rows" data-focus="tbl-rows" aria-pressed="${layout==='rows'}">List</button>
      </div>
      <span class="mx-count text-dim" title="Shared work appears in multiple categories but counts once">${count}</span>
      ${grid.foldCount?'<button class="link" data-tbl-all>Expand all</button>':''}
      <button class="mx-configure ml-auto flex items-center gap-1.5" data-columns data-focus="tbl-columns" aria-haspopup="dialog">${optionsIcon}${order==='manual'?'Card options':sorts[order]}</button>
    </div>
    <div class="mx-pan">${grid.html}</div>
  </section>`;
  const view=root.querySelector<HTMLElement>('.tbl')!;
  bindMoves(view,model.members,folds,filtered);
  bindKeys(view);
  const tools=view.querySelector<HTMLElement>('.mx-tools')!;
  root.closest('#canvas')!.querySelector('.facets')!.append(tools);
  function command(event:MouseEvent) {
    const button=(event.target as Element).closest('button');
    if (!button) return;
    const d=button.dataset;
    if (d.columns!==undefined) return configure(button);
    if (d.tblView) layout=d.tblView as typeof layout;
    else if (d.tblAll!==undefined) folds.clear();
    else if (d.tblFold) {
      if (folds.has(d.tblFold)) folds.delete(d.tblFold);else folds.add(d.tblFold);
    } else return;
    focusAfter(d.tblFold?`group:${d.tblFold}`:d.focus ?? `tbl-${layout}`);refresh();
  }
  tools.addEventListener('click',command);
  view.addEventListener('click',command);
}
