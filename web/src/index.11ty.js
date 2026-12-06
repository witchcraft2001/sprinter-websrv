import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const here = dirname(fileURLToPath(import.meta.url));
const read = p => readFileSync(join(here, p), 'utf8');

export default class {
  data() {
    return { permalink: 'index.html' };
  }
  render() {
    const css = read('../.assets/app.css');
    const js = read('../.assets/app.js');
    const svg = read('../../concept/sprinter.min.svg');
    return `<!doctype html><html lang="ru"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sprinter</title><link rel="icon" href="data:,"><style>${css}</style></head><body><header><div class="bar">${svg}<span>Файловый навигатор</span></div></header><div class="wrap"><aside class="sidebar"><div class="cap">Устройство</div><div class="device"><b>ZX Sprinter</b><br><small>Estex DSS</small></div><div class="cap">Каталоги диска</div><nav id="t" aria-label="Каталоги"></nav><div class="sidefoot">Опубликованный корень<br><b>/</b></div></aside><main><div class="crumbs" id="c" aria-label="Путь"></div><div class="heading"><div><h1 id="n">Sprinter</h1><small id="tt"></small></div><button class="upload" id="p" disabled><span id="pl">Отправить файлы</span></button><input hidden id="i" type="file" multiple></div><section class="panel"><div class="toolbar"><b>Содержимое</b><button class="tool" id="nd" disabled>Новый каталог</button><button class="tool" id="r">Обновить</button><button class="tool" id="m" hidden>Ещё</button><label class="search"><input id="f" type="search" aria-label="Фильтр по имени" placeholder="Фильтр по имени"></label></div><div id="bulk" class="toolbar" hidden><span id="count"></span><button class="tool" id="gets">Скачать выбранные</button><button class="tool" id="dels">Удалить выбранные</button></div><p class="notice" id="g" aria-live="polite"></p><table><thead id="sh"><tr><th class="pick"><input id="all" type="checkbox" aria-label="Выбрать все показанные файлы" disabled></th><th aria-sort="ascending"><button data-sort="name">Имя</button></th><th class="type"><button data-sort="type">Тип</button></th><th><button data-sort="size">Размер</button></th><th class="date"><button data-sort="mtime">Изменён</button></th><th aria-label="Действие"></th></tr></thead><tbody id="b"></tbody></table></section><button class="drop" id="d" disabled><strong>Перетащите файлы сюда</strong><code id="ds">/</code></button><section class="queue" aria-label="Очередь передачи"><h2>Очередь передачи</h2><div id="j"></div></section></main></div><dialog id="fd" aria-labelledby="ft"><form id="ff"><h2 id="ft"></h2><p id="fn"></p><input id="fe" class="nm" aria-label="Новое имя" autocomplete="off" spellcheck="false" maxlength="12"><p id="fm" role="status"></p><div class="dialog-actions"><button id="fc" type="button" autofocus>Отмена</button><button id="fa"></button></div></form></dialog><script>${js}</script></body></html>`;
  }
}
