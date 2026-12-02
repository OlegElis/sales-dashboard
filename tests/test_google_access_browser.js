// Local browser acceptance. Firebase, Picker and Sheets are replaced before
// navigation; the test cannot sign in to or change a working Google project.
const fs=require('node:fs'),assert=require('node:assert/strict'),cp=require('node:child_process');
const {chromium}=require(process.env.PLAYWRIGHT_MODULE||'/Users/oleg/.npm/_npx/db89d7302a373f10/node_modules/playwright');
const S=require('../pulse-sheets');
const feed=JSON.parse(fs.readFileSync('out/legacy-pulse-feed.json','utf8'));
const matrix=S.normalize([feed.headers,...feed.rows],33);
const settings=fs.readFileSync('out/google-access/settings.tsv','utf8').trimEnd().split('\n').map(r=>r.replace(/\r$/,'').split('\t'));
const baseline=require('./dashboard_fixture').dashboard(cp.execFileSync('git',['show','6587d67:dashboard.html'],{encoding:'utf8'}));
baseline.run('receiveSharedSettings('+fs.readFileSync('out/google-access/settings-source.json','utf8')+');activeYears.clear();activeYear=2026;activeMonths=new Set([11]);selectedMops=new Set(allMops);render();');
const expected=baseline.json('({deals:capture.totalDeals,sum:capture.totalSum})');
const root='http://127.0.0.1:8137';
const authMock=`(()=>{
 let callback;window.testAuth={email:'employee@example.test',uid:'employee',action:'ok',calls:0,scopes:[]};
 const user=()=>({uid:testAuth.uid,email:testAuth.email,emailVerified:true,reauthenticateWithPopup:provider=>auth.signInWithPopup(provider)});
 const auth={setPersistence:async()=>{},onAuthStateChanged(cb){callback=cb;cb(null);},async signInWithPopup(provider){
  testAuth.calls++;testAuth.scopes=provider.scopes;
  if(testAuth.action==='cancel')throw {code:'auth/popup-closed-by-user'};
  if(testAuth.action==='refuse')return {user:user(),credential:{}};
  const u=user();await callback(u);return {user:u,credential:{accessToken:'test-token'}};
 },signOut:async()=>callback(null)};
 testAuth.change=u=>callback(u);
 window.firebase={initializeApp(){},auth:Object.assign(()=>auth,{Auth:{Persistence:{SESSION:'session'}},GoogleAuthProvider:class{constructor(){this.scopes=[];}addScope(s){this.scopes.push(s);}setCustomParameters(){}}})};
 window.testPicker={action:'picked',calls:0};
 window.google={picker:{Action:{PICKED:'picked',CANCEL:'cancel'},ViewId:{SPREADSHEETS:'sheets'},DocsView:class{setIncludeFolders(){return this;}setQuery(){return this;}},PickerBuilder:class{
  addView(){return this;}setOAuthToken(){return this;}setDeveloperKey(){return this;}setAppId(){return this;}setOrigin(){return this;}setLocale(){return this;}setTitle(){return this;}setCallback(cb){this.cb=cb;return this;}
  build(){return {setVisible:visible=>{if(!visible)return;testPicker.calls++;if(testPicker.action==='hold')return;setTimeout(()=>this.cb({action:testPicker.action,docs:[{id:testPicker.wrong?'another-book':PULSE_GOOGLE_CONFIG.sheetId}]}),10);}};}
 }}};
})();`;
(async()=>{
 const hash=await S.digest(matrix),meta=[S.META_HEADERS,[hash,'28.11.2026',matrix.length,33,hash,1,'RawData_Pulse_B24']];
 const browser=await chromium.launch({headless:true,channel:'chrome'});
 try{
  const context=await browser.newContext({viewport:{width:1440,height:900},timezoneId:'Asia/Novosibirsk'});
  const page=await context.newPage();page.setDefaultTimeout(15000);await page.clock.install({time:new Date('2026-11-28T12:00:00+07:00')});
  let denied=false,onceDenied=false,unauthorized=false,count=0,active=0,maxActive=0;const errors=[],logs=[],requests=[];
  page.on('pageerror',e=>errors.push(e.message));
  page.on('console',m=>{if(m.type()==='info'&&m.text().includes('Пульс: загрузка'))logs.push(m.text());if(m.type()==='error'&&!/Failed to load resource.*(?:401|403)/.test(m.text()))errors.push(m.text());});
  // Only the two modules replaced by this offline fixture have different bytes.
  await context.route(root+'/dashboard.html',route=>{
    const html=fs.readFileSync('dashboard.html','utf8').replace(/(<script src="(?:pulse-sheets|google-access-config)\.js[^"]*") integrity="[^"]+"/g,'$1');
    return route.fulfill({contentType:'text/html',body:html});
  });
  await context.route('https://www.gstatic.com/firebasejs/**',r=>r.fulfill({contentType:'application/javascript',body:r.request().url().includes('firebase-app-')?authMock:''}));
  await context.route(url=>url.origin===root&&url.pathname==='/google-access-config.js',async r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync('google-access-config.js','utf8').replace(/pickerApiKey:'[^']*'/,"pickerApiKey:'test-picker-key'").replace(/presenceDeploymentId:'[^']*'/,"presenceDeploymentId:''")}));
  await context.route(url=>url.origin===root&&url.pathname==='/pulse-sheets.js',r=>r.fulfill({contentType:'application/javascript',body:fs.readFileSync('pulse-sheets.js','utf8')+'\n{const Reader=PulseSheets.Reader;PulseSheets.Reader=class extends Reader{constructor(...args){super(...args);window.testReader=this;}};}'}));
  await context.route('https://sheets.googleapis.com/**',async route=>{
   const req=route.request(),url=new URL(req.url());requests.push(req.method());count++;
   assert.equal(req.method(),'GET');assert.equal(req.headers().authorization,'Bearer test-token');assert.ok(!url.searchParams.has('key'));
   if(denied||onceDenied||unauthorized){onceDenied=false;return route.fulfill({status:unauthorized?401:403,contentType:'application/json',body:JSON.stringify({error:{status:'PERMISSION_DENIED'}})});}
   if(!url.pathname.endsWith('/values:batchGet')){
     assert.equal(url.searchParams.get('fields'),'sheets(properties(title))');
     return route.fulfill({json:{sheets:['_Pulse_Revision','Настройки_Пульса','RawData_Pulse_B24','Планы','Параметры ЗП'].map(title=>({properties:{title}}))}});
   }
   const ranges=url.searchParams.getAll('ranges');let values;
   if(ranges[0].includes('_Pulse_Revision')){
     assert.deepEqual(ranges,["'_Pulse_Revision'!A1:G2","'Настройки_Пульса'!A1:D2000","'Планы'!A:D","'Параметры ЗП'!A:D"]);
     values=[{values:meta},{values:settings},{values:[]},{values:[]}];
   }
   else{const [,start,end]=ranges[0].match(/!A(\d+):AG(\d+)/);active++;maxActive=Math.max(maxActive,active);await new Promise(r=>setTimeout(r,30));active--;values=[{values:matrix.slice(+start-1,+end)}];}
   await route.fulfill({contentType:'application/json',body:JSON.stringify({valueRanges:values})});
  });
  // Disallow unexpected identity/database/Drive traffic from the browser.
  await context.route(/(?:firebaseio\.com|firebasedatabase\.app|identitytoolkit\.googleapis\.com|securetoken\.googleapis\.com|accounts\.google\.com|www\.googleapis\.com)\//,r=>{errors.push('Unexpected live request: '+new URL(r.request().url()).hostname);return r.abort();});
  await page.goto(root+'/dashboard.html',{waitUntil:'networkidle'});
  await page.evaluate(()=>{Chart.defaults.animation=false;});
  console.log('Browser: login page loaded');
  const cacheCount=()=>page.evaluate(async()=>{const db=await new Promise((resolve,reject)=>{const q=indexedDB.open('pulseSheets',1);q.onupgradeneeded=()=>q.result.createObjectStore('snapshot');q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});try{return await new Promise((resolve,reject)=>{const q=db.transaction('snapshot').objectStore('snapshot').count();q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);});}finally{db.close();}});
  const visible=async selector=>page.locator(selector).isVisible();
  const ready=async()=>page.waitForFunction(()=>PulseAccess.ready&&allRows.length>0&&document.getElementById('login-screen').style.display==='none');
  const login=async()=>{await page.locator('#login-btn').click();await ready();};
  const totals=()=>page.evaluate(()=>({deals:scoreboardState.totalDeals,sum:scoreboardState.totalSum,rows:allRows.length,board:document.getElementById('board-deals').textContent}));
  assert.equal(count,0);assert.equal(await page.evaluate(()=>allRows.length),0);assert.equal(await cacheCount(),0);
  await page.keyboard.press('Tab');assert.equal(await page.evaluate(()=>document.activeElement.id),'login-btn');
  await page.screenshot({path:'out/google-access/login-desktop.png'});
  await login();console.log('Browser: report loaded');assert.equal(count,4+Math.ceil(matrix.length/2000));assert.equal(maxActive,4);assert.equal(await cacheCount(),1);
  assert.deepEqual(await page.evaluate(()=>testAuth.scopes),[S.SCOPE]);assert.equal(await visible('#google-session-banner'),false);
  const first=await totals();assert.equal(first.deals,expected.deals);assert.equal(first.sum,expected.sum);
  assert.equal(await page.locator('#settings-button').isVisible(),false);
  assert.equal(await page.locator('#plans-button').isVisible(),true);
  for(const width of [1100,1440,1920]){
    await page.setViewportSize({width,height:900});
    const geometry=await page.locator('header.cockpit-header').evaluate(header=>{
      const box=selector=>header.querySelector(selector).getBoundingClientRect();
      const controls=box('.sb-row1'),calendar=box('#heartbeat-area');
      return {buttonHeight:box('#auth-logout').height,right:header.getBoundingClientRect().right-box('#auth-logout').right,
        rowHeight:controls.height,gap:box('.pulse-record').top-controls.bottom,graph:calendar.height,
        sideBySide:box('.scoreboard-grid').right<=calendar.left};
    });
    assert.equal(geometry.buttonHeight,32);assert.equal(geometry.rowHeight,32);assert.equal(geometry.graph,50);
    assert.ok(geometry.right>=0&&geometry.right<=18&&geometry.gap>=12&&geometry.sideBySide,'Both header rows fit at '+width);
    for(const reducedMotion of ['no-preference','reduce']){
      await page.emulateMedia({reducedMotion});
      const live=await page.locator('#board-live').evaluate(badge=>{
        const dot=badge.querySelector('i'),b=badge.getBoundingClientRect(),d=dot.getBoundingClientRect();
        return {size:[d.width,d.height],offset:(d.top+d.bottom-b.top-b.bottom)/2,
          image:getComputedStyle(dot).backgroundImage!=='none',color:getComputedStyle(dot).backgroundColor};
      });
      assert.deepEqual(live.size,[6,6]);
      assert.ok(Math.abs(live.offset)<=0.5,'LIVE dot is off center at '+width+' px ('+reducedMotion+'): '+live.offset);
      assert.equal(live.image,reducedMotion==='no-preference');
      if(reducedMotion==='reduce')assert.notEqual(live.color,'rgba(0, 0, 0, 0)');
    }
  }
  await page.emulateMedia({reducedMotion:'no-preference'});
  await page.setViewportSize({width:1440,height:900});
  await page.emulateMedia({media:'print'});
  assert.equal(await page.locator('#board-live').isVisible(),false);
  const markerOffset=await page.locator('#heartbeat-calendar').evaluate(calendar=>{
    const marker=calendar.querySelector('.pulse-today').getBoundingClientRect();
    const day=calendar.querySelector('#day-btns .today').getBoundingClientRect();
    return marker.left-(day.left+day.width/2);
  });
  assert.ok(Math.abs(markerOffset)<1,'Printed today marker must align with its own date: '+markerOffset+' px');
  await page.emulateMedia({media:'screen'});
  await page.locator('#plans-button').click();
  assert.equal(await page.locator('#plans-dialog').isVisible(),true);
  assert.equal(await page.locator('#plans-save').isVisible(),false);
  await page.keyboard.press('Escape');
  const beforeCache=count;await page.evaluate(()=>init(true));assert.equal(count,beforeCache+2);assert.deepEqual(await totals(),first);
  await page.clock.setSystemTime(new Date('2026-11-28T13:01:00+07:00'));
  const beforeFocus=count;await page.evaluate(()=>window.dispatchEvent(new Event('focus')));
  await page.waitForFunction(()=>!document.getElementById('google-session-banner').hidden);
  assert.equal(count,beforeFocus);assert.deepEqual(await totals(),first);assert.equal(await cacheCount(),1);
  await page.screenshot({path:'out/google-access/expired-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'out/google-access/expired-mobile.png'});
  const banner=await page.locator('#google-session-banner').boundingBox();assert.ok(banner.x>=0&&banner.x+banner.width<=391);
  await page.evaluate(()=>{testAuth.action='cancel';});await page.locator('#google-resume').click();assert.deepEqual(await totals(),first);
  await page.evaluate(()=>{testAuth.action='ok';});await page.locator('#google-resume').click();
  try{await page.waitForFunction(()=>document.getElementById('google-session-banner').hidden);}catch(e){console.log('Resume diagnostics',await page.evaluate(()=>({auth:testAuth.calls,ready:PulseAccess.ready,token:!!testReader.token,now:Date.now(),readerNow:testReader.now(),expires:testReader.expiresAt,message:document.getElementById('google-session-message').textContent,login:document.getElementById('login-error').textContent})),errors);throw e;}
  assert.deepEqual(await totals(),first);
  // A server-side 401 uses the same resume state, without clearing a report.
  unauthorized=true;await page.evaluate(()=>PulseAccess.hasUpdate());assert.equal(await visible('#google-session-banner'),true);assert.deepEqual(await totals(),first);
  unauthorized=false;await page.locator('#google-resume').click();await page.waitForFunction(()=>document.getElementById('google-session-banner').hidden);
  // Revoked access clears real IndexedDB and visible data, not just an overlay.
  denied=true;await page.evaluate(()=>PulseAccess.hasUpdate());assert.equal(await page.evaluate(()=>allRows.length),0);assert.equal(await cacheCount(),0);
  assert.match(await page.locator('#login-error').textContent(),/employee@example.test нет доступа/);
  assert.equal(await page.locator('#rtbody').innerText(),'');await page.screenshot({path:'out/google-access/denied-mobile.png'});
  await page.setViewportSize({width:1440,height:900});await page.screenshot({path:'out/google-access/denied-desktop.png'});
  denied=false;await login();assert.equal(await cacheCount(),1);
  await page.evaluate(()=>PulseAccess.logout());assert.equal(await cacheCount(),0);assert.equal(await page.evaluate(()=>allRows.length),0);
  // Initial file grant: only the exact requested spreadsheet can be accepted.
  onceDenied=true;await login();assert.equal(await page.evaluate(()=>testPicker.calls),1);
  await page.evaluate(()=>PulseAccess.logout());onceDenied=true;await page.evaluate(()=>{testPicker.wrong=true;});await page.locator('#login-btn').click();
  await page.waitForFunction(()=>!document.getElementById('login-btn').disabled);assert.match(await page.locator('#login-error').textContent(),/другая таблица/);assert.equal(await cacheCount(),0);
  await page.evaluate(()=>{testPicker.wrong=false;testPicker.action='cancel';});onceDenied=true;await page.locator('#login-btn').click();
  await page.waitForFunction(()=>document.getElementById('login-screen').dataset.state==='denied');assert.equal(await page.evaluate(()=>allRows.length),0);
  await page.evaluate(()=>{testPicker.action='hold';});onceDenied=true;await page.locator('#login-btn').click();
  await page.waitForFunction(()=>testPicker.calls===4);await page.evaluate(()=>PulseAccess.logout());
  await page.waitForFunction(()=>!document.getElementById('login-btn').disabled);
  await page.evaluate(()=>{testPicker.action='picked';testAuth.action='refuse';});await page.locator('#login-btn').click();
  await page.waitForFunction(()=>!document.getElementById('login-btn').disabled);assert.match(await page.locator('#login-error').textContent(),/Разрешение Google/);
  await page.screenshot({path:'out/google-access/refused-desktop.png'});
  await page.setViewportSize({width:390,height:844});await page.screenshot({path:'out/google-access/refused-mobile.png'});
  await page.evaluate(()=>PulseAccess.logout());await page.screenshot({path:'out/google-access/login-mobile.png'});
  await page.emulateMedia({reducedMotion:'reduce'});assert.equal(await page.locator('.login-pulse-comet').evaluate(n=>getComputedStyle(n).display),'none');
  // The repeated sign-ins share the production 40-reads-per-minute budget.
  // Start the final independent account-switch case in the next minute of the test clock.
  await page.clock.fastForward(61000);
  await page.evaluate(()=>{testAuth.action='ok';});await login();
  const oldCount=count;
  await page.evaluate(()=>testAuth.change({uid:'other',email:'other@example.test',emailVerified:true}));
  assert.equal(await page.evaluate(()=>allRows.length),0);assert.equal(await cacheCount(),0);assert.equal(count,oldCount);
  assert.deepEqual(errors,[]);assert.ok(logs.some(s=>s.includes('cache: true')));assert.ok(requests.every(m=>m==='GET'));
  const report={totals:first,concurrentReads:maxActive,consoleErrors:errors,scope:S.SCOPE,checks:['no pre-login data','native IndexedDB cache hit','expiry/focus no request','401 preserves report','403 clears report and cache','logout','account change','Picker grant/wrong file/cancel/close','permission refusal','reader Plans, hidden Settings','1100/1440/1920 header','390px banner'],screenshots:8};
  fs.writeFileSync('out/google-access/browser-check.json',JSON.stringify(report,null,2)+'\n');
  console.log('Browser: '+report.checks.join(', ')+'; 8 screenshots; no page errors.');
 }finally{await browser.close();}
})().catch(e=>{console.error(e);process.exitCode=1;});
