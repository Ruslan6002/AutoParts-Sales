export const PERIODS = [0, 3, 5, 7];
export const METHOD = '1.1.0';
export const net = (day) => day.sales - day.returns;
export const worked = (day) => ['active', 'closed'].includes(day.status);
export const validMonth = (key) =>
  typeof key === 'string' && /^[1-9]\d{3}-(0[1-9]|1[0-2])$/.test(key);
export const validDate = (date) =>
  typeof date === 'string' &&
  validMonth(date.slice(0, 7)) &&
  /^\d{4}-\d{2}-\d{2}$/.test(date) &&
  Number.isFinite(Date.parse(date)) &&
  new Date(date).toISOString().slice(0, 10) === date;
export const dates = (month) => {
  if (!validMonth(month)) throw Error('Выберите отчётный месяц');
  return Array.from({ length: 31 }, (_, i) => month + '-' + String(i + 1).padStart(2, '0')).filter(
    validDate,
  );
};
export const emptyMonth = () => ({
  plan: 0,
  count: 0,
  days: [],
  mode: 'manual',
  template: null,
  baseline: null,
  period: 0,
});
export function parseAmount(value) {
  const input = String(value).trim();
  if (!/^(?:\d+|\d{1,3}(?:([\s.,’'])\d{3})(?:\1\d{3})*)$/.test(input))
    throw Error('Введите целое неотрицательное число');
  const amount = Number(input.replace(/\D/g, ''));
  if (!Number.isSafeInteger(amount)) throw Error('Слишком большая сумма');
  return amount;
}
export const group = (digits) =>
  String(digits)
    .replace(/^0+(?=\d)/, '')
    .replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
export const closedDays = (m) =>
  m.days.filter((d) => d.status === 'closed').sort((a, b) => a.date.localeCompare(b.date));
const divide = (sum, count) => (count > 0 ? Math.ceil(Math.max(0, sum) / count) : 0);
const average = (rows) => (rows.length ? rows.reduce((s, d) => s + net(d), 0) / rows.length : null);
export const completion = (value, target) =>
  target > 0 && value != null ? (value / target) * 100 : null;
export function calc(m, period = m.period || 0, asOf = '') {
  const closed = closedDays(m),
    active = m.days.find((d) => d.status === 'active');
  const sample = period ? closed.slice(-period) : closed;
  const avg = average(sample),
    fact = m.days.reduce((s, d) => s + net(d), 0);
  const remaining = Math.max(0, m.count - closed.length),
    future = Math.max(0, remaining - Number(!!active));
  const left = m.plan ? Math.max(0, m.plan - fact) : 0;
  const projectedGain = active && avg !== null ? Math.max(0, avg - net(active)) : 0;
  const targetGain = active ? Math.max(0, active.target - net(active)) : 0;
  const forecast =
    !remaining && closed.length ? fact : avg === null ? null : fact + projectedGain + avg * future;
  const next = m.plan ? divide(left - targetGain, future) : 0;
  const initial = m.baseline?.count
    ? m.baseline.plan / m.baseline.count
    : m.count
      ? m.plan / m.count
      : 0;
  const needed = !m.plan
    ? null
    : !left
      ? 0
      : active && projectedGain >= left
        ? 1
        : avg > 0
          ? Number(!!active) + divide(left - projectedGain, avg)
          : null;
  const calendar = m.days
    .filter((d) => d.status === 'planned' && d.date >= asOf)
    .sort((a, b) => a.date.localeCompare(b.date));
  const timeline = active ? [active, ...calendar] : calendar;
  const estimated = timeline[needed - 1]?.date;
  let eta =
    m.mode === 'calendar' && needed > 0 && needed <= remaining && estimated >= asOf
      ? estimated
      : null;
  if (m.plan && !left) {
    let total = 0;
    for (const day of m.days.filter(worked).sort((a, b) => a.date.localeCompare(b.date))) {
      const before = total;
      total += net(day);
      if (before < m.plan && total >= m.plan) eta = day.date;
    }
  }
  const required = divide(left, remaining);
  let trend = null;
  if (sample.length >= 3) {
    const size = Math.floor(sample.length / 2);
    const first = average(sample.slice(0, size)),
      last = average(sample.slice(-size));
    const diff = last - first;
    trend =
      Math.abs(diff) <= Math.max(1, Math.abs(first) * 0.05)
        ? 'Стабильные продажи'
        : diff > 0
          ? 'Продажи растут'
          : 'Продажи снижаются';
  }
  return {
    fact,
    remaining,
    future,
    left,
    avg,
    next,
    nextActual: divide(left, future),
    closed: closed.length,
    percent: completion(fact, m.plan),
    over: m.plan ? Math.max(0, fact - m.plan) : 0,
    forecast,
    forecastPercent: completion(forecast, m.plan),
    required,
    averageDelta: avg === null ? null : avg - required,
    forecastDelta: forecast === null || !m.plan ? null : forecast - m.plan,
    initial,
    pace: closed.reduce((s, d) => s + net(d), 0) - initial * closed.length,
    needed,
    eta,
    trend,
    sample: sample.length,
    achieved: closed.filter((d) => d.target > 0 && net(d) >= d.target).length,
  };
}
export function dayStats(day, target = 0) {
  const value = day ? net(day) : 0,
    plan = day?.target ?? target;
  return {
    value,
    plan,
    percent: completion(value, plan),
    left: plan ? Math.max(0, plan - value) : 0,
    over: plan ? Math.max(0, value - plan) : 0,
  };
}
function dateIn(month, date) {
  if (!validDate(date) || date.slice(0, 7) !== month) throw Error('Дата вне выбранного месяца');
}
export function setCount(m, count) {
  if (!Number.isSafeInteger(count) || count < m.days.filter(worked).length)
    throw Error('Количество меньше числа открытых и завершённых смен');
  const assigned = m.days.filter((d) => d.status !== 'off').length;
  if (assigned > count) {
    if (m.mode !== 'manual') throw Error('Измените даты в календарном графике');
    const excess = m.days
      .filter((d) => d.status === 'planned')
      .sort((a, b) => b.date.localeCompare(a.date))
      .slice(0, assigned - count);
    const removed = new Set(excess.map((d) => d.date));
    m.days = m.days.filter((d) => !removed.has(d.date));
  }
  m.count = count;
}
export function rememberBaseline(m) {
  if (!m.baseline && m.plan && m.count) m.baseline = { plan: m.plan, count: m.count };
}
export function validateTemplate(t) {
  if (!t || !['2/2', '3/3', '5/2', '6/1'].includes(t.kind)) throw Error('Неизвестный график');
  const [on, off] = t.kind.split('/').map(Number);
  if (on === off) {
    if (!validDate(t.anchor) || !Number.isInteger(t.phase) || t.phase < 0 || t.phase >= on + off)
      throw Error('Проверьте начало и фазу цикла');
  } else if (
    !Array.isArray(t.weekdays) ||
    new Set(t.weekdays).size !== on ||
    t.weekdays.length !== on ||
    t.weekdays.some((n) => !Number.isInteger(n) || n < 0 || n > 6)
  )
    throw Error('Выберите рабочие дни недели: ' + on);
}
export function applyTemplate(m, month, template) {
  validateTemplate(template);
  const [on, off] = template.kind.split('/').map(Number);
  m.days = dates(month).map((date) => {
    const old = m.days.find((d) => d.date === date);
    if (old && worked(old)) return old;
    const pos =
      (Date.parse(date) - Date.parse(template.anchor || date)) / 86400000 + (template.phase || 0);
    const work =
      on === off
        ? ((pos % (on + off)) + on + off) % (on + off) < on
        : template.weekdays.includes(new Date(date).getUTCDay());
    return { date, status: work ? 'planned' : 'off', sales: 0, returns: 0 };
  });
  m.mode = 'calendar';
  m.template = structuredClone(template);
  m.count = m.days.filter((d) => d.status !== 'off').length;
  rememberBaseline(m);
}
export function markDate(m, month, date, status) {
  dateIn(month, date);
  if (!['off', 'planned'].includes(status)) throw Error('Неверная отметка');
  const day = m.days.find((d) => d.date === date);
  if (day && worked(day)) throw Error('На эту дату уже записана смена');
  const before = day?.status;
  if (day) day.status = status;
  else m.days.push({ date, status, sales: 0, returns: 0 });
  const assigned = m.days.filter((d) => d.status !== 'off').length;
  if (m.mode === 'calendar') m.count = assigned;
  else if (status === 'planned') m.count = Math.max(assigned, m.count + Number(before === 'off'));
  else if (before === 'planned') m.count = Math.max(assigned, m.count - 1);
  rememberBaseline(m);
}
export function start(
  m,
  date,
  { extra = false, historical = false, month = date.slice(0, 7), history = [] } = {},
) {
  dateIn(month, date);
  if (!historical && m.days.some((d) => d.status === 'active'))
    throw Error('Сначала завершите открытую смену');
  let day = m.days.find((d) => d.date === date);
  if (day && worked(day)) throw Error('Смена на эту дату уже существует');
  const assigned = m.days.filter((d) => d.status !== 'off').length;
  if (day?.status === 'off' || (!day && assigned >= m.count)) {
    if (!extra) throw Error('Подтвердите дополнительную рабочую смену');
    m.count++;
  }
  rememberBaseline(m);
  let target = calc(m).required;
  if (historical) {
    const settings = history.filter((e) => e.date <= date).at(-1) || m.baseline || m;
    const previous = m.days.filter((d) => worked(d) && d.date < date);
    target = divide(
      settings.plan - previous.reduce((s, d) => s + net(d), 0),
      Math.max(1, settings.count - previous.length),
    );
  }
  if (!day) {
    day = { date, sales: 0, returns: 0 };
    m.days.push(day);
  }
  Object.assign(day, {
    target,
    source: historical ? 'recovered' : 'fixed',
    status: historical ? 'closed' : 'active',
  });
  return day;
}
export function applySale(m, month, date, mode, amount, opts = {}) {
  dateIn(month, date);
  if (!Number.isSafeInteger(amount) || amount < 0) throw Error('Проверьте сумму');
  let day = m.days.find((d) => d.date === date);
  if (!day || !worked(day)) day = start(m, date, { ...opts, month });
  switch (mode) {
    case 'add':
      day.sales += amount;
      break;
    case 'replace':
      day.sales = amount;
      break;
    case 'return':
      day.returns += amount;
      break;
    case 'setReturns':
      day.returns = amount;
      break;
    default:
      throw Error('Выберите режим ввода');
  }
  if (![day.sales, day.returns].every(Number.isSafeInteger)) throw Error('Слишком большая сумма');
  return day;
}
export function bulk(m, month, rows, options = {}) {
  if (!rows.length || new Set(rows.map((r) => r.date)).size !== rows.length)
    throw Error('Выберите разные даты');
  for (const row of [...rows].sort((a, b) => a.date.localeCompare(b.date))) {
    const active = m.days.find((d) => d.date === row.date && d.status === 'active');
    if (active) throw Error('Завершите открытую смену отдельно');
    applySale(m, month, row.date, 'replace', row.sales, {
      ...options,
      historical: true,
      extra: true,
    });
    applySale(m, month, row.date, 'setReturns', row.returns);
  }
}
export function chartRows(m, cumulative = false) {
  let sum = 0,
    target = 0;
  return closedDays(m).map((d) => {
    sum += net(d);
    target += d.target;
    const fact = cumulative ? sum : net(d),
      plan = cumulative ? target : d.target;
    return {
      date: d.date,
      fact,
      plan,
      percent: completion(fact, plan),
      delta: fact - plan,
      source: d.source,
    };
  });
}
export function forecastError(prediction, fact) {
  const absolute = Math.abs(prediction - fact);
  return { absolute, relative: fact ? (absolute / Math.abs(fact)) * 100 : null };
}

export function forecastAccuracy(history, fact) {
  if (!history.length) return null;
  const absolute =
    history.reduce((sum, f) => sum + forecastError(f.forecast, fact).absolute, 0) / history.length;
  return { absolute, relative: completion(absolute, Math.abs(fact)) };
}
