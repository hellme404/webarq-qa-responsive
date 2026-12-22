/**
 * The live screen and touch of a virtual phone, through the emulator's own interface (gRPC, the one
 * Android Studio uses; described in tools/emulator/lib/emulator_controller.proto). Screenshots over
 * adb give 1–3 pictures per second; this pushes a picture whenever the screen changes, and a finger
 * can be followed while it moves. Only a handful of its messages are used, so they are written and
 * read by hand here instead of adding a gRPC library.
 */

import http2 from 'node:http2';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

const SERVICE = '/android.emulation.control.EmulatorController/';

/* ---------------- Protocol buffers: the few types needed ---------------- */

function varint(n) {
  const out = [];
  while (n > 127) {
    out.push((n % 128) | 128);
    n = Math.floor(n / 128);
  }
  out.push(n);
  return Buffer.from(out);
}
/** A number (left out when 0, the default). */
export const num = (field, n) => (n ? Buffer.concat([varint(field << 3), varint(n)]) : Buffer.alloc(0));
/** Text, bytes or a message. */
export const bytes = (field, data) => {
  const b = Buffer.from(data);
  return Buffer.concat([varint((field << 3) | 2), varint(b.length), b]);
};

/** The fields of a message: numbers as numbers, the rest as buffers; the last one wins. */
export function fields(buf) {
  const out = {};
  let at = 0;
  const read = () => {
    let n = 0;
    let mul = 1;
    for (;;) {
      if (at >= buf.length) throw new Error('The message is cut off.');
      const b = buf[at++];
      n += (b & 127) * mul;
      if (b < 128) return n;
      mul *= 128;
    }
  };
  while (at < buf.length) {
    const key = read();
    const type = key & 7;
    const field = key >>> 3;
    if (type === 0) out[field] = read();
    else if (type === 2) {
      const len = read();
      out[field] = buf.subarray(at, at + len);
      at += len;
    } else at += type === 1 ? 8 : 4;
  }
  return out;
}

/* ---------------- gRPC ---------------- */

/** One message as it goes over the line: not compressed, its length, the message. */
export function pack(msg) {
  const head = Buffer.alloc(5);
  head.writeUInt32BE(msg.length, 1);
  return Buffer.concat([head, msg]);
}

/** Cuts what arrives into messages. */
export function unpacker(onMessage) {
  let parts = [];
  let size = 0;
  let need = 5;
  return (chunk) => {
    parts.push(chunk);
    size += chunk.length;
    if (size < need) return; // pictures come in many pieces: join them once, not at every piece
    let buf = Buffer.concat(parts);
    need = 5;
    while (buf.length >= 5) {
      const len = buf.readUInt32BE(1);
      need = 5 + len;
      if (buf.length < need) break;
      onMessage(buf.subarray(5, need));
      buf = buf.subarray(need);
      need = 5;
    }
    parts = [buf];
    size = buf.length;
  };
}

/** Each emulator writes down how to reach it, in a folder of this user (as Android Studio finds them). */
async function findToken(port) {
  const dirs = [
    process.env.ANDROID_EMULATOR_HOME,
    process.env.LOCALAPPDATA && path.join(process.env.LOCALAPPDATA, 'Temp'),
    process.platform === 'darwin' && path.join(os.homedir(), 'Library/Caches/TemporaryItems'),
    process.env.XDG_RUNTIME_DIR,
    path.join(os.homedir(), '.android'),
  ].filter(Boolean);
  for (const dir of dirs) {
    const folder = path.join(dir, 'avd', 'running');
    for (const name of await fs.readdir(folder).catch(() => [])) {
      const text = await fs.readFile(path.join(folder, name), 'utf8').catch(() => '');
      const value = (key) => text.split(/\r?\n/).find((l) => l.startsWith(`${key}=`))?.slice(key.length + 1).trim();
      if (value('grpc.port') === String(port) && value('grpc.token')) return value('grpc.token');
    }
  }
  throw new Error('The emulator did not say how to reach its screen.');
}

const PNG = 0; // ImageFormat.format
const RGBA = 1;
const KEY = 1; // InputEvent.key_event
const TOUCH = 2; // InputEvent.touch_event
const KEYPRESS = 2; // KeyboardEvent.eventType

/**
 * @param {number} port the emulator's gRPC port, on this computer only
 * @param {{ onFrame: (image: Buffer, width: number, height: number) => void, onEnd: (err?: Error) => void }} on
 * @param {{ width: number, height: number, raw: boolean }} size of the pictures, of the screen held upright. `raw`:
 *   RGBA pixels, about 27 pictures per second on a laptop against 6 as PNG, but 5 times the bytes.
 */
export async function openScreen(port, { onFrame, onEnd }, { width, height, raw }) {
  const token = await findToken(port);
  const session = http2.connect(`http://127.0.0.1:${port}`, { settings: { initialWindowSize: 8 << 20 } });
  let ended = false;
  const end = (err) => {
    if (ended) return;
    ended = true;
    session.destroy();
    onEnd(err);
  };
  session.on('error', end);
  session.on('close', () => end());
  session.once('connect', () => session.setLocalWindowSize(16 << 20));
  const call = (method) => {
    const s = session.request({ ':method': 'POST', ':path': SERVICE + method, 'content-type': 'application/grpc', te: 'trailers', authorization: `Bearer ${token}` });
    const status = (h) => h['grpc-status'] && h['grpc-status'] !== '0' && end(new Error(`${method}: ${decodeURIComponent(h['grpc-message'] || '').replace(token, '…') || `gRPC ${h['grpc-status']}`}`));
    s.on('response', status);
    s.on('trailers', status);
    s.on('error', end);
    return s;
  };
  const screen = call('streamScreenshot');
  screen.on(
    'data',
    unpacker((msg) => {
      const f = fields(msg);
      if (!f[4]?.length) return; // empty while the screen is off
      // The emulator keeps the shape of the phone: its picture can be a pixel narrower or lower than asked.
      const is = f[1] ? fields(f[1]) : {};
      onFrame(f[4], is[3] || width, is[4] || height);
    }),
  );
  screen.on('end', () => end());
  screen.end(pack(Buffer.concat([num(1, raw ? RGBA : PNG), num(3, width), num(4, height)])));
  const input = call('streamInputEvent');
  input.resume();

  return {
    get open() {
      return !ended;
    },
    /** A finger on the screen, in pixels of the screen held upright. `down: false` lifts it. */
    touch(x, y, down) {
      if (ended) return;
      const t = Buffer.concat([num(1, x), num(2, y), num(4, down ? 1024 : 0)]);
      input.write(pack(bytes(TOUCH, bytes(1, t))));
    },
    /** A key by the name browsers use, or GoBack, GoHome, AppSwitch, Power. */
    key(name) {
      if (!ended) input.write(pack(bytes(KEY, Buffer.concat([num(2, KEYPRESS), bytes(4, name)]))));
    },
    /** One letter, digit or sign of a US keyboard. A whole text at once loses some of them. */
    letter(char) {
      if (!ended) input.write(pack(bytes(KEY, bytes(5, char))));
    },
    close: () => end(),
  };
}
