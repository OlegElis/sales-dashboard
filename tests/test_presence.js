const assert = require('node:assert/strict');
const fs = require('node:fs');
const crypto = require('node:crypto');
const vm = require('node:vm');
const { connect } = require('../pulse-presence');
const { loginFixture } = require('./login_fixture');
const { SheetsError } = require('../pulse-sheets');
const manifest = JSON.parse(fs.readFileSync('presence/appsscript.json'));
assert.deepEqual(manifest.oauthScopes.sort(), ['https://www.googleapis.com/auth/drive.file','https://www.googleapis.com/auth/userinfo.email']);
assert.equal(manifest.executionApi.access, 'ANYONE');
const run = fs.readFileSync('presence/Code.gs','utf8');
const config = {window:{}}; vm.runInNewContext(fs.readFileSync('google-access-config.js','utf8'),config);
const users = [config.window.PULSE_GOOGLE_CONFIG.ownerEmail,'second@example.test','reader@example.test','unknown@example.test'];
const roster = [['Google-адрес','ФИО сотрудника'],[users[0],'Примеров Иван Игоревич'],[users[1],'Примеров Иван Игоревич'],[users[2],'Тестова Анна Павловна'],[users[3],'Проверочный Михаил']];
const allowed = new Set(users.slice(0,3)), cached = new Map();
let caller = '', time = 10000, lookups = 0, busy = false;
const cache = {
  get: key => cached.get(key), put: (key,value,ttl) => {assert.equal(ttl,90);cached.set(key,value);},
  getAll: keys => Object.fromEntries(keys.filter(k=>cached.has(k)).map(k=>[k,cached.get(k)]))
};
const properties = new Map();
const env = vm.createContext({
  PropertiesService:{getScriptProperties:()=>({getProperties:()=>Object.fromEntries(properties),setProperty:(key,value)=>properties.set(key,value)})},
  Session: {getActiveUser:()=>({getEmail:()=>caller})},
  Utilities: {getUuid:crypto.randomUUID,DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
    computeDigest:(alg,text,enc)=>crypto.createHash(alg).update(text,enc).digest(),base64EncodeWebSafe:b=>b.toString('base64url')},
  CacheService:{getScriptCache:()=>cache}, LockService:{getScriptLock:()=>({tryLock:()=>!busy,releaseLock(){}})},
  Sheets:{Spreadsheets:{Values:{get:(book,range)=>{
    assert.equal(book,'15jO2Z5AYdp-9qmd79XCVNQBIwvR3KZPxWVgJP5zV8-0');assert.equal(range,"'Участники Пульса'!A:B");lookups++;
    if(!allowed.has(caller))throw Error('Google refused access');return {values:roster};
  }}}}, Date:{now:()=>time}
});
vm.runInContext(run,env);
function call(account,...parameters) {caller=account;return JSON.parse(JSON.stringify(env.pulsePresence(...parameters)));}
const id=crypto.randomUUID(),other=crypto.randomUUID(),alias=crypto.randomUUID(),reader=crypto.randomUUID();
assert.deepEqual(call(users[0],'ping',id).names,['Примеров И.И.']);
assert.deepEqual(call(users[0],'ping',other).names,['Примеров И.И.']);
assert.deepEqual(call(users[1],'ping',alias).names,['Примеров И.И.']);
assert.deepEqual(call(users[2],'ping',reader).names,['Примеров И.И.','Тестова А.П.']);
assert.equal(lookups,4);
assert.equal(call(users[0],'leave',id).status,'left');
call(users[0],'ping',id); // Simulate a delayed request from the closed tab.
call(users[0],'leave',other);call(users[1],'leave',alias);
assert.deepEqual(call(users[2],'ping',reader).names,['Тестова А.П.']);
assert.ok(!call(users[3],'ping',crypto.randomUUID()).names,'A roster entry without actual file access sees nobody');
allowed.add('unlisted@example.test');assert.equal(call('unlisted@example.test','ping',reader).status,'denied');
assert.equal(call('','ping',reader).status,'denied');
assert.equal(call(users[0],'ping','bogus').status,'invalid');
busy=true;assert.equal(call(users[2],'ping',reader).status,'unavailable');busy=false;
assert.ok(!JSON.stringify([...cached]).includes('@')&&!JSON.stringify([...cached]).includes('Тестова'));
allowed.delete(users[2]);assert.ok(!call(users[2],'ping',reader).names);
time+=91000;assert.deepEqual(call(users[0],'ping',crypto.randomUUID()).names,['Примеров И.И.']);
allowed.add(users[2]);

// Minimal asynchronous IDB model. Separate browsers may share the profile store.
function profileDatabase(values) {
  return {open() {
    const open = {result:{close(){}, transaction(){
      const tx = {objectStore:()=>({get(key) {
        const request = {};
        queueMicrotask(()=>{request.result=values.get(key);request.onsuccess();queueMicrotask(()=>tx.oncomplete());});
        return request;
      }, put(value,key){values.set(key,value);}})};
      return tx;
    }}};
    queueMicrotask(()=>open.onsuccess());
    return open;
  }};
}
function browser(account, readRoster=async()=>roster, fullNames=false, storage=new Map(), onRevoked=()=>{}) {
  const nodes=new Map(),events={},timers=new Map(),requests=[];
  let number=0, delayed=null;
  const element=()=>({dataset:{},attrs:{},events:{},textContent:'',children:[],addEventListener(n,f){this.events[n]=f;},
    setAttribute(k,v){this.attrs[k]=v;},appendChild(el){this.children.push(el);},querySelector(){return this.summary||(this.summary=element());},focus(){this.focused=true;},replaceChildren(...els){this.children=els;}});
  const win={ document:{getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);},createElement:element,addEventListener:(n,f)=>events[n]=f},
    navigator:{userAgent:'Mozilla/5.0 (Macintosh; Intel Mac OS X) Chrome/130 Safari/537'},
    indexedDB:profileDatabase(storage),confirm:()=>true,
    addEventListener:(n,f)=>events[n]=f,renderHeaderAvatar(node,name){node.textContent=name;},AbortController,crypto,
    setTimeout:()=>++number,clearTimeout(){},setInterval(fn){timers.set(++number,fn);return number;},clearInterval:n=>timers.delete(n),
    async fetch(url,opt){
      assert.equal(url,'https://script.googleapis.com/v1/scripts/test-deployment-123456789:run');
      assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');
      const req=JSON.parse(opt.body);assert.equal(req.function,'pulsePresence');assert.ok(req.parameters.length===2 || fullNames && req.parameters.length===(req.parameters[0]==='disconnect'?4:3));
      requests.push(req.parameters[0]);const result=call(account,...(fullNames?req.parameters:req.parameters.slice(0,2)));
      if(!fullNames){delete result.protocol;delete result.fullNames;delete result.self;}
      if(delayed&&req.parameters[0]==='ping')await delayed;
      return {ok:true,json:async()=>({done:true,response:{result}})};
    }
  };
  const api=connect(win,'test-deployment-123456789',readRoster,onRevoked);
  return {api,win,nodes,events,requests,timers,delay(p){delayed=p;},list:()=>nodes.get('presence-list').children.map(el=>el.textContent)};
}
const settled=()=>new Promise(r=>setImmediate(r));
(async()=>{
  assert.equal(connect({},''),null);assert.equal(connect({},'https://elsewhere.example'),null);
  cached.clear();
  const o=browser(users[0]),r=browser(users[2]),s=browser(users[3]);
  o.api.start('test token',{email:users[0]});await settled();r.api.start('test token',{email:users[2]});await settled();
  assert.deepEqual(r.list(),['Примеров Иван Игоревич','Тестова Анна Павловна']);
  assert.equal(r.nodes.get('auth-avatar').textContent,'Тестова Анна Павловна');
  assert.equal(r.nodes.get('presence-label').textContent,'2 на сайте');
  const menu=r.nodes.get('presence-menu');
  menu.events.pointerenter({pointerType:'mouse'});assert.equal(menu.open,true);
  menu.events.keydown({key:'Escape'});assert.equal(menu.open,false);
  menu.events.pointerleave({pointerType:'mouse'});assert.equal(menu.open,false);
  await Promise.all([...o.timers.values()].map(fn=>fn()));assert.deepEqual(o.list(),r.list());
  s.api.start('test token');await settled();assert.deepEqual(s.list(),[]);
  r.events.offline();assert.deepEqual(r.list(),[]);await r.events.online();assert.equal(r.list().length,2);
  let resume;const later=new Promise(r=>{resume=r;});o.delay(later);
  const inFlight=[...o.timers.values()][0]();o.api.stop();resume();await inFlight;
  assert.equal(o.nodes.get('presence-menu').hidden,true);assert.deepEqual(o.list(),[]);
  allowed.delete(users[2]);await r.events.online();assert.deepEqual(r.list(),[]);r.api.stop();s.api.stop();
  assert.equal(r.timers.size,0);assert.ok(!r.requests.includes('write'));

  // Six online, four visible avatars, full hover roster. Identical initials do not choose a stranger's photo.
  const extras=['Третий','Четвёртый','Пятый','Шестой'].map((surname,i)=>['member'+i+'@example.test',surname+' Иван Петрович']);
  extras.forEach(([email])=>allowed.add(email));roster.push(...extras);
  allowed.add(users[2]);cached.clear();
  [users[0],users[2],...extras.map(x=>x[0])].forEach(email=>call(email,'ping',crypto.randomUUID()));
  let loads=0;
  const six=browser(users[0],async()=>{loads++;return [...roster,['ambiguous@example.test','Тестова Алла Петровна']];});
  six.api.start('six',{email:users[0]});await settled();
  assert.equal(six.nodes.get('presence-label').textContent,'6 на сайте');
  assert.equal(six.nodes.get('presence-avatars').children.length,5);
  assert.equal(six.nodes.get('presence-avatars').children[4].textContent,'+2');
  assert.equal(six.list().length,6);assert.ok(six.list().includes('Тестова А.П.'));
  await six.events.online();assert.equal(loads,1);six.api.stop();
  assert.deepEqual(six.nodes.get('presence-avatars').children,[]);
  let finish;const waiting=browser(users[0],()=>new Promise(resolve=>{finish=resolve;}));
  waiting.api.start('late',{email:users[0]});await settled();waiting.api.stop();finish(roster);await settled();
  assert.deepEqual(waiting.list(),[]);assert.ok(!waiting.nodes.has('auth-avatar'));

  const twin='homonym@example.test';
  roster.push([twin,'Тестова Алла Петровна']);allowed.add(twin);
  call(twin,'ping',crypto.randomUUID());call(users[2],'ping',crypto.randomUUID());
  let directLookups=0;
  const full=browser(users[2],async()=>{directLookups++;return [];},true);
  full.api.start('full',{email:users[2]});await settled();assert.equal(directLookups,0);
  assert.ok(full.list().includes('Тестова Алла Петровна')&&full.list().includes('Тестова Анна Павловна'));
  assert.equal(full.nodes.get('auth-avatar').textContent,'Тестова Анна Павловна');full.api.stop();

  // Server permissions, durable logout and compatibility during deployment.
  cached.clear(); properties.clear();
  const deviceA=crypto.randomUUID(),deviceB=crypto.randomUUID(),deviceC=crypto.randomUUID();
  const authInfo=(place,epoch=null)=>({version:2,place,epoch,browser:'Chrome',os:'macOS'});
  const ownerTab=crypto.randomUUID(), extraTab=crypto.randomUUID(), visitor=crypto.randomUUID(), visitor2=crypto.randomUUID();
  const ownerTicket=call(users[0],'ping',ownerTab,authInfo(deviceA)).epoch;
  call(users[0],'ping',extraTab,authInfo(deviceA));
  const aliasTab=crypto.randomUUID();
  const aliasTicket=call(users[1],'ping',aliasTab,authInfo(deviceB)).epoch;
  const visitorTicket=call(users[2],'ping',visitor,authInfo(deviceC)).epoch;
  const visitorSecond=call(users[2],'ping',visitor2,authInfo(deviceB));
  assert.equal(visitorSecond.workplaceCount,3,'A profile shared by different people only counts once in the header');
  assert.deepEqual(visitorSecond.members.map(m=>m.count),[2,2]);
  assert.ok(!visitorSecond.members[0].places&&!visitorSecond.members.some(m=>m.target));
  assert.ok(visitorSecond.members[1].places.every(p=>!p.target));
  const ownerInfo=authInfo(deviceA,ownerTicket);
  const ownerList=()=>call(users[0],'ping',ownerTab,ownerInfo);
  const members=ownerList().members;
  assert.equal(members[0].target,undefined);
  assert.equal(members[0].places.find(p=>p.current).target,undefined);
  const remotePlace=members[0].places.find(p=>!p.current).target;
  const endAll=members[1].target;
  assert.equal(call(users[1],'disconnect',aliasTab,authInfo(deviceB,aliasTicket),endAll).status,'denied','An alias sharing the owner name has reader rights');
  assert.equal(call(users[0],'disconnect',ownerTab,ownerInfo,{...remotePlace,place:deviceA}).status,'denied');
  assert.equal(call(users[0],'disconnect',ownerTab,ownerInfo,{...remotePlace,place:null}).status,'denied');
  assert.equal(call(users[0],'disconnect',ownerTab,ownerInfo,remotePlace).status,'disconnected');
  assert.deepEqual(ownerList().members.map(m=>m.count),[1,2]);
  assert.equal(call(users[1],'ping',aliasTab,authInfo(deviceB,aliasTicket)).status,'revoked');
  assert.equal(call(users[2],'ping',visitor2,authInfo(deviceB,visitorSecond.epoch)).status,'ok','A different person using this profile stays signed in');
  assert.equal(call(users[0],'disconnect',ownerTab,ownerInfo,endAll).status,'disconnected');
  cached.clear();
  assert.equal(call(users[2],'ping',visitor,authInfo(deviceC,visitorTicket)).status,'revoked');
  assert.equal(call(users[2],'ping',visitor2,authInfo(deviceB,visitorSecond.epoch)).status,'revoked');
  assert.equal(call(users[1],'ping',crypto.randomUUID(),authInfo(deviceB,aliasTicket)).status,'revoked','Resuming with a new tab id must keep the original admission');
  assert.equal(ownerList().members.length,1);
  const newTicket=call(users[2],'ping',crypto.randomUUID(),authInfo(deviceC)).epoch;
  assert.notEqual(newTicket,visitorTicket,'Fresh sign-in is admitted');
  assert.equal(call(users[0],'disconnect',ownerTab,ownerInfo,endAll).status,'stale','A repeated command must not end a fresh sign-in');
  const oldTab=crypto.randomUUID();
  call(users[2],'ping',oldTab);
  const mixed=ownerList();assert.equal(mixed.workplaceCount,null);assert.equal(mixed.members[1].count,null);
  assert.equal(mixed.members[1].legacy,true);assert.equal(mixed.members[1].target,undefined);
  call(users[2],'leave',oldTab);
  call(users[2],'ping',crypto.randomUUID(),authInfo(null));
  assert.equal(ownerList().members[1].count,null,'No estimated profile counts when storage is unavailable');
  assert.ok(ownerList().members[1].target,'An updated session without storage can be signed out as part of the person');
  assert.ok(!JSON.stringify([...properties]).includes('@')&&!JSON.stringify([...properties]).includes('Тестова'));

  // Normal UI: two tabs on one profile, a second profile, reader permissions, cancel, confirm, re-login.
  cached.clear();properties.clear();
  const shared=new Map(), readerProfile=new Map(), secondProfile=new Map(), kicked=[];
  const admin=browser(users[0],undefined,true,shared);
  const employee=browser(users[2],undefined,true,readerProfile,()=>kicked.push('first'));
  const otherWindow=browser(users[2],undefined,true,readerProfile,()=>kicked.push('same'));
  const otherDevice=browser(users[2],undefined,true,secondProfile,()=>kicked.push('second'));
  for(const [client,account] of [[admin,users[0]],[employee,users[2]],[otherWindow,users[2]],[otherDevice,users[2]]]){
    client.api.start('token',{email:account});await settled();
  }
  await admin.events.online();
  assert.equal(admin.nodes.get('presence-label').textContent,'2 на сайте (3)');
  assert.deepEqual(admin.list(),['Примеров Иван Игоревич','Тестова Анна Павловна (2)']);
  const findButtons=node=>[...(node.type==='button'?[node]:[]),...node.children.flatMap(findButtons)];
  const getEmployeeRow=()=>admin.nodes.get('presence-list').children[1];
  assert.equal(findButtons(getEmployeeRow()).length,3,'One all-places action and two individual actions');
  assert.equal(findButtons(employee.nodes.get('presence-list')).length,0);
  const placeRows=getEmployeeRow().children.filter(n=>n.className==='presence-place');
  assert.equal(placeRows.length,2);assert.notEqual(placeRows[0].textContent,placeRows[1].textContent,'Identical browser/OS combinations can be distinguished');
  const remote=placeRows.find(n=>n.textContent.includes(secondProfile.get('workplace').slice(0,6)));
  let confirmation='';admin.win.confirm=msg=>{confirmation=msg;return false;};
  await findButtons(remote)[0].events.click();assert.ok(confirmation.includes('Тестова Анна Павловна'));assert.ok(!admin.requests.includes('disconnect'));
  // A bfcache page can be absent at command time, then reappear using its original admission.
  otherWindow.api.pause();
  admin.win.confirm=()=>true;
  await findButtons(remote)[0].events.click();await otherDevice.events.online();
  assert.deepEqual(kicked,['second']);assert.equal(otherDevice.nodes.get('presence-menu').hidden,true);
  await employee.events.online();assert.equal(employee.nodes.get('presence-menu').hidden,false);
  await findButtons(getEmployeeRow()).find(b=>b.textContent==='Завершить все').events.click();
  await employee.events.online();
  otherWindow.api.start('token',{email:users[2]});await settled();
  assert.deepEqual(kicked,['second','first','same']);
  otherDevice.api.start('new login',{email:users[2]});await settled();await admin.events.online();
  assert.equal(otherDevice.nodes.get('presence-menu').hidden,false);assert.equal(admin.list().length,2);

  // The real login controller must lock the report, clear the cache, sign out and allow explicit re-entry.
  let forceExit;
  const sessionFixture=loginFixture({presence:(win,deployment,read,onRevoked)=>{
    forceExit=onRevoked;return {start(){},stop(){}};
  }});
  await sessionFixture.flush();sessionFixture.account(sessionFixture.user(users[2],'reader'));
  await sessionFixture.el('login-btn').onclick();
  await forceExit();
  assert.equal(sessionFixture.ctx.PulseAccess.ready,false);assert.equal(sessionFixture.ctx.PulseAccess.user,null);
  assert.equal(sessionFixture.reader().token,'');assert.ok(sessionFixture.stats().cacheClears>0);
  await sessionFixture.emit(null);assert.match(sessionFixture.el('login-error').textContent,/Владелец завершил/);
  await sessionFixture.el('login-btn').onclick();assert.equal(sessionFixture.ctx.PulseAccess.ready,true);

  for(const account of ['owner','reader']){
    const events=[];const f=loginFixture({presence:{start:()=>events.push('start'),stop:()=>events.push('stop')}});
    await f.flush();assert.deepEqual(events,[]);
    if(account==='reader')f.account(f.user(users[2],'reader'));
    await f.el('login-btn').onclick();assert.equal(f.ctx.PulseAccess.admin,account==='owner');assert.equal(events.at(-1),'start');
    assert.equal(f.el('settings-button').hidden,account!=='owner');assert.equal(f.el('plans-button').hidden,false);
    assert.equal(f.el('auth-logout').title,account==='owner'?'o017ev@gmail.com':users[2]);
    f.events.pagehide({persisted:false});assert.equal(events.at(-1),'stop');f.events.pageshow({persisted:true});assert.equal(events.at(-1),'start');
    f.reader().token='';f.events.focus();assert.equal(events.at(-1),'stop');
    await f.ctx.PulseAccess.resume();assert.equal(events.at(-1),'start');
    f.error(new SheetsError('denied','Access revoked'));await f.ctx.PulseAccess.hasUpdate();assert.equal(events.at(-1),'stop');
    assert.equal(f.ctx.PulseAccess.ready,false);assert.equal(f.el('auth-logout').title,'Выход');
  }
  console.log('Presence: roster and ACL, aliases, tabs and profiles, owner-only per-place and per-person logout, legacy clients, stale commands, cache eviction, resumed pages and explicit re-entry passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
