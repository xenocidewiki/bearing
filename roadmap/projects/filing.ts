import {restored} from '../prototype/data.ts';
import {changeStage,matchingPaths,notify,pathText,prerequisites,prerequisiteWarning,statusName,work} from '../prototype/model.ts';
import type {Status,Work} from '../facts.ts';
import {focusAfter,refresh} from '../prototype/session.ts';

export type Picked={item:Work; from:string};
export type Filing={to:string; stage:Status; at?:number; label:string};
export type FilingPlan=ReturnType<typeof filingPlan>;
export const taskKey=(group:string,id:string)=>`file:${group}:${id}`;

// Rank belongs to an occurrence. The same policy can be first in one branch
// and last in another. Flat board order, daily order and priority are separate.
export const orders=new Map<string,Map<string,number>>(restored?.order.map(([id,entries])=>[id,new Map(entries)]));
export function rank(group:string,id:string) {
  return orders.get(group)?.get(id) ?? Number.MAX_SAFE_INTEGER;
}
function ordered(group:string) {
  return work.filter(t=>t.groupId===group || t.alsoIn?.includes(group)).sort((a,b)=>rank(group,a.id)-rank(group,b.id));
}
function rememberOrder(group:string,tasks:Work[]) {
  orders.set(group,new Map(tasks.map((t,i)=>[t.id,i])));
}
export function refused({item,from}:Picked,to:string) {
  if (from===to) return '';
  if (to===item.groupId || item.alsoIn?.includes(to)) return `Already in ${pathText(to)}`;
  if (!to && from!==item.groupId) return 'An extra placement needs a category';
  return '';
}

// Only dropping on a peer in the very same cell means reorder. A drop in a
// different cell means exactly that cell, regardless of the pointer's height.
export function filingPlan(sort:string,filtered:boolean) {
  const reorderReason=filtered?'Clear filters to reorder':sort?'Choose manual order to reorder':'';
  const sets=new Map<string,Work[]>();
  function siblings(group:string) {
    if (!sets.has(group)) sets.set(group,ordered(group));
    return sets.get(group)!;
  }
  function propose(pick:Picked,to:string,stage:Status,neighbour?:Work):Filing|string {
    const invalid=refused(pick,to);
    if (invalid) return invalid;
    const {item,from}=pick;
    if (item.status==='done' && stage==='waiting') return 'Reopen this task before adding a hold';
    if (prerequisites.prevents(item,stage)) return prerequisiteWarning(item);
    const moving=from!==to;
    const changing=item.status!==stage;
    if (!moving && !changing) {
      if (reorderReason) return reorderReason;
      if (!neighbour || neighbour===item) return 'Already here';
      const all=siblings(from);
      const at=all.indexOf(neighbour);
      return {to,stage,at,label:`${at>all.indexOf(item)?'After':'Before'} “${neighbour.title}”`};
    }
    const outside=filtered && !matchingPaths({...item,groupId:to,alsoIn:undefined,status:stage}).length;
    const name=changing && item.alsoIn?.length?'Status everywhere: ':'';
    const path=moving ? `${from===item.groupId?'':'Move link: '}${pathText(to)}` : '';
    const review=changing && (stage==='waiting' || item.status==='waiting' || item.status==='done');
    const last=!reorderReason && moving?siblings(to).filter(t=>t.status===stage).at(-1):undefined;
    const placement=last?`After “${last.title}”`:'';
    const label=[path,name+statusName(stage),review?'Review before saving':'',outside?'Leaves filter':placement].filter(Boolean).join(' · ');
    return {to,stage,label};
  }
  return {siblings,propose,reorderReason};
}

export function file({item,from}:Picked,{to,at,stage}:Filing,reason?:string,resolve?:()=>()=>void) {
  const original={groupId:item.groupId,alsoIn:item.alsoIn};
  const prior=item.status;
  const changing=prior!==stage;
  const undoStage=changing?changeStage(item,stage,reason,resolve):undefined;
  if (changing && !undoStage) return;
  const source=orders.get(from),destination=orders.get(to);
  const home=from===item.groupId;
  if (from!==to || at!==undefined) {
    const target=ordered(to).filter(t=>t!==item);
    if (from!==to) {
      rememberOrder(from,ordered(from).filter(t=>t!==item));
      if (home) item.groupId=to;
      else item.alsoIn=item.alsoIn!.map(id=>id===from?to:id);
    }
    target.splice(at ?? target.length,0,item);
    rememberOrder(to,target);
  }
  const visible=matchingPaths(item).includes(to);
  const location=from!==to ? `${home?'Filed in':'Reference moved to'} ${pathText(to)}` : at!==undefined?'Reordered in '+pathText(to):'';
  const message=[item.title,location,changing?`${statusName(prior)} → ${statusName(stage)}`:'',visible?'':'Outside this view'].filter(Boolean).join(' · ');
  focusAfter(visible?taskKey(to,item.id):'result');
  notify(message,()=>{
    undoStage?.();
    Object.assign(item,original);
    if (source) orders.set(from,source); else orders.delete(from);
    if (destination) orders.set(to,destination); else orders.delete(to);
    focusAfter(taskKey(from,item.id));
  },visible?undefined:item.id);
  refresh();
}
