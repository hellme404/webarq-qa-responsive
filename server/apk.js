/* Mobile App module: what an uploaded APK says about itself, read from the file without any Android
 * tool: package, version, the Android versions it wants (from its binary AndroidManifest.xml) and the
 * processors it has native code for (its lib/ folders). With that the page can say on which Android
 * versions the app can run at all. Uploaded APKs stay in DATA_DIR/mobile-apks until deleted. */

import fs from 'node:fs/promises';
import { createReadStream, createWriteStream } from 'node:fs';
import { pipeline } from 'node:stream/promises';
import { Transform } from 'node:stream';
import { promisify } from 'node:util';
import zlib from 'node:zlib';
import crypto from 'node:crypto';
import path from 'node:path';
import { mobileError } from './adb.js';
import { historySettings } from './store.js';

const inflate = promisify(zlib.inflateRaw);
export const APK_MB = 1024;
const MANIFEST_MAX = 16 * 1024 * 1024;

export const notApk = () => mobileError(400, 'mb_not_apk', {}, 'Only .apk files can be installed. Ask the developer for an APK instead of an .aab, .apks or .xapk file.');

/** Write an APK that arrives as the body of a request to `file`. */
export async function receiveApk(stream, name, file) {
  if (!/\.apk$/i.test(String(name))) throw notApk();
  let size = 0;
  const limit = new Transform({
    transform(chunk, _enc, cb) {
      size += chunk.length;
      if (size > APK_MB * 1024 * 1024) cb(mobileError(413, 'mb_apk_big', { mb: APK_MB }, `An APK can be at most ${APK_MB} MB.`));
      else cb(null, chunk);
    },
  });
  await pipeline(stream, limit, createWriteStream(file));
  const fh = await fs.open(file);
  const head = Buffer.alloc(4);
  await fh.read(head, 0, 4, 0).finally(() => fh.close());
  if (head.toString('latin1') !== 'PK\x03\x04') throw notApk();
  return size;
}

/* ---------------- The ZIP around it ---------------- */

async function readAt(fh, at, length) {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, at);
  return buf.subarray(0, bytesRead);
}

/** The files in a ZIP, from its table of contents: Map name → { method, packed, size, at }. */
async function zipEntries(fh) {
  const { size } = await fh.stat();
  const tail = await readAt(fh, Math.max(0, size - 65_557), Math.min(size, 65_557));
  const end = tail.lastIndexOf(Buffer.from('PK\x05\x06', 'latin1'));
  if (end < 0 || end + 22 > tail.length) throw notApk();
  const dir = await readAt(fh, tail.readUInt32LE(end + 16), Math.min(tail.readUInt32LE(end + 12), 64 * 1024 * 1024));
  const entries = new Map();
  for (let p = 0; p + 46 <= dir.length && dir.readUInt32LE(p) === 0x02014b50; ) {
    const n = dir.readUInt16LE(p + 28);
    entries.set(dir.toString('utf8', p + 46, p + 46 + n), { method: dir.readUInt16LE(p + 10), packed: dir.readUInt32LE(p + 20), size: dir.readUInt32LE(p + 24), at: dir.readUInt32LE(p + 42) });
    p += 46 + n + dir.readUInt16LE(p + 30) + dir.readUInt16LE(p + 32);
  }
  return entries;
}

async function zipFile(fh, e) {
  if (e.packed > MANIFEST_MAX || e.size > MANIFEST_MAX) throw notApk();
  const head = await readAt(fh, e.at, 30);
  const data = await readAt(fh, e.at + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), e.packed);
  return e.method === 0 ? data : inflate(data, { maxOutputLength: MANIFEST_MAX });
}

/* ---------------- The binary manifest (pure) ---------------- */

// Attributes are found by their resource id: their names may be missing in a minified APK.
const ATTR = { 0x0101021b: 'versionCode', 0x0101021c: 'versionName', 0x0101020c: 'minSdk', 0x01010270: 'targetSdk', 0x01010271: 'maxSdk', 0x01010591: 'splitRequired', 0x0101064e: 'splitTypes' };

function stringPool(buf, at) {
  const count = buf.readUInt32LE(at + 8);
  const utf8 = (buf.readUInt32LE(at + 16) & 0x100) !== 0;
  const start = at + buf.readUInt32LE(at + 20);
  return (i) => {
    if (i >= count) return '';
    let p = start + buf.readUInt32LE(at + buf.readUInt16LE(at + 2) + i * 4);
    if (utf8) {
      p += buf[p] & 0x80 ? 2 : 1; // length in characters
      const n = buf[p] & 0x80 ? ((buf[p] & 0x7f) << 8) | buf[p + 1] : buf[p];
      p += buf[p] & 0x80 ? 2 : 1;
      return buf.toString('utf8', p, p + n);
    }
    let n = buf.readUInt16LE(p);
    p += 2;
    if (n & 0x8000) {
      n = ((n & 0x7fff) << 16) | buf.readUInt16LE(p);
      p += 2;
    }
    return buf.toString('utf16le', p, p + n * 2);
  };
}

/** { pkg, versionCode, versionName, minSdk, targetSdk, maxSdk, split } of a binary AndroidManifest.xml. */
export function parseManifest(buf) {
  const out = { pkg: null, versionCode: null, versionName: null, minSdk: 1, targetSdk: null, maxSdk: null, split: false };
  let str = () => '';
  let ids = [];
  for (let p = buf.readUInt16LE(2); p + 8 <= buf.length; ) {
    const type = buf.readUInt16LE(p);
    const size = buf.readUInt32LE(p + 4);
    if (size < 8 || p + size > buf.length) break;
    if (type === 0x0001) str = stringPool(buf, p);
    else if (type === 0x0180) ids = Array.from({ length: (size - 8) / 4 }, (_, i) => buf.readUInt32LE(p + 8 + i * 4));
    else if (type === 0x0102) {
      const tag = str(buf.readUInt32LE(p + 20));
      if (tag === 'manifest' || tag === 'uses-sdk') {
        const first = p + 16 + buf.readUInt16LE(p + 24);
        const step = buf.readUInt16LE(p + 26);
        for (let i = 0; i < buf.readUInt16LE(p + 28); i++) {
          const a = first + i * step;
          const nameAt = buf.readUInt32LE(a + 4);
          const kind = buf[a + 15];
          const data = buf.readUInt32LE(a + 16);
          const text = kind === 3 ? str(data) : null;
          const key = ATTR[ids[nameAt]];
          if (tag === 'manifest' && !key && str(nameAt) === 'package') out.pkg = text;
          else if (key === 'splitRequired') out.split ||= data !== 0;
          else if (key === 'splitTypes') out.split ||= !!text;
          else if (key === 'versionName') out.versionName = text; // null when it is a reference to a resource
          else if (key) out[key] = kind === 0x10 || kind === 0x11 ? data : Number(text) || out[key];
        }
      }
    }
    p += size;
  }
  out.targetSdk ??= out.minSdk;
  return out;
}

/** Everything the page needs to know about an APK file. */
export async function readApk(file) {
  const fh = await fs.open(file);
  try {
    const entries = await zipEntries(fh);
    const manifest = entries.get('AndroidManifest.xml');
    if (!manifest) throw notApk(); // an .aab keeps it elsewhere, an .xapk has none
    let info;
    try {
      info = parseManifest(await zipFile(fh, manifest));
    } catch {
      throw notApk();
    }
    if (!info.pkg) throw notApk();
    const abis = [...new Set([...entries.keys()].map((n) => n.match(/^lib\/([^/]+)\/[^/]+\.so$/)?.[1]).filter(Boolean))].sort();
    return { ...info, abis };
  } finally {
    await fh.close();
  }
}

/* ---------------- On which Android versions it can run (pure) ---------------- */

/**
 * The processors a version of the emulator can run apps for, before it is installed (then its own
 * list is read). Google's images translate ARM apps from Android 11 up, 32-bit ones in 11 only.
 */
export const expectedAbis = (api, host) => (host !== 'x86_64' ? ['arm64-v8a'] : Number(api) >= 31 ? ['x86_64', 'arm64-v8a'] : Number(api) >= 30 ? ['x86_64', 'x86', 'arm64-v8a', 'armeabi-v7a', 'armeabi'] : ['x86_64', 'x86']);

/** Why an app cannot run on an Android version: { code, params }, or null when it can. */
export function cannotRun(app, api, abis) {
  const n = Math.floor(Number(api));
  if (n < app.minSdk) return { code: 'mb_fit_min', params: { min: app.minSdk } };
  if (app.maxSdk && n > app.maxSdk) return { code: 'mb_fit_max', params: { max: app.maxSdk } };
  // Android 14 refuses apps made for Android 5.1 and older, Android 15 those for 6.0 and older.
  const oldest = n >= 35 ? 24 : n >= 34 ? 23 : 0;
  if (app.targetSdk < oldest) return { code: 'mb_fit_target', params: { target: app.targetSdk } };
  if (app.abis.length && !app.abis.some((a) => abis.includes(a))) return { code: 'mb_fit_abi', params: { abis: app.abis.join(', ') } };
  return null;
}

/* ---------------- Uploaded APKs ---------------- */

const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;
const folder = () => path.join(historySettings().root, 'mobile-apks');
const gone = () => mobileError(404, 'mb_apk_gone', {}, 'This APK is no longer on the server.');

export async function listApks() {
  const ids = (await fs.readdir(folder()).catch(() => [])).filter((x) => UUID.test(x));
  const all = await Promise.all(ids.map((id) => fs.readFile(path.join(folder(), id, 'info.json'), 'utf8').then(JSON.parse).catch(() => null)));
  return all.filter(Boolean).sort((a, b) => b.at - a.at);
}

export async function findApk(id) {
  const apk = UUID.test(String(id)) && (await listApks()).find((x) => x.id === id);
  if (!apk) throw gone();
  return { ...apk, file: path.join(folder(), apk.id, 'app.apk') };
}

export async function addApk(stream, name) {
  const id = crypto.randomUUID();
  const dir = path.join(folder(), id);
  await fs.mkdir(dir, { recursive: true });
  try {
    const file = path.join(dir, 'app.apk');
    const size = await receiveApk(stream, name, file);
    const info = { id, name: path.basename(String(name)).slice(0, 120), size, at: Date.now(), ...(await readApk(file)) };
    await fs.writeFile(path.join(dir, 'info.json'), JSON.stringify(info));
    return info;
  } catch (err) {
    await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
    throw err;
  }
}

export async function hashFile(file) {
  const hash = crypto.createHash('sha256');
  await pipeline(createReadStream(file), hash);
  return hash.digest('hex');
}

const hashes = new Map(); // id → SHA-256 of an uploaded APK, which never changes
/** Two builds often have the same package and version: only their content tells them apart. */
export function apkHash(id) {
  if (!hashes.has(id)) hashes.set(id, hashFile(path.join(folder(), id, 'app.apk')).catch(() => (hashes.delete(id), null)));
  return hashes.get(id);
}

export async function removeApk(id) {
  if (!UUID.test(String(id))) throw gone();
  hashes.delete(id);
  await fs.rm(path.join(folder(), id), { recursive: true, force: true });
}
