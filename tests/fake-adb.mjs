/* A stand-in for adb with one phone and one small shop app, so the Mobile App module can be tested
 * without a device: ADB_PATH=tests/fake-adb.mjs FAKE_ADB_DIR=<empty folder>.
 *
 * Every adb call is its own process, so the "phone" lives in files of FAKE_ADB_DIR: state.json, the
 * log (logcat.txt) and every shell line it was asked to run (calls.txt), which the tests read.
 * The printed texts follow what Android 14 prints. It cannot prove that a real phone behaves so. */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { encodePng } from '../server/png.js';

const DIR = process.env.FAKE_ADB_DIR;
const SERIAL = 'FAKE0001';
const SHOP = 'id.webarq.demoshop';
const [W, H] = [360, 800];
let base = DIR; // a virtual phone (fake-emulator.mjs) has a folder of its own
const file = (name) => path.join(base, name);
const emulators = () => fs.readdirSync(DIR).filter((d) => /^emulator-\d+$/.test(d) && fs.existsSync(path.join(DIR, d, 'on')));
const out = (s) => process.stdout.write(s);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const pause = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);

/* ---------------- State ---------------- */

const FRESH = {
  gone: false,
  apps: { [SHOP]: { version: '2.4.1', code: 241, perms: { 'android.permission.CAMERA': false, 'android.permission.POST_NOTIFICATIONS': true } } },
  pid: 0,
  nextPid: 4100,
  screen: 'launcher', // launcher, login, home
  fields: { email: '', password: '' },
  focus: null,
  cart: 0,
  night: 'no',
  settings: { 'system/font_scale': '1.0', 'system/accelerometer_rotation': '1', 'system/user_rotation': '0', 'global/wifi_on': '1', 'global/mobile_data': '1' },
  locale: '',
};

function load() {
  for (let i = 0; i < 20; i++) {
    try {
      return { ...structuredClone(FRESH), ...JSON.parse(fs.readFileSync(file('state.json'), 'utf8')) };
    } catch (err) {
      if (err.code === 'ENOENT') return structuredClone(FRESH);
      pause(20); // being replaced by another call right now
    }
  }
  throw new Error('state.json cannot be read');
}
function store(state) {
  const tmp = file(`state.${process.pid}.tmp`);
  fs.writeFileSync(tmp, JSON.stringify(state));
  for (let i = 0; i < 20; i++) {
    try {
      return fs.renameSync(tmp, file('state.json'));
    } catch {
      pause(20);
    }
  }
}

const logLine = (pid, level, tag, text) => {
  const d = new Date();
  const p = (n, l = 2) => String(n).padStart(l, '0');
  fs.appendFileSync(file('logcat.txt'), `${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}.${p(d.getMilliseconds(), 3)} ${p(pid, 5)} ${p(pid, 5)} ${level} ${tag}: ${text}\n`);
};

/* ---------------- The screen ---------------- */

const el = (id, text, box, o = {}) => ({ id: id && `${SHOP}:id/${id}`, text, desc: '', cls: 'android.widget.TextView', click: false, box, color: [226, 232, 244], ...o });
function elements(s) {
  if (s.screen === 'login')
    return [
      el('title', 'Masuk ke akun', [20, 60, 340, 110]),
      el('email', s.fields.email, [20, 140, 340, 190], { cls: 'android.widget.EditText', click: true, focused: s.focus === 'email' }),
      el('password', '•'.repeat(s.fields.password.length), [20, 210, 340, 260], { cls: 'android.widget.EditText', click: true, password: true, focused: s.focus === 'password' }),
      el('login', 'Masuk', [20, 290, 340, 345], { cls: 'android.widget.Button', click: true, color: [0, 129, 195] }),
      ...(s.error ? [el('error', 'Email atau password salah', [20, 360, 340, 390], { color: [255, 180, 190] })] : []),
    ];
  if (s.screen === 'home')
    return [
      el('title', `Halo, ${s.fields.email}`, [20, 60, 250, 110]),
      el('cart', '', [270, 60, 340, 110], { cls: 'android.widget.ImageButton', click: true, desc: `Keranjang, ${s.cart} barang`, color: [0, 171, 190] }),
      ...['Kopi', 'Teh', 'Susu'].flatMap((name, i) => [
        el('name', name, [20, 140 + i * 80, 220, 190 + i * 80]),
        el('buy', 'Beli', [240, 140 + i * 80, 340, 190 + i * 80], { cls: 'android.widget.Button', click: true, color: [0, 129, 195] }),
      ]),
      el('crash', 'Bayar', [20, 420, 340, 475], { cls: 'android.widget.Button', click: true, color: [214, 60, 80] }),
    ];
  return [el('', 'Demo Shop', [130, 600, 230, 660], { click: true, color: [0, 171, 190] })];
}

const xmlText = (s) => String(s).replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;');
function dump(s) {
  const node = (e) =>
    `<node index="0" text="${xmlText(e.text)}" resource-id="${e.id}" class="${e.cls}" package="${SHOP}" content-desc="${xmlText(e.desc)}" checkable="false" clickable="${e.click}" focused="${!!e.focused}" long-clickable="false" password="${!!e.password}" bounds="[${e.box[0]},${e.box[1]}][${e.box[2]},${e.box[3]}]" />`;
  return `<?xml version='1.0' encoding='UTF-8' standalone='yes' ?><hierarchy rotation="0"><node index="0" text="" resource-id="android:id/content" class="android.widget.FrameLayout" package="${SHOP}" content-desc="" checkable="false" clickable="false" focused="false" long-clickable="false" password="false" bounds="[0,0][${W},${H}]">${elements(s).map(node).join('')}</node></hierarchy>`;
}

function picture(s) {
  const land = s.settings['system/accelerometer_rotation'] === '0' && s.settings['system/user_rotation'] === '1';
  const [w, h] = land ? [H, W] : [W, H];
  const data = new Uint8Array(w * h * 4);
  const fill = ([x1, y1, x2, y2], [r, g, b]) => {
    for (let y = Math.max(0, y1); y < Math.min(h, y2); y++)
      for (let x = Math.max(0, x1); x < Math.min(w, x2); x++) data.set([r, g, b, 255], (y * w + x) * 4);
  };
  fill([0, 0, w, h], s.night === 'yes' ? [12, 20, 40] : [250, 251, 253]);
  fill([0, 0, w, 24], [0, 18, 58]);
  for (const e of elements(s)) {
    fill(e.box, e.focused ? [160, 215, 255] : e.color);
    for (let i = 0; i < e.text.length; i++) fill([e.box[0] + 8 + i * 8, e.box[1] + 18, e.box[0] + 13 + i * 8, e.box[1] + 30], e.click && !/EditText/.test(e.cls) ? [255, 255, 255] : [40, 60, 100]);
  }
  return encodePng({ width: w, height: h, data });
}

/* ---------------- What the app does ---------------- */

function openShop(s) {
  if (!s.pid) {
    s.pid = s.nextPid++;
    if (s.apps[SHOP]?.crash) {
      for (const l of ['FATAL EXCEPTION: main', `Process: ${SHOP}, PID: ${s.pid}`, 'java.lang.IllegalStateException: no API key', '\tat id.webarq.demoshop.App.onCreate(App.kt:12)']) logLine(s.pid, 'E', 'AndroidRuntime', l);
      s.pid = 0;
      return;
    }
    s.screen = 'login';
    s.fields = { email: '', password: '' };
    s.error = false;
    logLine(s.pid, 'I', 'DemoShop', 'started');
  }
}
function tap(s, x, y) {
  const e = elements(s).find((n) => x >= n.box[0] && x < n.box[2] && y >= n.box[1] && y < n.box[3]);
  const id = e?.id.replace(/^.*\//, '');
  if (s.screen === 'launcher') return e && openShop(s);
  s.focus = id === 'email' || id === 'password' ? id : null;
  if (id === 'login') {
    const ok = s.fields.email && s.fields.password === 'rahasia 1$';
    s.screen = ok ? 'home' : 'login';
    s.error = !ok;
    logLine(s.pid, ok ? 'I' : 'W', 'DemoShop', ok ? 'login ok' : 'login refused: 401');
  } else if (id === 'buy') s.cart += 1;
  else if (id === 'crash') {
    for (const l of ['FATAL EXCEPTION: main', `Process: ${SHOP}, PID: ${s.pid}`, "java.lang.NullPointerException: Attempt to invoke virtual method 'int Cart.total()' on a null object reference", '\tat id.webarq.demoshop.PayActivity.onPay(PayActivity.kt:42)']) logLine(s.pid, 'E', 'AndroidRuntime', l);
    s.pid = 0;
    s.screen = 'launcher';
  }
}

/* ---------------- A little of the device's shell ---------------- */

/** Splits a line into commands of words, as sh does with quotes; what is quoted stays one word. */
function parse(line) {
  const commands = [[]];
  let word = null;
  for (let i = 0; i < line.length; i++) {
    const c = line[i];
    if (c === "'" || c === '"') {
      const end = line.indexOf(c, i + 1);
      word = (word ?? '') + line.slice(i + 1, end);
      i = end;
    } else if (c === '\\') word = (word ?? '') + line[++i];
    else if (/\s/.test(c)) {
      if (word !== null) commands.at(-1).push(word);
      word = null;
    } else if (c === ';') {
      if (word !== null) commands.at(-1).push(word);
      word = null;
      commands.push([]);
    } else word = (word ?? '') + c;
  }
  if (word !== null) commands.at(-1).push(word);
  return commands.filter((c) => c.length);
}

const meminfo = (s) => `Applications Memory Usage (in Kilobytes):\n\n** MEMINFO in pid ${s.pid} [${SHOP}] **\n                   Pss  Private\n        TOTAL    98304    90000\n\n App Summary\n           TOTAL PSS:    ${98304 + (Date.now() % 4000)}            TOTAL RSS:   190000\n`;
const gfxinfo = () => `** Graphics info for pid 1 [${SHOP}] **\n\nStats since: 1ns\nTotal frames rendered: 400\nJanky frames: 22 (5.50%)\nJanky frames (legacy): 40 (10.00%)\n50th percentile: 9ms\n90th percentile: 15ms\n95th percentile: 19ms\n99th percentile: 61ms\n`;
const stat = (s) => `${s.pid} (arq.demo shop) S 600 600 0 0 -1 1077952832 1 0 0 0 ${Math.floor(Date.now() / 50)} 0 0 0 10 -10 40 0 1 1 1`;

function run(s, w) {
  const cmd = w.join(' ');
  const app = (name) => s.apps[name];
  const at = (flag) => w[w.indexOf(flag) + 1];
  if (w[0] === 'echo') return `${w.slice(1).join(' ')}\n`;
  if (cmd === 'getprop sys.boot_completed') return '1\n';
  if (w[0] === 'getprop') return `[ro.build.version.release]: [14]\n[ro.build.version.sdk]: [34]\n[ro.product.cpu.abi]: [arm64-v8a]\n[ro.product.manufacturer]: [Webarq]\n[ro.product.model]: [Fake Phone]\n`;
  if (cmd.startsWith('dumpsys window displays') && !cmd.includes('mFocusedApp')) return `mCurrentRotation=ROTATION_${s.settings['system/accelerometer_rotation'] === '0' && s.settings['system/user_rotation'] === '1' ? 90 : 0}\n`;
  if (/^dumpsys window.*mFocusedApp/.test(cmd)) return `  mCurrentFocus=Window{1a2b3c u0 NotificationShade}\n  mFocusedApp=ActivityRecord{3f72626 u0 ${s.pid && s.screen !== 'launcher' ? `${SHOP}/.MainActivity` : 'com.google.android.apps.nexuslauncher/.NexusLauncherActivity'} t28}\n`;
  if (w[0] === 'pm' && w[1] === 'path' && w[2] !== 'android') return app(w[2]) ? `package:/data/app/~~${app(w[2]).at || 0}==/${w[2]}-x_y==/base.apk\n` : '';
  if (w[0] === 'sha256sum') {
    const a = Object.values(s.apps).find((x) => w[1].includes(`~~${x.at || 0}==`));
    return a ? `${a.sha || '0'.repeat(64)}  ${w[1]}\n` : '';
  }
  if (w[0] === 'dumpsys' && w[1] === 'meminfo') return s.pid ? meminfo(s) : 'No process found\n';
  if (cmd === 'pm path android') return 'package:/system/framework/framework-res.apk\n';
  if (w[0] === 'pidof') return s.pid && w[1] === SHOP ? `${s.pid}\n` : '';
  if (w[0] === 'input') {
    if (w[1] === 'tap') tap(s, Number(w[2]), Number(w[3]));
    if (w[1] === 'swipe' && w[2] === w[4] && w[3] === w[5]) tap(s, Number(w[2]), Number(w[3]));
    if (w[1] === 'text' && s.focus) s.fields[s.focus] += w[2].replace(/%s/g, ' ');
    if (w[1] === 'keyevent' && w[2] === '3') s.screen = 'launcher';
    if (w[1] === 'keyevent' && w[2] === '67' && s.focus) s.fields[s.focus] = s.fields[s.focus].slice(0, -1);
    return '';
  }
  if (cmd.startsWith('pm list packages')) return Object.keys(s.apps).map((p) => `package:${p}\n`).join('');
  if (w[0] === 'pm' && w[1] === 'clear') {
    if (!app(w[2])) return 'Failed\n';
    s.pid = 0;
    s.screen = 'launcher';
    s.cart = 0;
    for (const p of Object.keys(app(w[2]).perms)) app(w[2]).perms[p] = false;
    return 'Success\n';
  }
  if (w[0] === 'pm' && (w[1] === 'grant' || w[1] === 'revoke')) {
    app(w[2]).perms[w[3]] = w[1] === 'grant';
    return '';
  }
  if (cmd.startsWith('dumpsys package')) {
    const a = app(w[2]);
    if (!a) return `Unable to find package: ${w[2]}\n`;
    return `Packages:\n  Package [${w[2]}] (abc):\n    versionCode=${a.code} minSdk=24 targetSdk=34\n    versionName=${a.version}\n    flags=[ DEBUGGABLE HAS_CODE ALLOW_CLEAR_USER_DATA ]\n    install permissions:\n      android.permission.INTERNET: granted=true\n    User 0: ceDataInode=1 installed=true\n      runtime permissions:\n${Object.entries(a.perms).map(([p, g]) => `        ${p}: granted=${g}, flags=[ USER_SET ]\n`).join('')}\n`;
  }
  // A phone with a PIN that nobody entered since its start: a file "locked" in its folder.
  const locked = fs.existsSync(file('locked'));
  if (cmd === 'am get-started-user-state 0') return locked ? 'RUNNING_LOCKED\n' : 'RUNNING_UNLOCKED\n';
  if (cmd.startsWith('cmd package resolve-activity')) return app(w.at(-1)) && !locked ? `priority=0 preferredOrder=0 match=0x108000 specificIndex=-1 isDefault=false\n${w.at(-1)}/.MainActivity\n` : 'No activity found\n';
  if (cmd.startsWith('am force-stop')) {
    s.pid = 0;
    s.screen = 'launcher';
    return '';
  }
  if (cmd.startsWith('am start') && w.includes('-d')) {
    if (!/^(https?|demoshop):/.test(at('-d'))) return 'Error: Activity not started, unable to resolve Intent { act=android.intent.action.VIEW }\n';
    openShop(s);
    return 'Status: ok\nTotalTime: 300\nComplete\n';
  }
  if (cmd.startsWith('am start')) {
    const cold = !s.pid;
    openShop(s);
    return `Starting: Intent { act=android.intent.action.MAIN }\nStatus: ok\nLaunchState: ${cold ? 'COLD' : 'HOT'}\nActivity: ${SHOP}/.MainActivity\nTotalTime: ${cold ? 820 + (Date.now() % 90) : 60}\nWaitTime: 900\nComplete\n`;
  }
  if (cmd.startsWith('cmd uimode night')) {
    if (w[3]) s.night = w[3];
    return `Night mode: ${s.night}\n`;
  }
  if (w[0] === 'settings' && w[1] === 'get') return `${s.settings[`${w[2]}/${w[3]}`] ?? 'null'}\n`;
  if (w[0] === 'settings' && w[1] === 'put') {
    s.settings[`${w[2]}/${w[3]}`] = w[4];
    return '';
  }
  if (w[0] === 'svc') {
    s.settings[w[1] === 'wifi' ? 'global/wifi_on' : 'global/mobile_data'] = w[2] === 'enable' ? '1' : '0';
    return '';
  }
  if (cmd.startsWith('cmd locale get-app-locales')) return `Locales for ${w[3]} for user 0 are [${s.locale}]\n`;
  if (cmd.startsWith('cmd locale set-app-locales')) {
    s.locale = w.includes('--locales') ? at('--locales') : '';
    return '';
  }
  if (w[0] === 'kill') {
    fs.writeFileSync(file('stop-recording'), '');
    return '';
  }
  return '';
}

async function shell(line) {
  fs.appendFileSync(path.join(DIR, 'calls.txt'), `${line}\n`);
  const s = load();
  if (line.includes('uiautomator dump')) {
    await sleep(60);
    return out(dump(load()));
  }
  if (line.startsWith('P=$(pidof')) return out(`@@${s.pid || ''}\n${s.pid ? `${stat(s)}\n` : ''}@@\n${s.pid ? meminfo(s) : 'No process found\n'}@@\n${s.pid ? gfxinfo() : 'No process found\n'}`);
  if (line.startsWith('screenrecord')) {
    const remote = line.match(/(\/sdcard\/\S+\.mp4)/)[1];
    fs.rmSync(file('stop-recording'), { force: true });
    out('pid:4242\n');
    while (!fs.existsSync(file('stop-recording'))) await sleep(50);
    fs.writeFileSync(file(path.basename(remote)), 'not really an mp4');
    return undefined;
  }
  const before = JSON.stringify(s);
  const text = parse(line).map((w) => run(s, w)).join('');
  if (JSON.stringify(s) !== before) store(s);
  return out(text);
}

/* ---------------- adb ---------------- */

async function main(args) {
  fs.mkdirSync(DIR, { recursive: true });
  if (args[0] === 'start-server') return;
  const s = load();
  if (args[0] === 'devices') return out(`List of devices attached\n${s.gone ? '' : `${SERIAL}               device usb:1-1 product:fake model:Fake_Phone device:fake transport_id:1\n`}ASKME123               unauthorized usb:1-2 transport_id:2\n\n${emulators().map((e) => `${e}          device product:sdk model:sdk_gphone64 device:emu64x transport_id:9\n`).join('')}`);
  if (args[0] === 'connect') return out(/^192\.168\./.test(args[1]) ? `connected to ${args[1]}\n` : `failed to connect to ${args[1]}\n`);
  if (args[0] === 'pair') return out(args[2] === '123456' ? `Successfully paired to ${args[1]} [guid=adb-FAKE]\n` : 'Failed: Wrong password or connection was dropped.\n');
  if (args[0] === '-s') {
    const virtual = emulators().includes(args[1]);
    if (virtual) base = path.join(DIR, args[1]);
    if (!virtual && (args[1] !== SERIAL || s.gone)) {
      process.stderr.write(`adb: device '${args[1]}' not found\n`);
      process.exitCode = 1;
      return;
    }
    args = args.slice(2);
  }
  if (args[0] === 'emu') return fs.rmSync(file('on'), { force: true });
  if (args[0] === 'shell') return shell(args.slice(1).join(' '));
  if (args[0] === 'exec-out') {
    await new Promise((r) => process.stdout.write(picture(load()), r));
    return;
  }
  if (args[0] === 'install') {
    const s = load();
    const apk = fs.readFileSync(args.at(-1), 'latin1');
    if (apk.includes('TOO-OLD')) {
      process.stderr.write('adb: failed to install x.apk: Failure [INSTALL_FAILED_VERSION_DOWNGRADE: Downgrade detected]\n');
      process.exitCode = 1;
      return;
    }
    s.apps[apk.match(/package=([\w.]+)/)?.[1] || SHOP] = { version: '1.0', code: 1, perms: {}, crash: apk.includes('CRASH-ON-OPEN'), at: Date.now(), sha: crypto.createHash('sha256').update(apk, 'latin1').digest('hex') };
    store(s);
    return out('Performing Streamed Install\nSuccess\n');
  }
  if (args[0] === 'uninstall') {
    const s = load();
    delete s.apps[args[1]];
    store(s);
    return out('Success\n');
  }
  if (args[0] === 'pull') {
    fs.copyFileSync(file(path.basename(args[1])), args[2]);
    return out('1 file pulled\n');
  }
  if (args[0] === 'logcat') {
    let at = fs.existsSync(file('logcat.txt')) ? fs.statSync(file('logcat.txt')).size : 0;
    for (;;) {
      if (load().gone) return;
      const size = fs.existsSync(file('logcat.txt')) ? fs.statSync(file('logcat.txt')).size : 0;
      if (size > at) {
        const fd = fs.openSync(file('logcat.txt'));
        const buf = Buffer.alloc(size - at);
        fs.readSync(fd, buf, 0, buf.length, at);
        fs.closeSync(fd);
        at = size;
        out(buf.toString('utf8'));
      }
      out('12-14 10:00:00.000   900   900 D OtherApp: the log of a phone is never quiet\n');
      await sleep(80);
    }
  }
}

await main(process.argv.slice(2));
