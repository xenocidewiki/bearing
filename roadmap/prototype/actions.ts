import type {Work} from '../facts.ts';
import {escape,pathText} from './model.ts';
import {optionsAt} from './floating.ts';
import {choosePrerequisite} from '../connections/connections.ts';

type MoveAction={label:string; run:()=>void; changesCategory?:boolean};

// Use the real invoking control for return focus. The transient menu is never
// a task's origin, even if opening it replaces a menu on the same control.
export function taskMenu(trigger:HTMLButtonElement,item:Work,place:string,event?:MouseEvent|KeyboardEvent,move?:MoveAction) {
  event?.preventDefault();
  if (trigger.popoverTargetElement) return;
  const origin=escape(trigger.dataset.focus!);
  const task=`data-open="${item.id}" data-placement="${place}" data-focus="${origin}"`;
  const placement=move?.changesCategory ?
    (item.groupId ? `<button ${task} data-field="reference">Also show in another category…</button>` : '') :
    `<button ${task} data-field="placement">Move or link to a category…</button>`;
  const box=optionsAt(trigger,item.title,`<div class="item-actions">
    <button ${task}>Open task</button>
    <button ${task} data-field="title">Rename…</button>
    ${move?`<button data-quick-move>${escape(move.label)}<kbd>M</kbd></button>`:''}
    ${placement}
    <button data-menu-need>Add prerequisite…</button>
    <button data-connect="${item.id}">View connections</button>
    <button data-create-in="${place}" data-focus="${origin}">New task here<span>${escape(pathText(place))}</span></button>
  </div>`,'bottom-start',event);
  if (move) box.addEventListener('keydown',e=>{
    if (e.altKey || e.ctrlKey || e.metaKey || e.isComposing || e.key.toLowerCase()!=='m') return;
    e.preventDefault();
    e.stopPropagation();
    box.querySelector<HTMLButtonElement>('[data-quick-move]')!.click();
  });
  box.querySelector('.item-actions')!.addEventListener('click',e=>{
    const action=(e.target as Element).closest('button');
    if (!action) return;
    box.hidePopover();
    if (action.hasAttribute('data-quick-move')) move!.run();
    else if (action.hasAttribute('data-menu-need')) choosePrerequisite(trigger,item);
  });
}
