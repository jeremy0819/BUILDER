import {chromium} from 'playwright';
import {createServer} from 'node:http';
import {readFileSync,existsSync,mkdirSync} from 'node:fs';
import {resolve,sep,extname} from 'node:path';
import {fileURLToPath} from 'node:url';
import assert from 'node:assert/strict';

const root=fileURLToPath(new URL('../../',import.meta.url)),web=resolve(root,'apps/web'),artifacts=resolve(root,'tools/browser/artifacts');
const types={'.mjs':'text/javascript; charset=utf-8','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.json':'application/json','.css':'text/css; charset=utf-8','.wasm':'application/wasm'};
const server=createServer((req,res)=>{
  const pathname=decodeURIComponent(new URL(req.url,'http://localhost').pathname).replace(/^\/BUILDER\//,'/');
  // The homepage's 3D stage draws the synthetic city fixture (allowlisted like the Pages build).
  const lab=pathname==='/city-stage.html'?resolve(root,'tools/city-context-lab/stage.html')
    :/^\/city-context-lab\/(stage\.css|stage\.mjs|fixture\.mjs)$/.test(pathname)?resolve(root,'tools/city-context-lab',pathname.split('/').pop())
    :/^\/city-context-lab\/vendor\/(three\.module\.min\.js|three\.core\.min\.js|OrbitControls\.js)$/.test(pathname)?resolve(artifacts,'spatial-vendor',pathname.split('/').pop()):null;
  if(lab){res.writeHead(200,{'Content-Type':types[extname(lab)]||(extname(lab)==='.mjs'?'text/javascript; charset=utf-8':'application/octet-stream')});res.end(readFileSync(lab));return;}
  const base=/^\/(runtime|land-map-vendor)\//.test(pathname)?artifacts:web,file=resolve(base,'.'+pathname);
  if(!file.startsWith(base+sep)||!existsSync(file)){res.writeHead(404);res.end();return;}
  res.writeHead(200,{'Content-Type':types[extname(file)]||'application/octet-stream','X-Content-Type-Options':'nosniff'});res.end(readFileSync(file));
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;let browser,passed=0;
const check=(value,label)=>{assert.ok(value,label);passed++;console.log('PASS',label);};
const ready=page=>page.waitForFunction(()=>!document.querySelector('#btn-go').disabled&&document.querySelector('#ro-status').textContent.includes('就緒'),null,{timeout:150000});
const BASIC=['基地面積','容積率','住宅單價','戶數'];
const fill=async(page,values)=>{for(let i=0;i<4;i++)await page.locator('#f-'+BASIC[i]).fill(String(values[i]));};
const blank=page=>page.evaluate(keys=>keys.every(k=>document.getElementById('f-'+k).value===''),BASIC);
const contrast=page=>page.locator('#btn-go').evaluate(n=>{
  const style=getComputedStyle(n),luma=color=>{const v=color.match(/[\d.]+/g).slice(0,3).map(Number).map(c=>{c/=255;return c<=0.04045?c/12.92:((c+0.055)/1.055)**2.4;});return v[0]*0.2126+v[1]*0.7152+v[2]*0.0722;};
  const a=luma(style.color),b=luma(style.backgroundColor);return (Math.max(a,b)+0.05)/(Math.min(a,b)+0.05);
});
/* 共用電腦：別的分頁刪了案件或清除了裝置，這個分頁手上的舊資料不能再存回去，也不能還看得到。 */
async function sharedDevice(context,other){
  const editing=await context.newPage(),names=()=>other.evaluate(()=>Object.values(CaseBus.readStore().projects).map(r=>r.snap.code_name));
  await other.evaluate(()=>{const r=CaseBus.activeRecord();r.snap.code_name='換人測試案';CaseBus.replace(r.pid,r);});
  await editing.goto(origin+'/BUILDER/overview.html');
  await editing.locator('#overview-projects a',{hasText:'換人測試案'}).click();await editing.waitForFunction(()=>typeof CaseBus!=='undefined'&&!!CaseBus.activePid());
  const pid=await editing.evaluate(()=>CaseBus.activePid());
  await editing.locator('#overview-edit').click();await editing.waitForURL('**/BUILDER/index.html#entry');await ready(editing);

  await other.evaluate(id=>{const s=CaseBus.readStore();delete s.projects[id];s.order=s.order.filter(p=>p!==id);CaseBus.writeStore(s);},pid);
  await editing.locator('#btn-go').click();
  check(editing.url().includes('/index.html')&&await editing.locator('#start-title').innerText()==='這件案件已經被刪除'&&!(await names()).includes('換人測試案'),
    'updating a case that another tab deleted explains it instead of bringing it back');
  await editing.locator('#btn-go').click();await editing.waitForURL('**/BUILDER/dashboard.html');await editing.waitForFunction(()=>typeof CaseBus!=='undefined'&&!!CaseBus.activeRecord());
  check(await editing.evaluate(id=>CaseBus.activePid()!==id,pid)&&(await names()).includes('換人測試案'),'saving again on purpose creates a new case');

  await editing.goto(origin+'/BUILDER/index.html#entry');await ready(editing);
  const cleaner=await context.newPage();let asked='';cleaner.on('dialog',d=>{asked=d.message();return d.accept();});
  await cleaner.goto(origin+'/BUILDER/index.html');await cleaner.evaluate(()=>{window.stale=true;});
  await cleaner.locator('#more-menu > summary').click();await cleaner.locator('#forget-all').click();
  await cleaner.waitForFunction(()=>!window.stale&&typeof CaseBus!=='undefined'&&window.HomeWork,null,{timeout:60000}); // 清除後這一頁會重新載入
  await Promise.all([editing,other].map(p=>p.waitForURL('**/BUILDER/index.html',{timeout:60000})));
  await editing.waitForFunction(()=>typeof CaseBus!=='undefined'&&window.HomeWork&&document.getElementById('f-基地面積'));
  check(/\d+ 件案件/.test(asked)&&/其他開著這個網站的分頁/.test(asked),'the clearing question says how many cases go and that other tabs are affected');
  check(await blank(editing)&&await editing.locator('#btn-go').isDisabled()&&!(await editing.locator('body').innerText()).includes('換人測試案'),
    'clearing this device also empties a tab that was editing a case');
  check(await cleaner.evaluate(()=>CaseBus.savedCount())===0,'nothing is written back after clearing');

  /* 按「上一頁」叫回暫存畫面：手上的案件已經不在了就要重新載入。 */
  await cleaner.evaluate(()=>{CaseBus.upsert(CaseBus.buildRecord({engine:CaseBus.buildEngine(CaseBus.defaults()),result:{},input_hash:'sha256:0123456789',name:'暫存畫面'}));window.stale=true;});
  await cleaner.evaluate(()=>{localStorage.removeItem(CaseBus.KEY);dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  await cleaner.waitForFunction(()=>!window.stale&&window.HomeWork,null,{timeout:60000});
  check(await cleaner.evaluate(()=>CaseBus.activePid())===null,'a page brought back by the Back button reloads when its case is gone');
  await editing.close();await cleaner.close();
}
/* 第二輪專家測試：上一頁、貼上、清空一格、清除裝置、合建的沙盤門檻、匯入的清冊。 */
async function secondReview(){
  const context=await browser.newContext({viewport:{width:1280,height:900}}),page=await context.newPage(),errors=[],outside=[];
  await context.grantPermissions(['clipboard-read','clipboard-write'],{origin});
  await context.route('https://**',r=>{if(!r.request().frame().url().endsWith('/land-map.html'))outside.push(r.request().url());return r.fulfill({status:403,body:'blocked'});});
  page.on('pageerror',e=>errors.push(e.message));
  const paste=async(k,text)=>{await page.evaluate(t=>navigator.clipboard.writeText(t),text);await page.locator('#f-'+k).focus();await page.keyboard.press('ControlOrMeta+V');};
  const same=()=>page.evaluate(keys=>keys.every(k=>document.getElementById('f-'+k).value===String(HomeWork.form()[k])),BASIC);
  await page.goto(origin+'/BUILDER/index.html');await page.waitForFunction(()=>window.HomeWork&&window.LandAssistant);
  await paste('基地面積','300坪');
  check(await page.locator('#f-基地面積').inputValue()==='991.74'&&/300 坪，換算成 991.74 ㎡/.test(await page.locator('#h-基地面積').innerText()),'pasted ping are converted to square metres and said so');
  await paste('容積率','容積率225房價90');
  check(await page.locator('#f-容積率').inputValue()===''&&/沒有填入/.test(await page.locator('#h-容積率').innerText()),'pasted text with several numbers is refused, not glued into one');
  await page.locator('#btn-restore').click();
  check(await blank(page)&&await page.locator('#btn-restore').count()===0,'a half-filled form can be cleared from the same line that says what is missing');
  await page.locator('#btn-sample').click();
  check(await page.locator('#q-basic .sample').count()===4,'sample numbers are marked on all four fields');
  await page.locator('#f-戶數').fill('48');check(await page.locator('#q-basic .sample').count()===3,'typing over a sample removes its mark');

  await fill(page,[1000,300,70,48]);await page.goto(origin+'/BUILDER/guide.html');await page.goBack();await page.waitForFunction(()=>window.HomeWork&&document.getElementById('f-戶數'));
  await page.waitForTimeout(300);
  check(await same(),'after Back, what the fields show is what the page will calculate');
  await page.locator('details.adv > summary').click();await page.locator('[data-val="合建"]').click();
  await fill(page,[1000,300,70,36]);await ready(page);await page.locator('#btn-go').click();await page.waitForURL('**/BUILDER/dashboard.html');
  await page.waitForFunction(()=>typeof CaseBus!=='undefined'&&!!CaseBus.activeRecord());

  await page.setViewportSize({width:375,height:812});
  check(await page.locator('.sm-results').evaluate(n=>n.scrollWidth<=n.clientWidth),'on a phone the draft column is on the screen, not off to the right');
  await page.setViewportSize({width:1280,height:900});

  await page.goto(origin+'/BUILDER/os-simulator.html?tool=simulation');await page.locator('#btn-start').click();
  await page.waitForFunction(()=>/\/36$/.test(document.getElementById('p-num').textContent),null,{timeout:60000});
  check(await page.locator('#p-target').textContent()==='36','the sandbox asks for everyone in a joint-build case, like the case page');
  await page.goto(origin+'/BUILDER/index.html#entry');await ready(page);
  await page.locator('#f-基地面積').fill('');await page.waitForFunction(()=>!!document.getElementById('btn-restore'));
  await page.locator('#btn-restore').click();await ready(page);
  check(await page.locator('#f-基地面積').inputValue()==='1000','emptying a field of a saved case still leaves a way back to the saved numbers');
  await page.evaluate(()=>{window.stale=true;dispatchEvent(new PageTransitionEvent('pageshow',{persisted:true}));});
  await page.waitForFunction(()=>!window.stale&&window.HomeWork,null,{timeout:60000});
  check(true,'a saved case brought back by the Back button is read again instead of overwriting newer edits');

  await page.goto(origin+'/BUILDER/evaluator.html');await page.waitForFunction(()=>!!document.getElementById('sampleBtn'));
  await page.locator('.uros-product-reference > summary').click();await page.getByRole('tab',{name:'匯入比對'}).click();
  await page.locator('#sampleBtn').click();
  check(/權利人清冊（\d+ 戶）/.test(await page.locator('#ownersBox').textContent())&&/門檻/.test(await page.locator('#ownersBox').textContent()),'an imported file shows its owner list');
  // 被擋下的子框會變成別的來源，讀不到網址；讀得到 briefing 就代表嵌進去了。
  const framed=await page.evaluate(()=>new Promise(done=>{
    const f=document.createElement('iframe');f.src='briefing.html';document.body.append(f);
    f.onload=()=>{try{done(f.contentWindow.location.pathname);}catch(e){done('blocked: '+e.name);}};
    setTimeout(()=>done('blocked: never loaded'),3000);
  }));
  check(framed.startsWith('blocked'),'a page without a policy cannot be framed to reach outside');

  page.on('dialog',d=>d.accept());
  await page.goto(origin+'/BUILDER/index.html');await page.evaluate(()=>{window.stale=true;});
  await page.locator('#more-menu > summary').click();await page.locator('#forget-all').click();
  await page.waitForFunction(()=>!window.stale&&window.HomeWork&&!Object.keys(localStorage).some(k=>k.startsWith('uros.')),null,{timeout:60000});
  check(await page.evaluate(()=>!CaseBus.savedCount()&&!CaseBus.activePid()),'clearing the device leaves no case keys behind');
  check(errors.length===0&&outside.length===0,'no unhandled errors or outside requests in the second review');
  await context.close();
}
try{
  browser=await chromium.launch({headless:true,...(process.env.PLAYWRIGHT_CHROMIUM_PATH?{executablePath:process.env.PLAYWRIGHT_CHROMIUM_PATH}:{})});
  const context=await browser.newContext({viewport:{width:1440,height:1000}}),page=await context.newPage(),errors=[],external=[];
  // Only the map sub-page may leave the site; verify_land.mjs checks what it sends.
  await context.route('https://**',r=>{if(!r.request().frame().url().endsWith('/land-map.html'))external.push(r.request().url());return r.fulfill({status:403,body:'blocked'});});
  page.on('pageerror',e=>{errors.push(e.message);console.error('PAGE ERROR',e.message);});
  await page.goto(origin+'/BUILDER/index.html');
  check(await page.locator('#ask-input').isVisible()&&await page.locator('#sec-place').isVisible()&&await page.locator('[role=tab]').count()===0,'first visit is one screen: ask box, place, development and market, no tabs');
  check(await blank(page)&&await page.locator('#results').isHidden(),'first visit starts with four empty numbers and no result grid');
  check(/基地面積、容積率、住宅單價、戶數/.test(await page.locator('#need').innerText()),'the page says which numbers are still missing');
  check(await page.locator('.brand svg').isVisible(),'brand icon rendered');
  await page.locator('#more-menu > summary').click();
  check(await page.locator('#more-menu a[href="overview.html"]').isVisible()&&
    await page.locator('#more-menu a[href="guide.html"]').isHidden(),'the menu shows case tools first and folds the old pages');
  await page.locator('.sbx-old > summary').click();
  check(await page.locator('#more-menu a[href="guide.html"]').isVisible()&&
    await page.locator('#more-menu a[href^="https://claude.ai/artifact/"][rel~="noopener"]').count()===1,'old and teaching pages stay reachable');
  await page.keyboard.press('Escape');
  check(await page.locator('#more-menu').getAttribute('open')===null,'the menu closes with Escape');
  await page.waitForFunction(()=>window.HomeCore&&HomeCore.ready(),null,{timeout:150000});
  check(await page.evaluate(()=>HomeWork.latest())===null&&await page.locator('#btn-go').isDisabled(),'nothing is calculated or saveable before the numbers are filled');
  await page.locator('#f-基地面積').fill('850');await page.locator('#f-容積率').fill('225');
  await page.waitForFunction(()=>/還差 住宅單價、戶數/.test(document.getElementById('need').textContent));
  check(await page.locator('#results').isHidden(),'a half-filled form still shows no result');
  await page.locator('#btn-sample').click();await ready(page);
  check(await page.locator('#f-基地面積').inputValue()==='850'&&await page.locator('#f-住宅單價').inputValue()!==''&&
    /住宅單價|附近新房子賣多少/.test(await page.locator('#premises').textContent()),'sample numbers only fill the gaps and are listed as not this site');
  await page.locator('#btn-reset').click();
  check(await blank(page)&&await page.locator('#results').isHidden(),'clearing empties the form and hides the result');
  await fill(page,[850,225,80,24]);await ready(page);
  check(await page.locator('#btn-go-label').innerText()==='儲存為案件'&&await page.locator('#btn-go svg').isVisible(),'one clear save action with its icon');
  check(await page.evaluate(()=>CaseBus.readStore().order.length)===0,'a preview creates no case');
  mkdirSync(artifacts,{recursive:true});await page.evaluate(()=>scrollTo(0,0));await page.screenshot({path:resolve(artifacts,'home-desktop.png'),fullPage:true});
  check(await contrast(page)>=4.5,'dark primary action has readable contrast');
  await page.screenshot({path:resolve(artifacts,'home-first-viewport.png')});
  await page.evaluate(()=>document.documentElement.setAttribute('data-theme','light'));
  await page.waitForTimeout(250);
  check(await page.locator('.brand svg').isVisible()&&await page.locator('#btn-go svg').isVisible(),'icons remain visible in the light theme');
  check(await contrast(page)>=4.5,'light primary action has readable contrast');
  await page.screenshot({path:resolve(artifacts,'home-light.png'),fullPage:true});
  await page.evaluate(()=>document.documentElement.setAttribute('data-theme','dark'));
  await page.waitForTimeout(250);
  for(const width of [390,320]){
    await page.setViewportSize({width,height:844});await page.evaluate(()=>scrollTo(0,0));
    check(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'home fits mobile '+width);
    check(await page.locator('#btn-go').evaluate(n=>n.getBoundingClientRect().height>=44),'primary action touch target at '+width);
    await page.screenshot({path:resolve(artifacts,'home-mobile-'+width+'.png'),fullPage:true});
    await page.screenshot({path:resolve(artifacts,'home-first-viewport-'+width+'.png')});
  }
  await page.setViewportSize({width:1440,height:1000});
  await page.evaluate(()=>document.documentElement.setAttribute('data-theme','dark'));
  await page.screenshot({path:resolve(artifacts,'home-dark.png'),fullPage:true});
  await page.locator('#btn-go').focus();await page.keyboard.press('Enter');
  await page.waitForURL('**/BUILDER/dashboard.html');await page.waitForFunction(()=>typeof CaseBus!=='undefined'&&!!CaseBus.activeRecord());
  check(await page.evaluate(()=>CaseBus.readStore().order.length)===1,'explicit save creates exactly one case');
  const saved=await page.evaluate(()=>({pid:CaseBus.activePid(),store:localStorage.getItem(CaseBus.KEY)}));
  await page.screenshot({path:resolve(artifacts,'home-created-site.png'),fullPage:true});
  check(await page.locator('#site-massing-host').count()===1,'newly created case renders its Workspace');
  await page.getByRole('link',{name:'案件工作區',exact:true}).click();
  await page.getByRole('link',{name:'前往建立案件',exact:true}).click();await page.waitForURL('**/BUILDER/index.html?new=1#entry');
  check(await blank(page),'Workspace create link starts blank');
  await page.goto(origin+'/BUILDER/index.html');
  check(await blank(page)&&await page.locator('#saved-line a[href="overview.html"]').isVisible(),'coming home starts blank and offers the open case as a link');
  const next=await context.newPage();await next.goto(origin+'/BUILDER/index.html');
  check(await blank(next)&&await next.evaluate(()=>CaseBus.activePid())===null&&/存有 1 件案件/.test(await next.locator('#saved-line').innerText()),'a new visitor in a new tab sees no previous case');
  for(const name of ['dashboard','evaluator','os-simulator','report','meeting']){
    await next.goto(origin+'/BUILDER/'+name+'.html');
    check(await next.evaluate(()=>CaseBus.activePid())===null,name+' does not reopen the previous case');
  }
  await next.goto(origin+'/BUILDER/overview.html');await next.locator('#overview-projects a').click();await next.waitForFunction(()=>typeof CaseBus!=='undefined'&&!!CaseBus.activeRecord());
  check(await next.locator('#overview-case').isVisible(),'a stored case opens when it is chosen');
  await next.locator('#overview-edit').click();await next.waitForURL('**/BUILDER/index.html#entry');await ready(next);
  check(await next.locator('#f-基地面積').inputValue()==='850'&&await next.locator('#btn-go-label').innerText()==='更新案件','editing a case loads its own numbers');
  await next.locator('#f-基地面積').fill('860');await next.locator('#btn-reset').click();
  check(await next.locator('#f-基地面積').inputValue()==='850','an edit can go back to the saved numbers');
  await next.close();
  check(await page.evaluate(()=>localStorage.getItem(CaseBus.KEY))===saved.store&&await page.evaluate(()=>CaseBus.activePid())===saved.pid,'new draft keeps the previous saved case intact');
  await fill(page,[1234,225,80,24]);await ready(page);
  await page.evaluate(()=>{window.restoreStorageWrite=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===CaseBus.KEY)throw new DOMException('Synthetic quota failure','QuotaExceededError');return window.restoreStorageWrite.call(this,k,v);};});
  await page.locator('#btn-go').click();
  check(page.url().includes('/index.html')&&await page.locator('#btn-go-label').innerText()==='再試一次儲存','failed save stays on the draft with a retry');
  check(await page.locator('#f-基地面積').inputValue()==='1234'&&(await page.locator('#prov').innerText()).includes('輸入仍保留'),'failed save retains inputs and gives readable feedback');
  check(await page.evaluate(()=>localStorage.getItem(CaseBus.KEY))===saved.store,'failed save never overwrites the saved case');
  await page.evaluate(()=>{Storage.prototype.setItem=window.restoreStorageWrite;delete window.restoreStorageWrite;});
  await page.locator('#btn-go').click();await page.waitForURL('**/BUILDER/dashboard.html');await page.waitForFunction(()=>typeof CaseBus!=='undefined'&&CaseBus.readStore().order.length===2);
  check(await page.evaluate(()=>CaseBus.activePid())!==saved.pid,'explicit retry saves the new case independently');
  const firstCase=await page.evaluate(pid=>JSON.stringify(CaseBus.readStore().projects[pid]),saved.pid);
  await page.goto(origin+'/BUILDER/index.html?new=1#entry');await fill(page,[850,225,80,24]);await ready(page);
  await page.locator('#btn-go').click();await page.waitForURL('**/BUILDER/dashboard.html');await page.waitForFunction(()=>typeof CaseBus!=='undefined'&&CaseBus.readStore().order.length===3);
  check(await page.evaluate(pid=>CaseBus.activePid()!==pid&&CaseBus.activeRecord().snap.input_hash===CaseBus.readStore().projects[pid].snap.input_hash,saved.pid),'identical inputs create distinct case identities, not distinct calculation fingerprints');
  check(await page.evaluate(pid=>JSON.stringify(CaseBus.readStore().projects[pid]),saved.pid)===firstCase,'identical-input creation preserves the original case exactly');
  check(errors.length===0,'home flow has no unhandled browser errors');
  check(external.length===0,'local icons and runtime require no external request');
  await sharedDevice(context,page);
  await context.close();
  await secondReview();

  const offline=await browser.newContext({viewport:{width:390,height:844}}),down=await offline.newPage();
  await offline.addInitScript(()=>{window.Worker=class{constructor(){throw Error('Worker blocked');}};});
  await down.goto(origin+'/BUILDER/index.html#work');await down.waitForFunction(()=>window.HomeCore&&HomeCore.failed());
  check(await down.locator('#results').isHidden()&&await down.locator('#btn-go').isDisabled(),'Core failure does not make an empty form saveable');
  await fill(down,[920,225,80,24]);await down.waitForFunction(()=>!document.querySelector('#btn-go').disabled);
  check((await down.locator('#btn-go').innerText()).includes('先儲存輸入'),'editing offline preserves the honest action label');
  check(await down.locator('#btn-go svg').isVisible(),'offline action retains its icon');
  await down.screenshot({path:resolve(artifacts,'home-offline.png'),fullPage:true});
  await down.evaluate(()=>{window.restoreStorageWrite=Storage.prototype.setItem;Storage.prototype.setItem=function(k,v){if(k===CaseBus.KEY)throw new DOMException('Synthetic quota failure','QuotaExceededError');return window.restoreStorageWrite.call(this,k,v);};});
  await down.locator('#btn-go').click();
  check(await down.locator('#btn-go-label').innerText()==='再試一次儲存','failed input-only save has an explicit retry action');
  await down.evaluate(()=>{Storage.prototype.setItem=window.restoreStorageWrite;delete window.restoreStorageWrite;});
  await down.locator('#btn-go').click();await down.waitForURL('**/BUILDER/dashboard.html');await down.waitForFunction(()=>typeof CaseBus!=='undefined'&&!!CaseBus.activeRecord());
  const pending=await down.evaluate(()=>CaseBus.activeRecord());
  check(pending.snap.input_hash.startsWith('pending:'),'input-only creation is not a fabricated Core snapshot');
  check(pending.engine.params.基地面積===920,'input-only save retains the entered fact');
  await down.goto(origin+'/BUILDER/index.html');await down.locator('#more-menu > summary').click();
  await down.locator('.sbx-old > summary').click();await down.locator('#btn-demo').click();await down.waitForURL('**/BUILDER/dashboard.html');await down.waitForFunction(()=>typeof CaseBus!=='undefined'&&!!CaseBus.activeRecord());
  check(await down.evaluate(pid=>{const s=CaseBus.readStore();return s.projects[pid]&&s.order.some(id=>s.projects[id].demo);},pending.pid),'explicit demo request preserves the user-created case');
  const missingDemo=await down.evaluate(()=>{const s=CaseBus.readStore(),id=s.order.find(p=>s.projects[p].demo);delete s.projects[id];s.order=s.order.filter(p=>p!==id);CaseBus.writeStore(s);localStorage.removeItem('uros.demo_seed_v');return id;});
  await down.reload();await down.waitForFunction(id=>typeof CaseBus!=='undefined'&&!!CaseBus.readStore().projects[id],missingDemo);
  check(await down.evaluate(pid=>CaseBus.readStore().projects[pid].snap.input_hash.startsWith('pending:'),pending.pid),'previously requested demo collection still upgrades without altering user cases');
  await down.goto(origin+'/BUILDER/index.html#demo');
  await down.locator('#demo-steps [data-step="site"]').click();
  await down.waitForFunction(()=>/無法使用/.test(document.getElementById('demo-out')?.textContent||''),null,{timeout:60000});
  check(!(await down.locator('#demo-out').innerText()).includes('萬元'),'Core failure shows no demo figures, only the reason');

  // ── 房市主題與示範街廓（Core 四步）──
  const sbx=await browser.newContext({viewport:{width:1440,height:900}}),home=await sbx.newPage(),sbxErrors=[],sbxExternal=[];
  await sbx.route('https://**',r=>{if(!r.request().frame().url().endsWith('/land-map.html'))sbxExternal.push(r.request().url());return r.fulfill({status:403,body:'blocked'});});
  home.on('pageerror',e=>sbxErrors.push(e.message));
  await home.goto(origin+'/BUILDER/index.html');
  const stageReady=()=>home.waitForFunction(()=>{try{return !!document.getElementById('sbx-frame').contentWindow.stageDiagnostics;}catch(e){return false;}},null,{timeout:60000});
  const stage=()=>home.evaluate(()=>document.getElementById('sbx-frame').contentWindow.stageDiagnostics());
  // Each poll judges one snapshot of the stage, so a slow camera move cannot race the check. The page's policy forbids eval, so the test runs here.
  const until=async fn=>{
    for(const end=Date.now()+30000;;await home.waitForTimeout(100)){
      const d=await stage();if(!d.moving&&fn(d))return;
      if(Date.now()>end)throw new Error('stage never reached: '+fn+' '+JSON.stringify(d).slice(0,300));
    }
  };
  const budget=async label=>{const d=await stage();check(d.calls>0&&d.calls<=16&&d.triangles>0&&d.triangles<8000&&d.pixelRatio<=1.5,'stage budget holds: '+label+' ('+d.calls+' calls, '+d.triangles+' triangles)');};
  check(!home.frames().some(f=>f.url().endsWith('/city-stage.html')),'the synthetic block is not loaded until someone asks for it');
  check(await home.locator('#sec-market [data-topic]').count()===7,'market list offers seven topics');
  await home.locator('#fold-trend > summary').click();
  await home.locator('#sec-market [data-topic="credit"]').click();await home.waitForFunction(()=>location.hash==='#credit');
  const credit=await home.locator('#pane-topic').innerText();
  check(credit.includes('2.125%')&&credit.includes('33.73%')&&/尚未收錄|補登/.test(credit),'a topic opens with its dated supplement note');
  check(await home.locator('#pane-topic a[target="_blank"]').evaluateAll(as=>as.length>0&&as.every(a=>/^https?:\/\//.test(a.getAttribute('href'))&&a.rel.includes('noopener'))),'market links open safely in a new tab');
  await home.locator('#pane-topic [data-back]').click();
  check(await home.locator('#pane-land').isVisible()&&await home.evaluate(()=>location.hash===''),'back returns to the main screen');
  await home.locator('#sec-market [data-topic="supply"]').click();
  check(await home.locator('#mk-chart svg path.c1').count()===1,'supply topic draws the dashboard series');
  await home.goBack();await home.waitForFunction(()=>!/supply/.test(location.hash));
  check(await home.locator('#pane-land').isVisible(),'browser Back leaves the topic');
  await home.goto(origin+'/BUILDER/index.html#renew');await home.reload();
  check((await home.locator('#pane-topic h1').innerText())==='老屋與延壽補助','topic deep link survives a reload');
  await home.goto(origin+'/BUILDER/index.html#paths');
  check((await home.locator('#pane-topic').innerText()).includes('五分之四')&&(await home.locator('#pane-topic').innerText()).includes('未逐條核驗'),'renewal routes are readable as text and marked unverified');
  await home.locator('#pane-topic [data-demo]').click();
  await stageReady();await until(d=>d.visiblePins.length===5);
  check(await home.evaluate(()=>typeof window.THREE==='undefined'&&!document.querySelector('script[src*="three"]')),'homepage itself never loads three.js; the 3D stage is a same-origin sub-page');
  check(await home.locator('#pane-demo').isVisible()&&await home.evaluate(()=>location.hash==='#demo'),'the demo block replaces the main screen');
  const painted=await home.evaluate(()=>document.getElementById('sbx-frame').contentWindow.stagePixelCheck());
  check(painted.different>painted.total*.2,'stage canvas is not blank');
  await budget('demo block');
  const idle=(await stage()).renders;await home.waitForTimeout(400);
  check((await stage()).renders===idle,'an idle stage renders nothing');
  for(const [path,box] of [['dangerous','weilao'],['urban','urban-tower']]){
    await home.locator('[data-path="'+path+'"]').click();
    await home.waitForFunction(b=>{const d=document.getElementById('sbx-frame').contentWindow.stageDiagnostics();return !d.moving&&d.boxes.some(x=>x.startsWith(b));},box);
    check((await home.locator('#pane-demo').innerText()).includes('未逐條核驗'),'path '+path+' redraws the block and marks its teaching facts as unverified');
  }
  await until(d=>d.visiblePins.includes('credit'));await home.frameLocator('#sbx-frame').locator('[data-pin="credit"]').click();
  await home.waitForFunction(()=>location.hash==='#credit');await until(d=>d.focus==='credit');
  check(await home.locator('#pane-topic').isVisible(),'a label on the model opens its topic and the camera follows');
  await home.locator('#pane-topic [data-back]').click();
  check(await home.locator('#pane-demo').isVisible(),'a topic opened from the model goes back to the model');

  await home.locator('#demo-steps [data-step="site"]').click();
  const done=()=>home.waitForFunction(()=>/已完成計算/.test(document.getElementById('demo-status')?.textContent||''),null,{timeout:150000});
  await done();
  const siteText=await home.locator('#demo-out').innerText();
  check(siteText.includes('11,520')&&!siteText.includes('容積超出'),'the demo shows Core allowance for the feasible tower');
  const storeBefore=await home.evaluate(()=>localStorage.getItem(CaseBus.KEY));
  await home.locator('#demo-floors').fill('23');
  await home.waitForFunction(()=>/紅色樓層/.test(document.getElementById('demo-out')?.textContent||''),null,{timeout:60000});
  check((await home.locator('#demo-out').innerText()).includes('容積超出'),'over-height design shows the Core warning verbatim');
  await until(d=>!!d.tower&&d.tower.floors===23&&d.boxes.includes('urban-over'));
  check(true,'the 3D stage previews the floors above the Core limit');await budget('over-height tower');
  await home.locator('#demo-fit').click();await done();await until(d=>!d.boxes.includes('urban-over'));
  check(true,'adopting the Core-feasible height clears the over-height preview');
  await home.locator('[data-next="product"]').click();await done();
  check(/總銷[\s\S]*萬元/.test(await home.locator('#demo-out').innerText()),'next-step button opens the product step with Core totals');
  await until(d=>d.boxes.includes('urban-tower-shared'));
  const split=(await stage()).split,burden=parseFloat(await home.locator('#demo-out .sbx-big b').first().innerText());
  check(Math.abs(split*100-burden)<.06,'the tower split repeats the Core burden ratio ('+burden+'%)');
  await home.locator('[data-preset="70,28"]').click();
  await home.waitForFunction(()=>/^70 /.test(document.getElementById('demo-price-v')?.textContent||''));await done();
  check(await home.locator('#demo-cost-v').innerText()==='28 萬／坪','market scenario presets set both prices and recompute');
  await home.locator('#demo-steps [data-step="people"]').click();await done();
  check(await home.locator('#demo-out tbody tr').count()===await home.evaluate(()=>DEMO_BLOCK.groups.length),'people step lists Core allocations for every owner group');
  await until(d=>d.boxes.includes('owner-floor'));check(true,"people step marks the chosen owner's old floor");
  await home.locator('#demo-steps [data-step="decision"]').click();await done();
  const verdict=(await home.locator('#demo-out').innerText()).match(/\b(GO|CAUTION|STOP)\b/);
  check(!!verdict&&((await stage()).flagText||'').includes(verdict[1]),'decision step shows the Core verdict in the card and on the model');
  check((await home.locator('#pane-demo').innerText()).includes('不進入計算'),'market reference beside the result is labelled as outside the calculation');
  check(await home.evaluate(()=>localStorage.getItem(CaseBus.KEY))===storeBefore,'the demo never writes a case');
  await home.locator('#demo-case').click();
  check(await home.locator('#pane-land').isVisible()&&await home.locator('#sbx-frame').isHidden(),'leaving the demo returns to the map');
  await home.evaluate(()=>window.postMessage({type:'builder-stage-pick',pin:'trend'},location.origin));await home.waitForTimeout(150);
  check(await home.evaluate(()=>location.hash!=='#trend'),'stage replies that do not come from the stage frame are ignored');
  const frame=home.frames().find(f=>f.url().endsWith('/city-stage.html')),before=JSON.stringify((await stage()).tower);
  await frame.evaluate(()=>window.postMessage({type:'builder-stage',tower:{floors:23,fit:19,typH:3.2}},'*'));await home.waitForTimeout(150);
  check(JSON.stringify((await stage()).tower)===before,'the stage ignores messages that do not come from the homepage');
  await home.evaluate(()=>document.getElementById('sbx-frame').contentWindow.postMessage({type:'builder-stage',scenario:'urban',tower:{floors:23.5,fit:19,typH:3.2},split:7,flag:{label:'<img src=x onerror=1>',value:'x'}},location.origin));
  await until(d=>d.scenario==='urban');const bad=await stage();
  check(bad.tower===null&&bad.split===null&&await frame.locator('img').count()===0,'out-of-range stage input is dropped and label text never becomes markup');
  await home.goto(origin+'/BUILDER/index.html#market');
  check(await home.locator('#sec-market h2').evaluate(n=>{const r=n.getBoundingClientRect();return r.top>=0&&r.top<innerHeight;}),'old section links still open at the matching section');
  await home.setViewportSize({width:390,height:844});
  for(const hash of ['','#demo','#supply']){
    await home.goto(origin+'/BUILDER/index.html'+hash);
    check(await home.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),'fits a phone: '+(hash||'main'));
  }
  check(sbxErrors.length===0,'homepage has no unhandled errors');
  check(sbxExternal.length===0,'the homepage itself makes no external request; only the map sub-page does');
  await sbx.close();

  // No WebGL: both 3D views explain themselves and the card keeps working.
  const flat=await browser.newContext({viewport:{width:1200,height:800}}),plain=await flat.newPage();
  await flat.addInitScript(()=>{const g=HTMLCanvasElement.prototype.getContext;HTMLCanvasElement.prototype.getContext=function(t,...a){return /webgl/.test(t)?null:g.call(this,t,...a);};});
  await flat.route('https://**',r=>r.abort());
  await plain.goto(origin+'/BUILDER/index.html');
  await plain.frameLocator('#map-frame').getByText('無法顯示 3D 地圖').waitFor({timeout:30000});
  await plain.locator('#ask-input').fill('板橋區 第二戶房貸成數');await plain.locator('#ask-input').press('Enter');
  check((await plain.locator('#ask-out').innerText()).includes('新北市板橋區')&&await plain.locator('#ask-out [data-open="credit"]').isVisible(),'without WebGL the ask box still answers');
  await plain.goto(origin+'/BUILDER/index.html#demo');await plain.reload();
  await plain.frameLocator('#sbx-frame').locator('#fallback:not([hidden])').waitFor({timeout:30000});
  check(await plain.locator('#demo-steps').isVisible(),'without WebGL the demo steps stay usable');
  await flat.close();
  console.log('HOME BROWSER: '+passed+' passed');
}finally{await browser?.close();await new Promise(r=>server.close(r));}
