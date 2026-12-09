import {
  emptyMonth,
  validMonth,
  validDate,
  worked,
  validateTemplate,
  calc,
  PERIODS,
  METHOD,
  dates,
  rememberBaseline,
} from './engine.js';

export const LEGACY = 'autoparts-sales-v1';
export const fresh = () => ({
  version: 2,
  release: METHOD,
  theme: 'system',
  lastMode: 'add',
  months: {},
  journal: [],
  forecasts: [],
});
const clone = structuredClone;
const check = (condition, message = 'Повреждён формат копии') => {
  if (!condition) throw Error(message);
};
const uint = (value) => Number.isSafeInteger(value) && value >= 0;
const finite = (value) => typeof value === 'number' && Number.isFinite(value);
const stamp = (value) => typeof value === 'string' && Number.isFinite(Date.parse(value));
const record = (value) => value && typeof value === 'object' && !Array.isArray(value);
const id = () => crypto.randomUUID();
const eq = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const fields = ['plan', 'count', 'mode', 'template', 'baseline', 'period'];
function validateMonth(key, m, legacy = false) {
  check(
    validMonth(key) && record(m) && uint(m.plan) && uint(m.count) && Array.isArray(m.days),
    'Неверные настройки месяца',
  );
  const seen = new Set();
  for (const day of m.days) {
    check(
      record(day) && validDate(day.date) && day.date.slice(0, 7) === key && !seen.has(day.date),
      'Неверная или повторяющаяся дата',
    );
    seen.add(day.date);
    check(
      ['planned', 'off', 'active', 'closed'].includes(day.status) &&
        uint(day.sales) &&
        uint(day.returns),
      'Неверные данные смены',
    );
    check(
      worked(day)
        ? finite(day.target) && day.target >= 0 && day.target <= Number.MAX_SAFE_INTEGER
        : !day.sales && !day.returns,
      'Проверьте план и продажи смены',
    );
  }
  check(
    m.days.filter((d) => d.status === 'active').length <= 1 &&
      m.count >= m.days.filter((d) => d.status !== 'off').length,
    'Количество смен не соответствует графику',
  );
  for (const field of ['sales', 'returns'])
    check(
      Number.isSafeInteger(m.days.reduce((sum, d) => sum + d[field], 0)),
      'Итого за месяц превышает допустимую сумму',
    );
  if (legacy) return;
  check(PERIODS.includes(m.period) && ['manual', 'calendar'].includes(m.mode));
  if (m.template !== null) validateTemplate(m.template);
  if (m.mode === 'calendar')
    check(
      m.template &&
        m.days.length === dates(key).length &&
        m.count === m.days.filter((d) => d.status !== 'off').length,
    );
  check(m.baseline === null || (uint(m.baseline?.plan) && uint(m.baseline?.count)));
}
// Each change stores only the affected dates and settings. A batch has one reversible group.
function changes(before, after) {
  const rows = [];
  for (const key of fields)
    if (!eq(before[key], after[key])) rows.push({ key, before: before[key], after: after[key] });
  const a = new Map(before.days.map((d) => [d.date, d])),
    b = new Map(after.days.map((d) => [d.date, d]));
  for (const key of new Set([...a.keys(), ...b.keys()]))
    if (!eq(a.get(key), b.get(key)))
      rows.push({ key, before: a.get(key) ?? null, after: b.get(key) ?? null });
  return rows;
}
function validatePatch(c, month) {
  check(record(c) && Object.hasOwn(c, 'before') && Object.hasOwn(c, 'after'));
  for (const v of [c.before, c.after]) {
    if (validDate(c.key)) {
      check(c.key.startsWith(month) && (v === null || (record(v) && v.date === c.key)));
      if (v) validateMonth(month, { plan: 0, count: 1, days: [v] }, true);
    } else if (c.key === 'baseline')
      check(v === null || (record(v) && uint(v.plan) && uint(v.count)));
    else if (c.key === 'template') {
      if (v !== null) validateTemplate(v);
    } else if (c.key === 'mode') check(['manual', 'calendar'].includes(v));
    else if (c.key === 'period') check(PERIODS.includes(v));
    else check(['plan', 'count'].includes(c.key) && uint(v));
  }
}
export function decode(value) {
  check(
    record(value) &&
      [1, 2].includes(value.version) &&
      ['light', 'dark', 'system'].includes(value.theme) &&
      record(value.months),
  );
  const legacy = value.version === 1;
  for (const [month, m] of Object.entries(value.months)) validateMonth(month, m, legacy);
  if (legacy) {
    const result = fresh();
    result.theme = value.theme;
    for (const [key, m] of Object.entries(value.months)) {
      const model = { ...emptyMonth(), ...clone(m) };
      rememberBaseline(model);
      for (const d of model.days) if (worked(d)) d.source = 'fixed';
      result.months[key] = model;
    }
    return result;
  }
  check(
    ['add', 'replace', 'return'].includes(value.lastMode) &&
      Array.isArray(value.journal) &&
      Array.isArray(value.forecasts),
  );
  const ids = new Set();
  for (const e of value.journal) {
    check(
      record(e) &&
        typeof e.id === 'string' &&
        !ids.has(e.id) &&
        stamp(e.at) &&
        validMonth(e.month) &&
        (!e.date || (validDate(e.date) && e.date.startsWith(e.month))) &&
        typeof e.type === 'string' &&
        (!e.date || typeof e.date === 'string') &&
        (e.amount === null || uint(e.amount)) &&
        typeof e.group === 'string' &&
        ['applied', 'undone'].includes(e.status) &&
        Array.isArray(e.changes),
    );
    ids.add(e.id);
    check(Object.hasOwn(value.months, e.month) && (e.status !== 'undone' || stamp(e.undoneAt)));
    for (const item of [e.previous, e.value])
      check(item == null || typeof item === 'string' || finite(item));
    for (const c of e.changes) validatePatch(c, e.month);
  }
  for (const f of value.forecasts)
    check(
      record(f) &&
        stamp(f.at) &&
        validMonth(f.month) &&
        typeof f.group === 'string' &&
        finite(f.fact) &&
        uint(f.plan) &&
        uint(f.remaining) &&
        PERIODS.includes(f.period) &&
        (f.forecast === null || finite(f.forecast)) &&
        (!f.eta || validDate(f.eta)) &&
        typeof f.method === 'string',
    );
  return value;
}
export function migrateLocal(old) {
  if (old?.version !== 1 || !record(old.months)) return decode(old);
  const copy = clone(old);
  for (const [month, m] of Object.entries(copy.months)) {
    if (!Array.isArray(m?.days)) continue;
    m.days = m.days.filter(
      (day) =>
        !(
          record(day) &&
          typeof day.date === 'string' &&
          day.date.startsWith(month + '-') &&
          !validDate(day.date) &&
          ['planned', 'off'].includes(day.status) &&
          day.sales === 0 &&
          day.returns === 0
        ),
    );
  }
  return decode(copy);
}
export function change(db, month, meta, mutate) {
  const before = db.months[month] || emptyMonth(),
    after = clone(before);
  mutate(after);
  rememberBaseline(after);
  validateMonth(month, after);
  const patch = changes(before, after);
  if (!patch.length) throw Error('Значения уже сохранены');
  const at = new Date().toISOString(),
    group = id(),
    common = { group, at, month, date: meta.date || null, status: 'applied', amount: null };
  const event = (type, details = {}) =>
    db.journal.push({ ...common, id: id(), type, changes: [], ...details });
  const opened = after.days.find(
    (d) => d.status === 'active' && !before.days.some((old) => old.date === d.date && worked(old)),
  );
  if (opened && meta.type !== 'Открытие смены')
    event('Открытие смены', { date: opened.date, previous: null, value: opened.target });
  db.months[month] = after;
  event(meta.type, {
    amount: meta.amount ?? null,
    changes: patch,
    previous: meta.previous ?? null,
    value: meta.value ?? null,
  });
  if (meta.mode && meta.mode !== 'setReturns') db.lastMode = meta.mode;
  if (meta.snapshot || patch.some((c) => ['plan', 'count', 'template'].includes(c.key))) {
    for (const period of PERIODS) {
      const c = calc(after, period, meta.asOf || '');
      db.forecasts.push({
        at,
        group,
        month,
        fact: c.fact,
        plan: after.plan,
        remaining: c.remaining,
        period,
        selected: period === after.period,
        forecast: c.forecast,
        eta: c.eta,
        method: METHOD,
      });
    }
  }
  return group;
}
export function undo(db, group) {
  const latest = db.journal.findLast((e) => e.status === 'applied');
  if (!latest || latest.group !== group)
    throw Error('Можно отменить последнее действующее изменение');
  const entries = db.journal.filter((e) => e.group === group);
  const m = db.months[latest.month];
  for (const entry of [...entries].reverse()) {
    for (const patch of entry.changes) {
      if (fields.includes(patch.key)) m[patch.key] = clone(patch.before);
      else {
        m.days = m.days.filter((d) => d.date !== patch.key);
        if (patch.before) m.days.push(clone(patch.before));
      }
    }
    entry.status = 'undone';
    entry.undoneAt = new Date().toISOString();
  }
  validateMonth(latest.month, m);
}
export function planHistory(db, month) {
  const initial = db.months[month]?.baseline;
  let plan = initial?.plan ?? 0,
    count = initial?.count ?? 0;
  return db.journal
    .filter((e) => e.month === month && e.status === 'applied')
    .flatMap((e) => {
      const settings = e.changes.filter((c) => c.key === 'plan' || c.key === 'count');
      if (!settings.length) return [];
      for (const p of settings) {
        if (p.key === 'plan') plan = p.after;
        else count = p.after;
      }
      const time = new Date(e.at);
      const date = [
        time.getFullYear(),
        String(time.getMonth() + 1).padStart(2, '0'),
        String(time.getDate()).padStart(2, '0'),
      ].join('-');
      return [{ date, plan, count }];
    });
}
const request = (r) =>
  new Promise((resolve, reject) => {
    r.onsuccess = () => resolve(r.result);
    r.onerror = () => reject(r.error);
  });
export async function connect(legacyStorage = localStorage) {
  const opening = indexedDB.open('autoparts-sales-ledger', 1);
  opening.onupgradeneeded = () => {
    opening.result.createObjectStore('app');
    opening.result.createObjectStore('backups', { keyPath: 'seq', autoIncrement: true });
  };
  const index = await request(opening);
  let revision = 0;
  async function read() {
    const head = await request(index.transaction('app').objectStore('app').get('current'));
    if (!head) return null;
    revision = head.revision;
    return decode(head.data);
  }
  function write(data, reason, prior = null, afterReason = null) {
    decode(data);
    return new Promise((resolve, reject) => {
      const tx = index.transaction(['app', 'backups'], 'readwrite');
      const app = tx.objectStore('app'),
        backups = tx.objectStore('backups');
      let message = '';
      tx.oncomplete = () => {
        revision++;
        resolve();
      };
      tx.onabort = () =>
        reject(Error(message || tx.error?.message || 'Не удалось сохранить данные'));
      const get = app.get('current');
      get.onsuccess = () => {
        const old = get.result;
        if ((old?.revision ?? 0) !== revision) {
          message = 'Данные изменились в другом окне. Откройте форму заново';
          tx.abort();
          return;
        }
        const add = (state, why) =>
          backups.add({
            at: new Date().toISOString(),
            version: state.version,
            reason: why,
            data: state,
          });
        if (reason) add(prior || old?.data || data, reason);
        app.put({ revision: revision + 1, data }, 'current');
        if (afterReason) add(data, afterReason);
        const keys = backups.getAllKeys();
        keys.onsuccess = () => keys.result.slice(0, -8).forEach((key) => backups.delete(key));
      };
    });
  }
  async function load() {
    let data = await read();
    if (!data) {
      const raw = legacyStorage.getItem(LEGACY),
        old = raw === null ? null : JSON.parse(raw);
      data = old === null ? fresh() : migrateLocal(old);
      await write(
        data,
        old ? 'Перед миграцией v1' : 'Первый запуск v1.1.0',
        old,
        old ? 'Первый запуск v1.1.0' : null,
      );
    } else if (data.release !== METHOD) {
      data = { ...data, release: METHOD };
      await write(data, 'Перед обновлением приложения');
    }
    return data;
  }
  return {
    load,
    read,
    write,
    list: async () =>
      (await request(index.transaction('backups').objectStore('backups').getAll())).reverse(),
  };
}

// Older plain JSON backups remain readable. New exports include an end-to-end digest.
async function checksum(data) {
  const bytes = new TextEncoder().encode(JSON.stringify(data));
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), (byte) => byte.toString(16).padStart(2, '0')).join('');
}
export async function exportCopy(data) {
  return JSON.stringify(
    { ...data, integrity: { algorithm: 'SHA-256', digest: await checksum(data) } },
    null,
    2,
  );
}
export async function importCopy(text) {
  const obj = JSON.parse(text);
  check(record(obj));
  const { integrity, ...data } = obj;
  if (Object.hasOwn(obj, 'integrity'))
    check(
      integrity?.algorithm === 'SHA-256' && integrity.digest === (await checksum(data)),
      'Контрольная сумма файла не совпадает',
    );
  return decode(data);
}
