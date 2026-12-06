// Локализация интерфейса: по умолчанию английский, переключатель — флаги в шапке.
// Выбор сохраняется в localStorage ('sprinter-lang') и восстанавливается при загрузке.
const M = {
  brand: ["File navigator","Файловый навигатор"],
  dirs: ["Folders","Каталоги"],
  path: ["Path","Путь"],
  upload: ["Upload files","Отправить файлы"],
  newdir: ["New folder","Новый каталог"],
  refresh: ["Refresh","Обновить"],
  "filter.name": ["Filter by name","Фильтр по имени"],
  "filter.loaded": ["Filter loaded entries","Фильтр по загруженным"],
  getsel: ["Download selected","Скачать выбранные"],
  delsel: ["Delete selected","Удалить выбранные"],
  selall: ["Select all listed files","Выбрать все показанные файлы"],
  "c.name": ["Name","Имя"],
  "c.type": ["Type","Тип"],
  "c.size": ["Size","Размер"],
  "c.mtime": ["Modified","Изменён"],
  "c.action": ["Actions","Действие"],
  drop: ["Drop files here","Перетащите файлы сюда"],
  queue: ["Transfer queue","Очередь передачи"],
  cancel: ["Cancel","Отмена"],
  newname: ["New name","Новое имя"],
  root: ["Root","Корень"],
  drives: ["Drives","Диски"],
  drive: ["Drive","Диск"],
  "bad.addr": ["Invalid address","Некорректный адрес"],
  "bad.path": ["The path in the address is not allowed.","Путь в адресе недопустим."],
  "open.after": ["Will open after the transfer","Откроется после передачи"],
  loading: ["Loading folder…","Загрузка каталога…"],
  "load.fail": ["Failed to load the folder: {0}","Не удалось загрузить каталог: {0}"],
  retry: ["Retry","Повторить"],
  "more.fail": ["Failed to load the next page","Не удалось загрузить продолжение"],
  "more.row": ["The next page was not loaded.","Продолжение списка не загружено."],
  "stat.drives": ["Drives: {0}","Дисков: {0}"],
  "stat.loading": ["Loaded entries: {0}","Загружено записей: {0}"],
  "stat.more": [" · Reading…"," · Дочитываю…"],
  "stat.full": ["Folders: {0} · Files: {1}","Каталогов: {0} · Файлов: {1}"],
  selected: ["Selected: {0}","Выбрано: {0}"],
  "empty.dir": ["Folder is empty","Каталог пуст"],
  "no.match": ["No matches","Совпадений нет"],
  pick: ["Select {0}","Выбрать {0}"],
  "ty.dir": ["Folder","Каталог"],
  "ty.file": ["File","Файл"],
  "ty.EXE": ["Program","Программа"],
  "ty.MOD": ["Music","Музыка"],
  "ty.TXT": ["Text","Текст"],
  "ty.DAT": ["Data","Данные"],
  "a.get": ["Download","Скачать"],
  "a.browser": ["Download via browser","Скачать через браузер"],
  "a.rename": ["Rename","Переименовать"],
  "a.delete": ["Delete","Удалить"],
  "d.batch": ["Delete selected files","Удалить выбранные файлы"],
  "d.mkdir": ["Create folder","Создать каталог"],
  "d.rmdir": ["Delete folder","Удалить каталог"],
  "d.rename": ["Rename file","Переименовать файл"],
  "d.delete": ["Delete file","Удалить файл"],
  "l.create": ["Create","Создать"],
  "ok.mkdir": ["Folder created","Каталог создан"],
  "ok.rmdir": ["Folder deleted","Каталог удалён"],
  "ok.rename": ["File renamed","Файл переименован"],
  "ok.delete": ["File deleted","Файл удалён"],
  "d.cbatch": ["Delete files ({0})? {1}","Удалить файлы ({0})? {1}"],
  "d.cdel": ["Delete \"{0}\"?","Удалить «{0}»?"],
  "d.badname": ["Enter an 8.3 name: up to 8 characters before the dot and up to 3 after.","Введите имя 8.3. Используйте до 8 символов до точки и до 3 после."],
  "d.working": ["Working…","Выполняется…"],
  "d.fail": ["The server did not confirm the operation. Check the file list.","Сервер не подтвердил операцию. Проверьте список файлов."],
  deleted: ["Deleted: {0} of {1}{2}","Удалено: {0} из {1}{2}"],
  "no.upload": ["Upload is not available","Отправка недоступна"],
  "pick.files": ["Choose files inside the folder","Выберите файлы внутри папки"],
  "q.wait": ["Waiting","Ожидает"],
  "q.send": ["Uploading","Отправка"],
  "q.get": ["Downloading","Скачивание"],
  "q.save": ["Saving on Sprinter…","Сохранение на Sprinter…"],
  "q.done": ["Done","Готово"],
  "q.cancel": ["Cancelled","Отменено"],
  "q.skip": ["Skipped","Пропущено"],
  "q.edit": ["Check the name","Уточните имя"],
  "q.conflict": ["File already exists","Файл уже существует"],
  "q.blocked": ["Name taken by a folder","Имя занято каталогом"],
  "q.error": ["Error","Ошибка"],
  "q.native": ["Download via browser","Скачать через браузер"],
  "q.check": ["Check the file on Sprinter","Проверьте файл на Sprinter"],
  "q.empty": ["No files in the queue","Нет файлов в очереди"],
  "b.cancel": ["Cancel","Отменить"],
  "b.skip": ["Skip","Пропустить"],
  "b.retry": ["Retry","Повторить"],
  "b.overwrite": ["Overwrite","Перезаписать"],
  "b.saveas": ["Rename…","Переименовать…"],
  "b.reload": ["Refresh list","Обновить список"],
  "b.remove": ["Remove","Убрать"],
  "b.ok": ["Upload","Передать"],
  "fn.aria": ["File name","Имя файла"],
  "n.badname": ["Name is not in 8.3 format","Имя не в формате 8.3"],
  "e.conn": ["Connection interrupted","Соединение прервано"],
  "e.partial": ["The file was not received in full","Файл получен не полностью"],
  "e.nostart": ["The transfer did not start","Передача не началась"],
  "e.noresp": ["No response from the server","Нет ответа сервера"],
  "e.aborted": ["Transfer cancelled","Передача отменена"],
  "e.badreply": ["Unexpected server response","Недостоверный ответ сервера"],
  avg: ["Average {0}","Средняя {0}"],
  "u.ps": ["/s","/с"],
  "u.b": ["B","Б"],
  "u.kib": ["KiB","КиБ"],
  "u.dot": [".",","],
  "e.invalid_name": ["Invalid name","Недопустимое имя"],
  "e.read_only": ["Read-only","Только чтение"],
  "e.exists": ["Name is taken","Имя занято"],
  "e.dir_not_empty": ["Folder is not empty","Каталог не пуст"],
  "e.not_found": ["File not found","Файл не найден"],
  "e.forbidden": ["Operation forbidden","Операция запрещена"],
  "e.busy": ["Sprinter is busy","Sprinter занят"],
  "e.bad_request": ["Bad request","Некорректный запрос"],
  "e.invalid_path": ["Invalid path","Недопустимый путь"],
  "e.method": ["Method not allowed","Метод не поддерживается"],
  "e.timeout": ["Request timeout","Тайм-аут запроса"],
  "e.not_file": ["Not a file","Не файл"],
  "e.stale_cursor": ["The listing changed, reload it","Список изменился, обновите его"],
  "e.length_required": ["Content-Length is required","Требуется Content-Length"],
  "e.file_too_large": ["File is too large","Файл слишком велик"],
  "e.uri_too_long": ["URI is too long","Слишком длинный адрес"],
  "e.expectation_failed": ["Expectation failed","Ожидание не выполнено"],
  "e.headers_too_large": ["Request headers are too large","Слишком большие заголовки"],
  "e.disk_io": ["Disk I/O error","Ошибка диска"],
  "e.no_space": ["Not enough space on the disk","Недостаточно места на диске"],
  "e.http": ["HTTP error {0}","Ошибка HTTP {0}"],
  "e.badjson": ["Invalid response","Некорректный ответ"],
  "e.nodata": ["No response received","Ответ не получен"],
  "delete.failed": [". Not deleted: {0}", ". Не удалены: {0}"],
  language: ["Language", "Язык"],
};

let L = 'en';
const stored = 'sprinter-lang';

export const lang = () => L;

export const t = (id, ...a) => {
  const m = M[id]?.[L === 'ru' ? 1 : 0];
  return a.length ? m?.replace(/\{(\d)\}/g, (_, n) => a[n]) : m;
};
export const msg = (id, ...a) => () => t(id, ...a);

const subs = [];
export const onLang = f => subs.push(f);

// Статичные подписи шаблона: текст — data-i18n, aria-label — data-i18n-aria
function paint() {
  if (typeof document === 'undefined' || !document.documentElement) return;
  document.documentElement.lang = L;
  document.querySelectorAll('[data-i18n]').forEach(n => { n.textContent = t(n.dataset.i18n); });
  document.querySelectorAll('[data-i18n-aria]').forEach(n => n.setAttribute('aria-label', t(n.dataset.i18nAria)));
  document.querySelectorAll('[data-lang]').forEach(b => b.setAttribute('aria-pressed', b.dataset.lang === L));
}

export const setLang = l => {
  if ((l !== 'en' && l !== 'ru') || l === L) return;
  L = l;
  try { if (globalThis.document?.documentElement) localStorage.setItem(stored, l); } catch { /* нет хранилища */ }
  paint();
  subs.forEach(f => f());
};

export const initI18n = () => {
  try {
    const l = document.documentElement && localStorage.getItem(stored);
    if (l === 'en' || l === 'ru') L = l;
  } catch { /* нет хранилища */ }
  paint();
  document.querySelectorAll('[data-lang]').forEach(b => { b.onclick = () => setLang(b.dataset.lang); });
};
