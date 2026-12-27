// Check a single pinned public release. This is not a general TUF update client.
import { readFile } from 'node:fs/promises';
import { createHash, webcrypto } from 'node:crypto';
import assert from 'node:assert/strict';
import { catalog, releaseFolder } from '../docs/catalog.mjs';

export const sha = data => createHash('sha256').update(data).digest('hex');
const rootDigest = '3561184d55c61a936cec6ed7666f9e718197a9565d6ae8652c926f5736c3a2e4';
const bin = ['tipaterm-windows-x86_64.bin', 'tipaterm-linux-x86_64.bin'];
const read = path => readFile(new URL('../docs/' + path, import.meta.url));

// This release format uses ASCII field names, UTF-8 strings and safe integers.
function signedBytes(obj) {
  const keys = new Set();
  JSON.stringify(obj, (k, v) => {
    if (typeof v === 'number') assert(Number.isSafeInteger(v));
    keys.add(k);
    return v;
  });
  return Buffer.from(JSON.stringify(obj, [...keys].sort()));
}

export async function verifyRole(root, role, raw, revision) {
  const { signatures, signed } = JSON.parse(raw);
  assert.equal(signed._type, role);
  assert.equal(signed.version, revision);
  assert(Date.parse(signed.expires) > Date.now(), 'Истёк срок действия ' + role);
  const allowed = root.roles[role];
  const required = ['targets', 'root'].includes(role) ? 2 : 1;
  assert.equal(allowed.threshold, required);
  const data = signedBytes(signed);
  const valid = new Set();
  for (const { keyid, sig } of signatures) {
    assert(allowed.keyids.includes(keyid), 'Неожиданный ключ ' + role);
    const key = root.keys[keyid];
    assert.equal(key.keytype, 'ed25519');
    assert.match(sig, /^[0-9a-f]{128}$/);
    const pub = await webcrypto.subtle.importKey('raw', Buffer.from(key.keyval.public, 'hex'), 'Ed25519', false, ['verify']);
    assert(await webcrypto.subtle.verify('Ed25519', pub, Buffer.from(sig, 'hex'), data), 'Недействительная подпись ' + role);
    valid.add(keyid);
  }
  assert(valid.size >= required, 'Недостаточно разных подписей ' + role);
  return signed;
}

export async function reference() {
  const current = JSON.parse(await read('current.json'));
  const dir = releaseFolder(current);
  const packages = catalog(current, (await read(dir + 'SHA256SUMS.txt')).toString());
  const anchor = await read('root.json');
  assert.equal(sha(anchor), rootDigest, 'Изменился открытый корень доверия');
  const root = await verifyRole(JSON.parse(anchor).signed, 'root', anchor, 1);
  const metadata = new Map();
  let parent;
  for (const role of ['timestamp', 'snapshot', 'targets']) {
    const name = role + '.json';
    const raw = await read(dir + name);
    if (parent) {
      const expected = parent.meta[name];
      assert.equal(expected.version, current.revision);
      assert.equal(expected.length, raw.length);
      assert.equal(expected.hashes.sha256, sha(raw), 'Нарушена связь подписей ' + name);
    }
    parent = await verifyRole(root, role, raw, current.revision);
    metadata.set(name, { bytes: raw.length, hash: sha(raw) });
  }
  const programs = bin.map(name => {
    const target = parent.targets[name];
    assert.equal(target.custom.version, current.version);
    assert.equal(target.custom.channel, 'stable');
    assert.match(target.hashes.sha256, /^[0-9a-f]{64}$/);
    assert(Number.isSafeInteger(target.length) && target.length > 0 && target.length <= 128 * 1024 * 1024);
    return { name, bytes: target.length, hash: target.hashes.sha256 };
  });
  assert.equal(packages[0].hash, programs[0].hash);
  assert.equal(packages[0].bytes, programs[0].bytes);
  return { current, packages, programs, metadata };
}
