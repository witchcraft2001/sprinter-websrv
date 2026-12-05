// Общие помощники DOM, значки и форматирование
export const E = {}; // кэш элементов по id

export const el = (t, x, c) => {
  const e = document.createElement(t);
  if (x != null) e.textContent = x;
  if (c) e.className = c;
  return e;
};

const I = {
  folder: 'M2 6h8l2 3h10v11H2z',
  doc: 'M5 3h9l5 5v13H5z M14 3v6h5 M8 13h8 M8 16h6',
  down: 'M12 3v13 M7 11l5 5 5-5 M3 16v5h18v-5'
};

export const icon = i => `<svg aria-hidden="true" class="icon ${i}" viewBox="0 0 24 24"><path d="${I[i]}"/></svg>`;

// Экранирование пользовательских имён при сборке HTML-строк
export const esc = s => s.replace(/[&<>"]/g, c => '&#' + c.codePointAt(0) + ';');

export const init = () => {
  for (const n of document.querySelectorAll('[id]')) E[n.id] = n;
  document.querySelectorAll('[data-i]').forEach(n => n.innerHTML = icon(n.dataset.i));
};

export const kb = n => n < 1024 ? n + ' Б' : (n / 1024).toFixed(1).replace('.', ',') + ' КиБ';

// Дата DSS локальная: "2026-12-05T10:15:00" -> "05.12.2026"
export const fdate = m => m ? m.slice(8, 10) + '.' + m.slice(5, 7) + '.' + m.slice(0, 4) : '—';

export const join = (p, n) => (p === '/' ? '' : p) + '/' + n;

// Важные смены состояния — в aria-live область
export const say = t => { E.g.textContent = t; };

export const title = p => p === '/' ? 'Корень' : p.split('/').pop();
