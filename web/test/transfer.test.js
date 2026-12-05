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
