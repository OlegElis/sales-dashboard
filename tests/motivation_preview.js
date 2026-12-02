// Local acceptance site with synthetic records, isolated from Google and the production site.
'use strict';
const fs=require('node:fs'),path=require('node:path'),{createServer}=require('node:http');
const {fixture,names,ownerEmail,readerEmail,stamp}=require('./motivation_fixture');
const {handler}=require('../payroll-service/server');
const root=path.resolve(__dirname,'..');
function initFixture(user){
  const clock=Date,offset=clock.parse(user.stamp)-clock.now();
  window.Date=class extends clock{constructor(...args){super(...(args.length?args:[clock.now()+offset]));}static now(){return clock.now()+offset;}};
  const localFetch=window.fetch.bind(window);
  window.fetch=function(input,options){
    const u=new URL(typeof input==='string'?input:input.url||input,location.href);
    if(u.hostname==='sheets.googleapis.com')return localFetch('/demo-sheets'+u.pathname+u.search,options);
    if(u.origin!==location.origin)return Promise.reject(Error('Внешний запрос из тестового сайта отключён'));
    return localFetch(input,options);
  };
  let change;
  const role=new URLSearchParams(location.search).get('role')==='reader'?'reader':'owner';
  const account={uid:role,email:role==='reader'?user.reader:user.owner,emailVerified:true,displayName:role==='reader'?user.name:'Владелец Тестовый',getIdToken:async()=>role};
  const auth={setPersistence:async()=>{},onAuthStateChanged(fn){change=fn;fn(null);},
    async signInWithPopup(){await change(account);return {user:account,credential:{accessToken:user.shared?'fixture-access-'+role:'fixture-access'}};},
    async signOut(){await change(null);}};
  account.reauthenticateWithPopup=()=>auth.signInWithPopup();
  window.firebase={initializeApp(){},auth:Object.assign(()=>auth,{Auth:{Persistence:{SESSION:'session'}},GoogleAuthProvider:class{addScope(){}setCustomParameters(){}}})};
  window.Chart=class{constructor(el,c){this.data=c.data;this.options=c.options;}update(){}resize(){}destroy(){}};
}
async function start(port=0,{privateService=true,loginOwner=ownerEmail}={}){
  const f=await fixture(),origins=[];
  const shared=privateService?null:require('./shared_plans_fixture').sharedBook(f);
  const payroll=privateService&&handler(f.repo,async t=>f.identity(t),origins,()=>new Date(stamp));
  const mime={'.html':'text/html','.js':'application/javascript','.css':'text/css','.json':'application/json'};
  const serve=(res,type,value,status=200)=>{res.writeHead(status,{'Content-Type':type+'; charset=utf-8','Cache-Control':'no-store'});res.end(value);};
  const file=n=>fs.readFileSync(path.join(root,n),'utf8');
  const server=createServer(async(req,res)=>{
    try{
      const u=new URL(req.url,origins[0]),name=u.pathname.slice(1);
      if(name==='payroll'&&payroll)return payroll(req,res);
      if(shared&&u.pathname.startsWith('/demo-sheets/'))return await shared.serve(req,res,u);
      if(name==='dashboard.html'){
        const html=file(name).replace(/<link[^>]+href="https:\/\/[^"]+"[^>]*>/g,'')
          .replace(/<script src="https:\/\/[^"]+"[^>]*><\/script>/g,'')
          .replace(/(<script src="google-access-config\.js[^"]*") integrity="[^"]+"/,'$1')
          .replace('<meta charset="UTF-8">','<meta charset="UTF-8"><script src="/demo-identity.js"></script>');
        return serve(res,mime['.html'],html);
      }
      if(name==='demo-identity.js')return serve(res,mime['.js'],'('+initFixture.toString()+')('+JSON.stringify({reader:readerEmail,owner:loginOwner,name:names[0],stamp,shared:!privateService})+')');
      if(name==='google-access-config.js'){
        const config={privatePayroll:true,payrollServiceUrl:privateService?origins[0]+'/payroll':'',sheetId:'public',dataSheet:'RawData_Pulse_B24',
          revisionSheet:'_Pulse_Revision',settingsSheet:'Настройки_Пульса',ownerEmail:loginOwner,pickerApiKey:'test-key'};
        return serve(res,mime['.js'],'window.PULSE_GOOGLE_CONFIG='+JSON.stringify(config));
      }
      if(u.pathname==='/demo-sheets/v4/spreadsheets/public/values:batchGet'){
        if(req.method!=='GET'||req.headers.authorization!=='Bearer fixture-access')return serve(res,mime['.json'],'{}',403);
        if(!u.searchParams.getAll('ranges').every(r=>/^'(?:Настройки_Пульса|_Pulse_Revision|RawData_Pulse_B24)'!/.test(r)))return serve(res,mime['.json'],'{}',403);
        const result=await f.request({url:'https://sheets.googleapis.com'+u.pathname.slice('/demo-sheets'.length)+u.search,method:'GET'});
        return serve(res,mime['.json'],JSON.stringify(result.data));
      }
      if(name==='assets/google-g.png'){
        res.writeHead(200,{'Content-Type':'image/png'});return res.end(fs.readFileSync(path.join(root,name)));
      }
      if(name==='assets/staff-photos/index.json')return serve(res,mime['.json'],'{}');
      if(/^(?:pulse-[\w-]+|modal-frame|firebase-config)\.(?:js|css|json)$/.test(name)&&fs.existsSync(path.join(root,name)))return serve(res,mime[path.extname(name)],file(name));
      return serve(res,'text/plain','',404);
    }catch(e){return serve(res,'text/plain',e.message,500);}
  });
  await new Promise(resolve=>server.listen(port,'127.0.0.1',resolve));
  const site='http://127.0.0.1:'+server.address().port;origins.push(site);return {site,server,f,shared};
}
function startShared(port=0){
  const config={window:{}};
  require('node:vm').runInNewContext(fs.readFileSync(path.join(root,'google-access-config.js'),'utf8'),config);
  return start(port,{privateService:false,loginOwner:config.window.PULSE_GOOGLE_CONFIG.ownerEmail});
}
if(require.main===module){
  const args=process.argv.slice(2),launch=args.includes('--shared')?startShared:start;
  const port=Number(args.find(arg=>/^\d+$/.test(arg)))||0;
  launch(port).then(({site})=>console.log(site+'/dashboard.html?role=owner'));
}
module.exports={start,startShared};
