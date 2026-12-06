// Выполняет очередь с управляемыми событиями XHR, часами и DOM.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { transfer } from '../src/js/queue.js';
import { E } from '../src/js/util.js';
import { setLang } from '../src/js/i18n.js';

// Проверки исторически смотрят на русские подписи интерфейса
setLang('ru');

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
  assert.match(put.row.innerHTML, /Средняя 2,0 КиБ\/с/);
  setLang('en');
  assert.equal(put.note(), 'Average 2.0 KiB/s');
  setLang('ru');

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
  assert.match(get.row.innerHTML, /Средняя 2,0 КиБ\/с/);
});

test('коды ошибок сервера показываются на языке интерфейса', async () => {
  const api = await import('../src/js/api.js');
  const body = { error: 'read_only', message: 'Серверный текст' };
  const e = api.err(403, body);
  assert.equal(e.code, 'read_only');
  assert.equal(e.message, 'Только чтение');
  setLang('en');
  assert.equal(e.code, 'read_only');
  assert.equal(e.message, 'Read-only');
  // Неизвестный словарю код — текст сервера как есть
  assert.equal(api.err(500, { error: 'strange', message: 'Server text' }).message, 'Server text');
  assert.equal(api.err(500, { message: {unexpected: true} }).message, 'HTTP error 500');
  setLang('ru');
});

test('язык восстанавливается из хранилища и обновляет атрибуты', async t => {
  const { initI18n, lang } = await import('../src/js/i18n.js');
  const oldDocument = globalThis.document;
  const storage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const values = new Map([['sprinter-lang', 'en']]);
  const label = {dataset: {i18nAria: 'language'}, setAttribute(key, value) { this[key] = value; }};
  const ru = {dataset: {lang: 'ru'}, setAttribute(key, value) { this[key] = value; }};
  const en = {...ru, dataset: {lang: 'en'}};
  globalThis.document = {documentElement: {}, querySelectorAll: q => ({
    '[data-i18n-aria]': [label], '[data-lang]': [en, ru]
  })[q] || []};
  Object.defineProperty(globalThis, 'localStorage', {configurable: true, value: {
    getItem: key => values.get(key), setItem: (key, value) => values.set(key, value)
  }});
  t.after(() => {
    globalThis.document = oldDocument;
    if (storage) Object.defineProperty(globalThis, 'localStorage', storage);
    else delete globalThis.localStorage;
    setLang('ru');
  });
  initI18n();
  assert.equal(lang(), 'en');
  assert.equal(label['aria-label'], 'Language');
  ru.onclick();
  assert.equal(document.documentElement.lang, 'ru');
  assert.equal(ru['aria-pressed'], true);
  assert.equal(en['aria-pressed'], false);
  assert.equal(values.get('sprinter-lang'), 'ru');
  setLang('constructor');
  assert.equal(lang(), 'ru');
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
  for (const key of ['t', 'n', 'tt', 'c', 'b', 'h', 'f', 'r', 'm', 'g', 'p', 'd', 'nd', 'pl', 'ds', 'all', 'bulk', 'dels', 'count']) {
    E[key] = { value: '', setAttribute() {}, querySelectorAll: () => [] };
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
  assert.doesNotMatch(E.b.innerHTML, /Повторить/);
});

test('диски в навигации видны только в режиме выбора тома', async t => {
  const api = await import('../src/js/api.js');
  const nav = await import('../src/js/nav.js');
  let changeHash;
  const globals = { document: {}, location: {hash: '#/c%3a/GAMES'}, addEventListener: (_, fn) => { changeHash = fn; } };
  for (const [key, value] of Object.entries(globals)) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { globalThis[key] = old; });
  }
  for (const key of ['t', 'n', 'tt', 'c', 'b', 'f', 'g', 'p', 'd', 'nd', 'pl', 'ds', 'all', 'bulk', 'dels', 'count']) {
    E[key] = { value: '', setAttribute() {}, querySelectorAll: () => [] };
  }
  let fixed = false;
  const paths = [];
  t.mock.method(globalThis, 'fetch', async url => {
    const path = new URL(url, 'http://sprinter').searchParams.get('path');
    paths.push(path);
    const names = path === '/' && !fixed ? ['C:', 'F:'] : [path === '/F:' ? 'BACKUP' : 'DATA'];
    return {ok: true, json: async () => ({path, writable: fixed || path !== '/', next: null,
      entries: names.map(name => ({name, kind: 'dir'})), drives: fixed ? undefined : 'CF'})};
  });
  const tick = () => new Promise(resolve => setImmediate(resolve));
  api.initChannel({nav: nav.nav, job: () => null, drain: nav.drain});
  nav.initNav();
  await tick();
  assert.deepEqual(paths, ['/C:/GAMES']);
  assert.match(E.c.innerHTML, /<option selected>C:<\/option><option>F:<\/option>/);
  assert.doesNotMatch(E.c.innerHTML, /<option>[ABDE]:/);
  assert.equal(nav.uploadTarget(), '/C:/GAMES');

  E.c.onchange({target: {value: 'F:'}});
  changeHash();
  await tick();
  assert.equal(paths.at(-1), '/F:');
  assert.equal(nav.uploadTarget(), '/F:');
  assert.match(E.b.innerHTML, /data-p="\/F:\/BACKUP"/);

  E.c.onchange({target: {value: ''}});
  changeHash();
  await tick();
  assert.equal(nav.uploadTarget(), null);
  assert.match(E.b.innerHTML, /data-p="\/C:"/);
  assert.match(E.b.innerHTML, /data-p="\/F:"/);

  fixed = true;
  nav.refresh();
  await tick();
  assert.doesNotMatch(E.c.innerHTML, /<select/);
  assert.equal(nav.uploadTarget(), '/');

  let rejectListing;
  t.mock.method(globalThis, 'fetch', url => new Promise(resolve => {
    paths.push(new URL(url, 'http://sprinter').searchParams.get('path'));
    rejectListing = () => resolve({status: 404, json: async () => ({error: 'not_found'})});
  }));
  location.hash = '#/MISSING';
  changeHash();
  const count = paths.length;
  setLang('en');
  nav.relocalize();
  assert.match(E.b.innerHTML, /Loading folder/);
  rejectListing();
  await tick();
  assert.match(E.b.innerHTML, /File not found/);
  setLang('ru');
  nav.relocalize();
  assert.match(E.b.innerHTML, /Файл не найден.*Повторить/);
  assert.equal(paths.length, count);
});

test('совпавшее имя остаётся прежним до выбора перезаписи или переименования', async t => {
  const api = await import('../src/js/api.js');
  const nav = await import('../src/js/nav.js');
  const queue = await import('../src/js/queue.js');
  let row;
  const requests = [];
  let reads = 0, failedReads = 0, size = 4;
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
    document: {createElement: () => {
      const input = {value: '', setSelectionRange() {}};
      return {
        replaceWith: next => { row = next; },
        querySelector: s => s === 'input' ? input : {},
        querySelectorAll: () => [{}, {}]
      };
    }},
    location: {hash: ''},
    addEventListener() {},
    XMLHttpRequest: Upload
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { globalThis[key] = old; });
  }
  for (const key of ['t', 'n', 'tt', 'c', 'b', 'h', 'f', 'm', 'g', 'p', 'd', 'nd', 'pl', 'ds', 'all', 'bulk', 'dels', 'count']) {
    E[key] = {value: '', setAttribute() {}, querySelectorAll: () => []};
  }
  E.j = {querySelector: () => null, append: next => { row = next; }};
  t.mock.method(globalThis, 'setTimeout', fn => fn());
  t.mock.method(globalThis, 'fetch', async () => {
    reads++;
    if (failedReads === 2) {
      failedReads--;
      return {ok: true, json: async () => { throw new TypeError('Incomplete body'); }};
    }
    if (failedReads) { failedReads--; throw new TypeError('Network error'); }
    return {ok: true, json: async () => ({
      path: '/', writable: true, next: null, entries: [{name: 'KEEP.BIN', kind: 'file', size}]
    })};
  });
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
  failedReads = 1;
  size = 3;
  first.respond(200, {path: '/KEEP.BIN', size: 3});
  await tick();
  assert.match(row.innerHTML, /Готово/);
  assert.equal(reads, 3);
  assert.equal(requests.length, 1);
  assert.equal(nav.curDir().entries[0].size, 3);

  failedReads = 2;
  nav.refresh();
  await tick();
  assert.equal(reads, 5);
  assert.match(E.b.innerHTML, /KEEP\.BIN/);
  assert.match(E.b.innerHTML, /Повторить/);
  setLang('en');
  nav.relocalize();
  queue.relocalize();
  assert.match(E.b.innerHTML, /No response received.*Retry/);
  assert.match(row.innerHTML, /Done · Average/);
  assert.equal(reads, 5);
  setLang('ru');
  nav.refresh();
  await tick();
  assert.doesNotMatch(E.b.innerHTML, /Повторить/);
  assert.equal(E.g.textContent, '');

  queue.addFiles([new File(['d'], 'UNSEEN.BIN')]);
  const second = requests[1];
  assert.equal(second.headers['X-Sprinter-Overwrite'], undefined);
  second.respond(409, {error: 'exists'});
  await tick();
  assert.match(row.innerHTML, /Перезаписать.*Переименовать/);
  action('saveas');
  assert.match(row.innerHTML, /aria-label="Имя файла"/);
  row.querySelector('input').value = 'CUSTOM.BIN';
  setLang('en');
  queue.relocalize();
  assert.match(row.innerHTML, /aria-label="File name"/);
  assert.equal(row.querySelector('input').value, 'CUSTOM.BIN');
  setLang('ru');
  action('skip');
  assert.equal(requests.length, 2);
});

test('групповые действия используют только отмеченные файлы', async t => {
  const ids = 'all b bulk c count d dels ds f fa fc fd fe ff fm fn ft g gets h i j m n nd p pl r sh t tt';
  let boxes = [];
  class Element {
    classList = { toggle() {} };
    value = '';
    set innerHTML(html) {
      if (this.id !== 'b') return;
      boxes = [...html.matchAll(/data-pick="([^"]+)" aria-label="[^"]+"( checked)?>/g)]
        .map(([, pick, checked]) => ({ dataset: {pick}, checked: Boolean(checked) }));
    }
    querySelector() { return this.id ? null : {}; }
    querySelectorAll(s) {
      if (this.id !== 'b') return [{}, {}];
      return s.endsWith(':checked') ? boxes.filter(b => b.checked) : boxes;
    }
    append() {}
    replaceChildren() {}
    replaceWith() {}
    setAttribute() {}
    showModal() { this.open = true; }
    close() { this.open = false; }
    focus() {}
    click() {}
    remove() {}
  }
  const elements = ids.split(' ').map(id => Object.assign(new Element(), {id}));
  const downloads = [];
  class Download {
    open(method, url) { this.path = new URL(url,'http://sprinter').searchParams.get('path'); }
    send() { downloads.push(this); }
    getResponseHeader() { return '1'; }
    complete() {
      this.status = 200;
      this.response = new Blob(['a']);
      return this.onload();
    }
  }
  let route;
  const globals = {
    document: { querySelectorAll: s => s === '[id]' ? elements : [],
      createElement: () => new Element(), body: new Element() },
    location: {hash: ''}, addEventListener: (_, fn) => { route = fn; }, XMLHttpRequest: Download
  };
  for (const [key, value] of Object.entries(globals)) {
    const old = globalThis[key];
    globalThis[key] = value;
    t.after(() => { globalThis[key] = old; });
  }
  const files = ['ALPHA.BIN', 'BETA.BIN', 'OTHER.TXT'];
  const deletes = [];
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const path = new URL(url, 'http://sprinter').searchParams.get('path');
    if (options.method === 'DELETE') {
      deletes.push(path);
      if (path === '/BETA.BIN') return {status: 403, json: async () => ({error: 'read_only'})};
      files.splice(files.indexOf(path.slice(1)), 1);
      return {status: 204};
    }
    return {ok: true, json: async () => ({
      path, writable: path === '/', next: null,
      entries: [{name: 'RO', kind: 'dir'}, ...files.map(name => ({name, kind: 'file', size: 1}))]
    })};
  });
  t.mock.method(URL, 'createObjectURL', () => 'blob:fixture');
  t.mock.method(globalThis, 'setTimeout', () => 0);
  await import('../src/js/main.js');
  const tick = () => new Promise(resolve => setImmediate(resolve));
  await tick();
  assert.equal(boxes.length, 3);
  boxes[0].checked = true;
  E.b.onchange({target: boxes[0]});
  assert.equal(E.all.indeterminate, true);

  E.f.value = '.BIN';
  E.f.oninput();
  E.all.checked = true;
  E.all.onchange();
  assert.equal(E.count.textContent, 'Выбрано: 2');
  E.gets.onclick();
  assert.deepEqual(downloads.map(x => x.path), ['/ALPHA.BIN']);
  await downloads[0].complete();
  await tick();
  assert.deepEqual(downloads.map(x => x.path), ['/ALPHA.BIN', '/BETA.BIN']);
  await downloads[1].complete();
  await tick();

  E.dels.onclick();
  assert.match(E.fn.textContent, /ALPHA\.BIN, BETA\.BIN/);
  setLang('en');
  assert.match(E.ft.textContent, /Delete selected files/);
  assert.match(E.fn.textContent, /Delete files \(2\).*ALPHA\.BIN, BETA\.BIN/);
  assert.equal(E.fd.open, true);
  setLang('ru');
  E.fc.onclick();
  assert.deepEqual(deletes, []);
  E.dels.onclick();
  await E.ff.onsubmit({preventDefault() {}});
  await tick();
  assert.deepEqual(deletes, ['/ALPHA.BIN', '/BETA.BIN']);
  assert.match(E.g.textContent, /Удалено: 1 из 2.*BETA\.BIN/);
  setLang('en');
  assert.match(E.g.textContent, /Deleted: 1 of 2.*BETA\.BIN/);
  setLang('ru');

  globalThis.location.hash = '#/RO';
  route();
  await tick();
  assert.equal(E.bulk.hidden, true);
  assert.equal(E.dels.disabled, true);
});
