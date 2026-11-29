'use strict';
// Builds a local browser acceptance fixture from the real app, with an in-memory Google workbook.
// Usage: node tests/build_plans_proof.js [path to the frozen CRM feed]
const fs=require('node:fs'),path=require('node:path'),S=require('../pulse-sheets'),P=require('../pulse-plans');
const dir='out/plans-audit-20261129';
const feed=JSON.parse(fs.readFileSync(process.argv[2]||dir+'/feed.json'));
const legacy=fs.readFileSync('out/google-access/settings.tsv','utf8').trimEnd().split('\n').map(row=>row.trimEnd().split('\t'));
function demoMonth(){
  const m=P.month();m.department.products.БФЛ={total:96,separate:96,check:226};
  m.department.products.ВКИ={total:20,separate:4,check:56};
  m.department.products['Адвокатский запрет']={total:32,separate:0,check:0};
  m.department.collection=18750;m.department.conv1=25;m.department.conv24=65;
  m.template.products.БФЛ={total:15,separate:15,check:226};
  m.template.products.ВКИ={total:3,separate:1,check:56};
  m.template.products['Адвокатский запрет']={total:5,separate:0,check:0};
  m.template.collection=2700;m.template.conv1=25;m.template.conv24=65;
  const names=[...new Set(feed.rows.filter(row=>['deal','meeting'].includes(row[0])&&String(row[3]).startsWith('2026-11')&&String(row[14])!=='1')
    .map(row=>row[6]))].filter(n=>n&&n!=='Не указан').sort((a,b)=>a.localeCompare(b,'ru'));
  P.allocate(m,names);
  const person=names.find(n=>P.participates(m,n));
  if(person){m.members[person].personal=P.copy(m.template);m.members[person].personal.products.БФЛ.total=19;m.members[person].personal.products.БФЛ.separate=19;}
  return m;
}
function useFixture(data){
  const [nativeFetch,nativeDate]=[window.fetch.bind(window),Date],params=new URLSearchParams(location.search),reader=params.get('role')==='reader';
  const clockOffset=nativeDate.parse(data.date)-nativeDate.now();
  window.Date=class extends nativeDate{
    constructor(...args){super(...(args.length?args:[nativeDate.now()+clockOffset]));}
    static now(){return nativeDate.now()+clockOffset;}
  };
  const account={uid:reader?'plans-proof-reader':'plans-proof-owner',email:reader?'reader@example.test':'o017ev@gmail.com',emailVerified:true};
  let changed=0,failed=0,denies=params.has('deny')?1:0,callback;
  const reads={metadata:0,controls:0,raw:0};
  function report(tables){
    document.documentElement.dataset.fixture=JSON.stringify({changed,failed,reads,tables:tables.map(t=>({title:t.title,rows:t.values.length}))});
  }
  const auth={
    setPersistence:async()=>{},onAuthStateChanged(fn){callback=fn;callback(null);},
    signOut:async()=>callback(null),
    async signInWithPopup(){await callback(account);return {user:account,credential:{accessToken:'fixture'}};},
  };
  account.reauthenticateWithPopup=()=>auth.signInWithPopup();
  window.PULSE_GOOGLE_CONFIG={sheetId:'plans-browser-proof',ownerEmail:'o017ev@gmail.com',dataSheet:'RawData_Pulse_B24',revisionSheet:'_Pulse_Revision',settingsSheet:'Настройки_Пульса',pickerApiKey:'fixture'};
  window.PULSE_FIREBASE_CONFIG={projectId:'plans-browser-proof'};
  window.firebase={initializeApp(){},
    auth:Object.assign(()=>auth,{Auth:{Persistence:{SESSION:'session'}},GoogleAuthProvider:class{addScope(){}setCustomParameters(){}}})};
  const tables=[
    {id:1,title:'RawData_Pulse_B24',values:data.matrix},{id:2,title:'_Pulse_Revision',values:data.meta},
    {id:3,title:'Настройки_Пульса',values:data.legacy},{id:4,title:'Планы',values:data.plans},
  ];
  const ok=(body,status=200)=>new Response(JSON.stringify(body),{status,headers:{'Content-Type':'application/json'}});
  const getSheet=(source,id)=>source.find(sheet=>sheet.id===id);
  report(tables);
  window.fetch=async(input,options={})=>{
    const address=String(input);
    if(address==='assets/staff-photos/index.json')return ok(data.photos);
    const url=new URL(address,location.href);
    const base='/v4/spreadsheets/plans-browser-proof';
    if(url.hostname!=='sheets.googleapis.com')return nativeFetch(input,options);
    if(!url.pathname.startsWith(base)||options.headers?.Authorization!=='Bearer fixture')throw Error('Unmocked Google request');
    if(url.pathname===base){
      reads.metadata++;report(tables);
      return ok({sheets:tables.map((t,index)=>({properties:{index,sheetId:t.id,title:t.title},developerMetadata:t.tags||[]}))});
    }
    if(url.pathname===base+'/values:batchGet'){
      const ranges=url.searchParams.getAll('ranges');
      const raw=ranges.filter(range=>range.startsWith("'RawData_Pulse_B24'!")).length;
      reads.raw+=raw;
      if(!raw)reads.controls++;
      report(tables);
      const valueRanges=ranges.map(range=>{
        const [,title,columns]=range.match(/^'([^']+)'!(.*)$/)||[];
        const t=tables.find(sheet=>sheet.title===title);
        if(!t)throw Error('Unknown range '+range);
        const [,start,end]=columns.match(/^A(\d+):[A-Z]+(\d+)$/)||[];
        return {values:start?t.values.slice(+start-1,+end):t.values};
      });
      return ok({valueRanges});
    }
    if(url.pathname!==base+':batchUpdate'||options.method!=='POST')throw Error('Unmocked write');
    if(reader||denies>0){denies--;failed++;report(tables);return ok({error:{status:'PERMISSION_DENIED'}},403);}
    const next=tables.map(t=>({...t,tags:structuredClone(t.tags||[]),values:[1,2,3].includes(t.id)?t.values:structuredClone(t.values)}));
    for(const request of JSON.parse(options.body).requests){
      const [[kind,item]]=Object.entries(request);
      function permitted(id){const t=getSheet(next,id);if(!t||!['Планы','Параметры ЗП'].includes(t.title))throw Error('Write outside both settings sheets');return t;}
      if(kind==='addSheet'){
        const p=item.properties;if(!['Планы','Параметры ЗП'].includes(p.title))throw Error('Unexpected sheet');
        next.push({id:p.sheetId,title:p.title,values:[],tags:[]});
      }else if(kind==='duplicateSheet'){
        const t=permitted(item.sourceSheetId);
        next.splice(item.insertSheetIndex??0,0,{id:item.newSheetId,title:item.newSheetName,values:structuredClone(t.values)});
      }else if(kind==='createDeveloperMetadata'){
        const tag=item.developerMetadata;permitted(tag.location.sheetId).tags.push(tag);
      }else if(kind==='updateCells'){
        const t=permitted(item.start.sheetId);
        item.rows.forEach((row,i)=>{
          const values=t.values[item.start.rowIndex+i]??=[];
          row.values.forEach((cell,j)=>values[item.start.columnIndex+j]=Object.values(cell.userEnteredValue)[0]);
        });
      }else if(kind==='appendCells'){
        permitted(item.sheetId).values.push(...item.rows.map(r=>r.values.map(v=>Object.values(v.userEnteredValue)[0])));
      }else throw Error('Unsupported write '+kind);
    }
    tables.splice(0,tables.length,...next);changed++;report(tables);return ok({replies:[]});
  };
  // Native date is fixed only on this browser fixture. All application code remains as in the site.
}
function jsonText(value){return JSON.stringify(value).replaceAll('<','\\u003c');}
(async()=>{
  const matrix=S.normalize([feed.headers,...feed.rows],33),hash=await S.digest(matrix);
  const data={date:'2026-11-29T12:18:11+07:00',matrix,meta:[S.META_HEADERS,[hash,'2026-11-29T12:18:11+07:00',matrix.length,33,hash,1,'RawData_Pulse_B24']],
    legacy,plans:[['Месяц','Кому','Товар или показатель','Значение'],...P.encode({'2026-11':demoMonth()})],
    photos:JSON.parse(fs.readFileSync('assets/staff-photos/index.json'))};
  let html=fs.readFileSync('dashboard.html','utf8')
    .replace('<meta charset="UTF-8">',tag=>tag+'<base href="../../"><script>('+useFixture.toString()+')('+jsonText(data)+');</script>')
    .replace(/<script src="(?:firebase-config\.js|google-access-config\.js(?:\?v=[a-f0-9]+)?|https:\/\/www\.gstatic\.com\/firebasejs\/[^"]+)"><\/script>/g,'');
  for(const name of ['modal-frame.css','pulse-login.css','pulse-plans.css']){
    html=html.replace('<link rel="stylesheet" href="'+name+'">',()=>'<style>'+fs.readFileSync(name,'utf8')+'</style>');
  }
  for(const name of ['modal-frame.js','pulse-plans.js','pulse-plan-store.js','pulse-plans-view.js','pulse-sheets.js','pulse-access.js']){
    html=html.replace(new RegExp('<script src="'+name.replace('.','\\.')+'(?:\\?v=[a-f0-9]+)?"(?: defer)?></script>'),()=>'<script>'+fs.readFileSync(name,'utf8')+'</script>');
  }
  fs.mkdirSync(dir,{recursive:true});fs.writeFileSync(path.join(dir,'preview.html'),html,{mode:0o600});
  console.log('Browser fixture ready: '+dir+'/preview.html');
})().catch(e=>{console.error(e);process.exitCode=1;});
