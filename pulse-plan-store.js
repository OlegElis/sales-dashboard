// The only writer in the dashboard. Callers supply business rows, never Sheets requests or sheet IDs.
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PulsePlanStore=api;
})(typeof window==='undefined'?globalThis:window,function(){
  'use strict';
  const WRITER_VERSION='b564ef95c3a53e58';
  const SALES='Планы',PAY='Параметры ЗП',HEADER=['Месяц','Кому','Товар или показатель','Значение'];
  const OWNER='o017ev@gmail.com',MARK='pulseSettingsTable_v1',VERSION='pulseSettingsVersion_v1';
  function usesPrivatePayroll(config){
    return config?.privatePayroll===true&&typeof config.payrollServiceUrl==='string'&&config.payrollServiceUrl.trim().length>0;
  }
  function target(title){if(title!==SALES&&title!==PAY)throw Error('Запись разрешена только в листы «Планы» и «Параметры ЗП».');}
  function records(grid){
    if(!grid?.length)return [];
    if(HEADER.some((h,i)=>grid[0]?.[i]!==h))throw Error('Неизвестные заголовки листа настроек. Проверьте четыре колонки.');
    const rows=grid.slice(1).filter(r=>r[3]!==''&&r[3]!=null);checkRows(rows);return rows;
  }
  function id(r){return JSON.stringify(r.slice(0,3));}
  function checkRows(rows){
    const keys=new Set();
    for(const r of rows){
      if(r.length!==4||!/^\d{4}-(0[1-9]|1[0-2])$/.test(r[0])||[r[1],r[2]].some(v=>typeof v!=='string'||!v.trim())||
        !(typeof r[3]==='number'&&Number.isFinite(r[3])||typeof r[3]==='string'&&r[3]!=='')||keys.has(id(r)))throw Error('Некорректная или повторная строка настроек.');
      keys.add(id(r));
    }
  }
  function signature(rows){return JSON.stringify([...rows].sort((a,b)=>id(a)<id(b)?-1:1));}
  function same(a,b){return signature(a)===signature(b);}
  function stale(){throw Error('Лист изменился после открытия. Черновик сохранён в окне. Откройте свежие значения и сверьте изменения.');}
  function value(v){return {userEnteredValue:typeof v==='number'?{numberValue:v}:{stringValue:v}};}
  function attach(reader,Sheets,verifyWriter){
    const url='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(reader.config.sheetId);
    function owner(){
      if(reader.user?.email?.toLowerCase()!==OWNER||reader.user?.emailVerified!==true)throw Error('Сохранять настройки может только владелец таблицы.');
    }
    async function request(path,method,body,epoch,write=false){
      reader.valid(epoch);if(!reader.checkToken())throw new Sheets.SheetsError('expired','Сессия Google истекла. Нажмите «Продолжить работу».');
      await reader.reserve(epoch);
      if(write){
        if(typeof verifyWriter!=='function')throw Error('Обновите страницу');
        await verifyWriter();
      }
      reader.valid(epoch);
      if(!reader.checkToken())throw new Sheets.SheetsError('expired','Сессия Google истекла. Нажмите «Продолжить работу».');
      if(write)owner();
      const control=new AbortController();reader.controllers.add(control);const timer=setTimeout(()=>control.abort(),30000);
      try{
        const response=await reader.fetch(url+path,{method,credentials:'omit',cache:'no-store',signal:control.signal,
          headers:{Authorization:'Bearer '+reader.token,...(body?{'Content-Type':'application/json'}:{})},...(body?{body:JSON.stringify(body)}:{})});
        reader.valid(epoch);
        if(response.status===401){reader.token='';reader.onExpired();throw new Sheets.SheetsError('expired','Сессия истекла. Продолжите работу через Google.');}
        if(response.status===403||response.status===404){
          if(write)throw new Sheets.SheetsError('write-denied','Google отказал в записи. Проверьте доступ владельца. Введённые значения остались в окне.');
          const e=await response.json(),reasons=JSON.stringify([e.error?.details,e.error?.errors]);
          if(/SERVICE_DISABLED|accessNotConfigured|API_KEY_SERVICE_BLOCKED/.test(reasons))throw new Sheets.SheetsError('setup','В проекте Google не включён нужный API.');
          if(/ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions/.test(reasons))throw new Sheets.SheetsError('scope','Разрешение на таблицу не предоставлено. Повторите вход.');
          throw new Sheets.SheetsError('denied','Нет доступа к таблице.');
        }
        if(!response.ok)throw new Sheets.SheetsError(write?'write-failed':'network',write?'Google не подтвердил запись. Проверьте, не изменился ли лист, и повторите сохранение.':'Google не подтвердил чтение настроек.');
        const result=await response.json();reader.valid(epoch);return result;
      }catch(e){reader.valid(epoch);if(e instanceof Sheets.SheetsError)throw e;throw new Sheets.SheetsError('network','Нет ответа Google. Повторите после восстановления связи.');}
      finally{clearTimeout(timer);reader.controllers.delete(control);}
    }
    const range=title=>"'"+title+"'!A:D";
    async function list(epoch,write=false){
      const fields=write?'sheets(properties(sheetId,title,index),developerMetadata(metadataId,metadataKey,metadataValue))':'sheets(properties(title))';
      const book=await request('?fields='+encodeURIComponent(fields),'GET',null,epoch);
      return book.sheets||[];
    }
    // Discover optional sheets by exact title, including ones prepared by the owner in Sheets.
    reader.readControls=async function(epoch){
      const c=reader.config;
      if(usesPrivatePayroll(c)){
        const [meta,old]=await reader.batch([`'${c.revisionSheet}'!A1:G2`,`'${c.settingsSheet}'!A1:D2000`],epoch);
        const settings=Sheets.parseSettings(old);
        let payroll;
        try{payroll=await reader.readPrivatePayroll();}
        catch(error){
          reader.valid(epoch);
          if(error.code==='cancelled'||error.code==='expired')throw error;
          payroll={unavailable:true,ownName:'',plansGrid:[],motivationGrid:[],department:{}};
        }
        reader.valid(epoch);
        settings.payroll=payroll;settings.plansGrid=payroll.plansGrid||[];
        return {meta:Sheets.parseMeta(meta,c.dataSheet),settings};
      }
      const sheets=await list(epoch);
      const titles=[SALES,PAY].filter(title=>sheets.some(s=>s.properties.title===title));
      const roster='Участники Пульса',readRoster=reader.user?.emailVerified&&reader.user.email?.toLowerCase()!==OWNER&&sheets.some(s=>s.properties.title===roster);
      const ranges=[`'${c.revisionSheet}'!A1:G2`,`'${c.settingsSheet}'!A1:D2000`,...titles.map(range)];
      if(readRoster)ranges.push("'Участники Пульса'!A:B");
      const [meta,old,...values]=await reader.batch(ranges,epoch);
      const settings=Sheets.parseSettings(old);
      settings.plansGrid=records(values[titles.indexOf(SALES)]);
      settings.salaryGrid=records(values[titles.indexOf(PAY)]);
      if(readRoster){
        const members=values[titles.length]||[],email=reader.user.email.trim().toLowerCase();
        if(members[0]?.[0]==='Google-адрес'&&members[0]?.[1]==='ФИО сотрудника'){
          const names=new Set(members.slice(1).filter(row=>String(row[0]).trim().toLowerCase()===email).map(row=>String(row[1]||'').trim()).filter(Boolean));
          if(names.size===1)settings.ownName=[...names][0];
        }
      }
      return {meta:Sheets.parseMeta(meta,c.dataSheet),settings};
    };
    async function saveMany(changes,confirmFirst){
      owner();if(usesPrivatePayroll(reader.config))throw Error('Используйте закрытую книгу ФОТ.');
      const titles=changes.map(c=>c.title);
      if(!titles.length||new Set(titles).size!==titles.length)throw Error('Проверьте список листов для сохранения.');
      for(const {title,base,next} of changes){target(title);checkRows(base);checkRows(next);}
      const epoch=reader.epoch,sheets=await list(epoch,true);
      sheets.sort((a,b)=>a.properties.index-b.properties.index);
      const existing=titles.filter(title=>sheets.some(s=>s.properties.title===title));
      const grids=existing.length?await reader.batch(existing.map(range),epoch):[];
      const ids=new Set(sheets.map(s=>s.properties.sheetId)),requests=[],backups=[];
      function newId(){let n;do{n=Math.floor(Math.random()*1e9)+1;}while(ids.has(n));ids.add(n);return n;}
      for(const {title,base,next} of changes){
        const tab=sheets.find(s=>s.properties.title===title);
        if(tab&&(!Number.isInteger(tab.properties.sheetId)||sheets.filter(s=>s.properties.sheetId===tab.properties.sheetId).length!==1))throw Error('Не удалось однозначно определить лист для записи.');
        const grid=grids[existing.indexOf(title)]||[],previous=records(grid);
        const markers=tab?.developerMetadata||[],managed=markers.some(m=>m.metadataKey===MARK&&m.metadataValue===title);
        if(managed&&same(previous,next))continue;
        if(!same(previous,base))stale();
        if(!managed&&(!confirmFirst||!await confirmFirst(title)))throw Error('Запись отменена. Введённые значения остались в окне.');
        const sheetId=tab?.properties.sheetId??newId();
        const sourceIndex=tab?sheets.indexOf(tab):sheets.length;
        if(tab&&!Number.isInteger(tab.properties.index))throw Error('Google не подтвердил позицию листа. Обновите страницу');
        if(!tab)requests.push({addSheet:{properties:{sheetId,title,index:sourceIndex,gridProperties:{columnCount:4,frozenRowCount:1}}}});
        if(!tab)sheets.push({properties:{sheetId,title,index:sourceIndex}});
        if(!managed){
          const date=new Intl.DateTimeFormat('ru-RU',{timeZone:'Asia/Novosibirsk',day:'2-digit',month:'2-digit',year:'numeric'}).format(new Date());
          const baseName=title+'_до_'+date;let backup=baseName,i=2;
          while(sheets.some(s=>s.properties.title===backup))backup=baseName+'_'+i++;
          const backupId=newId();
          sheets.splice(sourceIndex+1,0,{properties:{sheetId:backupId,title:backup}});
          backups.push({sheetId,backupId,title});
          requests.push({duplicateSheet:{sourceSheetId:sheetId,newSheetId:backupId,newSheetName:backup,insertSheetIndex:sourceIndex+1}});
        }
        const generation=Math.max(0,...markers.filter(m=>m.metadataKey===VERSION).map(m=>Number(m.metadataValue)||0))+1;
        // The same expected version produces the same unique metadata ID. A concurrent save fails atomically.
        const marker=(metadataKey,metadataValue,metadataId)=>({createDeveloperMetadata:{developerMetadata:{metadataKey,metadataValue,metadataId,visibility:'DOCUMENT',location:{sheetId}}}});
        const offset=title===SALES?1800000000:1900000000;
        if(!managed)requests.push(marker(MARK,title,offset));
        requests.push(marker(VERSION,String(generation),offset+generation));
        const indexes=new Map(grid.slice(1).map((r,i)=>[id(r),i+1])),newRows=[];
        if(!grid.length)requests.push({updateCells:{start:{sheetId,rowIndex:0,columnIndex:0},rows:[{values:HEADER.map(value)}],fields:'userEnteredValue'}});
        const desired=new Map(next.map(r=>[id(r),r]));
        for(const [key,i] of indexes){
          if(!desired.has(key)&&grid[i][3]!=null&&grid[i][3]!=='')requests.push({updateCells:{start:{sheetId,rowIndex:i,columnIndex:3},rows:[{values:[value('')]}],fields:'userEnteredValue'}});
        }
        for(const row of next){
          const i=indexes.get(id(row));
          if(i===undefined)newRows.push({values:row.map(value)});
          else if(grid[i][3]!==row[3])requests.push({updateCells:{start:{sheetId,rowIndex:i,columnIndex:3},rows:[{values:[value(row[3])]}],fields:'userEnteredValue'}});
        }
        if(newRows.length)requests.push({appendCells:{sheetId,rows:newRows,fields:'userEnteredValue'}});
      }
      if(requests.length)await request(':batchUpdate','POST',{requests},epoch,true);
      if(backups.length){
        const updated=await list(epoch,true);
        for(const {sheetId,backupId,title} of backups){
          const source=updated.find(s=>s.properties.sheetId===sheetId),backup=updated.find(s=>s.properties.sheetId===backupId);
          if(!source||!backup||backup.properties.index!==source.properties.index+1)throw Error('Google принял запись. Проверьте копию справа от «'+title+'».');
        }
      }
      const result={};
      const verified=requests.length?await reader.batch(titles.map(range),epoch):grids;
      changes.forEach(({title,next},i)=>{
        result[title]=records(verified[i]);
        if(!same(result[title],next))throw Error('Google вернул другие значения при проверке. Введённые значения остались в окне.');
      });
      return result;
    }
    async function save(title,base,next,confirmFirst){
      target(title);
      return (await saveMany([{title,base,next}],confirmFirst))[title];
    }
    return {save,saveMany};
  }
  return {SALES,PAY,HEADER,MARK,VERSION,WRITER_VERSION,records,checkRows,same,usesPrivatePayroll,attach};
});
