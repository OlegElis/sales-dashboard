/* Google login and a separate allowlist. Database rules are the authority. */
(function(root){
  'use strict';
  function emailKey(value){
    const email=String(value||'').trim().toLowerCase();
    if(!/^[a-z0-9.!%&'*+\-=?^_`{|}~]+@[a-z0-9-]+(?:\.[a-z0-9-]+)+$/.test(email)||email.length>254)throw Error('Укажите корректную Google-почту.');
    return email.replace(/\./g,',');
  }
  function mode(location){
    const local=['127.0.0.1','localhost','[::1]'].includes(location?.hostname);
    const query=new URLSearchParams(location?.search||'');
    return local&&query.get('auth')==='emulator'?'emulator':local&&query.get('preview')==='local'?'preview':'private';
  }
  const api={emailKey,mode};
  if(typeof module!=='undefined'&&module.exports){module.exports=api;return;}
  const state=root.PulseAccess={mode:mode(root.location),ready:false,admin:false,user:null,version:0};
  let auth,db,disposers=[],settingsOff=null,accessOff=null,presenceOff=null,presenceTimer=null,ownPresence=null;
  let canSignIn=false,loginView='idle',leaveTimer=null;
  const el=id=>document.getElementById(id);
  const text=(id,value)=>{const node=el(id);if(node)node.textContent=value;};
  const listen=(ref,cb,error)=>{ref.on('value',cb,error);const off=()=>ref.off('value',cb);disposers.push(off);return off;};
  const privateRef=path=>db.ref('pulsePrivate/'+path);
  function showLoginState(view='idle',message=''){
    loginView=view;
    el('login-screen').dataset.state=view;
    el('login-btn').disabled=!canSignIn||view==='pending'||view==='success';
    el('login-btn').setAttribute('aria-busy',String(view==='pending'));
    text('login-button-label',view==='pending'?'Входим…':state.mode==='preview'?'Открыть локальный срез':'Войти через Google');
    el('login-state').hidden=!message;
    text('login-error',message);
    el('login-switch').hidden=view!=='denied';
    el('login-advice').hidden=view!=='denied';
  }
  function hideLogin(version){
    showLoginState('success');
    const screen=el('login-screen');screen.classList.add('login-leaving');
    const finish=()=>{
      if(!state.ready||version!==state.version)return;
      screen.style.display='none';screen.classList.remove('login-leaving');
      el('auth-logout').focus({preventScroll:true});
    };
    if(root.matchMedia?.('(prefers-reduced-motion: reduce)').matches)finish();
    else leaveTimer=setTimeout(finish,300);
  }
  function errorText(error){
    if(['auth/popup-closed-by-user','auth/cancelled-popup-request','auth/network-request-failed'].includes(error?.code))return 'Вход не завершён. Попробуйте ещё раз';
    if(error?.code==='auth/popup-blocked')return 'Браузер заблокировал окно Google. Разрешите всплывающее окно для Пульса.';
    if(error?.code==='auth/unauthorized-domain')return 'Этот адрес ещё не подключён ко входу Google. Сообщите администратору.';
    return 'Не удалось подтвердить вход или доступ. Данные закрыты. Проверьте соединение и повторите.';
  }
  function lock(message='',view=message?'warning':'idle'){
    state.ready=false;state.admin=false;state.version++;
    clearTimeout(leaveTimer);leaveTimer=null;
    document.body.classList.add('auth-locked');
    document.querySelectorAll('body > :not(#login-screen):not(script)').forEach(node=>{node.inert=true;});
    el('login-screen').style.display='flex';el('login-screen').classList.remove('login-leaving');
    showLoginState(view,message);text('auth-account','');
    el('settings-button').hidden=true;
    settingsOff?.();settingsOff=null;accessOff?.();accessOff=null;
    presenceOff?.();presenceOff=null;clearInterval(presenceTimer);presenceTimer=null;
    if(ownPresence){ownPresence.remove().catch(()=>{});ownPresence=null;}
    settingsSync.ready=false;settingsSync.connected=false;window.saveSettingsToFirebase=null;
    if(typeof clearProtectedView==='function')clearProtectedView();
  }
  function cleanup(){disposers.forEach(off=>off());disposers=[];lock();}
  async function grant(user,admin){
    if(state.ready&&state.user?.uid===user.uid&&state.admin===admin)return;
    state.user=user;state.admin=admin;state.ready=true;state.version++;
    const version=state.version;
    text('auth-account',user.email||'Локальный просмотр');el('settings-button').hidden=!admin;
    el('auth-logout').title='Выйти: '+(user.email||'Локальный просмотр');
    document.body.classList.remove('auth-locked');
    document.querySelectorAll('body > :not(#login-screen):not(script)').forEach(node=>{node.inert=false;});
    hideLogin(version);
    text('access-status',state.mode==='preview'?'Локальный срез: список доступа здесь не меняется. Для проверки используйте локальный Firebase.':'');
    if(state.mode!=='preview'){
      window.saveSettingsToFirebase=patch=>{
        if(!state.ready||!state.admin)throw Error('Недостаточно прав');
        return privateRef('settings').update({...patch,updatedAt:firebase.database.ServerValue.TIMESTAMP});
      };
      settingsOff=listen(privateRef('settings'),snapshot=>{
        if(state.ready&&state.version===version)receiveSharedSettings(snapshot.val());
      },()=>lock('Не удалось проверить общие настройки. Данные закрыты.'));
      if(admin)accessOff=listen(privateRef('access'),snapshot=>renderAccess(snapshot.val()||{}),()=>{
        text('access-status','Не удалось прочитать список сотрудников. Изменения недоступны.');el('access-add').disabled=true;
      });
      listen(db.ref('.info/connected'),snapshot=>{settingsSync.connected=snapshot.val()===true;updateSettingsStatus();});
      startPresence();
    }
    await init();
    if(!state.ready||version!==state.version)clearProtectedView();
  }
  function renderAccess(entries){
    const list=el('access-list');list.replaceChildren();
    for(const [key,item] of Object.entries(entries).sort((a,b)=>String(a[1]?.email).localeCompare(String(b[1]?.email)))){
      const row=document.createElement('div');row.className='access-row';
      const label=document.createElement('span');label.textContent=item.email;row.appendChild(label);
      const button=document.createElement('button');button.type='button';button.textContent='Удалить';button.className='cfg-btn';
      button.setAttribute('aria-label','Удалить доступ: '+item.email);
      button.onclick=async()=>{
        if(!state.ready||!state.admin)return;
        button.disabled=true;text('access-status','Удаляем доступ...');
        try{await privateRef('access/'+key).remove();text('access-status','Доступ удалён. Открытая сессия сотрудника будет закрыта.');}
        catch{button.disabled=false;text('access-status','Удаление не подтверждено. Доступ не считается отозванным.');}
      };row.appendChild(button);list.appendChild(row);
    }
    if(!list.children.length)list.textContent='Пока доступ есть только у владельца.';
    el('access-add').disabled=false;
  }
  async function addEmployee(event){
    event.preventDefault();if(!state.ready||!state.admin||state.mode==='preview')return;
    const button=el('access-add');
    try{
      const email=el('access-email').value.trim().toLowerCase(),key=emailKey(email);
      if(email===state.user.email?.toLowerCase())throw Error('У владельца уже есть доступ. Его нельзя удалить из этого списка.');
      button.disabled=true;text('access-status','Сохраняем доступ...');
      await privateRef('access/'+key).set({email,enabled:true,addedAt:firebase.database.ServerValue.TIMESTAMP});
      el('access-email').value='';text('access-status','Доступ добавлен. Сотрудник может войти через Google.');
    }catch(error){text('access-status',error?.code?'Firebase не подтвердил сохранение. Повторите после восстановления связи.':error.message);}
    finally{button.disabled=false;}
  }
  function startPresence(){
    if(ownPresence)return;
    const sid=crypto.randomUUID();ownPresence=privateRef('presence/'+state.user.uid+'/'+sid);
    const beat=()=>ownPresence?.set({ts:firebase.database.ServerValue.TIMESTAMP}).catch(()=>{});
    ownPresence.onDisconnect().remove().catch(()=>{});beat();presenceTimer=setInterval(beat,20000);
    let offset=0;listen(db.ref('.info/serverTimeOffset'),s=>{offset=s.val()||0;});
    presenceOff=listen(privateRef('presence'),snapshot=>{
      let count=0;const now=Date.now()+offset;
      snapshot.forEach(user=>{let active=false;user.forEach(session=>{if(now-(session.val()?.ts||0)<60000)active=true;});if(active)count++;});
      text('online-count',count);el('online-pill').style.display='';
    },()=>{el('online-pill').style.display='none';});
  }
  state.readSnapshot=async()=>{
    if(!state.ready||!db)throw Error('Сначала войдите через Google.');
    const version=state.version,value=(await privateRef('snapshot').once('value')).val();
    if(!state.ready||version!==state.version)throw Error('Сессия закрыта.');
    if(!value||value.version!==1||typeof value.payload!=='string'||!/^[a-f0-9]{64}$/.test(value.revision||''))throw Error('Закрытый снимок ещё не подготовлен.');
    const bytes=new TextEncoder().encode(value.payload),digest=await crypto.subtle.digest('SHA-256',bytes);
    const hash=Array.from(new Uint8Array(digest),x=>x.toString(16).padStart(2,'0')).join('');
    if(hash!==value.revision)throw Error('Не подтверждена целостность снимка.');
    const feed=JSON.parse(value.payload);if(!Array.isArray(feed.rows))throw Error('Неверный формат снимка.');
    if(!state.ready||version!==state.version)throw Error('Сессия закрыта.');
    state.revision=value.revision;return feed;
  };
  state.hasUpdate=async()=>{
    if(!state.ready||!db)return false;
    const value=(await privateRef('snapshot/revision').once('value')).val();
    return !!value&&value!==state.revision;
  };
  state.logout=async()=>{
    if(state.mode==='preview'){lock();return;}
    cleanup();state.user=null;
    try{await auth?.signOut();}catch{showLoginState('warning','Отчёт закрыт. Для завершения выхода закройте эту вкладку.');}
  };
  async function boot(){
    rememberProtectedMarkup();
    el('access-form').addEventListener('submit',addEmployee);
    el('auth-logout').onclick=state.logout;
    el('login-switch').onclick=state.logout;
    if(state.mode==='preview'){
      canSignIn=true;showLoginState();el('login-btn').querySelector('img').hidden=true;
      text('login-hint','Локальный просмотр. Это не проверка Google-входа.');
      el('login-btn').onclick=()=>{loadSettings();return grant({uid:'local-preview',email:'Локальный просмотр'},true);};
      el('access-add').disabled=true;return;
    }
    if(state.mode==='emulator')text('login-hint','Локальный Firebase. Тестовые аккаунты, без обращения к рабочей базе.');
    if(state.mode==='private'&&['127.0.0.1','localhost','[::1]'].includes(root.location.hostname)){
      lock('Для локальной проверки откройте страницу с ?auth=emulator или ?preview=local. Рабочий Firebase здесь не подключается.');return;
    }
    try{
      if(!root.firebase?.auth||!root.PULSE_FIREBASE_CONFIG)throw Error('Firebase unavailable');
      const config=state.mode==='emulator'?{apiKey:'demo-pulse-private',authDomain:'localhost',projectId:'demo-pulse-private',databaseURL:'https://demo-pulse-private-default-rtdb.firebaseio.com'}:root.PULSE_FIREBASE_CONFIG;
      firebase.initializeApp(config);auth=firebase.auth();db=firebase.database();
      if(state.mode==='emulator'){auth.useEmulator('http://127.0.0.1:9099',{disableWarnings:true});db.useEmulator('127.0.0.1',9000);}
      await auth.setPersistence(firebase.auth.Auth.Persistence.SESSION);
      canSignIn=true;showLoginState();el('login-btn').onclick=async()=>{
        if(loginView==='pending'||state.ready)return;
        showLoginState('pending');
        try{const provider=new firebase.auth.GoogleAuthProvider();provider.setCustomParameters({prompt:'select_account'});await auth.signInWithPopup(provider);}
        catch(error){if(!state.ready)showLoginState('warning',errorText(error));}
      };
      auth.onAuthStateChanged(async user=>{
        cleanup();state.user=user;if(!user)return;
        showLoginState('pending');
        const version=state.version;
        try{
          const token=await user.getIdTokenResult();
          if(!user.emailVerified||token.signInProvider!=='google.com')throw Error('Google required');
          const key=emailKey(user.email);
          const owner=(await privateRef('ownerUid').once('value')).val();
          if(version!==state.version)return;
          if(owner===user.uid){await grant(user,true);return;}
          listen(privateRef('access/'+key),async snapshot=>{
            if(state.user?.uid!==user.uid)return;
            if(snapshot.val()?.enabled===true){await grant(user,false);}
            else{lock(user.email+' нет в списке доступа','denied');}
          },()=>lock('Не удалось подтвердить доступ. Данные закрыты.'));
        }catch(error){if(version===state.version)lock(errorText(error));}
      });
    }catch(error){lock('Вход пока недоступен. Данные закрыты. Проверьте подключение Firebase.');}
  }
  if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',boot);else boot();
})(typeof window==='undefined'?globalThis:window);
