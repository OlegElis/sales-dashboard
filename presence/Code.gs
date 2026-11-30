// Each call runs with the caller's Google identity and access to the Pulse workbook.
const BOOK_ID = '15jO2Z5AYdp-9qmd79XCVNQBIwvR3KZPxWVgJP5zV8-0';
const ROSTER = "'Участники Пульса'!A:B";
const PRESENCE_OWNER = 'o017ev@gmail.com';
const ACTIVE_MS = 90000;
const UUID = /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i;
const BROWSERS = ['Chrome','Edge','Firefox','Safari','Яндекс Браузер','Opera'];
const SYSTEMS = ['macOS','Windows','Linux','Android','iOS','ChromeOS'];

function pulsePresence(action, tabId, client, target) {
  if (!['ping','leave','disconnect'].includes(action) || typeof tabId !== 'string' || !UUID.test(tabId)) return {status:'invalid'};
  const email = String(Session.getActiveUser().getEmail() || '').trim().toLowerCase();
  if (!email) return {status:'denied'};
  const key = accountKey_(email);
  const owner = email === PRESENCE_OWNER;
  if (action === 'disconnect' && !owner) return {status:'denied'};
  if (client != null && (client.version !== 2 || !(client.place === null || typeof client.place === 'string' && UUID.test(client.place)) ||
      !(client.epoch === null || typeof client.epoch === 'string' && client.epoch.length <= 80))) return {status:'invalid'};

  const roster = action === 'leave' ? null : readRoster_();
  if (action !== 'leave' && !roster) return {status:'unavailable'};
  if (roster && !roster.get(key)) return {status:'denied'};

  const cache = CacheService.getScriptCache();
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(3000)) return {status:'unavailable'};
  try {
    const now = Date.now();
    const tabs = JSON.parse(cache.get(key) || '{}');
    for (const [id, entry] of Object.entries(tabs)) {
      if (Math.abs(typeof entry === 'number' ? entry : entry.until) <= now) delete tabs[id];
    }
    if (!(tabId in tabs) && Object.keys(tabs).length >= 64) return {status:'unavailable'};
    if (action === 'leave') {
      tabs[tabId] = -(now + ACTIVE_MS); // A delayed ping must not reopen a closed tab.
      cache.put(key, JSON.stringify(tabs), ACTIVE_MS / 1000);
      return {status:'left'};
    }

    const self = roster.get(key);
    const person = accountKey_('name:' + self.toLowerCase());
    const props = PropertiesService.getScriptProperties();
    const epochs = props.getProperties();
    const epoch = client ? placeEpoch_(epochs, person, client.place) : null;
    const previous = tabs[tabId];
    if (client && ((client.epoch !== null && client.epoch !== epoch) ||
        (previous && typeof previous === 'object' && previous.epoch !== epoch))) return {status:'revoked'};
    if (action === 'disconnect') {
      if (!client || !previous || previous.epoch !== epoch || client.epoch !== epoch || previous.place !== client.place) return {status:'denied'};
      const people = activePeople_(roster, cache, epochs, now);
      return disconnect_(props, epochs, people, person, client.place, target);
    }
    if (typeof previous !== 'number' || previous >= 0) {
      tabs[tabId] = client ? {
        until:now + ACTIVE_MS, epoch, place:client.place,
        browser:BROWSERS.includes(client.browser) ? client.browser : 'Браузер',
        os:SYSTEMS.includes(client.os) ? client.os : ''
      } : now + ACTIVE_MS;
      cache.put(key, JSON.stringify(tabs), ACTIVE_MS / 1000);
    }
    const people = activePeople_(roster, cache, epochs, now);
    const members = Array.from(people.values()).sort((a,b) => a.name.localeCompare(b.name,'ru'));
    const fullNames = members.map(p => p.name);
    const names = fullNames.map(name => {
      const [surname, ...rest] = name.split(' ');
      return [surname, rest.map(part => part[0].toUpperCase() + '.').join('')].filter(Boolean).join(' ');
    });
    const result = {status:'ok', protocol:2, names, fullNames, self};
    if (client) {
      result.epoch = epoch;
      result.workplaceCount = members.some(m => m.legacy || m.unknown) ? null :
        new Set(members.flatMap(m => Array.from(m.places.keys()))).size;
      result.members = members.map(member => memberView_(member, epochs, owner, person, client.place));
    }
    return result;
  } finally { lock.releaseLock(); }
}

function readRoster_() {
  let rows;
  try { rows = Sheets.Spreadsheets.Values.get(BOOK_ID, ROSTER).values || []; }
  catch (_) { return null; }
  if (rows[0]?.[0] !== 'Google-адрес' || rows[0]?.[1] !== 'ФИО сотрудника') return null;
  const roster = new Map();
  for (const [address, fullName] of rows.slice(1)) {
    const account = String(address || '').trim().toLowerCase();
    const name = String(fullName || '').trim().replace(/\s+/g, ' ');
    if (!account || !name) continue;
    const key = accountKey_(account);
    roster.set(key, roster.has(key) && roster.get(key) !== name ? '' : name);
  }
  return roster;
}

function accountKey_(value) {
  const bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, value, Utilities.Charset.UTF_8);
  return 'presence.' + Utilities.base64EncodeWebSafe(bytes);
}

// Epochs are durable across cache eviction and worker restarts. Only a disconnect writes a property.
function placeEpoch_(epochs, person, place) {
  return (epochs[person] || '0') + '.' + (place && epochs[person + '.' + place] || '0');
}

function activePeople_(roster, cache, epochs, now) {
  const people = new Map();
  const entries = cache.getAll(Array.from(roster.keys()));
  for (const [account, json] of Object.entries(entries)) {
    const name = roster.get(account);
    if (!name) continue;
    const person = accountKey_('name:' + name.toLowerCase());
    for (const entry of Object.values(JSON.parse(json))) {
      const legacy = typeof entry === 'number';
      if ((legacy ? entry : entry.until) <= now) continue;
      if (!legacy && entry.epoch !== placeEpoch_(epochs, person, entry.place)) continue;
      if (!people.has(person)) people.set(person, {person, name, places:new Map(), legacy:false, unknown:false});
      const member = people.get(person);
      if (legacy) member.legacy = true;
      else if (!entry.place) member.unknown = true;
      else member.places.set(entry.place, [entry.browser, entry.os].filter(Boolean).join(' · '));
    }
  }
  return people;
}

function memberView_(member, epochs, owner, self, here) {
  const {person, name, places, legacy, unknown} = member;
  const own = person === self;
  const view = {name, count: legacy || unknown ? null : places.size, legacy};
  if (owner || own) {
    view.places = Array.from(places, ([id,label]) => {
      const current = own && id === here;
      const place = {label, current, tag:id.slice(0,6)};
      if (owner && !current && (!own || here)) place.target = {person, place:id, expected:placeEpoch_(epochs, person, id)};
      return place;
    });
    // Stable display order when two workstations have the same browser and operating system.
    view.places.sort((a,b) => Number(b.current) - Number(a.current) || a.label.localeCompare(b.label,'ru') ||
      a.tag.localeCompare(b.tag));
  }
  if (owner && !own && !legacy) view.target = {person, place:null, expected:epochs[person] || '0'};
  return view;
}

function disconnect_(props, epochs, people, self, here, target) {
  if (!target || typeof target.person !== 'string' || !(target.place === null || typeof target.place === 'string' && UUID.test(target.place))) return {status:'invalid'};
  const {person, place, expected} = target;
  if (person === self && (!place || !here || place === here)) return {status:'denied'};
  const member = people.get(person);
  if (!member || (place ? !member.places.has(place) : member.legacy)) return {status:'stale'};
  const current = place ? placeEpoch_(epochs, person, place) : epochs[person] || '0';
  if (expected !== current) return {status:'stale'};
  props.setProperty(place ? person + '.' + place : person, Utilities.getUuid());
  return {status:'disconnected'};
}
