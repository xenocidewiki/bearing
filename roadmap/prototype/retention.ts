import {sample,restored,retention,bindStorage,storageIssue,type Retention} from './data.ts';
import {selected,unexpected,ranks} from './model.ts';
import {orders} from '../projects/filing.ts';
import {answers} from '../review/follow.ts';
import {restoreInbox,snapshotInbox} from '../inbox/inbox.ts';
import {views} from './views.ts';
import {onCommit} from './session.ts';

function plan() {
  const selections=Array.from(selected,([outcomeId,tasks])=>Array.from(tasks,taskId=>({outcomeId,taskId}))).flat();
  return {...sample,week:{...sample.week,selections,unexpected:[...unexpected]}};
}
function snapshot() {
  return {plan:plan(),answers,inbox:snapshotInbox(),views,board:[...ranks],
    order:Array.from(orders,([id,order]):[string,[string,number][]]=>[id,[...order]])};
}
export function initRetention() {
  if (restored) restoreInbox(restored.inbox);
  const error=document.getElementById('storage-error')!;
  const message=error.querySelector('span')!;
  function report() {
    error.hidden=!storageIssue;
    if (message.textContent!==storageIssue) message.textContent=storageIssue;
    const select=document.querySelector<HTMLSelectElement>('#keep-work');
    if (select) select.value=retention;
  }
  const save=bindStorage(snapshot,report);
  report();
  onCommit(save);
  document.addEventListener('change',async e=>{
    const input=e.target as HTMLSelectElement;
    if (input.id!=='keep-work') return;
    input.disabled=true;
    try {await save(input.value as Retention);}
    finally {input.disabled=false;}
  });
  document.addEventListener('click',event=>{
    const button=(event.target as Element).closest('[data-export-plan],[data-export-recovery]');
    if (!button) return;
    // The shareable plan intentionally leaves out private conversations.
    const recovery=button.hasAttribute('data-export-recovery');
    const data=recovery?snapshot():plan();
    const url=URL.createObjectURL(new Blob([JSON.stringify(data,null,2)],{type:'application/json'}));
    const link=document.createElement('a');
    link.href=url;link.download=`roadmap-${recovery?'recovery-':''}${sample.week.start}.json`;link.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);
  });
}
