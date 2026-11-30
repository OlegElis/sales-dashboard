// The deployment runs with the Google identity and file access of each caller.
const BOOK_ID = '15jO2Z5AYdp-9qmd79XCVNQBIwvR3KZPxWVgJP5zV8-0';
const ROSTER = "'Участники Пульса'!A:B";
const ACTIVE_MS = 90000;

function pulsePresence(action, tabId) {
  if (!['ping', 'leave'].includes(action) || typeof tabId !== 'string' ||
      !/^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(tabId)) return { status: 'invalid' };
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) return { status: 'denied' };
  const key = accountKey_(email);
  const cache = CacheService.getScriptCache();
  if (action === 'leave') {
    return { status: updateTabs_(cache, key, tabId, true) ? 'left' : 'unavailable' };
  }

  // A successful read is required for every response containing a person's name.
  let rows;
  try {
    rows = Sheets.Spreadsheets.Values.get(BOOK_ID, ROSTER).values || [];
  } catch (_) {
    return { status: 'unavailable' };
  }
  if (rows[0]?.[0] !== 'Google-адрес' || rows[0]?.[1] !== 'ФИО сотрудника') return { status: 'unavailable' };
  const roster = new Map();
  for (const [address, fullName] of rows.slice(1)) {
    const account = String(address || '').trim().toLowerCase();
    const name = String(fullName || '').trim().replace(/\s+/g, ' ');
    if (!account || !name) continue;
    const k = accountKey_(account);
    // Conflicting assignments for one account need an owner correction in the sheet.
    roster.set(k, roster.has(k) && roster.get(k) !== name ? '' : name);
  }
  if (!roster.get(key)) return { status: 'denied' };
  if (!updateTabs_(cache, key, tabId, false)) return { status: 'unavailable' };

  const entries = cache.getAll(Array.from(roster.keys()));
  const now = Date.now();
  const people = new Map();
  for (const [k, value] of Object.entries(entries)) {
    const name = roster.get(k);
    if (name && Object.values(JSON.parse(value)).some(expiry => expiry > now)) people.set(name.toLowerCase(), name);
  }
  const fullNames = Array.from(people.values()).sort((a,b) => a.localeCompare(b,'ru'));
  const names = fullNames.map(name => {
    const [surname, ...rest] = name.split(' ');
    return [surname, rest.map(part => part[0].toUpperCase() + '.').join('')].filter(Boolean).join(' ');
  });
  return { status: 'ok', names, fullNames, self: roster.get(key) };
}

function accountKey_(email) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, email, Utilities.Charset.UTF_8);
  return 'presence.' + Utilities.base64EncodeWebSafe(bytes);
}

function updateTabs_(cache, key, tabId, leave) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return false;
  try {
    const now = Date.now();
    const tabs = JSON.parse(cache.get(key) || '{}');
    for (const [id, time] of Object.entries(tabs)) if (Math.abs(time) <= now) delete tabs[id];
    if (!(tabId in tabs) && Object.keys(tabs).length >= 64) return false;
    if (leave) tabs[tabId] = -(now + ACTIVE_MS);
    else if (!(tabs[tabId] < 0)) tabs[tabId] = now + ACTIVE_MS;
    // A leave tombstone keeps a delayed ping from reopening the same tab.
    cache.put(key, JSON.stringify(tabs), ACTIVE_MS / 1000);
    return true;
  } finally { lock.releaseLock(); }
}
