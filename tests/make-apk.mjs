/* Small APK-like files for the tests: a ZIP with a binary AndroidManifest.xml and empty native
 * libraries. Enough for server/apk.js and fake-adb.mjs, not installable on a real Android. */

import { PassThrough } from 'node:stream';
import { writeZip } from '../server/zip.js';

const ATTR = { versionCode: 0x0101021b, versionName: 0x0101021c, minSdkVersion: 0x0101020c, targetSdkVersion: 0x01010270, maxSdkVersion: 0x01010271 };

/** A binary manifest; `utf8` picks one of the two ways Android stores its strings. */
export function binaryManifest({ pkg, versionCode = 7, versionName = '1.2', min, target, max, utf8 = false }) {
  const names = Object.keys(ATTR); // first in the pool: their index is their place in the resource map
  const pool = [...names, 'package', 'manifest', 'uses-sdk', pkg, versionName];
  const u16 = (n) => Buffer.from([n & 255, n >> 8]);
  const u32 = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n >>> 0);
    return b;
  };
  const chunk = (type, head, body) => Buffer.concat([u16(type), u16(8 + head.length), u32(8 + head.length + body.length), head, body]);
  const strings = pool.map((s) => (utf8 ? Buffer.concat([Buffer.from([s.length, s.length]), Buffer.from(`${s}\0`)]) : Buffer.concat([u16(s.length), Buffer.from(`${s}\0`, 'utf16le')])));
  let offset = 0;
  const offsets = strings.map((b) => {
    const o = offset;
    offset += b.length;
    return u32(o);
  });
  const data = Buffer.concat(strings);
  const padded = Buffer.concat([data, Buffer.alloc((4 - (data.length % 4)) % 4)]);
  const stringPool = chunk(0x0001, Buffer.concat([u32(pool.length), u32(0), u32(utf8 ? 0x100 : 0), u32(28 + pool.length * 4), u32(0)]), Buffer.concat([...offsets, padded]));
  const ids = chunk(0x0180, Buffer.alloc(0), Buffer.concat(names.map((n) => u32(ATTR[n]))));
  const attr = (name, value) => {
    const text = typeof value === 'string';
    const v = text ? pool.indexOf(value) : value;
    return Buffer.concat([u32(0xffffffff), u32(pool.indexOf(name)), u32(text ? v : 0xffffffff), u16(8), Buffer.from([0, text ? 0x03 : 0x10]), u32(v)]);
  };
  const tag = (name, attrs) => {
    const list = attrs.filter(([, v]) => v !== undefined);
    return chunk(0x0102, Buffer.concat([u32(1), u32(0xffffffff)]), Buffer.concat([u32(0xffffffff), u32(pool.indexOf(name)), u16(20), u16(20), u16(list.length), u16(0), u16(0), u16(0), ...list.map((a) => attr(...a))]));
  };
  const body = [stringPool, ids, tag('manifest', [['versionCode', versionCode], ['versionName', versionName], ['package', pkg]]), tag('uses-sdk', [['minSdkVersion', min], ['targetSdkVersion', target], ['maxSdkVersion', max]])];
  return chunk(0x0003, Buffer.alloc(0), Buffer.concat(body));
}

export async function zip(entries) {
  const out = new PassThrough();
  const parts = [];
  out.on('data', (c) => parts.push(c));
  await writeZip(out, entries.map(([name, data]) => ({ name, data: Buffer.from(data) })));
  return Buffer.concat(parts);
}

/** `note` is read by fake-adb.mjs (for example CRASH-ON-OPEN). */
export const makeApk = ({ abis = [], note = '', ...manifest }) =>
  zip([
    ['AndroidManifest.xml', binaryManifest(manifest)],
    ['assets/fake.txt', `package=${manifest.pkg} ${note}`],
    ...abis.map((a) => [`lib/${a}/libapp.so`, 'x']),
  ]);
