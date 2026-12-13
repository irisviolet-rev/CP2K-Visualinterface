(() => {
  'use strict';
  const vec = a => [a.x,a.y,a.z];
  const point = (el,[x,y,z]) => ({el,x,y,z});
  const add = (a,b) => a.map((v,i)=>v+b[i]);
  const sub = (a,b) => a.map((v,i)=>v-b[i]);
  const mul = (a,s) => a.map(v=>v*s);
  const dot = (a,b) => a[0]*b[0]+a[1]*b[1]+a[2]*b[2];
  const cross = ([x,y,z],[a,b,c]) => [y*c-z*b,z*a-x*c,x*b-y*a];
  const len = a => Math.hypot(...a);
  const volume = ([a,b,c]) => dot(a,cross(b,c));
  const cart = ([u,v,w],[a,b,c]) => add(add(mul(a,u),mul(b,v)),mul(c,w));
  const frac = (p,[a,b,c]) => mul([dot(p,cross(b,c)),dot(p,cross(c,a)),dot(p,cross(a,b))],1/dot(a,cross(b,c)));
  const diag = (x,y=x,z=x)=>[[x,0,0],[0,y,0],[0,0,z]];
  // For a skew lattice, rounding fractional components is only an upper bound.
  // Project that radius onto the dual basis to bound the exact image search.
  function nearestImage(delta,cell) {
    const [a,b,c]=cell,vol=volume(cell);
    if(!(Math.abs(vol)>1e-9))return null;
    const dual=[cross(b,c),cross(c,a),cross(a,b)].map(v=>mul(v,1/vol));
    const f=dual.map(v=>dot(v,delta)),base=f.map(Math.round);
    let shift=base,distance=len(sub(delta,cart(base,cell)));
    const ranges=dual.map((v,i)=>{
      const reach=distance*len(v)+1e-10;
      return [Math.ceil(f[i]-reach),Math.floor(f[i]+reach)];
    });
    if(!ranges.flat().every(Number.isSafeInteger)||ranges.reduce((n,[l,r])=>n*(r-l+1),1)>100000)return null;
    const [[i0,i1],[j0,j1],[k0,k1]]=ranges;
    for(let i=i0;i<=i1;i++)for(let j=j0;j<=j1;j++)for(let k=k0;k<=k1;k++){
      const candidate=[i,j,k],d=len(sub(delta,cart(candidate,cell)));
      if(d<distance){distance=d;shift=candidate;}
    }
    return {distance,shift};
  }
  function bounds(points) {
    const min=[Infinity,Infinity,Infinity],max=mul(min,-1);
    for (const p of points) for(let k=0;k<3;k++) {
      if(p[k]<min[k]) min[k]=p[k];
      if(p[k]>max[k]) max[k]=p[k];
    }
    return {size:sub(max,min),center:mul(add(max,min),0.5)};
  }
  function box(model,margin=7) {
    const {size,center}=bounds(model.atoms.map(vec));
    const side=Math.ceil(Math.max(...size)+2*margin);
    const shift=sub([side/2,side/2,side/2],center);
    return {...model, atoms:model.atoms.map(a=>point(a.el,add(vec(a),shift))),cell:diag(side)};
  }
  function expand(model, n, fixed=[]) {
    if(!n.every(i=>Number.isInteger(i)&&i>=1&&i<=20)) throw Error('每个方向的重复次数应为 1 至 20 的整数。');
    if(n[0]*n[1]*n[2]*model.atoms.length>10000) throw Error('扩胞后超过 10,000 个原子，请降低重复次数。');
    const atoms=[],locks=[];
    for(let i=0;i<n[0];i++) for(let j=0;j<n[1];j++) for(let k=0;k<n[2];k++) {
      const shift=cart([i,j,k],model.cell);
      for(const id of fixed) locks.push(atoms.length+id);
      for(const a of model.atoms) atoms.push(point(a.el,add(vec(a),shift)));
    }
    return {...model,cell:model.cell.map((v,k)=>mul(v,n[k])),atoms,fixed:locks};
  }

  // Idealized examples use explicit coordinates, with no implicit symmetry.
  function sample(which) {
    const basic={fixed:[],warnings:[],format:'示例'};
    if(which==='water') return {...basic,name:'H2O',atoms:[
      point('O',[0,0,0]),point('H',[0.7572,0.586,0]),point('H',[-0.7572,0.586,0])
    ],cell:null};
    if(which==='benzene'){
      const atoms=[];
      for(const [el,r] of [['C',1.397],['H',2.487]]) for(let k=0;k<6;k++){
        const a=k*Math.PI/3;
        atoms.push(point(el,[r*Math.cos(a),r*Math.sin(a),0]));
      }
      return {...basic,name:'C6H6',atoms,cell:null};
    }
    if(which==='silicon') {
      const cell=diag(5.43), atoms=[];
      for(const p of [[0,0,0],[0,.5,.5],[.5,0,.5],[.5,.5,0]]) for(const d of [.125,.375])
        atoms.push(point('Si',cart(add(p,[d,d,d]),cell)));
      return expand({...basic,name:'Si_diamond',atoms,cell},[2,2,2]);
    }
    // Rutile, P42/mnm. Origin translated by 1/4 along each vector.
    const u=.305, cell=diag(4.59,4.59,2.96);
    const atoms=[[0,0,0],[.5,.5,.5],[u,u,0],[-u,-u,0],[.5+u,.5-u,.5],[.5-u,.5+u,.5]]
      .map((p,i)=>point(i<2?'Ti':'O',cart(p.map(v=>(v+1.25)%1),cell)));
    return expand({...basic,name:'TiO2_rutile',atoms,cell},[2,2,2]);
  }

  // Approximate visual radii in angstroms; never used to build CP2K topology.
  const radii={H:.31,He:.28,Li:1.28,Be:.96,B:.84,C:.76,N:.71,O:.66,F:.57,Ne:.58,Na:1.66,
    Mg:1.41,Al:1.21,Si:1.11,P:1.07,S:1.05,Cl:1.02,Ar:1.06,K:2.03,Ca:1.76,Sc:1.7,Ti:1.58,
    V:1.53,Cr:1.39,Mn:1.39,Fe:1.32,Co:1.26,Ni:1.24,Cu:1.32,Zn:1.22,Ga:1.22,Ge:1.2,As:1.19,
    Se:1.2,Br:1.2,Rb:2.2,Sr:1.95,Y:1.9,Zr:1.75,Nb:1.64,Mo:1.54,Ru:1.46,Rh:1.42,Pd:1.39,
    Ag:1.45,Cd:1.44,In:1.42,Sn:1.39,Sb:1.39,Te:1.38,I:1.39,Cs:2.44,Ba:2.15,La:2.07,
    Ce:2.04,Hf:1.75,Ta:1.7,W:1.62,Pt:1.36,Au:1.36,Hg:1.32,Pb:1.46,U:1.96};
  const radius = el => radii[el] || 1.5;
  const colors={H:'#e9effb',C:'#485771',N:'#3e69ec',O:'#f04b43',B:'#ff977e',F:'#3ec982',Al:'#9385d8',
    Si:'#cf9b62',S:'#f1c133',P:'#fd883d',Cl:'#5cca50',Na:'#9673ee',K:'#a263cb',Li:'#c282de',Mg:'#78c870',
    Ca:'#89c778',Ti:'#4979df',Zr:'#398bd1',Fe:'#c97143',Zn:'#7492a5',Br:'#ad4933',I:'#9452bc',
    Cu:'#d77943',Au:'#e3b333',Ag:'#bdc6d5',Pt:'#93a6b8',Co:'#4a8fc8',Ni:'#52b18b',Mn:'#cc73a4'};
  const color = el=>colors[el]||['#67acc3','#7c69bd','#e49042','#198e97','#c7599a','#647fa1'][
    (el.charCodeAt(0)+(el.charCodeAt(1)||0))%6];

  // Spatial hash over the displayed atoms. No invisible periodic replicas.
  function bonds(atoms) {
    const pairs=[], bins=new Map(), step=5.4;
    const oxide = atoms.some(a=>a.el==='O');
    const cations = new Set(['Al','Ti','Zr','Hf','Mg','Ca','Sr','Ba','Na','K','Li']);
    let visits=0;
    for(const [i,a] of atoms.entries()) {
      const [x,y,z]=vec(a).map(v=>Math.floor(v/step));
      for(let dx=-1;dx<=1;dx++) for(let dy=-1;dy<=1;dy++) for(let dz=-1;dz<=1;dz++){
        const bucket=bins.get([x+dx,y+dy,z+dz].join());
        if(!bucket) continue;
        for(const j of bucket){
          if(++visits>2500000 || pairs.length>60000) return [];
          const b=atoms[j], d2=(a.x-b.x)**2+(a.y-b.y)**2+(a.z-b.z)**2;
          if(oxide && cations.has(a.el) && cations.has(b.el)) continue;
          if(d2>.04 && d2<((radius(a.el)+radius(b.el))*1.10)**2) pairs.push([j,i]);
        }
      }
      const k=[x,y,z].join();
      if(!bins.has(k)) bins.set(k,[]);
      bins.get(k).push(i);
    }
    return pairs;
  }
  globalThis.Geo={vec,point,add,sub,mul,dot,cross,len,volume,cart,frac,diag,bounds,box,expand,sample,radius,color,bonds,nearestImage};
})();
