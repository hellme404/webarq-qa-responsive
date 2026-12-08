/* Worker thread: pixel diff of two screenshots, off the main thread so live devices stay smooth. */

import { parentPort, workerData } from 'node:worker_threads';
import fs from 'node:fs';
import { decodePng, encodePng, diffImages, thumbnail } from './png.js';

const { a, b, out, thumb } = workerData;
try {
  const { image, stats } = diffImages(decodePng(fs.readFileSync(a)), decodePng(fs.readFileSync(b)));
  fs.writeFileSync(out, encodePng(image, 1));
  fs.writeFileSync(thumb, encodePng(thumbnail(image), 6));
  parentPort.postMessage({ stats });
} catch (err) {
  parentPort.postMessage({ error: String(err?.message || err) });
}
