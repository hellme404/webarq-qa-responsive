/* Minimal PNG decoder / encoder (8-bit grey, grey+alpha, RGB, RGBA, palette; no interlace), enough
 * for browser screenshots. Pure Node (zlib), so no native image library is needed. */

import zlib from 'node:zlib';

const SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CHANNELS = { 0: 1, 2: 3, 3: 1, 4: 2, 6: 4 };

/** @returns {{ width: number, height: number, data: Uint8Array }} RGBA pixels */
export function decodePng(buf) {
  if (!buf.subarray(0, 8).equals(SIGNATURE)) throw new Error('not a PNG');
  let pos = 8;
  let width = 0;
  let height = 0;
  let depth = 0;
  let type = 0;
  let interlace = 0;
  let palette = null;
  let trns = null;
  const idat = [];
  while (pos < buf.length) {
    const len = buf.readUInt32BE(pos);
    const kind = buf.toString('latin1', pos + 4, pos + 8);
    const body = buf.subarray(pos + 8, pos + 8 + len);
    if (kind === 'IHDR') {
      width = body.readUInt32BE(0);
      height = body.readUInt32BE(4);
      depth = body[8];
      type = body[9];
      interlace = body[12];
    } else if (kind === 'PLTE') palette = body;
    else if (kind === 'tRNS') trns = body;
    else if (kind === 'IDAT') idat.push(body);
    else if (kind === 'IEND') break;
    pos += 12 + len;
  }
  if (depth !== 8 || interlace || !(type in CHANNELS)) throw new Error(`unsupported PNG (depth ${depth}, type ${type}, interlace ${interlace})`);
  const ch = CHANNELS[type];
  const stride = width * ch;
  const raw = zlib.inflateSync(Buffer.concat(idat));
  const px = new Uint8Array(stride * height);
  // Undo the per-row filters.
  for (let y = 0; y < height; y++) {
    const f = raw[y * (stride + 1)];
    const src = y * (stride + 1) + 1;
    const dst = y * stride;
    const up = dst - stride;
    for (let x = 0; x < stride; x++) {
      const a = x >= ch ? px[dst + x - ch] : 0;
      const b = y ? px[up + x] : 0;
      const c = x >= ch && y ? px[up + x - ch] : 0;
      let v = raw[src + x];
      if (f === 1) v += a;
      else if (f === 2) v += b;
      else if (f === 3) v += (a + b) >> 1;
      else if (f === 4) {
        const p = a + b - c;
        const pa = Math.abs(p - a);
        const pb = Math.abs(p - b);
        const pc = Math.abs(p - c);
        v += pa <= pb && pa <= pc ? a : pb <= pc ? b : c;
      }
      px[dst + x] = v & 255;
    }
  }
  if (type === 6) return { width, height, data: px };
  const data = new Uint8Array(width * height * 4);
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    if (type === 2) {
      data[j] = px[i * 3];
      data[j + 1] = px[i * 3 + 1];
      data[j + 2] = px[i * 3 + 2];
      data[j + 3] = 255;
    } else if (type === 0 || type === 4) {
      const g = px[i * ch];
      data[j] = data[j + 1] = data[j + 2] = g;
      data[j + 3] = type === 4 ? px[i * 2 + 1] : 255;
    } else {
      const k = px[i];
      data[j] = palette[k * 3];
      data[j + 1] = palette[k * 3 + 1];
      data[j + 2] = palette[k * 3 + 2];
      data[j + 3] = trns && k < trns.length ? trns[k] : 255;
    }
  }
  return { width, height, data };
}

const CRC_TABLE = new Int32Array(256).map((_, n) => {
  let c = n;
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c;
});
const crc32 = zlib.crc32 || ((buf) => {
  let c = -1;
  for (const b of buf) c = CRC_TABLE[(c ^ b) & 255] ^ (c >>> 8);
  return (c ^ -1) >>> 0;
});

function chunk(kind, body) {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(body.length, 0);
  head.write(kind, 4, 'latin1');
  const crc = Buffer.alloc(4);
  crc.writeUInt32BE(crc32(Buffer.concat([head.subarray(4), body])) >>> 0, 0);
  return Buffer.concat([head, body, crc]);
}

/** RGBA → PNG (filter "up" per row: small files for screenshots, fast to make). */
export function encodePng({ width, height, data }, level = 3) {
  const stride = width * 4;
  const raw = Buffer.alloc((stride + 1) * height);
  for (let y = 0; y < height; y++) {
    const o = y * (stride + 1);
    raw[o] = 2; // Up
    const row = y * stride;
    for (let x = 0; x < stride; x++) raw[o + 1 + x] = (data[row + x] - (y ? data[row - stride + x] : 0)) & 255;
  }
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(width, 0);
  ihdr.writeUInt32BE(height, 4);
  ihdr[8] = 8;
  ihdr[9] = 6;
  return Buffer.concat([SIGNATURE, chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw, { level })), chunk('IEND', Buffer.alloc(0))]);
}

/**
 * Compare two screenshots. Pixels differ when the summed RGB distance exceeds `threshold` (ignores
 * anti-aliasing noise). Areas that exist in only one image (different page heights) count as changed.
 * Returns stats, the changed row bands, and a diff image: A faded to grey with changes in red.
 */
export function diffImages(a, b, { threshold = 48, maxPixels = 60_000_000 } = {}) {
  const width = Math.max(a.width, b.width);
  let height = Math.max(a.height, b.height);
  const truncated = width * height > maxPixels;
  if (truncated) height = Math.floor(maxPixels / width);
  const out = new Uint8Array(width * height * 4);
  const rowChanged = new Uint32Array(height);
  let changed = 0;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const o = (y * width + x) * 4;
      const inA = x < a.width && y < a.height;
      const inB = x < b.width && y < b.height;
      if (!inA || !inB) {
        out[o] = 255; out[o + 1] = 120; out[o + 2] = 150; out[o + 3] = 255;
        changed++;
        rowChanged[y]++;
        continue;
      }
      const ia = (y * a.width + x) * 4;
      const ib = (y * b.width + x) * 4;
      const d = Math.abs(a.data[ia] - b.data[ib]) + Math.abs(a.data[ia + 1] - b.data[ib + 1]) + Math.abs(a.data[ia + 2] - b.data[ib + 2]);
      if (d > threshold) {
        out[o] = 230; out[o + 1] = 20; out[o + 2] = 70; out[o + 3] = 255;
        changed++;
        rowChanged[y]++;
      } else {
        const lum = 0.299 * a.data[ia] + 0.587 * a.data[ia + 1] + 0.114 * a.data[ia + 2];
        const v = 255 - (255 - lum) * 0.22;
        out[o] = out[o + 1] = out[o + 2] = v;
        out[o + 3] = 255;
      }
    }
  }
  // Rows with changes, merged into bands (gaps under 24 px join), largest first, at most 12.
  const bands = [];
  let start = -1;
  let last = -100;
  for (let y = 0; y < height; y++) {
    if (!rowChanged[y]) continue;
    if (y - last > 24) {
      if (start >= 0) bands.push([start, last]);
      start = y;
    }
    last = y;
  }
  if (start >= 0) bands.push([start, last]);
  const top = bands
    .map(([y0, y1]) => ({ y0, y1, px: rowChanged.subarray(y0, y1 + 1).reduce((s, n) => s + n, 0) }))
    .sort((p, q) => q.px - p.px)
    .slice(0, 12)
    .sort((p, q) => p.y0 - q.y0);
  return {
    image: { width, height, data: out },
    stats: {
      width,
      height,
      changed,
      ratio: changed / (width * height),
      sizeA: [a.width, a.height],
      sizeB: [b.width, b.height],
      sameSize: a.width === b.width && a.height === b.height,
      truncated,
      bands: top,
    },
  };
}

/** Small preview: the top of the image (up to `aspect` × width tall) scaled to `w` px wide. */
export function thumbnail(img, w = 240, aspect = 1.8) {
  const scale = img.width / w;
  const h = Math.max(1, Math.min(Math.round(img.height / scale), Math.round(w * aspect)));
  const data = new Uint8Array(w * h * 4);
  for (let y = 0; y < h; y++) {
    const sy0 = Math.floor(y * scale);
    const sy1 = Math.min(img.height, Math.max(sy0 + 1, Math.floor((y + 1) * scale)));
    for (let x = 0; x < w; x++) {
      const sx0 = Math.floor(x * scale);
      const sx1 = Math.min(img.width, Math.max(sx0 + 1, Math.floor((x + 1) * scale)));
      let r = 0, g = 0, b = 0, n = 0, red = 0;
      for (let sy = sy0; sy < sy1; sy += 2) {
        for (let sx = sx0; sx < sx1; sx += 2) {
          const o = (sy * img.width + sx) * 4;
          r += img.data[o]; g += img.data[o + 1]; b += img.data[o + 2]; n++;
          if (img.data[o] > 200 && img.data[o + 1] < 140) red++;
        }
      }
      const o = (y * w + x) * 4;
      // Keep thin red changes visible after scaling down.
      if (red) { data[o] = 230; data[o + 1] = 20; data[o + 2] = 70; }
      else { data[o] = r / n; data[o + 1] = g / n; data[o + 2] = b / n; }
      data[o + 3] = 255;
    }
  }
  return { width: w, height: h, data };
}
