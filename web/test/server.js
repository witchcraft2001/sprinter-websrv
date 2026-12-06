// Локальный HTTP-стенд WEBSRV для шаблона файлового навигатора.
// Отдаёт собранный dist/index.html и реализует контракт /api/list, /api/file (GET/HEAD/PUT/PATCH/DELETE).
// Тестовые настройки (задержки, ошибки, read-only) — только через маршруты /__test/*.
import http from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const DIST = join(here, '..', 'dist');

const PAGE = 32;      // записей на страницу, как у DSS
const PAGE_BYTES = 6144; // и не более 6 КиБ JSON за ответ
const MAX_PUT = 64 * 1024 * 1024;

const join2 = (p, n) => (p === '/' ? '' : p) + '/' + n;
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------- тестовый диск ----------
let dirs, files, config, log;

function seed() {
  dirs = new Map(); // путь каталога -> { entries, gen, writable }
  files = new Map(); // путь файла -> Buffer
  log = [];
  config = { delayList: 0, delayPut: 0, delayPutResponse: 0, nextError: null, readOnly: false, cutGet: 0 };

  const dir = (p, writable = true) => dirs.set(p, { entries: [], gen: 1, writable });
  const file = (p, size, mtime = '2026-12-05T10:15:00') => {
    const buf = Buffer.alloc(size);
    for (let i = 0; i < size; i++) buf[i] = (i * 31 + 7) & 255;
    files.set(p, buf);
    const at = p.lastIndexOf('/');
    dirs.get(p.slice(0, at) || '/').entries.push({ name: p.slice(at + 1), kind: 'file', size, mtime });
  };
  const sub = (parent, name, writable) => {
    dirs.get(parent).entries.push({ name, kind: 'dir', size: null, mtime: null });
    dir(join2(parent, name), writable);
  };

  dir('/');
  sub('/', 'APPS');
  sub('/', 'GAMES');
  sub('/', 'MUSIC');
  sub('/', 'SYSTEM');
  sub('/', 'EMPTY');
  sub('/', 'BIG');
  sub('/', 'RO', false); // каталог «только чтение»
  file('/README.TXT', 910);
  sub('/GAMES', 'BSHIP');
  sub('/GAMES', 'EGGSHOT');
  sub('/GAMES', 'WORMS');
  file('/GAMES/CHESS.EXE', 45680);
  file('/GAMES/LEVELS.DAT', 98560);
  file('/GAMES/MENU.MOD', 183224);
  file('/GAMES/README.TXT', 1820);
  for (const n of ['BSHIP', 'EGGSHOT', 'WORMS']) {
    file(`/GAMES/${n}/${n}.EXE`, 32768);
    file(`/GAMES/${n}/README.TXT`, 854, null);
  }
  file('/APPS/PATEFON.EXE', 22400);
  file('/MUSIC/INTRO.MOD', 86120);
  file('/SYSTEM/SYSTEM.DOS', 44370);
  for (let i = 1; i <= 100; i++) {
    const name = 'F' + String(i).padStart(3, '0') + '.BIN';
    file('/BIG/' + name, i * 13, null);
  }
}

// ---------- имена DSS/FAT 8.3 в CP866 ----------
const cp = new Map();
{
  const dec = new TextDecoder('ibm866');
  for (let i = 32; i < 256; i++) {
    if (i === 127) continue;
    const ch = dec.decode(Uint8Array.of(i));
    if (!cp.has(ch)) cp.set(ch, i);
  }
}
const BADCH = ' \\/:*?"<>|+,;=[]';

function nameOk(s) {
  let n = 0, dot = 0, ext = 0;
  if (!s) return false;
  for (const ch of s) {
    if (BADCH.includes(ch) || !cp.has(ch)) return false;
    if (ch === '.') { if (dot) return false; dot = 1; continue; }
    if (dot) ext++; else n++;
  }
  return n >= 1 && n <= 8 && (!dot || (ext >= 1 && ext <= 3));
}

// ---------- ответы ----------
function json(res, status, body, headers = {}) {
  const data = Buffer.from(JSON.stringify(body));
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': data.length,
    ...headers
  });
  res.end(data);
}

const fail = (res, status, error, message, headers) =>
  json(res, status, { error, message }, headers);

function localNow() {
  const d = new Date();
  const p = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

// ---------- маршруты API ----------
async function handleList(res, q) {
  const path = q.get('path');
  if (path === null || !path.startsWith('/')) return fail(res, 400, 'invalid_path', 'Недопустимый путь');
  const d = dirs.get(path);
  if (!d) return fail(res, 404, 'not_found', 'Каталог не найден');
  let off = 0;
  const cursor = q.get('cursor');
  if (cursor != null) {
    const m = /^(\d+):(\d+)$/.exec(Buffer.from(cursor, 'base64url').toString());
    if (!m) return fail(res, 400, 'bad_request', 'Некорректный курсор');
    if (+m[1] !== d.gen) return fail(res, 409, 'stale_cursor', 'Список изменился, начните с первой страницы');
    off = +m[2];
  }
  if (config.delayList) await sleep(config.delayList);
  const entries = [];
  let bytes = 80; // примерный остов JSON
  while (off < d.entries.length && entries.length < PAGE) {
    const e = d.entries[off];
    const s = Buffer.byteLength(JSON.stringify(e)) + 1;
    if (entries.length && bytes + s > PAGE_BYTES) break;
    entries.push(e);
    bytes += s;
    off++;
  }
  const next = off < d.entries.length ? Buffer.from(`${d.gen}:${off}`).toString('base64url') : null;
  json(res, 200, { path, writable: d.writable && !config.readOnly, entries, next });
}

function handleFileGet(req, res, q) {
  const path = q.get('path');
  const buf = files.get(path);
  if (buf === undefined) return fail(res, 404, 'not_found', 'Файл не найден');
  const name = path.slice(path.lastIndexOf('/') + 1);
  const ascii = name.replace(/[^\x20-\x7e]/g, '_').replace(/["\\]/g, '_');
  const headers = {
    'Content-Type': 'application/octet-stream',
    'Content-Disposition': `attachment; filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    'X-Content-Type-Options': 'nosniff',
    'Content-Length': buf.length
  };
  if (req.method === 'HEAD') {
    res.writeHead(200, headers);
    return res.end();
  }
  if (config.cutGet) { // имитация обрыва носителя в середине GET
    const n = Math.min(config.cutGet, buf.length);
    config.cutGet = 0;
    res.writeHead(200, headers);
    res.write(buf.subarray(0, n), () => res.destroy());
    return;
  }
  log.push({ status: 200 });
  res.writeHead(200, headers);
  res.end(buf);
}

function mutationAllowed(req) {
  const { origin, host } = req.headers;
  return req.headers['x-sprinter-request'] === '1' && (!origin || origin === 'http://' + host);
}

function handlePut(req, res, q) {
  if (!mutationAllowed(req)) return fail(res, 403, 'forbidden', 'Запрос не от приложения');
  const path = q.get('path');
  if (!path || !path.startsWith('/')) return fail(res, 400, 'invalid_path', 'Недопустимый путь');
  const at = path.lastIndexOf('/');
  const dp = path.slice(0, at) || '/';
  const name = path.slice(at + 1);
  const d = dirs.get(dp);
  if (!d) return fail(res, 404, 'not_found', 'Каталог не найден');
  if (!nameOk(name)) return fail(res, 400, 'invalid_name', 'Имя не соответствует 8.3/CP866');
  if (config.readOnly || !d.writable) return fail(res, 403, 'read_only', 'Каталог открыт только для чтения');
  const replace = req.headers['x-sprinter-overwrite'];
  if (replace !== undefined && replace !== '1') return fail(res, 400, 'bad_request', 'Некорректное подтверждение');
  const canon = name.toUpperCase();
  const existing = d.entries.find(e => e.name.toUpperCase() === canon);
  if (existing?.kind === 'dir') return fail(res, 409, 'not_file', 'Имя занято каталогом');
  if (existing && !replace) return fail(res, 409, 'exists', 'Файл с таким именем уже существует');
  if (req.headers['transfer-encoding']) {
    return fail(res, 411, 'length_required', 'Нужна точная длина тела');
  }
  const len = req.headers['content-length'];
  const n = Number(len);
  if (len === undefined || !Number.isInteger(n) || n < 0) {
    return fail(res, 411, 'length_required', 'Нужна точная длина тела');
  }
  if (n > MAX_PUT) return fail(res, 413, 'file_too_large', 'Файл слишком велик');
  const chunks = [];
  let got = 0;
  req.on('data', c => {
    chunks.push(c);
    got += c.length;
    if (got > MAX_PUT) {
      fail(res, 413, 'file_too_large', 'Файл слишком велик');
      req.destroy();
    }
  });
  req.on('end', async () => {
    if (got !== n) return fail(res, 400, 'bad_request', 'Длина тела не совпала с Content-Length');
    if (config.delayPut) await sleep(config.delayPut);
    // Канонизация регистра, как в DSS
    const update = { name: canon, kind: 'file', size: n, mtime: localNow() };
    if (existing) Object.assign(existing, update);
    else d.entries.push(update);
    d.gen++;
    files.set(join2(dp, canon), Buffer.concat(chunks));
    if (config.delayPutResponse) await sleep(config.delayPutResponse); // файл сохранён, ответ ещё не ушёл
    json(res, existing ? 200 : 201, { path: join2(dp, canon), size: n });
  });
}

function emptyMutation(req, res) {
  if (req.headers['expect']) {
    fail(res, 417, 'expectation_failed', 'Тело запроса не требуется');
    return false;
  }
  if (req.headers['transfer-encoding'] || Number(req.headers['content-length'] || 0)) {
    fail(res, 400, 'bad_request', 'Тело запроса не требуется');
    return false;
  }
  return true;
}

function handleChange(req, res, q) {
  if (!mutationAllowed(req)) return fail(res, 403, 'forbidden', 'Запрос не от приложения');
  const path = q.get('path') || '';
  if (!path.startsWith('/')) return fail(res, 400, 'invalid_path', 'Недопустимый путь');
  const at = path.lastIndexOf('/');
  const parent = path.slice(0, at) || '/';
  const dir = dirs.get(parent);
  if (!dir) return fail(res, 404, 'not_found', 'Файл не найден');
  if (config.readOnly || !dir.writable) return fail(res, 403, 'read_only', 'Только чтение');
  if (!emptyMutation(req, res)) return;
  const rename = req.method === 'PATCH';
  if ([...q.keys()].join(',') !== (rename ? 'path,name' : 'path')) {
    return fail(res, 400, 'bad_request', 'Некорректные параметры');
  }
  const index = dir.entries.findIndex(e => e.kind === 'file' && e.name === path.slice(at + 1).toUpperCase());
  if (index < 0) return fail(res, 404, 'not_found', 'Файл не найден');
  const entry = dir.entries[index];
  const oldKey = join2(parent, entry.name);
  if (rename) {
    const name = q.get('name');
    if (!nameOk(name)) return fail(res, 400, 'invalid_name', 'Имя не соответствует 8.3/CP866');
    const upper = name.toUpperCase();
    if (dir.entries.some(e => e.name.toUpperCase() === upper)) return fail(res, 409, 'exists', 'Имя занято');
    entry.name = upper;
    files.set(join2(parent, upper), files.get(oldKey));
  } else {
    dir.entries.splice(index, 1);
  }
  files.delete(oldKey);
  dir.gen++;
  res.writeHead(204, { 'Cache-Control': 'no-store' });
  res.end();
}

function handleDirectory(req, res, q) {
  if (!mutationAllowed(req)) return fail(res, 403, 'forbidden', 'Запрос не от приложения');
  if (!emptyMutation(req, res)) return;
  const path = q.get('path') || '';
  if (!path.startsWith('/') || [...q.keys()].join(',') !== 'path') {
    return fail(res, 400, 'invalid_path', 'Недопустимый путь');
  }
  if (path === '/') return fail(res, 404, 'not_found', 'Каталог не найден');
  const parts = path.slice(1).split('/');
  if (!parts.every(nameOk)) return fail(res, 400, 'invalid_name', 'Имя не соответствует 8.3/CP866');
  const name = parts.pop().toUpperCase();
  const parent = '/' + parts.join('/').toUpperCase();
  const dir = dirs.get(parent);
  if (!dir) return fail(res, 404, 'not_found', 'Каталог не найден');
  if (config.readOnly || !dir.writable) return fail(res, 403, 'read_only', 'Только чтение');
  const key = join2(parent, name);
  if (req.method === 'POST') {
    if (dirs.has(key) || files.has(key)) return fail(res, 409, 'exists', 'Имя занято');
    dirs.set(key, { entries: [], gen: 1, writable: true });
    dir.entries.push({ name, kind: 'dir', size: null, mtime: localNow() });
  } else {
    const folder = dirs.get(key);
    if (!folder) return fail(res, 404, 'not_found', 'Каталог не найден');
    if (!folder.writable) return fail(res, 403, 'read_only', 'Только чтение');
    if (folder.entries.length) return fail(res, 409, 'dir_not_empty', 'Каталог не пуст');
    dirs.delete(key);
    dir.entries = dir.entries.filter(e => e.name !== name);
  }
  dir.gen++;
  res.writeHead(204, { 'Cache-Control': 'no-store' });
  res.end();
}

// ---------- оболочка ----------
function handleIndex(req, res) {
  const file = join(DIST, 'index.html');
  if (!existsSync(file)) {
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' });
    return res.end('Сначала выполните npm run build');
  }
  const html = readFileSync(file);
  const hash = createHash('sha256').update(html).digest('hex').slice(0, 16);
  const gz = (req.headers['accept-encoding'] || '').includes('gzip') && existsSync(file + '.gz');
  const etag = `"${hash}${gz ? '-gz' : ''}"`;
  const headers = {
    'Content-Type': 'text/html; charset=utf-8',
    Vary: 'Accept-Encoding',
    ETag: etag
  };
  if (req.headers['if-none-match'] === etag) {
    res.writeHead(304, headers);
    return res.end();
  }
  const body = gz ? readFileSync(file + '.gz') : html;
  if (gz) headers['Content-Encoding'] = 'gzip';
  headers['Content-Length'] = body.length;
  res.writeHead(200, headers);
  res.end(req.method === 'HEAD' ? undefined : body);
}

// ---------- каркас ----------
async function route(req, res) {
  const u = new URL(req.url, 'http://stand');
  const p = u.pathname;

  // Управление стендом (только для тестов; в релизной оболочке этого нет)
  if (p === '/__test/config' && req.method === 'POST') {
    let body = '';
    req.on('data', c => body += c);
    req.on('end', () => {
      try { Object.assign(config, JSON.parse(body)); } catch { /* игнор */ }
      res.writeHead(204).end();
    });
    return;
  }
  if (p === '/__test/reset' && req.method === 'POST') {
    seed();
    res.writeHead(204).end();
    return;
  }
  if (p === '/__test/log' && req.method === 'GET') {
    return json(res, 200, log);
  }

  // Разовая имитация ошибки следующей API-операции
  if (config.nextError && p.startsWith('/api/')) {
    const e = config.nextError;
    config.nextError = null;
    if (e.headers) await sleep(0);
    return fail(res, e.status, e.error, e.message, e.retryAfter ? { 'Retry-After': e.retryAfter } : undefined);
  }

  if (p === '/' || p === '/index.html') {
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return fail(res, 405, 'method', 'Метод не поддерживается', { Allow: 'GET, HEAD' });
    }
    return handleIndex(req, res);
  }
  if (p === '/api/list') {
    if (req.method !== 'GET') return fail(res, 405, 'method', 'Метод не поддерживается', { Allow: 'GET' });
    return handleList(res, u.searchParams);
  }
  if (p === '/api/dir') {
    if (req.method === 'POST' || req.method === 'DELETE') return handleDirectory(req, res, u.searchParams);
    return fail(res, 405, 'method', 'Метод не поддерживается', { Allow: 'POST, DELETE' });
  }
  if (p === '/api/file') {
    if (req.method === 'GET' || req.method === 'HEAD') return handleFileGet(req, res, u.searchParams);
    if (req.method === 'PUT') return handlePut(req, res, u.searchParams);
    if (req.method === 'PATCH' || req.method === 'DELETE') return handleChange(req, res, u.searchParams);
    return fail(res, 405, 'method', 'Метод не поддерживается', { Allow: 'GET, HEAD, PUT, PATCH, DELETE' });
  }
  fail(res, 404, 'not_found', 'Не найдено');
}

export function createStand() {
  seed();
  return http.createServer((req, res) => {
    const entry = { method: req.method, path: req.url };
    log.push(entry);
    const wh = res.writeHead.bind(res);
    res.writeHead = (status, headers) => { entry.status = status; return wh(status, headers); };
    route(req, res).catch(() => res.destroy());
  });
}

// Запуск: node test/server.js [--port N] [--host H]
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const i = process.argv.indexOf('--port');
  const port = i > 0 ? +process.argv[i + 1] : 8710;
  const hi = process.argv.indexOf('--host');
  const host = hi > 0 ? process.argv[hi + 1] : '127.0.0.1';
  if (!host || host.startsWith('--') || !Number.isInteger(port) || port < 0 || port > 65535) {
    console.error('Использование: node test/server.js [--port N] [--host H]');
    process.exit(1);
  }
  const server = createStand();
  server.listen(port, host, () => {
    const a = server.address();
    const address = a.family === 'IPv6' ? `[${a.address}]` : a.address;
    console.log(`Стенд WEBSRV слушает: http://${address}:${a.port}/`);
    console.log('Откройте адрес в браузере. Остановка — Ctrl+C.');
  });
}
