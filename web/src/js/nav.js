// Навигация: hash-маршрут, список каталога, крошки, дерево, фильтр, пагинация
import { E, icon, kb, fdate, join, say, silence, esc, TRACK_DOWNLOAD } from './util.js';
import { t, msg, lang } from './i18n.js';
import * as api from './api.js';

let cur;              // подтверждённый сервером каталог {path, writable, entries, next}
let gen = 0;          // поколение запросов навигации
let pend = false;     // переход запрошен, но ещё не подтверждён ответом
const roots = new Map(); // верхние каталоги отдельно для каждого диска
let drives;
let shownPath;
let navNotice;
const announce = format => { navNotice = format; say(format); };
const rootName = () => drives == null ? t('root') : t('drives');
const base = p => p[2] === ':' ? p.slice(0, 3) : '/';
const title = p => p === '/' ? rootName() : p.split('/').pop();
let moreErr = false;
let listErr;
let retried = false;
const selected = new Set();
const dirty = new Set(); // каталоги, изменённые удачными PUT

export const curDir = () => cur;
// Отправка возможна только в подтверждённый записываемый каталог
export const uploadTarget = () => cur && cur.writable && !pend && !api.navPending() ? cur.path : null;
export const noteDirty = p => dirty.add(p);

// Смена языка обновляет текущий экран, включая ожидание и ошибки.
export const relocalize = () => {
  if (cur) {
    E.c.innerHTML = crumbs(cur.path);
    heading();
    rows();
  } else paintEmpty();
  gate();
};

// Обновить изменённый список, затем дочитать страницы в свободном канале.
export const drain = () => {
  if (cur && dirty.delete(cur.path)) { api.requestNav({ path: cur.path, gen }); return 1; }
  dirty.clear();
  if (cur?.next && !moreErr && !listErr) { api.requestNav({ more: 1, gen }); return 1; }
  return 0;
};

export const go = p => { location.hash = '#' + p.split('/').map(encodeURIComponent).join('/'); };
export const refresh = () => route(1);
const loadMore = () => {
  if (cur?.next) {
    moreErr = retried = false;
    heading();
    rows();
    api.requestNav({ more: 1, gen });
  }
};

export const initNav = () => {
  addEventListener('hashchange', () => route(0));
  E.c.onchange = e => go('/' + e.target.value);
  // Единая делегация: крошки, дерево и каталоги таблицы ведут по data-p,
  // «Повторить» — data-r (пустой — обновление, «m» — дочитать страницу)
  document.onclick = e => {
    const b = e.target.closest('[data-p],[data-r]');
    if (b) {
      if (b.dataset.r !== undefined) b.dataset.r === 'm' ? loadMore() : refresh();
      else go(b.dataset.p);
    }
  };
  route(0);
};

// Компонент пути: непустой, без «.», «..», разделителей и управляющих символов
function parseHash() {
  const raw = location.hash.slice(1);
  if (!raw || raw === '/') return '/';
  if (!raw.startsWith('/')) return 0;
  const out = [];
  for (const s of raw.slice(1).split('/')) {
    let d;
    try { d = decodeURIComponent(s); } catch { return 0; }
    if (!d || d === '.' || d === '..' || /[/\\\x00-\x1f\x7f]/.test(d)) return 0;
    out.push(!out.length && /^[c-f]:$/i.test(d) ? d.toUpperCase() : d);
  }
  return '/' + out.join('/');
}

const W = '<tr><td colspan=6 class="'; // общий префикс служебной строки таблицы
const listError = () => t('load.fail', listErr.message);
const retryRow = () => W + 'err">' + esc(listError()) + ' <button data-r>' + t('retry') + '</button>';

function paintEmpty() {
  E.n.textContent = shownPath ? title(shownPath) : t('bad.addr');
  E.tt.textContent = '';
  E.c.innerHTML = shownPath ? crumbs(shownPath) : '';
  E.t.innerHTML = tree(shownPath || '/');
  E.f.placeholder = t('filter.name');
  E.f.setAttribute('aria-label', E.f.placeholder);
  E.b.innerHTML = !shownPath ? W + 'err">' + t('bad.path') + ' <button data-p="/">' + rootName() + '</button>'
    : listErr ? retryRow() : W + '">' + t('loading');
}

// Единственный обработчик маршрута: крошки, папки, Back/Forward, обновление
function route(rf) {
  retried = false;
  const my = ++gen;
  const p = parseHash();
  if (cur?.path !== p) selected.clear();
  if (!p) { // некорректный фрагмент: сообщение и ссылка на корень
    pend = false;
    cur = null;
    shownPath = null;
    silence(navNotice);
    return relocalize();
  }
  if (!rf && (!cur || cur.path !== p)) E.f.value = '';
  const b = api.busy();
  pend = true;
  gate();
  api.requestNav({ path: p, gen: my });
  if (b) announce(msg('open.after'));
}

// Выполняется планировщиком, когда канал свободен
export async function nav(req) {
  if (req.more) return more(req);
  if (req.gen !== gen) return;
  listErr = null;
  pend = true;
  if (cur?.path !== req.path) {
    cur = null;
    shownPath = req.path;
    paintEmpty();
  }
  gate();
  let d;
  try { d = await api.list(req.path); }
  catch (e) {
    if (req.gen !== gen) return;
    pend = false;
    listErr = e;
    if (cur) rows();
    else E.b.innerHTML = retryRow();
    gate();
    announce(() => t('load.fail', e.message));
    return;
  }
  // Применяем только ответ последнего поколения и запрошенного пути
  if (req.gen !== gen) return;
  pend = false;
  moreErr = false;
  drives = d.drives;
  cur = d;
  silence(navNotice);
  dirty.delete(d.path);
  E.c.innerHTML = crumbs(cur.path);
  heading();
  rows();
  gate();
  E.ds.textContent = cur.path;
}
async function more(req) {
  if (req.gen !== gen || !cur || !cur.next) return;
  const { path, next } = cur;
  let d;
  try {
    d = await api.list(path, next);
    if (d.next === next) throw Error();
  } catch (e) {
    if (req.gen !== gen) return;
    if (e.code === 'stale_cursor' && !retried) {
      retried = pend = true;
      gate();
      return nav({ path, gen });
    }
    moreErr = true;
    heading();
    rows();
    announce(msg('more.fail'));
    return;
  }
  if (req.gen !== gen) return;
  cur.entries = cur.entries.concat(d.entries);
  cur.next = d.next;
  silence(navNotice);
  rows();
  heading();
}

function heading() {
  const dirs = cur.entries.filter(e => e.kind === 'dir');
  if (cur.path === base(cur.path)) roots.set(cur.path, dirs.map(e => e.name));
  E.t.innerHTML = tree(cur.path);
  E.n.textContent = title(cur.path);
  const k = dirs.length;
  E.tt.textContent = cur.path === '/' && drives != null ? t('stat.drives', k) : cur.next
    ? t('stat.loading', cur.entries.length) + (moreErr || listErr ? '' : t('stat.more'))
    : t('stat.full', k, cur.entries.length - k);
  const ph = cur.next ? t('filter.loaded') : t('filter.name');
  E.f.placeholder = ph;
  E.f.setAttribute('aria-label', ph);
}

const gate = () => {
  const no = !uploadTarget();
  E.p.disabled = E.d.disabled = E.nd.disabled = no;
  E.pl.textContent = cur && !cur.writable ? t('e.read_only') : t('upload');
  selectionState();
};

const crumbs = p => {
  let h = '<button data-p="/">' + rootName() + '</button>', path = '/';
  const ps = p.split('/').filter(Boolean);
  ps.forEach((s, i) => {
    path = join(path, s);
    h += ' / ' + (i + 1 === ps.length ? '<b>' + esc(s) + '</b>' : '<button data-p="' + esc(path) + '">' + esc(s) + '</button>');
  });
  if (drives) {
    h += '<select aria-label="' + t('drive') + '"><option value="">' + t('drives') + '</option>';
    for (const letter of drives) {
      const disk = esc(letter) + ':';
      h += '<option' + (base(p) === '/' + disk ? ' selected' : '') + '>' + disk + '</option>';
    }
    h += '</select>';
  }
  return h;
};

const tree = p => {
  const mk = (label, q, ch) => {
    const on = q === '/' ? p === '/' : p === q || p.startsWith(q + '/');
    return '<button class="tree' + (ch ? ' child' : '') + (on ? ' active' : '') + '" data-p="' + esc(q) + '">'
      + (ch ? icon('folder') : '') + esc(label) + '</button>';
  };
  const root = base(p);
  let h = mk(title(root), root);
  const tops = roots.get(root) || (p === root ? [] : [p.split('/')[root === '/' ? 1 : 2]]);
  for (const d of tops) h += mk(d, join(root, d), 1);
  return h;
};

const typeLabel = entry => entry.kind === 'dir' ? t('ty.dir')
  : t('ty.' + entry.name.slice(entry.name.lastIndexOf('.') + 1).toUpperCase()) || t('ty.file');

// Сравнение имён по правилам текущего языка; коллатор пересоздаётся при смене
let collator, collatorLang;
const compareText = (a, b) => {
  if (collatorLang !== lang()) {
    collator = new Intl.Collator(lang(), { numeric: true, sensitivity: 'base' });
    collatorLang = lang();
  }
  return collator.compare(a, b);
};
let sortKey = 'name';
let order = 1;
export function sortBy(button) {
  const key = button.dataset.sort;
  order = key === sortKey ? -order : 1;
  sortKey = key;
  E.sh.querySelector('[aria-sort]').removeAttribute('aria-sort');
  button.parentElement.setAttribute('aria-sort', order > 0 ? 'ascending' : 'descending');
  rows();
}

export function compareEntries(a, b, key, direction) {
  if (a.kind !== b.kind) return a.kind === 'dir' ? -1 : 1;
  const left = key === 'type' ? typeLabel(a) : a[key];
  const right = key === 'type' ? typeLabel(b) : b[key];
  if (left == null || right == null) {
    return Number(left == null) - Number(right == null) || compareText(a.name, b.name);
  }
  const difference = left === right ? 0 : typeof left === 'number' ? left - right
    : key === 'mtime' ? (left < right ? -1 : 1) : compareText(left, right);
  return direction * difference || compareText(a.name, b.name);
}

const boxes = () => E.b.querySelectorAll('[data-pick]');
export function toggleSelection(input) {
  if (pend || !cur) return;
  for (const box of input === E.all ? boxes() : [input]) {
    box.checked = input.checked;
    const name = box.dataset.pick;
    if (box.checked) selected.add(name);
    else selected.delete(name);
  }
  selectionState();
}

function selectionState() {
  const count = cur && !pend ? E.b.querySelectorAll('[data-pick]:checked').length : 0;
  const total = boxes().length;
  E.all.disabled = pend || !total;
  E.all.checked = count > 0 && count === total;
  E.all.indeterminate = count > 0 && count < total;
  E.bulk.hidden = !count;
  E.dels.disabled = !uploadTarget();
  E.count.textContent = t('selected', count);
}

export function selection() {
  if (!cur || pend) return [];
  const visible = new Set(Array.from(E.b.querySelectorAll('[data-pick]:checked'), box => box.dataset.pick));
  return cur.entries.filter(e => e.kind === 'file' && visible.has(e.name));
}

export const rows = () => {
  if (!cur) return;
  const f = E.f.value.toUpperCase();
  let h = '', n = 0;
  for (const e of cur.entries.slice().sort((a, b) => compareEntries(a, b, sortKey, order))) {
    if (f && !e.name.toUpperCase().includes(f)) { selected.delete(e.name); continue; }
    n++;
    const dir = e.kind === 'dir';
    const path = join(cur.path, e.name);
    const name = esc(e.name);
    h += '<tr><td class=pick>' + (dir ? '' : '<input type=checkbox data-pick="' + name
      + '" aria-label="' + t('pick', name) + '"' + (selected.has(e.name) ? ' checked' : '') + '>')
      + '<td>' + (dir
      ? '<button class=rn data-p="' + esc(path) + '">' + icon('folder')
      : '<span class=rn>' + icon('doc'))
      + esc(e.name) + (dir ? '</button>' : '</span>')
      + '<td class=type>' + typeLabel(e)
      + '<td>' + (dir ? '—' : kb(e.size))
      + '<td class=date>' + esc(fdate(e.mtime))
      + '<td class=action>' + actions(e, path);
  }
  if (!n) h = W + '">' + (f ? t('no.match') : t('empty.dir'));
  if (listErr) h += retryRow();
  else if (moreErr) h += W + 'err">' + t('more.row') + ' <button data-r="m">' + t('retry') + '</button>';
  E.b.innerHTML = h;
  selectionState();
};

const fileButton = (action, label, name, glyph) =>
  '<button type=button class=dl data-file="' + action + '" data-name="' + esc(name)
  + '" title="' + label + '" aria-label="' + label + ' ' + esc(name) + '">' + icon(glyph) + '</button>';

function actions(e, path) {
  if (e.kind === 'dir') {
    return cur.writable ? '<div class=file-actions>' + fileButton('rmdir', t('d.rmdir'), e.name, 'trash') + '</div>' : '';
  }
  const get = e.size > TRACK_DOWNLOAD
    ? '<a class=dl href="/api/file?' + new URLSearchParams({ path })
      + '" download="' + esc(e.name) + '" aria-label="' + t('a.get') + ' ' + esc(e.name) + '" title="' + t('a.browser') + '">' + icon('down') + '</a>'
    : fileButton('get', t('a.get'), e.name, 'down');
  return '<div class=file-actions>' + get + (cur.writable
    ? fileButton('rename', t('a.rename'), e.name, 'edit') + fileButton('delete', t('a.delete'), e.name, 'trash')
    : '') + '</div>';
}
