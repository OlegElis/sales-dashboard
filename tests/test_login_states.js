const assert=require('node:assert/strict'),{loginFixture}=require('./login_fixture');
(async()=>{
  const f=loginFixture();await f.flush();
  assert.equal(f.el('login-screen').dataset.state,'idle');assert.equal(f.el('login-error').textContent,'');assert.equal(f.el('login-state').hidden,true);assert.equal(f.el('login-switch').hidden,true);
  assert.equal(f.stats().inits,0);assert.deepEqual(f.reads,[],'Anonymous boot does not read RTDB');
  let reject;f.popup(()=>new Promise((_,no)=>{reject=no;}));const pending=f.el('login-btn').onclick();
  assert.equal(f.el('login-button-label').textContent,'Входим…');assert.equal(f.el('login-btn').disabled,true);assert.equal(f.el('login-btn').attrs['aria-busy'],'true');
  await f.el('login-btn').onclick();assert.equal(f.stats().popupCalls,1,'Double click opens only one popup');
  reject({code:'auth/popup-closed-by-user'});await pending;
  assert.equal(f.el('login-screen').dataset.state,'warning');assert.equal(f.el('login-error').textContent,'Вход не завершён. Попробуйте ещё раз');assert.equal(f.el('login-btn').disabled,false);assert.equal(f.el('login-switch').hidden,true);
  f.popup(async()=>{throw{code:'auth/network-request-failed'};});await f.el('login-btn').onclick();assert.equal(f.el('login-screen').dataset.state,'warning');
  const outsider=f.user('outsider@pulse.example','outsider');await f.emit(outsider);await f.flush();
  assert.equal(f.el('login-screen').dataset.state,'denied');assert.equal(f.el('login-error').textContent,'outsider@pulse.example нет в списке доступа');assert.equal(f.el('login-switch').hidden,false);assert.equal(f.el('login-advice').hidden,false);
  assert.equal(f.stats().inits,0);assert.ok(!f.reads.includes('pulsePrivate/settings'));assert.ok(!f.reads.includes('pulsePrivate/snapshot'));
  await f.el('login-switch').onclick();await f.flush();assert.equal(f.el('login-screen').dataset.state,'idle');assert.equal(f.el('login-switch').hidden,true);
  await f.emit(f.user());await f.flush();assert.equal(f.ctx.PulseAccess.ready,true);assert.equal(f.ctx.PulseAccess.admin,true);assert.equal(f.stats().inits,1);assert.ok(f.reads.includes('pulsePrivate/settings'));
  assert.equal(f.el('login-screen').classList.contains('login-leaving'),true);assert.equal(f.timers.at(-1).ms,300);f.timers.at(-1).fn();assert.equal(f.el('login-screen').style.display,'none');
  // A late hide callback cannot hide a subsequent logout/denial screen.
  await f.ctx.PulseAccess.logout();f.timers.at(-1).fn();assert.equal(f.el('login-screen').style.display,'flex');
  const r=loginFixture({reduced:true});await r.flush();await r.emit(r.user());await r.flush();assert.equal(r.el('login-screen').style.display,'none');assert.equal(r.timers.length,0);
  const viewer=loginFixture();await viewer.flush();viewer.values['pulsePrivate/access/employee@pulse,example']={enabled:true};await viewer.emit(viewer.user('employee@pulse.example','employee'));await viewer.flush();assert.equal(viewer.ctx.PulseAccess.ready,true);assert.equal(viewer.ctx.PulseAccess.admin,false);
  viewer.listeners.get('pulsePrivate/access/employee@pulse,example')({val:()=>null});assert.equal(viewer.ctx.PulseAccess.ready,false);assert.equal(viewer.el('login-screen').dataset.state,'denied');
  console.log('Login states: idle, busy/double-click, popup cancellation, network error, outsider, switch account, owner/viewer, revoke, 300ms transition/race and reduced motion passed');
})().catch(e=>{console.error(e);process.exitCode=1;});
