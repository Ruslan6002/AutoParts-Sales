import {
  emptyMonth,
  validMonth,
  validDate,
  dates,
  calc,
  net,
  worked,
  start,
  dayStats,
  parseAmount,
  group,
  applySale,
  bulk,
  markDate,
  applyTemplate,
  setCount,
} from './engine.js';
import {
  connect,
  decode,
  change,
  undo,
  planHistory,
  exportCopy,
  importCopy,
  LEGACY,
} from './storage.js';
import {
  esc,
  money,
  dateText,
  moment,
  tabs,
  navigation,
  btn,
  detail,
  grid,
  metric,
  field,
  select,
  note,
  home,
  calendar,
  analytics,
  settings,
  status,
} from './views.js';

const $ = (id) => document.getElementById(id);
const localDate = (d = new Date()) =>
  [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
const today = () => localDate();
const shiftMonth = (key, delta) => {
  const [year, month] = key.split('-').map(Number);
  return localDate(new Date(year, month - 1 + delta, 1)).slice(0, 7);
};
const model = () => db.months[month] || emptyMonth();
let month = today().slice(0, 7),
  selected = today(),
  tab = 0,
  db,
  repository,
  busy = false,
  submit = null,
  toastTimer,
  undoGroup = '';
let sale = null,
  batchRows = null,
  scheduleDraft = null,
  backupRows = [],
  lastDay = today();
let chart = { cumulative: false, page: null, bar: null };
const homeDate = () =>
  month === today().slice(0, 7)
    ? today()
    : model().days.find((d) => d.status === 'active')?.date || selected;
const carry = () =>
  !model().template &&
  !model().count &&
  db.months[shiftMonth(month, -1)]?.mode === 'calendar' &&
  db.months[shiftMonth(month, -1)].template;
const amounts = {
  add: 'Добавить продажу',
  replace: 'Заменить сумму',
  return: 'Добавить возврат',
  setReturns: 'Исправить возвраты',
};
const types = {
  add: 'Добавление продажи',
  replace: 'Замена общей суммы',
  return: 'Возврат',
  setReturns: 'Исправление возвратов',
};
function theme() {
  const dark =
    db?.theme === 'dark' ||
    (db?.theme === 'system' && matchMedia('(prefers-color-scheme: dark)').matches);
  document.documentElement.dataset.theme = dark ? 'dark' : 'light';
  document.querySelector('meta[name="theme-color"]').content = dark ? '#10141f' : '#f4f5f8';
}
function render() {
  if (!db) return;
  theme();
  $('month').value = month;
  $('month-name').textContent = dateText(month + '-01', {
    month: 'short',
    year: 'numeric',
  }).replace(' г.', '');
  $('today').textContent = dateText(today(), { weekday: 'short', day: 'numeric', month: 'short' });
  $('title').textContent = tabs[tab];
  $('nav').innerHTML = navigation(tab);
  $('app').setAttribute('aria-busy', 'false');
  const m = model(),
    c = calc(m, m.period, today());
  $('app').innerHTML =
    tab === 0
      ? home(m, c, homeDate(), carry())
      : tab === 1
        ? calendar(m, month, selected, today())
        : tab === 2
          ? analytics(m, c, db, month, chart, today())
          : settings(db, m);
}
function goMonth(key) {
  if (!validMonth(key)) return;
  month = key;
  selected = today().startsWith(key) ? today() : key + '-01';
  chart.page = null;
  chart.bar = null;
  render();
}
function toast(message, groupId = '') {
  clearTimeout(toastTimer);
  undoGroup = groupId;
  $('toast').innerHTML = esc(message) + (groupId ? btn('Отменить', 'undoToast') : '');
  $('toast').hidden = false;
  toastTimer = setTimeout(() => ($('toast').hidden = true), groupId ? 8500 : 5000);
}
function error(err) {
  if ($('sheet').open) $('error').textContent = err.message;
  else toast(err.message);
}
function viewport() {
  const v = window.visualViewport;
  if (!v) return;
  $('sheet').style.setProperty('--available', Math.max(140, v.height - 12) + 'px');
  $('sheet').style.setProperty(
    '--keyboard',
    Math.max(0, innerHeight - v.height - v.offsetTop) + 'px',
  );
}
function sheet(title, body, saveLabel, onSubmit, focusId) {
  $('sheet-title').textContent = title;
  $('sheet-body').innerHTML = body;
  $('error').textContent = '';
  $('sheet-foot').innerHTML = saveLabel
    ? '<button type="submit" class="primary">' + saveLabel + '</button>'
    : '';
  submit = onSubmit;
  if (!$('sheet').open) $('sheet').showModal();
  $('sheet-body').scrollTop = 0;
  viewport();
  if (focusId) {
    const el = $(focusId);
    el?.focus({ preventScroll: true });
    if (el?.value) el.select();
  }
}
function dismiss() {
  if ($('sheet').open) {
    document.activeElement?.blur();
    $('sheet').close();
  }
  submit = null;
  sale = null;
  batchRows = null;
  scheduleDraft = null;
}
function download(name, value, type = 'application/json') {
  const link = document.createElement('a'),
    url = URL.createObjectURL(new Blob([value], { type }));
  link.href = url;
  link.download = name;
  document.body.append(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
async function persist(data, reason, after) {
  try {
    await repository.write(data, reason, null, after);
  } catch (err) {
    const latest = await repository.read();
    if (latest) {
      db = latest;
      dismiss();
      render();
    }
    throw err;
  }
  db = data;
  dismiss();
  render();
  if (typeof navigator.vibrate === 'function') navigator.vibrate(12);
}
async function commit(meta, mutate, message, reason = null, after = null) {
  const draft = structuredClone(db),
    g = change(draft, month, { ...meta, asOf: today() }, mutate);
  await persist(draft, reason, after);
  toast(message, g);
}
async function cancelGroup(id) {
  const draft = structuredClone(db);
  undo(draft, id);
  await persist(draft, 'Перед отменой операции');
  toast('Предыдущее состояние восстановлено');
}
const amountAt = (id) => parseAmount($(id).value || '0');
const currentDay = (date) => model().days.find((d) => d.date === date);
function unfinished(date) {
  return Object.values(db.months)
    .flatMap((m) => m.days)
    .find((d) => d.status === 'active' && d.date !== date);
}
function openSale(date, allowPrior = false) {
  const day = currentDay(date),
    old = unfinished(date);
  if (old && !worked(day || {}) && !allowPrior) {
    sheet(
      'Есть открытая смена',
      note(
        'Смена за ' +
          dateText(old.date, { day: 'numeric', month: 'long', year: 'numeric' }) +
          ' осталась открытой. Можно дополнить её или завершить.',
      ) +
        '<div class="actions">' +
        btn('Дополнить смену', 'editOpen', '', 'data-value="' + old.date + '"') +
        btn('Завершить смену', 'closeOpen', '', 'data-value="' + old.date + '"') +
        '</div>',
      null,
    );
    return;
  }
  sale = { date, mode: db.lastMode, history: planHistory(db, month) };
  const historical = date < today() && day?.status !== 'active',
    modes = Object.keys(amounts).filter((k) => k !== 'setReturns' || (day && worked(day)));
  const needsExtra =
    (!day || !worked(day)) &&
    (day?.status === 'off' ||
      (!day && model().days.filter((x) => x.status !== 'off').length >= model().count));
  Object.assign(sale, { historical, needsExtra });
  const confirms = [
    needsExtra ? 'Добавить дополнительную рабочую смену' : null,
    day?.status === 'closed' ? 'Подтверждаю корректировку завершённой смены' : null,
  ].filter(Boolean);
  sheet(
    'Внести продажи',
    note(dateText(date, { day: 'numeric', month: 'long', year: 'numeric' }) + ' · ' + status(day)) +
      select(
        'sale-mode',
        'Операция',
        modes.map((k) => [k, amounts[k]]),
        sale.mode,
      ) +
      field('Сумма', 'amount', sale.mode === 'replace' ? day?.sales : 0, '₸', true) +
      '<p class="note" id="mode-help"></p><div id="preview"></div>' +
      (confirms.length
        ? '<label class="checks"><input type="checkbox" id="consent"> ' +
          confirms.join('. ') +
          '</label>'
        : ''),
    'Сохранить',
    saveSale,
    'amount',
  );
  previewSale();
}
function salePreview() {
  const amount = amountAt('amount'),
    { date, mode, historical, history } = sale;
  const prev = currentDay(date),
    copy = structuredClone(model());
  const d = applySale(copy, month, date, mode, amount, { historical, history, extra: true });
  return { amount, prev, d, copy };
}
function previewSale() {
  if (!sale) return;
  $('mode-help').textContent = {
    add: 'Прибавится к продажам до вычета возвратов.',
    replace: 'Заменит все продажи до вычета возвратов. Возвраты сохранятся.',
    return: 'Увеличит сумму возвратов за смену.',
    setReturns: 'Заменит общую сумму возвратов за смену.',
  }[sale.mode];
  try {
    const { amount, prev, d, copy } = salePreview(),
      c = calc(copy),
      old = calc(model());
    $('preview').innerHTML =
      detail('Чистые продажи сейчас', money(prev ? net(prev) : 0)) +
      detail('Введено', money(amount)) +
      detail('Новый итог смены', money(net(d))) +
      grid(
        metric('До плана смены', money(dayStats(d).left)),
        metric('До плана месяца', money(c.left)),
      ) +
      detail(
        'Будущий план',
        c.future
          ? money(c.next) +
              ' (' +
              (c.next - old.next > 0 ? '+' : '') +
              money(c.next - old.next) +
              ')'
          : 'Будущих смен нет',
      ) +
      (sale.historical && !worked(prev || {})
        ? note('Смена будет записана как завершённая. План восстановлен по доступной истории.')
        : '');
    $('error').textContent = '';
  } catch (err) {
    $('preview').innerHTML = '';
    error(err);
  }
}
async function saveSale() {
  if (!$('amount').value.trim()) throw Error('Введите сумму');
  if ($('consent') && !$('consent').checked) throw Error('Подтвердите изменение смены');
  const { amount, prev, d } = salePreview(),
    { date, mode, historical, history } = sale;
  const fieldName = ['return', 'setReturns'].includes(mode) ? 'returns' : 'sales',
    correction = prev?.status === 'closed' || historical;
  await commit(
    {
      date,
      type: (correction ? 'Корректировка · ' : '') + types[mode],
      amount,
      mode,
      previous: prev?.[fieldName] || 0,
      value: d[fieldName],
      snapshot: historical && !worked(prev || {}),
    },
    (m) => applySale(m, month, date, mode, amount, { historical, history, extra: true }),
    'Сохранено · ' + money(net(d)),
    correction ? 'Перед исправлением продаж' : sale.needsExtra ? 'Перед добавлением смены' : null,
    historical && !worked(prev || {}) ? 'После завершения смены' : null,
  );
}
function closeShift(date) {
  const day = currentDay(date);
  if (day?.status !== 'active') throw Error('На эту дату нет открытой смены');
  sheet(
    'Завершить смену?',
    detail('Дата', dateText(date)) +
      detail('Фактические продажи', money(net(day))) +
      detail('Зафиксированный план', money(day.target)),
    'Завершить смену',
    () =>
      commit(
        { type: 'Завершение смены', date, snapshot: true, previous: 'Открыта', value: 'Завершена' },
        (m) => {
          m.days.find((x) => x.date === date).status = 'closed';
        },
        'Смена завершена',
        null,
        'После завершения смены',
      ),
  );
}
function planForm() {
  sheet(
    'Месячный план',
    field('Цель на месяц', 'plan', model().plan, '₸', true),
    'Сохранить',
    () => {
      const n = amountAt('plan');
      return commit(
        { type: 'Изменение месячного плана', amount: n, previous: model().plan, value: n },
        (m) => {
          m.plan = n;
        },
        'Месячный план сохранён',
        'Перед изменением плана',
      );
    },
    'plan',
  );
}
function scheduleForm() {
  const m = model(),
    t = m.template || { kind: '2/2', anchor: month + '-01', phase: 0 };
  scheduleDraft = {
    mode: m.mode,
    kind: t.kind,
    anchor: t.anchor || month + '-01',
    phase: t.phase || 0,
    weekdays: t.weekdays || [1, 2, 3, 4, 5],
    count: m.count,
  };
  scheduleFields();
}
function scheduleFields() {
  const s = scheduleDraft;
  const mode = select(
    'schedule-mode',
    'Способ планирования',
    [
      ['manual', 'Ручное количество'],
      ['calendar', 'Календарный график'],
    ],
    s.mode,
  );
  const [on, off] = s.kind.split('/').map(Number);
  const cycle =
    '<label class="field"><span>Дата начала цикла</span><input id="anchor" type="date" value="' +
    esc(s.anchor) +
    '"></label>' +
    select(
      'phase',
      'Фаза в эту дату',
      Array.from({ length: on + off }, (_, i) => [
        i,
        i < on ? 'Рабочий день ' + (i + 1) : 'Выходной ' + (i - on + 1),
      ]),
      s.phase,
    );
  const week =
    '<div class="checks">' +
    ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб']
      .map(
        (label, k) =>
          '<label><input data-week="' +
          k +
          '" type="checkbox" ' +
          (s.weekdays.includes(k) ? 'checked' : '') +
          '> ' +
          label +
          '</label>',
      )
      .join('') +
    '</div>';
  const config =
    s.mode === 'manual'
      ? '<div class="count">' +
        btn('−', 'countDown', '', 'aria-label="Уменьшить число смен"') +
        field('Смен в месяце', 'count', s.count, '') +
        btn('+', 'countUp', '', 'aria-label="Увеличить число смен"') +
        '</div>'
      : select(
          'template',
          'Шаблон',
          ['2/2', '3/3', '5/2', '6/1'].map((k) => [k, k]),
          s.kind,
        ) +
        (on === off ? cycle : week) +
        note('Шаблон заменит плановые отметки. Открытые и завершённые смены сохраняются.');
  sheet(
    'Рабочий график',
    mode + config + '<div id="load-preview"></div>',
    'Сохранить',
    saveSchedule,
  );
  schedulePreview();
}
function editSchedule(m) {
  const s = scheduleDraft;
  if (s.mode === 'manual') {
    if (m.mode === 'calendar') m.days = m.days.filter(worked);
    m.mode = 'manual';
    m.template = null;
    setCount(m, amountAt('count'));
  } else {
    const cyclic = s.kind === '2/2' || s.kind === '3/3';
    const t = cyclic
      ? { kind: s.kind, anchor: $('anchor').value, phase: Number($('phase').value) }
      : {
          kind: s.kind,
          weekdays: [...document.querySelectorAll('[data-week]:checked')].map((x) =>
            Number(x.dataset.week),
          ),
        };
    applyTemplate(m, month, t);
  }
}
function loadChange(m, old = model()) {
  const c = calc(m),
    prior = calc(old);
  const removed = old.days.filter(
    (d) =>
      d.status === 'planned' &&
      !m.days.some((other) => other.date === d.date && other.status === 'planned'),
  );
  return (
    detail('Рабочих смен', m.count) +
    detail('Нагрузка на смену', money(c.next)) +
    detail('Изменение нагрузки', money(c.next - prior.next)) +
    (removed.length
      ? note('Снимаются плановые отметки: ' + removed.map((d) => dateText(d.date)).join(', ') + '.')
      : '')
  );
}
function schedulePreview() {
  try {
    const m = structuredClone(model());
    editSchedule(m);
    $('load-preview').innerHTML = loadChange(m);
    $('error').textContent = '';
  } catch (err) {
    $('load-preview').innerHTML = '';
    error(err);
  }
}
function saveSchedule() {
  const copy = structuredClone(model());
  editSchedule(copy);
  return commit(
    {
      type: 'Изменение графика работы',
      previous: model().count,
      value: copy.count,
      snapshot: true,
    },
    editSchedule,
    'График сохранён · нагрузка ' + money(calc(copy).next),
    'Перед изменением графика',
  );
}
function moveOrMark(move) {
  const date = selected,
    m = model(),
    old = currentDay(date);
  const set = old?.status === 'planned' ? 'off' : 'planned';
  const apply = (copy, dest) => {
    if (move) {
      if (
        !validDate(dest) ||
        !dest.startsWith(month) ||
        dest < today() ||
        dest === date ||
        copy.days.some((d) => d.date === dest && d.status !== 'off')
      )
        throw Error('Выберите свободную будущую дату в этом месяце');
      const original = copy.count;
      markDate(copy, month, date, 'off');
      markDate(copy, month, dest, 'planned');
      if (copy.mode === 'manual') setCount(copy, original);
    } else markDate(copy, month, date, set);
  };
  const preview = () => {
    const copy = structuredClone(m);
    apply(copy, $('move-to')?.value);
    return copy;
  };
  const title = move
    ? 'Перенести смену'
    : set === 'off'
      ? 'Сделать день выходным'
      : 'Добавить рабочий день';
  sheet(
    title,
    detail('Дата', dateText(date)) +
      (move
        ? '<label class="field"><span>Новая дата</span><input id="move-to" type="date" min="' +
          today() +
          '" max="' +
          dates(month).at(-1) +
          '"></label>'
        : '') +
      '<div id="mark-preview"></div>',
    'Сохранить',
    () => {
      const copy = preview(),
        dest = $('move-to')?.value;
      return commit(
        { type: 'Изменение графика работы', date, snapshot: true },
        (x) => apply(x, dest),
        'График сохранён · нагрузка ' + money(calc(copy).next),
        'Перед изменением графика',
      );
    },
  );
  const update = () => {
    try {
      $('mark-preview').innerHTML = loadChange(preview());
      $('error').textContent = '';
    } catch (err) {
      $('mark-preview').innerHTML = '';
      error(err);
    }
  };
  if (move) $('move-to').onchange = update;
  else update();
}
function batchForm() {
  batchRows = [];
  batchPage();
}
function batchPage() {
  const available = dates(month).filter(
    (d) =>
      d <= today() && currentDay(d)?.status !== 'active' && !batchRows.some((r) => r.date === d),
  );
  sheet(
    'Пропущенные смены',
    (available.length
      ? select(
          'batch-date',
          'Добавить дату',
          available.map((d) => [d, dateText(d) + ' · ' + status(currentDay(d))]),
          available.includes(selected) ? selected : available[0],
        ) + btn('Добавить дату', 'batchAdd')
      : '') +
      batchRows
        .map(
          (r, i) =>
            '<div class="batch-row"><div class="spread"><b>' +
            dateText(r.date) +
            '</b>' +
            btn('Убрать', 'batchRemove', 'link', 'data-value="' + i + '"') +
            '</div>' +
            note(
              currentDay(r.date)?.status === 'closed'
                ? 'Сохранённые суммы будут заменены.'
                : 'Будет создана завершённая смена с восстановленным планом.' +
                    (currentDay(r.date)?.status === 'off'
                      ? ' Дополнительная смена в выходной.'
                      : ''),
            ) +
            '<div class="grid">' +
            field('Продажи', 'batch-sales-' + i, r.sales) +
            field('Возвраты', 'batch-returns-' + i, r.returns) +
            '</div></div>',
        )
        .join(''),
    batchRows.length ? 'Предпросмотр' : null,
    batchPreview,
  );
}
function readBatch() {
  batchRows.forEach((r, i) => {
    r.sales = amountAt('batch-sales-' + i);
    r.returns = amountAt('batch-returns-' + i);
  });
}
function batchPreview() {
  readBatch();
  const rows = structuredClone(batchRows),
    copy = structuredClone(model()),
    history = planHistory(db, month);
  bulk(copy, month, rows, { history });
  sheet(
    'Проверка изменений',
    rows
      .map((r) => {
        const old = currentDay(r.date),
          day = copy.days.find((d) => d.date === r.date);
        return (
          '<div class="list-item"><b>' +
          dateText(r.date) +
          '</b>' +
          detail('Продажи', money(old?.sales || 0) + ' → ' + money(r.sales)) +
          detail('Возвраты', money(old?.returns || 0) + ' → ' + money(r.returns)) +
          note(
            (day.source === 'recovered' ? 'Восстановленный план · ' : 'Зафиксированный план · ') +
              money(day.target),
          ) +
          '</div>'
        );
      })
      .join('') +
      loadChange(copy) +
      btn('Назад к вводу', 'batchBack', 'link'),
    'Сохранить все смены',
    () =>
      commit(
        { type: 'Массовое исправление продаж', snapshot: true },
        (m) => bulk(m, month, rows, { history }),
        'Сохранено смен: ' + rows.length,
        'Перед массовым редактированием',
        'После записи смен',
      ),
  );
}
function showJournal() {
  const entries = db.journal
      .filter((e) => e.month === month)
      .slice()
      .reverse(),
    latest = db.journal.findLast((e) => e.status === 'applied');
  const value = (v) => (typeof v === 'number' ? v.toLocaleString('ru-RU') : esc(v ?? '—'));
  const labels = {
    count: 'Количество смен',
    plan: 'Месячный план',
    period: 'Период прогноза',
    mode: 'Режим графика',
    baseline: 'Первоначальные условия',
    template: 'Шаблон',
  };
  const describe = (v) =>
    v === null
      ? '—'
      : typeof v === 'object'
        ? v.kind
          ? esc(v.kind)
          : money(v.plan) + ' / ' + esc(v.count)
        : value(v);
  sheet(
    'Журнал операций',
    entries
      .map(
        (e) =>
          '<details class="list-item"><summary>' +
          esc(e.type) +
          ' · ' +
          (e.amount === null ? moment(e.at) : money(e.amount)) +
          '</summary>' +
          note(
            moment(e.at) +
              (e.date ? ' · смена ' + dateText(e.date) : '') +
              ' · ' +
              (e.status === 'undone' ? 'Отменено ' + moment(e.undoneAt || e.at) : 'Сохранено'),
          ) +
          (e.previous != null || e.value != null
            ? detail('До → после', value(e.previous) + ' → ' + value(e.value))
            : '') +
          e.changes
            .map((p) =>
              validDate(p.key)
                ? detail(
                    dateText(p.key),
                    [p.before, p.after]
                      .map((d) =>
                        d ? status(d) + ' · ' + money(d.sales) + ' − ' + money(d.returns) : '—',
                      )
                      .join(' → '),
                  )
                : detail(labels[p.key], describe(p.before) + ' → ' + describe(p.after)),
            )
            .join('') +
          (latest?.id === e.id
            ? btn('Отменить действие', 'undoJournal', '', 'data-value="' + esc(e.group) + '"')
            : '') +
          '</details>',
      )
      .join('') || note('За этот месяц пока нет операций.'),
    null,
  );
}
async function showBackups() {
  backupRows = await repository.list();
  sheet(
    'Резервные снимки',
    backupRows
      .map(
        (b, i) =>
          '<div class="list-item"><b>' +
          esc(b.reason) +
          '</b>' +
          note(moment(b.at) + ' · структура v' + b.version) +
          '<div class="actions">' +
          btn('Восстановить', 'restore', '', 'data-value="' + i + '"') +
          btn('Экспорт JSON', 'exportBackup', '', 'data-value="' + i + '"') +
          '</div></div>',
      )
      .join('') || note('Снимков пока нет.'),
    null,
  );
}
function restoreForm(data, imported) {
  const checked = decode(structuredClone(data)),
    count = Object.keys(checked.months).length;
  sheet(
    imported ? 'Импорт резервной копии' : 'Восстановить снимок?',
    note('Текущие данные будут заменены. Перед заменой сохранится отдельная копия.') +
      detail('Месяцев в копии', count) +
      detail('Операций', checked.journal.length),
    'Восстановить',
    async () => {
      await persist(checked, imported ? 'Перед импортом' : 'Перед восстановлением');
      toast('Данные восстановлены');
    },
  );
}
function navTo(n) {
  tab = n;
  render();
  window.scrollTo(0, 0);
}
async function act(action, b) {
  switch (action) {
    case 'prev':
      goMonth(shiftMonth(month, -1));
      return;
    case 'next':
      goMonth(shiftMonth(month, 1));
      return;
    case 'dismiss':
      dismiss();
      return;
    case 'sale':
      openSale(homeDate());
      return;
    case 'daySale':
      openSale(selected);
      return;
    case 'openDay': {
      const date = selected,
        old = unfinished(date);
      if (old) {
        openSale(date);
        return;
      }
      const trial = structuredClone(model()),
        day = start(trial, date, { month, extra: true });
      sheet(
        'Открыть смену?',
        detail('Дата', dateText(date)) +
          detail('План смены', money(day.target)) +
          (trial.count > model().count
            ? note('Будет добавлена дополнительная рабочая смена.')
            : ''),
        'Открыть смену',
        () =>
          commit(
            { type: 'Открытие смены', date, previous: null, value: day.target },
            (m) => start(m, date, { month, extra: true }),
            'Смена открыта',
          ),
      );
      return;
    }
    case 'close':
      closeShift(homeDate());
      return;
    case 'dayClose':
      closeShift(selected);
      return;
    case 'closeOpen':
    case 'editOpen': {
      const date = b.dataset.value;
      dismiss();
      goMonth(date.slice(0, 7));
      selected = date;
      if (action === 'closeOpen') closeShift(date);
      else openSale(date, true);
      return;
    }
    case 'plan':
      planForm();
      return;
    case 'schedule':
      scheduleForm();
      return;
    case 'countUp':
    case 'countDown':
      $('count').value = group(Math.max(0, amountAt('count') + (action === 'countUp' ? 1 : -1)));
      schedulePreview();
      return;
    case 'carry': {
      const t = carry();
      if (!t) return;
      return commit(
        { type: 'Перенос шаблона графика', snapshot: true },
        (m) => applyTemplate(m, month, t),
        'График перенесён',
        'Перед изменением графика',
      );
    }
    case 'mark':
    case 'move':
      moveOrMark(action === 'move');
      return;
    case 'batch':
      batchForm();
      return;
    case 'batchBack':
      batchPage();
      return;
    case 'batchAdd': {
      readBatch();
      const date = $('batch-date').value,
        day = currentDay(date);
      batchRows.push({ date, sales: day?.sales || 0, returns: day?.returns || 0 });
      batchPage();
      return;
    }
    case 'batchRemove':
      readBatch();
      batchRows.splice(Number(b.dataset.value), 1);
      batchPage();
      return;
    case 'chartMode':
      chart.cumulative = b.dataset.value === '1';
      render();
      return;
    case 'chartPrev':
    case 'chartNext': {
      const last = Math.max(0, Math.ceil(calc(model()).closed / 7) - 1);
      chart.page = Math.min(
        last,
        Math.max(0, (chart.page ?? last) + (action === 'chartPrev' ? -1 : 1)),
      );
      render();
      return;
    }
    case 'journal':
      showJournal();
      return;
    case 'undoToast':
    case 'undoJournal':
      return cancelGroup(action === 'undoToast' ? undoGroup : b.dataset.value);
    case 'backups':
      return showBackups();
    case 'restore':
      restoreForm(backupRows[Number(b.dataset.value)].data, false);
      return;
    case 'exportBackup':
      download(
        'autoparts-snapshot.json',
        await exportCopy(backupRows[Number(b.dataset.value)].data),
      );
      return;
    case 'export':
      download('autoparts-' + today() + '.json', await exportCopy(db));
      return;
    case 'csv': {
      const rows = model()
        .days.filter((d) => d.status === 'closed')
        .sort((a, b) => a.date.localeCompare(b.date));
      download(
        month + '.csv',
        '\ufeffДата;План;Продажи;Возвраты;Итого\r\n' +
          rows.map((d) => [d.date, d.target, d.sales, d.returns, net(d)].join(';')).join('\r\n'),
        'text/csv;charset=utf-8',
      );
      return;
    }
    case 'import':
      $('file').click();
      return;
    case 'exportLegacy':
      download('autoparts-original.json', localStorage.getItem(LEGACY) ?? 'null');
      return;
  }
}
async function run(fn) {
  if (busy) return;
  busy = true;
  try {
    await fn();
  } catch (err) {
    error(err);
  } finally {
    busy = false;
  }
}
document.addEventListener('click', (e) => {
  const b = e.target.closest('button,[data-bar]');
  if (!b || busy) return;
  if (b.hasAttribute('data-tab')) {
    navTo(Number(b.dataset.tab));
    return;
  }
  if (b.dataset.date) {
    selected = b.dataset.date;
    render();
    return;
  }
  if (b.dataset.bar) {
    chart.bar = b.dataset.bar;
    render();
    return;
  }
  if (b.dataset.act) run(() => act(b.dataset.act, b));
});
document.addEventListener('keydown', (e) => {
  if (e.target.matches('[data-bar]') && ['Enter', ' '].includes(e.key)) {
    e.preventDefault();
    chart.bar = e.target.dataset.bar;
    render();
  }
});
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (submit) run(submit);
});
$('sheet').addEventListener('cancel', (e) => {
  e.preventDefault();
  if (!busy) dismiss();
});
$('month').onchange = (e) => goMonth(e.target.value);
function formatInput(el) {
  const raw = el.value,
    end = el.selectionStart ?? raw.length,
    before = raw.slice(0, end).replace(/\D/g, '');
  const clean = raw.replace(/\D/g, ''),
    trimmed = clean.replace(/^0+(?=\d)/, '');
  const pos = Math.max(0, before.length - (clean.length - trimmed.length));
  el.value = group(trimmed);
  let caret = 0,
    count = 0;
  while (caret < el.value.length && count < pos) if (/\d/.test(el.value[caret++])) count++;
  el.setSelectionRange(caret, caret);
}
document.addEventListener('beforeinput', (e) => {
  const el = e.target;
  if (!el.matches('[data-num]')) return;
  if (e.inputType === 'insertText' && /\D/.test(e.data || '')) {
    e.preventDefault();
    return;
  }
  const a = el.selectionStart,
    b = el.selectionEnd;
  if (a !== b) return;
  if (e.inputType === 'deleteContentBackward' && el.value[a - 1] === ' ')
    el.setSelectionRange(Math.max(0, a - 2), a);
  if (e.inputType === 'deleteContentForward' && el.value[a] === ' ') el.setSelectionRange(a, a + 2);
  if (e.inputType === 'insertText' && el.value === '0') el.select();
});
document.addEventListener('paste', (e) => {
  const el = e.target;
  if (!el.matches('[data-num]')) return;
  e.preventDefault();
  try {
    const digits = String(parseAmount(e.clipboardData.getData('text')));
    if (el.value === '0') el.select();
    el.setRangeText(digits, el.selectionStart, el.selectionEnd, 'end');
    el.dispatchEvent(new Event('input', { bubbles: true }));
  } catch (err) {
    error(err);
  }
});
document.addEventListener('input', (e) => {
  if (e.target.matches('[data-num]')) formatInput(e.target);
  if (e.target.id === 'amount') previewSale();
  if (e.target.id === 'count') schedulePreview();
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.id === 'sale-mode') {
    sale.mode = el.value;
    const day = currentDay(sale.date);
    $('amount').value = group(
      (sale.mode === 'replace' ? day?.sales : sale.mode === 'setReturns' ? day?.returns : 0) || '',
    );
    $('amount').focus();
    $('amount').select();
    previewSale();
  } else if (el.id === 'schedule-mode' || el.id === 'template') {
    if ($('count')) scheduleDraft.count = amountAt('count');
    if ($('anchor')) {
      scheduleDraft.anchor = $('anchor').value;
      scheduleDraft.phase = Number($('phase').value);
    }
    if (el.id === 'schedule-mode') scheduleDraft.mode = el.value;
    else {
      scheduleDraft.kind = el.value;
      scheduleDraft.phase = 0;
      scheduleDraft.weekdays = el.value === '6/1' ? [1, 2, 3, 4, 5, 6] : [1, 2, 3, 4, 5];
    }
    scheduleFields();
  } else if (el.id === 'anchor' || el.id === 'phase' || el.hasAttribute('data-week'))
    schedulePreview();
  else if (el.id === 'theme')
    run(async () => {
      const draft = structuredClone(db);
      draft.theme = el.value;
      await persist(draft);
    });
  else if (el.id === 'period')
    run(() =>
      commit(
        { type: 'Изменение периода прогноза' },
        (m) => {
          m.period = Number(el.value);
        },
        'Период сохранён',
      ),
    );
  else if (el.id === 'file')
    run(async () => {
      const file = el.files[0];
      el.value = '';
      if (!file) return;
      const imported = await importCopy(await file.text());
      restoreForm(imported, true);
    });
});
window.visualViewport?.addEventListener('resize', viewport);
window.visualViewport?.addEventListener('scroll', viewport);
matchMedia('(prefers-color-scheme: dark)').addEventListener('change', theme);
document.addEventListener('visibilitychange', async () => {
  if (document.hidden || !db || busy) return;
  if (!$('sheet').open) {
    try {
      db = (await repository.read()) || db;
      if (lastDay !== today() && month === lastDay.slice(0, 7)) goMonth(today().slice(0, 7));
      lastDay = today();
      render();
    } catch (err) {
      error(err);
    }
  }
});
try {
  repository = await connect();
  db = await repository.load();
  render();
} catch (err) {
  $('app').innerHTML =
    '<section class="card"><h2>Не удалось открыть данные</h2>' +
    note(esc(err.message)) +
    btn('Экспорт исходных данных v1', 'exportLegacy') +
    (repository ? btn('Резервные снимки', 'backups') + btn('Импорт JSON', 'import') : '') +
    '</section>';
}
if ('serviceWorker' in navigator)
  navigator.serviceWorker
    .register('./sw.js', { updateViaCache: 'none' })
    .catch(() => toast('Не удалось подготовить офлайн-режим'));
