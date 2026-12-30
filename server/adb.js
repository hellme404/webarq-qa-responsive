/* Mobile App module: talking to Android devices and emulators through adb (Android Debug Bridge).
 *
 * The first half runs adb; the second half is pure: it quotes values for the shell of the device and
 * reads the text Android's own tools print (pm, am, dumpsys, uiautomator, logcat).
 *
 * adb is not part of this project. It is looked for in ADB_PATH, tools/platform-tools (in this
 * project, ignored by git), the usual places of the Android SDK, and the PATH, again on every
 * listing: putting it there needs no restart. */

import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { CodedError } from './session.js';

const PROJECT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const EXE = process.platform === 'win32' ? '.exe' : '';
const MAX_OUTPUT = 96 * 1024 * 1024;

export const mobileError = (status, code, params, message) => Object.assign(new CodedError(code, params, message), { status });

/* ---------------- Finding adb and the emulator ---------------- */

function sdkFolders(env = process.env) {
  return [
    path.join(PROJECT, 'tools'),
    env.ANDROID_HOME,
    env.ANDROID_SDK_ROOT,
    env.LOCALAPPDATA && path.join(env.LOCALAPPDATA, 'Android', 'Sdk'),
    path.join(os.homedir(), 'Android', 'Sdk'),
    path.join(os.homedir(), 'Library', 'Android', 'sdk'),
  ].filter(Boolean);
}

const isFile = (p) => {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
};

const onPath = (name) => (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean).map((dir) => path.join(dir, name)).find(isFile);

export function findAdb(env = process.env) {
  if (env.ADB_PATH) return isFile(env.ADB_PATH) ? env.ADB_PATH : null;
  return sdkFolders(env).map((dir) => path.join(dir, 'platform-tools', `adb${EXE}`)).find(isFile) || onPath(`adb${EXE}`) || null;
}

export function findEmulator(env = process.env) {
  if (env.EMULATOR_PATH) return isFile(env.EMULATOR_PATH) ? env.EMULATOR_PATH : null;
  return sdkFolders(env).map((dir) => path.join(dir, 'emulator', `emulator${EXE}`)).find(isFile) || null;
}

/* ---------------- Running adb ---------------- */

/** A script as ADB_PATH (the fake adb of the tests) runs in Node. */
export const command = (bin, args) => (/\.m?js$/.test(bin) ? [process.execPath, [bin, ...args]] : [bin, args]);

export function spawnAdb(args, { serial, stdio } = {}) {
  const bin = findAdb();
  if (!bin) throw mobileError(409, 'mb_no_adb', {}, 'adb was not found on the QA server.');
  const [cmd, argv] = command(bin, serial ? ['-s', serial, ...args] : args);
  return spawn(cmd, argv, { windowsHide: true, stdio: stdio || ['ignore', 'pipe', 'pipe'] });
}

let daemon = null;
/** Start the adb daemon once, with no pipes of ours: it lives on and would keep them open. */
function ensureDaemon() {
  daemon ??= new Promise((resolve) => {
    const p = spawnAdb(['start-server'], { stdio: 'ignore' });
    const timer = setTimeout(resolve, 15_000);
    p.on('error', () => (clearTimeout(timer), resolve()));
    p.on('exit', () => (clearTimeout(timer), resolve()));
  }).catch((err) => {
    daemon = null;
    throw err;
  });
  return daemon;
}

/** What adb itself complains about, as an error a tester can act on. */
export function adbProblem(stderr) {
  const s = String(stderr);
  if (/unauthorized/i.test(s)) return mobileError(409, 'mb_unauthorized', {}, 'The phone has not allowed this computer yet: accept "Allow USB debugging" on its screen.');
  if (/device offline|device '.*' not found|no devices\/emulators|device still (connecting|authorizing)|error: closed/i.test(s)) return mobileError(409, 'mb_device_gone', {}, 'The device is not connected any more.');
  return null;
}

/**
 * Run adb to its end. Resolves { code, out, err }: `out` is a Buffer with `binary`, else text.
 * Rejects when adb is missing, the device is gone, or it takes longer than `timeoutMs`.
 */
export async function adb(args, { serial, timeoutMs = 20_000, binary = false } = {}) {
  await ensureDaemon();
  return new Promise((resolve, reject) => {
    const p = spawnAdb(args, { serial });
    const out = [];
    let size = 0;
    let err = '';
    let settled = false;
    const finish = (fn) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      fn();
    };
    const timer = setTimeout(() => {
      p.kill();
      finish(() => reject(mobileError(504, 'mb_timeout', { s: Math.round(timeoutMs / 1000) }, `The device did not answer within ${Math.round(timeoutMs / 1000)} s.`)));
    }, timeoutMs);
    const done = (code) =>
      finish(() => {
        const problem = code ? adbProblem(err) : null;
        if (problem) return reject(problem);
        const buf = Buffer.concat(out);
        resolve({ code, out: binary ? buf : buf.toString('utf8').replace(/\r\n/g, '\n'), err });
      });
    p.stdout.on('data', (c) => {
      size += c.length;
      if (size > MAX_OUTPUT) p.kill();
      else out.push(c);
    });
    p.stderr.on('data', (c) => (err = (err + c).slice(-8000)));
    p.on('error', (e) => finish(() => reject(mobileError(500, 'mb_adb_failed', { message: e.message }, e.message))));
    p.on('close', done);
    // A daemon restarted by this very command keeps the pipes open: do not wait for "close" for ever.
    p.on('exit', (code) => setTimeout(done, 1500, code).unref());
  });
}

/** A command line for the shell of the device. Every value in it must have gone through q(). */
export const shell = (serial, line, opts) => adb(['shell', line], { serial, ...opts });

/* ---------------- Values in a shell line (pure) ---------------- */

/** One argument for the device's shell, whatever it contains. */
export const q = (v) => `'${String(v).replace(/'/g, `'\\''`)}'`;

const PACKAGE = /^[A-Za-z]\w*(\.[A-Za-z]\w*)+$/;
const PERMISSION = /^[A-Za-z][\w.]{2,150}$/;
const ADDRESS = /^(\[[0-9a-f:]+\]|[a-z0-9][a-z0-9.-]{0,200})(:(\d{1,5}))?$/i;

export function packageName(v) {
  const s = String(v ?? '');
  if (!PACKAGE.test(s) || s.length > 200) throw mobileError(400, 'mb_bad_package', { pkg: s.slice(0, 80) }, 'Not a valid package name.');
  return s;
}
export function permissionName(v) {
  const s = String(v ?? '');
  if (!PERMISSION.test(s)) throw mobileError(400, 'mb_bad_permission', {}, 'Not a valid permission name.');
  return s;
}
/** host or host:port of a phone on the network. */
export function deviceAddress(v, defaultPort = 5555) {
  const m = String(v ?? '').trim().match(ADDRESS);
  const port = m?.[3] ? Number(m[3]) : defaultPort;
  if (!m || !(port > 0 && port < 65536)) throw mobileError(400, 'mb_bad_address', {}, 'Not a valid address: use IP:port, for example 192.168.1.20:5555.');
  return `${m[1]}:${port}`;
}
/** Text for `input text`, which types ASCII only and wants %s for a space. Lines are typed one by one. */
export function typedLines(text) {
  const s = String(text ?? '').replace(/\r\n?/g, '\n').slice(0, 1000);
  if (/[^\x20-\x7e\n]/.test(s)) throw mobileError(400, 'mb_text_ascii', {}, 'adb can only type plain letters, digits and symbols (no é, ñ or emoji). Type this on the phone itself.');
  return s.split('\n').map((line) => line.replace(/ /g, '%s'));
}

/* ---------------- What Android prints (pure) ---------------- */

/** `adb devices -l` */
export function parseDevices(text) {
  return String(text)
    .split('\n')
    .map((line) => line.trim().match(/^(\S+)\s+(device|offline|unauthorized|authorizing|connecting|recovery|sideload|bootloader|no permissions)\b(.*)$/))
    .filter(Boolean)
    .map(([, serial, state, rest]) => {
      const prop = (k) => rest.match(new RegExp(`\\b${k}:(\\S+)`))?.[1] || '';
      const emulator = /^emulator-\d+$/.test(serial);
      return { serial, state, model: prop('model').replace(/_/g, ' '), emulator, network: !emulator && /:\d+$|_adb-tls-connect/.test(serial) };
    });
}

/** `getprop` */
export function parseProps(text) {
  return Object.fromEntries([...String(text).matchAll(/^\[([^\]]+)\]: \[([^\]]*)\]$/gm)].map((m) => [m[1], m[2]]));
}

export const parsePackages = (text) => [...String(text).matchAll(/^package:(\S+)/gm)].map((m) => m[1]).filter((p) => PACKAGE.test(p)).sort();

/** `dumpsys window`: the app in front; null when Android did not say. A question for a permission belongs to the app that asks. */
export function parseFront(text) {
  const s = String(text);
  const pkg = (s.match(/mFocusedApp=.*?\bu\d+ ([\w.]+)\//) || s.match(/mCurrentFocus=.*?\bu\d+ ([\w.]+)\//))?.[1] || null;
  return pkg && /\.permissioncontroller$|\.packageinstaller$/.test(pkg) ? null : pkg;
}

/** `pm path <pkg>`: where its APK is. The folder gets a new name at every install. */
export const parsePath = (text) => String(text).match(/^package:(\/[\w./~=+-]+\/base\.apk)\s*$/m)?.[1] || null;

/** `dumpsys package <pkg>`: version, SDK levels and the permissions a user is asked for. */
export function parsePackageInfo(text) {
  const s = String(text);
  const one = (re) => s.match(re)?.[1] ?? null;
  const perms = new Map();
  for (const block of s.matchAll(/runtime permissions:\n((?:[ \t]+[\w.]+: granted=.*\n?)*)/g)) {
    for (const m of block[1].matchAll(/([\w.]+): granted=(true|false)/g)) perms.set(m[1], m[2] === 'true');
  }
  return {
    versionName: one(/versionName=(\S+)/),
    versionCode: one(/versionCode=(\d+)/),
    minSdk: Number(one(/minSdk=(\d+)/)) || null,
    targetSdk: Number(one(/targetSdk=(\d+)/)) || null,
    debuggable: /(?:pkgFlags|flags)=\[[^\]]*\bDEBUGGABLE\b/.test(s),
    permissions: [...perms].map(([name, granted]) => ({ name, granted })).sort((a, b) => a.name.localeCompare(b.name)),
  };
}

/** `cmd package resolve-activity --brief`: the component that the app's icon opens. */
export const parseLauncher = (text) => String(text).match(/^\s*([\w.]+\/[\w.$]+)\s*$/m)?.[1] || null;

/** `am start -W` */
export function parseAmStart(text) {
  const s = String(text);
  const n = (k) => (s.match(new RegExp(`^${k}: (\\d+)`, 'm')) ? Number(s.match(new RegExp(`^${k}: (\\d+)`, 'm'))[1]) : null);
  return { ok: /^Status: ok/m.test(s), state: s.match(/^LaunchState: (\w+)/m)?.[1] || null, totalMs: n('TotalTime'), waitMs: n('WaitTime'), error: s.match(/^(?:Error|java\.lang\.\w+): ?(.*)$/m)?.[1] ?? null };
}

/** `adb install`: null when it worked, else the INSTALL_… code. */
export function installFailure(text) {
  const s = String(text);
  if (/^Success/m.test(s)) return null;
  return s.match(/\b(INSTALL_[A-Z_]+|DELETE_[A-Z_]+)\b/)?.[1] || 'UNKNOWN';
}

/** Total PSS in KB from `dumpsys meminfo <pkg>` (both the old and the new layout). */
export function parseMemory(text) {
  const s = String(text);
  const v = s.match(/TOTAL PSS:\s+(\d+)/)?.[1] ?? s.match(/^\s*TOTAL\s+(\d+)/m)?.[1];
  return v ? Number(v) : null;
}

/** `dumpsys gfxinfo <pkg>`; null for an app that draws its frames itself (games, some Flutter apps). */
export function parseFrames(text) {
  const s = String(text);
  const total = Number(s.match(/Total frames rendered: (\d+)/)?.[1] ?? 0);
  if (!total) return null;
  const pct = (p) => Number(s.match(new RegExp(`^\\s*${p}th percentile: (\\d+)ms`, 'm'))?.[1] ?? NaN);
  return { total, janky: Number(s.match(/Janky frames: (\d+)/)?.[1] ?? 0), p50: pct(50) || null, p90: pct(90) || null, p95: pct(95) || null, p99: pct(99) || null };
}

/** CPU time used (user + system, in clock ticks of 10 ms) from /proc/<pid>/stat. */
export function parseCpuTicks(text) {
  const rest = String(text).slice(String(text).lastIndexOf(')') + 2).trim().split(/\s+/);
  const ticks = Number(rest[11]) + Number(rest[12]);
  return Number.isFinite(ticks) ? ticks : null;
}

/* ---------------- Log: lines and crashes (pure) ---------------- */

const LOG_LINE = /^(\d\d-\d\d \d\d:\d\d:\d\d\.\d{3})\s+(\d+)\s+(\d+)\s+([VDIWEF])\s+(.*?)\s*: (.*)$/;

/** A line of `logcat -v threadtime`, or null. */
export function parseLogLine(line) {
  const m = String(line).replace(/\r$/, '').match(LOG_LINE);
  return m ? { time: m[1], pid: Number(m[2]), tid: Number(m[3]), level: m[4], tag: m[5], text: m[6] } : null;
}

/**
 * Finds crashes while the log streams by: Java / Kotlin crashes (FATAL EXCEPTION), apps that stopped
 * responding (ANR) and native crashes (tombstones). feed() takes parsed lines and says whether the line
 * belongs to a crash; flush() ends the one being collected (after a moment without such lines: the
 * rest of the log never stops). Both call `found` with each complete crash. Android's own command line
 * tools (uiautomator, am, …) stop with a FATAL EXCEPTION as well, for example when two programs read the
 * screen at the same time. Theirs has no "Process:" line, which every app has: not a crash of an app.
 */
export function crashFinder(found) {
  let open = null;
  const flush = () => {
    const c = open;
    open = null;
    if (!c) return;
    const text = c.lines.join('\n');
    if (c.type === 'java') {
      const at = c.lines.findIndex((l) => /^(Process: |PID: )/.test(l));
      c.app = text.match(/^Process: ([\w.:]+)/m)?.[1] || null;
      if (!c.app) return;
      c.title = c.lines[at + 1] || c.lines[0];
    } else if (c.type === 'native') {
      c.app = text.match(/>>> ([\w.:]+) <<</)?.[1] || null;
      c.title = text.match(/^signal \d+ \(\w+\).*$/m)?.[0] || 'Native crash';
    } else c.title = text.match(/^Reason: (.*)$/m)?.[1] || 'ANR';
    if (c.type === 'native' && !c.app) return;
    found({ type: c.type, time: c.time, app: c.app?.split(':')[0] || null, title: c.title.slice(0, 500), text: text.slice(0, 40_000) });
  };
  return {
    flush,
    feed(l) {
      const start =
        l.tag === 'AndroidRuntime' && /^FATAL EXCEPTION/.test(l.text) ? 'java' : /^ActivityManager|^ActivityTaskManager/.test(l.tag) && /^ANR in /.test(l.text) ? 'anr' : l.tag === 'DEBUG' && /^\*\*\* \*\*\* \*\*\*/.test(l.text) ? 'native' : null;
      if (start) {
        flush();
        open = { type: start, time: l.time, pid: l.pid, tag: l.tag, lines: [l.text], app: start === 'anr' ? l.text.match(/^ANR in ([\w.:]+)/)?.[1] || null : null };
        return true;
      }
      if (!open || l.pid !== open.pid || l.tag !== open.tag || open.lines.length >= 400) return false;
      open.lines.push(l.text);
      return true;
    },
  };
}
