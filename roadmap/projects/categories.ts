import {optionsAt} from '../prototype/floating.ts';
import {createCategory,escape,groupPath,groups,ownerName,pathText,people,unregisterEmptyGroup} from '../prototype/model.ts';
import {views} from '../prototype/views.ts';
import {hasDraftIn} from './detail.ts';
import type {Group} from '../facts.ts';
import {focusAfter,forgetGroup,navigate,noFilters,notify,refresh,route} from '../prototype/session.ts';

const normalize=(s:string)=>s.trim().replace(/\s+/g,' ').normalize();
const key=(id:string,adding:boolean)=>`${adding?'add':'edit'}:${id}`;
type Draft={title?:string;owner?:string};
export const notes=new Map<string,{summary:string;next:string;collapsed?:boolean}>();
const drafts=new Map<string,Draft>();

function nameTaken(title:string,parent:string,editing?:Group) {
  const lower=normalize(title).toLowerCase();
  return groups.some(g=>g!==editing && g.parentId===parent && normalize(g.title).toLowerCase()===lower);
}

export function recordCreation(created:Group) {
  const {id,parentId}=created;
  notify(`Created ${pathText(id)}.`,()=>{
    const saved=views.some(({target})=>target.scope===id || target.peer===id || target.filter.categories.includes(id));
    const note=notes.get(id);
    const drafting=hasDraftIn(id) || drafts.has(key(id,false)) || drafts.has(key(id,true)) ||
      (note && (note.summary!==created.summary || note.next!==created.next));
    if (saved || drafting || !unregisterEmptyGroup(created)) {
      notify(`Kept ${created.title}: ${saved?'a saved view':drafting?'an open draft':'other work'} still uses it.`);
      return;
    }
    notes.delete(id);
    forgetGroup(id,parentId);
    focusAfter('page');
  });
}
export function groupName(input:HTMLInputElement,parent:string,editing?:Group) {
  const title=normalize(input.value);
  const taken=title && nameTaken(title,parent,editing);
  const noun=parent?'category':'project';
  const error=!title?`Enter a ${noun} name.`:taken?`A ${noun} with this name already exists${parent?' here':''}.`:'';
  if (!error) return title;
  input.form!.querySelector<HTMLElement>('[role=alert]')!.textContent=error;
  input.setCustomValidity(error);
  input.setAttribute('aria-invalid','true');
  input.focus();
  return '';
}
export function clearGroupError(input:HTMLInputElement) {
  if (!input.validity.customError) return;
  input.setCustomValidity('');
  input.removeAttribute('aria-invalid');
  input.form!.querySelector<HTMLElement>('[role=alert]')!.textContent='';
}

// The category picker filters work. Editing the hierarchy is a separate,
// anchored action, also reachable at a label in the grouped table.
export function editCategory(trigger:HTMLButtonElement,id:string,adding=false) {
  const root=groupPath(route.scope)[0];
  const available=root ? groups.filter(g=>groupPath(g.id)[0]===root) : groups;
  let group=available.find(g=>g.id===id) ?? available[0]!;
  const box=optionsAt(trigger,'Edit categories','<form class="group-editor" novalidate></form>','bottom-end');
  const form=box.querySelector('form')!;
  const opener=trigger.dataset.focus!;
  function show(selectName=true) {
    const target=key(group.id,adding);
    const draft=drafts.get(target);
    const noun=group.parentId?'category':'project';
    const child=group.kind==='category'||group.kind==='subcategory'?'subcategory':'category';
    const heading=adding?`New ${child}`:`Edit ${noun}`;
    const initialName=adding?'':group.title;
    const initialOwner=adding?'':group.owner;
    box.querySelector('strong')!.textContent=heading;
    box.setAttribute('aria-label',heading);
    const choices=available.map(g=>{
      const context=g.parentId?' · '+pathText(g.parentId):'';
      const mark=drafts.has(key(g.id,adding))?'Draft · ':'';
      return `<option value="${g.id}" ${group===g?'selected':''}>${mark}${escape(g.title+context)}</option>`;
    });
    form.innerHTML=`<label>${adding?'Under':'Editing'}<select name="path" data-focus="group-path">${choices.join('')}</select></label>
      <label>Name<input name="title" data-focus="group-name" autocomplete="off" required maxlength="90" aria-describedby="group-error" value="${escape(draft?.title ?? initialName)}"></label>
      <p id="group-error" role="alert"></p>
      <label>Owner<select name="owner" data-focus="group-owner">${['',...people.map(p=>p.id)].map(key=>`<option value="${key}" ${key===(draft?.owner ?? initialOwner)?'selected':''}>${escape(ownerName(key))}</option>`).join('')}</select></label>
      <footer><button type="button" class="link" data-child data-focus="group-child">Add ${child}</button>
        <button type="button" class="link" data-discard data-focus="group-discard"></button>
        <button class="primary" type="submit" data-focus="group-save">${adding?`Create ${child}`:'Save changes'}</button></footer>`;
    const name=form.querySelector('input')!;
    const path=form.querySelector<HTMLSelectElement>('[name=path]')!;
    const owner=form.querySelector<HTMLSelectElement>('[name=owner]')!;
    const mode=form.querySelector<HTMLButtonElement>('[data-child]')!;
    const discard=form.querySelector<HTMLButtonElement>('[data-discard]')!;
    const save=form.querySelector<HTMLButtonElement>('[type=submit]')!;
    let wasDirty=false;
    function changed() {
      const title=name.value===initialName?undefined:name.value;
      const person=owner.value===initialOwner?undefined:owner.value;
      const dirty=title!==undefined || person!==undefined;
      if (dirty) drafts.set(target,{title,owner:person});
      else drafts.delete(target);
      // A rename belongs to the selected group. A new name can travel
      // with its parent choice, but must not replace another draft.
      if (adding && dirty!==wasDirty) for (const option of path.options) {
        option.disabled=dirty && option.value!==group.id && drafts.has(key(option.value,true));
      }
      wasDirty=dirty;
      mode.hidden=adding;
      mode.textContent=drafts.has(key(group.id,true))?`Resume new ${child}`:`Add ${child}`;
      discard.hidden=!adding && !dirty;
      discard.textContent=dirty?'Discard draft':'Cancel';
      save.disabled=!adding && normalize(name.value)===initialName && person===undefined;
    }
    changed();
    name.oninput=()=>{clearGroupError(name);changed();};
    owner.onchange=changed;
    path.onchange=()=>{
      const carried=drafts.get(target);
      group=available.find(g=>g.id===path.value)!;
      if (adding && carried) {
        drafts.delete(target);
        drafts.set(key(group.id,adding),carried);
      }
      show(false);
    };
    mode.onclick=()=>{adding=true;show();};
    discard.onclick=()=>{
      drafts.delete(target);
      box.hidePopover();
      trigger.focus({preventScroll:true});
    };
    form.onsubmit=e=>{
      e.preventDefault();
      const title=groupName(name,adding?group.id:group.parentId,adding?undefined:group);
      if (!title) return;
      drafts.delete(target);
      box.hidePopover();
      if (adding) {
        const created=createCategory(group,title,owner.value);
        recordCreation(created);
        if (route.page==='projects' && group.id!==route.scope) {
          navigate({page:'projects',scope:created.id,filter:noFilters(),month:route.month},opener);
          return;
        }
        focusAfter(route.page==='projects'?`group-${created.id}`:opener);
      } else {
        const before:Pick<Group,'title'|'owner'>={title:group.title,owner:group.owner};
        group.title=title;
        group.owner=owner.value;
        notify(`Updated ${pathText(group.id)}.`,()=>{
          if (nameTaken(before.title,group.parentId,group)) {
            notify(`Kept ${group.title}: ${before.title} is already used here.`);
            return;
          }
          Object.assign(group,before);focusAfter(opener);
        });
        focusAfter(opener);
      }
      refresh();
    };
    if (!selectName) path.focus();
    else {
      name.focus();
      if (draft) name.setSelectionRange(name.value.length,name.value.length);
      else name.select();
    }
  }
  show();
}
