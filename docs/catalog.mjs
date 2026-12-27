export const names = ['TipaTerm.exe', 'TipaTerm-linux-x86_64.tar.gz'];
export const platforms = ['Windows x64', 'Linux x86_64'];
export const hex = bytes => Array.from(new Uint8Array(bytes), x => x.toString(16).padStart(2, '0')).join('');

export function releaseFolder(current) {
  if (!/^\d+\.\d+\.\d+$/.test(current.version) ||
      !Number.isSafeInteger(current.revision) || current.revision < 1 ||
      !Array.isArray(current.bytes) || current.bytes.length !== 2 ||
      !current.bytes.every(n => Number.isSafeInteger(n) && n > 0 && n <= 128 * 1024 * 1024)) {
    throw Error('Некорректная версия выпуска');
  }
  return 'releases/' + current.version + '/';
}

export function catalog(current, text) {
  releaseFolder(current);
  const rows = text.trimEnd().split(/\r?\n/);
  if (rows.length !== 2) throw Error('Неполный список контрольных сумм');
  return names.map((name, i) => {
    const parts = rows[i].split('  ');
    if (parts.length !== 2 || parts[1] !== name || !/^[0-9a-f]{64}$/.test(parts[0])) {
      throw Error('Неверные данные выпуска');
    }
    return { name, platform: platforms[i], bytes: current.bytes[i], hash: parts[0] };
  });
}

export async function inspect(file, refs) {
  if (!refs.some(item => item.bytes === file.size)) return { match: null, reason: 'size' };
  const hash = hex(await crypto.subtle.digest('SHA-256', await file.arrayBuffer()));
  const match = refs.find(item => item.hash === hash && item.bytes === file.size);
  return { match: match || null, hash, reason: match ? 'ok' : 'hash' };
}
