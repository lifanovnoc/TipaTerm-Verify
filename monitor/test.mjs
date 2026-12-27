import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readFile } from 'node:fs/promises';
import { reference, sha, verifyRole } from './reference.mjs';
import { inspect, catalog, releaseFolder } from '../docs/catalog.mjs';

const { current } = await reference();
const readJson = async path => JSON.parse(await readFile(new URL('../docs/' + path, import.meta.url)));
const root = (await readJson('root.json')).signed;
const targets = await readJson(releaseFolder(current) + 'targets.json');
const validate = obj => verifyRole(root, 'targets', JSON.stringify(obj), current.revision);

test('Оригинал, подмена одного байта и другой размер', async () => {
  const bytes = Buffer.from('release');
  const rows = [{ bytes: bytes.length, hash: sha(bytes) }];
  assert.equal((await inspect(new Blob([bytes]), rows)).match, rows[0]);
  bytes[0] ^= 1;
  assert.equal((await inspect(new Blob([bytes]), rows)).reason, 'hash');
  const huge = { size: 2 ** 32, arrayBuffer() { throw Error('Файл не должен быть прочитан'); } };
  assert.equal((await inspect(huge, rows)).reason, 'size');
});
test('Подмена метаданных или повтор одной подписи отклоняется', async () => {
  const modified = structuredClone(targets);
  Object.values(modified.signed.targets)[0].hashes.sha256 = '0'.repeat(64);
  await assert.rejects(validate(modified));
  const duplicate = structuredClone(targets);
  duplicate.signatures[1] = duplicate.signatures[0];
  await assert.rejects(validate(duplicate));
});
test('Неполный список контрольных сумм отклоняется', () => {
  assert.throws(() => catalog(current, '0'.repeat(64) + '  TipaTerm.exe'));
});
