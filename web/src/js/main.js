// Точка входа: связывает планировщик, навигацию и очередь
import { E, init, join, say } from './util.js';
import * as api from './api.js';
import * as nav from './nav.js';
import * as queue from './queue.js';

init();
api.initChannel({ nav: nav.nav, job: queue.nextJob, transfer: queue.transfer, drain: nav.drainDirty });
nav.initNav();
queue.renderJobs();

E.p.onclick = () => E.i.click();
E.i.onchange = () => { queue.addFiles(E.i.files); E.i.value = ''; };
E.r.onclick = () => nav.refresh();
E.m.onclick = () => nav.loadMore();
E.f.oninput = () => nav.rows();

// Действия над выбранным файлом. Диалог хранит исходный путь до завершения.
let selected;
E.b.onclick = e => {
  const b = e.target.closest('[data-file]');
  const dir = nav.curDir();
  const entry = dir && b && dir.entries.find(x => x.kind === 'file' && x.name === b.dataset.name);
  if (!entry) return;
  const action = b.dataset.file;
  if (action === 'get') return queue.addDownload(dir.path, entry);
  if (nav.uploadTarget() !== dir.path) return;
  const rename = action === 'rename';
  selected = { dir: dir.path, name: entry.name, rename };
  E.ft.textContent = rename ? 'Переименовать файл' : 'Удалить файл';
  E.fn.textContent = rename ? entry.name : 'Удалить «' + entry.name + '» без возможности восстановления?';
  E.fe.hidden = !rename;
  E.fe.value = entry.name;
  E.fm.textContent = '';
  E.fa.textContent = rename ? 'Переименовать' : 'Удалить';
  E.fa.classList.toggle('danger', !rename);
  E.fd.showModal();
  if (rename) { E.fe.focus(); E.fe.select(); }
  else E.fc.focus();
};
E.fc.onclick = () => E.fd.close();
E.fd.oncancel = e => { if (E.fa.disabled) e.preventDefault(); };
E.ff.onsubmit = async e => {
  e.preventDefault();
  if (E.fa.disabled) return;
  const { dir, name, rename } = selected;
  const next = rename ? E.fe.value.trim() : null;
  if (rename && !queue.nameOk(next)) {
    E.fm.textContent = 'Введите имя 8.3. Используйте до 8 символов до точки и до 3 после.';
    return E.fe.focus();
  }
  if (rename && next === name) return E.fd.close();
  E.fa.disabled = E.fc.disabled = E.fe.disabled = true;
  E.fm.textContent = 'Выполняется…';
  try {
    await api.changeFile(join(dir, name), next);
    E.fd.close();
    nav.noteDirty(dir);
    api.kick();
    say(rename ? 'Файл переименован в «' + next + '»' : 'Файл «' + name + '» удалён');
  } catch (error) {
    E.fm.textContent = error.code ? error.message : 'Сервер не подтвердил операцию. Проверьте список файлов.';
  } finally {
    E.fa.disabled = E.fc.disabled = E.fe.disabled = false;
  }
};

// Действия элементов очереди (делегирование)
E.j.onclick = e => {
  const b = e.target.closest('[data-a]');
  if (b) queue.onQueue(b);
};
E.j.onkeydown = e => {
  if (e.key === 'Enter' && e.target.classList.contains('nm')) queue.onQueue(e.target, 1);
};

const drop = E.d;
drop.onclick = () => E.i.click();
document.ondragover = e => {
  e.preventDefault(); // отменяем стандартный переход браузера
  if (nav.uploadTarget()) drop.classList.add('over');
};
document.ondragleave = e => { if (!e.relatedTarget) drop.classList.remove('over'); };
document.ondrop = e => {
  e.preventDefault();
  drop.classList.remove('over');
  queue.addFiles(e.dataTransfer.files, e.dataTransfer.items);
};
