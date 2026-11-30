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
const users = ['owner@example.test','second@example.test','reader@example.test','unknown@example.test'];
const roster = [['Google-адрес','ФИО сотрудника'],[users[0],'Примеров Иван Игоревич'],[users[1],'Примеров Иван Игоревич'],[users[2],'Тестова Анна Павловна'],[users[3],'Проверочный Михаил']];
const allowed = new Set(users.slice(0,3)), cached = new Map();
let caller = '', time = 10000, lookups = 0, busy = false;
const cache = {
  get: key => cached.get(key), put: (key,value,ttl) => {assert.equal(ttl,90);cached.set(key,value);},
  getAll: keys => Object.fromEntries(keys.filter(k=>cached.has(k)).map(k=>[k,cached.get(k)]))
};
const env = vm.createContext({
  Session: {getActiveUser:()=>({getEmail:()=>caller})},
  Utilities: {DigestAlgorithm:{SHA_256:'sha256'},Charset:{UTF_8:'utf8'},
    computeDigest:(alg,text,enc)=>crypto.createHash(alg).update(text,enc).digest(),base64EncodeWebSafe:b=>b.toString('base64url')},
  CacheService:{getScriptCache:()=>cache}, LockService:{getScriptLock:()=>({tryLock:()=>!busy,releaseLock(){}})},
  Sheets:{Spreadsheets:{Values:{get:(book,range)=>{
    assert.equal(book,'15jO2Z5AYdp-9qmd79XCVNQBIwvR3KZPxWVgJP5zV8-0');assert.equal(range,"'Участники Пульса'!A:B");lookups++;
    if(!allowed.has(caller))throw Error('Google refused access');return {values:roster};
  }}}}, Date:{now:()=>time}
});
vm.runInContext(run,env);
function call(account,action,id) {caller=account;return JSON.parse(JSON.stringify(env.pulsePresence(action,id)));}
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

function browser(account, readRoster=async()=>roster, fullNames=false) {
  const nodes=new Map(),events={},timers=new Map(),requests=[];
  let number=0, delayed=null;
  const element=()=>({dataset:{},attrs:{},events:{},textContent:'',children:[],addEventListener(n,f){this.events[n]=f;},
    setAttribute(k,v){this.attrs[k]=v;},querySelector(){return this.summary||(this.summary=element());},focus(){this.focused=true;},replaceChildren(...els){this.children=els;}});
  const win={ document:{getElementById(id){if(!nodes.has(id))nodes.set(id,element());return nodes.get(id);},createElement:element,addEventListener:(n,f)=>events[n]=f},
    addEventListener:(n,f)=>events[n]=f,renderHeaderAvatar(node,name){node.textContent=name;},AbortController,crypto,
    setTimeout:()=>++number,clearTimeout(){},setInterval(fn){timers.set(++number,fn);return number;},clearInterval:n=>timers.delete(n),
    async fetch(url,opt){
      assert.equal(url,'https://script.googleapis.com/v1/scripts/test-deployment-123456789:run');
      assert.equal(opt.credentials,'omit');assert.equal(opt.redirect,'error');
      const req=JSON.parse(opt.body);assert.equal(req.function,'pulsePresence');assert.equal(req.parameters.length,2);
      requests.push(req.parameters[0]);const result=call(account,...req.parameters);
      if(!fullNames){delete result.fullNames;delete result.self;}
      if(delayed&&req.parameters[0]==='ping')await delayed;
      return {ok:true,json:async()=>({done:true,response:{result}})};
    }
  };
  const api=connect(win,'test-deployment-123456789',readRoster);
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

  for(const account of ['owner','reader']){
    const events=[];const f=loginFixture({presence:{start:()=>events.push('start'),stop:()=>events.push('stop')}});
    await f.flush();assert.deepEqual(events,[]);
    if(account==='reader')f.account(f.user(users[2],'reader'));
    await f.el('login-btn').onclick();assert.equal(f.ctx.PulseAccess.admin,account==='owner');assert.equal(events.at(-1),'start');
    assert.equal(f.el('settings-button').hidden,account!=='owner');assert.equal(f.el('plans-button').hidden,false);
    assert.equal(f.el('auth-logout').title,account==='owner'?'o017ev@gmail.com':users[2]);
    f.events.pagehide();assert.equal(events.at(-1),'stop');f.events.pageshow({persisted:true});assert.equal(events.at(-1),'start');
    f.reader().token='';f.events.focus();assert.equal(events.at(-1),'stop');
    await f.ctx.PulseAccess.resume();assert.equal(events.at(-1),'start');
    f.error(new SheetsError('denied','Access revoked'));await f.ctx.PulseAccess.hasUpdate();assert.equal(events.at(-1),'stop');
    assert.equal(f.ctx.PulseAccess.ready,false);assert.equal(f.el('auth-logout').title,'Выход');
  }
  console.log('Presence: owner/reader, roster and live Sheets ACL, two tabs, aliases, expiry, leave ordering, offline, logout, account protection and scoped API passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
