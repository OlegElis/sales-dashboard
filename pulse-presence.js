/* The list lives only in the DOM of the current authorised session. */
(function(root) {
  'use strict';
  function connect(win, deployment, readRoster) {
    if (typeof deployment !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(deployment)) return null;
    const url = 'https://script.googleapis.com/v1/scripts/' + deployment + ':run';
    const doc = win.document, menu = doc.getElementById('presence-menu');
    const label = doc.getElementById('presence-label'), list = doc.getElementById('presence-list');
    const status = doc.getElementById('presence-status');
    const avatars = doc.getElementById('presence-avatars'), summary = menu.querySelector('summary');
    let session = null;
    function show(mode, names = []) {
      menu.hidden = mode === 'hidden';
      if (mode !== 'ok') menu.open = false;
      menu.dataset.state = mode;
      label.textContent = mode === 'ok' ? names.length + ' на сайте' : 'Сейчас на сайте';
      summary.setAttribute('aria-label', 'Сейчас на сайте' + (mode === 'ok' ? ' · ' + names.length : ''));
      status.textContent = { pending: 'Проверяем список…', unavailable: 'Список временно недоступен', ok: names.length ? '' : 'Пока никого' }[mode] || '';
      status.hidden = !status.textContent;
      const people = names.slice(0, 4).map(name => {
        const avatar = doc.createElement('span');
        avatar.className = 'header-avatar staff-avatar';
        win.renderHeaderAvatar(avatar, name);
        return avatar;
      });
      if (names.length > 4) {
        const more = doc.createElement('span');
        more.className = 'header-avatar presence-more';
        more.textContent = '+' + (names.length - 4);
        people.push(more);
      }
      avatars.replaceChildren(...people);
      list.replaceChildren(...names.map(name => {
        const li = doc.createElement('li');
        li.textContent = name;
        return li;
      }));
    }
    // Older deployments return surnames with initials. Resolve them only inside this authorised session.
    async function directory(s) {
      if (s.names || !readRoster) return;
      const rows = await readRoster();
      if (s !== session || rows[0]?.[0] !== 'Google-адрес' || rows[0]?.[1] !== 'ФИО сотрудника') return;
      const names = new Map(), own = new Set();
      for (const [email, value] of rows.slice(1)) {
        const name = String(value || '').trim().replace(/\s+/g,' ');
        if (!name || !email) continue;
        const [surname,...rest] = name.split(' ');
        const short = [surname,rest.map(word => word[0].toUpperCase() + '.').join('')].filter(Boolean).join(' ');
        names.set(short, names.has(short) && names.get(short) !== name ? null : name);
        if (String(email).trim().toLowerCase() === s.email) own.add(name);
      }
      s.names = names;
      if (own.size === 1) win.renderHeaderAvatar(doc.getElementById('auth-avatar'), [...own][0]);
    }
    async function request(s, action, signal) {
      const response = await win.fetch(url, {
        method: 'POST', headers: { Authorization: 'Bearer ' + s.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ function: 'pulsePresence', parameters: [action, s.tabId] }),
        credentials: 'omit', cache: 'no-store', redirect: 'error', keepalive: action === 'leave', signal
      });
      if (!response.ok) throw Error('Presence unavailable');
      const result = await response.json();
      if (result.done !== true || result.error || !result.response?.result) throw Error('Presence unavailable');
      return result.response.result;
    }
    function stop() {
      const s = session;
      session = null;
      show('hidden');
      if (!s) return;
      win.clearInterval(s.timer);
      s.request?.abort();
      request(s, 'leave').catch(() => {});
    }
    async function refresh() {
      const s = session;
      if (!s || s.request) return;
      const control = new win.AbortController();
      s.request = control;
      const timeout = win.setTimeout(() => control.abort(), 12000);
      try {
        const result = await request(s, 'ping', control.signal);
        if (session !== s || control.signal.aborted) return;
        if (result.status === 'denied') { stop(); return; }
        if (result.status !== 'ok' || !Array.isArray(result.names) || result.names.some(n => typeof n !== 'string')) throw Error('Presence unavailable');
        if (Array.isArray(result.fullNames) && result.fullNames.length === result.names.length &&
            result.fullNames.every(name => typeof name === 'string' && name.trim())) {
          if (typeof result.self === 'string' && result.self && s.own !== result.self) {
            win.renderHeaderAvatar(doc.getElementById('auth-avatar'), result.self);
            s.own = result.self;
          }
          show('ok', result.fullNames);
          return;
        }
        if (!s.names) await directory(s).catch(() => {});
        if (session === s && !control.signal.aborted) show('ok', result.names.map(name => s.names?.get(name) || name));
      } catch (_) {
        if (session === s) show('unavailable');
      } finally {
        win.clearTimeout(timeout);
        s.request = null;
      }
    }
    function start(token, user) {
      if (!token) { stop(); return; }
      if (session?.token === token) return;
      stop();
      session = { token, email: (user?.email || '').toLowerCase(), names: null, tabId: win.crypto.randomUUID(), timer: win.setInterval(refresh, 30000), request: null };
      show('pending');
      refresh();
    }
    menu.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse' && !menu.hidden) menu.open = true; });
    menu.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') menu.open = false; });
    menu.addEventListener('keydown', event => { if (event.key === 'Escape') { menu.open = false; menu.querySelector('summary').focus(); } });
    win.addEventListener('offline', () => { if (session) { session.request?.abort(); show('unavailable'); } });
    win.addEventListener('online', refresh);
    doc.addEventListener('visibilitychange', () => { if (!doc.hidden && session) { show('pending'); refresh(); } });
    return { start, stop };
  }
  root.PulsePresence = { connect };
  if (typeof module === 'object' && module.exports) module.exports = { connect };
})(typeof window === 'undefined' ? globalThis : window);
