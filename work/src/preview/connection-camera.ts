import {arrangeGraph, type Arrangement, type Projection} from './connection-graph.ts';

type Point={x:number;y:number};
export type Camera=Point & {scale:number;vertical:boolean;compact:boolean};
const readableScale=.9;

// Keep the world point at the viewport center, not a pixel offset from the
// left edge. Docking the inspector or changing the rail won't move that point.
export function mountCamera(root:HTMLElement,projection:Projection,subject:string,visit:{camera?:Camera},drawWires:(scene:Arrangement)=>string) {
  const view=root.querySelector<HTMLElement>('[data-conn-viewport]')!;
  const world=view.querySelector<HTMLElement>('.conn-world')!;
  const svg=world.querySelector('svg')!;
  const percent=root.querySelector<HTMLElement>('[data-conn-percent]')!;
  const buttons=new Map([...world.querySelectorAll<HTMLButtonElement>('[data-conn-node]')].map(b=>[b.dataset.connNode!,b]));
  let scene:Arrangement,regular:Arrangement|undefined,compact:Arrangement|undefined;
  let width=0,height=0,x=0,y=0,scale=1;
  function paint(save=true) {
    // Keep at least half a node of the drawing within reach.
    const left=(scene.nodeWidth-width/scale)/2,top=(scene.nodeHeight-height/scale)/2;
    x=Math.min(scene.width-left,Math.max(left,x));
    y=Math.min(scene.height-top,Math.max(top,y));
    const dx=width/2-x*scale,dy=height/2-y*scale;
    world.style.transform=`translate(${dx}px,${dy}px) scale(${scale})`;
    view.style.backgroundPosition=`${dx}px ${dy}px`;
    const zoomPercent=Math.round(scale*100);
    const label=zoomPercent+'%';
    if (percent.textContent!==label) {
      percent.textContent=label;
      // An explicit Fit still shows the whole graph. At overview scales
      // spend the card on the title, then just the status at map scale.
      world.dataset.detail=zoomPercent>=readableScale*100?'full':zoomPercent>=45?'title':'status';
      if (world.dataset.detail==='title') world.style.setProperty('--overview-type',`${14/scale}px`);
    }
    if (save) visit.camera={x,y,scale,vertical:scene.vertical,compact:scene.compact};
  }
  function reveal(id:string) {
    const p=scene.nodes.get(id)!;
    const right=Math.max(0,((width-32)/scale-scene.nodeWidth)/2);
    const bottom=Math.max(0,((height-32)/scale-scene.nodeHeight)/2);
    x=Math.max(p.x-right,Math.min(p.x+right,x));
    y=Math.max(p.y-bottom,Math.min(p.y+bottom,y));
  }
  function fitScale(layout:Arrangement) {
    return Math.max(.01,Math.min(1.1,(width-44)/layout.width,(height-44)/layout.height));
  }
  function fit(auto:boolean) {
    x=scene.width/2;y=scene.height/2;
    scale=fitScale(scene);
    if (auto) {
      // Fit small phone neighborhoods without shrinking large networks into dots.
      if (!scene.vertical || scale<.55) scale=Math.max(readableScale,scale);
      reveal(subject);
    }
    paint(!auto);
  }
  function resize() {
    width=view.clientWidth;height=view.clientHeight;
    if (!width || !height) return;
    const vertical=width<540;
    if (!regular || regular.vertical!==vertical) {
      regular=arrangeGraph(projection,vertical);
      compact=undefined;
    }
    const next=fitScale(regular)>=readableScale ? regular : (compact ??= arrangeGraph(projection,vertical,true));
    if (scene!==next) {
      scene=next;
      const {nodeWidth,nodeHeight}=scene;
      world.style.setProperty('--node-w',`${nodeWidth}px`);
      world.style.setProperty('--node-h',`${nodeHeight}px`);
      world.classList.toggle('is-compact',scene.compact);
      svg.setAttribute('width',String(scene.width));svg.setAttribute('height',String(scene.height));
      svg.innerHTML=drawWires(scene);
      for (const [id,p] of scene.nodes) {
        const style=buttons.get(id)!.style;
        style.left=`${p.x-nodeWidth/2}px`;
        style.top=`${p.y-nodeHeight/2}px`;
      }
    }
    const saved=visit.camera;
    if (!saved || saved.vertical!==vertical || saved.compact!==scene.compact) {
      visit.camera=undefined;
      fit(true);
    } else {
      ({x,y,scale}=saved);
      paint();
    }
  }
  // The page may be inserted before its surrounding workspace is laid out.
  // Observe the actual viewport (including responsive panel changes).
  const observer=new ResizeObserver(()=>{
    if (!view.isConnected) observer.disconnect();
    else if (view.clientWidth!==width || view.clientHeight!==height) resize();
  });
  observer.observe(view);
  resize();

  function zoom(factor:number,dx=0,dy=0) {
    const next=Math.min(2.5,Math.max(Math.min(.25,scale),scale*factor));
    x+=dx*(1/scale-1/next);y+=dy*(1/scale-1/next);
    scale=next;
    paint();
  }
  function action(name:string) {
    if (name==='fit') fit(false);
    else if (name==='center') {
      ({x,y}=scene.nodes.get(subject)!);
      scale=1;
      paint();
    } else zoom(name==='in'?1.2:1/1.2);
  }
  for (const button of root.querySelectorAll<HTMLButtonElement>('[data-conn-camera]')) button.onclick=()=>action(button.dataset.connCamera!);
  view.addEventListener('wheel',event=>{
    const unit=event.deltaMode===1?16:1;
    if (!event.ctrlKey && (event.shiftKey || Math.abs(event.deltaX)>Math.abs(event.deltaY))) {
      event.preventDefault();
      x+=(event.deltaX || event.deltaY)*unit/scale;
      paint();
      return;
    }
    // In a stacked layout leave ordinary scrolling to the surrounding page.
    const canvas=view.closest('#canvas');
    if (!event.ctrlKey && canvas && canvas.scrollHeight>canvas.clientHeight+1) return;
    event.preventDefault();
    const rect=view.getBoundingClientRect();
    const delta=event.deltaY*unit;
    const speed=event.ctrlKey ? .01 : .002;
    zoom(Math.exp(-Math.max(-.32,Math.min(.32,delta*speed))),event.clientX-rect.left-width/2,event.clientY-rect.top-height/2);
  },{passive:false});

  const pointers=new Map<number,Point>();
  let dragged=false;
  view.onpointerdown=event=>{
    if (event.button!==0) return;
    if (!pointers.size) dragged=false;
    pointers.set(event.pointerId,{x:event.clientX,y:event.clientY});
    (event.target as Element).setPointerCapture(event.pointerId);
  };
  view.onpointermove=event=>{
    const old=pointers.get(event.pointerId);
    if (!old) return;
    const dx=event.clientX-old.x,dy=event.clientY-old.y;
    if (!dragged && Math.hypot(dx,dy)<4) return;
    dragged=true;
    view.classList.add('is-panning');
    const other=pointers.size===2 && [...pointers.values()].find(p=>p!==old);
    if (other) {
      const rect=view.getBoundingClientRect();
      const before=Math.max(1,Math.hypot(old.x-other.x,old.y-other.y));
      const after=Math.hypot(event.clientX-other.x,event.clientY-other.y);
      x-=dx/2/scale;y-=dy/2/scale;
      zoom(after/before,(event.clientX+other.x-width)/2-rect.left,(event.clientY+other.y-height)/2-rect.top);
    } else {
      x-=dx/scale;y-=dy/scale;
      paint();
    }
    old.x=event.clientX;old.y=event.clientY;
  };
  view.onlostpointercapture=event=>{
    pointers.delete(event.pointerId);
    if (!pointers.size) view.classList.remove('is-panning');
  };
  view.addEventListener('click',event=>{
    if (dragged && event.detail) {event.preventDefault();event.stopPropagation();}
  },true);
  view.addEventListener('focusin',event=>{
    const id=(event.target as HTMLElement).dataset.connNode;
    if (!scene || !id || pointers.size) return;
    reveal(id);paint();
  });
  view.onkeydown=event=>{
    if (event.ctrlKey || event.metaKey || event.altKey || event.isComposing) return;
    const key=event.key;
    if (key==='+' || key==='=') action('in');
    else if (key==='-') action('out');
    else if (key==='0') action('fit');
    else if (key==='Home') action('center');
    else if (key.startsWith('Arrow')) {
      const dx=key==='ArrowRight'?1:key==='ArrowLeft'?-1:0;
      const dy=key==='ArrowDown'?1:key==='ArrowUp'?-1:0;
      const id=(event.target as HTMLElement).dataset.connNode;
      if (!id || event.shiftKey) {
        x+=dx*80/scale;y+=dy*80/scale;
        paint();
      } else {
        const from=scene.nodes.get(id)!;
        let best=Infinity,nearest='';
        for (const [target,p] of scene.nodes) {
          const rx=p.x-from.x,ry=p.y-from.y;
          const forward=rx*dx+ry*dy;
          const cost=forward+Math.abs(rx*dy-ry*dx)*2;
          if (forward>0 && cost<best) {nearest=target;best=cost;}
        }
        if (nearest) buttons.get(nearest)!.focus();
      }
    } else return;
    event.preventDefault();
  };
}
