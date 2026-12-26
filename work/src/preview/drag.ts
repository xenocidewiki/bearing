type Landing<T> = {
  target:HTMLElement;
  label:string;
  value?:T;
};
type Interaction<T> = {
  source:string;
  ignore?:string;
  label:(source:HTMLElement)=>string;
  locate:(source:HTMLElement,hit:Element,x:number,y:number)=>Landing<T>|undefined;
  drop:(source:HTMLElement,value:T)=>void;
  pan?:string;
};

// Scroll only the well under the pointer. Moving beyond it is cancellation,
// not a request to accelerate. Stops when the scroll position stops changing.
function velocity(point:number, near:number, far:number) {
  if (point<near || point>far) return 0;
  const reach=Math.min(40,(far-near)/5);
  if (point<near+reach) return -Math.ceil((near+reach-point)*.35);
  if (point>far-reach) return Math.ceil((point-far+reach)*.35);
  return 0;
}

// A captured pointer can still dispatch click after release. Suppress that
// click, not a keyboard activation or the next physical click.
function swallowDropClick() {
  const gate=new AbortController();
  const options={signal:gate.signal,capture:true};
  window.addEventListener('pointerdown',()=>gate.abort(),options);
  window.addEventListener('click',event=>{
    if (!event.detail) return;
    event.stopImmediatePropagation();
    event.preventDefault();
    gate.abort();
  },options);
}

// Prefer the nearest free side of the whole destination. On narrow screens a
// well may fill the window; keep the pointer clear even then.
function placeClue(clue:HTMLElement,x:number,y:number,landing?:Landing<unknown>) {
  const w=clue.offsetWidth,h=clue.offsetHeight;
  const right=innerWidth-w-6,bottom=innerHeight-h-6;
  const rect=landing?.target.getBoundingClientRect();
  let left=Math.max(6,Math.min(right,x-w/2));
  let top=Math.max(6,Math.min(bottom,y-h/2));
  const west=Math.min(x,rect?.left ?? x)-w-12;
  const east=Math.max(x,rect?.right ?? x)+12;
  const north=Math.min(y,rect?.top ?? y)-h-12;
  const south=Math.max(y,rect?.bottom ?? y)+12;
  const leftGap=west>=6 ? x-west-w : Infinity;
  const rightGap=east<=right ? east-x : Infinity;
  const topGap=north>=6 ? y-north-h : Infinity;
  const bottomGap=south<=bottom ? south-y : Infinity;
  const nearest=Math.min(leftGap,rightGap,topGap,bottomGap);
  if (nearest===Infinity) top=y+14<=bottom ? y+14 : Math.max(6,y-h-14);
  else if (nearest===bottomGap) top=south;
  else if (nearest===topGap) top=north;
  else left=nearest===rightGap ? east : west;
  clue.style.transform=`translate3d(${Math.round(left)}px,${Math.round(top)}px,0)`;
}

export function bindDrag<T>(root:HTMLElement,interaction:Interaction<T>) {
  const ignore=interaction.ignore ?? 'input,textarea,select,a,form,[contenteditable],button:not([data-open])';
  root.addEventListener('pointerdown',down=>{
    if (!down.isPrimary || down.pointerType==='touch' || down.button!==0 || down.defaultPrevented) return;
    const node=down.target as Element;
    const source=node.closest<HTMLElement>(interaction.source);
    if (!source || !root.contains(source) || (ignore && node.closest(ignore))) return;
    const pointer=down.pointerId;
    const controller=new AbortController();
    const opts={capture:true,signal:controller.signal};
    const viewport=root.closest<HTMLElement>('.work-pane')!;
    const pan=interaction.pan ? root.querySelector<HTMLElement>(interaction.pan) : null;
    let ghost:HTMLElement | undefined;
    let last:Landing<T>|undefined;
    let frame=0;
    let geometry:ResizeObserver|undefined;
    let x=down.clientX,y=down.clientY;
    function start() {
      source!.setPointerCapture(pointer);
      ghost=document.createElement('div');
      ghost.popover='manual';
      ghost.className='drag-clue';
      ghost.setAttribute('aria-hidden','true');
      const title=document.createElement('strong');
      title.textContent=interaction.label(source!);
      ghost.append(title,document.createElement('span'));
      document.body.append(ghost);
      ghost.showPopover();
      source!.dataset.dragging='';
      document.body.classList.add('moving-item');
      swallowDropClick();
      // Rotation, filter wrapping or a resized pane can put a different
      // target under a stationary pointer. Never commit an unseen landing.
      const width=viewport.clientWidth, height=viewport.clientHeight;
      geometry=new ResizeObserver(()=>{
        if (viewport.clientWidth!==width || viewport.clientHeight!==height) finish();
      });
      geometry.observe(viewport);
      window.addEventListener('resize',finish,{signal:controller.signal});
      // Wheel, trackpad and edge scrolling all change the landing even if
      // pointer capture keeps the cursor at exactly the same coordinates.
      viewport.addEventListener('scroll',()=>{
        cancelAnimationFrame(frame);
        draw();
      },opts);
    }
    function hover() {
      const hit=document.elementFromPoint(x,y);
      return hit && root.contains(hit) ? interaction.locate(source!,hit,x,y) : undefined;
    }
    function paint(next:Landing<T>|undefined) {
      const previous=last;
      last=next;
      if (previous?.target===next?.target &&
          (previous?.value===undefined)===(next?.value===undefined)) return;
      if (previous && previous.target!==next?.target) delete previous.target.dataset.dropZone;
      if (!next) return;
      const tone=next.value===undefined?'no':'ok';
      if (next.target.dataset.dropZone!==tone) next.target.dataset.dropZone=tone;
    }
    function draw() {
      if (!source!.isConnected) return finish();
      const next=hover();
      paint(next);
      const hint=next?.label || 'Release to cancel';
      const caption=ghost!.lastElementChild!;
      if (caption.textContent!==hint) caption.textContent=hint;
      ghost!.classList.toggle('not-allowed',next?.value===undefined);
      placeClue(ghost!,x,y,next);
      const r=viewport.getBoundingClientRect();
      if (x<r.left || x>r.right || y<r.top || y>r.bottom) return;
      const dy=velocity(y,r.top,r.bottom);
      const box=pan?.getBoundingClientRect();
      const dx=box && y>=box.top && y<=box.bottom ? velocity(x,Math.max(box.left,r.left),Math.min(box.right,r.right)) : 0;
      if (dy || dx) frame=requestAnimationFrame(()=>{
        if (dy) viewport.scrollTop+=dy;
        if (dx && pan) pan.scrollLeft+=dx;
      });
    }
    function finish() {
      controller.abort();
      geometry?.disconnect();
      if (!ghost) return;
      cancelAnimationFrame(frame);
      paint(undefined);
      ghost.remove();
      document.body.classList.remove('moving-item');
      delete source!.dataset.dragging;
      if (source!.hasPointerCapture(pointer)) source!.releasePointerCapture(pointer);
    }
    window.addEventListener('pointermove',event=>{
      if (event.pointerId!==pointer) return;
      x=event.clientX;y=event.clientY;
      if (!ghost) {
        if (Math.hypot(x-down.clientX,y-down.clientY)<3) return;
        if (!source.isConnected) return finish();
        start();
      }
      event.preventDefault();
      cancelAnimationFrame(frame);
      draw();
    },opts);
    window.addEventListener('pointerup',event=>{
      if (event.pointerId!==pointer) return;
      x=event.clientX;y=event.clientY;
      const next=ghost && hover();
      const shown=last;
      finish();
      if (next?.value!==undefined && shown?.value!==undefined && next.target===shown.target && next.label===shown.label) interaction.drop(source,next.value);
    },opts);
    window.addEventListener('pointercancel',event=>{if(event.pointerId===pointer) finish();},opts);
    source.addEventListener('lostpointercapture',event=>{if(event.pointerId===pointer) finish();},opts);
    window.addEventListener('blur',finish,{signal:controller.signal});
    window.addEventListener('keydown',event=>{
      if (event.key!=='Escape') return;
      event.stopImmediatePropagation();event.preventDefault();finish();
    },opts);
  });
}
