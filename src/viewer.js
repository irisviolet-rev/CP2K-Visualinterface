/* Orthographic 3D ball/cylinder rasterizer with a per-pixel depth buffer.
   Works locally, including machines without hardware WebGL. */
(() => {
  'use strict';
  const {vec,add,sub,mul,dot,len,cart,color,radius,bounds}=Geo;
  const rotx=([x,y,z],a)=>[x,y*Math.cos(a)-z*Math.sin(a),z*Math.cos(a)+y*Math.sin(a)];
  const roty=([x,y,z],a)=>[x*Math.cos(a)+z*Math.sin(a),y,z*Math.cos(a)-x*Math.sin(a)];
  const rgb=hex=>[1,3,5].map(i=>parseInt(hex.slice(i,i+2),16));
  const metal=[180,189,209];

  class Viewer {
    constructor(canvas,callbacks){
      this.canvas=canvas;
      this.ctx=canvas.getContext('2d');
      this.callbacks=callbacks;
      this.selection=new Set();
      this.locks=new Set();
      this.mode='rotate';
      this.style='ball';
      this.showCell=true;
      this.labels=false;
      this.axes=true;
      this.origin=[0,0,0];
      this.frame=0;
      this.sizeObserver=new ResizeObserver(()=>this.draw());
      this.sizeObserver.observe(canvas);
      this.bind();
    }
    setModel(m,reset=true){
      this.m=m;
      this.coords=m.atoms.map(vec);
      this.edges=Geo.bonds(m.atoms);
      this.corners=Array.from({length:8},(_,i)=>cart([i&1,(i>>1)&1,(i>>2)&1],m.cell));
      this.pigments=m.atoms.map(a=>rgb(color(a.el)));
      if(reset) this.home();
      else this.draw();
    }
    home(view='iso'){
      const angle=.45, tilt=.48, s=Math.sin(angle),c=Math.cos(angle);
      this.basis={
        iso:[[c,-s*Math.sin(tilt),s*Math.cos(tilt)],[s,c*Math.sin(tilt),-c*Math.cos(tilt)],[0,-Math.cos(tilt),-Math.sin(tilt)]],
        x:[[0,0,1],[1,0,0],[0,-1,0]],
        y:[[1,0,0],[0,0,-1],[0,-1,0]],
        z:[[1,0,0],[0,-1,0],[0,0,1]]
      }[view];
      this.fit();
    }
    fit(){
      this.pan=[0,0];
      this.zoom=1;
      this.frameFactor=0;
      this.draw();
    }
    zoomBy(k){
      this.zoom=Math.max(.12,Math.min(9,this.zoom*k));
      this.draw();
    }
    setMode(mode) {
      this.mode=mode;
      this.canvas.dataset.mode=mode;
    }
    nearest(x,y) {
      let found=-1, depth=-Infinity;
      for(const [i,p] of (this.projected||[]).entries()){
        const d2=(p.x-x)**2+(p.y-y)**2, r=Math.max(p.r,4);
        if(d2<=r*r){
          const z=p.z+Math.sqrt(r*r-d2);
          if(z>depth){found=i;depth=z;}
        }
      }
      return found;
    }
    bind(){
      const c=this.canvas;
      let drag=null;
      c.addEventListener('contextmenu',e=>e.preventDefault());
      c.addEventListener('wheel',e=>{
        e.preventDefault();
        this.zoomBy(Math.exp(-Math.max(-300,Math.min(300,e.deltaY))*.00135));
      },{passive:false});
      c.addEventListener('pointerdown',e=>{
        if(drag)return;
        c.setPointerCapture(e.pointerId);
        drag={id:e.pointerId,x:e.clientX,y:e.clientY,moved:false,pan:e.button!==0||this.mode==='pan'||e.altKey};
        this.callbacks.hover(-1);
      });
      c.addEventListener('pointermove',e=>{
        if(!drag) {
          const idx=this.nearest(e.offsetX,e.offsetY);
          c.classList.toggle('hit',idx>=0);
          this.callbacks.hover(idx,e.offsetX,e.offsetY);
          return;
        }
        if(drag.id!==e.pointerId)return;
        const dx=e.clientX-drag.x,dy=e.clientY-drag.y;
        if(!drag.moved&&dx*dx+dy*dy<9)return;
        drag.x=e.clientX;drag.y=e.clientY;drag.moved=true;
        if(drag.pan) this.pan=[this.pan[0]+dx,this.pan[1]+dy];
        else this.basis=this.basis.map(v=>rotx(roty(v,dx*.009),-dy*.009));
        this.draw(true);
      });
      c.addEventListener('pointerleave',()=>this.callbacks.hover(-1));
      c.addEventListener('lostpointercapture',()=>{drag=null;this.draw()});
      c.addEventListener('pointerup',e=>{
        if(!drag||drag.id!==e.pointerId)return;
        if(!drag.moved&&!drag.pan) this.callbacks.pick(this.nearest(e.offsetX,e.offsetY),e.shiftKey||e.ctrlKey||e.metaKey);
        drag=null;
        this.draw();
      });
    }
    draw(moving=false) {
      this.fast=moving;
      if(this.frame)return;
      this.frame=requestAnimationFrame(()=>{this.frame=0;this.paint()});
    }
    paint(){
      const c=this.canvas,w=c.clientWidth,h=c.clientHeight;
      if(!this.m||!w||!h)return;
      const ratio=this.fast ? Math.min(1,850/Math.max(w,h)) : Math.min(2.5,Math.max(2,devicePixelRatio),2600/Math.max(w,h));
      const W=Math.ceil(w*ratio),H=Math.ceil(h*ratio),ctx=this.ctx;
      if(c.width!==W||c.height!==H){
        c.width=W;c.height=H;
        this.depth=new Float32Array(W*H);
        this.buffer=ctx.createImageData(W,H);
        this.pixels=new Uint32Array(this.buffer.data.buffer);
        this.layer=document.createElement('canvas');
        this.layer.width=W;this.layer.height=H;
      }
      if(!this.frameFactor || this.lastSize!==w+','+h) {
        this.lastSize=w+','+h;
        const positions=this.showCell?this.coords.concat(this.corners):this.coords;
        const cloud=positions.map(p=>cart(p,this.basis));
        const {size,center}=bounds(cloud);
        this.origin=this.basis.map(v=>dot(v,center));
        const margin=this.showCell?.35:1.35;
        this.frameFactor=Math.min(Math.max(70,w-64)/(size[0]+margin),Math.max(70,h-164)/(size[1]+margin),Math.min(w,h)/3.6);
      }
      const scale=this.zoom*this.frameFactor;
      const screen=p=>{
        const [x,y,z]=cart(sub(p,this.origin),this.basis);
        return {x:w/2+this.pan[0]+x*scale,y:h/2+this.pan[1]+y*scale-3,z:z*scale};
      };
      const items=this.projected=this.coords.map((p,i)=>{
        const rad=radius(this.m.atoms[i].el);
        const r=(this.style==='space'?.74+rad*.6:this.style==='stick'?.145:.235+rad*.265)*scale;
        return {...screen(p),r:Math.max(1,r)};
      });
      const points=items.map(p=>({x:p.x*ratio,y:p.y*ratio,z:p.z*ratio,r:p.r*ratio}));
      ctx.setTransform(ratio,0,0,ratio,0,0);
      ctx.clearRect(0,0,w,h);
      if(this.showCell) this.cell(ctx,this.corners.map(screen));
      this.depth.fill(-Infinity);
      this.pixels.fill(0);
      const bondR=Math.max(.96,(this.style==='stick'?.116:.113)*scale*ratio);
      if(this.style!=='space') for(const [a,b] of this.edges) this.rod(points[a],points[b],bondR,W,H);
      points.forEach((p,i)=>this.sphere(p,this.pigments[i],W,H));
      this.layer.getContext('2d').putImageData(this.buffer,0,0);
      ctx.save();ctx.resetTransform();ctx.drawImage(this.layer,0,0);ctx.restore();
      ctx.textAlign='center';ctx.textBaseline='middle';
      for(const [i,p] of items.entries()){
        const selected=this.selection.has(i),fixed=this.locks.has(i);
        if(selected||fixed){
          ctx.beginPath();
          ctx.arc(p.x,p.y,p.r+(selected?4:2),0,2*Math.PI);
          ctx.strokeStyle=selected?'#683deb':'#ed961a';ctx.lineWidth=2;
          if(!selected)ctx.setLineDash([3,3]);
          ctx.stroke();ctx.setLineDash([]);
        }
        if(this.labels||selected) {
          ctx.font='bold 12px Segoe UI, sans-serif';
          const t=this.m.atoms[i].el+(i+1);
          ctx.strokeStyle='#24304ab0';ctx.lineWidth=2.5;
          ctx.strokeText(t,p.x,p.y+1);ctx.fillStyle='#fff';ctx.fillText(t,p.x,p.y+1);
        }
      }
      if(this.mode==='measure'&&this.selection.size===2) this.ruler(ctx,items);
      if(this.axes&&w>460)this.gizmo(ctx,55,h-58);
      this.callbacks.zoom(Math.round(this.zoom*100));
    }
    cell(ctx,corners){
      const back=corners.reduce((n,p,i)=>p.z<corners[n].z?i:n,0);
      ctx.lineWidth=1.15;
      for(let i=0;i<8;i++)for(let bit=1;bit<=4;bit*=2) if(!(i&bit)){
        const a=corners[i],b=corners[i|bit], hidden=i===back||(i|bit)===back;
        ctx.beginPath();ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);
        ctx.strokeStyle=hidden?'#98a6c3':'#8491ac';
        ctx.setLineDash(hidden?[5,4]:[]);ctx.stroke();
      }
      ctx.setLineDash([]);
    }
    sphere(p,pigment,w,h) {
      const {x,y,z,r}=p,rr=r*r;
      const top=Math.max(0,Math.ceil(y-r)),bottom=Math.min(h-1,Math.floor(y+r));
      for(let j=top;j<=bottom;j++){
        const dy=j-y, span=Math.sqrt(rr-dy*dy);
        const start=Math.max(0,Math.ceil(x-span)),end=Math.min(w-1,Math.floor(x+span));
        for(let i=start;i<=end;i++){
          const dx=i-x,dz=Math.sqrt(Math.max(0,rr-dy*dy-dx*dx)),id=j*w+i;
          if(z+dz<=this.depth[id])continue;
          this.depth[id]=z+dz;
          this.shade(id,pigment,dx/r,dy/r,dz/r,1);
        }
      }
    }
    // Orthographic ray/cylinder intersection in the bond's projected frame.
    rod(a,b,r,w,h){
      const dx=b.x-a.x,dy=b.y-a.y,dz=b.z-a.z,span=Math.hypot(dx,dy);
      if(span<.1)return;
      const length=Math.hypot(span,dz),u=dx/span,v=dy/span,s=span/length,t=dz/length;
      const x0=Math.max(0,Math.floor(Math.min(a.x,b.x)-r)),x1=Math.min(w-1,Math.ceil(Math.max(a.x,b.x)+r));
      const y0=Math.max(0,Math.floor(Math.min(a.y,b.y)-r)),y1=Math.min(h-1,Math.ceil(Math.max(a.y,b.y)+r));
      for(let j=y0;j<=y1;j++) for(let i=x0;i<=x1;i++){
        const x=i-a.x,y=j-a.y,across=(y*u-x*v)/r;
        if(Math.abs(across)>1)continue;
        const up=Math.sqrt(1-across*across),along=(x*u+y*v+up*r*t)/s;
        if(along<0||along>length)continue;
        const z=a.z+along*t+up*r*s,id=j*w+i;
        if(z<=this.depth[id])continue;
        this.depth[id]=z;
        const contact=Math.min(along-a.r,length-along-b.r);
        this.shade(id,metal,-across*v-up*t*u,across*u-up*t*v,up*s,.70+.30*Math.min(1,Math.max(0,contact/(2.4*r))));
      }
    }
    shade(id,col,x,y,z,occlusion){
      const diffuse=Math.max(0,-x*.44-y*.67+z*.596);
      const hg=Math.max(0,-x*.256-y*.389+z*.885);
      const hg2=hg*hg,hg4=hg2*hg2,hg8=hg4*hg4,hg16=hg8*hg8;
      const rim=(1-z)*(1-z);
      const k=(.49+.59*diffuse+.12*z-.09*y+.21*rim)*occlusion;
      const shine=(108*hg16*hg16*hg16+35*hg8+19*rim+8*Math.max(0,x))*occlusion;
      const p=this.buffer.data,j=id*4;
      p[j]=col[0]*k+shine;p[j+1]=col[1]*k+shine;p[j+2]=col[2]*k+shine+5;p[j+3]=255;
    }
    ruler(ctx,items){
      const [i,j]=this.selection,a=items[i],b=items[j];
      const midX=(a.x+b.x)/2,midY=(a.y+b.y)/2;
      const d=len(sub(this.coords[i],this.coords[j])).toFixed(3)+' Å';
      ctx.strokeStyle='#602add';ctx.lineWidth=2;ctx.setLineDash([4,2]);ctx.beginPath();
      ctx.moveTo(a.x,a.y);ctx.lineTo(b.x,b.y);ctx.stroke();ctx.setLineDash([]);
      ctx.font='600 12px Segoe UI';ctx.fillStyle='#5223c0';
      ctx.beginPath();ctx.roundRect(midX-39,midY-12,78,24,6);ctx.fill();
      ctx.fillStyle='white';ctx.fillText(d,midX,midY);
    }
    gizmo(ctx,x,y){
      const axes=this.basis.map((v,i)=>({v,i})).sort((a,b)=>a.v[2]-b.v[2]);
      ctx.font='bold 11px Segoe UI';
      for(const {v:[dx,dy],i} of axes) {
        if(Math.hypot(dx,dy)<.1)continue;
        const xx=x+dx*29,yy=y+dy*29;
        ctx.lineWidth=2;ctx.fillStyle=ctx.strokeStyle=['#e34b5a','#1b9b6d','#4373db'][i];
        ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(xx,yy);ctx.stroke();
        ctx.beginPath();ctx.arc(xx,yy,3.2,0,2*Math.PI);ctx.fill();
        ctx.fillText('XYZ'[i],xx+dx*12,yy+dy*12);
      }
      ctx.fillStyle='#71809a';ctx.beginPath();ctx.arc(x,y,3,0,2*Math.PI);ctx.fill();
    }
  }
  globalThis.Viewer=Viewer;
})();
