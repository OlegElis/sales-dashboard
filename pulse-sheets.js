/* Read-only Sheets transport. No RTDB, API-key feed, or public fallback. */
(function(root,factory){
  const api=factory();
  if(typeof module==='object'&&module.exports)module.exports=api;else root.PulseSheets=api;
})(typeof window==='undefined'?globalThis:window,function(){
  'use strict';
  const HEADERS=['kind','id','deal_id','date','amount','manager_id','manager','source','source_name','service_group','service','stage_id','stage','branch','technical','crm_url','snapshot_at','contract_date','state','schema_version','expected_rows','type','type_id','group_origin','products_json','agent_id','agent','finance_json','client_surname','client_name','collections_json','deal_payments_json','meeting_agent_json'];
  const META_HEADERS=['revision','snapshotAt','rowCount','columnCount','sha256','schemaVersion','sourceSheet'];
  const SCOPE='https://www.googleapis.com/auth/drive.file';
  class SheetsError extends Error{constructor(code,message){super(message);this.code=code;}}
  const fail=(code,message)=>{throw new SheetsError(code,message);};
  const str=v=>v==null?'':String(v);
  function normalize(rows,width){return rows.map(row=>Array.from({length:width},(_,i)=>str(row[i])));}
  async function digest(rows){
    const bytes=new TextEncoder().encode(JSON.stringify(rows));
    const sum=await crypto.subtle.digest('SHA-256',bytes);
    return Array.from(new Uint8Array(sum),x=>x.toString(16).padStart(2,'0')).join('');
  }
  function parseMeta(rows,sheet){
    if(!rows?.[1]||META_HEADERS.some((h,i)=>rows[0]?.[i]!==h))fail('setup','Служебный лист ревизии ещё не подготовлен.');
    const [revision,snapshotAt,count,width,sha,schema,source]=rows[1].map(str),rowCount=Number(count);
    if(!/^[a-f0-9]{64}$/.test(revision)||sha!==revision||!snapshotAt||!Number.isSafeInteger(rowCount)||rowCount<2||rowCount>100000||width!=='33'||schema!=='1'||source!==sheet)fail('integrity','Неверная ревизия источника.');
    return {revision,snapshotAt,rowCount};
  }
  function parseSettings(rows){
    if(['section','period','key','value'].some((h,i)=>rows?.[0]?.[i]!==h))fail('setup','Лист настроек ещё не подготовлен.');
    const out={planDefault:{},planMonths:{},productPlans:{},startDates:{}},seen=new Set(),fields=['deals','avgCheck','conv1','conv24','total'];
    for(const values of rows.slice(1)){
      const [section,period,key,value]=Array.from({length:4},(_,i)=>str(values[i]).trim());
      if(!section&&!period&&!key&&!value)continue;
      const id=JSON.stringify([section,period,key]);
      if(seen.has(id)||['__proto__','constructor','prototype'].includes(key))fail('settings','Повтор или неверный ключ в настройках.');seen.add(id);
      if(!Object.hasOwn(out,section)||!key)fail('settings','Неизвестный раздел настроек.');
      if(section==='startDates'){
        const m=value.match(/^(\d{2})\.(\d{2})\.(\d{4})$/),d=m&&new Date(Date.UTC(+m[3],+m[2]-1,+m[1]));
        if(period||!m||d.getUTCFullYear()!==+m[3]||d.getUTCMonth()!==+m[2]-1||d.getUTCDate()!==+m[1])fail('settings','Дата найма должна быть ДД.ММ.ГГГГ.');
        out.startDates[key]=value;continue;
      }
      if(section==='planDefault'?period:!/^\d{4}-(0[1-9]|1[0-2])$/.test(period))fail('settings','Период настроек должен быть ГГГГ-ММ.');
      if(section!=='productPlans'&&!fields.includes(key))fail('settings','Неизвестный показатель плана.');
      if(value==='')continue; // An absent product plan is not a zero plan.
      const number=Number(value.replace(',','.'));
      if(!Number.isFinite(number)||number<0||number>1e9||((key==='conv1'||key==='conv24')&&number>100))fail('settings','Некорректное число в настройках.');
      if(section==='planDefault')out.planDefault[key]=number;
      else (out[section][period]??={})[key]=number;
    }
    if(fields.some(k=>!Object.hasOwn(out.planDefault,k)))fail('settings','Заполните все пять планов по умолчанию.');
    return out;
  }
  // Adapted from finance-dashboard _snapIdb / _snapWho. One record, scoped to user.
  // Serial writes and clearing prevent a late previous session from restoring data.
  function cache(indexedDB){
    let queue=Promise.resolve();
    function _snapIdb(){return new Promise((resolve,reject)=>{
      if(!indexedDB)return reject(Error('No IndexedDB'));
      const q=indexedDB.open('pulseSheets',1);
      q.onupgradeneeded=()=>q.result.createObjectStore('snapshot');
      q.onsuccess=()=>resolve(q.result);q.onerror=()=>reject(q.error);
    });}
    function operation(mode,action){
      const job=queue.then(async()=>{const db=await _snapIdb();try{return await new Promise((resolve,reject)=>{
        const tx=db.transaction('snapshot',mode),request=action(tx.objectStore('snapshot'));
        tx.oncomplete=()=>resolve(request?.result);tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error);
      });}finally{db.close();}});
      queue=job.catch(()=>{});return job;
    }
    return {get:()=>operation('readonly',s=>s.get('cur')).catch(()=>null),
      put:(record,valid)=>operation('readwrite',s=>valid()?s.put(record,'cur'):null).catch(()=>{}),
      clear:()=>operation('readwrite',s=>s.clear())};
  }
  class Reader{
    constructor(config,options={}){
      this.config=config;this.fetch=options.fetch||globalThis.fetch.bind(globalThis);this.now=options.now||Date.now;
      this.cache=options.cache||cache(globalThis.indexedDB);this.onExpired=options.onExpired||(()=>{});this.onDenied=options.onDenied||(()=>{});
      this.log=options.log||((value)=>console.info('[Пульс: загрузка]',value));this.sleep=options.sleep||(ms=>new Promise(r=>setTimeout(r,ms)));
      this.epoch=0;this.controllers=new Set();this.calls=[];this.token='';this.user=null;this.expiresAt=0;this.inflight=null;
    }
    _snapWho(){return this.user?.uid+'|'+this.config.sheetId+'|v1';}
    valid(epoch){if(epoch!==this.epoch||!this.user)fail('cancelled','Сессия закрыта.');}
    setSession(user,token){this.abort();this.user=user;this.token=token;this.expiresAt=this.now()+60*60*1000;}
    abort(){this.epoch++;this.controllers.forEach(c=>c.abort());this.controllers.clear();this.inflight=null;}
    async clear(){this.abort();this.user=null;this.token='';this.expiresAt=0;await this.cache.clear();}
    checkToken(){
      if(!this.token||this.now()>=this.expiresAt){this.token='';this.onExpired();return false;}return true;
    }
    async reserve(epoch){
      // Shared browser budget where Web Locks is supported; other apps' quotas
      // are still handled via 429. Never put credentials in this coordination key.
      const key='pulse-sheets-rate:'+this.user.uid;
      const take=()=>{
        let times=this.calls;
        try{const stored=globalThis.localStorage?.getItem(key);if(stored)times=JSON.parse(stored);}catch{}
        times=(Array.isArray(times)?times:[]).filter(t=>Number.isFinite(t)&&this.now()-t<60000);
        if(times.length>=40)return Math.max(50,60050-(this.now()-times[0]));
        times.push(this.now());this.calls=times;
        try{globalThis.localStorage?.setItem(key,JSON.stringify(times));}catch{}
        return 0;
      };
      for(;;){this.valid(epoch);const wait=globalThis.navigator?.locks?await navigator.locks.request(key,take):take();if(!wait)return;await this.sleep(wait);}
    }
    async batch(ranges,epoch=this.epoch){
      this.valid(epoch);if(!this.checkToken())fail('expired','Сессия Google истекла.');
      const params=new URLSearchParams({valueRenderOption:'UNFORMATTED_VALUE',fields:'valueRanges(values)'});
      ranges.forEach(r=>params.append('ranges',r));
      const url='https://sheets.googleapis.com/v4/spreadsheets/'+encodeURIComponent(this.config.sheetId)+'/values:batchGet?'+params;
      for(let attempt=0;attempt<3;attempt++){
        await this.reserve(epoch);this.valid(epoch);
        const control=new AbortController();this.controllers.add(control);const timer=setTimeout(()=>control.abort(),30000);
        let response,body;
        try{response=await this.fetch(url,{method:'GET',headers:{Authorization:'Bearer '+this.token},cache:'no-store',credentials:'omit',signal:control.signal});body=await response.json();}
        catch{this.valid(epoch);fail('network','Нет ответа Google. Показан прежний срез.');}
        finally{clearTimeout(timer);this.controllers.delete(control);}
        this.valid(epoch);
        if(response.ok){if(!Array.isArray(body.valueRanges))fail('integrity','Неверный ответ таблицы.');return body.valueRanges.map(v=>v.values||[]);}
        if(response.status===401){this.token='';this.onExpired();fail('expired','Сессия Google истекла.');}
        const reasons=JSON.stringify([body.error?.details,body.error?.errors]);
        if(/SERVICE_DISABLED|accessNotConfigured|API_KEY_SERVICE_BLOCKED/.test(reasons))fail('setup','В проекте Google не включён нужный API.');
        if(/ACCESS_TOKEN_SCOPE_INSUFFICIENT|insufficientPermissions/.test(reasons))fail('scope','Разрешение на таблицу не предоставлено. Повторите вход.');
        if(response.status===403||response.status===404){this.onDenied();fail('denied','Нет доступа к таблице.');}
        if((response.status===429||response.status>=500)&&attempt<2){await this.sleep(1000*2**attempt+Math.random()*500);continue;}
        if(response.status===400)fail('setup','Проверьте названия служебного листа и листа настроек.');
        fail('network','Google не подтвердил чтение. Повторите позже.');
      }
    }
    async checkpoint(){
      const epoch=this.epoch,c=this.config;
      if(this.readControls)return this.readControls(epoch);
      const [meta,settings]=await this.batch([`'${c.revisionSheet}'!A1:G2`,`'${c.settingsSheet}'!A1:D2000`],epoch);
      return {meta:parseMeta(meta,c.dataSheet),settings:parseSettings(settings)};
    }
    load(){
      if(this.inflight)return this.inflight;
      const epoch=this.epoch,task=this._load(epoch).finally(()=>{if(this.inflight===task)this.inflight=null;});
      this.inflight=task;return task;
    }
    async _load(epoch){
      const started=this.now(),who=this._snapWho(),first=await this.checkpoint();this.valid(epoch);
      let matrix,hit=false,record=await this.cache.get();this.valid(epoch);
      if(record?.who===who&&record.revision===first.meta.revision&&Array.isArray(record.matrix)){
        if(await digest(record.matrix)===first.meta.revision){matrix=record.matrix;hit=true;}
      }
      if(!matrix){
        const jobs=[];for(let start=0;start<first.meta.rowCount;start+=2000)jobs.push(start);
        const parts=Array(jobs.length);let next=0;
        const worker=async()=>{while(next<jobs.length){
          const index=next++,start=jobs[index],end=Math.min(start+2000,first.meta.rowCount);
          const [rows]=await this.batch([`'${this.config.dataSheet}'!A${start+1}:AG${end}`],epoch);
          if(rows.length!==end-start)fail('integrity','Неполная часть выгрузки.');
          parts[index]=normalize(rows,33);
        }};
        await Promise.all(Array.from({length:Math.min(4,jobs.length)},worker));
        matrix=parts.flat();
        const last=await this.checkpoint();this.valid(epoch);
        if(last.meta.revision!==first.meta.revision)fail('changed','Источник обновился во время чтения. Повторите загрузку.');
        first.settings=last.settings;
        if(await digest(matrix)!==first.meta.revision)fail('integrity','Данные не совпали с контрольной суммой.');
      }
      this.valid(epoch);
      if(matrix.length!==first.meta.rowCount||HEADERS.some((h,i)=>matrix[0]?.[i]!==h))fail('integrity','Изменились колонки источника.');
      const feed={rows:matrix.slice(1),settings:first.settings,revision:first.meta.revision};
      if(!hit)await this.cache.put({who,revision:feed.revision,matrix},()=>epoch===this.epoch&&who===this._snapWho());
      this.valid(epoch);
      this.log({bytes:new TextEncoder().encode(JSON.stringify(matrix)).length,cache:hit,ms:Math.round(this.now()-started)});
      return feed;
    }
  }
  return {HEADERS,META_HEADERS,SCOPE,SheetsError,normalize,digest,parseMeta,parseSettings,cache,Reader};
});
