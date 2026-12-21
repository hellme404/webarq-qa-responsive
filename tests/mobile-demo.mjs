/* `npm run demo:mobile`: the tool on port 5188 with a pretend phone (fake-adb.mjs), to look at the
 * Mobile App module without a device. The demo shop's password is in fake-adb.mjs. Its results go to
 * a folder of their own, away from the real ones. */

import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const dir = path.join(os.tmpdir(), 'wqa-mobile-demo');
Object.assign(process.env, {
  PORT: process.env.PORT || '5188',
  DATA_DIR: path.join(dir, 'data'),
  FAKE_ADB_DIR: path.join(dir, 'adb'),
  ADB_PATH: path.join(here, 'fake-adb.mjs'),
  EMULATOR_PATH: path.join(here, 'fake-emulator.mjs'),
  ANDROID_TOOLS_DIR: path.join(dir, 'tools'), // not the real tools/
});
await import('../server/index.js');
