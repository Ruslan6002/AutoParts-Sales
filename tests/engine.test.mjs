import test from 'node:test';
import assert from 'node:assert/strict';
import {
  emptyMonth,
  validDate,
  dates,
  calc,
  applySale,
  applyTemplate,
  parseAmount,
  group,
  setCount,
  markDate,
  bulk,
  chartRows,
  forecastError,
} from '../engine.js';
import { fresh, decode, change, undo } from '../storage.js';
const month = '2026-12',
  date = month + '-01',
  next = month + '-02';
const model = () => ({ ...emptyMonth(), plan: 10000000, count: 20 });
const add = (m, value, options = {}) => applySale(m, month, date, 'add', value, options);
const close = (m) => {
  m.days.find((d) => d.status === 'active').status = 'closed';
};
test('Первоначальная настройка и числовой ввод', () => {
  assert.equal(calc(model()).required, 500000);
  for (const s of ['1 500 000', '1\u202f500\u202f000', '1,500,000', '1.500.000', "1'500'000"])
    assert.equal(parseAmount(s), 1500000);
  for (const s of ['-500', '1.5', '10abc', '2 50', '1,250.25', '', Infinity, '9007199254740992'])
    assert.throws(() => parseAmount(s));
  assert.equal(group('050000'), '50 000');
  assert.equal(group('1500000'), '1 500 000');
});
for (const [amount, expected] of [
  [700000, 489474],
  [300000, 510527],
])
  test('Закрытие ' + amount + ' и округление вверх', () => {
    const m = model();
    add(m, amount);
    assert.equal(m.days[0].target, 500000);
    assert.equal(calc(m).nextActual, expected);
    assert.equal(calc(m).next, amount < 500000 ? 500000 : expected);
    close(m);
    const c = calc(m);
    assert.equal(c.left, 10000000 - amount);
    assert.equal(c.remaining, 19);
    assert.equal(c.next, expected);
    assert.equal(c.pace, amount - 500000);
  });
test('Смена, замена, возврат и отсутствие повторного открытия', () => {
  const m = model();
  add(m, 900000);
  add(m, 1000);
  applySale(m, month, date, 'replace', 500000);
  applySale(m, month, date, 'return', 5000);
  assert.equal(calc(m).fact, 495000);
  assert.equal(m.days.length, 1);
  assert.equal(m.days[0].target, 500000);
  assert.throws(() => applySale(m, month, next, 'add', 1));
});
test('Дополнительная смена в выходной требует подтверждения', () => {
  const m = model();
  markDate(m, month, date, 'off');
  assert.throws(() => add(m, 1));
  add(m, 1, { extra: true });
  assert.equal(m.count, 21);
  assert.equal(m.days.length, 1);
});
test('Последняя смена, цель, возврат и нулевой план', () => {
  const m = { ...emptyMonth(), plan: 100, count: 1 };
  add(m, 120);
  assert.equal(calc(m).over, 20);
  assert.equal(calc(m).left, 0);
  applySale(m, month, date, 'return', 40);
  close(m);
  assert.equal(calc(m).left, 20);
  assert.equal(calc(m).next, 0);
  assert.equal(calc(m).forecast, 80);
  m.plan = 0;
  const c = calc(m);
  assert.equal(c.percent, null);
  assert.equal(c.over, 0);
  assert.equal(c.left, 0);
  for (const v of Object.values(calc(emptyMonth())))
    if (typeof v === 'number') assert.ok(Number.isFinite(v));
});
test('Календарь, високосные годы, повторы, чужие даты', () => {
  assert.equal(dates('2024-02').length, 29);
  assert.equal(dates('2026-02').length, 28);
  assert.equal(validDate('2026-02-31'), false);
  assert.throws(() => applySale(model(), month, '2026-11-30', 'add', 1));
});
for (const [kind, on, off] of [
  ['2/2', 2, 2],
  ['3/3', 3, 3],
])
  test('Непрерывный ' + kind + ' через конец года', () => {
    const t = { kind, anchor: '2026-12-30', phase: 1 },
      a = emptyMonth(),
      b = emptyMonth();
    applyTemplate(a, month, t);
    applyTemplate(b, '2027-01', t);
    const days = [...a.days.slice(-2), ...b.days.slice(0, 6)];
    days.forEach((d, i) => assert.equal(d.status, (i + 1) % (on + off) < on ? 'planned' : 'off'));
    assert.equal(b.plan, 0);
    assert.equal(calc(b).fact, 0);
  });
for (const [kind, weekdays] of [
  ['5/2', [0, 1, 2, 3, 4]],
  ['6/1', [0, 1, 2, 3, 4, 6]],
])
  test('Выбор рабочих дней ' + kind, () => {
    const m = model();
    applyTemplate(m, month, { kind, weekdays });
    assert.equal(
      m.count,
      m.days.filter((d) => weekdays.includes(new Date(d.date).getUTCDay())).length,
    );
    add(m, 6000);
    close(m);
    const target = m.days[0].target;
    applyTemplate(m, month, { kind: '2/2', anchor: date, phase: 3 });
    assert.equal(m.days[0].target, target);
    assert.equal(calc(m).fact, 6000);
    assert.throws(() => setCount(m, 0));
    assert.throws(() => markDate(m, month, date, 'off'));
  });
test('Исправление прошлых смен и пакетная запись', () => {
  const m = model();
  add(m, 300000);
  close(m);
  bulk(m, month, [
    { date: next, sales: 700000, returns: 1000 },
    { date, sales: 600000, returns: 5000 },
  ]);
  assert.equal(m.days.length, 2);
  assert.equal(m.days[0].target, 500000);
  assert.equal(m.days[1].source, 'recovered');
  assert.equal(m.days[1].target, Math.ceil((10000000 - 595000) / 19));
  assert.equal(calc(m).fact, 1294000);
  assert.throws(() => bulk(m, month, [{ date }, { date }]));
  applySale(m, month, next, 'setReturns', 10);
  assert.equal(m.days[1].returns, 10);
});
test('Прогноз без двойного учёта активной смены', () => {
  const m = { ...emptyMonth(), plan: 1000, count: 4 };
  add(m, 300);
  assert.equal(calc(m).forecast, null);
  close(m);
  applySale(m, month, next, 'add', 100);
  let c = calc(m);
  assert.equal(c.forecast, 1200);
  assert.equal(c.needed, 3);
  assert.equal(c.trend, null);
  applySale(m, month, next, 'add', 400);
  c = calc(m);
  assert.equal(c.forecast, 1400);
  assert.equal(c.needed, 2);
});
test('Оценка даты цели, периоды и динамика', () => {
  const m = emptyMonth();
  m.plan = 550;
  applyTemplate(m, month, { kind: '5/2', weekdays: [1, 2, 3, 4, 5] });
  const days = m.days.filter((d) => d.status === 'planned');
  for (const [i, amount] of [40, 60, 80, 100, 120, 140].entries()) {
    applySale(m, month, days[i].date, 'add', amount);
    close(m);
  }
  assert.equal(calc(m, 3).avg, 120);
  assert.equal(calc(m, 5).avg, 100);
  assert.equal(calc(m, 7).sample, 6);
  assert.equal(calc(m, 3).trend, 'Продажи растут');
  assert.equal(calc(m, 3).eta, days[6].date);
  assert.equal(chartRows(m, true).at(-1).fact, 540);
});
test('Миграция сохраняет исторические суммы, настройки и дробный план', () => {
  const legacy = {
    version: 1,
    theme: 'dark',
    months: {
      [month]: {
        plan: 100,
        count: 3,
        days: [{ date, status: 'closed', sales: 55, returns: 3, target: 100 / 3 }],
      },
    },
  };
  const old = structuredClone(legacy),
    db = decode(legacy);
  assert.deepEqual(legacy, old);
  assert.equal(db.version, 2);
  assert.equal(db.theme, 'dark');
  assert.equal(db.months[month].days[0].target, 100 / 3);
  assert.deepEqual(decode(JSON.parse(JSON.stringify(db))), db);
  assert.equal(calc(db.months[month]).fact, 52);
  legacy.months[month].days[0].date = '2026-12-32';
  assert.throws(() => decode(legacy));
});
test('Атомарная группа, история, однократная отмена и базовый план', () => {
  const db = fresh();
  db.months[month] = model();
  change(db, month, { type: 'Продажа', date }, (m) => add(m, 11000));
  const m1 = structuredClone(db.months[month]);
  const g = change(db, month, { type: 'Закрытие', snapshot: true }, close);
  assert.equal(db.forecasts.length, 4);
  const saved = JSON.stringify(db.forecasts);
  undo(db, g);
  assert.deepEqual(db.months[month], m1);
  assert.throws(() => undo(db, g));
  assert.equal(JSON.stringify(db.forecasts), saved);
  change(db, month, { type: 'Изменение плана' }, (m) => {
    m.plan = 2000000;
  });
  assert.equal(calc(db.months[month]).initial, 500000);
  const before = JSON.stringify(db);
  assert.throws(() =>
    change(db, month, { type: 'Пакет' }, (m) =>
      bulk(m, month, [
        { date: next, sales: 1, returns: 0 },
        { date: '2026-12-32', sales: 1, returns: 0 },
      ]),
    ),
  );
  assert.equal(JSON.stringify(db), before);
  assert.deepEqual(forecastError(120, 100), { absolute: 20, relative: 20 });
  assert.equal(forecastError(120, 0).relative, null);
});
test('Контрольная сумма резервной копии и проверка данных журнала', async () => {
  const { exportCopy, importCopy } = await import('../storage.js');
  const db = fresh();
  db.months[month] = model();
  change(db, month, { type: 'Внесение продажи' }, (m) => add(m, 1000));
  const file = await exportCopy(db);
  assert.deepEqual(await importCopy(file), db);
  const damaged = JSON.parse(file);
  damaged.months[month].days[0].sales = 1001;
  await assert.rejects(importCopy(JSON.stringify(damaged)), /Контрольная сумма/);
  db.journal.at(-1).changes.at(-1).after.date = '2026-02-31';
  assert.throws(() => decode(db));
});
test('Сокращение смен сохраняет факт и снимает лишние плановые отметки', () => {
  const m = model();
  add(m, 1000);
  close(m);
  markDate(m, month, next, 'planned');
  markDate(m, month, '2026-12-03', 'planned');
  setCount(m, 2);
  assert.equal(m.days.length, 2);
  assert.equal(m.days[1].date, next);
  assert.equal(calc(m).fact, 1000);
  assert.throws(() => setCount(m, 0));
});
test('Старые отметки несуществующих дат и история мигрировавшего месяца', async () => {
  const { migrateLocal, planHistory } = await import('../storage.js');
  const old = {
    version: 1,
    theme: 'system',
    months: {
      [month]: {
        plan: 100,
        count: 3,
        days: [{ date: '2026-12-32', sales: 0, returns: 0, status: 'planned' }],
      },
    },
  };
  const db = migrateLocal(old);
  assert.equal(old.months[month].days.length, 1);
  assert.equal(db.months[month].days.length, 0);
  change(db, month, { type: 'План' }, (m) => {
    m.plan = 200;
  });
  assert.equal(planHistory(db, month).at(-1).count, 3);
  old.months[month].days[0].sales = 10;
  assert.throws(() => migrateLocal(old));
});
