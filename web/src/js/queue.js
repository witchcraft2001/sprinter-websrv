// Очередь передачи: выбор файлов, drop, имена 8.3/CP866, XHR PUT, прогресс, ошибки
import { E, el, kb, join, say, esc, TRACK_DOWNLOAD } from './util.js';
import * as api from './api.js';
import { curDir, uploadTarget, noteDirty, refresh } from './nav.js';

let jobs = [], jid = 0;

// ---- проверка имени DSS/FAT 8.3 в байтах CP866 ----
const cp = new Map(); // символ -> байт CP866 (обратное отображение TextDecoder)
{
  const dec = new TextDecoder('ibm866');
  for (let i = 32; i < 256; i++) {
    if (i === 127) continue;
    const ch = dec.decode(Uint8Array.of(i));
    if (!cp.has(ch)) cp.set(ch, i);
  }
}
const BAD = ' \\/:*?"<>|+,;=[]';

// false/true: 1–8 байт основы и 0–3 байта расширения в CP866,
// без компонентов пути, масок, управляющих символов и лишних точек
export function nameOk(s) {
  let n = 0, dot = 0, ext = 0;
  if (!s) return false;
  for (const ch of s) {
    if (BAD.includes(ch) || !cp.has(ch)) return false;
    if (ch === '.') { if (dot) return false; dot = 1; continue; }
    if (dot) ext++; else n++;
  }
  return n >= 1 && n <= 8 && (!dot || (ext >= 1 && ext <= 3));
}

// Активные элементы очереди участвуют в проверке совпадений
const LIVE = { wait: 1, edit: 1, send: 1, save: 1, conflict: 1, blocked: 1, error: 1, check: 1 };

function existingEntry(name, path) {
  const c = curDir();
  return c?.path === path && c.entries.find(e => e.name.toUpperCase() === name.toUpperCase());
}

function taken(n, path, self) {
  return existingEntry(n, path)
    || jobs.some(j => !j.download && j !== self && j.path === path && LIVE[j.state]
      && j.name.toUpperCase() === n.toUpperCase());
}

// Предложение формы 8.3: чистка символов, усечение, при конфликте суффикс ~N
function suggest(name, path, self) {
  const dot = name.lastIndexOf('.');
  const clean = s => [...s.toUpperCase()]
    .map(c => cp.has(c) && !BAD.includes(c) && c !== '.' && c !== ' ' ? c : '_')
    .join('');
  const base = clean(dot > 0 ? name.slice(0, dot) : name).slice(0, 8) || '_';
  const ext = clean(dot > 0 ? name.slice(dot + 1) : '').slice(0, 3);
  let cand = ext ? base + '.' + ext : base;
  for (let n = 1; taken(cand, path, self); n++) {
    const s = '~' + n;
    cand = base.slice(0, 8 - s.length) + s + (ext ? '.' + ext : '');
  }
  return cand;
}

// Путь назначения и объект File фиксируются в момент добавления
export function addFiles(files, items) {
  const target = uploadTarget();
  if (!target) return say('Отправка недоступна');
  let dirs = 0;
  [...files].forEach((f, i) => {
    const it = items && items[i];
    const en = it && it.webkitGetAsEntry && it.webkitGetAsEntry();
    if (en && en.isDirectory) return void dirs++;
    const j = { id: ++jid, file: f, size: f.size, path: target, orig: f.name, name: f.name, state: 'wait', sent: 0 };
    const existing = existingEntry(j.name, target);
    if (!nameOk(j.name)) {
      j.state = 'edit';
      j.note = 'Имя не в формате 8.3';
      j.name = suggest(j.name, target, j);
    } else if (existing) {
      j.state = existing.kind === 'file' ? 'conflict' : 'blocked';
    }
    jobs.push(j);
    draw(j);
  });
  if (dirs) say('Выберите файлы внутри папки');
  if (jobs.length) api.kick();
}

// Операция следующая в общей очереди приёма и отправки.
export function addDownloads(path, entries) {
  for (const entry of entries) {
    const j = { id: ++jid, download: true, path, orig: entry.name, name: entry.name,
      size: entry.size, state: entry.size > TRACK_DOWNLOAD ? 'native' : 'wait', sent: 0 };
    jobs.push(j);
    draw(j);
  }
  api.kick();
}

// Состояние: подпись и действия элемента
const Q = {
  wait: ['Ожидает', 'cancel'],
  send: ['Отправка', 'cancel'],
  get: ['Скачивание', 'cancel'],
  save: ['Сохранение на Sprinter…', 'cancel'],
  done: ['Готово', 'remove'],
  cancel: ['Отменено', 'remove'],
  skip: ['Пропущено', 'remove'],
  edit: ['Уточните имя', 'ok', 'skip'],
  conflict: ['Файл уже существует', 'overwrite', 'saveas', 'skip'],
  blocked: ['Имя занято каталогом', 'saveas', 'skip'],
  error: ['Ошибка', 'retry', 'skip'],
  native: ['Скачать через браузер', 'direct', 'remove'],
  check: ['Проверьте файл на Sprinter', 'reload', 'retry', 'skip']
};
const LBL = {
  cancel: 'Отменить', skip: 'Пропустить', retry: 'Повторить',
  overwrite: 'Перезаписать', saveas: 'Переименовать…', reload: 'Обновить список', remove: 'Убрать', ok: 'Передать'
};

const setState = (j, s, note, label) => {
  j.state = s;
  j.note = note || '';
  j.label = label;
  if (s !== 'send') say(j.name + ': ' + (label || Q[s][0]) + (j.note ? '. ' + j.note : ''));
  draw(j);
};

export const renderJobs = () => { if (!jobs.length) E.j.replaceChildren(el('span', 'Нет файлов в очереди', 'empty')); };

// Перерисовка только строки элемента — фокус и ввод в других строках не страдают
function draw(j) {
  const emp = E.j.querySelector('.empty');
  if (emp) emp.remove();
  const row = el('article');
  const q = Q[j.state];
  const progress = /^(send|get|save)$/.test(j.state);
  let h = '<span>' + (j.download ? esc(j.path) + ' → ' + esc(j.name) : esc(j.orig)
    + (j.name !== j.orig ? ' → ' + esc(j.name) : '') + ' → ' + esc(j.path)) + '</span>'
    + '<small' + (j.state === 'done' ? ' class=ok' : /^(error|check|conflict|blocked)$/.test(j.state) ? ' class=err' : '')
    + '>' + (j.label || q[0]) + (j.note ? ' · ' + esc(j.note) : '') + '</small>';
  j.els = null;
  if (progress) h += '<progress max=100></progress><small></small>';
  if (j.state === 'edit') h += '<input class=nm data-id="' + j.id + '" value="' + esc(j.name) + '" aria-label="Имя файла">';
  for (const a of q.slice(1)) {
    h += a === 'direct' ? '<a class=dl download href="' + downloadUrl(j) + '">Скачать</a>'
      : '<button data-a="' + a + '" data-id="' + j.id + '">' + LBL[a] + '</button>';
  }
  row.innerHTML = h;
  if (progress) {
    j.els = { bar: row.querySelector('progress'), by: row.querySelectorAll('small')[1] };
    patchNow(j);
  }
  if (j.row) j.row.replaceWith(row); else E.j.append(row);
  j.row = row;
}

// Делегированные действия очереди (клик и Enter в поле имени)
export function onQueue(t, isKey) {
  const j = jobs.find(x => x.id == t.dataset.id);
  if (!j) return;
  if (isKey) return confirmName(j, t.value);
  const a = t.dataset.a;
  if (a === 'cancel') {
    if (j.state === 'wait' || j.state === 'edit') { j.file = null; setState(j, 'cancel'); }
    else if (j.xhr) j.xhr.abort(); // дальше onabort завершит попытку ровно один раз
  } else if (a === 'skip') { j.file = null; setState(j, 'skip'); }
  else if (a === 'retry') {
    if (!j.download && !j.file) return remove(j);
    j.sent = 0;
    setState(j, 'wait');
    api.kick();
  } else if (a === 'overwrite' && j.state === 'conflict') {
    j.overwrite = true;
    setState(j, 'wait');
    api.kick();
  } else if (a === 'saveas') { j.name = suggest(j.name, j.path, j); setState(j, 'edit'); }
  else if (a === 'reload') refresh();
  else if (a === 'remove') remove(j);
  else if (a === 'ok') confirmName(j, E.j.querySelector('input[data-id="' + j.id + '"]').value);
}

function confirmName(j, name) {
  name = name.trim();
  if (!nameOk(name)) {
    j.note = 'Имя не в формате 8.3';
    draw(j);
    return;
  }
  j.name = name;
  const existing = existingEntry(name, j.path);
  if (existing) return setState(j, existing.kind === 'file' ? 'conflict' : 'blocked');
  setState(j, 'wait');
  api.kick();
}

function remove(j) {
  jobs = jobs.filter(x => x !== j);
  if (j.row) j.row.remove();
  if (!jobs.length) renderJobs();
}

// Первый готовый элемент; ожидающие решения не блокируют остальные
export const nextJob = () => jobs.find(j => j.state === 'wait');

// ---- один PUT через XHR; автоматических повторов записи нет ----
export const transfer = j => j.download ? doGet(j) : doPut(j);
const downloadUrl = j => '/api/file?' + new URLSearchParams({ path: join(j.path, j.name) });

function doGet(j) {
  return new Promise(resolve => {
    const xhr = j.xhr = new XMLHttpRequest();
    const finish = (state, note) => {
      j.xhr = null;
      setState(j, state, note);
      resolve();
    };
    xhr.open('GET', downloadUrl(j));
    xhr.responseType = 'blob';
    xhr.onreadystatechange = () => {
      if (xhr.readyState === 2 && Number(xhr.getResponseHeader('Content-Length')) > TRACK_DOWNLOAD) {
        j.direct = true;
        xhr.abort();
      }
    };
    xhr.onprogress = e => {
      if (e.loaded > TRACK_DOWNLOAD) {
        j.direct = true;
        xhr.abort();
      } else progressEvent(j, e);
    };
    xhr.onabort = () => finish(j.direct ? 'native' : 'cancel');
    xhr.onerror = () => finish('error', 'Соединение прервано');
    xhr.onload = async () => {
      if (xhr.status !== 200) {
        const body = await xhr.response?.text().then(JSON.parse).catch(() => null);
        return finish('error', api.err(xhr.status, body).message);
      }
      const length = xhr.getResponseHeader('Content-Length');
      if (length !== null && +length !== xhr.response.size) return finish('error', 'Файл получен не полностью');
      const url = URL.createObjectURL(xhr.response);
      const a = el('a');
      a.href = url;
      a.download = j.name;
      document.body.append(a);
      a.click();
      a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 30000);
      finish('done', averageSpeed(j, xhr.response.size));
    };
    startProgress(j);
    setState(j, 'get');
    try { xhr.send(); }
    catch { finish('error', 'Передача не началась'); }
  });
}

function startProgress(j) {
  j.sent = j.rate = 0;
  j.comp = undefined;
  j.started = j.receivedAt = performance.now();
}

function progressEvent(j, e) {
  const now = performance.now();
  const dt = now - j.receivedAt;
  if (dt > 0 && e.loaded > j.sent) {
    const rate = (e.loaded - j.sent) * 1000 / dt;
    j.rate = j.rate ? (j.rate + rate) / 2 : rate;
    j.receivedAt = now;
  }
  j.sent = e.loaded;
  j.comp = e.lengthComputable;
  if (j.download && e.lengthComputable) j.size = e.total;
  patch(j);
}

const perSecond = rate => kb(Math.round(rate)) + '/с';
const averageSpeed = (j, size) => size
  ? 'Средняя ' + perSecond(size * 1000 / Math.max(1, performance.now() - j.started))
  : '';

function doPut(j) {
  return new Promise(res => {
    const target = join(j.path, j.name);
    const xhr = new XMLHttpRequest();
    j.xhr = xhr;
    j.settled = false;
    const finish = fn => {
      if (j.settled) return; // abort/error/load завершают попытку один раз
      j.settled = true;
      j.xhr = null;
      fn();
      res();
    };
    xhr.open('PUT', '/api/file?' + new URLSearchParams({ path: target }));
    xhr.setRequestHeader('X-Sprinter-Request', '1');
    if (j.overwrite) xhr.setRequestHeader('X-Sprinter-Overwrite', '1');
    j.overwrite = false;
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    xhr.upload.onprogress = e => progressEvent(j, e);
    xhr.upload.onload = () => {
      if (j.settled || j.state !== 'send') return;
      j.sent = j.size;
      setState(j, 'save');
    };
    xhr.onload = () => finish(() => onResponse(j, xhr, target));
    xhr.onerror = () => finish(() => setState(j, 'check', 'Нет ответа сервера'));
    xhr.onabort = () => finish(() => setState(j, 'check', 'Передача отменена'));
    startProgress(j);
    setState(j, 'send');
    try { xhr.send(j.file); }
    catch { finish(() => setState(j, 'check', 'Передача не началась')); }
  });
}

function onResponse(j, xhr, target) {
  let body = null;
  try { body = JSON.parse(xhr.responseText); } catch { /* разбор ниже */ }
  if (xhr.status === 201 || xhr.status === 200) {
    // Проверить путь и размер, которые подтвердил сервер.
    const ok = body && typeof body.path === 'string' && typeof body.size === 'number'
      && body.path.toUpperCase() === target.toUpperCase() && body.size === j.size;
    if (ok) {
      j.file = null;
      noteDirty(j.path);
      setState(j, 'done', averageSpeed(j, j.size));
    } else setState(j, 'check', 'Недостоверный ответ сервера');
    return;
  }
  const er = api.err(xhr.status, body);
  if (er.code === 'exists') return setState(j, 'conflict');
  if (er.code === 'not_file') return setState(j, 'blocked');
  if (er.code === 'invalid_name') {
    j.name = suggest(j.name, j.path, j);
    return setState(j, 'edit', er.message);
  }
  if (er.code === 'read_only') {
    // Останавливаем остальные элементы в этот каталог до обновления прав
    for (const o of jobs) {
      if (o !== j && o.path === j.path && (o.state === 'wait' || o.state === 'edit')) {
        o.state = 'error';
        o.note = er.message;
        draw(o);
      }
    }
  }
  setState(j, 'error', er.message);
}

// Прогресс: не чаще одного обновления строки за кадр, без пересборки экрана
function patch(j) {
  if (j._raf) return;
  j._raf = 1;
  requestAnimationFrame(() => { j._raf = 0; patchNow(j); });
}

function patchNow(j) {
  const e = j.els;
  if (!e) return;
  const t = j.size;
  if (j.comp === false) {
    e.bar.removeAttribute('value');
    e.by.textContent = kb(j.sent);
  } else {
    const p = t ? Math.min(100, Math.round(100 * j.sent / t)) : 0;
    e.bar.value = p;
    e.by.textContent = kb(j.sent) + ' / ' + kb(t) + (t ? ' · ' + p + '%' : '');
  }
  if (j.rate && j.state !== 'save') e.by.textContent += ' · ' + perSecond(j.rate);
}
