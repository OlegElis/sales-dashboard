/* The list lives only in the DOM of the current authorised session. */
(function(root) {
  'use strict';
  function connect(win, deployment) {
    if (typeof deployment !== 'string' || !/^[A-Za-z0-9_-]{20,200}$/.test(deployment)) return null;
    const url = 'https://script.googleapis.com/v1/scripts/' + deployment + ':run';
    const doc = win.document, menu = doc.getElementById('presence-menu');
    const label = doc.getElementById('presence-label'), list = doc.getElementById('presence-list');
    const status = doc.getElementById('presence-status');
    let session = null;
    function show(mode, names = []) {
      menu.hidden = mode === 'hidden';
      if (menu.hidden) menu.open = false;
      menu.dataset.state = mode;
      label.textContent = mode === 'ok' ? 'Сейчас на сайте · ' + names.length : 'Сейчас на сайте';
      status.textContent = { pending: 'Проверяем список…', unavailable: 'Список временно недоступен', ok: names.length ? '' : 'Пока никого' }[mode] || '';
      status.hidden = !status.textContent;
      list.replaceChildren(...names.map(name => {
        const li = doc.createElement('li');
        li.textContent = name;
        return li;
      }));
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
        show('ok', result.names);
      } catch (_) {
        if (session === s) show('unavailable');
      } finally {
        win.clearTimeout(timeout);
        s.request = null;
      }
    }
    function start(token) {
      if (!token) { stop(); return; }
      if (session?.token === token) return;
      stop();
      session = { token, tabId: win.crypto.randomUUID(), timer: win.setInterval(refresh, 30000), request: null };
      show('pending');
      refresh();
    }
    menu.addEventListener('keydown', event => { if (event.key === 'Escape') { menu.open = false; menu.querySelector('summary').focus(); } });
    win.addEventListener('offline', () => { if (session) { session.request?.abort(); show('unavailable'); } });
    win.addEventListener('online', refresh);
    doc.addEventListener('visibilitychange', () => { if (!doc.hidden && session) { show('pending'); refresh(); } });
    return { start, stop };
  }
  root.PulsePresence = { connect };
  if (typeof module === 'object' && module.exports) module.exports = { connect };
})(typeof window === 'undefined' ? globalThis : window);
