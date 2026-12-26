import {autoUpdate,computePosition,flip,offset,shift,type Placement} from '@floating-ui/dom';

// A small local choice follows its invoker. It can be dismissed by clicking
// outside; unlike a record it never floats independently or parks a draft.
export function optionsAt(trigger:HTMLButtonElement,title:string,html:string,side:Placement='bottom-start',event?:MouseEvent|KeyboardEvent) {
  const box=document.createElement('section');
  box.className='choice-picker';
  box.popover='auto';
  box.setAttribute('role','dialog');
  box.setAttribute('aria-label',title);
  box.innerHTML=`<div class="picker-heading"><strong></strong><button aria-label="Close" type="button" data-close-picker>×</button></div>${html}`;
  box.querySelector('strong')!.textContent=title;
  trigger.closest('.tbl,.facets,.filter-summary,#canvas,#lens')!.append(box);
  trigger.setAttribute('aria-expanded','true');
  // Treat the button as the native invoker. Otherwise light-dismiss on
  // pointer-up closes the picker just before the delegated click reopens it.
  trigger.popoverTargetElement=box;
  trigger.popoverTargetAction='show';
  function toggle(e:MouseEvent) {e.preventDefault();e.stopPropagation();close();}
  trigger.addEventListener('click',toggle);
  const point=event instanceof MouseEvent && event.type==='contextmenu' && (event.clientX || event.clientY)
    ? {x:event.clientX,y:event.clientY} : undefined;
  const stop=anchorPanel(trigger,box,side,undefined,point);
  box.addEventListener('beforetoggle',e=>{
    if ((e as ToggleEvent).newState==='open') return;
    trigger.setAttribute('aria-expanded','false');
    trigger.popoverTargetElement=null;
    trigger.removeAttribute('popovertargetaction');
    trigger.removeEventListener('click',toggle);
    queueMicrotask(()=>{stop();box.remove();});
  });
  function close() {box.hidePopover();trigger.focus({preventScroll:true});}
  box.querySelector<HTMLButtonElement>('[data-close-picker]')!.onclick=close;
  box.onkeydown=e=>{
    if (e.isComposing || e.defaultPrevented || (e.target as Element).closest('[popover]')!==box) return;
    if (e.key==='Escape') {e.preventDefault();close();return;}
    if (e.key==='Tab') {
      const controls=[...box.querySelectorAll<HTMLElement>('button:enabled,input:enabled,select:enabled,textarea:enabled,summary,a[href]')]
        .filter(el=>el.tabIndex>=0 && el.getClientRects().length);
      const first=controls[0],last=controls.at(-1);
      if (first && last && e.target===(e.shiftKey?first:last)) {
        e.preventDefault();(e.shiftKey?last:first).focus();
      }
      return;
    }
    if (e.target instanceof HTMLSelectElement || (e.key!=='ArrowDown' && e.key!=='ArrowUp')) return;
    const targets=Array.from(box.querySelectorAll<HTMLElement>('input:enabled,select:enabled,button:not(:disabled,[data-close-picker])')).filter(el=>el.getClientRects().length);
    const i=targets.indexOf(document.activeElement as HTMLElement);
    targets[(i+(e.key==='ArrowUp'?-1:1)+targets.length)%targets.length]?.focus();
    e.preventDefault();
  };
  box.querySelector<HTMLElement>('input,button:not([data-close-picker]):not(:disabled)')?.focus({preventScroll:true});
  return box;
}
type Position={x:number;y:number};
const detached=new WeakMap<object,Position>();

// Small single-purpose choices follow their trigger. A record can instead
// be pulled aside while reading the underlying work. It never becomes modal.
export function anchorPanel(trigger:HTMLElement,panel:HTMLElement,side:Placement='right-start',record?:object,point?:Position) {
  panel.popover ??= 'manual';
  panel.classList.add('anchored');
  panel.showPopover();
  const boundary=document.getElementById(panel.id==='lens'?'canvas':'viewport')!;
  const grip=record && !panel.classList.contains('quick-chooser') ? panel.querySelector<HTMLElement>('[data-lens-grip]') : null;
  let loose=grip && record ? detached.get(record) : undefined;
  const desk=document.getElementById('desk')!;
  const workspace=document.getElementById('workarea')!;
  const full=panel.classList.contains('record');
  let closed=false;
  let revision=0;
  function position() {
    if (closed || !panel.isConnected || (!full && !trigger.isConnected)) {close();return;}
    const serial=++revision;
    const view=window.visualViewport;
    if (full) {
      const room=desk.clientWidth-document.getElementById('rail')!.offsetWidth;
      const dock=room>=1020 && !loose && document.getElementById('workarea')!.dataset.dock==='closed';
      desk.toggleAttribute('data-inspecting',dock);
      panel.classList.toggle('docked',dock);
      if (dock) {
        workspace.inert=false;
        panel.removeAttribute('aria-modal');
        panel.classList.remove('free','sheet');
        const area=desk.getBoundingClientRect();
        panel.style.cssText=`top:${area.top}px;right:0;height:${area.height}px`;
        return;
      }
      panel.style.removeProperty('right');
      panel.style.removeProperty('height');
    }
    const bounds=boundary.getBoundingClientRect();
    const height=view?.height ?? innerHeight;
    const top=Math.max(view?.offsetTop ?? 0,bounds.top)+6;
    const bottom=Math.min((view?.offsetTop ?? 0)+height,bounds.bottom)-6;
    const left=bounds.left+6,right=bounds.right-6;
    const narrow=bounds.width<650;
    const sheet=narrow && (panel.id==='lens' && !panel.classList.contains('quick-chooser') || panel.id==='tools' && !!panel.querySelector('.key-help'));
    const box=(trigger.isConnected?trigger:boundary).getBoundingClientRect();
    let maxWidth=right-left;
    const filing=!!panel.querySelector('[data-editing=placement]');
    const writing=!!panel.querySelector('[data-editing=note],[data-editing=checkpoint]');
    let maxHeight=Math.min(height*(narrow && !filing ? .67 : .88),bottom-top);
    let preferred=side;
    if (writing || filing || sheet) maxHeight=bottom-top;
    if (record && !writing && !filing && !sheet && (!loose || narrow)) {
      // Never treat a task as just an anchor point: its label is evidence
      // the person wants to keep reading. Fit beside it or use the taller gap.
      const before=box.left-left-9,after=right-box.right-9;
      const above=box.top-top-9,below=bottom-box.bottom-9;
      const fitSide=!narrow && Math.max(before,after)>=354;
      if (fitSide && !panel.classList.contains('quick-chooser') && side==='right-start') {
        const useRight=after>=426 || after>=before;
        maxWidth=useRight ? after : before;
        preferred=useRight?'right-start':'left-start';
      } else if (Math.max(above,below)>=216) {
        maxHeight=Math.min(maxHeight,Math.max(above,below));
        preferred=below>=above?'bottom-start':'top-start';
      }
    }
    panel.classList.toggle('sheet',narrow);
    if (panel.id==='lens') {
      workspace.inert=narrow && workspace.dataset.dock!=='solo';
      if (narrow) panel.setAttribute('aria-modal','true'); else panel.removeAttribute('aria-modal');
    }
    panel.classList.toggle('free',!!loose&&!narrow);
    panel.style.maxWidth=`${Math.floor(Math.max(0,maxWidth))}px`;
    panel.style.maxHeight=`${Math.floor(Math.max(0,maxHeight))}px`;
    if (loose && !narrow) {
      panel.style.top=`${Math.round(Math.max(top,Math.min(bottom-panel.offsetHeight,loose.y)))}px`;
      panel.style.left=`${Math.round(Math.max(left,Math.min(right-panel.offsetWidth,loose.x)))}px`;
      return;
    }
    if (narrow || writing) {
      const y=writing || sheet ? (top+bottom-panel.offsetHeight)/2 : box.top-top>bottom-box.bottom ? top : bottom-panel.offsetHeight;
      panel.style.top=`${Math.round(y)}px`;
      panel.style.left=`${Math.round((left+right-panel.offsetWidth)/2)}px`;
      return;
    }
    const padding={top,left,right:innerWidth-right,bottom:innerHeight-bottom};
    const anchor=point?{contextElement:trigger,getBoundingClientRect:()=>new DOMRect(point.x,point.y)}:trigger;
    void computePosition(anchor,panel,{
      placement:preferred,strategy:'fixed',
      middleware:[offset(8),flip({padding,crossAxis:false,fallbackAxisSideDirection:'end'}),shift({padding,crossAxis:true})],
    }).then(({x,y})=>{
      if (closed || serial!==revision) return;
      panel.style.top=`${Math.round(y)}px`;
      panel.style.left=`${Math.round(x)}px`;
    });
  }
  const resize=new ResizeObserver(position);
  resize.observe(boundary);
  let stop:()=>void;
  let release:(()=>void)|undefined;
  function close() {
    if (closed) return;
    closed=true;
    if (panel.id==='lens') workspace.inert=false;
    if (full) desk.removeAttribute('data-inspecting');
    release?.();
    resize.disconnect();
    stop?.();
    if (panel.matches(':popover-open')) panel.hidePopover();
  }
  if (grip && record) {
    grip.title='Drag to detach · Double-click to restore';
    grip.onpointerdown=down=>{
      if (!down.isPrimary || down.button || panel.classList.contains('sheet') || (down.target as Element).closest('button,a,input,select,textarea')) return;
      const box=panel.getBoundingClientRect();
      const old=loose;
      const cancel=()=>{loose=old;position();release?.();};
      const keys=(e:KeyboardEvent)=>{
        if (e.key!=='Escape') return;
        e.preventDefault();e.stopImmediatePropagation();cancel();
      };
      grip.setPointerCapture(down.pointerId);
      window.addEventListener('keydown',keys,true);
      grip.onpointermove=e=>{
        const dx=e.clientX-down.clientX,dy=e.clientY-down.clientY;
        if (Math.hypot(dx,dy)<3 && loose===old) return;
        loose={x:box.x+dx,y:box.y+dy};position();
      };
      release=()=>{
        window.removeEventListener('keydown',keys,true);
        grip.onpointermove=grip.onpointerup=grip.onpointercancel=grip.onlostpointercapture=null;
        if (grip.hasPointerCapture(down.pointerId)) grip.releasePointerCapture(down.pointerId);
        release=undefined;
      };
      grip.onpointerup=()=>{if (loose) detached.set(record,loose);release?.();};
      grip.onlostpointercapture=grip.onpointercancel=cancel;
    };
    grip.ondblclick=e=>{
      if ((e.target as Element).closest('button')) return;
      loose=undefined;detached.delete(record);position();
    };
  }
  stop=autoUpdate(trigger,panel,position);
  return close;
}
