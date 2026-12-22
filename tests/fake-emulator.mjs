/* A stand-in for the Android emulator, next to fake-adb.mjs: EMULATOR_PATH=tests/fake-emulator.mjs.
 * While it runs, fake-adb lists one more phone (a file "on" in FAKE_ADB_DIR/<serial>); `adb emu kill`
 * removes that file, and this ends. */

import fs from 'node:fs';
import http2 from 'node:http2';
import path from 'node:path';
import { bytes, fields, num, pack, unpacker } from '../server/emulator-screen.js';

const args = process.argv.slice(2);
const at = (flag) => args[args.indexOf(flag) + 1];

if (args.includes('-accel-check')) process.stdout.write(`accel:\n${process.env.FAKE_NO_ACCEL ? '5\nNo hypervisor.' : '0\nFake hypervisor is installed and usable.'}\naccel\n`);
else if (args.includes('-avd')) {
  const avd = path.join(process.env.ANDROID_AVD_HOME, `${at('-avd')}.avd`, 'config.ini');
  if (!fs.existsSync(avd)) {
    process.stdout.write(`ERROR | Unknown AVD name [${at('-avd')}]\n`);
    process.exit(1);
  }
  const dir = path.join(process.env.FAKE_ADB_DIR, `emulator-${at('-port')}`);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const left = path.join(dir, '..', 'left.json'); // what an earlier session left on this phone
  if (fs.existsSync(left)) fs.renameSync(left, path.join(dir, 'state.json'));
  fs.writeFileSync(path.join(dir, 'on'), at('-avd'));
  if (!process.env.FAKE_NO_SCREEN) liveScreen(dir);
  setInterval(() => fs.existsSync(path.join(dir, 'on')) || process.exit(0), 50);
}

/** The emulator's own screen and touch: two pictures at once, one more per touch; what was touched goes to the file "touches". */
function liveScreen(dir) {
  const port = Number(at('-grpc'));
  const token = 'fake-token';
  const running = path.join(process.env.ANDROID_EMULATOR_HOME, 'avd', 'running');
  fs.mkdirSync(running, { recursive: true });
  fs.writeFileSync(path.join(running, `pid_${process.pid}.ini`), `port.serial=${at('-port')}\ngrpc.port=${port}\ngrpc.token=${token}\n`);
  let picture = () => {};
  const server = http2.createServer();
  server.on('stream', (stream, headers) => {
    stream.on('error', () => {});
    if (headers.authorization !== `Bearer ${token}`) return stream.respond({ ':status': 200, 'grpc-status': '16', 'grpc-message': 'invalid token' }, { endStream: true });
    stream.respond({ ':status': 200, 'content-type': 'application/grpc' });
    stream.on(
      'data',
      unpacker((msg) => {
        const f = fields(msg);
        if (headers[':path'].endsWith('/streamScreenshot')) {
          const [w, h] = [f[3], f[4] - 1]; // as the real one does for some phones
          let n = 0;
          picture = (same = false) => stream.write(pack(Buffer.concat([bytes(1, Buffer.concat([num(1, f[1]), num(3, w), num(4, h)])), bytes(4, Buffer.alloc(w * h * 4, fs.existsSync(path.join(dir, 'lost')) ? 0 : ((same ? n : ++n) % 255) + 1))])));
          picture();
          picture();
          if (fs.existsSync(path.join(dir, 'repeat'))) for (let i = 0; i < 20; i++) picture(true); // as the real one does while nothing changes
        } else if (f[2]) {
          const t = fields(fields(f[2])[1]);
          fs.appendFileSync(path.join(dir, 'touches'), `${t[1] || 0},${t[2] || 0},${t[4] ? 1 : 0}\n`);
          picture();
        } else if (f[1]) {
          const k = fields(f[1]);
          fs.appendFileSync(path.join(dir, 'touches'), k[5] ? `letter ${k[5]}\n` : `key ${k[4]}\n`);
        }
      }),
    );
  });
  server.listen(port, '127.0.0.1');
}
