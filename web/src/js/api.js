// Запросы к API и единый планировщик канала:
// приложение никогда не выполняет два запроса к Sprinter одновременно.
// Подробные причины присылает сервер в message, здесь — запасные подписи.
export const err = (s, b) => {
  const e = Error(b && b.message || {
    invalid_name: 'Недопустимое имя',
    read_only: 'Только чтение',
    exists: 'Имя занято',
    dir_not_empty: 'Каталог не пуст',
    not_found: 'Файл не найден',
    forbidden: 'Операция запрещена',
    busy: 'Sprinter занят'
  }[b && b.error] || ('Ошибка HTTP ' + s));
  e.code = b && b.error;
  return e;
};

// Для чтения каталога допустим один повтор при занятости или обрыве соединения.
export async function list(path, cursor) {
  const q = new URLSearchParams({ path });
  if (cursor != null) q.set('cursor', cursor);
  for (let a = 0; ; a++) {
    const r = await fetch('/api/list?' + q, { cache: 'no-store' }).catch(() => null);
    if (r?.ok) {
      try { return await r.json(); }
      catch (e) { if (e instanceof SyntaxError) throw Error('Некорректный ответ'); }
    } else if (r && (r.status !== 503 || a)) {
      throw err(r.status, await r.json().catch(() => 0));
    }
    if (a) throw Error('Ответ не получен');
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
