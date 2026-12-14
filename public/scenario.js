/* Performa module, Load test tab: the scenario editor (JMeter-like). Steps in order with ${variables},
 * values taken from responses (extractors), checks on responses (assertions), steps done once per
 * user (log in), CSV test data, a trial run with one user, and the viewer of a request and its
 * response (like JMeter's View Results Tree). The server side is server/loadtest.js and
 * server/scenario.js; the tab itself is public/loadtest.js. */

import { t, addStrings } from './i18n.js';
import { el, toast, openModal } from './dom.js';

addStrings({
  en: {
    'ls.site': 'Site',
    'ls.sitePh': 'https://staging.example.com',
    'ls.steps': 'Steps',
    'ls.stepsLead': () => 'Each user runs the steps in order, then starts again (an iteration). A URL can be a path on the site (/login) or a full URL, with ${variables}.',
    'ls.stepN': ({ n }) => `Step ${n}`,
    'ls.namePh': 'Name, e.g. Log in',
    'ls.urlPh': () => '/login or https://…/api/search?q=${q}',
    'ls.once': 'Once per user',
    'ls.onceTitle': 'Only in the first iteration of each user, such as opening the login page and logging in. Tried again when it fails, at most 3 times: then that user stops, so that a wrong password does not lock the account. JMeter: Once Only Controller.',
    'ls.follow': 'Follow redirects',
    'ls.followTitle': 'Follow 301 / 302 / 303 / 307 / 308 to the same site and check the final page. The time is the total of all the hops.',
    'ls.more': 'Headers, body, values and checks',
    'ls.summary': ({ x, a }) => [x ? `${x} value${x === 1 ? '' : 's'} taken` : '', a ? `${a} check${a === 1 ? '' : 's'}` : ''].filter(Boolean).join(' · '),
    'ls.up': 'Move up',
    'ls.down': 'Move down',
    'ls.remove': 'Remove step',
    'ls.add': '+ Step',
    'ls.body': 'Body',
    'ls.bodyPh': () => 'e.g. _token=${csrf}&email=${email}&password=${password} or {"q": "${q}"}',
    'ls.headers': 'Headers',
    'ls.headersPh': () => 'One per line, e.g. X-XSRF-TOKEN: ${xsrf}',
    'ls.extract': 'Take values from the response',
    'ls.extractLead': () => 'The value is kept per user as ${name}, for the next steps (and the next iterations).',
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
    'ls.assert': 'Check the response',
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
    'ls.data': 'Test data (CSV)',
    'ls.dataLead': () => 'A CSV file with a header row: each column is a ${variable}, such as test accounts (email, password) or search words. Kept in this page only, never saved.',
    'ls.dataPick': 'Choose a CSV file…',
    'ls.dataInfo': ({ name, rows }) => `${name} · ${rows} row${rows === 1 ? '' : 's'}`,
    'ls.dataRemove': 'Remove',
    'ls.dataMode.user': 'One row per user, for good (test accounts)',
    'ls.dataMode.iteration': 'The next row at every iteration (search words)',
    'ls.dataTooBig': ({ kb }) => `The CSV file can be at most ${kb} KB.`,
    'ls.dataGone': 'Test data is kept in this page only: choose the CSV file again.',
    'ls.vars': 'Variables',
    'ls.varsNone': 'No variables yet: add a CSV file or take a value from a response.',
    'ls.onError': 'When a step fails',
    'ls.onError.next': 'start the next iteration',
    'ls.onError.continue': 'go on with the next step',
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
    'ls.tryLead': 'One user runs every step once, and every request and response is shown: check the values taken and the checks before putting load on the site.',
    'ls.tryTitle': 'Trial run',
    'ls.tryVars': 'Variables after the trial',
    'ls.skipped.failed': 'Not run: an earlier step failed',
    'ls.skipped.time': 'Not run: the trial took over a minute',
    'ls.ok': 'OK',
    'ls.open': 'Request and response',
    'ls.fail.assert': ({ what }) => `Check failed: ${what}`,
    'ls.fail.actual': ({ v }) => ` (got ${v})`,
    'ls.fail.notJson': ' (the response is not JSON)',
    'ls.fail.extract': ({ name }) => `Nothing found for \${${name}}`,
    'ls.fail.regexTimeout': ' (the regular expression took too long)',
    'ls.fail.iteration': 'An iteration with a failed step',
    'ls.what.status': ({ v }) => `status ${v}`,
    'ls.what.text': ({ v }) => `contains “${v}”`,
    'ls.what.not_text': ({ v }) => `does not contain “${v}”`,
    'ls.what.json': ({ v }) => v,
    'ls.what.max_ms': ({ v }) => `at most ${v} ms`,
    'ls.s.request': 'Request',
    'ls.s.redirects': 'Redirects',
    'ls.s.response': 'Response',
    'ls.s.vars': 'Values taken',
    'ls.s.meta': ({ user, iteration, t: sec }) => `User ${user} · iteration ${iteration} · second ${sec}`,
    'ls.s.noBody': 'No body.',
    'ls.s.binary': 'Not text (an image, a file): not shown.',
    'ls.s.notKept': 'The body of this response was not kept.',
    'ls.s.undecodable': 'The body could not be decompressed.',
    'ls.s.truncated': 'Shortened: the first 8,000 characters. Passwords, tokens and session cookies are shown as •••.',
    'ls.s.masked': 'Passwords, tokens and session cookies are shown as •••.',
    'ls.s.final': 'Final URL',
    'ls.s.notSent': 'Not sent.',
  },
  id: {
    'ls.site': 'Situs',
    'ls.sitePh': 'https://staging.example.com',
    'ls.steps': 'Langkah',
    'ls.stepsLead': () => 'Setiap pengguna menjalankan langkah secara berurutan, lalu mengulang dari awal (satu putaran). URL bisa berupa path di situs (/login) atau URL lengkap, dengan ${variabel}.',
    'ls.stepN': ({ n }) => `Langkah ${n}`,
    'ls.namePh': 'Nama, misalnya Login',
    'ls.urlPh': () => '/login atau https://…/api/search?q=${q}',
    'ls.once': 'Sekali per pengguna',
    'ls.onceTitle': 'Hanya di putaran pertama tiap pengguna, misalnya membuka halaman login lalu login. Diulang bila gagal, paling banyak 3 kali: setelah itu pengguna tersebut berhenti, supaya password yang salah tidak mengunci akun. JMeter: Once Only Controller.',
    'ls.follow': 'Ikuti redirect',
    'ls.followTitle': 'Ikuti 301 / 302 / 303 / 307 / 308 ke situs yang sama dan cek halaman akhirnya. Waktunya adalah total semua lompatan.',
    'ls.more': 'Header, body, nilai, dan cek',
    'ls.summary': ({ x, a }) => [x ? `${x} nilai diambil` : '', a ? `${a} cek` : ''].filter(Boolean).join(' · '),
    'ls.up': 'Naikkan',
    'ls.down': 'Turunkan',
    'ls.remove': 'Hapus langkah',
    'ls.add': '+ Langkah',
    'ls.body': 'Body',
    'ls.bodyPh': () => 'mis. _token=${csrf}&email=${email}&password=${password} atau {"q": "${q}"}',
    'ls.headers': 'Header',
    'ls.headersPh': () => 'Satu per baris, mis. X-XSRF-TOKEN: ${xsrf}',
    'ls.extract': 'Ambil nilai dari respons',
    'ls.extractLead': () => 'Nilainya disimpan per pengguna sebagai ${nama}, untuk langkah berikutnya (dan putaran berikutnya).',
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
    'ls.assert': 'Cek respons',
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
    'ls.data': 'Data uji (CSV)',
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
    'ls.onError': 'Bila langkah gagal',
    'ls.onError.next': 'mulai putaran berikutnya',
    'ls.onError.continue': 'lanjut ke langkah berikutnya',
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
    'ls.tryLead': 'Satu pengguna menjalankan setiap langkah sekali, dan semua request serta responsnya ditampilkan: cek nilai yang diambil dan cek respons sebelum memberi beban ke situs.',
    'ls.tryTitle': 'Hasil coba',
    'ls.tryVars': 'Variabel setelah dicoba',
    'ls.skipped.failed': 'Tidak dijalankan: langkah sebelumnya gagal',
    'ls.skipped.time': 'Tidak dijalankan: percobaan lebih dari satu menit',
    'ls.ok': 'OK',
    'ls.open': 'Request dan respons',
    'ls.fail.assert': ({ what }) => `Cek gagal: ${what}`,
    'ls.fail.actual': ({ v }) => ` (didapat ${v})`,
    'ls.fail.notJson': ' (responsnya bukan JSON)',
    'ls.fail.extract': ({ name }) => `Tidak ditemukan nilai untuk \${${name}}`,
    'ls.fail.regexTimeout': ' (regular expression terlalu lama)',
    'ls.fail.iteration': 'Putaran dengan langkah yang gagal',
    'ls.what.status': ({ v }) => `status ${v}`,
    'ls.what.text': ({ v }) => `berisi “${v}”`,
    'ls.what.not_text': ({ v }) => `tidak berisi “${v}”`,
    'ls.what.json': ({ v }) => v,
    'ls.what.max_ms': ({ v }) => `paling lama ${v} ms`,
    'ls.s.request': 'Request',
    'ls.s.redirects': 'Redirect',
    'ls.s.response': 'Respons',
    'ls.s.vars': 'Nilai yang diambil',
    'ls.s.meta': ({ user, iteration, t: sec }) => `Pengguna ${user} · putaran ${iteration} · detik ${sec}`,
    'ls.s.noBody': 'Tanpa body.',
    'ls.s.binary': 'Bukan teks (gambar, file): tidak ditampilkan.',
    'ls.s.notKept': 'Body respons ini tidak disimpan.',
    'ls.s.undecodable': 'Body tidak bisa didekompresi.',
    'ls.s.truncated': 'Dipotong: 8.000 karakter pertama. Password, token, dan cookie sesi ditampilkan sebagai •••.',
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

export const newStep = (over = {}) => ({ name: '', method: 'GET', url: '/', once: false, follow: false, headers: '', body: '', extract: [], assert: [], open: false, ...over });

/** The scenario part of the form, as saved in the browser (no test data). */
export function scenarioState(saved) {
  const s = saved && typeof saved === 'object' ? saved : {};
  const steps = Array.isArray(s.steps) && s.steps.length ? s.steps.map((x) => newStep({ ...x, extract: Array.isArray(x.extract) ? x.extract : [], assert: Array.isArray(x.assert) ? x.assert : [] })) : [newStep({ open: true })];
  return { origin: s.origin || '', onError: s.onError === 'continue' ? 'continue' : 'next', dataMode: s.dataMode === 'iteration' ? 'iteration' : 'user', dataName: typeof s.dataName === 'string' ? s.dataName : '', steps };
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

/** The scenario for POST /api/loadtest (and the trial run). */
export function scenarioBody(sc) {
  return {
    origin: sc.origin.trim(),
    onError: sc.onError,
    data: csv ? { name: csv.name, text: csv.text, mode: sc.dataMode } : null,
    steps: sc.steps.map((s) => ({
      name: s.name.trim(),
      method: s.method,
      url: s.url.trim(),
      once: s.once,
      follow: s.follow,
      headers: parseHeaders(s.headers),
      body: s.method === 'GET' ? '' : s.body,
      extract: s.extract.filter((x) => x.name?.trim() || x.expr?.trim()),
      assert: s.assert.filter((x) => String(x.value ?? '').trim()),
    })),
  };
}

export const scenarioCount = (sc) => ({ steps: sc.steps.filter((s) => s.url.trim()).length, writes: sc.steps.filter((s) => s.url.trim() && s.method !== 'GET').length });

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
const bytesText = (n) => (n < 1024 ? `${n} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(1)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

/* ---------------- Editor ---------------- */

/**
 * The scenario editor. `sc` is the state (changed in place), `save()` keeps it in the browser,
 * `redraw()` draws the whole form again (after adding, removing or moving rows), `changed()` updates
 * the counts of the form, `extras()` gives the logins to send with a trial run.
 */
export function scenarioEditor({ sc, save, redraw, changed, extras, api }) {
  const edit = () => (save(), changed());

  const site = el('input', { type: 'text', className: 'sc-input', value: sc.origin, placeholder: t('ls.sitePh'), spellcheck: false });
  site.addEventListener('input', () => ((sc.origin = site.value), edit()));

  const steps = sc.steps.map((s, i) => stepCard(s, i));
  const add = el('button', { type: 'button', className: 'btn small', textContent: t('ls.add'), disabled: sc.steps.length >= MAX_STEPS, onclick: () => (sc.steps.push(newStep({ open: true, url: '' })), redraw()) });

  function stepCard(s, i) {
    const name = el('input', { type: 'text', className: 'sc-input lt-step-name', value: s.name, placeholder: t('ls.namePh'), spellcheck: false });
    name.addEventListener('input', () => ((s.name = name.value), save()));
    const method = el('select', { className: 'lt-step-method' }, METHODS.map((m) => el('option', { value: m, textContent: m, selected: m === s.method })));
    method.addEventListener('change', () => ((s.method = method.value), save(), redraw()));
    const url = el('input', { type: 'text', className: 'sc-input', value: s.url, placeholder: t('ls.urlPh'), spellcheck: false });
    url.addEventListener('input', () => ((s.url = url.value), edit()));
    const move = (d) => () => {
      const j = i + d;
      [sc.steps[i], sc.steps[j]] = [sc.steps[j], sc.steps[i]];
      redraw();
    };
    const tools = el('div', { className: 'lt-step-tools' }, [
      el('button', { type: 'button', className: 'btn small ghost', textContent: '↑', title: t('ls.up'), ariaLabel: t('ls.up'), disabled: i === 0, onclick: move(-1) }),
      el('button', { type: 'button', className: 'btn small ghost', textContent: '↓', title: t('ls.down'), ariaLabel: t('ls.down'), disabled: i === sc.steps.length - 1, onclick: move(1) }),
      el('button', { type: 'button', className: 'btn small ghost', textContent: '✕', title: t('ls.remove'), ariaLabel: t('ls.remove'), disabled: sc.steps.length === 1, onclick: () => (sc.steps.splice(i, 1), redraw()) }),
    ]);
    const check = (key, label, title) => {
      const box = el('input', { type: 'checkbox', checked: !!s[key] });
      box.addEventListener('change', () => ((s[key] = box.checked), save()));
      return el('label', { className: 'toggle', title }, [box, el('span', { textContent: label })]);
    };
    const more = el('details', { className: 'lt-step-more', open: !!s.open }, [el('summary', {}, [t('ls.more'), el('small', { textContent: t('ls.summary', { x: s.extract.length, a: s.assert.length }) })])]);
    more.addEventListener('toggle', () => ((s.open = more.open), save()));
    more.append(...stepDetails(s));
    return el('div', { className: 'lt-step' }, [
      el('div', { className: 'sc-row lt-step-head' }, [el('span', { className: 'lt-step-num', textContent: String(i + 1) }), name, method, url, tools]),
      el('div', { className: 'sc-row lt-step-flags' }, [check('once', t('ls.once'), t('ls.onceTitle')), check('follow', t('ls.follow'), t('ls.followTitle'))]),
      more,
    ]);
  }

  function stepDetails(s) {
    const area = (key, label, ph) => {
      const ta = el('textarea', { className: 'lt-api-body', value: s[key], placeholder: ph, spellcheck: false, rows: 3 });
      ta.addEventListener('input', () => ((s[key] = ta.value), save()));
      return el('label', { className: 'lt-field' }, [el('span', { textContent: label }), ta]);
    };
    const fields = el('div', { className: 'lt-api-fields' }, [s.method === 'GET' ? null : area('body', t('ls.body'), t('ls.bodyPh')), area('headers', t('ls.headers'), t('ls.headersPh'))]);

    const input = (obj, key, ph, cls = '') => {
      const box = el('input', { type: 'text', className: `sc-input ${cls}`, value: obj[key] ?? '', placeholder: ph, spellcheck: false });
      box.addEventListener('input', () => ((obj[key] = box.value), save()));
      return box;
    };
    const select = (obj, key, options, label, then) => {
      const sel = el('select', {}, options.map((o) => el('option', { value: o, textContent: label(o), selected: o === obj[key] })));
      sel.addEventListener('change', () => ((obj[key] = sel.value), save(), then?.()));
      return sel;
    };
    const removeBtn = (list, j) => el('button', { type: 'button', className: 'btn small ghost', textContent: '✕', title: t('ls.removeRow'), ariaLabel: t('ls.removeRow'), onclick: () => (list.splice(j, 1), redraw()) });

    const extractRows = s.extract.map((x, j) =>
      el('div', { className: 'lt-rule' }, [
        el('span', { className: 'lt-var' }, ['${', input(x, 'name', t('ls.varPh'), 'lt-var-name'), '}']),
        select(x, 'from', FROM, (o) => t(`ls.from.${o}`), redraw),
        input(x, 'expr', t(`ls.exprPh.${x.from}`), 'lt-expr'),
        x.from === 'json' || x.from === 'regex' ? Object.assign(select(x, 'pick', ['first', 'random'], (o) => t(`ls.pick.${o}`)), { title: t('ls.pickTitle') }) : null,
        Object.assign(input(x, 'fallback', t('ls.fallbackPh'), 'lt-fallback'), { title: t('ls.fallbackTitle') }),
        removeBtn(s.extract, j),
      ]),
    );
    const assertRows = s.assert.map((a, j) => el('div', { className: 'lt-rule' }, [select(a, 'type', TYPES, (o) => t(`ls.type.${o}`), redraw), input(a, 'value', t(`ls.valuePh.${a.type}`), 'lt-expr'), removeBtn(s.assert, j)]));
    const addExtract = el('button', { type: 'button', className: 'btn small', textContent: t('ls.extractAdd'), disabled: s.extract.length >= MAX_ROWS, onclick: () => (s.extract.push({ name: '', from: 'json', expr: '', pick: 'first', fallback: '' }), redraw()) });
    const addAssert = el('button', { type: 'button', className: 'btn small', textContent: t('ls.assertAdd'), disabled: s.assert.length >= MAX_ROWS, onclick: () => (s.assert.push({ type: s.assert.length ? 'text' : 'status', value: '' }), redraw()) });
    return [
      fields,
      el('div', { className: 'lt-rules' }, [el('h4', { textContent: t('ls.extract') }), el('p', { className: 'sc-note', textContent: t('ls.extractLead') }), ...extractRows, el('div', {}, addExtract)]),
      el('div', { className: 'lt-rules' }, [el('h4', { textContent: t('ls.assert') }), el('p', { className: 'sc-note', textContent: t('ls.assertLead') }), ...assertRows, el('div', {}, addAssert)]),
    ];
  }

  /* Test data */
  const file = el('input', { type: 'file', accept: '.csv,.txt,text/csv', hidden: true });
  file.addEventListener('change', async () => {
    const f = file.files[0];
    file.value = '';
    if (!f) return;
    if (f.size > CSV_KB * 1024) return toast(t('ls.dataTooBig', { kb: CSV_KB }));
    const text = await f.text();
    csv = { name: f.name, text, ...csvPreview(text) };
    sc.dataName = f.name;
    redraw();
  });
  const dataRow = csv
    ? el('div', { className: 'sc-row' }, [
        el('strong', { className: 'lt-data-name', textContent: t('ls.dataInfo', { name: csv.name, rows: csv.rows }) }),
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
  const names = [...(csv?.columns || []), ...sc.steps.flatMap((s) => s.extract.map((x) => x.name?.trim()).filter(Boolean))];
  const vars = el('div', { className: 'lt-vars' }, names.length ? [...new Set(names)].map((n) => el('code', { textContent: varRef(n) })) : el('span', { className: 'sc-note', textContent: t('ls.varsNone') }));

  const onError = el('label', {}, [
    el('span', { textContent: t('ls.onError') }),
    el('select', { onchange: (e) => ((sc.onError = e.target.value), save()) }, ['next', 'continue'].map((m) => el('option', { value: m, textContent: t(`ls.onError.${m}`), selected: m === sc.onError }))),
  ]);

  /* Trial run */
  const tryBtn = el('button', { type: 'button', className: 'btn', textContent: t('ls.try') });
  const tryBox = el('div', { className: 'lt-try' });
  const drawTry = () => {
    if (!lastTry) return tryBox.replaceChildren();
    if (lastTry.error) return tryBox.replaceChildren(el('p', { className: 'sc-note over', textContent: lastTry.error }));
    tryBox.replaceChildren(...trialView(lastTry.result));
  };
  tryBtn.addEventListener('click', async () => {
    tryBtn.disabled = true;
    tryBtn.textContent = t('ls.trying');
    try {
      lastTry = { result: await api('/loadtest/try', { method: 'POST', body: { ...scenarioBody(sc), ...extras() } }) };
    } catch (err) {
      lastTry = { error: err.message };
    } finally {
      tryBtn.disabled = false;
      tryBtn.textContent = t('ls.try');
      drawTry();
    }
  });
  drawTry();

  const help = el('details', { className: 'lt-help' }, [el('summary', { textContent: t('ls.help') }), el('ul', {}, t('ls.helpBody').map((line) => el('li', { textContent: line })))]);

  return [
    el('h3', { textContent: t('ls.site') }),
    el('div', { className: 'sc-row' }, [site]),
    el('h3', { className: 'lt-sub', textContent: t('ls.steps') }),
    el('p', { className: 'sc-note', textContent: t('ls.stepsLead') }),
    ...steps,
    el('div', { className: 'sc-row' }, [add, el('div', { className: 'sc-row pf-options lt-onerror' }, [onError])]),
    help,
    el('h3', { className: 'lt-sub', textContent: t('ls.data') }),
    el('p', { className: 'sc-note', textContent: t('ls.dataLead') }),
    dataRow,
    el('div', { className: 'lt-vars-row' }, [el('span', { className: 'sc-note', textContent: `${t('ls.vars')}:` }), vars]),
    el('div', { className: 'lt-try-head' }, [tryBtn, el('p', { className: 'sc-note', textContent: t('ls.tryLead') })]),
    tryBox,
  ];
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
    tr.addEventListener('click', () => openSample(s, res.config));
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

/** The request, redirects, response and values taken of one kept request (JMeter: View Results Tree). */
export function openSample(s, config) {
  const m = openModal({ title: stepTitle(config, s.step), className: 'audit-modal lt-sample-modal' });
  const section = (title, children) => el('section', { className: 'modal-section' }, [el('h4', { textContent: title }), ...children]);
  const pre = (text) => el('pre', { className: 'lt-pre', textContent: text });
  const head = el('p', { className: 'lt-sample-head' }, [okChip(s), ' ', [s.status ? `HTTP ${s.status}` : s.error ? failText(config, s.step, s.error) : '', s.ms === null ? '' : `${s.ms} ms`, s.bytes ? bytesText(s.bytes) : ''].filter(Boolean).join(' · ')]);
  const out = [head, el('p', { className: 'sc-note', textContent: t('ls.s.meta', { user: s.user, iteration: s.iteration, t: Number(s.t).toLocaleString(document.documentElement.lang || undefined) }) })];
  if (s.fail) out.push(el('p', { className: 'sc-note over', textContent: failText(config, s.step, s.fail, s.detail) }));
  out.push(section(t('ls.s.request'), [pre(`${s.method} ${s.url}`), s.request?.headers && Object.keys(s.request.headers).length ? pre(headerText(s.request.headers)) : null, s.request?.body ? pre(s.request.body) : null].filter(Boolean)));
  if (s.hops?.length) out.push(section(t('ls.s.redirects'), [pre([...s.hops.map((h) => `${h.status}  ${h.url}`), `→ ${s.finalUrl}`].join('\n'))]));
  const r = s.response;
  if (r) {
    const body = r.binary ? el('p', { className: 'sc-note', textContent: t('ls.s.binary') }) : r.undecodable ? el('p', { className: 'sc-note', textContent: t('ls.s.undecodable') }) : r.body === null ? el('p', { className: 'sc-note', textContent: t('ls.s.notKept') }) : r.body === '' ? el('p', { className: 'sc-note', textContent: t('ls.s.noBody') }) : pre(r.body);
    out.push(section(t('ls.s.response'), [pre(headerText(r.headers)), body, el('p', { className: 'modal-note', textContent: r.truncated ? t('ls.s.truncated') : t('ls.s.masked') })]));
  } else if (s.error) out.push(el('p', { className: 'sc-note', textContent: t('ls.s.notSent') }));
  const vars = Object.entries(s.vars || {});
  if (vars.length) out.push(section(t('ls.s.vars'), [pre(vars.map(([k, v]) => `${varRef(k)} = ${v}`).join('\n'))]));
  m.body.replaceChildren(...out);
}
