// Очередь передачи: выбор файлов, drop, имена 8.3/CP866, XHR PUT, прогресс, ошибки
import { E, el, kb, join, say, esc, TRACK_DOWNLOAD } from './util.js';
import { t, msg } from './i18n.js';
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
  if (!target) return say(msg('no.upload'));
  let dirs = 0;
  [...files].forEach((f, i) => {
    const it = items && items[i];
    const en = it && it.webkitGetAsEntry && it.webkitGetAsEntry();
    if (en && en.isDirectory) return void dirs++;
    const j = { id: ++jid, file: f, size: f.size, path: target, orig: f.name, name: f.name, state: 'wait', sent: 0 };
    const existing = existingEntry(j.name, target);
    if (!nameOk(j.name)) {
      j.state = 'edit';
      j.note = msg('n.badname');
      j.name = suggest(j.name, target, j);
    } else if (existing) {
      j.state = existing.kind === 'file' ? 'conflict' : 'blocked';
    }
    jobs.push(j);
    draw(j);
  });
  if (dirs) say(msg('pick.files'));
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

// Действия для каждого состояния. Подписи вычисляются при отрисовке.
const Q = {
  wait: ['cancel'], send: ['cancel'], get: ['cancel'], save: ['cancel'],
  done: ['remove'], cancel: ['remove'], skip: ['remove'], edit: ['ok', 'skip'],
  conflict: ['overwrite', 'saveas', 'skip'], blocked: ['saveas', 'skip'],
  error: ['retry', 'skip'], native: ['direct', 'remove'], check: ['reload', 'retry', 'skip']
};

const setState = (j, s, note) => {
  j.state = s;
  j.note = note;
  const { name } = j;
  if (s !== 'send') say(() => name + ': ' + t('q.' + s) + (note ? '. ' + note() : ''));
  draw(j);
};

export const renderJobs = () => { if (!jobs.length) E.j.replaceChildren(el('span', t('q.empty'), 'empty')); };

// Перерисовка очереди после смены языка
export const relocalize = () => {
  for (const j of jobs) {
    const draft = j.state === 'edit' && j.row?.querySelector('input');
    const focused = document.activeElement === draft;
    draw(j);
    if (draft) {
      const input = j.row.querySelector('input');
      input.value = draft.value;
      if (focused) input.focus();
      input.setSelectionRange(draft.selectionStart, draft.selectionEnd, draft.selectionDirection);
    }
  }
  renderJobs();
};

// Перерисовка только строки элемента — фокус и ввод в других строках не страдают
function draw(j) {
  const emp = E.j.querySelector('.empty');
  if (emp) emp.remove();
  const row = el('article');
  const progress = /^(send|get|save)$/.test(j.state);
  let h = '<span>' + (j.download ? esc(j.path) + ' → ' + esc(j.name) : esc(j.orig)
    + (j.name !== j.orig ? ' → ' + esc(j.name) : '') + ' → ' + esc(j.path)) + '</span>'
    + '<small' + (j.state === 'done' ? ' class=ok' : /^(error|check|conflict|blocked)$/.test(j.state) ? ' class=err' : '')
    + '>' + t('q.' + j.state) + (j.note ? ' · ' + esc(j.note()) : '') + '</small>';
  j.els = null;
  if (progress) h += '<progress max=100></progress><small></small>';
  if (j.state === 'edit') h += '<input class=nm data-id="' + j.id + '" value="' + esc(j.name) + '" aria-label="' + t('fn.aria') + '">';
  for (const a of Q[j.state]) {
    h += a === 'direct' ? '<a class=dl download href="' + downloadUrl(j) + '">' + t('a.get') + '</a>'
      : '<button data-a="' + a + '" data-id="' + j.id + '">' + t('b.' + a) + '</button>';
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
    j.note = msg('n.badname');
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
    xhr.onerror = () => finish('error', msg('e.conn'));
    xhr.onload = async () => {
      if (xhr.status !== 200) {
        const body = await xhr.response?.text().then(JSON.parse).catch(() => null);
        const error = api.err(xhr.status, body);
        return finish('error', () => error.message);
      }
      const length = xhr.getResponseHeader('Content-Length');
      if (length !== null && +length !== xhr.response.size) return finish('error', msg('e.partial'));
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
    catch { finish('error', msg('e.nostart')); }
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

const perSecond = rate => kb(Math.round(rate)) + t('u.ps');
function averageSpeed(j, size) {
  const rate = size * 1000 / Math.max(1, performance.now() - j.started);
  return size ? () => t('avg', perSecond(rate)) : undefined;
}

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
    xhr.onerror = () => finish(() => setState(j, 'check', msg('e.noresp')));
    xhr.onabort = () => finish(() => setState(j, 'check', msg('e.aborted')));
    startProgress(j);
    setState(j, 'send');
    try { xhr.send(j.file); }
    catch { finish(() => setState(j, 'check', msg('e.nostart'))); }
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
    } else setState(j, 'check', msg('e.badreply'));
    return;
  }
  const er = api.err(xhr.status, body);
  const note = () => er.message;
  if (er.code === 'exists') return setState(j, 'conflict');
  if (er.code === 'not_file') return setState(j, 'blocked');
  if (er.code === 'invalid_name') {
    j.name = suggest(j.name, j.path, j);
    return setState(j, 'edit', note);
  }
  if (er.code === 'read_only') {
    // Останавливаем остальные элементы в этот каталог до обновления прав
    for (const o of jobs) {
      if (o !== j && o.path === j.path && (o.state === 'wait' || o.state === 'edit')) {
        o.state = 'error';
        o.note = note;
        draw(o);
      }
    }
  }
  setState(j, 'error', note);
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
