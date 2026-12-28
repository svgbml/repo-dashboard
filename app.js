'use strict';
/* global TEXT, series, sum, totalDownloads, firstDay, failing, shift, decrypt */
const $ = id => document.getElementById(id);
const saved = key => { try { return localStorage.getItem(key); } catch { return null; } };
let lang = saved('repo-dashboard-lang') || (navigator.language.startsWith('nl') ? 'nl' : 'en');
let history_, metric = 'views', chosen = '', sort = ['views', -1];
const t = k => TEXT[lang][k];
const num = n => n.toLocaleString(lang);
const date = (d, long) => new Date(d).toLocaleDateString(lang, { day: 'numeric', month: 'short', ...(long && { year: 'numeric' }), ...(d.length === 10 && { timeZone: 'UTC' }) });

// Everything from GitHub goes in as text, never as HTML.
function el(tag, props = {}, ...kids) {
  const node = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in node) node[k] = v; else node.setAttribute(k, v);
  node.append(...kids.filter(k => k != null));
  return node;
}
const link = (href, text) => (/^https?:\/\//.test(href || '') ? el('a', { href, target: '_blank', rel: 'noopener' }, text) : document.createTextNode(text));
const svg = (tag, attrs, text) => { const n = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const k in attrs) n.setAttribute(k, attrs[k]); if (text != null) n.textContent = text; return n; };

const today = () => history_.updated.slice(0, 10);
const days = () => +$('period').value;
const repos = () => Object.entries(history_.repos).map(([id, r]) => ({ id, ...r })).filter(r => $('show').value === 'all' || r.private === ($('show').value === 'private'));
const scope = () => repos().filter(r => !chosen || r.id === chosen);

function combined(list, m, n) {
  const parts = list.map(r => series(r, m, today(), n));
  return Array.from({ length: n }, (_, i) => ({ day: shift(today(), i - n + 1),
    value: parts.reduce((s, p) => (p[i].value == null ? s : (s || 0) + p[i].value), null) }));
}

function why(c) { return c.notStarted ? t('notStarted') : t('result')[c.result] || c.result; }

function draw() {
  document.documentElement.lang = lang;
  for (const n of document.querySelectorAll('[data-t]')) n.textContent = t(n.dataset.t);
  $('lang').textContent = t('other');
  feedback($('feedback'), { id: 'repo-dashboard', version: '', lang, heading: 'h2' });
  if (!history_) return;
  for (const o of $('period').options) o.textContent = t(`d${o.value}`);
  for (const o of $('show').options) o.textContent = t(`s_${o.value}`);
  const names = repos().sort((a, b) => a.name.localeCompare(b.name));
  if (!names.some(r => r.id === chosen)) chosen = '';
  $('repo').replaceChildren(el('option', { value: '' }, t('all')), ...names.map(r => el('option', { value: r.id }, r.name)));
  $('repo').value = chosen;
  $('updated').textContent = t('updated')(new Date(history_.updated).toLocaleString(lang, { dateStyle: 'long', timeStyle: 'short' }));
  const age = Math.floor((Date.now() - Date.parse(history_.updated)) / 864e5);
  $('old').hidden = age < 2; $('old').textContent = t('old')(age);
  drawFails(); drawMetrics(); drawChart(); drawDetail(); drawTable();
}

function drawFails() {
  const list = repos().flatMap(r => failing(r).map(c => [r, c])).sort((a, b) => (a[1].date < b[1].date ? 1 : -1));
  $('fails').hidden = !list.length; $('ok').hidden = !!list.length;
  $('ok').textContent = t('ok'); $('failTitle').textContent = t('failTitle')(list.length);
  $('failList').replaceChildren(...list.map(([r, c]) => el('li', {}, el('strong', {}, r.name), link(c.url, c.name), el('span', { className: 'dim' }, `${why(c)}, ${date(c.date)}`))));
}

function drawMetrics() {
  const list = scope();
  const note = { views: t('visitors')(num(list.reduce((s, r) => s + (r.visitors14 || 0), 0))), clones: t('clonesNote'), downloads: t('downTotal')(num(list.reduce((s, r) => s + totalDownloads(r), 0))) };
  $('metrics').replaceChildren(...['views', 'clones', 'downloads'].map(m => {
    const b = el('button', { type: 'button', onclick: () => { metric = m; sort = [m, -1]; draw(); $('metrics').querySelector('[aria-pressed=true]').focus(); } },
      el('span', {}, t(m)), el('span', { className: 'big' }, num(sum(combined(list, m, days())))), el('small', {}, note[m]));
    b.setAttribute('aria-pressed', m === metric);
    return b;
  }));
}

function niceMax(v) { const p = 10 ** Math.floor(Math.log10(Math.max(v, 1))); return Math.max(4, [1, 2, 4, 5, 10].map(k => k * p).find(k => k >= v)); }

function drawChart() {
  let rows = combined(scope(), metric, days());
  const weekly = rows.length > 90;
  if (weekly) {
    const weeks = [];
    for (let end = rows.length; end > 0; end -= 7) {
      const part = rows.slice(Math.max(0, end - 7), end);
      weeks.unshift({ day: part[0].day, value: part.every(r => r.value == null) ? null : sum(part) });
    }
    rows = weeks;
  }
  const name = chosen ? history_.repos[chosen].name : t('all');
  $('chartTitle').textContent = `${t(weekly ? 'perWeek' : 'perDay')(t(metric))}: ${name}`;
  const first = firstDay(scope(), metric);
  $('chartNote').textContent = first && first > rows[0].day ? t('since')(date(first, true)) : '';
  $('dayHead').replaceChildren(el('th', { scope: 'col' }, t(weekly ? 'week' : 'day')), el('th', { scope: 'col' }, t(metric)));
  $('dayRows').replaceChildren(...rows.filter(r => r.value != null).reverse().map(r => el('tr', {}, el('td', {}, date(r.day, true)), el('td', {}, num(r.value)))));

  const box = $('plot'), W = Math.max(280, box.clientWidth), H = 240, top = 12, bottom = 26;
  const max = niceMax(Math.max(0, ...rows.map(r => r.value || 0))), left = num(max).length * 7 + 14, w = (W - left) / rows.length;
  const y = v => H - bottom - (v / max) * (H - bottom - top);
  const s = svg('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `${$('chartTitle').textContent}. ${num(sum(rows))}.` });
  for (const v of [0, max / 2, max]) s.append(svg('line', { x1: left, x2: W, y1: y(v), y2: y(v) }), svg('text', { x: left - 8, y: y(v) + 4, 'text-anchor': 'end' }, num(v)));
  const every = Math.ceil(64 / w), bar = Math.min(24, Math.max(1, w - 2));
  const tip = el('div', { id: 'tip', hidden: true });
  rows.forEach((r, i) => {
    const x = left + i * w, h = r.value ? Math.max(2, y(0) - y(r.value)) : 0, round = Math.min(4, bar / 2, h);
    if (h) {
      const a = x + (w - bar) / 2, b = a + bar, c = y(0) - h;
      s.append(svg('path', { d: `M${a} ${y(0)}V${c + round}Q${a} ${c} ${a + round} ${c}H${b - round}Q${b} ${c} ${b} ${c + round}V${y(0)}Z`, style: 'fill:var(--data)' }));
    }
    if ((rows.length - 1 - i) % every === 0 && x + w / 2 > left + 18) s.append(svg('text', { x: Math.min(x + w / 2, W - 20), y: H - 6, 'text-anchor': 'middle' }, date(r.day)));
    const hit = svg('rect', { class: 'hit', x, y: 0, width: w, height: H - bottom });
    hit.onpointerenter = () => {
      tip.textContent = `${date(r.day)}: ${r.value == null ? '–' : num(r.value)}`; tip.hidden = false;
      tip.style.left = `${Math.max(0, Math.min(x + w / 2 - tip.offsetWidth / 2, W - tip.offsetWidth))}px`;
    };
    s.append(hit);
  });
  s.onpointerleave = () => { tip.hidden = true; };
  box.replaceChildren(s, tip);
  if (rows.every(r => r.value == null)) box.append(el('p', { id: 'empty' }, metric === 'downloads' && first ? t('downSoon')(date(first, true)) : t('none')));
}

function drawDetail() {
  const r = history_.repos[chosen];
  $('detail').hidden = !r;
  if (!r) return;
  const ul = items => el('ul', { className: 'plain' }, ...items.map(i => el('li', {}, ...i)));
  $('detail').replaceChildren(
    el('div', {}, el('h3', {}, r.name), r.about ? el('p', {}, r.about) : null, el('p', {}, link(r.url, t('openRepo')), ...(r.site ? [' · ', link(r.site, t('site'))] : []))),
    el('div', {}, el('h3', {}, t('release')), r.release ? el('p', {}, link(r.release.url, r.release.tag), `, ${date(r.release.date, true)}, ${t('relDown')(num(r.release.downloads))}`) : el('p', { className: 'dim' }, t('noRelease'))),
    el('div', {}, el('h3', {}, t('checks')), r.checks?.length ? ul(r.checks.map(c => [el('span', { className: c.ok ? 'good' : 'bad' }, c.ok ? '✓ ' : '✕ '), link(c.url, c.name), ` ${why(c)}, ${date(c.date)}`])) : el('p', { className: 'dim' }, t('noChecks'))),
    el('div', {}, el('h3', {}, t('referrers')), r.referrers?.length ? ul(r.referrers.map(([n, c]) => [`${n}: ${num(c)}`])) : el('p', { className: 'dim' }, t('noReferrers'))),
    ...(r.errors.length ? [el('div', {}, el('h3', {}, t('partErr')), el('p', { className: 'bad' }, r.errors.join('; ')))] : []));
}

const COLUMNS = {
  repo: r => r.name.toLowerCase(), checks: r => failing(r).length, views: r => sum(series(r, 'views', today(), days())), clones: r => sum(series(r, 'clones', today(), days())),
  downloads: r => totalDownloads(r), stars: r => r.stars, release: r => r.release?.date || '', pushed: r => r.pushed || '',
};
function drawTable() {
  const [key, dir] = sort, value = COLUMNS[key];
  $('head').replaceChildren(...Object.keys(COLUMNS).map(k => {
    const th = el('th', { scope: 'col' }, el('button', { type: 'button', onclick: () => { sort = [k, k === key ? -dir : k === 'repo' ? 1 : -1]; drawTable(); $('head').children[Object.keys(COLUMNS).indexOf(k)].firstChild.focus(); } }, t(k) + (k === key ? (dir < 0 ? ' ↓' : ' ↑') : '')));
    if (k === key) th.setAttribute('aria-sort', dir < 0 ? 'descending' : 'ascending');
    return th;
  }));
  const list = repos().sort((a, b) => { const x = value(a), y = value(b); return (x < y ? -dir : x > y ? dir : a.name.localeCompare(b.name)); });
  $('rows').replaceChildren(...list.map(r => {
    const bad = failing(r).length;
    const row = el('tr', {}, el('td', {}, el('button', { type: 'button', onclick: () => { chosen = chosen === r.id ? '' : r.id; draw(); $('chartTitle').scrollIntoView({ block: 'center' }); } }, r.name),
      ...['private', 'archived', 'gone'].filter(k => r[k]).map(k => el('span', { className: 'tag' }, t(k === 'private' ? 'priv' : k)))),
    el('td', { className: bad ? 'bad' : r.checks?.length ? 'good' : 'dim' }, bad ? t('failedN')(bad) : r.checks?.length ? t('okShort') : '–'),
    ...['views', 'clones', 'downloads', 'stars'].map(k => el('td', {}, num(COLUMNS[k](r)))),
    el('td', {}, r.release ? link(r.release.url, r.release.tag) : '–'), el('td', {}, r.pushed ? date(r.pushed) : '–'));
    row.setAttribute('aria-selected', r.id === chosen);
    return row;
  }));
}

function start(json) { history_ = json; $('lock').hidden = true; $('main').hidden = false; draw(); }
function fail() { $('broken').hidden = false; $('broken').textContent = t('noData'); }

$('lang').onclick = () => { lang = lang === 'nl' ? 'en' : 'nl'; try { localStorage.setItem('repo-dashboard-lang', lang); } catch { /* private window */ } draw(); };
$('period').onchange = $('show').onchange = draw;
$('repo').onchange = () => { chosen = $('repo').value; draw(); };
let width = 0;
new ResizeObserver(() => { if (history_ && $('plot').clientWidth !== width) { width = $('plot').clientWidth; drawChart(); } }).observe($('plot'));

draw();
(async () => {
  if ($('data').textContent.trim()) return start(JSON.parse($('data').textContent));
  const got = name => fetch(`data/${name}`, { cache: 'no-cache' }).then(r => (r.ok ? r : null), () => null);
  const secret = await got('history.enc');
  if (!secret) { const plain = await got('history.json'); return plain ? start(await plain.json()) : fail(); }
  const bytes = new Uint8Array(await secret.arrayBuffer());
  $('lock').hidden = false; $('password').focus();
  $('lock').onsubmit = async e => {
    e.preventDefault(); $('lockError').textContent = t('busy');
    let text;
    try { text = await decrypt(bytes, $('password').value); } catch { $('lockError').textContent = t('wrong'); $('password').select(); return; }
    start(JSON.parse(text));
  };
})();
