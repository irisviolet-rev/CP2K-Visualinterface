const {chromium}=require('playwright');
const path=require('node:path');
const {pathToFileURL}=require('node:url');
const fs=require('node:fs');
(async()=>{
  const b=await chromium.launch({channel:'msedge',headless:true});
  try{
    const dir=path.resolve(__dirname,'../tmp/studio-screens');
    fs.mkdirSync(dir,{recursive:true});
    const p=await b.newPage({viewport:{width:1440,height:920}});
    p.setDefaultTimeout(4000);
    p.on('pageerror',e=>console.log('error',e.stack));
    p.on('console',e=>console.log('console',e.text()));
    await p.goto(pathToFileURL(path.resolve(__dirname,'../CP2K Studio.html')).href);
    async function snap(name,width=1440,height=920) {
      await p.setViewportSize({width,height});
      await p.waitForTimeout(340);
      await p.screenshot({path:path.join(dir,name+'.png')});
      console.log(name,await p.locator('#validation').innerText());
    }
    await snap('home');await snap('small',1280,720);
    await p.click('[data-tab=electronic]');await snap('elec',1366,768);
    await p.click('[data-tab=cell]');await snap('cell',1100,790);
    await snap('mobile',390,844);
    await p.setViewportSize({width:1440,height:920});
    await p.click('[data-tab=general]');
    await p.click('#file');await p.click('[data-item=benzene]');await p.waitForTimeout(3400);
    await snap('benzene');
  }finally{await b.close()}
})().catch(e=>{console.error(e);process.exitCode=1});
