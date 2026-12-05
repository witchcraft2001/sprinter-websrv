// Выполняет очередь с управляемыми событиями XHR, часами и DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transfer } from '../src/js/queue.js';
import { E } from '../src/js/util.js';

test('скорость и итог отображаются для PUT и GET', async t => {
  let now = 0;
  let request;
  let downloaded = '';
  t.mock.method(globalThis.performance, 'now', () => now);
  class Element {
    by = {};
    bar = {};
    querySelector(selector) { return selector === 'progress' ? this.bar : null; }
    querySelectorAll() { return [{}, this.by]; }
    replaceWith() {}
    append() {}
    click() { downloaded = this.download; }
    remove() {}
  }
  class Xhr {
    upload = {};
    constructor() { request = this; }
    open(method) { this.method = method; }
    setRequestHeader() {}
    send() {}
    getResponseHeader() { return null; }
  }
  const globals = {
    document: { createElement: () => new Element(), body: new Element() },
    XMLHttpRequest: Xhr,
    requestAnimationFrame: f => f()
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { globalThis[key] = old; });
  }
  t.mock.method(globalThis, 'setTimeout', f => f());
  E.j = new Element();
  E.g = new Element();
  const progress = { loaded: 1024, total: 4096, lengthComputable: true };

  const put = { path: '/UPLOAD', name: 'DATA.BIN', orig: 'DATA.BIN', size: 4096, file: new Blob() };
  const putDone = transfer(put);
  now = 1000;
  request.upload.onprogress(progress);
  assert.match(put.els.by.textContent, /25% · 1,0 КиБ\/с$/);
  request.upload.onload();
  assert.equal(put.state, 'save');
  assert.doesNotMatch(put.els.by.textContent, /КиБ\/с/);
  now = 2000;
  request.status = 201;
  request.responseText = '{"path":"/UPLOAD/DATA.BIN","size":4096}';
  request.onload();
  await putDone;
  assert.equal(put.note, 'Средняя 2,0 КиБ/с');

  const get = { path: '/', name: 'COPY.BIN', orig: 'COPY.BIN', size: 4096, download: true };
  const getDone = transfer(get);
  now = 3000;
  request.onprogress(progress);
  assert.match(get.els.by.textContent, /25% · 1,0 КиБ\/с$/);
  request.status = 200;
  request.response = new Blob([new Uint8Array(4096)]);
  now = 4000;
  await request.onload();
  await getDone;
  assert.equal(downloaded, 'COPY.BIN');
  assert.equal(get.note, 'Средняя 2,0 КиБ/с');
});

test('сортировка списка по столбцам с каталогами в начале', async () => {
  const { compareEntries } = await import('../src/js/nav.js');
  const entries = [
    { name: 'F10.MOD', kind: 'file', size: 1, mtime: null },
    { name: 'F2.EXE', kind: 'file', size: 100, mtime: '2026-04-28T00:03:00' },
    { name: 'F1.MOD', kind: 'file', size: 10, mtime: '2026-05-03T12:00:00' },
    { name: 'DIR', kind: 'dir', size: null }
  ];
  const order = (key, direction) => entries.slice()
    .sort((a, b) => compareEntries(a, b, key, direction)).map(e => e.name);
  assert.deepEqual(order('name', 1), ['DIR', 'F1.MOD', 'F2.EXE', 'F10.MOD']);
  assert.deepEqual(order('size', -1), ['DIR', 'F2.EXE', 'F1.MOD', 'F10.MOD']);
  assert.deepEqual(order('mtime', -1), ['DIR', 'F1.MOD', 'F2.EXE', 'F10.MOD']);
  assert.deepEqual(order('type', -1), ['DIR', 'F2.EXE', 'F1.MOD', 'F10.MOD']);
});

test('в таблицу и дерево попадают все каталоги, включая следующие страницы', async t => {
  const api = await import('../src/js/api.js');
  const nav = await import('../src/js/nav.js');
  const globals = { document: {}, location: {hash: ''}, addEventListener() {} };
  for (const [key, value] of Object.entries(globals)) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { globalThis[key] = old; });
  }
  for (const key of ['t', 'n', 'tt', 'c', 'b', 'h', 'f', 'r', 'm', 'g', 'p', 'd', 'nd', 'pl', 'ds']) {
    E[key] = { value: '', setAttribute() {} };
  }
  const cursors = [];
  const pending = [];
  t.mock.method(globalThis, 'fetch', url => new Promise(resolve => {
    const cursor = new URL(url, 'http://sprinter').searchParams.get('cursor');
    cursors.push(cursor);
    pending.push(resolve);
  }));
  const page = (names, next) => ({ ok: true, json: async () => ({
    path: '/', writable: true, next,
    entries: names.map(name => ({ name, kind: 'dir', size: null, mtime: null }))
  }) });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  api.initChannel({ nav: nav.nav, job: () => null, drain: nav.drain });
  nav.initNav();
  pending.shift()(page(['NET2', 'NET3', ...Array.from({length: 30}, (_, i) => 'F' + i)], 'second'));
  await tick();
  assert.deepEqual(cursors, [null, 'second']);
  assert.match(E.tt.textContent, /Дочитываю/);
  assert.doesNotMatch(E.t.innerHTML, /NET4/);
  pending.shift()(page(['NET1', 'NET4'], null));
  await tick();
  assert.equal(nav.curDir().entries.length, 34);
  for (const name of ['NET1', 'NET2', 'NET3', 'NET4']) {
    assert.ok(E.t.innerHTML.includes('data-p="/' + name + '"'));
    assert.ok(E.b.innerHTML.includes('data-p="/' + name + '"'));
  }
  assert.equal(E.tt.textContent, 'Каталогов: 34 · Файлов: 0');
  assert.equal(E.m.hidden, true);
});

test('совпавшее имя остаётся прежним до выбора перезаписи или переименования', async t => {
  const api = await import('../src/js/api.js');
  const nav = await import('../src/js/nav.js');
  const queue = await import('../src/js/queue.js');
  let row;
  const requests = [];
  class Upload {
    upload = {};
    headers = {};
    open(method, url) { this.url = url; }
    setRequestHeader(key, value) { this.headers[key] = value; }
    send() { requests.push(this); }
    respond(status, body) {
      this.status = status;
      this.responseText = JSON.stringify(body);
      this.onload();
    }
  }
  const globals = {
    document: {createElement: () => ({
      replaceWith: next => { row = next; },
      querySelector: () => ({}),
      querySelectorAll: () => [{}, {}]
    })},
    location: {hash: ''},
    addEventListener() {},
    XMLHttpRequest: Upload
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { globalThis[key] = old; });
  }
  for (const key of ['t', 'n', 'tt', 'c', 'b', 'h', 'f', 'm', 'g', 'p', 'd', 'nd', 'pl', 'ds']) {
    E[key] = {value: '', setAttribute() {}};
  }
  E.j = {querySelector: () => null, append: next => { row = next; }};
  t.mock.method(globalThis, 'fetch', async () => ({ok: true, json: async () => ({
    path: '/', writable: true, next: null, entries: [{name: 'KEEP.BIN', kind: 'file', size: 4}]
  })}));
  api.initChannel({nav: nav.nav, job: queue.nextJob, transfer: queue.transfer, drain: nav.drain});
  nav.initNav();
  const tick = () => new Promise(resolve => setImmediate(resolve));
  await tick();

  queue.addFiles([new File(['abc'], 'KEEP.BIN')]);
  assert.equal(requests.length, 0);
  assert.match(row.innerHTML, /Перезаписать.*Переименовать/);
  assert.doesNotMatch(row.innerHTML, /KEEP~1/);
  const action = a => queue.onQueue({dataset: {a, id: row.innerHTML.match(/data-id="(\d+)"/)[1]}});
  action('overwrite');
  const first = requests[0];
  assert.equal(first.headers['X-Sprinter-Overwrite'], '1');
  assert.match(first.url, /KEEP\.BIN$/);
  first.respond(200, {path: '/KEEP.BIN', size: 3});
  await tick();
  assert.match(row.innerHTML, /Готово/);

  queue.addFiles([new File(['d'], 'UNSEEN.BIN')]);
  const second = requests[1];
  assert.equal(second.headers['X-Sprinter-Overwrite'], undefined);
  second.respond(409, {error: 'exists'});
  await tick();
  assert.match(row.innerHTML, /Перезаписать.*Переименовать/);
  action('saveas');
  assert.match(row.innerHTML, /aria-label="Имя файла"/);
  assert.equal(requests.length, 2);
});
