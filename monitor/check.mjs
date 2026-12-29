import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { reference, sha } from './reference.mjs';

const origin = 'https://tipaterm.ru/';
const { current, packages, programs, metadata } = await reference();
console.log('Проверены открытый корень, подписи и метаданные ' + current.version);

async function fetchBounded(url, limit) {
  const response = await fetch(url, {
    redirect: 'error',
    headers: { 'cache-control': 'no-cache', 'accept-encoding': 'identity' },
    signal: AbortSignal.timeout(limit > 2 * 1024 * 1024 ? 150000 : 20000)
  });
  if (response.status !== 200 || !response.body) {
    await response.body?.cancel();
    throw Error('HTTP ' + response.status);
  }
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.length;
    if (size > limit) throw Error('Превышен размер файла');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, size);
}

async function check(url, expected) {
  const start = Date.now();
  let data;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      data = await fetchBounded(url, expected.bytes ?? 2 * 1024 * 1024);
      break;
    } catch (error) {
      console.warn('Попытка ' + attempt + ' для ' + url + ' — ' + error.message);
      if (attempt === 3 || error.message === 'Превышен размер файла') {
        throw Error(url + ' — ' + error.message);
      }
      await new Promise(resolve => setTimeout(resolve, 3000 * attempt));
    }
  }
  const hash = sha(data);
  assert.equal(hash, expected.hash, 'Изменилось содержимое ' + url + ' (SHA-256 ' + hash + ')');
  if (expected.bytes) assert.equal(data.length, expected.bytes, 'Изменился размер ' + url);
  console.log('OK ' + url + ' (' + ((Date.now() - start) / 1000).toFixed(1) + ' s)');
  return data;
}

const fileTable = (await readFile(new URL('site.sha256', import.meta.url), 'utf8')).trim().split(/\r?\n/);
const site = new Map(fileTable.map(line => {
  const [hash, name] = line.split('  ');
  assert.match(hash, /^[a-f0-9]{64}$/);
  return [name, { hash }];
}));
const pages = [
  'index.html',
  'windows.html',
  'linux.html',
  'updates.html',
  'home.js',
  'demo.js',
  'liquid.js',
  'liquid.css',
  'updates.css',
  'home.css',
  'demo.css',
  'styles.css',
  'fonts.css',
  'guide-layout.css',
  'bulk.html',
  'compare.html',
  'connections.html',
  'diagnostics.html',
  'guides/access-key.png',
  'guides/account.png',
  'guides/backup.png',
  'guides/broadcast.png',
  'guides/collector.png',
  'guides/columns.png',
  'guides/connect-list.png',
  'guides/diff.png',
  'guides/direct.png',
  'guides/editor.png',
  'guides/filter.png',
  'guides/find-text.png',
  'guides/folders.png',
  'guides/gap.png',
  'guides/group-check.png',
  'guides/idle.png',
  'guides/image-note.png',
  'guides/import-nb.png',
  'guides/ip.png',
  'guides/logs.png',
  'guides/mac.png',
  'guides/netbox-child.png',
  'guides/notebook.png',
  'guides/pin.png',
  'guides/restore.png',
  'guides/search.png',
  'guides/selection.png',
  'guides/serial.png',
  'guides/session.png',
  'guides/setup.png',
  'guides/single-command.png',
  'guides/split.png',
  'guides/subnets.png',
  'guides/tools.png',
  'guides/traffic.png',
  'guides/transfer-nb.png',
  'guides/tree-copy.png',
  'knowledge.css',
  'knowledge.html',
  'knowledge.js',
  'netbox.html',
  'notebooks.html',
  'quick-start.html',
  'security.html',
  'sessions.html',
  'utilities.html',
  'workspace.html',
];
assert.deepEqual([...site.keys()], pages);

const stage = process.argv[2] || 'all';
assert(['all', 'pages', 'metadata', 'windows', 'linux'].includes(stage));
const selected = name => stage === 'all' || stage === name;

if (selected('pages')) {
  for (const name of ['', ...pages]) {
    const ref = site.get(name || 'index.html');
    const data = await check(origin + name, ref);
    if (!name) await check('https://www.tipaterm.ru/', ref);
    if (name.endsWith('.js') || name.endsWith('.css')) await check(origin + name + '?v=' + ref.hash.slice(0, 12), ref);
    if (['index.html', 'windows.html', 'linux.html'].includes(name)) {
      const required = name === 'index.html' ? packages : [packages[name === 'windows.html' ? 0 : 1]];
      for (const pkg of required) {
        const href = 'downloads/' + pkg.name + '?v=' + pkg.hash.slice(0, 12);
        assert(data.includes('href="' + href + '"'), 'Ошибка ссылки ' + name + ' → ' + pkg.name);
      }
    }
  }
}
if (selected('metadata')) {
  for (const [name, ref] of metadata) await check(origin + 'updates/stable/' + name, ref);
}
for (const [index, pkg] of packages.entries()) {
  if (!selected(index === 0 ? 'windows' : 'linux')) continue;
  const url = origin + 'downloads/' + pkg.name;
  await check(url, pkg);
  const bytes = await check(url + '?v=' + pkg.hash.slice(0, 12), pkg);
  if (index === 1) {
    // Only inspect the previously pinned archive, never execute a download or write it to disk.
    const expected = programs[1];
    const tar = spawnSync('tar', ['-xOzf', '-', 'TipaTerm-linux-x86_64/TipaTerm'], {
      input: bytes, maxBuffer: expected.bytes + 65536, timeout: 20000, windowsHide: true
    });
    assert.equal(tar.status, 0, 'Ошибка чтения проверенного архива Linux');
    assert.equal(tar.stdout.length, expected.bytes);
    assert.equal(sha(tar.stdout), expected.hash, 'Файл Linux отличается от подписанного');
    console.log('OK Linux — программа из архива соответствует подписанному выпуску');
  }
}
console.log('Проверка загрузок TipaTerm ' + current.version + ' завершена');
