import {
  calc,
  closedDays,
  net,
  worked,
  dayStats,
  dates,
  chartRows,
  forecastError,
  forecastAccuracy,
  PERIODS,
  group,
} from './engine.js';
export const esc = (x) =>
  String(x ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
const fmt = new Intl.NumberFormat('ru-RU', { maximumFractionDigits: 0 });
export const money = (n) => (n == null ? '—' : fmt.format(n) + ' ₸');
export const pct = (n) =>
  n == null ? '—' : n.toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + '%';
export const dateText = (date, options = { day: 'numeric', month: 'long' }) =>
  new Intl.DateTimeFormat('ru-RU', { ...options, timeZone: 'UTC' }).format(
    new Date(date + 'T12:00:00Z'),
  );
export const moment = (at) =>
  new Date(at).toLocaleString('ru-RU', { dateStyle: 'short', timeStyle: 'short' });
export const tabs = ['Главная', 'График', 'Аналитика', 'Настройки'];
const icons = [
  '<path d="m3 10 9-7 9 7v10h-6v-6H9v6H3z"/>',
  '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M7 3v5m10-5v5M3 11h18"/>',
  '<path d="M4 20h17M6 16v-5m6 5V5m6 11V9"/>',
  '<path d="M3 6h7m4 0h7M3 12h12m4 0h2M3 18h3m4 0h11"/><circle cx="12" cy="6" r="2"/><circle cx="17" cy="12" r="2"/><circle cx="8" cy="18" r="2"/>',
];
export const navigation = (active) =>
  tabs
    .map(
      (t, i) =>
        `<button data-tab="${i}" ${active === i ? 'aria-current="page"' : ''}><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${icons[i]}</svg>${t}</button>`,
    )
    .join('');
export const btn = (text, act, cls = '', attrs = '') =>
  `<button type="button" data-act="${act}" class="${cls}" ${attrs}>${text}</button>`;
export const card = (title, body) => `<section class="card"><h2>${title}</h2>${body}</section>`;
export const metric = (label, value, tone = '') =>
  `<div class="metric"><small>${label}</small><b class="${tone}">${value}</b></div>`;
export const grid = (...items) => '<div class="grid">' + items.join('') + '</div>';
export const detail = (label, value) =>
  `<div class="detail"><span>${label}</span><b>${value}</b></div>`;
export const note = (text) => `<p class="note">${text}</p>`;
export const field = (label, id, value = '', unit = '₸', major = false) =>
  `<label class="field"><span>${label}</span><span class="amount ${major ? 'major' : ''}"><input id="${id}" data-num type="text" inputmode="numeric" pattern="[0-9]*" autocomplete="off" placeholder="0" value="${value ? group(value) : ''}"><em>${unit}</em></span></label>`;
export const select = (id, label, opts, value) =>
  `<label class="field"><span>${label}</span><select id="${id}">${opts.map(([key, name]) => `<option value="${esc(key)}" ${String(value) === String(key) ? 'selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`;
export const periodLabel = (p) => (p ? 'Последние ' + p : 'Все смены');
export const status = (d) =>
  ({ active: 'Открыта', closed: 'Завершена', off: 'Выходной', planned: 'Запланирована' })[
    d?.status
  ] || 'Не открыта';
const compact = (n) =>
  Math.abs(n) >= 1e6
    ? (n / 1e6).toLocaleString('ru-RU', { maximumFractionDigits: 1 }) + ' млн'
    : Math.abs(n) >= 1000
      ? (n / 1000).toLocaleString('ru-RU', { maximumFractionDigits: 0 }) + ' тыс.'
      : fmt.format(n);
function goal(m, c) {
  if (!m.plan) return 'Месячный план не установлен';
  if (!c.left) return 'Цель достигнута' + (c.eta ? ' · ' + dateText(c.eta) : '');
  if (!c.remaining) return 'Итоговое недовыполнение ' + money(c.left);
  if (c.avg === null) return 'Первый прогноз появится после завершения смены';
  if (c.needed === null || c.needed > c.remaining)
    return 'При текущем темпе цель не будет достигнута до конца месяца';
  return c.eta ? 'Достижение цели · ' + dateText(c.eta) : 'До достижения цели · смен: ' + c.needed;
}
function advice(m, c) {
  if (!m.plan || !c.remaining || !c.left) return '';
  if (c.avg == null) return 'Необходимо ' + money(c.required) + ' за смену.';
  const diff = c.averageDelta;
  if (!diff) return 'Средний результат соответствует необходимому темпу.';
  return diff >= 0
    ? 'Средний результат выше необходимого на ' + money(diff) + ' за смену.'
    : 'Увеличьте средние продажи на ' + money(-diff) + ' за смену.';
}
export function home(m, c, date, carry) {
  const d = m.days.find((x) => x.date === date),
    a = m.days.find((x) => x.status === 'active'),
    s = dayStats(d, c.required);
  const ref =
    a?.target ?? (d?.status === 'closed' ? d.target : closedDays(m).at(-1)?.target) ?? c.initial;
  const delta = c.next - ref;
  const hero = `<section class="card hero"><div class="spread"><small>Чистые продажи за месяц</small><span class="badge">${pct(c.percent)}</span></div><div class="display">${money(c.fact)}</div><small>${m.plan ? 'Месячный план · ' + money(m.plan) : 'Месячный план не установлен'}</small><div class="track" role="meter" aria-label="Выполнение плана" aria-valuenow="${Math.min(100, Math.max(0, c.percent || 0))}" aria-valuemin="0" aria-valuemax="100"><i style="width:${Math.min(100, Math.max(0, c.percent || 0))}%"></i></div><div>${!m.plan ? btn('Установить план', 'plan') : c.over ? 'Сверх плана · ' + money(c.over) : 'До цели · ' + money(c.left)}</div></section>`;
  const shift = `<section class="card"><div class="section-head"><h2>Смена · ${dateText(date)}</h2><span class="badge">${status(d)}</span></div><small>Чистые продажи</small><div class="figure">${money(s.value)}</div>${grid(metric(d && worked(d) ? 'Зафиксированный план' : 'План при открытии', money(s.plan)), metric('Выполнение', pct(s.percent), s.percent === null ? '' : s.percent >= 100 ? 'good' : d?.status === 'closed' ? (s.percent >= 95 ? 'warn' : 'bad') : ''), metric('Возвраты', money(d?.returns || 0)), metric(s.over ? 'Сверх плана' : 'До плана', money(s.over || s.left)))}${btn('Внести продажи', 'sale', 'primary wide')}${d?.status === 'active' ? btn('Завершить смену', 'close', 'link wide') : ''}</section>`;
  const load = card(
    'Следующая смена',
    `<div class="figure">${c.future ? money(c.next) : '—'}</div>` +
      note(
        c.future
          ? (a ? 'При выполнении плана открытой смены. ' : '') +
              (delta === 0
                ? 'Нагрузка без изменений.'
                : (delta < 0 ? '↓ На ' : '↑ На ') +
                  money(Math.abs(delta)) +
                  (delta < 0 ? ' ниже ' : ' выше ') +
                  (a
                    ? 'плана текущей смены'
                    : d?.status === 'closed' || closedDays(m).length
                      ? 'плана завершённой смены'
                      : 'первоначального плана') +
                  ' (' +
                  money(ref) +
                  ').')
          : 'Будущих смен нет.',
      ) +
      (a && c.future ? detail('Если завершить сейчас', money(c.nextActual)) : '') +
      grid(
        metric('Завершено / всего', c.closed + ' / ' + m.count),
        metric('Осталось смен', c.remaining),
      ),
  );
  const forecast = card(
    'Прогноз на месяц',
    '<div class="figure">' +
      money(c.forecast) +
      '</div>' +
      note(
        c.forecast === null
          ? 'Пока недостаточно данных'
          : m.plan
            ? pct(c.forecastPercent) + ' месячного плана'
            : 'Месячный план не установлен',
      ) +
      (m.plan && c.forecast !== null
        ? detail(
            c.forecast >= m.plan ? 'Ожидаемое перевыполнение' : 'Ожидаемое недовыполнение',
            money(Math.abs(c.forecastDelta)),
          )
        : '') +
      (c.sample > 0 && (c.sample < 3 || c.sample < m.period)
        ? note('Предварительная оценка. Завершённых смен в выборке: ' + c.sample + '.')
        : '') +
      note(goal(m, c)) +
      (advice(m, c) ? note(advice(m, c)) : ''),
  );
  return (
    hero +
    (carry
      ? card(
          'График нового месяца',
          note('Перенести шаблон ' + esc(carry.kind) + ' с сохранением цикла?') +
            btn('Перенести график', 'carry', 'link'),
        )
      : '') +
    shift +
    '<div class="columns">' +
    load +
    forecast +
    '</div>'
  );
}
export function calendar(m, month, selected, today) {
  const offset = (new Date(month + '-01T12:00Z').getUTCDay() + 6) % 7,
    d = m.days.find((x) => x.date === selected);
  const cells = dates(month)
    .map((date) => {
      const day = m.days.find((x) => x.date === date),
        closed = day?.status === 'closed',
        className =
          closed && day.target ? (net(day) >= day.target ? 'good' : 'bad') : day?.status || '';
      const marker = closed
        ? day.target
          ? net(day) >= day.target
            ? '✓'
            : '↓'
          : '✓'
        : day?.status === 'active'
          ? '●'
          : day?.status === 'planned'
            ? 'Р'
            : day?.status === 'off'
              ? 'В'
              : '·';
      return `<button class="cell ${className} ${date === selected ? 'selected' : ''} ${today === date ? 'today' : ''}" data-date="${date}" aria-label="${date} · ${status(day)}" aria-pressed="${date === selected}"><b>${Number(date.slice(-2))}</b><small>${marker} ${day && worked(day) ? compact(net(day)) : ''}</small></button>`;
    })
    .join('');
  const dayActions =
    btn('Внести продажи', 'daySale', 'primary') +
    (d?.status === 'active' ? btn('Завершить', 'dayClose') : '') +
    (d && worked(d)
      ? ''
      : (selected >= today ? btn('Открыть смену', 'openDay') : '') +
        btn(d?.status === 'planned' ? 'Сделать выходным' : 'Сделать рабочим', 'mark') +
        (d?.status === 'planned' && selected >= today ? btn('Перенести', 'move') : ''));
  return (
    card(
      'Рабочий график',
      '<div class="spread"><span>' +
        (m.mode === 'calendar' ? 'Шаблон ' + esc(m.template.kind) : 'Ручное количество') +
        '</span>' +
        btn('Настроить', 'schedule', 'link') +
        '</div>' +
        grid(metric('Смен в месяце', m.count), metric('Завершено', closedDays(m).length)) +
        '<div class="calendar">' +
        ['Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб', 'Вс'].map((x) => '<small>' + x + '</small>').join('') +
        '<span></span>'.repeat(offset) +
        cells +
        '</div><small>Р рабочая · В выходной · ● открыта · ✓ завершена · ↓ ниже плана</small>',
    ) +
    card(
      dateText(selected),
      detail('Статус', status(d)) +
        (d && worked(d)
          ? grid(
              metric('Чистые продажи', money(net(d))),
              metric('Возвраты', money(d.returns)),
              metric(
                d.source === 'recovered' ? 'Восстановленный план' : 'Зафиксированный план',
                money(d.target),
              ),
              metric('Продажи до возвратов', money(d.sales)),
            )
          : '') +
        '<div class="actions">' +
        dayActions +
        '</div>',
    ) +
    btn('Внести пропущенные дни', 'batch', 'wide')
  );
}
export function analytics(m, c, db, month, ui, today) {
  const rows = chartRows(m, ui.cumulative),
    pageMax = Math.max(0, Math.ceil(rows.length / 7) - 1);
  const page = Math.min(ui.page ?? pageMax, pageMax),
    part = rows.slice(page * 7, (page + 1) * 7);
  const current = part.find((r) => r.date === ui.bar) || part.at(-1);
  const top = Math.max(0, ...part.flatMap((r) => [r.fact, r.plan])),
    bottom = Math.min(0, ...part.map((r) => r.fact));
  const y = (n) => 12 + (106 * (top - n)) / (top - bottom || 1),
    zero = y(0);
  const width = 320 / Math.max(1, part.length);
  const bars = part
    .map((r, i) => {
      const x = i * width,
        w = Math.min(17, width * 0.32),
        mid = x + width / 2;
      const bar = (v, left, cls) =>
        `<rect class="${cls}" x="${left}" y="${Math.min(y(v), zero)}" width="${w}" height="${Math.max(1, Math.abs(y(v) - zero))}" rx="2"/>`;
      return `<g tabindex="0" role="button" aria-label="${r.date}, план ${money(r.plan)}, факт ${money(r.fact)}" data-bar="${r.date}"><rect x="${x + 1}" y="0" width="${width - 2}" height="140" rx="6" class="${current.date === r.date ? 'selected' : ''}" fill="transparent"/>${bar(r.plan, mid - w - 1, 'plan')}${bar(r.fact, mid + 1, 'fact')}<text x="${mid}" y="134" text-anchor="middle">${Number(r.date.slice(-2))}</text></g>`;
    })
    .join('');
  const graph = card(
    'План и факт',
    '<div class="seg">' +
      ['По сменам', 'Накопительно']
        .map((x, i) =>
          btn(
            x,
            'chartMode',
            '',
            'aria-pressed="' + (!!i === ui.cumulative) + '" data-value="' + i + '"',
          ),
        )
        .join('') +
      '</div>' +
      (current
        ? '<div class="legend"><span><i class="plan"></i> План</span><span><i></i> Чистые продажи</span></div><svg class="chart" viewBox="0 0 320 142"><line x1="0" x2="320" y1="' +
          zero +
          '" y2="' +
          zero +
          '"/>' +
          bars +
          '</svg>' +
          detail(dateText(current.date), pct(current.percent)) +
          grid(
            metric('План', money(current.plan)),
            metric('Факт', money(current.fact)),
            metric('Отклонение', money(current.delta)),
            metric('План смены', current.source === 'recovered' ? 'Восстановлен' : 'Зафиксирован'),
          ) +
          (pageMax
            ? '<div class="spread">' +
              btn('‹ Раньше', 'chartPrev', '', page === 0 ? 'disabled' : '') +
              btn('Позже ›', 'chartNext', '', page === pageMax ? 'disabled' : '') +
              '</div>'
            : '')
        : note('График появится после завершения первой смены')) +
      note('Будущие смены: ' + c.future + ' · план на смену ' + money(c.next)),
  );
  const values = closedDays(m).map(net);
  const analysis = card(
    'Темп продаж',
    select(
      'period',
      'Период прогноза',
      PERIODS.map((p) => [p, periodLabel(p)]),
      m.period,
    ) +
      grid(
        metric('Среднее за период', money(c.avg)),
        metric('Необходимо за смену', money(c.required)),
        metric('Разница', money(c.averageDelta)),
        metric('Первоначальный план', money(c.initial)),
      ) +
      detail(
        c.pace >= 0 ? 'Опережение графика' : 'Отставание от графика',
        money(Math.abs(c.pace)),
      ) +
      note(
        'По завершённым сменам. ' +
          (c.trend || 'Недостаточно данных для оценки динамики') +
          '. В выборке: ' +
          c.sample +
          '.',
      ) +
      (m.period > c.sample ? note('Выбранный период заполнен частично.') : '') +
      detail(
        'Лучшая / худшая',
        values.length ? money(Math.max(...values)) + ' / ' + money(Math.min(...values)) : '—',
      ) +
      detail('Выполнили дневной план', c.achieved + ' / ' + c.closed),
  );
  const undone = new Set(db.journal.filter((j) => j.status === 'undone').map((j) => j.group));
  const history = db.forecasts.filter((f) => f.month === month),
    finished = month < today.slice(0, 7) || (!!m.count && !c.remaining);
  const stats = PERIODS.map((p) => {
    const fs = history.filter((f) => f.period === p && f.forecast !== null && !undone.has(f.group));
    const accuracy = forecastAccuracy(fs, c.fact);
    return accuracy
      ? detail(periodLabel(p), money(accuracy.absolute) + ' · ' + pct(accuracy.relative))
      : '';
  }).join('');
  const log = history
    .filter((f) => f.selected)
    .slice()
    .reverse()
    .map((f) => {
      const error = finished && f.forecast !== null ? forecastError(f.forecast, c.fact) : null;
      return (
        '<details class="list-item"><summary>' +
        moment(f.at) +
        ' · ' +
        money(f.forecast) +
        '</summary>' +
        note(
          periodLabel(f.period) +
            ' · метод ' +
            esc(f.method) +
            (undone.has(f.group) ? ' · действие отменено' : ''),
        ) +
        detail('Факт / план', money(f.fact) + ' / ' + money(f.plan)) +
        detail('Оставалось смен', f.remaining) +
        detail('Дата цели', f.eta ? dateText(f.eta) : '—') +
        (error ? detail('Ошибка', money(error.absolute) + ' · ' + pct(error.relative)) : '') +
        '</details>'
      );
    })
    .join('');
  return (
    graph +
    analysis +
    card(
      'История прогнозов',
      (finished && stats ? '<h3>Средняя абсолютная ошибка по периодам</h3>' + stats : '') +
        (log ||
          note('Здесь появятся снимки после завершения смены и изменений плана или графика.')),
    ) +
    card(
      'Отчётные месяцы',
      Object.keys(db.months)
        .sort()
        .reverse()
        .map((k) => detail(k, money(calc(db.months[k]).fact)))
        .join('') || '—',
    )
  );
}
export function settings(db, m) {
  return (
    card(
      'План и график',
      detail('Месячный план', money(m.plan)) +
        detail('Рабочие смены', m.count) +
        '<div class="actions">' +
        btn('Изменить план', 'plan') +
        btn('Настроить график', 'schedule') +
        '</div>',
    ) +
    card(
      'Оформление',
      select(
        'theme',
        'Тема приложения',
        [
          ['system', 'Системная'],
          ['light', 'Светлая'],
          ['dark', 'Тёмная'],
        ],
        db.theme,
      ),
    ) +
    card(
      'Данные',
      btn('Журнал операций', 'journal', 'wide') +
        '<div class="actions">' +
        btn('Резервные снимки', 'backups') +
        btn('Экспорт JSON', 'export') +
        btn('Импорт JSON', 'import') +
        btn('Экспорт CSV', 'csv') +
        '</div>' +
        note(
          'Локальные копии хранятся на этом устройстве. Экспортируйте JSON, чтобы сохранить данные при очистке сайта или переносе на другой iPhone.',
        ),
    ) +
    note('AutoParts Sales Assistant · v1.1.0')
  );
}
