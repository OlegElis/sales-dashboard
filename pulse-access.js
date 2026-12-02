/* Firebase identifies the person; Google Sheets alone authorizes data access. */
(function(root){
  'use strict';
  const isLocal=location=>['127.0.0.1','localhost','[::1]'].includes(location?.hostname);
  function mode(location){return isLocal(location)&&new URLSearchParams(location?.search||'').get('preview')==='local'?'preview':'google';}
  async function loadLocalPickerKey(location,config,read){
    if(!isLocal(location)||mode(location)==='preview'||config.pickerApiKey)return;
    let key;
    try{const response=await read('data/google-access.local.json',{cache:'no-store'});if(response.ok)key=(await response.json())?.pickerApiKey;}catch{}
    if(typeof key!=='string'||!/^AIza[\w-]{35}$/.test(key)){
      const error=new Error('Не найден локальный ключ выбора таблицы. Проверьте data/google-access.local.json.');error.code='local-config';throw error;
    }
    config.pickerApiKey=key;
  }
  if(typeof module==='object'&&module.exports){module.exports={mode,loadLocalPickerKey};return;}
  let planStore=null,presence=null,logoutNotice='';
  const state=root.PulseAccess={mode:mode(root.location),ready:false,admin:false,user:null,version:0};
  let auth,reader,canSignIn=false,busy=false,leaveTimer,tokenTimer,feed=null,settingsSignature='',pickerInstance=null,pickerReject=null;
  const el=id=>document.getElementById(id),text=(id,value)=>{const node=el(id);if(node)node.textContent=value;};
  const config=root.PULSE_GOOGLE_CONFIG;
  function showLoginState(view='idle',message=''){
    el('login-screen').dataset.state=view;el('login-btn').disabled=!canSignIn||busy;
    el('login-btn').setAttribute('aria-busy',String(busy));
    text('login-button-label',busy?'Входим…':state.mode==='preview'?'Открыть локальный срез':'Войти через Google');
    el('login-state').hidden=!message;text('login-error',message);
    el('login-switch').hidden=!state.user||view!=='denied';el('login-advice').hidden=view!=='denied';
  }
  function showSignedOut(){showLoginState(logoutNotice?'warning':'idle',logoutNotice);}
  function notice(message='',resume=false){el('google-session-banner').hidden=!message;text('google-session-message',message);el('google-resume').hidden=!resume;el('google-resume').disabled=busy;}
  function expired(){presence?.stop();if(state.ready)notice('Сессия Google истекла ·',true);}
  function lock(message='',view=message?'warning':'idle'){
    presence?.stop();
    state.ready=false;state.admin=false;state.version++;feed=null;settingsSignature='';
    clearTimeout(leaveTimer);clearTimeout(tokenTimer);pickerInstance?.setVisible(false);pickerInstance=null;
    pickerReject?.(new PulseSheets.SheetsError('cancelled','Сессия закрыта.'));pickerReject=null;
    notice();document.body.classList.add('auth-locked');
    document.querySelectorAll('body > :not(#login-screen):not(script)').forEach(node=>{node.inert=true;});
    el('login-screen').style.display='flex';el('login-screen').classList.remove('login-leaving');
    el('settings-button').hidden=true;el('plans-button').hidden=true;el('auth-logout').title='Выход';el('auth-avatar').replaceChildren();text('auth-account','');showLoginState(view,message);
    settingsSync.ready=false;settingsSync.connected=false;
    if(typeof clearProtectedView==='function')clearProtectedView();
  }
  async function clearData(){
    lock();try{await reader?.clear();}catch{showLoginState('warning','Не удалось очистить локальный кэш. Закройте вкладку и очистите данные сайта.');}
    try{localStorage.removeItem('opora_settings_v3');}catch{}
  }
  function errorText(error){
    if(['auth/popup-closed-by-user','auth/cancelled-popup-request','auth/network-request-failed','cancelled-picker'].includes(error?.code))return 'Вход не завершён. Попробуйте ещё раз';
    if(error?.code==='auth/popup-blocked')return 'Разрешите всплывающее окно Google для Пульса.';
    if(error?.code==='auth/unauthorized-domain')return 'Этот адрес ещё не подключён ко входу Google. Сообщите руководителю.';
    if(error?.code==='auth/user-mismatch')return 'Выбран другой аккаунт. Выйдите из Пульса и войдите заново.';
    if(error?.code==='auth/operation-not-allowed')return 'Google-вход ещё не включён в Firebase.';
    return error instanceof PulseSheets.SheetsError?error.message:'Не удалось завершить вход. Проверьте подключение и повторите.';
  }
  async function handleError(error){
    if(error.code==='cancelled')return;
    if(error.code==='expired'){expired();if(!state.ready)showLoginState('warning','Сессия Google истекла. Войдите снова.');return;}
    if(error.code==='denied'||error.code==='scope'){
      const email=state.user?.email||'';await clearData();
      showLoginState(error.code==='denied'?'denied':'warning',error.code==='denied'?email+' нет доступа, попросите руководителя':errorText(error));return;
    }
    if(state.ready)notice(errorText(error),!reader?.checkToken());else showLoginState('warning',errorText(error));
  }
  function acceptSettings(value){
    const signature=JSON.stringify(value);settingsSync.connected=true;
    if(signature===settingsSignature)return;
    try{receiveSharedSettings({...value,productPlans:productPlansForFirebase(value.productPlans)});}
    catch(error){throw new PulseSheets.SheetsError('settings',error.message);}
    settingsSignature=signature;
  }
  async function grant(value){
    acceptSettings(value.settings);
    const first=!state.ready;feed=value;state.revision=value.revision;state.ready=true;state.admin=state.user.emailVerified&&state.user.email?.toLowerCase()===config.ownerEmail;
    if(first)state.version++;
    text('auth-account',state.user.email);el('settings-button').hidden=!state.admin;el('plans-button').hidden=false;
    el('auth-logout').title=state.user.email;
    if(first)root.renderHeaderAvatar?.(el('auth-avatar'),state.user.displayName||state.user.email.split('@')[0]);
    notice();
    document.body.classList.remove('auth-locked');document.querySelectorAll('body > :not(#login-screen):not(script)').forEach(node=>{node.inert=false;});
    el('settings-panel').inert=!el('settings-panel').classList.contains('open');
    await init(!first);if(!state.ready)return;
    if(presence&&reader.checkToken())presence.start(reader.token,state.user);
    const version=state.version,screen=el('login-screen');screen.classList.add('login-leaving');
    const finish=()=>{if(state.ready&&version===state.version){screen.style.display='none';screen.classList.remove('login-leaving');}};
    if(root.matchMedia?.('(prefers-reduced-motion: reduce)').matches)finish();else leaveTimer=setTimeout(finish,300);
    clearTimeout(tokenTimer);tokenTimer=setTimeout(()=>reader.checkToken(),Math.max(0,reader.expiresAt-Date.now()));
  }
  function loadPicker(){return new Promise((resolve,reject)=>{
    if(root.google?.picker)return resolve();
    const load=()=>gapi.load('picker',{callback:resolve,onerror:()=>reject(new PulseSheets.SheetsError('network','Не загрузилось окно выбора Google.')),timeout:20000,ontimeout:()=>reject(new PulseSheets.SheetsError('network','Google не ответил. Повторите выбор таблицы.'))});
    if(root.gapi)return load();
    const script=document.createElement('script');script.src='https://apis.google.com/js/api.js?v='+document.querySelector('meta[name="pulse-build"]').content;script.onload=load;script.onerror=()=>reject(new PulseSheets.SheetsError('network','Не загрузилось окно выбора Google.'));document.head.appendChild(script);
  });}
  async function chooseSheet(token,version){
    if(!config.pickerApiKey)throw new PulseSheets.SheetsError('setup','Google Picker ещё не настроен. Выполните инструкцию GOOGLE_ACCESS_STEPS.');
    await loadPicker();if(version!==state.version)throw new PulseSheets.SheetsError('cancelled','Сессия закрыта.');
    showLoginState('pending','Один раз выберите таблицу «ГК ОПОРА | БФЛ | ОП | ПУЛЬС» в окне Google.');
    return new Promise((resolve,reject)=>{
      pickerReject=reject;
      const view=new google.picker.DocsView(google.picker.ViewId.SPREADSHEETS).setIncludeFolders(false).setQuery('ГК ОПОРА');
      pickerInstance=new google.picker.PickerBuilder().addView(view).setOAuthToken(token).setDeveloperKey(config.pickerApiKey).setAppId(config.projectNumber).setOrigin(location.origin).setLocale('ru').setTitle('Разрешить Пульсу читать таблицу').setCallback(result=>{
        if(version!==state.version){pickerInstance?.setVisible(false);pickerReject=null;return reject(new PulseSheets.SheetsError('cancelled','Сессия закрыта.'));}
        if(result.action===google.picker.Action.CANCEL){pickerInstance=null;pickerReject=null;return reject(new PulseSheets.SheetsError('cancelled-picker','Выбор отменён.'));}
        if(result.action!==google.picker.Action.PICKED)return;
        pickerInstance=null;pickerReject=null;
        if(result.docs?.length!==1||result.docs[0].id!==config.sheetId)return reject(new PulseSheets.SheetsError('wrong-sheet','Выбрана другая таблица. Выберите таблицу Пульса.'));
        resolve();
      }).build();pickerInstance.setVisible(true);
    });
  }
  async function signIn(){
    if(busy)return;busy=true;logoutNotice='';showLoginState('pending');el('google-resume').disabled=true;
    const wasReady=state.ready,startVersion=state.version;
    try{
      const provider=new firebase.auth.GoogleAuthProvider();provider.addScope(PulseSheets.SCOPE);
      if(presence)provider.addScope('https://www.googleapis.com/auth/userinfo.email');
      if(state.user)provider.setCustomParameters({login_hint:state.user.email});
      const result=state.ready?await state.user.reauthenticateWithPopup(provider):await auth.signInWithPopup(provider);
      if(startVersion!==state.version)throw new PulseSheets.SheetsError('cancelled','Сессия закрыта.');
      const user=result.user,token=result.credential?.accessToken;
      if(!user?.emailVerified||!token)throw new PulseSheets.SheetsError('scope','Разрешение Google на таблицу не предоставлено.');
      state.user=user;reader.setSession(user,token);
      let value;
      try{value=await reader.load();}
      catch(error){
        if(error.code!=='denied'||wasReady)throw error;
        await reader.cache.clear();
        try{await chooseSheet(token,state.version);}catch(choice){if(choice.code==='cancelled-picker')throw error;throw choice;}
        value=await reader.load();
      }
      if(startVersion!==state.version)throw new PulseSheets.SheetsError('cancelled','Сессия закрыта.');
      await grant(value);
    }catch(error){await handleError(error);}
    finally{busy=false;el('google-resume').disabled=false;showLoginState(el('login-screen').dataset.state,el('login-error').textContent||'');}
  }
  async function privatePayroll(payload){
    if(!config.payrollServiceUrl)return {unavailable:true,ownName:'',plansGrid:[],motivationGrid:[],department:{}};
    const endpoint=new URL(config.payrollServiceUrl);
    if(endpoint.protocol!=='https:'&&!isLocal(endpoint))throw Error('Некорректный адрес закрытой книги.');
    const user=state.user,version=state.version;
    const idToken=await user.getIdToken();
    const response=await root.fetch(endpoint.href,{method:'POST',cache:'no-store',credentials:'omit',redirect:'error',
      signal:AbortSignal.timeout(30000),headers:{Authorization:'Bearer '+idToken,'Content-Type':'application/json'},body:JSON.stringify(payload)});
    if(state.user!==user||state.version!==version)throw new PulseSheets.SheetsError('cancelled','Сессия закрыта.');
    if(!response.ok){
      if(response.status===401||response.status===403)throw new PulseSheets.SheetsError('denied','Нет доступа к закрытой книге.');
      const message=await response.json().catch(()=>({}));
      throw new PulseSheets.SheetsError('payroll',message.error||'Закрытая книга временно недоступна.');
    }
    const result=await response.json();
    if(!result.version||typeof result.ownName!=='string'||!Array.isArray(result.plansGrid)||!Array.isArray(result.motivationGrid))throw Error('Неполный ответ сервиса ФОТ.');
    return result;
  }
  state.savePayroll=async(edits,expected,id)=>{
    if(!state.ready||!state.admin||!state.checkToken()||!root.PulsePlanStore.usesPrivatePayroll(config))throw Error('Для записи нужна закрытая книга и вход владельца.');
    await root.PulseRelease.beforeWrite(root.PulsePlanStore);
    if(expected==='initial'&&(!root.confirm('Создать датированные копии листов «Планы» и «Мотивация» справа от исходных?')||
       !root.confirm('Сохранить изменения в закрытой книге и записать их в историю?')))throw Error('Сохранение отменено.');
    return privatePayroll({action:'save',edits,expected,id,confirmBackup:expected==='initial'});
  };
  state.saveConfigs=async changes=>{
    if(!state.ready||!state.admin||!state.user?.emailVerified||state.user.email?.toLowerCase()!==config.ownerEmail)throw Error('Для записи войдите как владелец таблицы.');
    if(!planStore||!root.PulseRelease)throw Error('Обновите страницу');
    root.PulseRelease.checkWriter(root.PulsePlanStore);
    return planStore.saveMany(changes,name=>root.confirm('Создать датированную копию рядом с листом «'+name+'»?')&&root.confirm('Сохранить изменения в листе «'+name+'»?'));
  };
  state.saveConfig=async(title,base,next)=>(await state.saveConfigs([{title,base,next}]))[title];
  state.resume=signIn;
  state.checkToken=()=>state.mode==='preview'||!!reader?.checkToken();
  state.readSnapshot=async()=>{
    if(!state.ready)throw new PulseSheets.SheetsError('denied','Сначала войдите через Google.');
    if(feed){const value=feed;feed=null;return value;}
    try{const value=await reader.load();acceptSettings(value.settings);state.revision=value.revision;return value;}
    catch(error){await handleError(error);throw error;}
  };
  state.hasUpdate=async()=>{
    if(!state.ready||!state.checkToken())return false;
    try{const value=await reader.checkpoint();acceptSettings(value.settings);notice();return value.meta.revision!==state.revision;}
    catch(error){await handleError(error);if(['expired','denied','scope','cancelled'].includes(error.code))return false;throw error;}
  };
  const channel=root.BroadcastChannel?new BroadcastChannel('pulse-sheets-session'):null;
  state.logout=async(broadcast=true,reason='')=>{
    logoutNotice=reason;
    if(broadcast)channel?.postMessage({type:'logout'});
    await clearData();state.user=null;
    if(state.mode==='preview'){showLoginState();return;}
    try{await auth?.signOut();showSignedOut();}catch{showLoginState('warning','Отчёт закрыт. Для завершения выхода закройте вкладку.');}
  };
  if(channel)channel.onmessage=event=>{if(event.data?.type==='logout')state.logout(false);};
  async function boot(){
    rememberProtectedMarkup();el('auth-logout').onclick=()=>state.logout();el('login-switch').onclick=()=>state.logout();el('google-resume').onclick=signIn;
    const sheetUrl='https://docs.google.com/spreadsheets/d/'+config.sheetId+'/edit';
    el('settings-sheet-link').href=sheetUrl;
    if(el('settings-staff-link'))el('settings-staff-link').href=sheetUrl+'#gid=2026112901';
    if(el('settings-access-link'))el('settings-access-link').href=sheetUrl+'#gid=2026113001';
    if(state.mode==='preview'){
      canSignIn=true;showLoginState();el('login-btn').querySelector('img').hidden=true;text('login-hint','Локальный просмотр. Это не проверка Google-входа.');
      el('login-btn').onclick=async()=>{
        try{const response=await fetch('out/google-access/settings-source.json',{cache:'no-store'});if(response.ok)receiveSharedSettings(await response.json());}catch{}
        loadSettings();state.ready=true;state.admin=true;state.user={uid:'preview',email:'Локальный просмотр'};state.version++;text('auth-account','Локальный просмотр');el('settings-button').hidden=false;el('plans-button').hidden=false;document.body.classList.remove('auth-locked');document.querySelectorAll('body > :not(#login-screen):not(script)').forEach(n=>{n.inert=false;});el('settings-panel').inert=true;el('login-screen').style.display='none';await init();};return;
    }
    try{
      if(!root.firebase?.auth||!root.PULSE_FIREBASE_CONFIG||!root.PulseSheets||!config)throw Error('Configuration missing');
      await loadLocalPickerKey(root.location,config,(...args)=>root.fetch(...args));
      presence=root.PulsePresence?.connect(root,config.presenceDeploymentId,async()=>{const [rows]=await reader.batch(["'Участники Пульса'!A:B"]);return rows;},
        ()=>state.logout(false,'Владелец завершил ваш сеанс Пульса. Чтобы вернуться, войдите снова.'));
      reader=new PulseSheets.Reader(config,{onExpired:expired});reader.readPrivatePayroll=()=>privatePayroll({action:'read'});if(root.PulsePlanStore)planStore=root.PulsePlanStore.attach(reader,PulseSheets,()=>root.PulseRelease.beforeWrite(root.PulsePlanStore));firebase.initializeApp(root.PULSE_FIREBASE_CONFIG);auth=firebase.auth();
      await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
      canSignIn=true;showLoginState();el('login-btn').onclick=signIn;
      auth.onAuthStateChanged(async user=>{
        if(!user){if(state.user||state.ready)await clearData();state.user=null;if(!busy)showSignedOut();return;}
        if(state.user&&state.user.uid!==user.uid){await clearData();channel?.postMessage({type:'logout'});}
        state.user=user;
        if(!busy&&!state.ready)showLoginState('idle');
      });
      document.addEventListener('visibilitychange',()=>{if(!document.hidden&&state.ready)state.checkToken();});
      root.addEventListener('focus',()=>{if(state.ready)state.checkToken();});
      root.addEventListener('pagehide',event=>{if(event.persisted&&presence?.pause)presence.pause();else presence?.stop();});
      root.addEventListener('pageshow',event=>{if(event.persisted&&state.ready&&reader.checkToken())presence?.start(reader.token,state.user);});
    }catch(error){lock(error?.code==='local-config'?error.message:'Вход пока недоступен. Проверьте настройку Google и Firebase.');}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})(typeof window==='undefined'?globalThis:window);
