'use strict';
const assert=require('node:assert/strict');
const S=require('../pulse-sheets'),T=require('../pulse-plan-store');
const fakeConfig={sheetId:'fixture',revisionSheet:'_Pulse_Revision',settingsSheet:'Настройки_Пульса',dataSheet:'RawData_Pulse_B24'};
const hash='a'.repeat(64),legacy=[['section','period','key','value'],...Object.entries({deals:16,avgCheck:225000,conv1:25,conv24:65,total:110}).map(([k,v])=>['planDefault','',k,v])];
const tables=[{title:'RawData_Pulse_B24',sheetId:11,grid:[['sentinel']]},{title:'Настройки_Пульса',sheetId:12,grid:legacy},{title:'Планы',sheetId:15,grid:[T.HEADER,['2027-01','Отдел','Режим месяца','Отделу']]},{title:'RawData_BFL',sheetId:16,grid:[['legacy sentinel']]}];
const user={uid:'owner',email:'o017ev@gmail.com',emailVerified:true};let deny=false,dropOnce=false,writes=0,confirm=0,readChecks=0,requests=0;
const beforeData=JSON.stringify(tables.slice(0,2));
const ok=body=>({ok:true,status:200,json:async()=>body});
const reader={config:fakeConfig,user,token:'test',epoch:1,controllers:new Set(),valid(e){assert.equal(e,this.epoch);},reserve:async()=>{},checkToken:()=>true,
 batch:async ranges=>ranges.map(r=>{
  if(r==="'_Pulse_Revision'!A1:G2"){readChecks++;return [S.META_HEADERS,[hash,'2026-11-29',22,33,hash,1,fakeConfig.dataSheet]];}
  if(r==="'Настройки_Пульса'!A1:D2000")return structuredClone(legacy);
  const match=r.match(/^'(Планы|Параметры ЗП)'!A:D$/);assert.ok(match);return structuredClone(tables.find(t=>t.title===match[1]).grid);
 }),
 fetch:async(url,req)=>{
  requests++;assert.equal(req.headers.Authorization,'Bearer test');assert.ok(url.startsWith('https://sheets.googleapis.com/v4/spreadsheets/fixture'));
  if(req.method==='GET')return ok({sheets:tables.map(({title,sheetId,tags},index)=>({properties:{title,sheetId,index},developerMetadata:tags||[]}))});
  const body=JSON.parse(req.body);
  assert.ok(url.endsWith(':batchUpdate'));writes++;
  if(deny)return {ok:false,status:403,json:async()=>({})};
  const next=structuredClone(tables),byId=id=>next.find(t=>t.sheetId===id);
  function checkSheet(id){const t=byId(id);assert.ok(t&&[T.SALES,T.PAY].includes(t.title),'No data or backup cell writes');return t;}
  for(const request of body.requests){
    const entries=Object.entries(request);assert.equal(entries.length,1);const [op,v]=entries[0];
    if(op==='addSheet'){assert.ok([T.SALES,T.PAY].includes(v.properties.title));assert.equal(v.properties.index,next.length);next.splice(v.properties.index,0,{...v.properties,grid:[],tags:[]});}
    else if(op==='duplicateSheet'){
      const source=checkSheet(v.sourceSheetId),index=v.insertSheetIndex??0;
      assert.ok(Number.isInteger(index)&&index>=0&&index<=next.length);
      assert.match(v.newSheetName,/^(Планы|Параметры ЗП)_до_\d\d\.\d\d\.\d{4}/);
      next.splice(index,0,{title:v.newSheetName,sheetId:v.newSheetId,grid:structuredClone(source.grid)});
      assert.equal(index,next.indexOf(source)+1,'The dated backup must be immediately to the right of its source');
    }
    else if(op==='createDeveloperMetadata'){const t=checkSheet(v.developerMetadata.location.sheetId);if(next.some(x=>x.tags?.some(tag=>tag.metadataId===v.developerMetadata.metadataId)))return {ok:false,status:400};(t.tags??=[]).push(v.developerMetadata);}
    else if(op==='appendCells'){checkSheet(v.sheetId).grid.push(...v.rows.map(r=>r.values.map(cell=>Object.values(cell.userEnteredValue)[0])));}
    else if(op==='updateCells'){const t=checkSheet(v.start.sheetId);assert.equal(v.fields,'userEnteredValue');v.rows.forEach((r,i)=>{const row=t.grid[v.start.rowIndex+i]??=[];r.values.forEach((cell,j)=>row[v.start.columnIndex+j]=Object.values(cell.userEnteredValue)[0]);});}
    else assert.fail('Unexpected mutation '+op);
  }
  tables.splice(0,tables.length,...next);if(dropOnce){dropOnce=false;throw Error('connection lost after commit');}
  return ok({replies:[]});
 }};
(async()=>{
 const order=()=>tables.map(t=>t.sheetId),initialOrder=order();
 let validWriter=true,guards=0;
 const verifyWriter=async()=>{guards++;if(!validWriter)throw Error('Обновите страницу');};
 const store=T.attach(reader,S,verifyWriter),consent=async()=>{confirm++;return true;};
 const base=[['2027-01','Отдел','Режим месяца','Отделу']],first=[...base,['2027-01','Отдел','Сбор, тыс. ₽',23]];
 for(const forbidden of ['RawData_BFL','RawData_Pulse_B24','_Pulse_Revision','Настройки_Пульса','_Pulse_B24_upload','Планы!A1','Планы_до_29.11','Параметры ЗП '])await assert.rejects(store.save(forbidden,[],[],consent),/только в листы/);
 assert.equal(requests,0);
 reader.user={...user,email:'employee@example.test'};await assert.rejects(store.save(T.SALES,base,first,consent),/владелец/);assert.equal(requests,0);
 reader.user={...user,emailVerified:false};await assert.rejects(store.save(T.PAY,[],[],consent),/владелец/);
 reader.user=user;
 assert.deepEqual((await reader.readControls(1)).settings.plansGrid,base,'A manually prepared sheet is visible before its first backup');
 await assert.rejects(store.save(T.SALES,base,first,()=>false),/отменена/);assert.equal(writes,0);
 for(const target of [T.SALES,T.PAY]){
   const baseline=target===T.SALES?base:[];
   validWriter=false;
   await assert.rejects(store.save(target,baseline,first,()=>true),/Обновите страницу/);
   await assert.rejects(T.attach(reader,S).save(target,baseline,first,()=>true),/Обновите страницу/);
   assert.equal(writes,0);assert.deepEqual(order(),initialOrder);
 }
 validWriter=true;assert.equal(guards,2);
 await store.save(T.SALES,base,first,consent);assert.equal(confirm,1);
 const salesBackup=tables.find(t=>t.title.startsWith(T.SALES+'_до_'));
 assert.deepEqual(order(),[...initialOrder.slice(0,3),salesBackup.sheetId,...initialOrder.slice(3)]);
 assert.deepEqual(tables.find(t=>t.title.startsWith('Планы_до_')).grid,[T.HEADER,...base]);
 assert.deepEqual((await reader.readControls(1)).settings.plansGrid,first);assert.equal(readChecks,2);
 const second=[[...base[0]],['2027-01','Отдел','Сбор, тыс. ₽',55]];
 deny=true;await assert.rejects(store.save(T.SALES,first,second,consent),e=>e.code==='write-denied'&&e.message.includes('остались'));assert.equal(second[1][3],55);assert.deepEqual((await reader.readControls(1)).settings.plansGrid,first);deny=false;
 dropOnce=true;await assert.rejects(store.save(T.SALES,first,second,consent),e=>e.code==='network');
 const writesBeforeRetry=writes;await store.save(T.SALES,first,second,consent);assert.equal(writes,writesBeforeRetry);
 await assert.rejects(store.save(T.SALES,first,base,consent),/изменился/);assert.equal(writes,writesBeforeRetry);
 const orderBeforePay=order();
 const salary=[['2026-10','Отдел','Средний чек, ₽',215000]];await store.save(T.PAY,[],salary,consent);assert.equal(confirm,2);
 const salarySheet=tables.find(t=>t.title===T.PAY),salaryBackup=tables.find(t=>t.title.startsWith(T.PAY+'_до_'));
 assert.deepEqual(salaryBackup.grid,[]);
 const orderAfterPay=[...orderBeforePay,salarySheet.sheetId,salaryBackup.sheetId];
 assert.deepEqual(order(),orderAfterPay,'A new settings sheet and its backup are appended, preserving the entire existing order');
 await store.save(T.PAY,salary,salary,consent);assert.deepEqual(order(),orderAfterPay);assert.equal(confirm,2);
 assert.deepEqual((await reader.readControls(1)).settings.salaryGrid,salary);
 const race=await Promise.allSettled([59,63].map(value=>store.save(T.SALES,second,[[...base[0]],['2027-01','Отдел','Сбор, тыс. ₽',value]],consent)));
 assert.equal(race.filter(r=>r.status==='fulfilled').length,1,'Only one revision can win the same starting version');
 const beforePair=(await reader.readControls(1)).settings;
 const saleNext=[...beforePair.plansGrid,['2027-02','Отдел','Сбор, тыс. ₽',65]];
 const payNext=[...salary,['2027-02','Менеджер А','Оклад',41000]];
 const pair=[{title:T.SALES,base:beforePair.plansGrid,next:saleNext},{title:T.PAY,base:salary,next:payNext}];
 let start=writes;
 await assert.rejects(store.saveMany([pair[0],{...pair[1],base:[]}],consent),/изменился/);
 const conflictWrites=writes-start;assert.equal(conflictWrites,0);
 assert.deepEqual((await reader.readControls(1)).settings,beforePair);
 dropOnce=true;await assert.rejects(store.saveMany(pair,consent),e=>e.code==='network');
 const batchWrites=writes-start;assert.equal(batchWrites,1);
 start=writes;
 const checked=await store.saveMany(pair,consent);
 assert.ok(T.same(checked[T.SALES],saleNext));assert.ok(T.same(checked[T.PAY],payNext));
 const retryWrites=writes-start;assert.equal(retryWrites,0);
 reader.user={...user,email:'employee@example.test'};
 await assert.rejects(store.saveMany(pair,consent),/владелец/);
 const readerWrites=writes-start;assert.equal(readerWrites,0);
 console.log('KPI_STORE '+JSON.stringify({batchWrites,conflictWrites,retryWrites,readerWrites}));
 assert.equal(JSON.stringify(tables.slice(0,2)),beforeData);assert.deepEqual(tables.find(t=>t.title==='RawData_BFL').grid,[['legacy sentinel']]);console.log('Sheets: two allowed sheets, role, first confirmation and adjacent dated backup, add/read, refusal, checked retry and stale draft passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
