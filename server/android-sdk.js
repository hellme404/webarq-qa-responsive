/* Mobile App module, testing without a phone: which Android versions Google offers for the emulator,
 * and installing them (with the emulator and adb) into tools/ of this project from the dashboard.
 *
 * The list is Google's own package index (the one Android Studio reads). A package is downloaded only
 * after a tester accepted its licence in the dashboard, is checked against the checksum in the index,
 * and is put in place only when complete. No Java or Android Studio needed. */

import fs from 'node:fs/promises';
import { createWriteStream, existsSync, readFileSync } from 'node:fs';
import { Transform } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { findAdb, mobileError } from './adb.js';

const PROJECT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const REPO = (process.env.ANDROID_REPO_URL || 'https://dl.google.com/android/repository').replace(/\/$/, '');
const INDEX_AGE = 24 * 3600_000;
const MIN_API = 24; // Android 7.0: older ones are hardly in use, and the checks need newer commands
const IMAGE_TAG = 'google_apis'; // with Google Play services (maps, push), and runs ARM apps from Android 11 up

export const sdkDir = () => path.resolve(process.env.ANDROID_TOOLS_DIR || path.join(PROJECT, 'tools'));
/** Of the computer: an emulator is only fast for its own processor. */
export const hostAbi = () => (process.arch === 'arm64' ? 'arm64-v8a' : 'x86_64');
const hostOs = () => ({ win32: 'windows', darwin: 'macosx' })[process.platform] || 'linux';
const EXE = process.platform === 'win32' ? '.exe' : '';
export const emulatorBin = () => process.env.EMULATOR_PATH || path.join(sdkDir(), 'emulator', `emulator${EXE}`);
export const imageDir = (api) => path.join(sdkDir(), 'system-images', `android-${api}`, IMAGE_TAG, hostAbi());

/* ---------------- Google's index (pure) ---------------- */

const tag = (xml, name) => xml.match(new RegExp(`<${name}[^>]*>([\\s\\S]*?)</${name}>`))?.[1] ?? null;

/** Packages of one index file: { path, licence, stable, version, archive: {url, size, sha1} | null }. */
export function parseIndex(xml, { os = hostOs(), arch = process.arch === 'arm64' ? 'aarch64' : 'x64' } = {}) {
  return [...String(xml).matchAll(/<remotePackage path="([^"]+)"[^>]*>([\s\S]*?)<\/remotePackage>/g)].map(([, p, body]) => {
    const archive = [...body.matchAll(/<archive>([\s\S]*?)<\/archive>/g)]
      .map((m) => m[1])
      .find((a) => [null, os].includes(tag(a, 'host-os')) && [null, arch].includes(tag(a, 'host-arch')));
    const complete = archive && tag(archive, 'complete');
    const revision = tag(body, 'revision') || '';
    return {
      path: p,
      licence: body.match(/<uses-license ref="([^"]+)"/)?.[1] || null,
      stable: /<channelRef ref="channel-0"/.test(body),
      version: ['major', 'minor', 'micro'].map((k) => tag(revision, k)).filter(Boolean).join('.'),
      archive: complete ? { url: tag(complete, 'url'), size: Number(tag(complete, 'size')), sha1: complete.match(/<checksum[^>]*>([0-9a-f]{40})</)?.[1] || null } : null,
    };
  });
}

export const parseLicences = (xml) => Object.fromEntries([...String(xml).matchAll(/<license id="([^"]+)"[^>]*>([\s\S]*?)<\/license>/g)].map((m) => [m[1], m[2].replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&').trim()]));

const NAMES = { 24: '7.0', 25: '7.1', 26: '8.0', 27: '8.1', 28: '9', 29: '10', 30: '11', 31: '12', 32: '12L' };
/** The name testers know: API 34 → "14". */
export function androidName(api) {
  const [major, minor] = String(api).split('.').map(Number);
  return `${NAMES[major] || (major >= 33 ? String(major - 20) : `API ${major}`)}${minor ? ` QPR${minor * 2}` : ''}`;
}

/** The Android versions to offer, newest first: released ones only, one package per version. */
export function imagesOf(packages, abi = hostAbi()) {
  return packages
    .map((p) => ({ p, m: p.path.match(/^system-images;android-(\d+(?:\.\d+)?);([\w-]+);([\w-]+)$/) }))
    .filter(({ p, m }) => m && m[2] === IMAGE_TAG && m[3] === abi && p.stable && p.archive?.sha1 && Number(m[1]) >= MIN_API)
    .map(({ p, m }) => ({ id: p.path, api: m[1].replace(/\.0$/, ''), dir: m[1], name: androidName(m[1]), size: p.archive.size, licence: p.licence, url: `sys-img/${IMAGE_TAG}/${p.archive.url}`, sha1: p.archive.sha1 }))
    .sort((a, b) => Number(b.api) - Number(a.api));
}

/* ---------------- What is offered and what is here ---------------- */

let index = null; // { at, images, tools: {emulator, 'platform-tools'}, licences }
let reading = null;

async function readIndex() {
  if (index && Date.now() - index.at < INDEX_AGE) return index;
  const file = path.join(sdkDir(), 'catalogue.json');
  reading ??= (async () => {
    try {
      const get = async (p) => {
        const res = await fetch(`${REPO}/${p}`, { signal: AbortSignal.timeout(30_000) });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        return res.text();
      };
      const [repo, img] = await Promise.all([get('repository2-3.xml'), get(`sys-img/${IMAGE_TAG}/sys-img2-3.xml`)]);
      const tools = {};
      for (const id of ['emulator', 'platform-tools']) {
        const p = parseIndex(repo).find((x) => x.path === id && x.stable && x.archive?.sha1);
        if (p) tools[id] = { id, version: p.version, size: p.archive.size, licence: p.licence, url: p.archive.url, sha1: p.archive.sha1 };
      }
      index = { at: Date.now(), images: imagesOf(parseIndex(img)), tools, licences: { ...parseLicences(img), ...parseLicences(repo) } };
      await fs.mkdir(sdkDir(), { recursive: true });
      await fs.writeFile(file, JSON.stringify(index));
    } catch (err) {
      // Without internet: the list as it was last read, so installed versions still show.
      const saved = await fs.readFile(file, 'utf8').then(JSON.parse).catch(() => null);
      if (!saved) throw mobileError(502, 'mb_sdk_offline', { message: err.message }, `Google's package list cannot be read: ${err.message}`);
      index = { ...saved, at: Date.now() - INDEX_AGE + 60_000 };
    }
    return index;
  })().finally(() => (reading = null));
  return reading;
}

/** The processors an installed Android version can run apps for, from the version itself. */
export function installedAbis(dir) {
  try {
    const list = readFileSync(path.join(dir, 'build.prop'), 'utf8').match(/^ro\.(?:system\.|vendor\.)?product\.cpu\.abilist=(.+)$/m)?.[1];
    return list ? list.trim().split(',').filter(Boolean) : null;
  } catch {
    return null;
  }
}
const installed = (dir) => existsSync(path.join(imageDir(dir), 'system.img'));

export async function sdkState() {
  const i = await readIndex();
  const tools = Object.values(i.tools).map((x) => ({ id: x.id, version: x.version, size: x.size, licence: x.licence, installed: x.id === 'emulator' ? existsSync(emulatorBin()) : !!findAdb() }));
  return {
    tools,
    images: i.images.map(({ id, api, dir, name, size, licence }) => ({ id, api, name, size, licence, installed: installed(dir), abis: installed(dir) ? installedAbis(imageDir(dir)) : null })),
    jobs: [...jobs.values()].map(({ id, state, done, total, error }) => ({ id, state, done, total, error })),
  };
}

export async function findImage(api) {
  const found = (await readIndex()).images.find((x) => x.api === String(api));
  if (!found) throw mobileError(404, 'mb_no_image', {}, 'This Android version is not available.');
  return { ...found, installed: installed(found.dir), path: imageDir(found.dir) };
}

export async function licenceText(id) {
  const text = (await readIndex()).licences[id];
  if (!text) throw mobileError(404, 'mb_no_licence', {}, 'This licence text was not found.');
  return { id, text };
}

/* ---------------- Installing ---------------- */

/** @type {Map<string, {id: string, state: 'waiting'|'download'|'extract'|'error', done: number, total: number, error: object|null, abort: AbortController}>} */
const jobs = new Map();
let queue = Promise.resolve();

/** Install packages whose licences were accepted: `licences` are the ids the tester agreed to. */
export async function installPackages({ ids, licences } = {}) {
  const i = await readIndex();
  const known = new Map([...i.images, ...Object.values(i.tools)].map((x) => [x.id, x]));
  const list = (Array.isArray(ids) ? ids : []).map((id) => known.get(id));
  if (!list.length || list.some((x) => !x)) throw mobileError(404, 'mb_no_image', {}, 'This Android version is not available.');
  const missing = list.find((x) => !(Array.isArray(licences) && licences.includes(x.licence)));
  if (missing) throw mobileError(400, 'mb_licence', {}, 'Accept the licence first.');
  const need = list.reduce((n, x) => n + x.size * 5, 0); // the ZIP and what comes out of it
  await fs.mkdir(sdkDir(), { recursive: true });
  const disk = await fs.statfs(sdkDir()).catch(() => null);
  if (disk && disk.bavail * disk.bsize < need) throw mobileError(507, 'mb_disk', { gb: Math.ceil(need / 1024 ** 3) }, `Not enough room on the disk: about ${Math.ceil(need / 1024 ** 3)} GB needed.`);
  for (const x of list) {
    if (jobs.has(x.id) && jobs.get(x.id).state !== 'error') continue;
    const job = { id: x.id, state: 'waiting', done: 0, total: x.size, error: null, abort: new AbortController() };
    jobs.set(x.id, job);
    queue = queue.then(() => install(x, job)).catch((err) => console.error('[sdk]', err));
  }
  return sdkState();
}

export async function cancelInstall({ id } = {}) {
  const job = jobs.get(id);
  job?.abort.abort();
  jobs.delete(id);
  return sdkState();
}

async function install(x, job) {
  if (job.abort.signal.aborted) return;
  const tmp = path.join(sdkDir(), '.tmp', crypto.randomUUID());
  try {
    const zip = path.join(tmp, 'package.zip');
    const out = path.join(tmp, 'out');
    await fs.mkdir(out, { recursive: true });
    job.state = 'download';
    await download(`${REPO}/${x.url}`, zip, x, job);
    job.state = 'extract';
    await unzip(zip, out, job.abort.signal);
    await fs.rm(zip);
    const [folder] = await fs.readdir(out); // every package has one folder in it
    const target = x.dir ? imageDir(x.dir) : path.join(sdkDir(), x.id);
    await fs.rm(target, { recursive: true, force: true });
    await fs.mkdir(path.dirname(target), { recursive: true });
    // A virus scanner may still be reading the files that were just written.
    for (let n = 0; ; n++) {
      try {
        await fs.rename(path.join(out, folder), target);
        break;
      } catch (err) {
        if (n >= 20) throw err;
        await new Promise((r) => setTimeout(r, 1000));
      }
    }
    jobs.delete(x.id);
  } catch (err) {
    if (job.abort.signal.aborted) return;
    console.error(`[sdk] ${x.id}:`, err.message);
    Object.assign(job, { state: 'error', error: { code: err.code?.startsWith?.('mb_') ? err.code : 'mb_sdk_failed', params: err.params || { message: String(err.message).slice(0, 200) } } });
  } finally {
    await fs.rm(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 }).catch(() => {});
  }
}

/** Download with the checksum of the index; a broken connection goes on where it stopped. */
async function download(url, file, { size, sha1 }, job) {
  const hash = crypto.createHash('sha1');
  for (let tries = 0; job.done < size; tries++) {
    const from = job.done;
    try {
      const res = await fetch(url, { signal: job.abort.signal, headers: from ? { range: `bytes=${from}-` } : {} });
      if (!res.ok || (from && res.status !== 206)) throw new Error(`HTTP ${res.status}`);
      const count = new Transform({
        transform(chunk, _enc, cb) {
          hash.update(chunk);
          job.done += chunk.length;
          cb(job.done > size ? new Error('larger than announced') : null, chunk);
        },
      });
      await pipeline(res.body, count, createWriteStream(file, { flags: from ? 'r+' : 'w', start: from }), { signal: job.abort.signal });
      if (job.done < size) throw new Error('connection closed');
    } catch (err) {
      if (job.abort.signal.aborted || tries >= 5 || job.done > size) throw err;
      await new Promise((r) => setTimeout(r, 2000 * (tries + 1)));
    }
  }
  if (hash.digest('hex') !== sha1) throw mobileError(502, 'mb_sdk_checksum', {}, 'The download is damaged (wrong checksum). Try again.');
}

/** With what the system has: bsdtar reads ZIP on Windows and macOS, unzip on Linux. */
function unzip(zip, out, signal) {
  const [cmd, args] = process.platform === 'linux' ? ['unzip', ['-q', '-o', zip, '-d', out]] : [process.platform === 'win32' ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xf', zip, '-C', out]];
  return new Promise((resolve, reject) => {
    const p = spawn(cmd, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], signal });
    let err = '';
    p.stderr.on('data', (c) => (err = (err + c).slice(-500)));
    p.on('error', reject);
    p.on('close', (code) => (code ? reject(new Error(err.trim() || `${cmd} ${code}`)) : resolve()));
  });
}

/** Remove a version to make room. */
export async function removeImage(api) {
  const x = await findImage(api);
  await fs.rm(x.path, { recursive: true, force: true, maxRetries: 5, retryDelay: 500 });
  return sdkState();
}
