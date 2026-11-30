const vm=require('node:vm'),fs=require('node:fs'),S=require('../pulse-sheets');
function loginFixture({search='',hostname='olegelis.github.io',reduced=false,localConfigAvailable=true,presence=null}={}){
  class Element{
    constructor(){this.hidden=false;this.disabled=false;this.dataset={};this.style={};this.attrs={};this.children=[];this.textContent='';const c=new Set();this.classList={add:n=>c.add(n),remove:n=>c.delete(n),contains:n=>c.has(n)};}
    setAttribute(k,v){this.attrs[k]=v;}addEventListener(){}replaceChildren(){this.children=[];}appendChild(n){this.children.push(n);}focus(){this.focused=true;}
    querySelector(){return this.icon||(this.icon=new Element());}
  }
  const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);},timers=[],events={},reads=[];
  let callback,popupCalls=0,inits=0,clears=0,cacheClears=0,accessError=null,reader,popup;
  const user=(email='o017ev@gmail.com',uid='owner')=>({uid,email,emailVerified:true,reauthenticateWithPopup:()=>auth.signInWithPopup()});
  let account=user();
  const auth={setPersistence:async()=>{},onAuthStateChanged(cb){callback=cb;cb(null);},signInWithPopup:async()=>{popupCalls++;if(popup)return popup();await callback(account);return {user:account,credential:{accessToken:'token'}};},signOut:async()=>callback(null)};
  const firebase={initializeApp(){},auth:Object.assign(()=>auth,{Auth:{Persistence:{SESSION:'session'}},GoogleAuthProvider:class{setCustomParameters(){}addScope(scope){if(scope!==S.SCOPE&&!(presence&&scope==='https://www.googleapis.com/auth/userinfo.email'))throw Error('scope');}}})};
  class Reader{
    constructor(_,options){reader=this;this.options=options;this.cache={clear:async()=>{cacheClears++;}};this.expiresAt=Date.now()+3600000;}
    setSession(u,t){this.user=u;this.token=t;}
    async clear(){this.token='';await this.cache.clear();}
    checkToken(){if(!this.token){this.options.onExpired();return false;}return true;}
    async load(){reads.push('sheet');if(accessError)throw accessError;return {rows:[],revision:'abc',settings:{planDefault:{},productPlans:{}}};}
    async checkpoint(){reads.push('revision');if(accessError)throw accessError;return {meta:{revision:'abc'},settings:{planDefault:{},productPlans:{}}};}
  }
  const ctx={document:{readyState:'complete',getElementById:el,createElement:()=>new Element(),querySelectorAll:()=>[],addEventListener:(n,fn)=>events[n]=fn,body:new Element()},location:{hostname,search,origin:'https://olegelis.github.io'},firebase,PULSE_FIREBASE_CONFIG:{projectId:'test'},PULSE_GOOGLE_CONFIG:{sheetId:'book',ownerEmail:'o017ev@gmail.com',pickerApiKey:''},PulseSheets:{...S,Reader},URLSearchParams,
    fetch:async()=>({ok:localConfigAvailable,json:async()=>({pickerApiKey:'AIza'+'x'.repeat(35)})}),
    localStorage:{removeItem(){}},settingsSync:{},receiveSharedSettings(){},productPlansForFirebase:x=>x,updateSettingsStatus(){},rememberProtectedMarkup(){},loadSettings(){},init:async()=>{inits++;},clearProtectedView:()=>{clears++;},matchMedia:()=>({matches:reduced}),addEventListener:(n,fn)=>events[n]=fn,
    clearInterval(){},setTimeout(fn,ms){const t={fn,ms};timers.push(t);return t;},clearTimeout(t){if(t)t.cancelled=true;},console};
  if(presence)ctx.PulsePresence={connect:typeof presence==='function'?presence:()=>presence};
  ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync('pulse-access.js','utf8'),ctx);
  const flush=async()=>{for(let i=0;i<15;i++)await Promise.resolve();};
  return {ctx,el,reads,timers,events,flush,user,emit:u=>callback(u),account:u=>{account=u;},popup:fn=>{popup=fn;},error:e=>{accessError=e;},reader:()=>reader,stats:()=>({popupCalls,inits,clears,cacheClears})};
}
module.exports={loginFixture};
