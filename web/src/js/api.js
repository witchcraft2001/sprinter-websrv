// Запросы к API и единый планировщик канала:
// приложение никогда не выполняет два запроса к Sprinter одновременно.
// WEBSRV присылает только код error; message (если есть) — запасной вариант
// для неизвестных кодов, известные коды показываются на языке интерфейса.
import { msg, t } from './i18n.js';
const problem = (format, code, status) => {
  const e = Error();
  Object.defineProperty(e, 'message', { get: format });
  e.code = code;
  e.status = status;
  return e;
};
export const err = (status, body) => {
  const code = typeof body?.error === 'string' ? body.error : '';
  const fallback = typeof body?.message === 'string' && body.message;
  return problem(() => t('e.' + code) || fallback || t('e.http', status), code, status);
};

// Для чтения каталога допустим один повтор при занятости или обрыве соединения.
export async function list(path, cursor) {
  const q = new URLSearchParams({ path });
  if (cursor != null) q.set('cursor', cursor);
  for (let a = 0; ; a++) {
    const r = await fetch('/api/list?' + q, { cache: 'no-store' }).catch(() => null);
    if (r?.ok) {
      try {
        const data = await r.json();
        if (data?.path !== path || !Array.isArray(data.entries)) throw new SyntaxError();
        return data;
      } catch (e) { if (e instanceof SyntaxError) throw problem(msg('e.badjson')); }
    } else if (r && (r.status !== 503 || a)) {
      throw err(r.status, await r.json().catch(() => 0));
    }
    if (a) throw problem(msg('e.nodata'));
    const h = r?.status === 503 && parseFloat(r.headers.get('Retry-After'));
    await new Promise(z => setTimeout(z, h > 0 ? Math.min(h, 30) * 1e3 : 1e3));
  }
}

// ---- планировщик: навигация имеет приоритет над следующим PUT ----
let navReq, active, H;
const changes = [];

export const initChannel = h => { H = h; };
export const busy = () => active;
export const navPending = () => !!navReq;
export const requestNav = r => { navReq = r; kick(); };

// Изменения файлов используют тот же канал, что навигация и передачи.
export const change = (resource, method, path, name) => new Promise((resolve, reject) => {
  const q = new URLSearchParams({ path });
  if (name != null) q.set('name', name);
  changes.push(async () => {
    try {
      const r = await fetch('/api/' + resource + '?' + q, {
        method,
        headers: { 'X-Sprinter-Request': '1' }
      });
      if (r.status !== 204) throw err(r.status, await r.json().catch(() => 0));
      resolve();
    } catch (e) { reject(e); }
  });
  kick();
});

export function kick() {
  if (active || !H) return;
  active = 1;
  (async () => {
    try {
      for (;;) {
        if (navReq) { const r = navReq; navReq = null; await H.nav(r); continue; }
        if (changes.length) { await changes.shift()(); continue; }
        const j = H.job();
        if (j) { await H.transfer(j); continue; }
        if (H.drain && H.drain()) continue;
        break;
      }
    } catch { /* ошибки уже показаны в UI */ }
    active = 0;
  })();
}
