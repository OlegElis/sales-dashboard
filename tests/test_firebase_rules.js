// Real Auth + RTDB emulators. No request can reach a production Firebase project.
const assert=require('node:assert/strict'),fs=require('node:fs');
const {emailKey,mode}=require('../pulse-access');
const DB='http://127.0.0.1:9000',AUTH='http://127.0.0.1:9099';
async function request(path,method='GET',body,token){
  const url=new URL(path+'.json',DB);url.searchParams.set('ns','demo-pulse-private-default-rtdb');
  if(token&&token!=='owner')url.searchParams.set('auth',token); // Auth emulator ID token, not a service-account bearer.
  const response=await fetch(url,{method,headers:{'Content-Type':'application/json',...(token==='owner'?{Authorization:'Bearer owner'}:{})},...(body===undefined?{}:{body:JSON.stringify(body)})});
  return {status:response.status,value:await response.json()};
}
async function google(email,{verified=true,provider='google.com'}={}){
  const payload={sub:'test-'+email,email,email_verified:verified,name:'Local access test'};
  const response=await fetch(AUTH+'/identitytoolkit.googleapis.com/v1/accounts:signInWithIdp?key=demo-pulse-private',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({postBody:new URLSearchParams({providerId:provider,id_token:JSON.stringify(payload)}).toString(),requestUri:'http://localhost',returnSecureToken:true})});
  const data=await response.json();assert.equal(response.status,200,JSON.stringify(data.error));return data;
}
async function denied(path,method,body,token){const result=await request(path,method,body,token);assert.ok([401,403].includes(result.status),`${method} ${path} should be denied: ${result.status}`);}
(async()=>{
  assert.equal(emailKey('  First.Last@example.test '),'first,last@example,test');
  assert.throws(()=>emailKey('bad/name@example.test'));assert.throws(()=>emailKey('bad,name@example.test'));
  for(const search of ['?preview=local','?auth=emulator'])assert.equal(mode({hostname:'olegelis.github.io',search}),'private');
  assert.equal(mode({hostname:'127.0.0.1',search:'?auth=emulator'}),'emulator');
  assert.equal(mode({hostname:'127.0.0.1',search:'?preview=local'}),'preview');
  const owner=await google('owner@pulse.example'),employee=await google('employee@pulse.example'),stranger=await google('outsider@pulse.example');
  const key=emailKey(employee.email),entry={email:employee.email,enabled:true,addedAt:1};
  const snapshot={version:1,revision:'a'.repeat(64),payload:'{"rows":[["private"]]}'};
  assert.equal((await request('pulsePrivate','PUT',{ownerUid:owner.localId,snapshot,access:{[key]:entry},settings:{planDefault:{deals:16}}},'owner')).status,200);
  await denied('pulsePrivate/snapshot','GET');
  await denied('pulsePrivate/snapshot','GET',undefined,stranger.idToken);
  await denied('pulsePrivate','GET',undefined,employee.idToken);
  await denied('pulsePrivate/access','GET',undefined,employee.idToken);
  await denied('pulsePrivate/access/other@pulse,example','GET',undefined,employee.idToken);
  assert.equal((await request('pulsePrivate/access/'+key,'GET',undefined,employee.idToken)).status,200);
  assert.deepEqual((await request('pulsePrivate/snapshot','GET',undefined,employee.idToken)).value,snapshot);
  assert.equal((await request('pulsePrivate/settings','GET',undefined,employee.idToken)).status,200);
  for(const token of [employee.idToken,stranger.idToken]){
    await denied('pulsePrivate/access/'+key,'PUT',entry,token);
    await denied('pulsePrivate/settings','PUT',{planDefault:{deals:999}},token);
    await denied('pulsePrivate/ownerUid','PUT',stranger.localId,token);
    await denied('pulsePrivate/snapshot','PUT',snapshot,token);
  }
  await denied('pulsePrivate/snapshot','PUT',snapshot,owner.idToken);
  await denied('pulsePrivate/ownerUid','PUT',stranger.localId,owner.idToken);
  assert.equal((await request('pulsePrivate/settings/planDefault/deals','PUT',17,owner.idToken)).status,200);
  assert.equal((await request('pulsePrivate/access','GET',undefined,owner.idToken)).status,200);
  await denied('pulsePrivate/access/'+key,'PUT',{...entry,role:'admin'},owner.idToken);
  await denied('pulsePrivate/access/'+key,'PUT',{...entry,email:'other@pulse.example'},owner.idToken);
  assert.equal((await request('pulsePrivate/access/'+key,'DELETE',undefined,owner.idToken)).status,200);
  // Existing token becomes insufficient immediately, not just after re-login.
  await denied('pulsePrivate/snapshot','GET',undefined,employee.idToken);
  await denied('pulsePrivate/settings','GET',undefined,employee.idToken);
  assert.equal((await request('pulsePrivate/access/'+key,'PUT',entry,owner.idToken)).status,200);
  assert.equal((await request('pulsePrivate/snapshot','GET',undefined,employee.idToken)).status,200);
  const passwordResponse=await fetch(AUTH+'/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-pulse-private',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'password-user@pulse.example',password:'Local-only-test-123',returnSecureToken:true})});
  let passwordUser=await passwordResponse.json();
  if(passwordResponse.status!==200){const response=await fetch(AUTH+'/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo-pulse-private',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({email:'password-user@pulse.example',password:'Local-only-test-123',returnSecureToken:true})});passwordUser=await response.json();}
  assert.ok(passwordUser.idToken);
  assert.equal((await request('pulsePrivate/access/password-user@pulse,example','PUT',{email:'password-user@pulse.example',enabled:true,addedAt:1},owner.idToken)).status,200);
  await denied('pulsePrivate/snapshot','GET',undefined,passwordUser.idToken);
  await denied('pulsePrivate/access/'+key,'PATCH',{enabled:true},employee.idToken);
  await denied('settings','GET',undefined,employee.idToken);
  await denied('settings','PUT',{},employee.idToken);
  console.log('Firebase rules: anonymous and outsider denied; allowlisted viewer reads; owner adds/removes; active token revoked; no self-grant, snapshot/owner write or legacy-root access. PASS');
})().catch(error=>{console.error(error.message);process.exitCode=1;});
