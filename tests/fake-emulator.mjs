/* A stand-in for the Android emulator, next to fake-adb.mjs: EMULATOR_PATH=tests/fake-emulator.mjs.
 * While it runs, fake-adb lists one more phone (a file "on" in FAKE_ADB_DIR/<serial>); `adb emu kill`
 * removes that file, and this ends. */

import fs from 'node:fs';
import path from 'node:path';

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
  fs.writeFileSync(path.join(dir, 'on'), at('-avd'));
  setInterval(() => fs.existsSync(path.join(dir, 'on')) || process.exit(0), 50);
}
