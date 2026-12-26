import {sample} from '../prototype/data.ts';
import type {Relation, Work} from '../facts.ts';
import {connectionsFor, cycleTargets, relationFor, relationIssue, type Role} from './relations.ts';
import {changeLinks, escape, groupPath, inScope, matchingPaths, ownerName, ownerShort, pathText, prerequisites, relations, statusMark, statusName, taskContext, work} from '../prototype/model.ts';
import {optionsAt} from '../prototype/floating.ts';
import {focusAfter, notify, refresh, selectGraphTask, surfaceRoute, type Filter, type Route} from '../prototype/session.ts';
import {projectGraph, type Arrangement, type GraphMode} from './connection-graph.ts';
import {mountCamera, type Camera} from './connection-camera.ts';

const labels:Record<Role,string>={needs:'Needs',neededBy:'Needed by',aroseFrom:'Arose from',ledTo:'Led to',related:'Related to'};
const roles=Object.keys(labels) as Role[];
const roleHints:Record<Role,string>={
  needs:'The other task must finish first.',neededBy:'This task must finish first.',
  aroseFrom:'This work came from the other task. No blocking.',ledTo:'This work led to the other task. No blocking.',
  related:'For context only. Does not block either task.',
};
const issues={
  self:'Choose a different task.', missing:'That task is no longer available.',
  duplicate:'These tasks already have that connection.',
  cycle:'This would create a dependency cycle.',
  finished:'Reopen the finished task before adding an unfinished prerequisite.',
};
const symbols={
  minus:'M4 10h12',plus:'M4 10h12M10 4v12',fit:'M3 8V3h5M12 3h5v5M3 12v5h5M12 17h5v-5',
  center:'M10 1v4m0 10v4M1 10h4m10 0h4M10 3a7 7 0 1 0 .01 0M10 9a1 1 0 1 0 .01 0',
  close:'m5 5 10 10M5 15 15 5',back:'M17 10H3m6-6-6 6 6 6',open:'M5 15 15 5M6 5h9v9',
};
const icon=(name:keyof typeof symbols)=>`<svg width="16" height="16" viewBox="0 0 20 20" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" class="shrink-0" aria-hidden="true"><path d="${symbols[name]}"/></svg>`;

type LinkEdit={prior:Relation;role:Role;remove?:boolean};
function changeConnection(current:Work,role:Role,other:Work,edit?:LinkEdit,onUndo?:()=>void) {
  const prior=edit?.prior;
  const link=edit?.remove?undefined:relationFor(current.id,role,other.id);
  if (link) {
    const issue=relationIssue(work,prior?relations.filter(r=>r!==prior):relations,link);
    if (issue) return issues[issue];
  }
  const reverse=changeLinks(prior?relations.indexOf(prior):relations.length,prior?1:0,link?[link]:[]);
  const description=(r:Role)=>`${current.title} · ${labels[r]} · ${other.title}`;
  notify(`${edit?.remove?'Removed':edit?'Changed':'Connected'}: ${description(role)}`,()=>{
    reverse();
    onUndo?.();
    notify(`${edit?'Restored':'Removed'}: ${description(edit?.role ?? role)}`);
  },undefined,edit?.remove?'Undo removal':'Undo connection');
}

function searchText(task:Work,path:string) {
  return [task.title,path,ownerName(task.owner),ownerShort(task.owner),task.status,statusName(task.status)].join(' ').toLowerCase();
}

// New records stage their choices locally. Existing records and the graph use
// the same cycle check, edge identity and Undo operation.
export function choosePrerequisite(trigger:HTMLButtonElement,item:Work,draft?:{needs:Work[];add:(other:Work)=>void}) {
  const present=new Set(draft?draft.needs.map(t=>t.id):connectionsFor(item.id,relations).needs.map(t=>t.id));
  const box=optionsAt(trigger,'Add prerequisite',`<div class="need-picker grid gap-2 p-3 text-[13px]">
    <input type="search" autocomplete="off" placeholder="Find a task in any project" aria-label="Find prerequisite">
    <p class="text-quiet">What has to finish before this task can start?</p>
    <p class="text-waiting empty:hidden" role="alert"></p>
    <div class="need-choices grid min-w-0 overflow-auto overscroll-contain"></div></div>`);
  const input=box.querySelector('input')!;
  const results=box.querySelector<HTMLElement>('.need-choices')!;
  const error=box.querySelector<HTMLElement>('[role=alert]')!;
  const cycles=draft?undefined:cycleTargets(relations,item.id,'needs');
  const options=work.filter(t=>t.id!==item.id && !present.has(t.id)).map(task=>{
    const path=taskContext(task);
    const reason=cycles?.has(task.id)?issues.cycle:!draft && item.status==='done' && task.status!=='done'?issues.finished:'';
    return {task,path,text:searchText(task,path),reason};
  });
  function list() {
    error.textContent='';
    const words=input.value.toLowerCase().trim().split(/\s+/);
    results.innerHTML=options.filter(c=>words.every(w=>c.text.includes(w))).map(({task:t,path,reason})=>
      `<button type="button" data-need-option="${escape(t.id)}" ${reason?'disabled':''}>
         <strong>${escape(t.title)}</strong>
         ${reason?`<span class="text-waiting">${reason}</span>`:''}
         <span class="flex items-center gap-1.5 text-[12px] text-quiet">${statusMark(t.status)}${statusName(t.status)} · ${escape(ownerName(t.owner))}</span>
         <span class="text-[12px] text-dim">${escape(path)}</span>
       </button>`).join('') || `<p class="py-2 text-dim">${options.length?'No matching tasks.':'No other tasks to add.'}</p>`;
    results.scrollTop=0;
  }
  list();
  input.oninput=list;
  input.onkeydown=e=>{
    if (e.key!=='Enter'||e.isComposing) return;
    e.preventDefault();
    const choices=results.querySelectorAll<HTMLButtonElement>('button:enabled');
    if (choices.length===1) choices[0].click(); else choices[0]?.focus();
  };
  results.onclick=e=>{
    const button=(e.target as Element).closest('button');
    if (!button) return;
    const other=work.find(t=>t.id===button.dataset.needOption)!;
    if (draft) {
      if ((item.status==='doing'||item.status==='done') && other.status!=='done') {
        error.textContent='Choose Not started or Waiting before adding an unfinished task.';
        return;
      }
      box.hidePopover();
      draft.add(other);
      return;
    }
    const message=changeConnection(item,'needs',other);
    if (message) {error.textContent=message;return;}
    box.hidePopover();
    focusAfter(trigger.dataset.focus!);
    refresh();
  };
}

export function removePrerequisite(item:Work,id:string) {
  const link=relations.find(r=>r.kind==='requires' && r.from===item.id && r.to===id)!;
  changeConnection(item,'needs',work.find(t=>t.id===id)!,{prior:link,role:'needs',remove:true});
  focusAfter('add-need');
  refresh();
}

export function connectionSummary(item:Work):string {
  const groups=connectionsFor(item.id,relations);
  let pending='',complete='',other='',remaining=0;
  for (const role of roles) for (const {id} of groups[role]) {
    const task=work.find(t=>t.id===id)!;
    const unlocks=role==='neededBy' && task.status==='ready' && item.status!=='done' && prerequisites.open(task.id).length===1;
    const caption=role==='needs' ? (task.status==='done'?'Done':statusName(task.status)) : unlocks?'Unlocks':labels[role];
    const remove=role==='needs'?`<button type="button" class="need-remove" data-drop-need="${escape(id)}" aria-label="Remove prerequisite: ${escape(task.title)}" title="Remove prerequisite">×</button>`:'';
    const row=`<div class="flex items-center">
      <button type="button" class="need-link" data-linked-task="${escape(id)}" data-focus="linked-${role}-${escape(id)}" title="${escape(taskContext(task))} · ${escape(ownerName(task.owner))}">
        <span class="inline-flex items-center gap-1 text-[12px] text-quiet">${statusMark(task.status)}${caption}</span>
        <span>${escape(task.title)}</span></button>${remove}</div>`;
    if (role!=='needs') other+=row;
    else if (task.status==='done') complete+=row;
    else {pending+=row;remaining++;}
  }
  const headline=remaining
    ? item.status==='done'?'Reopened prerequisites':`Blocked by ${remaining} ${remaining===1?'task':'tasks'}`
    : complete?'Prerequisites met':'Connections';
  const subhead=(text:string)=>`<h3 class="mt-1.5 border-t border-line pt-1.5 font-medium text-quiet">${text}</h3>`;
  return `<section class="conn-summary border-t border-line py-2 text-[13px]" aria-label="Dependencies and connections">
    <div class="flex flex-wrap items-center gap-x-3">
      <h3 class="mr-auto font-medium ${remaining?'text-waiting':''}">${headline}</h3>
      <button type="button" class="task-link" data-add-need data-focus="add-need" aria-haspopup="dialog">Add prerequisite</button>
      <button type="button" class="task-link" data-connect="${escape(item.id)}" data-focus="connect-${escape(item.id)}">View graph</button>
    </div>${pending}
    ${pending && complete?subhead('Prerequisites met'):''}${complete}
    ${groups.needs.length && other?subhead('Other connections'):''}${other}</section>`;
}

// A drill belongs to this visit. An inspector sits above the same surface;
// closing it restores the selected task, camera and return path together.
type Tap={x:number;y:number;at:number};
type Visit={filter:Filter;trail:string[];guest?:string;picker?:'change'|'add';role:Role;query:string;mode:GraphMode;camera?:Camera;editTap?:Tap};
const visits=new WeakMap<Route,Visit>();
function visitFor(items:Work[],visible:Set<string>,width:number,selectedId?:string) {
  const route=surfaceRoute();
  const saved=visits.get(route);
  if (saved) {
    if (saved.filter!==route.filter || (!visible.has(saved.trail[0]) && saved.trail[0]!==saved.guest)) {
      saved.filter=route.filter;
      saved.guest=undefined;
      saved.camera=undefined;
      saved.picker=undefined;
      saved.query='';
      saved.trail=saved.trail.filter(id=>visible.has(id));
    }
    if (saved.trail.length) return saved;
  }
  const contact=relations.find(r=>visible.has(r.from) || visible.has(r.to));
  const first=!saved && selectedId && work.some(t=>t.id===selectedId) ? selectedId :
    relations.find(r=>r.kind==='requires' && visible.has(r.from))?.from ??
    (contact ? visible.has(contact.from)?contact.from:contact.to : items[0].id);
  const mode=width<540 && selectedId ? 'direct':'network';
  const visit:Visit={filter:route.filter,trail:[first],guest:visible.has(first)?undefined:first,role:'needs',query:'',mode};
  visits.set(route,visit);
  return visit;
}

// A refresh can put a different control under the pointer and reset the
// browser's click count. Guard only a repeated tap at the edit location.
function repeatedEdit(visit:Visit,event:MouseEvent,button:HTMLButtonElement,editing:boolean) {
  const last=visit.editTap;
  visit.editTap=undefined;
  if ((!last && !editing) || (!event.detail && event.isTrusted)) return false;
  let {clientX:x,clientY:y}=event;
  if (!event.isTrusted && !x && !y) {
    const rect=button.getBoundingClientRect();
    x=rect.left+rect.width/2;y=rect.top+rect.height/2;
  }
  const at=event.timeStamp;
  const repeat=last && (event.detail>1 || (at-last.at<500 && Math.hypot(x-last.x,y-last.y)<5));
  if (editing || repeat) visit.editTap={x,y,at};
  return repeat;
}

function context(item:Work,placement:string) {
  const home=taskContext(item);
  if (!item.alsoIn?.length) return home;
  const paths=item.alsoIn.filter(id=>id!==placement).map(pathText);
  if (placement!==item.groupId) paths.unshift(home);
  return `${placement===item.groupId ? home:pathText(placement)} · Also in ${paths.join(' · ')}`;
}

const key={open:'Open prerequisite',satisfied:'Satisfied',origin:'Led to',related:'Related'};
const kinds=Object.keys(key) as (keyof typeof key)[];
function drawWires(scene:Arrangement,tasks:Map<string,Work>,subject:string) {
  const markers=kinds.filter(k=>k!=='related').map(k=>`<marker id="conn-${k}" viewBox="0 0 10 10" markerWidth="10" markerHeight="10" refX="9" refY="5" orient="auto" markerUnits="userSpaceOnUse">
    <path class="conn-${k}" d="M0 0 10 5 0 10Z" fill="currentColor"/></marker>`).join('');
  return `<defs>${markers}</defs>`+scene.wires.map(({source,target,kind,path})=>{
    const a=tasks.get(source)!,b=tasks.get(target)!;
    const k=kind==='requires'?(a.status==='done'?'satisfied':'open'):kind==='related'?'related':'origin';
    const active=subject===source || subject===target;
    const name=`${a.title} ${kind==='related'?'·': '→'} ${b.title} · ${key[k]}`;
    return `<path class="conn-wire conn-${k}" data-conn-edge="${kind}" data-from="${escape(source)}" data-to="${escape(target)}" data-wire="${k}" ${active?'data-incident':''} d="${path}" ${k==='related'?'':`marker-end="url(#conn-${k})"`}><title>${escape(name)}</title></path>`;
  }).join('');
}

const legend=kinds.map(k=>`<span class="inline-flex items-center gap-1.5"><svg aria-hidden="true" width="27" height="12" class="conn-${k}"><path class="conn-wire conn-${k}" d="M1 6H${k==='related'?26:20}"/>${k==='related'?'':'<path d="M18 2 26 6 18 10Z" fill="currentColor"/>'}</svg>${key[k]}</span>`).join('');

export function renderConnections(root:HTMLElement,scope:string,items:Work[],selectedId?:string) {
  const visible=new Set(items.map(t=>t.id));
  const visit=visitFor(items,visible,root.clientWidth,selectedId);
  const tasks=new Map(work.map(t=>[t.id,t]));
  const current=tasks.get(visit.trail.at(-1)!)!;
  const previous=visit.trail.length>1 ? tasks.get(visit.trail.at(-2)!):undefined;
  const groups=connectionsFor(current.id,relations);
  const adding=visit.picker==='add';
  const projection=projectGraph(relations,visible,current.id,visit.mode);
  const count=projection.shown.size+projection.isolated.length;
  const rowKey=(role:Role,id:string)=>`conn-${role}-${id}`;
  const placement=(item:Work)=>matchingPaths(item,visit.filter,scope)[0] ?? item.groupId;
  const outside=(item:Work)=>visible.has(item.id)?'':inScope(item,scope)?'Outside filters':'Outside scope';
  function hold(item:Work) {
    const ask=sample.asks.find(a=>a.taskId===item.id && a.required);
    return ask?`${ownerName(ask.person)}: ${ask.text}`:item.blocker;
  }
  function notes(item:Work) {
    const waiting=hold(item);
    return (waiting?`<span class="block text-waiting mt-1.5">Waiting for ${escape(waiting)}</span>`:'')+
      sample.questions.filter(q=>q.taskId===item.id).map(q=>`<span class="block text-quiet mt-1.5">Open question · ${escape(q.text)}</span>`).join('');
  }
  function facts(item:Work) {
    return `<span class="inline-flex items-center gap-1.5">${statusMark(item.status)}${statusName(item.status)}</span><span>${escape(ownerName(item.owner))}</span>`;
  }
  function node(id:string) {
    const item=tasks.get(id)!;
    const branch=placement(item),path=groupPath(branch);
    const project=path.find(g=>g.kind==='project');
    const leaf=path.at(-1);
    const category=leaf ? project && project!==leaf ? project.title+' / '+leaf.title:leaf.title : 'Unfiled';
    const active=current.id===id;
    const boundary=outside(item);
    const ask=sample.asks.find(a=>a.taskId===id && a.required);
    const title=[item.title,context(item,branch),statusName(item.status),ownerName(item.owner),boundary,hold(item)].filter(Boolean).join(' · ');
    return `<button type="button" class="conn-node" data-conn-node="${escape(id)}" data-nav="conn-node-${escape(id)}" data-focus="conn-node-${escape(id)}" data-open="${escape(id)}" data-placement="${escape(branch)}"
        ${boundary?'data-external':''} tabindex="${active?0:-1}" aria-pressed="${active}" title="${escape(title)}" aria-label="${active?'Open':'Select'} ${escape(title)}">
      <span class="conn-node-context flex min-w-0 gap-2 text-[12px] text-quiet">${boundary?`<span class="shrink-0 font-medium text-accent">${boundary}</span>`:''}<span class="truncate">${escape(category)}</span></span>
      <span class="conn-node-title line-clamp-2 text-ink">${escape(item.title)}</span>
      <span class="conn-node-facts flex items-center gap-1.5 text-[12px] text-quiet">${statusMark(item.status)}<span class="shrink-0">${statusName(item.status)}</span>
        <span class="ml-auto truncate ${ask?'text-waiting':''}">${ask?'on '+escape(ownerName(ask.person)):escape(ownerName(item.owner))}</span></span>
    </button>`;
  }
  function group(role:Role) {
    const members=groups[role];
    if (!members.length) return '';
    const open=role==='needs'?members.filter(m=>tasks.get(m.id)!.status!=='done').length:0;
    return `<section class="conn-group border-t border-line">
      <h3 class="flex items-baseline gap-2 font-medium text-[14px]">${labels[role]} <span class="text-dim font-mono text-[12px]">${members.length}</span>
        ${role==='needs'?`<span class="ml-auto text-[12px] ${open?'text-waiting':'text-done'}">${open?`${open} open`:'All satisfied'}</span>`:''}</h3>
      ${members.map(({id})=>{
        const task=tasks.get(id)!;
        const name=escape(rowKey(role,id));
        const boundary=outside(task);
        return `<div class="conn-neighbor flex items-start gap-1" data-reveal>
          <button class="min-w-0 flex-1" data-explore="${escape(id)}" data-focus="${name}" title="Explore connections for ${escape(task.title)}">
            <span class="block text-[14px] font-medium">${escape(task.title)}</span>
            <span class="flex flex-wrap items-center gap-x-3 mt-1 text-[12px] text-quiet">${facts(task)}${boundary?`<span class="text-accent">${boundary}</span>`:''}</span>
            ${notes(task)}
          </button>
          <button class="conn-edit link" data-edit-link="${escape(id)}" data-role="${role}" data-focus="edit-${name}" aria-haspopup="dialog" aria-label="Change connection: ${labels[role]} · ${escape(task.title)}">Change</button>
          <button class="conn-remove" data-unlink="${escape(id)}" data-role="${role}" data-focus="unlink-${name}" aria-label="Remove connection: ${labels[role]} · ${escape(task.title)}" title="Remove connection">${icon('close')}</button>
        </div>`;
      }).join('')}</section>`;
  }
  const selectedPath=placement(current);
  const boundary=outside(current);
  const modes=[['network','Network','Connected tasks in view and their neighbors'],['direct','Focus','Only the selected task and its direct neighbors'],['all','All tasks','Include tasks without connections']] as const;
  const controls=[['out','minus','Zoom out (−)'],['in','plus','Zoom in (+)'],['fit','fit','Fit graph (0)'],['center','center','Center selected task at 100% (Home)']] as const;
  const panel=visit.picker?`<section data-reveal class="conn-picker flex flex-col gap-2 border-t border-line" aria-label="${adding?'Add connection':'Change task'}">
      <div class="flex items-center justify-between gap-2">${adding?`<select class="min-w-0 flex-1" data-conn-role data-focus="conn-role" aria-label="Connection from current task">${roles.map(role=>
        `<option value="${role}" ${visit.role===role?'selected':''}>${labels[role]}</option>`).join('')}</select>`:'<strong class="font-medium">Tasks in view</strong>'}
        <button class="link" data-conn-cancel data-focus="conn-cancel">Cancel</button></div>
      <input type="search" class="w-full" data-conn-search data-focus="conn-search" aria-label="Search ${adding?'all tasks':'tasks in view'}" placeholder="${adding?'All projects':'Search'} · Task, owner, status" value="${escape(visit.query)}">
      ${adding?`<div class="h-[2lh] overflow-auto">
        <p class="conn-error peer text-waiting" role="alert"></p>
        <p class="hidden peer-empty:block text-quiet text-[12px]" data-role-hint></p>
      </div>`:''}
      <div class="conn-results" data-pan="conn-${visit.picker}-${escape(current.id)}"></div>
    </section>`:roles.map(group).join('') || '<p class="conn-empty text-quiet border-t border-line">No connections yet.</p>';
  root.innerHTML=`<div class="connections">
    <section class="conn-map grid min-w-0 min-h-0" aria-label="Task graph">
      <div class="conn-toolbar flex items-center justify-between flex-wrap gap-2 bg-sheet border-b border-line">
        <div role="group" aria-label="Graph scope" class="flex items-center gap-0.5">${modes.map(([id,text,title])=>`<button data-conn-mode="${id}" data-focus="conn-mode-${id}" aria-pressed="${visit.mode===id}" title="${title}">${text}${id==='all' && projection.unlinked?`<span class="text-[12px] font-mono ml-1.5">${items.length}</span>`:''}</button>`).join('')}</div>
        <div class="conn-controls flex items-center gap-0.5" role="group" aria-label="Graph controls">${controls.map(([cmd,symbol,title])=>`<button data-conn-camera="${cmd}" data-focus="conn-${cmd}" title="${title}" aria-label="${title}">${icon(symbol)}${cmd==='fit'?'Fit':''}</button>${cmd==='out'?'<span class="text-[12px] font-mono text-quiet text-center w-11" data-conn-percent></span>':''}`).join('')}</div>
      </div>
      <div class="conn-viewport relative overflow-clip min-h-0" role="group" aria-label="Dependency graph" aria-description="Arrows move between tasks. Enter selects or opens. Shift and arrows pan. Shift and wheel scroll horizontally. Plus and minus zoom. Zero fits all. Home centers the selected task." data-conn-viewport data-focus="conn-viewport" tabindex="0">
        <div class="conn-world absolute origin-top-left top-0 left-0">
          <svg class="absolute overflow-visible" aria-hidden="true"></svg>
          ${Array.from(projection.shown,node).join('')}${projection.isolated.map(node).join('')}
        </div>
      </div>
      <div class="conn-key flex flex-wrap items-center gap-x-4 gap-y-1.5 text-quiet text-[12px] border-t border-line bg-sheet">${legend}
        <span class="conn-count ml-auto tabular-nums">${count} ${count===1?'task':'tasks'} · ${projection.edges.length} ${projection.edges.length===1?'connection':'connections'}</span></div>
    </section>
    <aside class="conn-panel bg-sheet min-w-0 min-h-0 text-[13px]" aria-label="Selected task" data-pan="conn-panel-${escape(current.id)}-${visit.picker ?? 'details'}">
      <div class="conn-current" data-reveal>
        <div class="flex items-center justify-between gap-2 text-quiet mb-1.5">
          ${previous?`<button class="conn-back inline-flex items-center gap-1.5 min-w-0" data-conn-back data-focus="conn-back" title="Back to ${escape(previous.title)}">${icon('back')}<span class="truncate">Back to ${escape(previous.title)}</span></button>`:'<span>Selected task</span>'}
          <button class="link shrink-0" data-conn-picker="change" data-focus="conn-change" aria-expanded="${visit.picker==='change'}">Change task</button>
        </div>
        <h2 class="text-[17px] leading-snug font-semibold" aria-live="polite">${escape(current.title)}</h2>
        <p class="mt-1.5 text-quiet leading-normal">${boundary?`<span class="text-accent">${boundary} · </span>`:''}${escape(context(current,selectedPath))}</p>
        <div class="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1">${facts(current)}</div>
        ${notes(current)}
        <div class="flex flex-wrap gap-3 items-center mt-4">
          <button class="${adding?'subtle':'primary'}" data-conn-picker="add" data-focus="conn-add" aria-expanded="${adding}">Add connection</button>
          <button class="inline-flex items-center gap-1" data-open="${escape(current.id)}" data-placement="${escape(selectedPath)}" data-focus="conn-current-${escape(current.id)}">Open task ${icon('open')}</button>
        </div>
      </div>${panel}
    </aside>
  </div>`;
  mountCamera(root,projection,current.id,visit,scene=>drawWires(scene,tasks,current.id));

  function resetPicker() {
    visit.picker=undefined;
    visit.query='';
  }
  function repaint(key:string) {
    focusAfter(key);
    refresh();
  }
  function showPicker(mode?:Visit['picker']) {
    const prior=visit.picker;
    resetPicker();
    if (mode!==prior) visit.picker=mode;
    repaint(visit.picker ? (visit.picker==='change'?'conn-search':'conn-role') : (prior==='change'?'conn-change':'conn-add'));
  }
  function select(id:string,drill:boolean,fromGraph=false) {
    resetPicker();
    if (drill) visit.trail.push(id); else visit.trail=[id];
    selectGraphTask(id);
    if (!fromGraph || visit.mode==='direct' || !visible.has(id) || !visible.has(current.id)) visit.camera=undefined;
    repaint(fromGraph?`conn-node-${id}`:`conn-current-${id}`);
  }
  function editLink(role:Role,other:Work,edit?:LinkEdit) {
    const message=changeConnection(current,role,other,edit,()=>{
      visit.camera=undefined;
      focusAfter(edit ? rowKey(edit.role,other.id):'conn-add');
    });
    if (message) {
      root.querySelector('.conn-error')!.textContent=message;
      return;
    }
    resetPicker();
    visit.camera=undefined;
    repaint(edit?.remove ? 'conn-add':rowKey(role,other.id));
  }
  function changeRole(button:HTMLButtonElement,other:Work,edit:LinkEdit) {
    const remaining=relations.filter(r=>r!==edit.prior);
    const options=roles.map(role=>{
      const issue=role!==edit.role && relationIssue(work,remaining,relationFor(current.id,role,other.id));
      const note=role===edit.role?'Current':issue?issues[issue]:'';
      return `<button class="grid w-full gap-0.5 border-t border-line px-3 py-2 text-left enabled:hover:bg-raised" data-replace-role="${role}" ${note?'disabled':''}>
        <span>${labels[role]}</span><span class="text-[12px] text-quiet">${note || roleHints[role]}</span></button>`;
    });
    const box=optionsAt(button,'Change connection',`<p class="px-3 py-2 text-[13px] text-quiet">${escape(current.title)} · ${labels[edit.role]} · ${escape(other.title)}</p>${options.join('')}`);
    box.addEventListener('click',event=>{
      const role=(event.target as Element).closest<HTMLElement>('[data-replace-role]')?.dataset.replaceRole;
      if (!role) return;
      box.hidePopover();
      editLink(role as Role,other,edit);
    });
  }

  if (visit.picker) {
    const results=root.querySelector<HTMLElement>('.conn-results')!;
    const search=root.querySelector<HTMLInputElement>('[data-conn-search]')!;
    const choices=(adding?work:items).filter(t=>t!==current).map(task=>{
      const path=context(task,placement(task));
      return {task,path,text:searchText(task,path)};
    });
    const existing=new Map<string,Role[]>();
    if (adding) for (const role of roles) for (const {id} of groups[role]) {
      const list=existing.get(id);
      if (list) list.push(role); else existing.set(id,[role]);
    }
    const circular=()=>adding && (visit.role==='needs'||visit.role==='neededBy') ? cycleTargets(relations,current.id,visit.role):undefined;
    let cycles=circular();
    function list() {
      visit.editTap=undefined;
      if (adding) {
        root.querySelector('.conn-error')!.textContent='';
        root.querySelector('[data-role-hint]')!.textContent=roleHints[visit.role];
      }
      const terms=visit.query.trim().toLowerCase().split(/\s+/);
      results.innerHTML=choices.filter(c=>terms.every(term=>c.text.includes(term))).map(({task,path})=>{
        const links=existing.get(task.id);
        const linked=links?.includes(visit.role);
        const [dependent,required]=visit.role==='needs'?[current,task]:[task,current];
        const reason=cycles?.has(task.id)?issues.cycle:cycles && dependent.status==='done' && required.status!=='done'?issues.finished:'';
        const disabled=linked || reason;
        return `<button class="w-full" data-conn-task="${escape(task.id)}" data-focus="conn-pick-${escape(task.id)}" ${disabled?'disabled':''}>
          <span class="flex justify-between items-baseline gap-2"><span class="text-[14px] font-medium">${escape(task.title)}</span>
          <span class="shrink-0 text-[12px] ${disabled?'text-quiet':'text-accent'}">${linked?'Linked':reason?'':links?'Add another':adding?'Add':'Select'}</span></span>
          ${links?`<span class="block text-[12px] text-quiet">Existing: ${links.map(r=>labels[r]).join(', ')}</span>`:''}
          ${reason?`<span class="block text-[12px] text-waiting">${reason}</span>`:''}
          <span class="block mt-1 text-quiet text-[12px]">${escape(path)}</span>
          <span class="flex items-center gap-x-3 flex-wrap mt-1 text-quiet text-[12px]">${facts(task)}</span></button>`;
      }).join('') || `<p class="py-3 text-quiet">${choices.length?'No matching tasks.':adding?'No other tasks yet.':'No other tasks in this view.'}</p>`;
      results.scrollTop=0;
    }
    list();
    search.oninput=()=>{visit.query=search.value;list();};
    const select=root.querySelector<HTMLSelectElement>('[data-conn-role]');
    if (select) select.onchange=()=>{visit.role=select.value as Role;cycles=circular();list();};
    root.onkeydown=event=>{
      if (event.isComposing || event.altKey || event.metaKey || event.ctrlKey) return;
      const target=event.target as HTMLElement;
      if (event.key==='Escape') {
        event.preventDefault();
        if (target===search && search.value) {
          visit.query=search.value='';
          list();
        } else showPicker();
        return;
      }
      if (target!==search && !target.closest('[data-conn-task]')) return;
      if (event.key!=='ArrowDown' && event.key!=='ArrowUp' && !(target===search && event.key==='Enter')) return;
      event.preventDefault();
      const buttons=[...results.querySelectorAll<HTMLButtonElement>('button:enabled')];
      const i=buttons.indexOf(target as HTMLButtonElement);
      if (event.key==='ArrowUp') (buttons[i-1] ?? search).focus();
      else buttons[i+1]?.focus();
    };
  }
  root.onclick=event=>{
    const button=(event.target as Element).closest('button');
    if (!button) return;
    const d=button.dataset;
    if (repeatedEdit(visit,event,button,!!d.unlink || (adding && !!d.connTask))) {
      event.preventDefault();
      event.stopPropagation();
      return;
    }
    if (d.connPicker) showPicker(d.connPicker as Visit['picker']);
    else if (d.connCancel!==undefined) showPicker();
    else if (d.connMode) {
      visit.mode=d.connMode as GraphMode;
      visit.camera=undefined;
      repaint(`conn-mode-${visit.mode}`);
    } else if (d.connBack!==undefined && previous) {
      visit.trail.pop();selectGraphTask(previous.id);resetPicker();visit.camera=undefined;repaint(`conn-current-${previous.id}`);
    } else if (d.connNode && d.connNode!==current.id) {
      event.preventDefault();
      select(d.connNode,true,true);
    } else if (d.explore) select(d.explore,true);
    else if (d.connTask) {
      if (adding) editLink(visit.role,tasks.get(d.connTask)!);
      else select(d.connTask,false);
    } else if (d.unlink || d.editLink) {
      const role=d.role as Role;
      const id=d.unlink ?? d.editLink!;
      const other=tasks.get(id)!;
      const prior=groups[role].find(n=>n.id===id)!.relation;
      if (d.unlink) editLink(role,other,{prior,role,remove:true});
      else changeRole(button,other,{prior,role});
    }
  };
}
