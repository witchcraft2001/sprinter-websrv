// Запросы к API и единый планировщик канала:
// приложение никогда не выполняет два запроса к Sprinter одновременно.
// Подробные причины присылает сервер в message, здесь — запасные подписи.
export const err = (s, b) => {
  const e = Error(b && b.message || {
    invalid_name: 'Недопустимое имя',
    read_only: 'Только чтение',
    exists: 'Имя занято',
    busy: 'Sprinter занят',
    net: 'Сервер недоступен'
  }[b && b.error] || ('Ошибка HTTP ' + s));
  e.code = b && b.error;
  return e;
};

// GET /api/list; при 503 — один автоматический повтор по Retry-After или через 1 с
export async function list(path, cursor) {
  const q = new URLSearchParams({ path });
  if (cursor != null) q.set('cursor', cursor);
  for (let a = 0; ; a++) {
    let r;
    try { r = await fetch('/api/list?' + q, { cache: 'no-store' }); }
    catch { throw err(0, { error: 'net' }); }
    if (r.status === 503 && !a) {
      const h = parseFloat(r.headers.get('Retry-After'));
      await new Promise(z => setTimeout(z, h > 0 ? Math.min(h, 30) * 1e3 : 1e3));
      continue;
    }
    if (!r.ok) throw err(r.status, await r.json().catch(() => 0));
    return r.json();
  }
}

// ---- планировщик: навигация имеет приоритет над следующим PUT ----
let navReq, active, H;

export const initChannel = h => { H = h; };
export const busy = () => active;
export const navPending = () => !!navReq;
export const requestNav = r => { navReq = r; kick(); };

export function kick() {
  if (active || !H) return;
  active = 1;
  (async () => {
    try {
      for (;;) {
        if (navReq) { const r = navReq; navReq = null; await H.nav(r); continue; }
        const j = H.job();
        if (j) { await H.put(j); continue; }
        if (H.drain && H.drain()) continue;
        break;
      }
    } catch { /* ошибки уже показаны в UI */ }
    active = 0;
  })();
}
