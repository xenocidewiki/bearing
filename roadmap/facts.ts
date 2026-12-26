import type {Checkpoint} from '../common/models/task-update.ts';

// Shared by the planner and the offline report. Placements are not task links.
export type Status = 'ready' | 'doing' | 'waiting' | 'done';
export type Group = {id:string; parentId:string; title:string; kind:'initiative'|'theme'|'project'|'area'|'category'|'subcategory'; summary:string; next:string; owner:string};
export type Intention = {kind:'quarter';year:number;q:number} | {kind:'month';year:number;m:number} | {kind:'range';from:string;to:string};
export type Work = {
  id:string; title:string; groupId:string; alsoIn?:string[]; owner:string; tags:string[]; status:Status;
  window?:Intention; due?:string; minutes?:number; note?:string; source?:string; blocker?:string; prior?:'ready'|'doing';
  checkpoint?:Checkpoint;
  intake?:{from:string; title:string; url?:string};
};export type Outcome = {id:string; groupId:string; title:string; question?:string};
export type Relation = {from:string; to:string; kind:'requires'|'related'|'arose-from'};
