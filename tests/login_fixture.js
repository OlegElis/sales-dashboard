const vm=require('node:vm'),fs=require('node:fs'),{webcrypto}=require('node:crypto');
// Runs the actual access module with a deterministic Auth/RTDB transport, no network.
function loginFixture({search='',hostname='olegelis.github.io',reduced=false}={}){
  class Element{
    constructor(){this.hidden=false;this.disabled=false;this.dataset={};this.style={};this.attrs={};this.children=[];const c=new Set();this.classList={add:n=>c.add(n),remove:n=>c.delete(n),contains:n=>c.has(n)};}
    setAttribute(k,v){this.attrs[k]=v;}addEventListener(){}replaceChildren(){this.children=[];}appendChild(n){this.children.push(n);}focus(){this.focused=true;}
    querySelector(){return this.icon||(this.icon=new Element());}
  }
  const nodes=new Map(),el=id=>{if(!nodes.has(id))nodes.set(id,new Element());return nodes.get(id);},reads=[],listeners=new Map(),timers=[];
  let authCallback,popup=()=>new Promise(()=>{}),popupCalls=0,inits=0,clears=0;
  const values={'pulsePrivate/ownerUid':'owner','pulsePrivate/settings':{},'.info/connected':true};
  const ref=path=>({once:async()=>{reads.push(path);return{val:()=>values[path]??null};},on(_,cb){reads.push(path);listeners.set(path,cb);cb({val:()=>values[path]??null,forEach(){}});},off(){listeners.delete(path);},set:async()=>{},update:async()=>{},remove:async()=>{},onDisconnect:()=>({remove:async()=>{}})});
  const auth={setPersistence:async()=>{},useEmulator(){},onAuthStateChanged(cb){authCallback=cb;cb(null);},signInWithPopup:()=>{popupCalls++;return popup();},signOut:async()=>authCallback(null)};
  const firebase={initializeApp(){},auth:Object.assign(()=>auth,{Auth:{Persistence:{SESSION:'session'}},GoogleAuthProvider:class{setCustomParameters(){}}}),database:Object.assign(()=>({ref,useEmulator(){}}),{ServerValue:{TIMESTAMP:1}})};
  const ctx={document:{readyState:'complete',getElementById:el,createElement:()=>new Element(),querySelectorAll:()=>[],body:new Element()},location:{hostname,search},firebase,PULSE_FIREBASE_CONFIG:{projectId:'test'},URLSearchParams,crypto:webcrypto,TextEncoder,
    settingsSync:{},receiveSharedSettings(){},updateSettingsStatus(){},rememberProtectedMarkup(){},loadSettings(){},init:async()=>{inits++;},clearProtectedView:()=>{clears++;},matchMedia:()=>({matches:reduced}),
    setInterval(){return 0;},clearInterval(){},setTimeout(fn,ms){const t={fn,ms};timers.push(t);return t;},clearTimeout(t){if(t)t.cancelled=true;},console};
  ctx.window=ctx;vm.createContext(ctx);vm.runInContext(fs.readFileSync('pulse-access.js','utf8'),ctx);
  const flush=async()=>{for(let i=0;i<12;i++)await Promise.resolve();};
  return {ctx,el,reads,values,listeners,timers,flush,user:(email='owner@pulse.example',uid='owner')=>({uid,email,emailVerified:true,getIdTokenResult:async()=>({signInProvider:'google.com'})}),emit:user=>authCallback(user),popup:fn=>{popup=fn;},stats:()=>({popupCalls,inits,clears})};
}
module.exports={loginFixture};
