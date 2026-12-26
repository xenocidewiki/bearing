import seed from '../../preview/sample.json';
import type {SavedRequest} from './inbox.ts';
import type {Route} from './session.ts';

const key='roadmap:trial:'+seed.version;
export type Retention='off'|'tab'|'device';
type Saved={
  plan:typeof seed;
  answers:{request:typeof seed.asks[number];text:string}[];
  inbox:SavedRequest[];
  views:{id:number;name:string;target:Route}[];
  board:[string,string[]][];
  order:[string,[string,number][]][];
};
export let retention:Retention='off';
export let storageIssue='';
const conflict='Another tab changed this plan. Edits here won’t save. Download this tab’s changes before reloading.';
let base:string|null=null;

// Restore before building derived indexes. A deliberately tab-local copy
// never shadows or replaces a different plan saved by another tab.
function read():Saved|undefined {
  try {
    const tab=sessionStorage.getItem(key);
    const text=tab ?? localStorage.getItem(key);
    if (!text) return;
    const plan:Saved=JSON.parse(text);
    retention=tab?'tab':'device';
    if (!tab) base=text;
    return plan;
  } catch (err) {
    if (!(err instanceof DOMException || err instanceof SyntaxError)) throw err;
    storageIssue='Saved work could not be read. Showing the sample instead.';
  }
}
export const restored=read();
export const sample=restored?.plan ?? seed;

export function bindStorage(snapshot:()=>Saved,report:()=>void) {
  function write(mode:Retention) {
    try {
      if ((mode==='device' || retention==='device') && localStorage.getItem(key)!==base) {
        storageIssue=conflict;
        return;
      }
      const data=mode==='off'?'':JSON.stringify(snapshot());
      if (mode==='device') {localStorage.setItem(key,data);base=data;}
      if (mode==='tab') sessionStorage.setItem(key,data);
      if (mode!=='device' && retention==='device') {localStorage.removeItem(key);base=null;}
      if (mode!=='tab' && retention==='tab') sessionStorage.removeItem(key);
      retention=mode;
      storageIssue='';
    } catch (error) {
      if (!(error instanceof DOMException)) throw error;
      storageIssue=mode==='off'?'Could not remove the saved copy. Check browser storage.':'Not saved. Storage is full or unavailable. Download this tab’s changes before reloading.';
    } finally {
      report();
    }
  }
  window.addEventListener('storage',e=>{
    if (retention==='device' && (e.key===key || e.key===null) && e.storageArea===localStorage && localStorage.getItem(key)!==base) {
      storageIssue=conflict;
      report();
    }
  });
  return (mode:Retention=retention)=>{
    if (retention==='off' && mode==='off') return;
    if (retention!=='device' && mode!=='device') return write(mode);
    if (!navigator.locks) {
      storageIssue='Browser saving requires localhost or HTTPS. Use tab storage or export instead.';
      report();
      return;
    }
    // Serialize the compare-and-write, not the whole time the tab stays open.
    // A second writer must reload or export, never overwrite a newer snapshot.
    return navigator.locks.request(key,()=>write(mode));
  };
}
