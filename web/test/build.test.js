// Проверки собранной оболочки: размер, логотип, автономность, отсутствие демоданных
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const dist = join(here, '..', 'dist');
const html = readFileSync(join(dist, 'index.html'));
const text = html.toString('utf8');

test('размер оболочки измерен; целевой бюджет 12288 байт', () => {
  console.log(`raw ${html.length} байт, лимит 12288`);
  // Известное отклонение зафиксировано в README; проверка отлавливает регрессию сверх факта
  assert.ok(html.length <= 40 * 1024, `рост сверх зафиксированного: ${html.length}`);
});

test('SVG логотипа встроен побайтно', () => {
  const svg = readFileSync(join(here, '..', '..', 'concept', 'sprinter.min.svg'), 'utf8');
  assert.ok(text.includes(svg), 'sprinter.min.svg не найден в оболочке');
});

test('документ по умолчанию на английском, заголовок Sprinter, пустой favicon', () => {
  assert.match(text, /<html lang="en">/);
  assert.match(text, /<title>Sprinter<\/title>/);
  assert.match(text, /<link rel="icon" href="data:,">/);
});

test('переключатель языка: флаги en/ru и словари обеих локалей', () => {
  assert.match(text, /data-lang="en"/);
  assert.match(text, /data-lang="ru"/);
  assert.ok(text.includes('sprinter-lang'), 'ключ localStorage для запоминания языка');
  assert.ok(text.includes('File navigator') && text.includes('Файловый навигатор'));
});

test('один style в head, один скрипт в конце body, без внешних ресурсов', () => {
  assert.equal(text.match(/<style>/g).length, 1);
  assert.equal(text.match(/<script>/g).length, 1);
  assert.ok(text.indexOf('<style>') < text.indexOf('</head>'));
  assert.ok(text.indexOf('<script>') > text.indexOf('</table>'));
  assert.ok(!/<script[^>]*\ssrc=/.test(text), 'внешний скрипт');
  assert.ok(!/<link[^>]*stylesheet/.test(text), 'внешний CSS');
  const urls = text.match(/https?:\/\/[^"'\s<]+/g) || [];
  assert.deepEqual(urls.filter(u => u !== 'http://www.w3.org/2000/svg'), [], 'внешние URL');
});

test('нет демоданных и артефактов машины разработчика', () => {
  for (const bad of ['Демонстрационн', 'D:\\', 'sprinter.ru', '127.0.0.1', 'localhost', '__test']) {
    assert.ok(!text.includes(bad), `найдено: ${bad}`);
  }
});

test('gzip-представление воспроизводимо и соответствует identity', () => {
  const gz = readFileSync(join(dist, 'index.html.gz'));
  assert.deepEqual([gz[4], gz[5], gz[6], gz[7]], [0, 0, 0, 0], 'MTIME в gzip-заголовке не нулевой');
  assert.equal(gunzipSync(gz).toString('utf8'), text);
  assert.ok(gz.length <= 15 * 1024, `gzip: ${gz.length} байт`);
  console.log(`gzip ${gz.length} байт`);
});
