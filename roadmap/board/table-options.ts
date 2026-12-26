import {escape,groupPath,groups,ownerName,pathText,prerequisites,prerequisiteWarning,statusMark,statusName,statuses} from '../prototype/model.ts';
import {refused,type Filing,type FilingPlan,type Picked} from '../projects/filing.ts';
import {activeRequest,resolveHold} from '../review/follow.ts';
import {optionsAt} from '../prototype/floating.ts';
import {editCategory} from '../projects/categories.ts';
import {route} from '../prototype/session.ts';
import type {Status} from '../facts.ts';

export function groupOptions(trigger:HTMLButtonElement,id:string,event?:MouseEvent|KeyboardEvent,stage?:Status) {
  event?.preventDefault();
  if (trigger.popoverTargetElement) return;
  const group=id || 'unfiled';
  const path=groupPath(id);
  const last=path.at(-1);
  const fold=trigger.dataset.foldGroup;
  const creation=stage?`data-seed-status="${stage}"`:'';
  const box=optionsAt(trigger,pathText(id),`<div class="item-actions">
    <button data-create-in="${id}" data-focus="${escape(trigger.dataset.focus!)}" ${creation}>New task here${stage?`<span>${statusName(stage)}</span>`:''}</button>
    ${route.scope!==group?`<button data-scope-link="${group}">Show only ${escape(last?.title ?? 'Unfiled')}</button>`:''}
    ${last ? `<button data-change-group>Edit ${path.length>1?'category':'project'}</button>
      <button data-new-group>Add ${['category','subcategory'].includes(last.kind)?'subcategory':'category'}</button>` : ''}
    <button data-go="quarter" data-scope="${group}">Open roadmap</button>
    ${fold?`<button data-tbl-fold="${id}">${fold==='expand'?'Expand':'Collapse'} rows</button>`:''}</div>`,'bottom-start',event);
  box.querySelector('.item-actions')!.addEventListener('click',e=>{
    const button=(e.target as Element).closest('button');
    if (!button) return;
    box.hidePopover();
    if (button.matches('[data-change-group],[data-new-group]')) editCategory(trigger,id,button.hasAttribute('data-new-group'));
  });
}

type Commit=(pick:Picked,move:Filing,reason?:string,resolve?:()=>()=>void)=>void;

// Drag and keyboard moves review exactly the same proposal. In particular a
// drop cannot silently satisfy someone else's request or reopen a done task.
export function moveOptions(trigger:HTMLButtonElement,pick:Picked,plan:FilingPlan,commit:Commit,drop?:Filing) {
  const {item,from}=pick;
  const request=activeRequest(item.id);
  const peers=plan.siblings(from).filter(t=>t.status===item.status);
  const index=peers.indexOf(item);
  const project=groupPath(from)[0]?.id;
  const targets=[...groups.map(g=>g.id),''].filter(id=>id!==from && !refused(pick,id));
  targets.sort((a,b)=>Number(groupPath(b)[0]?.id===project)-Number(groupPath(a)[0]?.id===project));
  let to=drop?.to ?? from;
  let stage=drop?.stage ?? item.status;
  const reorder=peers.length<2?'':plan.reorderReason?`<small>${plan.reorderReason}.</small>`:
    `<div class="flex items-center gap-2"><button type="button" class="subtle" data-shift="-1" ${index===0?'disabled':''}>Move up</button><button type="button" class="subtle" data-shift="1" ${index===peers.length-1?'disabled':''}>Move down</button></div>`;
  const picker=drop?'':`<details class="mx-locations"><summary>Change category</summary>
    <input type="search" placeholder="Find a project or category" aria-label="Find a project or category" data-find-group autocomplete="off">
    <div class="move-groups">${[from,...targets].map(id=>`<button type="button" data-file-to="${id}">${escape(pathText(id))}</button>`).join('')}<p hidden>No matching category</p></div></details>`;
  const state=drop?`<strong class="inline-flex items-center gap-2">${statusMark(stage)}${statusName(stage)}</strong>`:
    `<div class="mx-stages grid grid-cols-2 gap-1" role="group" aria-label="Destination status">${statuses.map(s=>`<button type="button" data-new-stage="${s}" ${prerequisites.prevents(item,s)?'disabled':item.status==='done'&&s==='waiting'?'disabled title="Reopen before adding a hold"':''}>${statusMark(s)}${statusName(s)}</button>`).join('')}</div>
    ${prerequisites.blocked(item.id)?`<div class="text-[13px] text-waiting">${escape(prerequisiteWarning(item))}</div>`:''}`;
  const box=optionsAt(trigger,drop?'Review move':from===item.groupId?'Move task':'Move linked task',`<form class="mx-move grid gap-3 p-3.5">
    <div><strong>${escape(item.title)}</strong><p data-destination></p></div>${state}${picker}
    <div data-reorder hidden>${reorder}</div>
    <small data-shared hidden>Changing the status updates every placement of this task.</small>
    <label class="grid gap-1" hidden>What are you waiting for?<input name="reason" autocomplete="off" maxlength="280" placeholder="A result, decision or response"></label>
    <div class="mx-resolve" hidden><p>${escape(request?`${ownerName(request.person)} · ${request.text}`:item.blocker ?? '')}</p>
    ${request?'<button type="button" class="primary" data-resolve="receive">Received the result</button>':
      '<button type="button" class="primary" data-resolve="satisfy">Requirement met</button><button type="button" class="subtle" data-resolve="waive">No longer required</button>'}</div>
    <div class="flex items-center justify-end gap-3"><button type="button" data-cancel-move>Cancel</button><button type="submit" class="primary">Move task</button></div>
  </form>`);
  const form=box.querySelector('form')!;
  const submit=form.querySelector<HTMLButtonElement>('[type=submit]')!;
  const reason=form.querySelector<HTMLInputElement>('[name=reason]')!;
  const resolve=form.querySelector<HTMLElement>('.mx-resolve')!;
  const places=Array.from(form.querySelectorAll<HTMLButtonElement>('[data-file-to]'));
  function draw() {
    const change=stage!==item.status;
    const hold=change && stage==='waiting';
    const release=change && item.status==='waiting';
    form.querySelector('[data-destination]')!.textContent=pathText(to);
    for (const b of form.querySelectorAll('button[data-new-stage]')) b.setAttribute('aria-pressed',String((b as HTMLElement).dataset.newStage===stage));
    for (const b of places) b.setAttribute('aria-pressed',String(b.dataset.fileTo===to));
    form.querySelector<HTMLElement>('[data-reorder]')!.hidden=!!drop || !reorder || change || to!==from;
    form.querySelector<HTMLElement>('[data-shared]')!.hidden=!change || !item.alsoIn?.length;
    reason.parentElement!.hidden=!hold;
    reason.required=hold;
    resolve.hidden=!release;
    submit.hidden=release;
    submit.disabled=release || (!change && from===to);
    submit.textContent=hold?'Put on hold':change && item.status==='done'?'Reopen task':to!==from && from!==item.groupId?'Move link':'Move task';
  }
  draw();
  const chooser=form.querySelector('details');
  if (chooser) {
    const input=chooser.querySelector('input')!;
    chooser.ontoggle=()=>{if (chooser.open) input.focus();};
    input.oninput=()=>{
      const terms=input.value.trim().toLowerCase().split(/\s+/);
      for (const b of places) b.hidden=!terms.every(t=>b.textContent!.toLowerCase().includes(t));
      chooser.querySelector('p')!.hidden=places.some(b=>!b.hidden);
    };
    input.onkeydown=e=>{
      if (e.key!=='Enter'||e.isComposing) return;
      e.preventDefault();places.find(p=>!p.hidden)?.click();
    };
  }
  const finish=(action?:'receive'|'satisfy'|'waive',shift?:number)=>{
    const move=plan.propose(pick,to,stage,shift?peers[index+shift]:undefined);
    if (typeof move==='string') return;
    box.hidePopover();
    commit(pick,move,reason.value,action?()=>resolveHold(item,action):undefined);
  };
  form.onclick=e=>{
    const b=(e.target as Element).closest('button');
    if (!b) return;
    const d=b.dataset;
    if (d.cancelMove!==undefined) {box.hidePopover();trigger.focus();}
    else if (d.fileTo!==undefined) {to=d.fileTo;chooser!.open=false;draw();chooser!.querySelector('summary')!.focus();}
    else if (d.newStage) {stage=d.newStage as Status;draw();if (reason.required) reason.focus();}
    else if (d.shift) finish(undefined,Number(d.shift));
    else if (d.resolve) finish(d.resolve as 'receive'|'satisfy'|'waive');
  };
  reason.oninput=()=>reason.setCustomValidity('');
  form.onsubmit=e=>{
    e.preventDefault();
    if (submit.disabled) return;
    if (reason.required && !reason.value.trim()) {reason.setCustomValidity('Enter a reason for this hold.');reason.reportValidity();return;}
    finish();
  };
  if (reason.required) reason.focus();
  else if (drop) form.querySelector<HTMLButtonElement>('[data-cancel-move]')!.focus();
  else form.querySelector<HTMLButtonElement>('[data-new-stage][aria-pressed=true]')!.focus();
}
