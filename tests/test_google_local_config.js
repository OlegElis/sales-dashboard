const assert=require('node:assert/strict'),{loadLocalPickerKey}=require('../pulse-access'),{loginFixture}=require('./login_fixture');
(async()=>{
  const fs=require('node:fs'),{createHash}=require('node:crypto');
  const page=fs.readFileSync('dashboard.html','utf8');
  const localAssets=[...page.matchAll(/(?:src|href)="([\w-]+\.(?:js|css))(?:\?[^"]*)?"/g)].map(match=>match[1]);
  assert.ok(localAssets.includes('pulse-release.js')&&localAssets.includes('pulse-plans.css'));
  for(const name of localAssets){
    const version=createHash('sha256').update(fs.readFileSync(name)).digest('hex').slice(0,16);
    assert.ok(page.includes('="'+name+'?v='+version+'"'),name+' must have its current content hash in the URL');
  }
  const key='AIza'+'x'.repeat(35),unwanted=()=>{throw Error('Unexpected local config read');};
  for(const location of [{hostname:'olegelis.github.io'},{hostname:'127.0.0.1',search:'?preview=local'}]){
    const config={pickerApiKey:''};await loadLocalPickerKey(location,config,unwanted);assert.equal(config.pickerApiKey,'');
  }
  const explicit={pickerApiKey:'configured-key'};await loadLocalPickerKey({hostname:'localhost'},explicit,unwanted);assert.equal(explicit.pickerApiKey,'configured-key');
  for(const hostname of ['localhost','127.0.0.1','[::1]']){
    const config={sheetId:'approved-sheet',pickerApiKey:''};
    await loadLocalPickerKey({hostname},config,async(path,options)=>{
      assert.equal(path,'data/google-access.local.json');assert.equal(options.cache,'no-store');
      return {ok:true,json:async()=>({pickerApiKey:key,sheetId:'different-sheet',ownerEmail:'other@example.com'})};
    });
    assert.deepEqual(config,{sheetId:'approved-sheet',pickerApiKey:key},'Only the local Picker key is applied');
  }
  for(const read of [async()=>({ok:false}),async()=>{throw Error('Offline');},async()=>({ok:true,json:async()=>({pickerApiKey:'invalid'})})]){
    await assert.rejects(loadLocalPickerKey({hostname:'127.0.0.1'},{pickerApiKey:''},read),{code:'local-config'});
  }
  const ready=loginFixture({hostname:'127.0.0.1'});await ready.flush();assert.equal(ready.el('login-btn').disabled,false);assert.equal(ready.ctx.PULSE_GOOGLE_CONFIG.pickerApiKey,key);assert.deepEqual(ready.reads,[]);
  const missing=loginFixture({hostname:'127.0.0.1',localConfigAvailable:false});await missing.flush();assert.equal(missing.el('login-btn').disabled,true);assert.match(missing.el('login-error').textContent,/локальный ключ/);assert.deepEqual(missing.reads,[]);
  console.log('Local Google config: loopback only, preview excluded, approved sheet preserved, missing key fails closed, login ready without data reads passed');
})().catch(error=>{console.error(error);process.exitCode=1;});
