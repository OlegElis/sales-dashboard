'use strict';
const {randomInt}=require('node:crypto');
const D=require('./domain'),Sheets=require('../pulse-sheets'),Plans=require('../pulse-plans'),M=require('../pulse-motivation');
const PAY='Мотивация',SALES='Планы',LOG='История условий',VERSION='PulsePayrollRevision';
const mHeader=['Месяц','Кому','Параметр','Значение'];
const logHeader=['Время НСК','Аккаунт','Месяц','Кому','Раздел','Параметр','Было','Стало','Операция','Действовало','Действует'];
const range=(s,r)=>"'"+s+"'!"+r;
const cells=r=>({values:r.map(v=>({userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:String(v??'')}}))});
const fieldsByLabel=new Map(Object.entries(M.labels).map(([key,label])=>[label,key]));
function effectiveValue(model,key,name,field,fallback){
  const rule=fieldsByLabel.get(field),m=model.motivation[key];
  if(!rule||!m)return fallback;
  const value=name==='Шаблон'?m.template[rule]:M.effective(m,name)[rule];
  return typeof value==='boolean'?(value?'Да':'Нет'):value;
}
function repository(request,config){
  if(!config.publicBook||!config.privateBook||config.publicBook===config.privateBook)throw Error('Нужна отдельная закрытая книга ФОТ.');
  const api=(book,path,body)=>request({url:'https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(book)+path,method:body?'POST':'GET',...(body?{data:body}:{})}).then(v=>v.data);
  const values=async(book,ranges)=>{
    const q=new URLSearchParams({valueRenderOption:'UNFORMATTED_VALUE'});for(const r of ranges)q.append('ranges',r);
    const v=await api(book,'/values:batchGet?'+q);return v.valueRanges.map(x=>x.values||[]);
  };
  let indexCache=null;
  async function membership(email){
    const [rows]=await values(config.publicBook,[range('Участники Пульса','A:B')]);
    if(rows[0]?.[0]!=='Google-адрес'||rows[0]?.[1]!=='ФИО сотрудника')return null;
    const names=new Set(rows.slice(1).filter(r=>String(r[0]||'').trim().toLowerCase()===email).map(r=>String(r[1]||'').trim().replace(/\s+/g,' ')).filter(Boolean));
    return names.size===1?{email,name:[...names][0],owner:email===config.ownerEmail}:null;
  }
  async function load(){
    const meta=await api(config.privateBook,'?fields=sheets(properties(sheetId,title,index,gridProperties(rowCount))),namedRanges(namedRangeId,name)');
    const tabs=(meta.sheets||[]).map(s=>s.properties),revision=meta.namedRanges?.find(r=>r.name===VERSION)?.namedRangeId;
    const titles=[SALES,PAY].filter(s=>tabs.some(t=>t.title===s));
    const rows=titles.length?await values(config.privateBook,titles.map(s=>range(s,'A:D'))):[];
    const raw=Object.fromEntries(titles.map((s,i)=>[s,rows[i]]));
    if(revision&&(!raw[SALES]?.length||!raw[PAY]?.length||!tabs.some(t=>t.title===LOG)))throw Error('Неполная структура закрытой книги.');
    if(raw[PAY]?.length&&!mHeader.every((v,i)=>raw[PAY][0][i]===v))throw Error('Неверный заголовок листа мотивации.');
    return {version:revision||'initial',managed:!!revision,tabs,raw,sales:raw[SALES]||[],motivation:raw[PAY]?.length?[D.header,...raw[PAY].slice(1)]:[]};
  }
  async function shared(tables){
    const ranges=[range('_Pulse_Revision','A1:G2'),range('Настройки_Пульса','A1:D2000')];
    if(!tables.managed)ranges.push(range(SALES,'A:D'),range('Параметры ЗП','A:D'));
    const [rev,configRows,sales=[],salary=[]]=await values(config.publicBook,ranges);
    const meta=Sheets.parseMeta(rev,'RawData_Pulse_B24');
    if(indexCache?.revision!==meta.revision){
      const source='RawData_Pulse_B24';
      const [main,flags,manifest,last]=await values(config.publicBook,[range(source,'A1:H'+meta.rowCount),range(source,'O1:O'+meta.rowCount),range(source,'R1:R'+meta.rowCount),range('_Pulse_Revision','A2:A2')]);
      if(last[0]?.[0]!==meta.revision||main.length!==meta.rowCount||main[0]?.[0]!=='kind')throw Error('Срез изменился во время чтения.');
      const rows=main.slice(1).map((r,i)=>{const v=[...r];v[14]=flags[i+1]?.[0];v[17]=manifest[i+1]?.[0];return v;});
      indexCache={revision:meta.revision,value:D.indexFacts(rows)};
    }
    return {settings:Sheets.parseSettings(configRows),facts:indexCache.value,sales,salary};
  }
  async function save(old,before,next,actor,id,now){
    const requests=[],tabs=old.tabs.map(x=>({...x})),ids=new Set(tabs.map(t=>t.sheetId));
    const newId=()=>{let id;do{id=randomInt(1,1000000000);}while(ids.has(id));ids.add(id);return id;};
    const find=name=>tabs.find(t=>t.title===name);
    const newTab=(title,rows,index=tabs.length)=>{
      const t={title,sheetId:newId(),index,gridProperties:{rowCount:Math.max(1000,rows+20),columnCount:12}};
      requests.push({addSheet:{properties:t}});tabs.splice(index,0,t);return t;
    };
    const write=(sheetId,rowIndex,columnIndex,rows)=>{if(rows.length)requests.push({updateCells:{start:{sheetId,rowIndex,columnIndex},rows:rows.map(cells),fields:'userEnteredValue'}});};
    const ensure=(t,n)=>{const have=t.gridProperties?.rowCount||1000;if(n>have)requests.push({appendDimension:{sheetId:t.sheetId,dimension:'ROWS',length:n-have}});};
    const date=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Novosibirsk',day:'2-digit',month:'2-digit',year:'numeric'}).format(now);
    const stamp=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Novosibirsk',dateStyle:'short',timeStyle:'medium'}).format(now)+' +07:00';
    const audit=[];
    for(const [title,header,previous,updated] of [[SALES,D.header,Plans.encode(before.sales),Plans.encode(next.sales)],[PAY,mHeader,M.encode(before.motivation),M.encode(next.motivation)]]){
      const raw=old.raw[title]||[],t=find(title)||newTab(title,Math.max(previous.length,updated.length)+2);
      let persisted=raw.slice(1);
      if(!old.managed){
        if(!raw.length)write(t.sheetId,0,0,[header]);
        const locations=new Map(persisted.map((row,i)=>[JSON.stringify(row.slice(0,3)),i]));
        const missing=[];
        for(const row of previous){
          const pos=locations.get(JSON.stringify(row.slice(0,3)));
          if(pos===undefined)missing.push(row);
          else if(persisted[pos][3]!==row[3])write(t.sheetId,pos+1,3,[[row[3]]]);
        }
        if(missing.length){
          ensure(t,persisted.length+missing.length+1);
          write(t.sheetId,persisted.length+1,0,missing);persisted=[...persisted,...missing];
        }
        const copy=title+'_до_'+date;
        if(find(copy))throw Error('Резервная копия уже существует. Проверьте состояние первой записи.');
        const index=tabs.indexOf(t)+1,copyId=newId();
        requests.push({duplicateSheet:{sourceSheetId:t.sheetId,newSheetId:copyId,newSheetName:copy,insertSheetIndex:index}});
        tabs.splice(index,0,{title:copy,sheetId:copyId});
      }
      const delta=D.changes(previous,updated),positions=new Map(persisted.map((r,i)=>[JSON.stringify(r.slice(0,3)),i+1])),append=[];
      for(const [k,n,field,was,value] of delta){
        const position=positions.get(JSON.stringify([k,n,field]));
        if(position===undefined)append.push([k,n,field,value]);else write(t.sheetId,position,3,[[value]]);
        const prevValue=title===PAY?effectiveValue(before,k,n,field,was):was;
        const nextValue=title===PAY?effectiveValue(next,k,n,field,value):value;
        audit.push([stamp,actor.email,k,n,title,field,was,value,id,prevValue,nextValue]);
      }
      if(append.length){ensure(t,persisted.length+1+append.length);write(t.sheetId,persisted.length+1,0,append);}
    }
    const log=find(LOG)||newTab(LOG,audit.length+2);
    if(!old.tabs.some(t=>t.title===LOG))write(log.sheetId,0,0,[logHeader]);
    if(audit.length)requests.push({appendCells:{sheetId:log.sheetId,rows:audit.map(cells),fields:'userEnteredValue'}});
    if(old.managed)requests.push({deleteNamedRange:{namedRangeId:old.version}});
    requests.push({addNamedRange:{namedRange:{name:VERSION,namedRangeId:'pulse_'+id,range:{sheetId:log.sheetId,startRowIndex:0,endRowIndex:1,startColumnIndex:0,endColumnIndex:1}}}});
    await api(config.privateBook,':batchUpdate',{requests});
  }
  return {membership,load,shared,save};
}
module.exports={repository};
