/* Performa module, Load test tab: the HTTP requests, as in JMeter. One line each (method, URL); what most
 * tests do not need sits behind "More": parameters, body, headers, values taken from responses (extractors), checks on responses (assertions), steps done once per
 * user (log in), CSV test data, a trial run with one user, and the viewer of a request and its
 * response (like JMeter's View Results Tree). The server side is server/loadtest.js and
 * server/scenario.js; the tab itself is public/loadtest.js. */

import { t, addStrings } from './i18n.js';
import { el, toast, openModal } from './dom.js';

addStrings({
  en: {
    'ls.urlPhNext': () => '/login, or https://…/search?q=${q}',
    'ls.url': 'URL',
    'ls.method': 'Method',
    'ls.name': 'Name',
    'ls.more': 'More: parameters, body, headers, checks',
    'ls.tab.params': 'Parameters',
    'ls.tab.body': 'Body Data',
    'ls.tab.headers': 'Headers',
    'ls.tab.assert': 'Check response',
    'ls.tab.extract': 'Take values',
    'ls.tab.other': 'Other',
    'ls.paramsLead.GET': 'Added to the URL as ?name=value. Spaces and special characters are encoded for you.',
    'ls.paramsLead.form': 'Sent as a form (name=value). With Body Data filled in, they go into the URL instead.',
    'ls.paramName': 'name',
    'ls.paramValue': 'value',
    'ls.paramAdd': '+ Parameter',
    'ls.bodyLead': 'For an API: JSON or text. The Content-Type is set for you. Leave it empty to send the parameters as a form.',
    'ls.bodyGet': 'A GET request has no body. Choose POST, PUT, PATCH or DELETE to send one.',
    'ls.headersLead': 'Only when the site needs them, such as an API key.',
    'ls.dataTitle': 'Test data (CSV) and variables',
    'ls.optional': 'optional',
    'ls.tryHint': 'One user sends every request once. The answers are shown, so you can check them before putting load on the site.',
    'ls.stepN': ({ n }) => `Request ${n}`,
    'ls.namePh': 'Name, e.g. Log in',
    'ls.urlPh': 'https://staging.example.com/',
    'ls.once': 'Once per user',
    'ls.onceTitle': 'Only in the first loop of each user, such as logging in. Tried again when it fails, at most 3 times: then that user stops, so that a wrong password does not lock the account. JMeter: Once Only Controller.',
    'ls.follow': 'Follow redirects',
    'ls.followTitle': 'Follow 301 / 302 / 303 / 307 / 308 to the same site and check the final page. The time is the total of all the hops.',
    'ls.up': 'Move up',
    'ls.down': 'Move down',
    'ls.remove': 'Remove request',
    'ls.add': '+ Request',
    'ls.bodyPh': () => 'e.g. _token=${csrf}&email=${email}&password=${password} or {"q": "${q}"}',
    'ls.headersPh': () => 'One per line, e.g. X-XSRF-TOKEN: ${xsrf}',
    'ls.extractLead': () => 'For logins and ids: the value is kept per user as ${name}, for the next requests.',
    'ls.extractAdd': '+ Value',
    'ls.varPh': 'name',
    'ls.from.json': 'JSON path',
    'ls.from.regex': 'Regular expression',
    'ls.from.header': 'Header',
    'ls.from.cookie': 'Cookie',
    'ls.exprPh.json': '$.data.token or $.items[*].id',
    'ls.exprPh.regex': 'name="csrf-token" content="([^"]+)"',
    'ls.exprPh.header': 'Location',
    'ls.exprPh.cookie': 'XSRF-TOKEN',
    'ls.pick.first': 'first',
    'ls.pick.random': 'random',
    'ls.pickTitle': 'When several values match: the first one, or one at random (JMeter match no. 1 or 0).',
    'ls.fallbackPh': 'default (optional)',
    'ls.fallbackTitle': 'Used when nothing is found. Without a default, the request counts as failed.',
    'ls.assertLead': 'A request that fails a check counts as an error. Without a status check, a status from 400 up is an error.',
    'ls.assertAdd': '+ Check',
    'ls.type.status': 'Status is',
    'ls.type.text': 'Contains text',
    'ls.type.not_text': 'Does not contain',
    'ls.type.json': 'JSON',
    'ls.type.max_ms': 'At most (ms)',
    'ls.valuePh.status': '200 or 200, 302 or 2xx',
    'ls.valuePh.text': 'Welcome',
    'ls.valuePh.not_text': 'Error',
    'ls.valuePh.json': '$.status = ok, or $.data.id (exists)',
    'ls.valuePh.max_ms': '1000',
    'ls.removeRow': 'Remove',
    'ls.dataLead': () => 'A CSV file with a header row: each column is a ${variable}, such as test accounts (email, password) or search words. Kept in this page only, never saved.',
    'ls.dataPick': 'Choose a CSV file…',
    'ls.dataInfo': ({ name, rows }) => `${name} · ${rows} row${rows === 1 ? '' : 's'}`,
    'ls.dataRemove': 'Remove',
    'ls.dataMode.user': 'One row per user, for good (test accounts)',
    'ls.dataMode.iteration': 'The next row in every loop (search words)',
    'ls.dataTooBig': ({ kb }) => `The CSV file can be at most ${kb} KB.`,
    'ls.dataGone': 'Test data is kept in this page only: choose the CSV file again.',
    'ls.vars': 'Variables',
    'ls.varsNone': 'No variables yet: add a CSV file or take a value from a response.',
    'ls.onError': 'When a request fails',
    'ls.onError.next': 'start the next loop',
    'ls.onError.continue': 'go on with the next request',
    'ls.help': 'Variables and functions',
    'ls.helpBody': () => [
      '${column}: a column of the CSV file. ${name}: a value taken from an earlier response.',
      '${__threadNum}: the number of the user (1, 2, …). ${__iteration}: the iteration of that user.',
      '${__UUID()}, ${__Random(1,100)}, ${__RandomString(8)}, ${__time()}: a new value each time.',
      '${__urlencode(${q})}: a value for a URL query (spaces, & and so on).',
      'Every user keeps its own cookies, as a browser. Laravel: take the CSRF token from the page with a regular expression (name="csrf-token" content="([^"]+)") and send it as _token, or take the cookie XSRF-TOKEN and send the header X-XSRF-TOKEN.',
    ],
    'ls.try': 'Try with 1 user',
    'ls.trying': 'Trying…',
    'ls.tryTitle': 'Trial run: 1 user, every request once',
    'ls.tryVars': 'Variables after the trial',
    'ls.skipped.failed': 'Not run: an earlier request failed',
    'ls.skipped.time': 'Not run: the trial took over a minute',
    'ls.ok': 'OK',
    'ls.open': 'Request and response',
    'ls.fail.assert': ({ what }) => `Check failed: ${what}`,
    'ls.fail.actual': ({ v }) => ` (got ${v})`,
    'ls.fail.notJson': ' (the response is not JSON)',
    'ls.fail.extract': ({ name }) => `Nothing found for \${${name}}`,
    'ls.fail.regexTimeout': ' (the regular expression took too long)',
    'ls.fail.iteration': 'A loop with a failed request',
    'ls.what.status': ({ v }) => `status ${v}`,
    'ls.what.text': ({ v }) => `contains “${v}”`,
    'ls.what.not_text': ({ v }) => `does not contain “${v}”`,
    'ls.what.json': ({ v }) => v,
    'ls.what.max_ms': ({ v }) => `at most ${v} ms`,
    'ls.s.request': 'Request',
    'ls.s.redirects': 'Redirects',
    'ls.s.response': 'Response',
    'ls.s.headers': 'Response headers',
    'ls.s.vars': 'Values taken',
    'ls.s.meta': ({ user, iteration, t: sec }) => `User ${user} · loop ${iteration} · second ${sec}`,
    'ls.s.noBody': 'No body.',
    'ls.s.binary': 'Not text (an image, a file): not shown.',
    'ls.s.notKept': 'The body of this response was not kept.',
    'ls.s.undecodable': 'The body could not be decompressed.',
    'ls.s.truncated': 'Shortened: only the start of this response is kept. Passwords, tokens and session cookies are shown as •••.',
    'ls.s.masked': 'Passwords, tokens and session cookies are shown as •••.',
    'ls.s.final': 'Final URL',
    'ls.s.notSent': 'Not sent.',
  },
  id: {
    'ls.urlPhNext': () => '/login, atau https://…/search?q=${q}',
    'ls.url': 'URL',
    'ls.method': 'Metode',
    'ls.name': 'Nama',
    'ls.more': 'Pengaturan lain: parameter, body, header, cek respons',
    'ls.tab.params': 'Parameter',
    'ls.tab.body': 'Body Data',
    'ls.tab.headers': 'Header',
    'ls.tab.assert': 'Cek respons',
    'ls.tab.extract': 'Ambil nilai',
    'ls.tab.other': 'Lainnya',
    'ls.paramsLead.GET': 'Ditambahkan ke URL sebagai ?nama=nilai. Spasi dan karakter khusus diubah otomatis.',
    'ls.paramsLead.form': 'Dikirim sebagai form (nama=nilai). Kalau Body Data diisi, parameternya masuk ke URL.',
    'ls.paramName': 'nama',
    'ls.paramValue': 'nilai',
    'ls.paramAdd': '+ Parameter',
    'ls.bodyLead': 'Untuk API: JSON atau teks. Content-Type diisi otomatis. Kosongkan untuk mengirim parameter sebagai form.',
    'ls.bodyGet': 'Request GET tidak punya body. Pilih POST, PUT, PATCH, atau DELETE untuk mengirim body.',
    'ls.headersLead': 'Hanya kalau situsnya membutuhkan, misalnya API key.',
    'ls.dataTitle': 'Data uji (CSV) dan variabel',
    'ls.optional': 'opsional',
    'ls.tryHint': 'Satu pengguna mengirim setiap request sekali. Jawabannya ditampilkan, jadi bisa dicek sebelum memberi beban ke situs.',
    'ls.stepN': ({ n }) => `Request ${n}`,
    'ls.namePh': 'Nama, misalnya Login',
    'ls.urlPh': 'https://staging.example.com/',
    'ls.once': 'Sekali per pengguna',
    'ls.onceTitle': 'Hanya di putaran pertama tiap pengguna, misalnya login. Diulang bila gagal, paling banyak 3 kali: setelah itu pengguna tersebut berhenti, supaya password yang salah tidak mengunci akun. JMeter: Once Only Controller.',
    'ls.follow': 'Ikuti redirect',
    'ls.followTitle': 'Ikuti 301 / 302 / 303 / 307 / 308 ke situs yang sama dan cek halaman akhirnya. Waktunya adalah total semua lompatan.',
    'ls.up': 'Naikkan',
    'ls.down': 'Turunkan',
    'ls.remove': 'Hapus request',
    'ls.add': '+ Request',
    'ls.bodyPh': () => 'mis. _token=${csrf}&email=${email}&password=${password} atau {"q": "${q}"}',
    'ls.headersPh': () => 'Satu per baris, mis. X-XSRF-TOKEN: ${xsrf}',
    'ls.extractLead': () => 'Untuk login dan id: nilainya disimpan per pengguna sebagai ${nama}, untuk request berikutnya.',
    'ls.extractAdd': '+ Nilai',
    'ls.varPh': 'nama',
    'ls.from.json': 'JSON path',
    'ls.from.regex': 'Regular expression',
    'ls.from.header': 'Header',
    'ls.from.cookie': 'Cookie',
    'ls.exprPh.json': '$.data.token atau $.items[*].id',
    'ls.exprPh.regex': 'name="csrf-token" content="([^"]+)"',
    'ls.exprPh.header': 'Location',
    'ls.exprPh.cookie': 'XSRF-TOKEN',
    'ls.pick.first': 'pertama',
    'ls.pick.random': 'acak',
    'ls.pickTitle': 'Bila ada beberapa nilai yang cocok: yang pertama, atau satu secara acak (JMeter match no. 1 atau 0).',
    'ls.fallbackPh': 'default (opsional)',
    'ls.fallbackTitle': 'Dipakai bila tidak ada yang ditemukan. Tanpa default, request dihitung gagal.',
    'ls.assertLead': 'Request yang tidak lolos cek dihitung error. Tanpa cek status, status 400 ke atas adalah error.',
    'ls.assertAdd': '+ Cek',
    'ls.type.status': 'Status',
    'ls.type.text': 'Berisi teks',
    'ls.type.not_text': 'Tidak berisi',
    'ls.type.json': 'JSON',
    'ls.type.max_ms': 'Paling lama (ms)',
    'ls.valuePh.status': '200 atau 200, 302 atau 2xx',
    'ls.valuePh.text': 'Selamat datang',
    'ls.valuePh.not_text': 'Error',
    'ls.valuePh.json': '$.status = ok, atau $.data.id (ada)',
    'ls.valuePh.max_ms': '1000',
    'ls.removeRow': 'Hapus',
    'ls.dataLead': () => 'File CSV dengan baris judul: tiap kolom menjadi ${variabel}, misalnya akun uji (email, password) atau kata pencarian. Hanya disimpan di halaman ini, tidak pernah disimpan permanen.',
    'ls.dataPick': 'Pilih file CSV…',
    'ls.dataInfo': ({ name, rows }) => `${name} · ${rows} baris`,
    'ls.dataRemove': 'Hapus',
    'ls.dataMode.user': 'Satu baris tetap per pengguna (akun uji)',
    'ls.dataMode.iteration': 'Baris berikutnya tiap putaran (kata pencarian)',
    'ls.dataTooBig': ({ kb }) => `File CSV paling besar ${kb} KB.`,
    'ls.dataGone': 'Data uji hanya disimpan di halaman ini: pilih file CSV-nya lagi.',
    'ls.vars': 'Variabel',
    'ls.varsNone': 'Belum ada variabel: tambahkan file CSV atau ambil nilai dari respons.',
    'ls.onError': 'Bila request gagal',
    'ls.onError.next': 'mulai putaran berikutnya',
    'ls.onError.continue': 'lanjut ke request berikutnya',
    'ls.help': 'Variabel dan fungsi',
    'ls.helpBody': () => [
      '${kolom}: kolom file CSV. ${nama}: nilai yang diambil dari respons sebelumnya.',
      '${__threadNum}: nomor pengguna (1, 2, …). ${__iteration}: putaran ke berapa bagi pengguna itu.',
      '${__UUID()}, ${__Random(1,100)}, ${__RandomString(8)}, ${__time()}: nilai baru setiap kali.',
      '${__urlencode(${q})}: nilai untuk query URL (spasi, & dan sebagainya).',
      'Setiap pengguna menyimpan cookie-nya sendiri, seperti browser. Laravel: ambil token CSRF dari halaman dengan regular expression (name="csrf-token" content="([^"]+)") lalu kirim sebagai _token, atau ambil cookie XSRF-TOKEN lalu kirim header X-XSRF-TOKEN.',
    ],
    'ls.try': 'Coba dengan 1 pengguna',
    'ls.trying': 'Mencoba…',
    'ls.tryTitle': 'Hasil coba: 1 pengguna, setiap request sekali',
    'ls.tryVars': 'Variabel setelah dicoba',
    'ls.skipped.failed': 'Tidak dijalankan: request sebelumnya gagal',
    'ls.skipped.time': 'Tidak dijalankan: percobaan lebih dari satu menit',
    'ls.ok': 'OK',
    'ls.open': 'Request dan respons',
    'ls.fail.assert': ({ what }) => `Cek gagal: ${what}`,
    'ls.fail.actual': ({ v }) => ` (didapat ${v})`,
    'ls.fail.notJson': ' (responsnya bukan JSON)',
    'ls.fail.extract': ({ name }) => `Tidak ditemukan nilai untuk \${${name}}`,
    'ls.fail.regexTimeout': ' (regular expression terlalu lama)',
    'ls.fail.iteration': 'Putaran dengan request yang gagal',
    'ls.what.status': ({ v }) => `status ${v}`,
    'ls.what.text': ({ v }) => `berisi “${v}”`,
    'ls.what.not_text': ({ v }) => `tidak berisi “${v}”`,
    'ls.what.json': ({ v }) => v,
    'ls.what.max_ms': ({ v }) => `paling lama ${v} ms`,
    'ls.s.request': 'Request',
    'ls.s.redirects': 'Redirect',
    'ls.s.response': 'Respons',
    'ls.s.headers': 'Header respons',
    'ls.s.vars': 'Nilai yang diambil',
    'ls.s.meta': ({ user, iteration, t: sec }) => `Pengguna ${user} · putaran ${iteration} · detik ${sec}`,
    'ls.s.noBody': 'Tanpa body.',
    'ls.s.binary': 'Bukan teks (gambar, file): tidak ditampilkan.',
    'ls.s.notKept': 'Body respons ini tidak disimpan.',
    'ls.s.undecodable': 'Body tidak bisa didekompresi.',
    'ls.s.truncated': 'Dipotong: hanya bagian awal respons ini yang disimpan. Password, token, dan cookie sesi ditampilkan sebagai •••.',
    'ls.s.masked': 'Password, token, dan cookie sesi ditampilkan sebagai •••.',
    'ls.s.final': 'URL akhir',
    'ls.s.notSent': 'Tidak dikirim.',
  },
});

export const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const FROM = ['json', 'regex', 'header', 'cookie'];
const TYPES = ['status', 'text', 'not_text', 'json', 'max_ms'];
const MAX_STEPS = 20;
const MAX_ROWS = 5; // values taken, checks per step
const CSV_KB = 1024;

// Test data of this page only: never in localStorage, since it often holds the passwords of test accounts.
let csv = null; // { name, text, columns, rows }
let lastTry = null; // the last trial run: { result, error }

const MAX_PARAMS = 20;
export const newStep = (over = {}) => ({ name: '', method: 'GET', url: '', once: false, follow: true, params: [], headers: '', body: '', extract: [], assert: [], open: false, tab: '', ...over });

/** The scenario part of the form, as saved in the browser (no test data). */
export function scenarioState(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const list = (v) => (Array.isArray(v) ? v : []);
  const steps = list(s.steps).length ? s.steps.map((x) => newStep({ ...x, params: list(x.params), extract: list(x.extract), assert: list(x.assert) })) : [newStep()];
  // Saved when the site had a field of its own: it belongs in the first URL now.
  if (s.origin && !steps.some((x) => /^https?:/i.test(x.url))) steps[0].url = s.origin.trim().replace(/\/+$/, '') + (steps[0].url.startsWith('/') ? steps[0].url : '/');
  return { onError: s.onError === 'next' ? 'next' : 'continue', dataMode: s.dataMode === 'iteration' ? 'iteration' : 'user', dataName: typeof s.dataName === 'string' ? s.dataName : '', steps };
}

/** "Name: value" lines → { name: value }. */
export function parseHeaders(text) {
  const out = {};
  for (const line of String(text || '').split(/\r?\n/)) {
    const i = line.indexOf(':');
    if (i > 0) out[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return out;
}

/** An address typed without https:// is completed, as a browser does; a path or a ${variable} stays. */
export function fullUrl(text) {
  const u = String(text || '').trim();
  if (!u || /^(\/|\$\{|[a-z][a-z0-9+.-]*:\/\/)/i.test(u)) return u;
  return `${/^(localhost|127\.|\[::1\])/i.test(u) ? 'http' : 'https'}://${u}`;
}

/** URL-encode a value but keep its ${variables}: those are encoded once they are filled in. */
export function encodeParam(text) {
  return String(text ?? '')
    .split(/(\$\{(?:[^{}]|\{[^{}]*\})*\})/)
    .map((part, i) => (i % 2 ? (part.startsWith('${__urlencode(') ? part : `\${__urlencode(${part})}`) : encodeURIComponent(part)))
    .join('');
}

/** The URL and body of a request with its parameters: in the URL for GET (or next to Body Data),
 * otherwise as a form, as JMeter does. */
export function withParams({ method, url, body, params = [] }) {
  const query = params.filter((p) => p.name?.trim()).map((p) => `${encodeParam(p.name.trim())}=${encodeParam(p.value)}`).join('&');
  const out = { url: fullUrl(url), body: method === 'GET' ? '' : body };
  if (!query) return out;
  if (method !== 'GET' && !body.trim()) return { ...out, body: query };
  const [, main, hash] = /^([^#]*)(#.*)?$/s.exec(out.url);
  return { ...out, url: `${main}${main.includes('?') ? (/[?&]$/.test(main) ? '' : '&') : '?'}${query}${hash || ''}` };
}

/** The CSV test data in use: { name, text, ... } or null. */
export const testData = () => csv;

/** Takes a CSV file as test data, or none (null); false when it is too big. A new set of requests
 * comes with it, so the last trial run goes. */
export function setTestData(file) {
  if (file && file.text.length > CSV_KB * 1024) return toast(t('ls.dataTooBig', { kb: CSV_KB })), false;
  lastTry = null;
  csv = file && { name: file.name, text: file.text, ...csvPreview(file.text) };
  return true;
}

/** The requests for POST /api/loadtest (and the trial run). */
export function scenarioBody(sc) {
  return {
    onError: sc.onError,
    data: csv ? { name: csv.name, text: csv.text, mode: sc.dataMode } : null,
    steps: sc.steps.map((s) => ({
      name: s.name.trim(),
      method: s.method,
      ...withParams(s),
      once: s.once && sc.steps.length > 1,
      follow: s.follow,
      headers: parseHeaders(s.headers),
      extract: s.extract.filter((x) => x.name?.trim() || x.expr?.trim()),
      assert: s.assert.filter((x) => String(x.value ?? '').trim()),
    })),
  };
}

export function scenarioCount(sc) {
  const filled = sc.steps.filter((s) => s.url.trim());
  return { steps: filled.length, writes: filled.filter((s) => s.method !== 'GET').length, once: sc.steps.length > 1 ? filled.filter((s) => s.once).length : 0 };
}

/** Header row and number of rows of a CSV file, for showing it (the server reads it for real). */
function csvPreview(text) {
  const s = text.replace(/^﻿/, '');
  const lines = s.split(/\r?\n/);
  const first = lines[0] || '';
  const delim = [',', ';', '\t'].map((d) => [d, first.split(d).length]).sort((a, b) => b[1] - a[1])[0][0];
  return { columns: first.split(delim).map((c) => c.trim().replace(/^"(.*)"$/, '$1')), rows: lines.slice(1).filter((l) => l.trim()).length };
}

const varRef = (name) => `\${${name}}`;
/** Bytes of one response: B, KB or MB (sizeText of dom.js counts in MB, for screenshots). */
export const bytesText = (n) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

/* ---------------- Editor ---------------- */

const rowInput = (obj, key, ph, save, cls = '') => {
  const box = el('input', { type: 'text', className: `sc-input ${cls}`, value: obj[key] ?? '', placeholder: ph, ariaLabel: ph, spellcheck: false });
  box.addEventListener('input', () => ((obj[key] = box.value), save()));
  return box;
};

/** A section of the form that stays closed until it is needed; `note` says what is in it. */
export function panel(title, note, isOpen, onToggle, children) {
  const box = el('details', { className: 'lt-panel', open: isOpen }, [el('summary', {}, [el('strong', { textContent: title }), note]), el('div', { className: 'lt-panel-body' }, children)]);
  box.addEventListener('toggle', () => onToggle(box.open));
  return box;
}

/**
 * The HTTP requests. `sc` is the state (changed in place), `save()` keeps it in the browser,
 * `redraw()` draws the whole form again (after adding, removing or moving rows), `changed()` updates
 * the counts of the form. Returns the request cards and what goes below them.
 */
export function requestEditor({ sc, save, redraw, changed }) {
  const edit = () => (save(), changed());
  const many = sc.steps.length > 1;

  const iconBtn = (text, label, onclick, disabled = false) => el('button', { type: 'button', className: 'btn small ghost', textContent: text, title: label, ariaLabel: label, disabled, onclick });

  function stepCard(s, i) {
    const method = el('select', { className: 'lt-step-method', ariaLabel: t('ls.method') }, METHODS.map((m) => el('option', { value: m, textContent: m, selected: m === s.method })));
    method.addEventListener('change', () => {
      s.method = method.value;
      s.tab = s.method === 'GET' ? 'params' : 'body';
      redraw();
    });
    const url = el('input', { type: 'text', className: 'sc-input lt-step-url', value: s.url, placeholder: t(i ? 'ls.urlPhNext' : 'ls.urlPh'), ariaLabel: t('ls.url'), spellcheck: false });
    url.addEventListener('input', () => ((s.url = url.value), edit()));
    const move = (d) => () => {
      [sc.steps[i], sc.steps[i + d]] = [sc.steps[i + d], sc.steps[i]];
      redraw();
    };
    const tools = many
      ? el('div', { className: 'lt-step-tools' }, [
          iconBtn('↑', t('ls.up'), move(-1), i === 0),
          iconBtn('↓', t('ls.down'), move(1), i === sc.steps.length - 1),
          iconBtn('✕', t('ls.remove'), () => (sc.steps.splice(i, 1), redraw())),
        ])
      : null;
    const more = el('details', { className: 'lt-step-more', open: !!s.open }, [el('summary', { textContent: t('ls.more') }), ...stepTabs(s)]);
    more.addEventListener('toggle', () => ((s.open = more.open), save()));
    return el('div', { className: `lt-step${many ? '' : ' single'}` }, [
      el('div', { className: 'sc-row lt-step-head' }, [many ? el('span', { className: 'lt-step-num', textContent: String(i + 1) }) : null, method, url, tools]),
      more,
    ]);
  }

  /** The settings of one request, as the tabs of JMeter's HTTP Request. */
  function stepTabs(s) {
    const counts = {
      params: s.params.filter((p) => p.name?.trim()).length,
      body: s.method !== 'GET' && s.body.trim() ? 1 : 0,
      headers: Object.keys(parseHeaders(s.headers)).length,
      assert: s.assert.filter((a) => String(a.value ?? '').trim()).length,
      extract: s.extract.filter((x) => x.name?.trim()).length,
      other: 0,
    };
    const tabs = Object.keys(counts);
    const tab = tabs.includes(s.tab) ? s.tab : s.method === 'GET' ? 'params' : 'body';
    const bar = el(
      'div',
      { className: 'sc-tabs', role: 'tablist' },
      tabs.map((k) => {
        const b = el('button', { type: 'button', role: 'tab', ariaSelected: String(k === tab), onclick: () => ((s.tab = k), (s.open = true), redraw()) }, [t(`ls.tab.${k}`)]);
        if (counts[k]) b.append(el('span', { className: 'count', textContent: k === 'body' ? '✓' : String(counts[k]) }));
        return b;
      }),
    );
    return [bar, el('div', { className: 'lt-rules', role: 'tabpanel' }, views[tab](s))];
  }

  const lead = (text) => el('p', { className: 'sc-note', textContent: text });
  const addBtn = (label, list, max, make) => el('div', {}, el('button', { type: 'button', className: 'btn small', textContent: label, disabled: list.length >= max, onclick: () => (list.push(make()), redraw()) }));
  const removeBtn = (list, j) => iconBtn('✕', t('ls.removeRow'), () => (list.splice(j, 1), redraw()));
  const area = (s, key, label, ph) => {
    const ta = el('textarea', { className: 'lt-api-body', value: s[key], placeholder: ph, ariaLabel: label, spellcheck: false, rows: 4 });
    ta.addEventListener('input', () => ((s[key] = ta.value), save()));
    return ta;
  };
  const select = (obj, key, options, label, then) => {
    const sel = el('select', {}, options.map((o) => el('option', { value: o, textContent: label(o), selected: o === obj[key] })));
    sel.addEventListener('change', () => ((obj[key] = sel.value), save(), then?.()));
    return sel;
  };
  const check = (s, key, label, title) => {
    const box = el('input', { type: 'checkbox', checked: !!s[key] });
    box.addEventListener('change', () => ((s[key] = box.checked), edit()));
    return el('label', { className: 'toggle', title }, [box, el('span', { textContent: label })]);
  };

  const views = {
    params: (s) => {
      const rows = s.params.length ? s.params : [{ name: '', value: '' }]; // an empty row to type in at once
      const keep = () => ((s.params = rows), save());
      return [
        lead(t(s.method === 'GET' ? 'ls.paramsLead.GET' : 'ls.paramsLead.form')),
        ...rows.map((p, j) => el('div', { className: 'lt-rule' }, [rowInput(p, 'name', t('ls.paramName'), keep, 'lt-param-name'), rowInput(p, 'value', t('ls.paramValue'), keep, 'lt-expr'), s.params.length ? removeBtn(s.params, j) : null])),
        addBtn(t('ls.paramAdd'), rows, MAX_PARAMS, () => ((s.params = rows), { name: '', value: '' })),
      ];
    },
    body: (s) => (s.method === 'GET' ? [lead(t('ls.bodyGet'))] : [lead(t('ls.bodyLead')), area(s, 'body', t('ls.tab.body'), t('ls.bodyPh'))]),
    headers: (s) => [lead(t('ls.headersLead')), area(s, 'headers', t('ls.tab.headers'), t('ls.headersPh'))],
    assert: (s) => [
      lead(t('ls.assertLead')),
      ...s.assert.map((a, j) => el('div', { className: 'lt-rule' }, [select(a, 'type', TYPES, (o) => t(`ls.type.${o}`), redraw), rowInput(a, 'value', t(`ls.valuePh.${a.type}`), save, 'lt-expr'), removeBtn(s.assert, j)])),
      addBtn(t('ls.assertAdd'), s.assert, MAX_ROWS, () => ({ type: s.assert.length ? 'text' : 'status', value: '' })),
    ],
    extract: (s) => [
      lead(t('ls.extractLead')),
      ...s.extract.map((x, j) =>
        el('div', { className: 'lt-rule' }, [
          el('span', { className: 'lt-var' }, ['${', rowInput(x, 'name', t('ls.varPh'), save, 'lt-var-name'), '}']),
          select(x, 'from', FROM, (o) => t(`ls.from.${o}`), redraw),
          rowInput(x, 'expr', t(`ls.exprPh.${x.from}`), save, 'lt-expr'),
          x.from === 'json' || x.from === 'regex' ? Object.assign(select(x, 'pick', ['first', 'random'], (o) => t(`ls.pick.${o}`)), { title: t('ls.pickTitle') }) : null,
          Object.assign(rowInput(x, 'fallback', t('ls.fallbackPh'), save, 'lt-fallback'), { title: t('ls.fallbackTitle') }),
          removeBtn(s.extract, j),
        ]),
      ),
      addBtn(t('ls.extractAdd'), s.extract, MAX_ROWS, () => ({ name: '', from: 'json', expr: '', pick: 'first', fallback: '' })),
    ],
    other: (s) => [
      el('label', { className: 'lt-field' }, [el('span', { textContent: t('ls.name') }), rowInput(s, 'name', t('ls.namePh'), save, 'lt-step-name')]),
      check(s, 'follow', t('ls.follow'), t('ls.followTitle')),
      ...(many ? [check(s, 'once', t('ls.once')), lead(t('ls.onceTitle'))] : []),
    ],
  };

  const add = el('button', {
    type: 'button',
    className: 'btn small',
    textContent: t('ls.add'),
    disabled: sc.steps.length >= MAX_STEPS,
    onclick: () => {
      sc.steps.push(newStep());
      redraw();
      [...document.querySelectorAll('.lt-step-url')].pop()?.focus();
    },
  });
  const onError = many
    ? el('label', { className: 'lt-onerror' }, [
        el('span', { textContent: t('ls.onError') }),
        el('select', { onchange: (e) => ((sc.onError = e.target.value), save()) }, ['continue', 'next'].map((m) => el('option', { value: m, textContent: t(`ls.onError.${m}`), selected: m === sc.onError }))),
      ])
    : null;
  return [...sc.steps.map(stepCard), el('div', { className: 'sc-row' }, [add, onError])];
}

/** Test data (a CSV file) and the variables there are: [a line about them, the fields]. */
export function dataEditor({ sc, save, redraw }) {
  const file = el('input', { type: 'file', accept: '.csv,.txt,text/csv', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    if (!setTestData({ name: f.name, text: await f.text() })) return;
    sc.dataName = f.name;
    redraw();
  });
  const info = csv ? t('ls.dataInfo', { name: csv.name, rows: csv.rows }) : '';
  const dataRow = csv
    ? el('div', { className: 'sc-row' }, [
        el('strong', { className: 'lt-data-name', textContent: info }),
        el('select', { onchange: (e) => ((sc.dataMode = e.target.value), save()) }, ['user', 'iteration'].map((m) => el('option', { value: m, textContent: t(`ls.dataMode.${m}`), selected: m === sc.dataMode }))),
        el('button', { type: 'button', className: 'btn small ghost', textContent: t('ls.dataRemove'), onclick: () => ((csv = null), (sc.dataName = ''), redraw()) }),
      ])
    : el('div', { className: 'sc-row' }, [
        el('button', { type: 'button', className: 'btn small', textContent: t('ls.dataPick'), onclick: () => file.click() }),
        file,
        sc.dataName ? el('span', { className: 'sc-note over', textContent: `${sc.dataName}: ${t('ls.dataGone')}` }) : null,
        sc.dataName ? el('button', { type: 'button', className: 'btn small ghost', textContent: t('ls.dataRemove'), onclick: () => ((sc.dataName = ''), redraw()) }) : null,
      ]);

  /* Variables defined, as a reminder of what can be used */
  const names = [...new Set([...(csv?.columns || []), ...sc.steps.flatMap((s) => s.extract.map((x) => x.name?.trim()).filter(Boolean))])];
  const vars = el('div', { className: 'lt-vars' }, names.length ? names.map((n) => el('code', { textContent: varRef(n) })) : el('span', { className: 'sc-note', textContent: t('ls.varsNone') }));
  const help = el('details', { className: 'lt-help' }, [el('summary', { textContent: t('ls.help') }), el('ul', {}, t('ls.helpBody').map((line) => el('li', { textContent: line })))]);
  const missing = !csv && sc.dataName;
  const note = el('small', { className: missing ? 'over' : '', textContent: missing ? t('ls.dataGone') : info || (names.length ? names.map(varRef).join(', ') : t('ls.optional')) });
  return [note, [el('p', { className: 'sc-note', textContent: t('ls.dataLead') }), dataRow, el('div', { className: 'lt-vars-row' }, [el('span', { className: 'sc-note', textContent: `${t('ls.vars')}:` }), vars]), help]];
}

/** The trial run: a button, and the box its result appears in. `body()` is the plan to try. */
export function trial({ body, api }) {
  const button = el('button', { type: 'button', className: 'btn', textContent: t('ls.try'), title: t('ls.tryHint') });
  const box = el('div', { className: 'lt-try' });
  const draw = () => {
    if (!lastTry) return box.replaceChildren();
    if (lastTry.error) return box.replaceChildren(el('p', { className: 'sc-note over', textContent: lastTry.error }));
    box.replaceChildren(...trialView(lastTry.result).filter(Boolean));
  };
  button.addEventListener('click', async () => {
    button.disabled = true;
    button.textContent = t('ls.trying');
    try {
      lastTry = { result: await api('/loadtest/try', { method: 'POST', body: body() }) };
    } catch (err) {
      lastTry = { error: err.message };
    } finally {
      button.disabled = false;
      button.textContent = t('ls.try');
      draw();
      box.scrollIntoView({ block: 'nearest' });
    }
  });
  draw();
  return { button, box };
}

/** The steps of a trial run: status, time, values taken, why one failed; click for the details. */
function trialView(res) {
  const rows = res.samples.map((s) => {
    const step = res.config.steps[s.step];
    if (s.skipped) return el('tr', { className: 'lt-skipped' }, [el('td', {}, el('span', { className: 'bchk-chip muted', textContent: '–' })), el('td', { textContent: stepTitle(res.config, s.step) }), el('td', { colSpan: 3, className: 'sc-note', textContent: t(`ls.skipped.${s.skipped}`) })]);
    const tr = el('tr', { title: t('ls.open') }, [
      el('td', {}, okChip(s)),
      el('td', { className: 'sc-url' }, [stepTitle(res.config, s.step), el('small', { textContent: `${s.method} ${s.url}` })]),
      el('td', { className: 'num', textContent: s.status ?? '–' }),
      el('td', { className: 'num', textContent: s.ms === null ? '–' : `${s.ms} ms` }),
      el('td', {}, [s.fail ? el('div', { className: 'lt-err', textContent: failText(res.config, s.step, s.fail, s.detail) }) : null, varsLine(s.vars)]),
    ]);
    tr.addEventListener('click', () => sampleModal(res.config).show(s));
    return tr;
  });
  const vars = Object.entries(res.vars || {});
  return [
    el('h4', { textContent: t('ls.tryTitle') }),
    el('div', { className: 'pf-table-wrap' }, el('table', { className: 'sc-table lt-try-table' }, el('tbody', {}, rows))),
    vars.length ? el('p', { className: 'sc-note lt-try-vars' }, [`${t('ls.tryVars')}: `, ...vars.flatMap(([k, v], i) => [i ? ' · ' : '', el('code', { textContent: `${varRef(k)} = ${v}` })])]) : null,
  ];
}

const varsLine = (vars) => {
  const list = Object.entries(vars || {});
  return list.length ? el('div', { className: 'lt-vars' }, list.map(([k, v]) => el('code', { textContent: `${varRef(k)} = ${v}` }))) : null;
};

export const okChip = (s) => el('span', { className: `bchk-chip ${s.ok ? 'pass' : 'fail'}`, textContent: s.ok ? t('ls.ok') : s.status ? String(s.status) : '!' });

/** "Step 2 · Log in" */
export function stepTitle(config, k) {
  const step = config.steps[k];
  const label = step?.name || (step ? `${step.method} ${String(step.url).replace(/^https?:\/\/[^/]+/i, '') || '/'}` : '');
  return `${t('ls.stepN', { n: k + 1 })} · ${label}`;
}

/** Why a request failed, in words: a status, a network error, a check or a value not found. */
export function failText(config, k, key, detail) {
  const step = config.steps[k];
  if (key === 'fail') return t('ls.fail.iteration');
  if (/^\d+$/.test(key)) return `HTTP ${key}`;
  let m;
  if ((m = /^assert:(\d+)$/.exec(key)) && step?.assert[+m[1]]) {
    const a = step.assert[+m[1]];
    let s = t('ls.fail.assert', { what: t(`ls.what.${a.type}`, { v: a.value }) });
    if (detail?.notJson) s += t('ls.fail.notJson');
    else if (detail?.actual !== null && detail?.actual !== undefined) s += t('ls.fail.actual', { v: detail.actual });
    return s;
  }
  if ((m = /^extract:(\d+)$/.exec(key)) && step?.extract[+m[1]]) {
    const x = step.extract[+m[1]];
    return t('ls.fail.extract', { name: x.name }) + (detail?.timeout ? t('ls.fail.regexTimeout') : detail?.notJson ? t('ls.fail.notJson') : '');
  }
  const s = t(`lt.err.${key}`);
  return s === `lt.err.${key}` ? key : s;
}

/* ---------------- One request and its response ---------------- */

const headerText = (h) =>
  Object.entries(h || {})
    .flatMap(([k, v]) => [].concat(v).map((x) => `${k}: ${x}`))
    .join('\n');

/** JSON with a line for each value; anything else as it came. */
function readable(body, headers) {
  if (!/json/i.test(headers?.['content-type'] || '') && !/^\s*[[{]/.test(body)) return body;
  try {
    return JSON.stringify(JSON.parse(body), null, 2);
  } catch {
    return body; // not JSON after all, or cut off
  }
}

/** A dialog for one request at a time: show(sample) fills it. */
export function sampleModal(config) {
  const m = openModal({ title: '', className: 'audit-modal lt-sample-modal' });
  return { ...m, show: (s) => showSample(m, s, config) };
}

/** What came back, then what was sent, redirects and values taken (JMeter: View Results Tree). */
function showSample(m, s, config) {
  m.title.textContent = stepTitle(config, s.step);
  const section = (title, children) => el('section', { className: 'modal-section' }, [el('h4', { textContent: title }), ...children]);
  const pre = (text) => el('pre', { className: 'lt-pre', textContent: text });
  const head = el('p', { className: 'lt-sample-head' }, [okChip(s), ' ', [s.status ? `HTTP ${s.status}` : s.error ? failText(config, s.step, s.error) : '', s.ms === null ? '' : `${s.ms} ms`, s.bytes ? bytesText(s.bytes) : ''].filter(Boolean).join(' · ')]);
  const out = [head, el('p', { className: 'sc-note', textContent: t('ls.s.meta', { user: s.user, iteration: s.iteration, t: Number(s.t).toLocaleString(document.documentElement.lang || undefined) }) })];
  if (s.fail && s.fail !== String(s.status)) out.push(el('p', { className: 'sc-note over', textContent: failText(config, s.step, s.fail, s.detail) }));
  const r = s.response;
  if (r) {
    const body = r.binary ? el('p', { className: 'sc-note', textContent: t('ls.s.binary') }) : r.undecodable ? el('p', { className: 'sc-note', textContent: t('ls.s.undecodable') }) : r.body === null ? el('p', { className: 'sc-note', textContent: t('ls.s.notKept') }) : r.body === '' ? el('p', { className: 'sc-note', textContent: t('ls.s.noBody') }) : pre(readable(r.body, r.headers));
    out.push(section(t('ls.s.response'), [body, el('p', { className: 'modal-note', textContent: r.truncated ? t('ls.s.truncated') : t('ls.s.masked') }), el('h5', { textContent: t('ls.s.headers') }), pre(headerText(r.headers))]));
  } else if (s.error) out.push(el('p', { className: 'sc-note', textContent: t('ls.s.notSent') }));
  if (s.hops?.length) out.push(section(t('ls.s.redirects'), [pre([...s.hops.map((h) => `${h.status}  ${h.url}`), `→ ${s.finalUrl}`].join('\n'))]));
  const vars = Object.entries(s.vars || {});
  if (vars.length) out.push(section(t('ls.s.vars'), [pre(vars.map(([k, v]) => `${varRef(k)} = ${v}`).join('\n'))]));
  out.push(section(t('ls.s.request'), [pre(`${s.method} ${s.url}`), s.request?.headers && Object.keys(s.request.headers).length ? pre(headerText(s.request.headers)) : null, s.request?.body ? pre(s.request.body) : null].filter(Boolean)));
  m.body.replaceChildren(...out);
  m.body.scrollTop = 0;
}
