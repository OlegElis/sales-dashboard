/* The list lives only in the DOM of the current authorised session. */
(function(root) {
  'use strict';
  // A random profile ID is shared by tabs of this site. The browser keeps no login token in storage.
  function profileId(win) {
    return new Promise(resolve => {
      let open;
      try { open = win.indexedDB.open('pulsePresence', 1); } catch { resolve(null); return; }
      open.onupgradeneeded = () => open.result.createObjectStore('browser');
      open.onerror = open.onblocked = () => resolve(null);
      open.onsuccess = () => {
        const db = open.result;
        // Read and create in one transaction so two first-time tabs receive the same ID.
        let id = null;
        try {
          const tx = db.transaction('browser', 'readwrite');
          const store = tx.objectStore('browser');
          const request = store.get('workplace');
          request.onsuccess = () => {
            id = request.result;
            if (!id) { id = win.crypto.randomUUID(); store.put(id, 'workplace'); }
          };
          tx.oncomplete = () => { db.close(); resolve(id); };
          tx.onabort = tx.onerror = () => { db.close(); resolve(null); };
        } catch { db.close(); resolve(null); }
      };
    });
  }
  async function workplace(win) {
    const place = await profileId(win);
    const ua = win.navigator?.userAgent || '';
    const browsers = [[/YaBrowser/, 'Яндекс Браузер'], [/Edg(?:e|A|iOS)?\//, 'Edge'], [/OPR\/|Opera/, 'Opera'],
      [/Firefox|FxiOS/, 'Firefox'], [/Chrome|CriOS/, 'Chrome'], [/Safari/, 'Safari']];
    const systems = [[/iPhone|iPad|iPod/, 'iOS'], [/Android/, 'Android'], [/CrOS/, 'ChromeOS'],
      [/Macintosh|Mac OS X/, win.navigator?.maxTouchPoints > 1 ? 'iOS' : 'macOS'], [/Windows/, 'Windows'], [/Linux/, 'Linux']];
    return {place, browser:browsers.find(([test]) => test.test(ua))?.[1] || '', os:systems.find(([test]) => test.test(ua))?.[1] || ''};
  }
  function connect(win, deployment, readRoster, onRevoked) {
    if (typeof deployment !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(deployment)) return null;
    const url = 'https://script.googleapis.com/v1/scripts/' + deployment + ':run';
    const doc = win.document, menu = doc.getElementById('presence-menu');
    const label = doc.getElementById('presence-label'), list = doc.getElementById('presence-list');
    const status = doc.getElementById('presence-status');
    const avatars = doc.getElementById('presence-avatars'), summary = menu.querySelector('summary');
    let session = null, paused = null, workplaceInfo = null, lastList = '';
    function message(value) {
      status.textContent = value;
      status.hidden = !value;
    }
    function endButton(s, target, who, caption) {
      const button = doc.createElement('button');
      button.type = 'button';
      button.className = 'presence-end';
      button.textContent = caption;
      button.setAttribute('aria-label', caption + ' · ' + who);
      button.addEventListener('click', async () => {
        if (s !== session || s.ending || !win.confirm('Завершить сеансы Пульса (' + who + ')? Для возврата потребуется снова войти.')) return;
        s.ending = true;
        button.disabled = true;
        // An older list response must not overwrite the result of the owner's command.
        s.request?.abort();
        s.request = null;
        const control = new win.AbortController();
        const timeout = win.setTimeout(() => control.abort(), 12000);
        let note;
        try {
          const result = await request(s, 'disconnect', control.signal, target);
          if (s !== session) return;
          if (result.status === 'revoked') { revoked(s); return; }
          note = {disconnected:'Отправлена команда выхода.', stale:'Список изменился. Проверьте рабочие места.'}[result.status] ||
            'Не удалось завершить сеансы.';
        } catch (_) { note = 'Не удалось подтвердить выход. Проверьте список.'; }
        finally {
          win.clearTimeout(timeout);
          s.ending = false;
          button.disabled = false;
        }
        if (s === session) { await refresh(); if (s === session) message(note); }
      });
      return button;
    }
    function memberRow(member, s) {
      const li = doc.createElement('li');
      const count = member.count > 1 ? ' (' + member.count + ')' : '';
      li.textContent = member.name + count;
      if (member.target) li.appendChild(endButton(s, member.target, member.name + ', все рабочие места', 'Завершить все'));
      const places = member.places || [];
      for (const place of places) {
        const row = doc.createElement('div');
        row.className = 'presence-place';
        const duplicate = places.filter(p => p.label === place.label).length > 1;
        const description = place.label + (duplicate ? ' · ' + place.tag : '') + (place.current ? ' · здесь' : '');
        row.textContent = description;
        if (place.target && (places.length > 1 || !member.target)) {
          row.appendChild(endButton(s, place.target, member.name + ', ' + description, 'Завершить'));
        }
        li.appendChild(row);
      }
      if (member.count === null) {
        const detail = doc.createElement('div');
        detail.className = 'presence-place';
        detail.textContent = member.legacy ? 'Открыта вкладка прежней версии' : 'Часть рабочих мест не определена';
        li.appendChild(detail);
      }
      return li;
    }
    function show(mode, names = [], members = null, total = null) {
      menu.hidden = mode === 'hidden';
      if (mode !== 'ok') menu.open = false;
      menu.dataset.state = mode;
      const suffix = Number.isInteger(total) && total > 0 && (total > 1 || total !== names.length) ? ' (' + total + ')' : '';
      label.textContent = mode === 'ok' ? names.length + ' на сайте' + suffix : 'Сейчас на сайте';
      const description = 'Сейчас на сайте' + (mode === 'ok' ? ' · ' + names.length : '') + (suffix ? ' · рабочих мест ' + total : '');
      summary.setAttribute('aria-label', description);
      summary.title = description;
      message({pending:'Проверяем список…', unavailable:'Список временно недоступен', ok:names.length ? '' : 'Пока никого'}[mode] || '');
      // Leave keyboard focus on the chosen action during routine heartbeats.
      const signature = JSON.stringify([mode, names, members]);
      if (signature === lastList) return;
      lastList = signature;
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
      list.replaceChildren(...(members ? members.map(member => memberRow(member, session)) : names.map(name => {
        const li = doc.createElement('li');
        li.textContent = name;
        return li;
      })));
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
    async function request(s, action, signal, target) {
      const parameters = [action, s.tabId];
      if (action !== 'leave' && s.admission.modern) {
        workplaceInfo ||= workplace(win);
        const info = await workplaceInfo;
        if (s !== session || signal?.aborted) throw Error('Session ended');
        parameters.push({version:2, ...info, epoch:s.admission.epoch});
        if (target) parameters.push(target);
      }
      const response = await win.fetch(url, {
        method: 'POST', headers: { Authorization: 'Bearer ' + s.token, 'Content-Type': 'application/json' },
        body: JSON.stringify({ function: 'pulsePresence', parameters }),
        credentials: 'omit', cache: 'no-store', redirect: 'error', keepalive: action === 'leave', signal
      });
      if (!response.ok) throw Error('Presence unavailable');
      const result = await response.json();
      if (result.done !== true || result.error || !result.response?.result) throw Error('Presence unavailable');
      return result.response.result;
    }
    function stop(preserve = false) {
      const s = session;
      paused = preserve ? s || paused : null;
      session = null;
      show('hidden');
      if (!s) return;
      win.clearInterval(s.timer);
      s.request?.abort();
      request(s, 'leave').catch(() => {});
    }
    function revoked(s) {
      if (session !== s) return;
      stop();
      onRevoked?.();
    }
    async function refresh() {
      const s = session;
      if (!s || s.request || s.ending) return;
      const control = new win.AbortController();
      s.request = control;
      const timeout = win.setTimeout(() => control.abort(), 12000);
      try {
        let result = await request(s, 'ping', control.signal);
        if (session !== s || control.signal.aborted) return;
        if (!s.admission.modern && result.status === 'ok' && result.protocol === 2) {
          // The original two-argument call works against either deployment during rollout.
          s.admission.modern = true;
          result = await request(s, 'ping', control.signal);
          if (session !== s || control.signal.aborted) return;
        }
        if (result.status === 'revoked') { revoked(s); return; }
        if (result.status === 'denied') { stop(); return; }
        if (result.status !== 'ok' || !Array.isArray(result.names) || result.names.some(n => typeof n !== 'string')) throw Error('Presence unavailable');
        if (Array.isArray(result.fullNames) && result.fullNames.length === result.names.length &&
            result.fullNames.every(name => typeof name === 'string' && name.trim())) {
          if (typeof result.self === 'string' && result.self && s.own !== result.self) {
            win.renderHeaderAvatar(doc.getElementById('auth-avatar'), result.self);
            s.own = result.self;
          }
          const members = Array.isArray(result.members) && result.members.length === result.fullNames.length &&
            result.members.every((m,i) => m && m.name === result.fullNames[i]) ? result.members : null;
          if (members && typeof result.epoch === 'string') s.admission.epoch = result.epoch;
          show('ok', result.fullNames, members, result.workplaceCount);
          return;
        }
        if (!s.names) await directory(s).catch(() => {});
        if (session === s && !control.signal.aborted) show('ok', result.names.map(name => s.names?.get(name) || name));
      } catch (_) {
        if (session === s && s.request === control && !s.ending) show('unavailable');
      } finally {
        win.clearTimeout(timeout);
        if (s.request === control) s.request = null;
      }
    }
    function start(token, user) {
      if (!token) { stop(); return; }
      if (session?.token === token) return;
      const admission = paused?.token === token ? paused.admission : {epoch:null};
      stop();
      session = { token, admission, email: (user?.email || '').toLowerCase(), names: null, tabId: win.crypto.randomUUID(), timer: win.setInterval(refresh, 30000), request: null };
      show('pending');
      refresh();
    }
    menu.addEventListener('pointerenter', event => { if (event.pointerType === 'mouse' && !menu.hidden) menu.open = true; });
    menu.addEventListener('pointerleave', event => { if (event.pointerType === 'mouse') menu.open = false; });
    menu.addEventListener('keydown', event => { if (event.key === 'Escape') { menu.open = false; menu.querySelector('summary').focus(); } });
    win.addEventListener('offline', () => { if (session) { session.request?.abort(); show('unavailable'); } });
    win.addEventListener('online', refresh);
    doc.addEventListener('visibilitychange', () => { if (!doc.hidden && session) { show('pending'); refresh(); } });
    return { start, stop, pause:() => stop(true) };
  }
  root.PulsePresence = { connect };
  if (typeof module === 'object' && module.exports) module.exports = { connect };
})(typeof window === 'undefined' ? globalThis : window);
