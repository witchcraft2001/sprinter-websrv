// Проверки контракта HTTP на тестовом стенде: список, пагинация, курсоры,
// PUT со всеми исходами, скачивание и двоичная целостность.
import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createStand } from './server.js';

let server, base;

before(async () => {
  server = createStand();
  await new Promise(r => server.listen(0, '127.0.0.1', r));
  base = `http://127.0.0.1:${server.address().port}`;
});

after(() => server.close());

const cfg = body => fetch(base + '/__test/config', { method: 'POST', body: JSON.stringify(body) });
const sha = b => createHash('sha256').update(b).digest('hex');
const put = (path, body, headers = {}) =>
  fetch(base + '/api/file?path=' + encodeURIComponent(path), {
    method: 'PUT',
    headers: { 'X-Sprinter-Request': '1', 'Content-Type': 'application/octet-stream', ...headers },
    body
  });

test('оболочка: ETag, 304, Vary и gzip-представление', async () => {
  const r1 = await fetch(base + '/');
  assert.equal(r1.status, 200);
  const etag = r1.headers.get('etag');
  assert.ok(etag);
  assert.match(r1.headers.get('vary'), /Accept-Encoding/);
  const r2 = await fetch(base + '/', { headers: { 'If-None-Match': etag } });
  assert.equal(r2.status, 304);
  const r3 = await fetch(base + '/', { headers: { 'Accept-Encoding': 'gzip', 'If-None-Match': etag.replace('"', '"').replace('-gz', '') } });
  // gzip-представление имеет свой ETag
  const rz = await fetch(base + '/', { headers: { 'Accept-Encoding': 'gzip' }, redirect: 'manual' });
  assert.ok(rz.headers.get('etag').endsWith('-gz"'));
});

test('список корня и вложенного каталога', async () => {
  const r = await fetch(base + '/api/list?path=' + encodeURIComponent('/'));
  assert.equal(r.status, 200);
  assert.match(r.headers.get('cache-control'), /no-store/);
  const d = await r.json();
  assert.equal(d.path, '/');
  assert.equal(d.writable, true);
  assert.ok(d.entries.some(e => e.name === 'GAMES' && e.kind === 'dir'));
  assert.equal(d.next, null);

  const r2 = await fetch(base + '/api/list?path=' + encodeURIComponent('/GAMES'));
  const d2 = await r2.json();
  assert.ok(d2.entries.some(e => e.name === 'MENU.MOD' && e.size === 183224));
});

test('пагинация 100 записей страницами по 32 и порядок выдачи', async () => {
  let cursor = null, all = [];
  for (let page = 0; ; page++) {
    const q = 'path=' + encodeURIComponent('/BIG') + (cursor ? '&cursor=' + encodeURIComponent(cursor) : '');
    const r = await fetch(base + '/api/list?' + q);
    assert.equal(r.status, 200);
    const d = await r.json();
    all = all.concat(d.entries.map(e => e.name));
    cursor = d.next;
    if (!cursor) break;
    assert.ok(d.entries.length <= 32);
  }
  assert.equal(all.length, 100);
  assert.equal(all[0], 'F001.BIN');
  assert.equal(all[99], 'F100.BIN');
});

test('409 stale_cursor после публикации файла в каталоге', async () => {
  const r1 = await fetch(base + '/api/list?path=' + encodeURIComponent('/BIG'));
  const { next } = await r1.json();
  const r2 = await put('/BIG/NEWFILE.BIN', Buffer.alloc(10));
  assert.equal(r2.status, 201);
  const r3 = await fetch(base + '/api/list?path=' + encodeURIComponent('/BIG') + '&cursor=' + encodeURIComponent(next));
  assert.equal(r3.status, 409);
  const body = await r3.json();
  assert.equal(body.error, 'stale_cursor');
});

test('PUT: круговая целостность 0, 1, 65535, 65536 байт и 4 МиБ', async () => {
  for (const size of [0, 1, 65535, 65536, 4 * 1024 * 1024]) {
    const src = Buffer.alloc(size);
    for (let i = 0; i < size; i++) src[i] = (i * 17 + size) & 255;
    const name = `T${size}.BIN`.slice(0, 12);
    const rp = await put('/GAMES/' + name, src);
    assert.equal(rp.status, 201, 'PUT ' + size);
    const ack = await rp.json();
    assert.equal(ack.size, size);
    const rg = await fetch(base + '/api/file?path=' + encodeURIComponent(ack.path));
    assert.equal(rg.status, 200);
    const got = Buffer.from(await rg.arrayBuffer());
    assert.equal(sha(got), sha(src), 'SHA-256 не совпал для ' + size);
  }
});

test('PUT с кириллическим именем 8.3 и канонизация регистра', async () => {
  const rp = await put('/GAMES/Проба.txt', Buffer.from('привет'));
  assert.equal(rp.status, 201);
  const ack = await rp.json();
  assert.equal(ack.path, '/GAMES/ПРОБА.TXT');
  const rl = await fetch(base + '/api/list?path=' + encodeURIComponent('/GAMES'));
  const d = await rl.json();
  assert.ok(d.entries.some(e => e.name === 'ПРОБА.TXT'));
});

test('PUT: 409 exists, 400 invalid_name, 403 без заголовка приложения, 404 каталога', async () => {
  let r = await put('/GAMES/CHESS.EXE', Buffer.alloc(1));
  assert.equal(r.status, 409);
  assert.equal((await r.json()).error, 'exists');

  r = await put('/GAMES/too-long-name.bin', Buffer.alloc(1));
  assert.equal(r.status, 400);
  assert.equal((await r.json()).error, 'invalid_name');

  r = await fetch(base + '/api/file?path=' + encodeURIComponent('/GAMES/X.BIN'), { method: 'PUT', body: Buffer.alloc(1) });
  assert.equal(r.status, 403);
  assert.equal((await r.json()).error, 'forbidden');

  r = await put('/NOSUCH/X.BIN', Buffer.alloc(1));
  assert.equal(r.status, 404);
});

test('режим read_only: список доступен, PUT запрещён', async () => {
  await cfg({ readOnly: true });
  const rl = await fetch(base + '/api/list?path=' + encodeURIComponent('/'));
  assert.equal((await rl.json()).writable, false);
  const rp = await put('/GAMES/ROTEST.BIN', Buffer.alloc(1));
  assert.equal(rp.status, 403);
  assert.equal((await rp.json()).error, 'read_only');
  await cfg({ readOnly: false });
});

test('HEAD /api/file: заголовки GET без тела', async () => {
  const r = await fetch(base + '/api/file?path=' + encodeURIComponent('/GAMES/MENU.MOD'), { method: 'HEAD' });
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-length'), '183224');
  assert.match(r.headers.get('content-disposition'), /attachment/);
  assert.match(r.headers.get('content-disposition'), /filename\*=UTF-8''/);
  assert.equal(r.headers.get('x-content-type-options'), 'nosniff');
  assert.equal((await r.arrayBuffer()).byteLength, 0);
});

test('скачивание: исходные байты и Content-Disposition', async () => {
  const r = await fetch(base + '/api/file?path=' + encodeURIComponent('/GAMES/CHESS.EXE'));
  assert.equal(r.status, 200);
  assert.equal(r.headers.get('content-type'), 'application/octet-stream');
  const got = Buffer.from(await r.arrayBuffer());
  assert.equal(got.length, 45680);
  assert.equal(got[0], 7); // образец заполнен (i*31+7)&255
  assert.equal(got[1], 38);
});

test('разовая ошибка стенда и задержки не ломают следующие запросы', async () => {
  await cfg({ nextError: { status: 503, error: 'busy', message: 'Sprinter занят' } });
  let r = await fetch(base + '/api/list?path=' + encodeURIComponent('/'));
  assert.equal(r.status, 503);
  r = await fetch(base + '/api/list?path=' + encodeURIComponent('/'));
  assert.equal(r.status, 200);
  await cfg({ delayList: 50, delayPutResponse: 50 });
  r = await fetch(base + '/api/list?path=' + encodeURIComponent('/'));
  assert.equal(r.status, 200);
  await cfg({ delayList: 0, delayPutResponse: 0 });
});

test('некорректные маршруты: 404 и 405 с Allow', async () => {
  let r = await fetch(base + '/api/unknown');
  assert.equal(r.status, 404);
  r = await fetch(base + '/api/list', { method: 'POST' });
  assert.equal(r.status, 405);
  assert.equal(r.headers.get('allow'), 'GET');
});

test('журнал стенда фиксирует запросы', async () => {
  await fetch(base + '/api/list?path=' + encodeURIComponent('/EMPTY'));
  const r = await fetch(base + '/__test/log');
  const log = await r.json();
  assert.ok(log.some(e => e.path && e.path.startsWith('/api/list') && e.status === 200));
});

test('переименование и удаление обычного файла', async () => {
  const src = '/EMPTY/OLD.BIN';
  const dest = '/EMPTY/НОВЫЙ.BIN';
  const data = Buffer.from([0, 1, 255, 42]);
  const endpoint = path => base + '/api/file?' + new URLSearchParams({ path });
  const change = (method, path, name, headers = {}) => {
    const q = new URLSearchParams({ path });
    if (name != null) q.set('name', name);
    return fetch(base + '/api/file?' + q, {
      method, headers: { 'X-Sprinter-Request': '1', ...headers }
    });
  };
  assert.equal((await put(src, data)).status, 201);
  assert.equal((await change('PATCH', src, '../NEW.BIN')).status, 400);
  assert.equal((await change('PATCH', src, 'НОВЫЙ.BIN')).status, 204);
  assert.equal((await fetch(endpoint(src))).status, 404);
  assert.deepEqual(Buffer.from(await (await fetch(endpoint(dest))).arrayBuffer()), data);
  assert.equal((await change('DELETE', dest, null, { Origin: 'http://example.org' })).status, 403);
  assert.equal((await change('DELETE', '/EMPTY')).status, 404);
  assert.equal((await change('DELETE', dest)).status, 204);
  assert.equal((await fetch(endpoint(dest))).status, 404);
});
