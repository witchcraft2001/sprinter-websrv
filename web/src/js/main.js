// Точка входа: связывает планировщик, навигацию и очередь
import { E, init } from './util.js';
import * as api from './api.js';
import * as nav from './nav.js';
import * as queue from './queue.js';

init();
api.initChannel({ nav: nav.nav, job: queue.nextJob, put: queue.doPut, drain: nav.drainDirty });
nav.initNav();
queue.renderJobs();

E.p.onclick = () => E.i.click();
E.i.onchange = () => { queue.addFiles(E.i.files); E.i.value = ''; };
E.r.onclick = () => nav.refresh();
E.m.onclick = () => nav.loadMore();
E.f.oninput = () => nav.rows();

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
