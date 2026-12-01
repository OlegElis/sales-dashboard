// Offline two-workbook fixture. All people, accounts, contracts and amounts in this fixture are examples.
'use strict';
const assert=require('node:assert/strict');
const P=require('../pulse-plans'),S=require('../pulse-sheets'),D=require('../payroll-service/domain');
const {repository}=require('../payroll-service/sheets');
const names=['Белова Анна Сергеевна','Волков Иван Петрович','Орлова Елена Андреевна'];
const ownerEmail='owner@example.test',readerEmail='reader@example.test',stamp='2026-11-30T19:41:45+07:00';
function salesMonth(){
  const m=P.month();m.mode='managers';
  m.template.products.БФЛ={total:16,separate:16,check:225};m.template.collection=2700;m.template.conv1=25;m.template.conv24=65;
  for(const n of names)m.members[n]={included:true};
  m.members[names[1]].personal=P.copy(m.template);
  m.members[names[1]].personal.products.БФЛ={total:18,separate:18,check:225};
  m.members[names[1]].personal.products.ВКИ={total:8,separate:2,check:100};
  return m;
}
function rawRows(){
  const textStamp='30.11.2026 15:41:45 (UTC+3)',records=[];
  for(const [i,n] of names.entries())for(const period of ['2026-09','2026-10','2026-11']){
    for(const source of ['OFB','AGB'])for(const kind of ['meeting','deal']){
      const id=String(records.length+1),r=Array(33).fill('');
      Object.assign(r,{0:kind,1:id,2:id,3:period+'-20',4:kind==='deal'?'225000':'0',5:String(i+1),6:n,7:source,8:source,9:'БФЛ',10:'БФЛ',
        12:kind==='deal'?'Продажа':'Встреча проведена',14:'0',15:'https://stopdolg.bitrix24.ru/crm/'+(kind==='deal'?'deal':'type/1044')+'/details/'+id+'/',16:textStamp,24:'["БФЛ"]'});
      records.push(r);
    }
  }
  const meta=Array(33).fill('');Object.assign(meta,{0:'meta',3:'2026-11-30',16:textStamp,17:'2025-04-01',19:'1',20:String(records.length)});
  return [meta,...records];
}
function sliceRange(rows,a1){
  const m=/^([A-Z]+)(\d*):([A-Z]+)(\d*)$/.exec(a1);assert.ok(m,a1);
  const column=s=>[...s].reduce((v,c)=>26*v+c.charCodeAt(0)-64,0);
  return rows.slice(m[2]?+m[2]-1:0,m[4]?+m[4]:rows.length).map(r=>r.slice(column(m[1])-1,column(m[3])));
}
async function fixture(){
  const matrix=S.normalize([S.HEADERS,...rawRows()],33),hash=await S.digest(matrix);
  const defaultGoal={total:48,deals:16,avgCheck:225000,conv1:25,conv24:65};
  const settings=[['section','period','key','value'],...Object.entries(defaultGoal).map(([key,val])=>['planDefault','',key,val]),
    ...names.map((n,i)=>['startDates','',n,['12.02.2024','16.12.2026','01.01.2025'][i]])];
  const salary=[D.header];
  for(const k of ['2026-10','2026-11','2026-12'])for(const [field,v] of [['Сделки, шт.',16],['Средний чек, ₽',k==='2026-10'?215000:225000],['Конверсия OFBFL, %',25],['Конверсия AG/R/OP, %',65]])salary.push([k,'Отдел',field,v]);
  const pub=new Map([['RawData_Pulse_B24',matrix],['_Pulse_Revision',[S.META_HEADERS,[hash,stamp,matrix.length,33,hash,1,'RawData_Pulse_B24']]],
    ['Настройки_Пульса',settings],['Планы',[D.header,...P.encode({'2026-12':salesMonth()})]],['Параметры ЗП',salary],
    ['Участники Пульса',[['Google-адрес','ФИО сотрудника'],[ownerEmail,'Владелец Тестовый'],[readerEmail,names[0]]]]]);
  const motHeader=['Месяц','Кому','Параметр','Значение'];
  let priv={tabs:[{sheetId:1,title:'Планы',rows:[D.header]},{sheetId:2,title:'Мотивация',rows:[motHeader]}],ranges:[]},writes=0;
  function privateTab(tabs,id){const t=tabs.find(t=>t.sheetId===id);assert.ok(t);return t;}
  const unpack=rows=>rows.map(r=>r.values.map(c=>Object.values(c.userEnteredValue)[0]));
  function batch(requests){
    const next=structuredClone(priv);
    for(const req of requests){
      const [[op,v]]=Object.entries(req);
      if(op==='addSheet'){
        assert.ok(!next.tabs.some(t=>t.title===v.properties.title));
        next.tabs.splice(v.properties.index,0,{...v.properties,rows:[]});
      }else if(op==='duplicateSheet'){
        assert.ok(!next.tabs.some(t=>t.title===v.newSheetName));
        const copy=structuredClone(privateTab(next.tabs,v.sourceSheetId));
        next.tabs.splice(v.insertSheetIndex,0,{...copy,sheetId:v.newSheetId,title:v.newSheetName});
      }else if(op==='updateCells'){
        const grid=privateTab(next.tabs,v.start.sheetId).rows;
        unpack(v.rows).forEach((row,i)=>row.forEach((cell,j)=>{(grid[i+v.start.rowIndex]??=[])[v.start.columnIndex+j]=cell;}));
      }else if(op==='appendCells')privateTab(next.tabs,v.sheetId).rows.push(...unpack(v.rows));
      else if(op==='appendDimension')assert.equal(v.dimension,'ROWS');
      else if(op==='addNamedRange'){
        if(next.ranges.some(r=>r.name===v.namedRange.name))throw Error('Concurrent creation');
        next.ranges.push(v.namedRange);
      }else if(op==='deleteNamedRange'){
        const ix=next.ranges.findIndex(r=>r.namedRangeId===v.namedRangeId);
        if(ix===-1)throw Error('Stale revision');next.ranges.splice(ix,1);
      }else throw Error('Unexpected operation '+op);
    }
    priv=next;writes++;
  }
  const request=async({url,method,data})=>{
    const u=new URL(url),publicRead=u.pathname.split('/')[3].split(':')[0]==='public';
    const source=publicRead?pub:new Map(priv.tabs.map(t=>[t.title,t.rows]));
    if(method==='POST'){
      assert.ok(!publicRead);assert.ok(u.pathname.endsWith(':batchUpdate'));batch(data.requests);return {data:{replies:[]}};
    }
    if(u.pathname.endsWith('/values:batchGet')){
      const values=u.searchParams.getAll('ranges').map(range=>{
        const [,title,a1]=/^'([^']+)'!(.+)$/.exec(range);assert.ok(source.has(title),title);
        return {values:sliceRange(source.get(title),a1)};
      });
      return {data:{valueRanges:values}};
    }
    assert.ok(!publicRead);
    return {data:{sheets:priv.tabs.map(({sheetId,title},index)=>({properties:{sheetId,title,index,gridProperties:{rowCount:1000}}})),namedRanges:priv.ranges}};
  };
  const repo=repository(request,{privateBook:'private',publicBook:'public',ownerEmail});
  const identity=t=>({email:t==='owner'?ownerEmail:t==='reader'?readerEmail:'absent@example.test',email_verified:true,firebase:{sign_in_provider:'google.com'}});
  return {repo,pub,matrix,request,identity,view:()=>structuredClone(priv),writes:()=>writes};
}
module.exports={fixture,salesMonth,names,ownerEmail,readerEmail,stamp};
