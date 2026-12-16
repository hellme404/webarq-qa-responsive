/* Mobile App module: everything a developer needs to look into a bug, as one ZIP. report.html has the
 * device, the app, what was done (never what was typed), crashes, screenshots and video; the full log
 * is beside it. */

import fs from 'node:fs/promises';
import { writeZip } from './zip.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

const WORDS = {
  en: {
    title: 'Bug report',
    device: 'Device',
    app: 'App',
    none: 'not chosen',
    note: 'Description',
    did: 'What was done',
    crashes: 'Crashes',
    noCrash: 'No crash was seen.',
    shots: 'Screenshots',
    videos: 'Video',
    log: 'Full log: logcat.txt',
    actions: {
      tap: 'Tap',
      long: 'Long press',
      swipe: 'Swipe',
      text: (a) => `Typed ${a.n} characters`,
      key: (a) => `Key: ${a.key}`,
      open: 'App opened',
      stop: 'App stopped',
      clear: 'App data cleared',
      uninstall: 'App removed',
      link: 'Link opened',
      install: (a) => `Installed ${a.name}`,
      condition: (a) => `Condition ${a.key}: ${a.value === '' ? 'default' : a.value}`,
      crash: 'CRASH',
      shot: (a) => `Screenshot ${a.n}`,
      video: (a) => `Video ${a.n} ended`,
    },
  },
  id: {
    title: 'Laporan bug',
    device: 'Perangkat',
    app: 'Aplikasi',
    none: 'belum dipilih',
    note: 'Keterangan',
    did: 'Yang dilakukan',
    crashes: 'Crash',
    noCrash: 'Tidak ada crash yang terlihat.',
    shots: 'Screenshot',
    videos: 'Video',
    log: 'Log lengkap: logcat.txt',
    actions: {
      tap: 'Ketuk',
      long: 'Tekan lama',
      swipe: 'Geser',
      text: (a) => `Mengetik ${a.n} karakter`,
      key: (a) => `Tombol: ${a.key}`,
      open: 'Aplikasi dibuka',
      stop: 'Aplikasi dihentikan',
      clear: 'Data aplikasi dihapus',
      uninstall: 'Aplikasi dicopot',
      link: 'Link dibuka',
      install: (a) => `Memasang ${a.name}`,
      condition: (a) => `Kondisi ${a.key}: ${a.value === '' ? 'bawaan' : a.value}`,
      crash: 'CRASH',
      shot: (a) => `Screenshot ${a.n}`,
      video: (a) => `Video ${a.n} selesai`,
    },
  },
};

/** Pure. `e`: { device, app, actions, crashes, shots, videos } of a DeviceSession. */
export function reportHtml(e, { lang = 'en', note = '', at = new Date() } = {}) {
  const w = WORDS[lang] || WORDS.en;
  const time = (ms) => new Date(ms).toLocaleTimeString('en-GB', { hour12: false });
  const label = (x) => {
    const a = w.actions[x.type];
    return `${typeof a === 'function' ? a(x) : a || x.type}${x.label ? `: ${x.label}` : ''}`;
  };
  const figures = (title, list, media) => (list.length ? `<h2>${esc(title)}</h2>${list.map((s) => `<figure>${media(s)}<figcaption>${s.n} · ${esc(time(s.at))}</figcaption></figure>`).join('')}` : '');
  return `<!doctype html><html lang="${lang === 'id' ? 'id' : 'en'}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(w.title)}</title>
<style>body{font:15px/1.5 system-ui,sans-serif;max-width:960px;margin:24px auto;padding:0 16px;color:#0b1b3a;background:#fff}h2{font-size:17px;margin-top:28px}pre{background:#f4f6fa;padding:10px;overflow:auto;font-size:12px}figure{display:inline-block;margin:0 12px 12px 0}img,video{max-width:260px;border:1px solid #ccd}time{color:#567;margin-right:8px}.crash{color:#b3001b}</style></head><body>
<h1>${esc(w.title)}</h1><p>${esc(at.toLocaleString('en-GB'))}</p>
${note ? `<h2>${esc(w.note)}</h2><p>${esc(note).replace(/\n/g, '<br>')}</p>` : ''}
<p><b>${esc(w.device)}:</b> ${esc(e.device.name)} · Android ${esc(e.device.android)}${e.device.emulator ? ' · emulator' : ''}<br><b>${esc(w.app)}:</b> ${e.app ? `${esc(e.app.pkg)} ${esc(e.app.versionName || '')} (${esc(e.app.versionCode || '?')})` : esc(w.none)}</p>
<h2>${esc(w.did)}</h2><ol>${e.actions.map((x) => `<li${x.type === 'crash' ? ' class="crash"' : ''}><time>${esc(time(x.at))}</time>${esc(label(x))}</li>`).join('')}</ol>
<h2>${esc(w.crashes)}</h2>${e.crashes.map((c) => `<p class="crash"><b>${esc(c.type.toUpperCase())}</b> ${esc(c.time)} ${esc(c.app || '')}<br>${esc(c.title)}</p><pre>${esc(c.text.slice(0, 8000))}</pre>`).join('') || `<p>${esc(w.noCrash)}</p>`}
${figures(w.shots, e.shots, (s) => `<a href="screenshots/${s.n}.png"><img src="screenshots/${s.n}.png" alt=""></a>`)}
${figures(w.videos, e.videos, (v) => `<video controls src="video/${v.n}.mp4"></video>`)}
<p>${esc(w.log)}</p></body></html>`;
}

const pad = (n) => String(n).padStart(2, '0');
export function reportName(session, at = new Date()) {
  return `bug_${(session.pkg || 'android').replace(/[^\w.]/g, '_')}_${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}.zip`;
}

export async function streamReport(session, res, { lang, note } = {}) {
  // As it is now: the tester may go on while the ZIP downloads.
  const e = { device: session.info, app: session.app, actions: [...session.actions], crashes: [...session.crashes], shots: [...session.shots], videos: [...session.videos] };
  const log = session.log.map((l) => `${l.time} ${l.pid} ${l.tid} ${l.level} ${l.tag}: ${l.text}`).join('\n');
  const html = reportHtml(e, { lang, note: String(note || '').slice(0, 5000) });
  async function* files() {
    yield { name: 'report.html', data: Buffer.from(html) };
    yield { name: 'logcat.txt', data: Buffer.from(log) };
    for (const c of e.crashes) yield { name: `crashes/${c.n}.txt`, data: Buffer.from(`${c.time} ${c.type} ${c.app || ''}\n${c.title}\n\n${c.text}\n`) };
    for (const [list, name] of [[e.shots, (s) => `screenshots/${s.n}.png`], [e.videos, (v) => `video/${v.n}.mp4`]])
      for (const x of list) {
        const data = await fs.readFile(x.file).catch(() => null);
        if (data) yield { name: name(x), data, date: new Date(x.at) };
      }
  }
  res.attachment(reportName(session));
  res.type('application/zip');
  await writeZip(res, files());
  res.end();
}
