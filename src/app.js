(() => {
  'use strict';
  const $=id=>document.getElementById(id);
  const all=selector=>Array.from(document.querySelectorAll(selector));
  const esc=v=>String(v).replace(/[&<>"']/g,ch=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[ch]));
  const icon=name=>`<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${glyphs[name]}</svg>`;
  all('i[data-i]').forEach(el=>el.outerHTML=icon(el.dataset.i));
  const on=(id,fn)=>$(id).onclick=fn;
  const dot=el=>`<b class="dot" style="background:${Geo.color(el)}"></b>`;
  const choose=(group,k,v)=>all(group).forEach(b=>b.classList.toggle('current',b.dataset[k]===v));
  const fresh=()=>structuredClone(CPInput.defaults);
  const names={ENERGY:'单点能',ENERGY_FORCE:'能量与力',GEO_OPT:'几何优化',CELL_OPT:'晶胞优化',MD:'分子动力学'};
  const examples={rutile:'金红石 · TiO₂',silicon:'晶体硅 · Si',benzene:'苯 · C₆H₆',water:'水分子 · H₂O'};
  const safeName=name=>String(name).replace(/[^a-zA-Z0-9_.+-]+/g,'_').replace(/^[.+-]+/,'').slice(0,120).replace(/^_+$/,'')||'structure';
  let model,s,filename,result,tab='general',view='canvas',page=0,counts={},dirty=false;
  const history=[],future=[];
  const modal=$('modal'),menu=$('menu'),fields=$('fields'),code=$('code'),main=document.querySelector('main');
  const viewer=new Viewer($('scene'),{pick,hover,zoom:p=>$('zoom').textContent=p+'%'});
  let toastTimer;
  function toast(t) {
    clearTimeout(toastTimer);
    $('toast').textContent=t;$('toast').hidden=false;
    toastTimer=setTimeout(()=>$('toast').hidden=true,3300);
  }
  function dialog(title,body,confirm=null,action='确定',extra=''){
    if(menu.matches(':popover-open'))menu.hidePopover();
    modal.innerHTML=`<div class="row head"><h2>${esc(title)}</h2><div class="stretch"></div><button class="square" id="closeDialog" title="关闭">${icon('X')}</button></div>
      <div class="contents stack">${body}<div class="error" hidden role="alert"></div></div>
      <div class="row actions">${extra}<div class="stretch"></div>${confirm?'<button class="btn" id="cancel">取消</button>':''}<button class="btn primary" id="ok">${esc(action)}</button></div>`;
    on('closeDialog',()=>modal.close());
    if(confirm)on('cancel',()=>modal.close());
    on('ok',()=>{
      try{ if(confirm&&confirm()===false)return;modal.close(); }
      catch(err){const error=modal.querySelector('.error');error.textContent=err.message;error.hidden=false;error.scrollIntoView({block:'center'});}
    });
    if(!modal.open)modal.showModal();
    modal.scrollTop=0;
  }
  function pop(anchor,html,handler,align='right'){
    menu.innerHTML=html;
    menu.showPopover();
    const r=anchor.getBoundingClientRect(),w=menu.offsetWidth,h=menu.offsetHeight;
    menu.style.left=Math.max(8,Math.min(innerWidth-w-8,align==='left'?r.left:r.right-w))+'px';
    menu.style.top=Math.max(8,r.bottom+h+12>innerHeight?r.top-h-6:r.bottom+6)+'px';
    menu.onclick=e=>{
      const b=e.target.closest('[data-item]');if(!b)return;
      menu.hidePopover();handler(b.dataset.item);
    };
  }
  const item=(id,glyph,t)=>`<button data-item="${id}">${icon(glyph)}${esc(t)}</button>`;
  const paragraphs=(items,cls='')=>items.map(t=>`<p class="${cls}">${esc(t)}</p>`).join('');
  function issueList(){
    return `<div class="issues">${result.errors.length?'<h3 class="bad">请先修正以下问题</h3>':!result.warnings.length?'<h3 class="accent">基础参数检查通过</h3>':''}${paragraphs(result.errors,'bad')}${paragraphs(result.warnings,'warn')}</div>`;
  }
  function checks(allowDownload=false){
    const files=result.files.map(f=>`<div>${esc(f)}</div>`).join('');
    dialog('输入检查',issueList()+(files?`<div><h3>运行环境需要提供</h3><div class="prose">${files}</div></div>`:'')+
      `<p class="note">按 CP2K 2023.2 检查常用参数和基组匹配。请在计算环境确认数据文件路径，并对截断能、基组、k 点和 SCF 做收敛测试。</p>`,
      allowDownload?exportInput:null,allowDownload?'继续导出':'知道了');
  }
  function highlight(line){
    const [,indent,first,rest]=/^(\s*)(\S*)(.*)$/.exec(line);
    if(first.startsWith('&'))return indent+'<b class="seg">'+esc(first+(first==='&END'?rest:''))+'</b>'+(first==='&END'?'':esc(rest));
    const cls=/^\s*[+-]?\d/.test(rest)?'num':'val';
    return indent+'<span class="kw">'+esc(first)+'</span><span class="'+cls+'">'+esc(rest)+'</span>';
  }
  const keywords={
    project:'PROJECT',run:'RUN_TYPE',charge:'CHARGE',multiplicity:'MULTIPLICITY',uks:'UKS',
    cutoff:'CUTOFF',relCutoff:'REL_CUTOFF',eps:'EPS_SCF',maxScf:'MAX_SCF',scf:'&SCF',
    smear:'&DIAGONALIZATION',kmesh:'SCHEME',optimizer:'OPTIMIZER',maxIter:'MAX_ITER',pressure:'EXTERNAL_PRESSURE',
    ensemble:'ENSEMBLE',temperature:'TEMPERATURE',steps:'STEPS',timestep:'TIMESTEP',
    dataDir:'BASIS_SET_FILE_NAME',basis:'&KIND',d3:'&XC_FUNCTIONAL'
  };
  function preview(changed){
    result=CPInput.generate(model,s);
    result.warnings.unshift(...model.warnings);
    const {text,errors,warnings}=result;
    $('outname').textContent=(s.project||'structure')+'.inp';
    const lines=text?text.trimEnd().split('\n'):[];
    $('lines').textContent=lines.length+' 行';
    $('copy').disabled=$('jump').disabled=!text;
    $('download').setAttribute('aria-label',text?'导出 .inp':'查看导出前需要解决的问题');
    $('validation').className='row '+(errors.length?'bad':warnings.length?'warn':'');
    $('validation').innerHTML=(errors.length?icon('CircleX')+errors.length+' 项错误':warnings.length?icon('TriangleAlert')+warnings.length+' 项提醒':icon('CircleCheck')+'参数检查通过')+
      '<span>查看详情</span>'+icon('ChevronRight');
    const sy=code.scrollTop,sx=code.scrollLeft;
    code.innerHTML=text?'<pre>'+lines.map(l=>'<span class="line">'+highlight(l)+'</span>').join('')+'</pre>':issueList();
    code.scrollTop=text?sy:0;code.scrollLeft=text?sx:0;
    if(text&&keywords[changed]){
      const n=lines.findIndex(line=>line.trim().split(/\s+/,1)[0]===keywords[changed]);
      if(n>=0)jumpTo(n,true);
    }
  }
  function jumpTo(n,keepVisible=false){
    const target=code.querySelectorAll('.line')[n]; if(!target)return;
    const y=target.offsetTop-code.scrollTop;
    if(!keepVisible||y<2||y>code.clientHeight-42)code.scrollTop=Math.max(0,target.offsetTop-65);
    code.scrollLeft=0;target.classList.add('hl');
    setTimeout(()=>target.classList.remove('hl'),1500);
  }
  on('validation',()=>checks());
  on('jump',()=>{
    const links=result.text.split('\n').map((t,i)=>/^\s*&(GLOBAL|FORCE_EVAL|DFT|MGRID|POISSON|SCF|KPOINTS|XC|SUBSYS|CELL|COORD|KIND|MOTION|CONSTRAINT)\b/.test(t)?item(i,'ChevronRight',t.trim()):'');
    pop($('jump'),links.join(''),n=>jumpTo(+n));
  });
  const tip=text=>text?`<span class="tip" title="${esc(text)}">${icon('Info')}</span>`:'';
  const field=(label,control,hint)=>`<label class="field"><span>${label}${tip(hint)}</span>${control}</label>`;
  const section=(name,glyph,body)=>`<div class="group">${name?'<h3>'+icon(glyph)+name+'</h3>':''}${body}</div>`;
  const pair=(a,b)=>`<div class="duo">${a}${b}</div>`;
  const options=(values,current)=>Object.entries(values).map(([k,t])=>`<option value="${esc(k)}" ${k===current?'selected':''}>${esc(t)}</option>`).join('');
  const select=(attrs,body)=>`<span class="select"><select ${attrs}>${body}</select>${icon('ChevronDown')}</span>`;
  const choice=(label,key,values,hint)=>field(label,select('data-key="'+key+'" id="'+key+'"',options(values,s[key])),hint);
  const num=(label,key,unit='',hint='')=>field(label,`<span class="inputwrap"><input id="${key}" type="number" step="any" data-key="${key}" value="${esc(s[key])}"><span>${unit}</span></span>`,hint);
  const textField=(label,key,placeholder='',hint='')=>field(label,`<input id="${key}" spellcheck="false" data-key="${key}" value="${esc(s[key])}" placeholder="${esc(placeholder)}">`,hint);
  const stepper=(label,key,hint)=>`<div class="field"><span>${label}${tip(hint)}</span><div class="step"><button title="减小${label}" data-step="-1">${icon('Minus')}</button><input aria-label="${label}" type="number" data-key="${key}" id="${key}" value="${esc(s[key])}"><button title="增大${label}" data-step="1">${icon('Plus')}</button></div></div>`;
  const toggle=(key,name,checked=s[key],disabled=false)=>`<label class="switchline"><strong>${name}</strong><input type="checkbox" role="switch" data-key="${key}" id="${key}" ${checked?'checked':''} ${disabled?'disabled':''}></label>`;
  const action=(id,glyph,label)=>`<button class="btn wide" data-action="${id}">${icon(glyph)}${label}</button>`;
  const badge=(label,v)=>`<div class="keyval"><span>${label}</span><b>${v}</b></div>`;
  const pickKind=el=>s.kinds[el]||CPData.elements[el]?.[0];
  function general(){
    const family=[...new Set(Object.keys(counts).map(el=>pickKind(el)?.basis.split('-')[0]||'未匹配'))];
    const method=`<div class="keyval"><span>交换关联泛函</span><b class="pill">PBE · GGA</b></div>
      <button data-action="basis" class="keyval"><span>基组与赝势</span><b>${family.length===1?esc(family[0]):'自定义'} / GTH-PBE ${icon('ChevronRight')}</b></button>`;
    let html=section('','',
      textField('项目名称','project','project_name')+
      choice('计算类型','run',Object.fromEntries(Object.entries(names).map(([k,v])=>[k,v+'　'+k])))+
      choice('边界条件','periodic',{...(!['XYZ','NONE'].includes(s.periodic)?{[s.periodic]:s.periodic+' 不支持，请重选'}:{}),XYZ:'三维周期　XYZ',NONE:'孤立体系　NONE'})+
      pair(stepper('总电荷','charge'),stepper('自旋多重度','multiplicity','多重度 = 2S + 1。大于 1 时自动启用 UKS。')))+
      section('计算方法','Atom',method+toggle('d3','色散校正　DFT-D3(BJ)'));
    if(s.run==='MD')html+=section('分子动力学','Activity',
      choice('系综','ensemble',{NVT:'NVT　CSVR 恒温',NVE:'NVE　微正则'})+
      pair(num(s.ensemble==='NVT'?'目标温度':'初始温度','temperature','K'),num('时间步长','timestep','fs'))+num('模拟步数','steps'));
    else if(s.run.endsWith('_OPT'))html+=section(names[s.run],'Settings2',
      pair(choice('优化算法','optimizer',{BFGS:'BFGS',LBFGS:'LBFGS',CG:'CG'}),num('最大步数','maxIter'))+
      (s.run==='CELL_OPT'?num('外部压力','pressure','bar'):''));
    return html;
  }
  function electronic(){
    const diag=s.scf==='DIAGONALIZATION';
    return section('基组与赝势','Layers3',action('basis','Database','按元素选择基组')+
      textField('CP2K 数据目录','dataDir','留空使用文件名','填写运行机器上的路径，例如 /opt/cp2k/data。留空时由 CP2K 查找文件。'))+
      section('平面波网格','Grid2x2',pair(num('CUTOFF','cutoff','Ry'),num('REL_CUTOFF','relCutoff','Ry')))+
      section('自洽场 SCF','Orbit',
        choice('求解算法','scf',{OT:'轨道变换　OT',DIAGONALIZATION:'对角化　DIAGONALIZATION'})+
        pair(num('收敛阈值','eps','','EPS_SCF'),num('最大迭代','maxScf'))+
        toggle('uks','自旋极化　UKS',s.uks||+s.multiplicity>1,+s.multiplicity>1)+
        (diag?toggle('smear','费米展宽　300 K'):'')+
        `<div class="field"><span>k 点网格 ${tip('1 × 1 × 1 默认使用 Γ 点。多 k 点需要三维周期和对角化算法。')}</span>
        <div class="trio">${s.kmesh.map((n,i)=>`<input type="number" min="1" data-mesh="${i}" aria-label="k 点 ${'ABC'[i]}" value="${esc(n)}">`).join('')}</div></div>
        <p class="note">${diag?'多 k 点使用 Monkhorst-Pack 网格。':'OT 适合有带隙体系的 Γ 点计算。金属或多 k 点计算请选择对角化。'}</p>`);
  }
  function cellFields(){
    const fixed=s.fixed.slice(0,24).join(', ')+(s.fixed.length>24?' …':'');
    return section('晶格矢量','Box',model.cell.map((v,i)=>badge('ABC'[i]+' (Å)',v.map(n=>n.toFixed(3)).join('　'))).join('')+
      badge('体积',Geo.volume(model.cell).toFixed(3)+' Å³')+action('editCell','Pencil','编辑晶胞')+
      (s.periodic==='XYZ'?action('expand','Boxes','构建超胞'):action('center','Focus','生成真空盒并居中')))+
      section('固定原子','LockKeyhole',badge('已固定',s.fixed.length+' / '+model.atoms.length)+
        (fixed?`<p class="note">${fixed}</p>`:'')+action('fixed','List','按编号设置')+
        '<p class="note">可在结构视图中按 Shift 多选原子，或在原子列表中批量固定。固定三个方向，编号从 1 开始。</p>');
  }
  function renderFields(reset=false){
    const top=fields.scrollTop;
    choose('#tabs button','tab',tab);
    fields.innerHTML=tab==='general'?general():tab==='electronic'?electronic():cellFields();
    fields.scrollTop=reset?0:top;
  }
  function changeTab(name){tab=name;renderFields(true)}
  all('[data-tab]').forEach(b=>b.onclick=()=>changeTab(b.dataset.tab));
  fields.addEventListener('input',e=>{
    const el=e.target,key=el.dataset.key;
    if(!key&&el.dataset.mesh===undefined)return;
    if(key==='periodic'){changeBoundary(el.value);return;}
    if(key) s[key]=el.type==='checkbox'?el.checked:el.value;
    else s.kmesh[+el.dataset.mesh]=el.value;
    if(key==='scf'&&s.scf==='OT')s.smear=false;
    dirty=true;
    if(['run','scf','ensemble'].includes(key))renderFields();
    preview(key||'kmesh');
  });
  fields.onclick=e=>{
    const button=e.target.closest('button');if(!button)return;
    if(button.dataset.step){
      const el=button.parentElement.querySelector('input');
      el.value=Math.max(el.id==='multiplicity'?1:-2147483647,(Number(el.value)||0)+Number(button.dataset.step));
      el.dispatchEvent(new Event('input',{bubbles:true}));return;
    }
    ({basis:editBasis,editCell,expand:supercell,center:vacuum,fixed:editLocks})[button.dataset.action]?.();
  };
  function editBasis(){
    const html=Object.entries(counts).map(([el,n])=>{
      const ks=CPData.elements[el], k=pickKind(el);
      if(!ks)return '<p class="bad">'+el+' 暂无匹配的基组和赝势</p>';
      const label=`<span class="element">${dot(el)}${el} × ${n}</span><span class="stretch"></span>${esc(k.potential)}`;
      return field(label,select('data-kind="'+el+'"',ks.map((v,i)=>`<option value="${i}" ${v.basis===k.basis?'selected':''}>${v.basis}　·　${v.file}</option>`).join('')));
    }).join('');
    dialog('基组与赝势',html+'<p class="note">基于 CP2K 2023.2 的 MOLOPT 库，按价电子数匹配 GTH-PBE 赝势。实际计算前请确认数据文件可用。</p>',()=>{
      s.kinds={};
      all('[data-kind]').forEach(el=>s.kinds[el.dataset.kind]=CPData.elements[el.dataset.kind][+el.value]);
      dirty=true;renderFields();preview('basis');
    },'应用','<button class="btn plain" id="basisDefault">恢复默认</button>');
    on('basisDefault',()=>all('[data-kind]').forEach(el=>el.selectedIndex=0));
  }

  function molecularInfo(){
    counts={};
    for(const a of model.atoms) counts[a.el]=(counts[a.el]||0)+1;
    const gcd=(a,b)=>b?gcd(b,a%b):a;
    const d=s.periodic==='XYZ'?Object.values(counts).reduce(gcd):1;
    const elements=Object.keys(counts);
    const formula=elements.map(el=>el+(counts[el]===d?'':'<sub>'+counts[el]/d+'</sub>')).join('');
    const legend=elements.slice(0,6).map(el=>`<button class="element" title="选择所有 ${el} 原子" data-el="${el}">${dot(el)}${el} <span>${counts[el]}</span></button>`).join('');
    $('molecule').innerHTML=`<div class="row"><strong title="${s.periodic==='XYZ'?'最简式':'分子组成'}">${formula}</strong><span>${model.atoms.length} 个原子</span></div><div class="legend">${legend}${elements.length>6?'…':''}</div>`;
    $('cellbar').innerHTML=icon('Box')+model.cell.map((v,i)=>`<span>${'abc'[i]} <b>${Geo.len(v).toFixed(3)}</b> Å</span>`).join('')+
      '<div class="stretch"></div><button class="link" id="editCell" title="编辑晶格矢量和晶胞">'+icon('Pencil')+' 晶胞</button>';
    on('editCell',editCell);
    viewer.locks=new Set(s.fixed.map(i=>i-1));
  }
  function snapshot(){
    return {model:structuredClone(model),fixed:[...s.fixed],periodic:s.periodic,showCell:viewer.showCell};
  }
  function remember(reason='edit'){
    history.push({...snapshot(),reason});if(history.length>30)history.shift();future.length=0;
  }
  function refresh(reset=false,clear=false){
    dirty=true;
    $('undo').disabled=!history.length;$('redo').disabled=!future.length;
    if(clear)viewer.selection.clear();
    molecularInfo();renderFields();viewer.setModel(model,reset);
    updateSelection();preview();
  }
  function previous(src,dst){
    if(!src.length)return;
    const state=src.pop();dst.push({...snapshot(),reason:state.reason});model=state.model;
    s.fixed=state.fixed;s.periodic=state.periodic;viewer.showCell=state.showCell;
    refresh(true,true);
  }
  on('undo',()=>previous(history,future));
  on('redo',()=>previous(future,history));
  function changeBoundary(periodic){
    const last=history.at(-1);
    if(periodic==='XYZ'&&last?.reason==='autoBox'&&last.periodic==='XYZ'){
      previous(history,future);toast('已恢复原有晶胞与坐标。');return;
    }
    remember(periodic==='NONE'?'autoBox':'boundary');s.periodic=periodic;viewer.showCell=periodic==='XYZ';
    if(periodic==='NONE'){
      model=Geo.box(model);toast('已生成孤立计算盒并居中，四周至少留出 7 Å。可撤销。');
    }else toast('已切换为三维周期，请核对晶格矢量。');
    refresh(true);
  }
  function numbers(ids,integer=false){
    return ids.map(id=>{
      const el=$(id), n=Number(el.value);
      if(!el.value.trim()||!Number.isFinite(n)||Math.abs(n)>1e6||(integer&&!Number.isInteger(n)))
        throw Error(integer?'请输入有效的整数。':'请填入有效数值，绝对值不超过 10⁶。');
      return n;
    });
  }
  const inputN=(id,v)=>`<input type="number" id="${id}" step="any" value="${v}" aria-label="${id}">`;
  const rowN=(prefix,values)=>'<div class="trio">'+values.map((v,i)=>inputN(prefix+i,v)).join('')+'</div>';
  function editCell(){
    const table=model.cell.map((v,i)=>field('晶格矢量 '+'ABC'[i]+' (Å)',rowN('v'+i,v))).join('');
    dialog('编辑晶胞',table+toggle('scaled','同步缩放原子，保持分数坐标',s.periodic==='XYZ')+
      '<p class="note">每行依次填写 X、Y、Z 分量。关闭同步缩放后，笛卡尔坐标保持不变。</p>',()=>{
      const cell=[0,1,2].map(i=>numbers([0,1,2].map(j=>'v'+i+j)));
      if(!(Geo.volume(cell)>1e-9))throw Error('晶胞体积需为正，请检查各方向。');
      const atoms=$('scaled').checked?model.atoms.map(a=>Geo.point(a.el,Geo.cart(Geo.frac(Geo.vec(a),model.cell),cell))):model.atoms;
      if(atoms.some(a=>Geo.vec(a).some(n=>!Number.isFinite(n)||Math.abs(n)>1e6)))throw Error('缩放后坐标超出可用范围。');
      remember();model={...model,cell,atoms};refresh(true);
    },'应用');
  }
  function vacuum(){
    dialog('生成真空盒',field('各方向的最小真空厚度 (Å)',inputN('padding',7))+
      '<p class="note">按分子跨度生成正交立方盒，所有原子整体平移至盒子中央。</p>',()=>{
      const [p]=numbers(['padding']);if(p<=0||p>1000)throw Error('请输入 0 至 1,000 之间的正数。');
      remember();model=Geo.box(model,p);refresh(true);
    },'应用');
  }
  function supercell(){
    dialog('构建超胞',field('沿 A、B、C 方向的重复次数',rowN('repeat',[2,2,1]))+
      '<p class="note">原子和固定约束会一起复制，计算量会随原子数增加。请重新检查总电荷、自旋与 k 点网格。</p>',()=>{
      const n=numbers(['repeat0','repeat1','repeat2'],true);
      const larger=Geo.expand(model,n,s.fixed);
      if(n.every(x=>x===1))throw Error('请至少增大一个方向的重复次数。');
      remember();model=larger;s.fixed=[...model.fixed];refresh(true,true);
      toast('超胞已生成，共 '+model.atoms.length+' 个原子');
    },'构建');
  }
  function editLocks(){
    dialog('固定原子',field('原子编号','<textarea placeholder="例如 1, 3-8, 12" id="locks">'+s.fixed.join(', ')+'</textarea>')+
      '<p class="note">编号从 1 开始，可用空格或逗号分隔，也可输入连续范围。留空可解除全部固定。</p>',()=>{
      const ids=new Set();
      for(const part of $('locks').value.trim().split(/[\s,，]+/).filter(Boolean)){
        const m=/^(\d+)(?:[-:](\d+))?$/.exec(part);
        if(!m)throw Error('无法识别编号 '+part.slice(0,30));
        const a=+m[1],b=+(m[2]||m[1]);
        if(a<1||b<a||b>model.atoms.length)throw Error('编号范围应介于 1 和 '+model.atoms.length+' 之间。');
        for(let k=a;k<=b;k++)ids.add(k);
      }
      remember();s.fixed=[...ids].sort((a,b)=>a-b);refresh();
    },'应用');
  }
  function changeLocks(ids){
    if(!ids.length)return;
    const release=ids.every(id=>viewer.locks.has(id));
    const set=new Set(s.fixed);
    for(const id of ids)release?set.delete(id+1):set.add(id+1);
    remember();s.fixed=[...set].sort((a,b)=>a-b);refresh();
  }
  function editAtom(index){
    const isNew=index===undefined;
    const a=isNew?Geo.point('H',Geo.cart([.5,.5,.5],model.cell)):model.atoms[index];
    const body=field('元素符号',`<input id="symbol" maxlength="2" value="${a.el}" spellcheck="false">`)+
      field('笛卡尔坐标 X、Y、Z (Å)',rowN('pos',Geo.vec(a)))+
      toggle('fixAtom','固定该原子',viewer.locks.has(index));
    dialog(isNew?'添加原子':'编辑原子 #'+(index+1),body,()=>{
      const el=$('symbol').value.trim(),pos=numbers(['pos0','pos1','pos2']);
      if(!/^[a-zA-Z]{1,2}$/.test(el))throw Error('请填写正确的元素符号。');
      const next=Structures.parse('1\natom\n'+el+' '+pos.join(' '),'atom.xyz').atoms[0];
      if(isNew&&model.atoms.length>=10000)throw Error('结构已达到 10,000 个原子的上限。');
      remember();
      const id=isNew?model.atoms.length:index;
      model.atoms[id]=next;
      s.fixed=s.fixed.filter(n=>n!==id+1);
      if($('fixAtom').checked)s.fixed.push(id+1);
      viewer.selection=new Set([id]);
      refresh(isNew);
    },isNew?'添加':'应用',!isNew&&model.atoms.length>1?'<button class="btn bad" id="remove">'+icon('Trash2')+'删除原子</button>':'');
    if($('remove'))on('remove',()=>{
      remember();model.atoms.splice(index,1);
      s.fixed=s.fixed.filter(n=>n!==index+1).map(n=>n>index+1?n-1:n);
      modal.close();refresh(false,true);toast('原子已删除，可用 Ctrl+Z 撤销');
    });
  }
  function hover(i,x,y){
    const el=$('hover'),a=model?.atoms[i];
    el.hidden=!a;
    if(!a)return;
    el.textContent=a.el+' #'+(i+1)+(viewer.locks.has(i)?' · 已固定':'');
    el.style.left=Math.min(x+14,$('stage').clientWidth-el.offsetWidth-4)+'px';
    el.style.top=Math.max(y-36,8)+'px';
  }
  function pick(i,multi){
    const sel=viewer.selection;
    if(i<0)sel.clear();
    else if(viewer.mode==='measure'){
      if(sel.size>=2)sel.clear();sel.add(i);
    }else if(multi){
      if(sel.has(i))sel.delete(i);else sel.add(i);
    }else{sel.clear();sel.add(i);}
    updateSelection();
  }
  function updateSelection(){
    const ids=[...viewer.selection],n=ids.length,locked=ids.every(i=>viewer.locks.has(i)),bar=$('selection');
    bar.hidden=n===0&&viewer.mode!=='measure';
    const lockText=locked?'解除固定':'固定所选';
    $('lockRows').disabled=!n;$('lockRows').textContent=n?lockText:'固定所选';
    if(viewer.mode==='measure'){
      let message='请选择'+(n?'第二':'第一')+'个原子';
      if(n===2){
        const delta=Geo.sub(...ids.map(i=>Geo.vec(model.atoms[i])));
        message='直线距离　'+Geo.len(delta).toFixed(4)+' Å';
        if(s.periodic==='XYZ'){
          const near=Geo.nearestImage(delta,model.cell);
          message+='<br>周期最短　'+(near?near.distance.toFixed(4)+' Å':'晶胞过于倾斜');
        }
      }
      bar.innerHTML='<span>'+message+'</span><button id="exitSelect" class="square" title="退出测距">'+icon('X')+'</button>';
    }else if(n){
      bar.innerHTML=`<strong>${n===1?model.atoms[ids[0]].el+' #'+(ids[0]+1):'已选 '+n+' 个'}</strong><b class="sep"></b>${n===1?'<button class="link" id="editPicked">'+icon('Pencil')+'编辑</button>':''}
        <button class="link" id="fixPicked">${icon(locked?'LockKeyholeOpen':'LockKeyhole')}${lockText}</button>
        <button class="square" id="exitSelect" title="取消选择">${icon('X')}</button>`;
      if(n===1)on('editPicked',()=>editAtom(ids[0]));
      on('fixPicked',()=>changeLocks(ids));
    }else bar.innerHTML='';
    if($('exitSelect'))on('exitSelect',()=>mode('rotate',true));
    if(view==='table')table();
    viewer.draw();
  }
  function mode(m,clear=false){
    if(clear||viewer.mode==='measure'||m==='measure')viewer.selection.clear();
    viewer.setMode(m);choose('[data-mode].square','mode',m);updateSelection();
  }
  all('button[data-mode]').forEach(b=>b.onclick=()=>mode(b.dataset.mode));
  on('molecule',e=>{
    const el=e.target.closest('[data-el]')?.dataset.el;if(!el)return;
    mode('rotate',true);
    model.atoms.forEach((a,i)=>{if(a.el===el)viewer.selection.add(i)});
    updateSelection();
  });
  $('render').onchange=e=>{viewer.style=e.target.value;viewer.draw()};
  on('display',()=>{
    const checks={showCell:'晶胞边框',labels:'原子标签',axes:'坐标轴'};
    const items=Object.entries(checks).map(([k,v])=>item(k,viewer[k]?'Check':'Minus',v)).join('');
    pop($('display'),items+'<hr><small>视角</small>'+['x','y','z'].map(a=>item(a,'Box','沿 '+a.toUpperCase()+' 轴查看')).join('')+'<hr>'+item('png','Camera','保存视图 PNG'),k=>{
      if(k==='png')viewer.canvas.toBlob(blob=>{if(blob)download(blob,safeName(s.project)+'.png')});
      else if(Object.hasOwn(checks,k)){
        viewer[k]=!viewer[k];if(k==='showCell')viewer.fit();else viewer.draw();
      }else viewer.home(k);
    });
  });
  on('fit',()=>viewer.home());on('zoom',()=>viewer.fit());
  on('more',()=>viewer.zoomBy(1.2));on('less',()=>viewer.zoomBy(1/1.2));
  function table(){
    const q=$('filter').value.trim().toLowerCase().replace(/^#/,'');
    const ids=model.atoms.map((_,i)=>i).filter(i=>!q||model.atoms[i].el.toLowerCase()===q||String(i+1)===q);
    const size=100,pages=Math.max(1,Math.ceil(ids.length/size)),sel=viewer.selection;
    page=Math.min(pages-1,Math.max(0,page));
    const visible=ids.slice(page*size,(page+1)*size),top=$('rows').scrollTop;
    const body=visible.map(i=>{
      const a=model.atoms[i],lock=viewer.locks.has(i);
      return `<tr class="${sel.has(i)?'selected':''}"><td><input type="checkbox" data-row="${i}" aria-label="选择原子 ${i+1}" ${sel.has(i)?'checked':''}></td>
        <td>${i+1}</td><td><span class="element">${dot(a.el)}${a.el}</span></td>
        ${Geo.vec(a).map(n=>'<td>'+n.toFixed(5)+'</td>').join('')}
        <td><button class="square ${lock?'accent':''}" data-fix="${i}" title="${lock?'解除固定':'固定'}">${icon(lock?'LockKeyhole':'LockKeyholeOpen')}</button></td>
        <td><button class="square" data-edit="${i}" title="编辑原子">${icon('Pencil')}</button></td></tr>`;
    }).join('');
    const checked=ids.length>0&&ids.every(i=>sel.has(i));
    $('rows').innerHTML=`<table><thead><tr><th><input type="checkbox" id="allRows" title="全选筛选出的原子" ${checked?'checked':''}></th><th>#</th><th>元素</th><th>X (Å)</th><th>Y (Å)</th><th>Z (Å)</th><th>固定</th><th>编辑</th></tr></thead><tbody>${body}</tbody></table>`;
    $('rows').scrollTop=top;
    $('paging').innerHTML=`<span>${ids.length} 个原子 · 已选 ${sel.size}</span><button class="link" id="clearRows">清空选择</button><div class="stretch"></div><button class="square" id="prev" title="上一页" ${page?'':'disabled'}>${icon('ChevronLeft')}</button>${page+1} / ${pages}<button class="square" id="next" title="下一页" ${page+1<pages?'':'disabled'}>${icon('ChevronRight')}</button>`;
    on('allRows',()=>{ids.forEach(i=>checked?sel.delete(i):sel.add(i));updateSelection()});
    on('clearRows',()=>mode('rotate',true));
    on('prev',()=>{page--;$('rows').scrollTop=0;table()});on('next',()=>{page++;$('rows').scrollTop=0;table()});
  }
  on('rows',e=>{
    const el=e.target.closest('[data-fix],[data-edit],[data-row]');if(!el)return;
    const d=el.dataset;
    if(d.edit!==undefined)editAtom(+d.edit);
    if(d.fix!==undefined)changeLocks([+d.fix]);
    if(d.row!==undefined)pick(+d.row,true);
  });
  $('filter').oninput=()=>{page=0;table()};
  on('addAtom',()=>editAtom());
  on('lockRows',()=>changeLocks([...viewer.selection]));
  function changeView(v){
    view=v;choose('[data-view]','view',v);
    $('grid').hidden=v!=='table';$('stage').hidden=v!=='canvas';
    if(v==='table'&&viewer.mode==='measure')mode('rotate',true);
    if(v==='table')table();else viewer.draw();
  }
  all('[data-view]').forEach(b=>b.onclick=()=>changeView(b.dataset.view));
  function fullscreen(id){
    if(id)main.dataset.full=id;else delete main.dataset.full;
    all('main>section').forEach(el=>el.classList.toggle('full',el.id===id));
    all('[data-expand]').forEach(el=>{
      el.innerHTML=icon(id?'Minimize':'Maximize');
      el.title=id?'还原布局 (Esc)':'展开'+(el.dataset.expand==='model'?'结构视图':'输入预览');
    });
    viewer.draw();
  }
  all('[data-expand]').forEach(b=>b.onclick=()=>fullscreen(main.dataset.full?'':b.dataset.expand));
  function panel(p){
    fullscreen('');main.dataset.panel=p;choose('#switcher button','panel',p);viewer.draw();
  }
  all('#switcher button').forEach(b=>b.onclick=()=>panel(b.dataset.panel));

  function download(content,name){
    const blob=content instanceof Blob?content:new Blob([content],{type:'text/plain;charset=utf-8'});
    const a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;
    document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(a.href),30000);
  }
  function exportInput(){
    if(!result.text)return;
    download(result.text,s.project+'.inp');toast('已请求下载 '+s.project+'.inp');
  }
  function saveProject(){
    try{
      download(StudioIO.save(model,s,filename),safeName(s.project)+'.cp2k.json');
      dirty=false;toast('项目已导出为 JSON，重新导入可恢复设置');
    }catch(err){dialog('无法保存项目','<p>'+esc(err.message)+'</p>')}
  }
  on('save',saveProject);
  on('download',()=>{
    if(result.errors.length)checks();
    else if(result.warnings.length)checks(true);
    else exportInput();
  });
  on('copy',async()=>{
    if(!result.text)return;
    try{await navigator.clipboard.writeText(result.text);toast('已复制完整输入文件')}
    catch{
      dialog('复制输入文件','<p>请按 Ctrl+C 复制下方文本。</p><textarea id="manual" readonly></textarea>');
      $('manual').value=result.text;$('manual').select();
    }
  });
  function loadModel(m,source,settings=null){
    filename=source;
    const periodic=m.periodic||(m.cell?'XYZ':'NONE');
    if(!m.cell){
      m=Geo.box(m);
      if(m.format!=='示例')m.warnings.push('未提供晶胞，已整体平移并生成真空盒，最小边距为 7 Å。请确认边界条件。');
    }
    s=settings||{...fresh(),project:safeName(m.name),periodic,fixed:[...m.fixed]};
    model=m;
    $('filename').textContent=filename;
    document.title=filename+' · CP2K Studio';
    $('filter').value='';page=0;
    history.length=0;future.length=0;
    tab='general';view='canvas';viewer.showCell=s.periodic!=='NONE';
    viewer.setMode('rotate');choose('[data-mode].square','mode','rotate');
    panel('model');changeView('canvas');refresh(true,true);
    if(s.periodic==='NONE')viewer.home('z');
    fields.scrollTop=0;code.scrollTop=0;code.scrollLeft=0;
    dirty=false;
  }
  function replaceModel(m,source,settings=null){
    const install=()=>{
      loadModel(m,source,settings);
      toast((settings?'项目已恢复':'已载入 '+model.atoms.length+' 个原子')+(result.errors.length?'，请查看输入错误':result.warnings.length?'，请查看输入检查提醒':''));
    };
    if(!dirty){install();return}
    dialog('切换结构','<p class="prose">当前项目有未保存的修改。切换到 '+esc(source)+' 后将替换当前结构和计算设置。</p>',install,'继续切换','<button class="btn" id="keep">先保存项目</button>');
    on('keep',()=>{modal.close();saveProject()});
  }
  async function openFiles(files){
    if(!files.length)return;
    try{
      const {model:m,filename:name,settings}=await StudioIO.read(files);
      replaceModel(m,name,settings);
    }catch(err){dialog('无法导入文件','<p class="prose">'+esc(err.message)+'</p>')}
  }
  on('import',()=>$('upload').click());
  $('upload').onchange=e=>{const files=Array.from(e.target.files);e.target.value='';openFiles(files)};
  window.addEventListener('dragover',e=>{
    if(!e.dataTransfer.types.includes('Files'))return;
    e.preventDefault();if(!modal.open)$('drop').hidden=false;
  });
  window.addEventListener('dragleave',e=>{if(!e.relatedTarget)$('drop').hidden=true});
  window.addEventListener('drop',e=>{
    e.preventDefault();$('drop').hidden=true;if(!modal.open)openFiles([...e.dataTransfer.files]);
  });
  on('file',()=>{
    const list=Object.entries(examples).map(([k,t])=>item(k,'Box',t)).join('');
    pop($('file'),'<small>示例结构</small>'+list+'<hr>'+item('save','Save','保存项目 JSON')+item('open','FolderOpen','打开结构或项目')+item('xyz','FileDown','导出结构 extXYZ'),k=>{
      if(k==='save')saveProject();
      else if(k==='open')$('upload').click();
      else if(k==='xyz'){
        try{download(StudioIO.xyz(model,s.periodic),safeName(s.project)+'.extxyz')}catch(err){toast(err.message)}
      }else{const m=Geo.sample(k);replaceModel(m,m.name+(m.cell?'.cif':'.xyz'))}
    },'left');
  });
  on('reset',()=>{
    dialog('重置计算设置','<p class="prose">恢复默认计算参数，保留当前结构、项目名称、边界条件和固定原子。</p>',()=>{
      s={...fresh(),project:s.project,periodic:s.periodic,fixed:s.fixed};dirty=true;renderFields(true);preview();
    },'重置');
  });
  on('help',()=>dialog('使用 CP2K Studio',`<div class="prose">
    <h3>1　导入或切换结构</h3>
    <p>拖入 CIF、XYZ、extXYZ、POSCAR、CONTCAR 或 CP2K 输入。使用 @INCLUDE 时将引用的 .inc 一起选中。CP2K 输入仅读取结构、周期和支持的固定约束，计算参数重新设置。点顶部文件名可切换示例。</p>
    <p>Materials Studio 可导入单分子或 P1 晶胞的 XSD、单帧 CAR。若需读取 DMol³ 的 Opt_fixed 全固定编号，请将同名 .car 和 .input 同时选中，并核对原子顺序。</p>
    <h3>2　检查模型</h3>
    <p>拖动旋转，右键平移，滚轮缩放。点原子可编辑，Shift 多选，点元素图例可选择该元素的全部原子。标尺虚线显示直线距离，三维周期体系另列最近镜像距离。连线按距离估算，仅供显示。Ctrl+Z / Ctrl+Y 撤销或重做结构与约束编辑。</p>
    <h3>3　设置计算</h3>
    <p>在常规中选择任务。电子结构页可调基组、网格、SCF 和数据目录。仅支持 XYZ 和 NONE。没有晶胞的 XYZ 将自动居中并生成真空盒，轨迹取最后一个完整帧。对部分占位 CIF 请先建立有序结构。</p>
    <h3>4　预览和导出</h3>
    <p>右侧实时生成 .inp。点击底部检查结果查看所需数据文件。工具未运行 CP2K，请在目标环境核对数据路径、结构、物理参数和收敛情况。Ctrl+S 保存 JSON，导入 JSON 可恢复项目。文件仅在本机处理。</p>
    </div>`));
  window.addEventListener('keydown',e=>{
    if(modal.open||menu.matches(':popover-open'))return;
    if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='s'){e.preventDefault();saveProject();return;}
    if(e.key==='Escape'){
      if(main.dataset.full)fullscreen('');else mode('rotate',true);
    }
    if(/INPUT|TEXTAREA|SELECT/.test(e.target.tagName))return;
    if(e.ctrlKey||e.metaKey){
      const k=e.key.toLowerCase();
      if(k==='z'||k==='y'){e.preventDefault();$(k==='y'||e.shiftKey?'redo':'undo').click()}
    }
  });
  loadModel(Geo.sample('rutile'),'TiO2_rutile.cif');
})();
