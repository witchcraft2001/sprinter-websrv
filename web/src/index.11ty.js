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
    return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Sprinter</title><link rel="icon" href="data:,"><style>${css}</style></head><body><header><div class=bar>${svg}<span data-i18n="brand">File navigator</span><div class=langs role=group aria-label="Language" data-i18n-aria="language"><button type=button data-lang="en" lang=en aria-pressed="true" title="English" aria-label="English">🇬🇧</button><button type=button data-lang="ru" lang=ru aria-pressed="false" title="Русский" aria-label="Русский">🇷🇺</button></div></div></header><div class=wrap><aside class=sidebar><nav id=t aria-label="Folders" data-i18n-aria="dirs"></nav></aside><main><div class=crumbs id=c aria-label="Path" data-i18n-aria="path"></div><div class=heading><div><h1 id=n>Sprinter</h1><small id=tt></small></div><button class=upload id=p disabled><span id=pl data-i18n="upload">Upload files</span></button><input hidden id=i type=file multiple></div><section class=panel><div class=toolbar><button class=tool id=nd disabled data-i18n="newdir">New folder</button><button class=tool id=r data-i18n="refresh">Refresh</button><label class=search><input id=f type=search aria-label="Filter by name" data-i18n-aria="filter.name"></label></div><div id=bulk class=toolbar hidden><span id=count></span><button class=tool id=gets data-i18n="getsel">Download selected</button><button class=tool id=dels data-i18n="delsel">Delete selected</button></div><p class=notice id=g aria-live="polite"><table><thead id=sh><tr><th class=pick><input id=all type=checkbox aria-label="Select all listed files" data-i18n-aria="selall" disabled></th><th aria-sort="ascending"><button data-sort=name data-i18n="c.name">Name</button></th><th class=type><button data-sort=type data-i18n="c.type">Type</button></th><th><button data-sort=size data-i18n="c.size">Size</button></th><th class=date><button data-sort=mtime data-i18n="c.mtime">Modified</button></th><th aria-label="Actions" data-i18n-aria="c.action"></th></tr></thead><tbody id=b></tbody></table></section><button class=drop id=d disabled><strong data-i18n="drop">Drop files here</strong><code id=ds>/</code></button><section class=queue aria-label="Transfer queue" data-i18n-aria="queue"><h2 data-i18n="queue">Transfer queue</h2><div id=j></div></section></main></div><dialog id=fd aria-labelledby="ft"><form id=ff><h2 id=ft></h2><p id=fn></p><input id=fe class=nm aria-label="New name" data-i18n-aria="newname" autocomplete="off" spellcheck="false" maxlength="12"><p id=fm role="status"></p><div class=dialog-actions><button id=fc type=button autofocus data-i18n="cancel">Cancel</button><button id=fa></button></div></form></dialog><script>${js}</script></body></html>`;
  }
}
