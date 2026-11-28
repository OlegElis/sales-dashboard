const assert=require('node:assert/strict'),fs=require('node:fs');
const S=require('../pulse-sheets');
const config={sheetId:'test-book',dataSheet:'RawData_Pulse_B24',revisionSheet:'_Pulse_Revision',settingsSheet:'Настройки_Пульса'};
const settings=[['section','period','key','value'],...Object.entries({deals:16,avgCheck:225000,conv1:25,conv24:65,total:100}).map(([k,v])=>['planDefault','',k,v]),['productPlans','2026-11','ВКИ',0],['productPlans','2026-12','ВКИ',''],['startDates','','Сотрудник','01.02.2020']];
function memoryCache(){let record=null;return {get:async()=>record,put:async(v,valid)=>{if(valid())record=structuredClone(v);},clear:async()=>{record=null;},peek:()=>record};}
(async()=>{
  const source=JSON.parse(fs.readFileSync(process.env.PULSE_FEED||'out/legacy-pulse-feed.json'));
  const matrix=S.normalize([source.headers,...source.rows],33),hash=await S.digest(matrix);
  const meta=[S.META_HEADERS,[hash,'28.11.2026',matrix.length,33,hash,1,config.dataSheet]];
  let count=0,active=0,maxActive=0,failStatus=0,metaCalls=0,change=false,clock=Date.now();const logs=[],cache=memoryCache();
  const fetch=async(url,options)=>{
    assert.equal(options.method,'GET');assert.equal(options.headers.Authorization,'Bearer google-token');assert.ok(!url.includes('key='));
    count++;active++;maxActive=Math.max(maxActive,active);await new Promise(r=>setTimeout(r,2));active--;
    if(failStatus)return{ok:false,status:failStatus,json:async()=>({error:{status:'PERMISSION_DENIED'}})};
    const ranges=new URL(url).searchParams.getAll('ranges');
    if(ranges[0].includes(config.revisionSheet)){
      metaCalls++;const current=structuredClone(meta);if(change&&metaCalls%2===0)current[1][0]=current[1][4]='b'.repeat(64);
      return {ok:true,json:async()=>({valueRanges:[{values:current},{values:settings}]})};
    }
    const [,from,to]=ranges[0].match(/!A(\d+):AG(\d+)/);
    return {ok:true,json:async()=>({valueRanges:[{values:matrix.slice(+from-1,+to)}]})};
  };
  let expired=0;const reader=new S.Reader(config,{fetch,cache,now:()=>clock,log:v=>logs.push(v),onExpired:()=>expired++});
  reader.setSession({uid:'owner'},'google-token');
  const [feed,again]=await Promise.all([reader.load(),reader.load()]);assert.equal(feed,again,'Concurrent callers share one read');
  assert.equal(count,9);assert.equal(maxActive,4);assert.deepEqual(feed.rows,matrix.slice(1));assert.equal(logs[0].cache,false);
  await reader.load();assert.equal(count,10);assert.equal(logs[1].cache,true,'A fresh permission check precedes cached data');
  assert.equal(feed.settings.productPlans['2026-11']['ВКИ'],0);assert.equal(feed.settings.productPlans['2026-12'],undefined);
  clock+=3600001;const before=count;await assert.rejects(reader.load(),e=>e.code==='expired');assert.equal(count,before);assert.ok(expired);assert.ok(cache.peek(),'Expired token preserves data');
  reader.setSession({uid:'owner'},'google-token');failStatus=401;await assert.rejects(reader.load(),e=>e.code==='expired');assert.ok(cache.peek());
  reader.setSession({uid:'owner'},'google-token');failStatus=403;await assert.rejects(reader.load(),e=>e.code==='denied');
  failStatus=0;reader.setSession({uid:'employee'},'google-token');const oldCount=count;await reader.load();assert.equal(count-oldCount,9,'Another user cannot reuse the previous user record');
  await reader.clear();assert.equal(cache.peek(),null);
  reader.setSession({uid:'employee'},'google-token');change=true;metaCalls=0;await assert.rejects(reader.load(),e=>e.code==='changed');assert.equal(cache.peek(),null);change=false;
  const pending=reader.load();reader.clear();await assert.rejects(pending,e=>e.code==='cancelled');assert.equal(cache.peek(),null);
  assert.throws(()=>S.parseSettings([...settings,['planDefault','','deals',17]]),/Повтор/);
  assert.throws(()=>S.parseSettings([...settings,['startDates','','Другой','31.02.2020']]),/Дата/);
  assert.throws(()=>S.parseMeta([S.META_HEADERS,[hash,'today',0,33,hash,1,config.dataSheet]],config.dataSheet),/ревизия/);
  // The client has no mutating HTTP path, even for the owner.
  const code=fs.readFileSync('pulse-sheets.js','utf8');assert.doesNotMatch(code,/method:\s*['"](?:POST|PUT|PATCH|DELETE)/);
  console.log('Sheets: exact rows, 4 parallel reads, 9 cold / 1 cached requests, scope isolation, expiry/401, denial, revocation clearing, revision race, cancelled sessions, settings validation passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
