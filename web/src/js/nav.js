// Навигация: hash-маршрут, список каталога, крошки, дерево, фильтр, пагинация
import { E, icon, kb, fdate, join, say, esc, title, TRACK_DOWNLOAD } from './util.js';
import * as api from './api.js';

let cur;              // подтверждённый сервером каталог {path, writable, entries, next}
let gen = 0;          // поколение запросов навигации
let pend = false;     // переход запрошен, но ещё не подтверждён ответом
let roots = null;     // известные каталоги корня (из уже полученных страниц)
let moreErr = false;
const dirty = new Set(); // каталоги, изменённые удачными PUT

export const curDir = () => cur;
// Отправка возможна только в подтверждённый записываемый каталог
export const uploadTarget = () => cur && cur.writable && !pend && !api.navPending() ? cur.path : null;
export const noteDirty = p => dirty.add(p);

// После группы операций обновить видимый изменённый каталог один раз
export const drainDirty = () => {
  if (cur && dirty.delete(cur.path)) { api.requestNav({ path: cur.path, gen }); return 1; }
  dirty.clear();
  return 0;
};

export const go = p => { location.hash = '#' + p.split('/').map(encodeURIComponent).join('/'); };
export const refresh = () => route(1);
export const loadMore = () => {
  if (cur && cur.next) { moreErr = false; api.requestNav({ more: 1, gen }); }
};

export const initNav = () => {
  addEventListener('hashchange', () => route(0));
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
    out.push(d);
  }
  return '/' + out.join('/');
}

const W = '<tr><td colspan=5 class="'; // общий префикс служебной строки таблицы

// Единственный обработчик маршрута: крошки, папки, Back/Forward, обновление
function route(rf) {
  const p = parseHash();
  if (!p) { // некорректный фрагмент: сообщение и ссылка на корень
    pend = false;
    cur = null;
    E.n.textContent = 'Некорректный адрес';
    E.tt.textContent = '';
    E.c.textContent = '';
    E.t.innerHTML = tree('/');
    E.b.innerHTML = W + 'err">Путь в адресе недопустим. <button data-p="/">Корень</button>';
    gate();
    return;
  }
  const my = ++gen;
  if (!rf && (!cur || cur.path !== p)) E.f.value = '';
  const b = api.busy();
  pend = true;
  gate();
  api.requestNav({ path: p, gen: my });
  if (b) say('Откроется после передачи');
}

// Выполняется планировщиком, когда канал свободен
export async function nav(req) {
  if (req.more) return more(req);
  if (req.gen !== gen) return;
  E.n.textContent = title(req.path);
  E.tt.textContent = '';
  E.c.innerHTML = crumbs(req.path);
  E.t.innerHTML = tree(req.path);
  E.b.innerHTML = W + '">Загрузка каталога…';
  let d;
  try { d = await api.list(req.path); }
  catch (e) {
    if (req.gen !== gen) return;
    pend = false;
    E.h.textContent = 'Нет связи';
    const m = 'Не удалось загрузить каталог: ' + e.message;
    E.b.innerHTML = W + 'err">' + esc(m) + ' <button data-r>Повторить</button>';
    gate();
    say(m);
    return;
  }
  // Применяем только ответ последнего поколения и запрошенного пути
  if (req.gen !== gen || d.path !== req.path) return;
  pend = false;
  moreErr = false;
  cur = { path: d.path, writable: !!d.writable, entries: d.entries, next: d.next };
  if (d.path === '/') roots = d.entries.filter(e => e.kind === 'dir').map(e => e.name);
  dirty.delete(d.path);
  E.h.textContent = '';
  E.c.innerHTML = crumbs(cur.path);
  E.t.innerHTML = tree(cur.path);
  heading();
  rows();
  gate();
  E.ds.textContent = cur.path;
}

async function more(req) {
  if (req.gen !== gen || !cur || !cur.next) return;
  let d;
  try { d = await api.list(cur.path, cur.next); }
  catch (e) {
    if (req.gen !== gen) return;
    if (e.code === 'stale_cursor') return route(1); // перечитать первую страницу один раз
    moreErr = true;
    rows();
    say('Не удалось загрузить продолжение: ' + e.message);
    return;
  }
  if (req.gen !== gen || d.path !== cur.path) return;
  cur.entries = cur.entries.concat(d.entries);
  cur.next = d.next;
  rows();
  heading();
}

function heading() {
  E.n.textContent = title(cur.path);
  const k = cur.entries.filter(e => e.kind === 'dir').length;
  E.tt.textContent = cur.next
    ? 'Загружено записей: ' + cur.entries.length
    : 'Каталогов: ' + k + ' · Файлов: ' + (cur.entries.length - k);
  const ph = cur.next ? 'Фильтр по загруженным' : 'Фильтр по имени';
  E.f.placeholder = ph;
  E.f.setAttribute('aria-label', ph);
  E.m.hidden = !cur.next;
}

const gate = () => {
  const no = !uploadTarget();
  E.p.disabled = E.d.disabled = no;
  E.pl.textContent = cur && !cur.writable ? 'Только чтение' : 'Отправить файлы';
};

const crumbs = p => {
  let h = '<button data-p="/">Корень</button>', path = '/';
  const ps = p.split('/').filter(Boolean);
  ps.forEach((s, i) => {
    path = join(path, s);
    h += ' / ' + (i + 1 === ps.length ? '<b>' + esc(s) + '</b>' : '<button data-p="' + esc(path) + '">' + esc(s) + '</button>');
  });
  return h;
};

const tree = p => {
  const mk = (label, q, ch) => {
    const on = q === '/' ? p === '/' : p === q || p.startsWith(q + '/');
    return '<button class="tree' + (ch ? ' child' : '') + (on ? ' active' : '') + '" data-p="' + esc(q) + '">'
      + (ch ? icon('folder') : '') + esc(label) + '</button>';
  };
  let h = mk('Корень', '/');
  let tops = roots;
  if (!tops && p !== '/') tops = [p.split('/')[1]];
  for (const d of tops || []) h += mk(d, '/' + d, 1);
  return h;
};

const T = { EXE: 'Программа', MOD: 'Музыка', TXT: 'Текст', DAT: 'Данные' };

export const rows = () => {
  if (!cur) return;
  const f = E.f.value.toUpperCase();
  let h = '', n = 0;
  for (const e of cur.entries) {
    if (f && !e.name.toUpperCase().includes(f)) continue;
    n++;
    const dir = e.kind === 'dir';
    const path = join(cur.path, e.name);
    const t = dir ? 0 : T[e.name.slice(e.name.lastIndexOf('.') + 1).toUpperCase()];
    h += '<tr><td>' + (dir
      ? '<button class=rn data-p="' + esc(path) + '">' + icon('folder')
      : '<span class=rn>' + icon('doc'))
      + esc(e.name) + (dir ? '</button>' : '</span>')
      + '<td class=type>' + (dir ? 'Каталог' : t || 'Файл')
      + '<td>' + (dir ? '—' : kb(e.size))
      + '<td class=date>' + fdate(e.mtime)
      + '<td class=action>' + (dir ? '' : actions(e, path));
  }
  if (!n) h = W + '">' + (f ? 'Совпадений нет' : 'Каталог пуст');
  if (moreErr) h += W + 'err">Продолжение списка не загружено. <button data-r="m">Повторить</button>';
  E.b.innerHTML = h;
};

const fileButton = (action, label, name, glyph) =>
  '<button type=button class=dl data-file="' + action + '" data-name="' + esc(name)
  + '" title="' + label + '" aria-label="' + label + ' ' + esc(name) + '">' + icon(glyph) + '</button>';

function actions(e, path) {
  const get = e.size > TRACK_DOWNLOAD
    ? '<a class=dl href="/api/file?' + new URLSearchParams({ path })
      + '" download="' + esc(e.name) + '" aria-label="Скачать ' + esc(e.name) + '" title="Скачать через браузер">' + icon('down') + '</a>'
    : fileButton('get', 'Скачать', e.name, 'down');
  return '<div class=file-actions>' + get + (cur.writable
    ? fileButton('rename', 'Переименовать', e.name, 'edit') + fileButton('delete', 'Удалить', e.name, 'trash')
    : '') + '</div>';
}
