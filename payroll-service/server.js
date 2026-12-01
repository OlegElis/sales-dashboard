'use strict';
const {createServer}=require('node:http');
const Domain=require('./domain');
function handler(repo,verify,origins,now=()=>new Date()){
  return async function(req,res){
    const origin=req.headers.origin;
    const reply=(status,value)=>{res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store','Vary':'Origin',
      ...(origins.includes(origin)?{'Access-Control-Allow-Origin':origin,'Access-Control-Allow-Headers':'Authorization, Content-Type','Access-Control-Allow-Methods':'POST, OPTIONS'}:{})});res.end(JSON.stringify(value));};
    if(!origins.includes(origin))return reply(403,{error:'Нет доступа.'});
    if(req.method==='OPTIONS')return reply(200,{});
    if(req.method!=='POST'||req.url!=='/payroll')return reply(404,{error:'Нет такой команды.'});
    try{
      const token=/^Bearer (\S+)$/.exec(req.headers.authorization||'')?.[1];
      const identity=token?await verify(token).catch(()=>null):null;
      if(!identity?.email_verified||identity.firebase?.sign_in_provider!=='google.com')return reply(401,{error:'Требуется вход через Google.'});
      const actor=await repo.membership(identity.email.toLowerCase());
      if(!actor)return reply(403,{error:'Нет доступа к планам.'});
      const chunks=[];let length=0;
      for await(const chunk of req){length+=chunk.length;if(length>1500000)return reply(413,{error:'Слишком много изменений.'});chunks.push(chunk);}
      const data=JSON.parse(Buffer.concat(chunks).toString('utf8')),write=data.action==='save';
      if(!write&&data.action!=='read')return reply(400,{error:'Неизвестная команда.'});
      if(write&&!actor.owner)return reply(403,{error:'Сохраняет только владелец.'});
      let tables=await repo.load();const shared=await repo.shared(tables),stamp=now();
      let models=Domain.readModels(tables,shared);
      if(write){
        if(!/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(data.id||''))return reply(400,{error:'Некорректный номер сохранения.'});
        if(tables.version!=='pulse_'+data.id){
          if(tables.version!==data.expected)return reply(409,{error:'Планы изменились после открытия. Черновик сохранён в окне.'});
          if(!tables.managed&&data.confirmBackup!==true)return reply(409,{error:'Подтвердите первую запись с резервными копиями.'});
          let next;try{next=Domain.applyEdits(models,data.edits);}catch(e){return reply(400,{error:e.message});}
          try{await repo.save(tables,models,next,actor,data.id,stamp);}catch(e){
            const seen=await repo.load();
            if(seen.version!=='pulse_'+data.id){
              if(seen.version!==tables.version)return reply(409,{error:'Планы изменились во время сохранения.'});
              throw e;
            }
          }
          tables=await repo.load();models=Domain.readModels(tables,shared);
        }
      }
      return reply(200,Domain.project(models,shared,actor,tables.version,stamp));
    }catch(error){return reply(error instanceof SyntaxError?400:503,{error:'Не удалось подтвердить данные закрытой книги.'});}
  };
}
if(require.main===module){
  process.env.TZ='Asia/Novosibirsk';
  const {initializeApp,applicationDefault}=require('firebase-admin/app'),{getAuth}=require('firebase-admin/auth');
  const {GoogleAuth}=require('google-auth-library'),{repository}=require('./sheets');
  initializeApp({credential:applicationDefault(),projectId:process.env.GOOGLE_CLOUD_PROJECT});
  const auth=new GoogleAuth({scopes:['https://www.googleapis.com/auth/spreadsheets']});
  const repo=repository(opts=>auth.request(opts),{publicBook:process.env.PULSE_PUBLIC_BOOK,privateBook:process.env.PULSE_PRIVATE_BOOK,ownerEmail:process.env.PULSE_OWNER_EMAIL});
  createServer(handler(repo,t=>getAuth().verifyIdToken(t,true),(process.env.PULSE_ORIGINS||'').split(',').filter(Boolean))).listen(Number(process.env.PORT)||8080);
}
module.exports={handler};
