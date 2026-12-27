import { catalog, inspect, releaseFolder } from './catalog.mjs';

const byId = id => document.getElementById(id);
const drop = byId('drop');
const input = byId('file');
const choose = byId('choose');
let refs;
let current;
let sequence = 0;
let noticeTimer;

function show(state, title, detail, name = '') {
  drop.dataset.state = state;
  byId('message').textContent = title;
  byId('detail').textContent = detail;
  byId('file-name').textContent = name;
  byId('file-name').hidden = !name;
  choose.disabled = !refs || state === 'busy';
  choose.textContent = ['ok', 'warn'].includes(state) ? 'Выбрать другой файл' : 'Выбрать файл';
}

async function select(files) {
  if (!refs) return;
  const n = ++sequence;
  if (files.length !== 1) {
    show('warn', 'Выберите один файл', 'Проверяйте EXE и архив по очереди.');
    return;
  }
  const file = files[0];
  show('busy', 'Сверяем файл…', 'Вычисляем SHA-256 в браузере.', file.name);
  try {
    const { match, reason } = await inspect(file, refs);
    if (n !== sequence) return;
    if (match) {
      show('ok', 'Файл совпадает с выпуском', 'TipaTerm ' + current.version + ' · ' + match.platform + '. Размер и SHA-256 совпадают.', file.name);
    } else {
      const problem = reason === 'size' ? 'Размер отличается' : 'SHA-256 отличается';
      show('warn', 'Файл не совпадает', problem + ' от эталона ' + current.version + '. Не запускайте файл. Проверьте версию и источник загрузки.', file.name);
    }
  } catch {
    if (n === sequence) show('warn', 'Проверка не завершена', 'Не удалось прочитать файл. Выберите его заново или сравните SHA-256 вручную.');
  }
}

function addRow(item) {
  const row = document.createElement('div');
  row.className = 'row';
  row.innerHTML = '<div><div class="name"><b></b><span></span></div><code></code></div><button type="button" class="copy"><svg aria-hidden="true" fill="none" stroke="currentColor" stroke-width="1.7" viewBox="0 0 24 24"><rect x="8" y="8" width="13" height="13" rx="2"/><path d="M5 16a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2"/></svg></button>';
  row.querySelector('b').textContent = item.platform;
  row.querySelector('span').textContent = item.name;
  row.querySelector('code').textContent = item.hash;
  const button = row.querySelector('button');
  button.title = 'Скопировать SHA-256 для ' + item.platform;
  button.setAttribute('aria-label', button.title);
  button.onclick = async () => {
    const message = byId('copied');
    clearTimeout(noticeTimer);
    try {
      await navigator.clipboard.writeText(item.hash);
      message.textContent = 'SHA-256 для ' + item.platform + ' скопирована';
    } catch {
      message.textContent = 'Выделите сумму и скопируйте вручную';
    }
    noticeTimer = setTimeout(() => { message.textContent = ''; }, 3500);
  };
  byId('list').append(row);
}

choose.onclick = () => input.click();
input.onchange = () => {
  select(Array.from(input.files));
  input.value = '';
};
document.addEventListener('dragover', e => {
  e.preventDefault();
  drop.classList.toggle('over', drop.contains(e.target));
});
document.addEventListener('dragleave', e => {
  if (!drop.contains(e.relatedTarget)) drop.classList.remove('over');
});
document.addEventListener('drop', e => {
  e.preventDefault();
  drop.classList.remove('over');
  if (drop.contains(e.target)) select(Array.from(e.dataTransfer.files));
});

async function load(url) {
  const response = await fetch(url, { cache: 'no-store', credentials: 'omit', redirect: 'error' });
  if (!response.ok) throw Error('Нет данных выпуска');
  return response.text();
}

try {
  current = JSON.parse(await load('current.json'));
  const sums = releaseFolder(current) + 'SHA256SUMS.txt';
  const data = catalog(current, await load(sums));
  byId('version').textContent = 'v' + current.version;
  byId('version').hidden = false;
  byId('raw').href = sums;
  data.forEach(addRow);
  byId('checksums').hidden = false;
  if (!globalThis.crypto?.subtle) throw Error('Нет Web Crypto');
  refs = data;
  show('idle', 'Перетащите файл сюда', 'TipaTerm.exe для Windows или архив .tar.gz для Linux');
} catch {
  refs = null;
  show('warn', 'Проверка недоступна', 'Откройте страницу по HTTPS и обновите её. До проверки оставьте файл закрытым.');
  choose.hidden = true;
}
