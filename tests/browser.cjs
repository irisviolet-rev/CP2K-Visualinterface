/* Optional end-to-end smoke tests for the bundled file. Requires Playwright and local Edge. */
const assert=require('node:assert/strict');
const fs=require('node:fs');
const {chromium}=require('playwright');
const path=require('node:path'),{pathToFileURL}=require('node:url');
require('../src/structures.js');
const project=path.resolve(__dirname,'..');
const scratch=path.join(project,'tmp/studio-screens');
fs.mkdirSync(scratch,{recursive:true});
(async()=>{
  const browser=await chromium.launch({channel:'msedge',headless:true});
  try{
    const page=await browser.newPage({viewport:{width:1440,height:920},acceptDownloads:true});
    const errs=[];
    page.on('pageerror',e=>{errs.push(e.stack);console.error(e.stack)});
    page.on('console',c=>{if(c.type()==='error')errs.push(c.text())});
    page.on('request',r=>{if(!r.url().startsWith('file:')&&!r.url().startsWith('blob:'))errs.push(r.url())});
    page.setDefaultTimeout(4500);
    const file=pathToFileURL(path.resolve(__dirname,'../CP2K Studio.html')).href;
    const start=async()=>{await page.goto(file);await page.waitForSelector('#scene');await page.waitForTimeout(250)};
    const click=sel=>page.click(sel),fill=(sel,v)=>page.fill(sel,String(v)),sel=(id,v)=>page.selectOption(id,v);
    const code=()=>page.locator('#code').innerText();
    const text=async(pattern)=>assert.match(await code(),pattern);
    const shot=async(name)=>{await page.waitForTimeout(240);await page.screenshot({path:path.join(scratch,name+'.png')})};
    const download=async btn=>{
      const waiting=page.waitForEvent('download');await click(btn);
      const d=await waiting;return {name:d.suggestedFilename(),content:fs.readFileSync(await d.path(),'utf8')};
    };
    await start();await text(/RUN_TYPE GEO_OPT/);await shot('home');
    let d=await download('#download');
    assert.equal(d.name,'TiO2_rutile.inp');
    assert.equal(Structures.parse(d.content,d.name).atoms.length,48);
    console.log('Default 48-atom input downloaded and parsed.');
    await sel('#periodic','NONE');await text(/POISSON_SOLVER WAVELET/);
    await sel('#periodic','XYZ');await text(/9.1800000000/);
    await sel('#run','MD');await fill('#temperature',420);await text(/TEMPERATURE 420/);
    await sel('#ensemble','NVE');assert.doesNotMatch(await code(),/THERMOSTAT/);
    await sel('#run','ENERGY');assert.doesNotMatch(await code(),/&MOTION/);
    await sel('#run','ENERGY_FORCE');await text(/&FORCES ON/);
    await sel('#run','CELL_OPT');await fill('#pressure',123);await text(/EXTERNAL_PRESSURE 123/);
    await sel('#run','GEO_OPT');await fill('#project','Ti_test');await click('#d3');await text(/DFTD3\(BJ\)/);
    await fill('#charge','1');await text(/价电子/);await click('#download');await page.waitForSelector('#modal[open]');await click('#ok');
    await fill('#multiplicity','2');await text(/UKS TRUE/);await fill('#charge','0');await fill('#multiplicity','1');
    await click('[data-tab=electronic]');await fill('#dataDir','/opt/cp2k/data');await fill('#cutoff','700');await text(/CUTOFF 700/);
    await fill('[data-mesh="0"]',2);await text(/多 k 点/);await sel('#scf','DIAGONALIZATION');await text(/MONKHORST-PACK 2 1 1/);
    await click('[data-action=basis]');await sel('[data-kind=Ti]','1');await click('#ok');await text(/BASIS_MOLOPT_UCL/);
    await click('[data-tab=cell]');await click('[data-action=expand]');await click('#ok');assert.match(await page.innerText('#molecule'),/192 个/);
    await click('#undo');assert.match(await page.innerText('#molecule'),/48 个/);
    await click('#redo');await click('#undo');
    await click('[data-action=fixed]');await fill('#locks','1-3,5');await click('#ok');await text(/LIST 1 2 3 5/);
    await click('[data-view=table]');await click('[data-edit="0"]');await fill('#pos0',1.11);await click('#ok');
    await text(/1\.1100000000/);await click('[data-row="4"]');await click('#lockRows');await click('#clearRows');
    await fill('#filter','Ti');await page.waitForSelector('#rows tbody tr');
    assert.equal(await page.locator('#rows tbody tr').count(),16);
    await click('[data-view=canvas]');await click('[data-el=O]');await click('#fixPicked');await text(/&FIXED_ATOMS/);
    await click('#exitSelect');await click('#editCell');await fill('#v00',12);await click('#ok');await text(/A  12\.0000000000/);
    await click('#undo');await sel('#render','space');await click('#more');await page.locator('#zoom',{hasText:'120%'}).waitFor();
    await click('#fit');await sel('#render','ball');
    console.log('All five runs, validation, constraints, table edits, lattice, undo and view controls passed.');
    d=await download('#save');assert.equal(d.name,'Ti_test.cp2k.json');
    const saved=JSON.parse(d.content);assert.equal(saved.model.atoms[0].x,1.11);assert.equal(saved.settings.kinds.Ti.file,'BASIS_MOLOPT_UCL');
    const before=await code();await click('#file');await click('[data-item=water]');await text(/POISSON_SOLVER WAVELET/);
    assert.match(await page.innerText('#molecule'),/3 个原子/);
    await page.setInputFiles('#upload',{name:d.name,mimeType:'application/json',buffer:Buffer.from(d.content)});
    await page.getByText('Ti_test.inp',{exact:true}).waitFor();
    assert.equal(await code(),before);
    await click('#file');const x=await download('[data-item=xyz]');assert.equal(Structures.parse(x.content,x.name).atoms.length,48);
    console.log('Saved project and extXYZ re-import correctly.');
    await start();
    await page.setInputFiles('#upload',{name:'missing.inp',mimeType:'text/plain',buffer:Buffer.from('&SUBSYS\n@INCLUDE a.inc\n&END SUBSYS')});
    await page.waitForSelector('#modal[open]');assert.match(await page.innerText('#modal'),/a.inc/);await click('#ok');
    await start();
    const xml=body=>'<XSD><AtomisticTreeRoot>'+body+'</AtomisticTreeRoot></XSD>';
    const uploadXsd=async content=>page.setInputFiles('#upload',{name:'sample.xsd',mimeType:'application/xml',buffer:Buffer.from(content)});
    const xsd=xml('<SymmetrySystem><MappingSet><MappingFamily><IdentityMapping>'+
      '<Atom3d Components="Si" XYZ="0.5,0.5,0.25"/>'+
      '<SpaceGroup GroupName="P1" AVector="5,0,0" BVector="1,6,0" CVector="0,0,8"/>'+
      '</IdentityMapping></MappingFamily></MappingSet></SymmetrySystem>');
    await uploadXsd(xsd);
    await page.getByText('1 个原子',{exact:true}).waitFor();
    await click('#download');d=await download('#ok');
    assert.deepEqual(Structures.parse(d.content,d.name).atoms,[{el:'Si',x:3,y:3,z:2}]);
    await uploadXsd(xsd.replace('P1','P-1'));await page.waitForSelector('#modal[open]');assert.match(await page.innerText('#modal'),/P1/);await click('#ok');
    await uploadXsd(xml('<Molecule><Atom3d Components="H" XYZ="0,0,0"/><Atom3d Components="H" XYZ="0.74,0,0"/></Molecule>'));
    await page.getByText('2 个原子',{exact:true}).waitFor();await text(/POISSON_SOLVER WAVELET/);
    await start();
    const canvas=page.locator('#scene'),bounds=await canvas.boundingBox();
    const pt=async()=>canvas.evaluate(c=>{
      const ctx=c.getContext('2d'),w=c.width,h=c.height,p=ctx.getImageData(0,0,w,h).data;
      const hits=[];
      for(let y=0;y<h;y+=8)for(let x=0;x<w;x+=8){
        const i=(y*w+x)*4;
        if(p[i+3]===255&&(p[i+2]>p[i]+75||p[i]>p[i+2]+75)&&hits.every(([u,v])=>Math.hypot(x-u,y-v)>w*.18)){
          hits.push([x,y]);if(hits.length===2)return hits.map(([a,b])=>[a*c.clientWidth/w,b*c.clientHeight/h]);
        }
      }
    });
    const pts=await pt();assert.ok(pts);
    const hit=async([x,y])=>page.mouse.click(bounds.x+x,bounds.y+y);
    await click('button[data-mode=measure]');await hit(pts[0]);await hit(pts[1]);
    assert.match(await page.innerText('#selection'),/直线距离/);
    assert.match(await page.innerText('#selection'),/周期最短/);
    await click('#exitSelect');await hit(pts[0]);await page.waitForSelector('#editPicked');await click('#editPicked');await click('#cancel');
    const c0=await canvas.screenshot();const x0=bounds.x+bounds.width/2,y0=bounds.y+bounds.height/2;
    await page.mouse.move(x0,y0);await page.mouse.down();await page.mouse.move(x0+99,y0+70,{steps:5});await page.mouse.up();await page.waitForTimeout(200);
    assert.ok(!(await canvas.screenshot()).equals(c0));
    await click('[data-expand=model]');await page.keyboard.press('Escape');
    await click('[data-expand=preview]');await click('#jump');await click('#menu button:has-text("COORD")');
    await page.keyboard.press('Escape');
    await start();await page.setViewportSize({width:390,height:844});await click('button[data-panel=settings]');await fill('#project','mobile');await click('button[data-panel=preview]');await text(/PROJECT mobile/);
    assert.deepEqual(errs,[]);console.log('Picking, distance, rotation, resize and preview passed. No console errors or network requests.');
  }finally{await browser.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
