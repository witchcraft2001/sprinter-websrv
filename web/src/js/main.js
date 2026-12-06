// Точка входа: связывает планировщик, навигацию и очередь
import { E, init, join, say, paintNotice } from './util.js';
import { initI18n, onLang, t, msg } from './i18n.js';
import * as api from './api.js';
import * as nav from './nav.js';
import * as queue from './queue.js';

init();
initI18n();
onLang(() => {
  nav.relocalize();
  queue.relocalize();
  paintNotice();
  if (E.fd.open) paintDialog();
});
api.initChannel({ nav: nav.nav, job: queue.nextJob, transfer: queue.transfer, drain: nav.drain });
nav.initNav();
queue.renderJobs();

E.p.onclick = () => E.i.click();
E.i.onchange = () => { queue.addFiles(E.i.files); E.i.value = ''; };
E.r.onclick = () => nav.refresh();
E.f.oninput = () => nav.rows();

E.sh.onclick = e => {
  const button = e.target.closest('[data-sort]');
  if (button) nav.sortBy(button);
};

E.all.onchange = () => nav.toggleSelection(E.all);
E.b.onchange = e => { if (e.target.dataset.pick) nav.toggleSelection(e.target); };
E.gets.onclick = () => {
  const files = nav.selection();
  if (files.length) queue.addDownloads(nav.curDir().path, files);
};
E.dels.onclick = () => {
  const files = nav.selection();
  if (files.length) openChange('batch', nav.uploadTarget(), files.map(e => e.name));
};

const actions = {
  batch: ['a.delete', 'file', 'DELETE'],
  mkdir: ['l.create', 'dir', 'POST'],
  rmdir: ['a.delete', 'dir', 'DELETE'],
  rename: ['a.rename', 'file', 'PATCH'],
  delete: ['a.delete', 'file', 'DELETE']
};

// Диалог хранит исходный путь до завершения операции.
let selected, feedback;
function paintDialog() {
  const { action, dir, name } = selected;
  const [label, , method] = actions[action];
  E.ft.textContent = t('d.' + action);
  E.fa.textContent = t(label);
  E.fn.textContent = action === 'batch' ? t('d.cbatch', name.length, name.join(', '))
    : method === 'DELETE' ? t('d.cdel', name) : name || dir;
  E.fm.textContent = feedback?.() || '';
}

function dialogMessage(format) {
  feedback = format;
  E.fm.textContent = feedback();
}

function openChange(action, dir, name = '') {
  if (!dir || nav.uploadTarget() !== dir) return;
  const removing = actions[action][2] === 'DELETE';
  selected = { action, dir, name };
  feedback = null;
  E.fe.hidden = removing;
  E.fe.value = removing ? '' : name;
  paintDialog();
  E.fa.classList.toggle('danger', removing);
  E.fd.showModal();
  if (removing) E.fc.focus();
  else { E.fe.focus(); E.fe.select(); }
}

E.nd.onclick = () => openChange('mkdir', nav.uploadTarget());
E.b.onclick = e => {
  const b = e.target.closest('[data-file]');
  const dir = nav.curDir();
  const entry = dir && b && dir.entries.find(x => x.name === b.dataset.name);
  if (!entry) return;
  const action = b.dataset.file;
  if (action === 'get') return queue.addDownloads(dir.path, [entry]);
  openChange(action, dir.path, entry.name);
};
E.fc.onclick = () => E.fd.close();
E.fd.oncancel = e => { if (E.fa.disabled) e.preventDefault(); };
E.ff.onsubmit = async e => {
  e.preventDefault();
  if (E.fa.disabled) return;
  const { action, dir, name } = selected;
  const [, resource, method] = actions[action];
  const removing = method === 'DELETE';
  const next = removing ? null : E.fe.value.trim();
  if (!removing && !queue.nameOk(next)) {
    dialogMessage(msg('d.badname'));
    return E.fe.focus();
  }
  if (method === 'PATCH' && next === name) return E.fd.close();
  E.fa.disabled = E.fc.disabled = E.fe.disabled = true;
  dialogMessage(msg('d.working'));
  try {
    if (action === 'batch') {
      const results = await Promise.allSettled(name.map(file => api.change('file', 'DELETE', join(dir, file))));
      const failed = name.filter((_, i) => results[i].status === 'rejected');
      E.fd.close();
      nav.noteDirty(dir);
      api.kick();
      say(() => t('deleted', name.length - failed.length, name.length,
        failed.length ? t('delete.failed', failed.join(', ')) : ''));
      return;
    }
    await api.change(resource, method, join(dir, action === 'mkdir' ? next : name), method === 'PATCH' ? next : null);
    E.fd.close();
    nav.noteDirty(dir);
    api.kick();
    say(() => t('ok.' + action) + ' · ' + (removing ? name : next));
  } catch (error) {
    dialogMessage(error.status ? () => error.message : msg('d.fail'));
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
