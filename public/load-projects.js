/* Performa module, Load test tab: load tests saved per project (server/load-plans.js), and opening the
 * form of a saved test or of an earlier result again. The server never gets to keep passwords, tokens and
 * the like: it has ••• there, and the browser that saved the test remembers the values. */

import { t, addStrings } from './i18n.js';
import { icon, iconText } from './icons.js';
import { confirmDialog, el, openModal, toast } from './dom.js';

addStrings({
  en: {
    'lp.title': 'Saved tests',
    'lp.lead': 'Nothing saved yet. Fill in the form below and press Save: all its URLs and settings can then be opened and run again at any time, by every tester.',
    'lp.newTest': 'New test',
    'lp.newHint': 'Fill in the form below',
    'lp.unsavedHint': 'Save it to be able to run it again later',
    'lp.unsaved': 'Not saved yet',
    'lp.isSaved': 'Saved',
    'lp.dirty': 'Changes not saved',
    'lp.save': 'Save',
    'lp.saveChanges': 'Save changes',
    'lp.saveAs': 'Save as another test',
    'lp.saveTitle': 'Save this load test',
    'lp.saveResult': 'Save this test',
    'lp.requests': ({ n }) => `${n} URL${n === 1 ? '' : 's'}`,
    'lp.users': ({ n }) => `${n} user${n === 1 ? '' : 's'}`,
    'lp.neverRun': 'Not run yet',
    'lp.open': 'Open',
    'lp.isOpen': 'Open now',
    'lp.reopen': 'Open the saved version',
    'lp.showAll': ({ n }) => `Show all ${n}`,
    'lp.fewer': 'Show fewer',
    'lp.rename': 'Change name or project',
    'lp.delete': 'Delete this saved test',
    'lp.deleteAsk': 'Delete this saved test?',
    'lp.deleteText': ({ what }) => `${what} is deleted for every tester. Its results stay. This cannot be undone.`,
    'lp.deleted': 'Saved test deleted.',
    'lp.field.project': 'Project',
    'lp.field.newProject': 'Name of the new project',
    'lp.field.name': 'Name of the test',
    'lp.newProject': '+ New project',
    'lp.ph.project': 'e.g. Client website',
    'lp.ph.name': 'e.g. All main pages, 5 users',
    'lp.suggest': ({ n, users }) => `${n} URL${n === 1 ? '' : 's'}, ${users} user${users === 1 ? '' : 's'}`,
    'lp.about': ({ what }) => `Saved with it: ${what}, checks and limits`,
    'lp.notSaved': 'What is not saved?',
    'lp.notSavedText': 'Passwords, tokens and secret headers are not saved on the server: only this browser remembers them. The CSV file and what is in the Login menu are not saved either.',
    'lp.cutNote': ({ list }) => `This result only has the first part of a long request body (request ${list}). Open the saved test afterwards and complete it.`,
    'lp.saved': ({ what }) => `Saved: ${what}`,
    'lp.conflict': 'Overwrite the other version?',
    'lp.conflictText': ({ name }) => `Somebody else saved "${name}" after you opened it. Overwriting replaces their version with your form.`,
    'lp.conflictOk': 'Overwrite',
    'lp.opened': ({ what }) => `Opened: ${what}`,
    'lp.emptied': 'The form is empty.',
    'lp.back': 'Back to the previous form',
    'lp.check': 'Still to fill in',
    'lp.note.secret': ({ where }) => `${where}: a password, token or secret is shown as •••. Type it again; it was not saved on the server.`,
    'lp.note.cut': ({ list }) => `Request ${list}: this earlier result only has the first part of the body. Complete it.`,
    'lp.note.csv': ({ file }) => `Choose the CSV file ${file} again under Test data.`,
    'lp.where.step': ({ n }) => `Request ${n}`,
    'lp.where.urls': 'List of URLs',
    'lp.filter': 'Show results of',
    'lp.all': 'All projects',
    'lp.none': 'Without a project',
    'lp.noResults': 'No results here yet.',
    'err.load_plan_gone': 'This saved test is no longer on the server: another tester may have deleted it.',
    'err.load_plan_empty': 'Fill in at least one URL first.',
    'err.load_plan_too_big': ({ max }) => `This test is too big to save: at most ${max} MB.`,
    'err.load_plan_no_name': 'Fill in the project and a name.',
    'err.load_plan_exists': ({ project, name }) => `${project} already has a test called "${name}". Choose another name.`,
    'err.load_plan_too_many': ({ max }) => `At most ${max} saved tests: delete some first.`,
    'err.load_plan_conflict': ({ name }) => `Somebody else saved "${name}" in the meantime.`,
  },
  id: {
    'lp.title': 'Tes tersimpan',
    'lp.lead': 'Belum ada yang disimpan. Isi form di bawah lalu klik Simpan: semua URL dan pengaturannya bisa dibuka dan dijalankan lagi kapan saja, oleh semua tester.',
    'lp.newTest': 'Tes baru',
    'lp.newHint': 'Isi form di bawah ini',
    'lp.unsavedHint': 'Simpan supaya bisa dijalankan lagi nanti',
    'lp.unsaved': 'Belum disimpan',
    'lp.isSaved': 'Tersimpan',
    'lp.dirty': 'Perubahan belum disimpan',
    'lp.save': 'Simpan',
    'lp.saveChanges': 'Simpan perubahan',
    'lp.saveAs': 'Simpan sebagai tes lain',
    'lp.saveTitle': 'Simpan load test ini',
    'lp.saveResult': 'Simpan tes ini',
    'lp.requests': ({ n }) => `${n} URL`,
    'lp.users': ({ n }) => `${n} pengguna`,
    'lp.neverRun': 'Belum pernah dijalankan',
    'lp.open': 'Buka',
    'lp.isOpen': 'Sedang dibuka',
    'lp.reopen': 'Buka versi tersimpan',
    'lp.showAll': ({ n }) => `Tampilkan semua (${n})`,
    'lp.fewer': 'Tampilkan lebih sedikit',
    'lp.rename': 'Ubah nama atau project',
    'lp.delete': 'Hapus tes tersimpan ini',
    'lp.deleteAsk': 'Hapus tes tersimpan ini?',
    'lp.deleteText': ({ what }) => `${what} dihapus untuk semua tester. Hasil tesnya tetap ada. Tidak bisa dibatalkan.`,
    'lp.deleted': 'Tes tersimpan dihapus.',
    'lp.field.project': 'Project',
    'lp.field.newProject': 'Nama project baru',
    'lp.field.name': 'Nama tes',
    'lp.newProject': '+ Project baru',
    'lp.ph.project': 'misalnya Website klien',
    'lp.ph.name': 'misalnya Semua halaman utama, 5 pengguna',
    'lp.suggest': ({ n, users }) => `${n} URL, ${users} pengguna`,
    'lp.about': ({ what }) => `Ikut disimpan: ${what}, cek, dan batas lulus`,
    'lp.notSaved': 'Apa yang tidak ikut disimpan?',
    'lp.notSavedText': 'Password, token, dan header rahasia tidak disimpan di server: hanya browser ini yang mengingatnya. File CSV dan isi menu Login juga tidak ikut disimpan.',
    'lp.cutNote': ({ list }) => `Hasil ini hanya menyimpan bagian awal dari body yang panjang (request ${list}). Setelah disimpan, buka tesnya lalu lengkapi.`,
    'lp.saved': ({ what }) => `Tersimpan: ${what}`,
    'lp.conflict': 'Timpa versi yang lain?',
    'lp.conflictText': ({ name }) => `“${name}” sudah disimpan orang lain setelah Anda membukanya. Bila ditimpa, versi mereka diganti dengan isi form Anda.`,
    'lp.conflictOk': 'Timpa',
    'lp.opened': ({ what }) => `Dibuka: ${what}`,
    'lp.emptied': 'Form sudah dikosongkan.',
    'lp.back': 'Kembali ke isi form sebelumnya',
    'lp.check': 'Masih perlu diisi',
    'lp.note.secret': ({ where }) => `${where}: password, token, atau data rahasia tampil sebagai •••. Ketik ulang, karena tidak disimpan di server.`,
    'lp.note.cut': ({ list }) => `Request ${list}: hasil lama ini hanya menyimpan bagian awal body-nya. Lengkapi dulu.`,
    'lp.note.csv': ({ file }) => `Pilih lagi file CSV ${file} di Data uji.`,
    'lp.where.step': ({ n }) => `Request ${n}`,
    'lp.where.urls': 'Daftar URL',
    'lp.filter': 'Tampilkan hasil',
    'lp.all': 'Semua project',
    'lp.none': 'Tanpa project',
    'lp.noResults': 'Belum ada hasil di sini.',
    'err.load_plan_gone': 'Tes tersimpan ini sudah tidak ada di server: mungkin dihapus tester lain.',
    'err.load_plan_empty': 'Isi minimal satu URL dulu.',
    'err.load_plan_too_big': ({ max }) => `Tes ini terlalu besar untuk disimpan: paling besar ${max} MB.`,
    'err.load_plan_no_name': 'Isi project dan nama tesnya.',
    'err.load_plan_exists': ({ project, name }) => `${project} sudah punya tes bernama “${name}”. Pakai nama lain.`,
    'err.load_plan_too_many': ({ max }) => `Paling banyak ${max} tes tersimpan: hapus sebagian dulu.`,
    'err.load_plan_conflict': ({ name }) => `“${name}” sudah disimpan orang lain sementara ini.`,
  },
});

const MASK = '•••';
export const planTitle = (p) => `${p.project} / ${p.name}`;

/* ---------- The form as it is sent, and compared ---------- */

const NUMBERS = ['users', 'rampSec', 'loops', 'durationSec', 'pauseSec', 'passSec', 'passErrorPct'];
const num = (v) => (String(v ?? '').trim() === '' || !Number.isFinite(Number(v)) ? null : Number(v));
const text = (v) => String(v ?? '');

/** The form without what only matters on screen (which request is open, on which tab). */
export function plainForm(form) {
  const sc = form.scenario;
  return {
    v: 2,
    kind: form.kind,
    infinite: !!form.infinite,
    ...Object.fromEntries(NUMBERS.map((k) => [k, num(form[k])])),
    urls: text(form.urls),
    sitemap: text(form.sitemap),
    scenario: {
      onError: sc.onError,
      dataMode: sc.dataMode,
      dataName: sc.dataName,
      steps: sc.steps.map((s) => ({
        name: text(s.name),
        method: s.method,
        url: text(s.url),
        once: !!s.once,
        follow: !!s.follow,
        params: s.params.map((p) => ({ name: text(p.name), value: text(p.value) })),
        headers: text(s.headers),
        body: text(s.body),
        extract: s.extract.map((x) => ({ name: text(x.name), from: x.from, expr: text(x.expr), pick: x.pick || 'first', fallback: text(x.fallback) })),
        assert: s.assert.map((x) => ({ type: x.type, value: text(x.value) })),
      })),
    },
  };
}

/** A short print of the form, to see whether it changed since it was saved (FNV-1a, two of them). */
export function formPrint(form) {
  const s = JSON.stringify(plainForm(form));
  let a = 0x811c9dc5;
  let b = 0x1000193;
  for (let i = 0; i < s.length; i++) {
    a = Math.imul(a ^ s.charCodeAt(i), 0x01000193);
    b = Math.imul(b ^ s.charCodeAt(i), 0x5bd1e995);
  }
  return `${(a >>> 0).toString(36)}${(b >>> 0).toString(36)}${s.length.toString(36)}`;
}

/* ---------- Secrets: ••• on the server, the value only in this browser ---------- */

const SECRETS_KEY = 'wqa:load:secrets';
const SECRETS_MAX = 100; // saved tests and results remembered

/** Every text in `kept` with ••• in it: [path, text]. */
export function maskedParts(kept, path = []) {
  if (typeof kept === 'string') return kept.includes(MASK) ? [[path, kept]] : [];
  if (!kept || typeof kept !== 'object') return [];
  return Object.entries(kept).flatMap(([k, v]) => maskedParts(v, [...path, k]));
}
const at = (x, path) => path.reduce((o, k) => o?.[k], x);

/** The values behind the ••• of `kept`, taken from the form it was made of (or known from `before`). */
export function secretsOf(raw, kept, before = []) {
  return maskedParts(kept).flatMap(([path, masked]) => {
    const value = at(raw, path);
    if (typeof value === 'string' && value !== masked) return [{ path, masked, value }];
    return before.filter((s) => s.masked === masked && s.path.join('.') === path.join('.'));
  });
}

/** `kept` with its secrets filled in again, as far as they are known. */
export function withSecrets(kept, secrets = []) {
  const form = structuredClone(kept);
  for (const { path, masked, value } of secrets) if (at(form, path) === masked) at(form, path.slice(0, -1))[path.at(-1)] = value;
  return form;
}

function readSecrets() {
  try {
    return JSON.parse(localStorage.getItem(SECRETS_KEY) || '{}') || {};
  } catch {
    return {};
  }
}
function writeSecrets(all) {
  const newest = Object.entries(all).sort((a, b) => b[1].at - a[1].at).slice(0, SECRETS_MAX);
  try {
    localStorage.setItem(SECRETS_KEY, JSON.stringify(Object.fromEntries(newest)));
  } catch {
    /* the browser has no room: the tester types them again */
  }
}

/** After saving or starting: remember what the server left out. `key` is the id of the saved test or result. */
export function rememberSecrets(key, raw, kept) {
  const all = readSecrets();
  const items = secretsOf(raw, kept, all[key]?.items);
  if (items.length) all[key] = { at: Date.now(), items };
  else delete all[key];
  writeSecrets(all);
}
export const fillSecrets = (key, kept) => withSecrets(kept, readSecrets()[key]?.items);
export function forgetSecrets(key) {
  const all = readSecrets();
  if (!all[key]) return;
  delete all[key];
  writeSecrets(all);
}

/** Where ••• is still in the form, in words: "Request 2". Only the part of the form that is used. */
export function openSecrets(form) {
  if (form.kind === 'list') return form.urls.includes(MASK) ? [{ step: null, where: t('lp.where.urls') }] : [];
  return form.scenario.steps.flatMap((s, i) => (maskedParts({ url: s.url, headers: s.headers, body: s.body, params: s.params, extract: s.extract }).length ? [{ step: i, where: t('lp.where.step', { n: i + 1 }) }] : []));
}

/* ---------- Dialog: name and project ---------- */

/** Ask for the name and the project. `about`: what is saved, in short; `notes`: what to know about it.
 * `onSave({ project, name })` saves it; when that fails, the dialog stays open with the reason. */
export function askPlanName({ title, value = {}, projects, about = '', notes = [], secrets = false, onSave }) {
  const m = openModal({ title, className: 'confirm-modal lp-modal' });
  const input = (key, value) => el('input', { type: 'text', className: 'sc-input', value: value || '', placeholder: t(`lp.ph.${key}`), maxLength: 100, autocomplete: 'off', required: true });
  const name = input('name', value.name);

  // The projects there are, to pick from; the last choice is a new one, with its name below it.
  const known = projects.includes(value.project);
  const project = input('project', known ? '' : value.project);
  let picked = known ? value.project : null;
  const showNew = () => {
    project.hidden = picked !== null;
    project.disabled = picked !== null;
  };
  const choice = (key, label) => {
    const radio = el('input', { type: 'radio', name: 'lp-project', checked: picked === key });
    radio.addEventListener('change', () => {
      picked = key;
      showNew();
      if (key === null) project.focus();
    });
    return el('label', { className: 'lp-pick' }, [radio, el('span', { textContent: label })]);
  };
  showNew();
  const projectField = projects.length
    ? el('fieldset', { className: 'lt-field lp-picks' }, [el('legend', { textContent: t('lp.field.project') }), el('div', {}, [...projects.map((p) => choice(p, p)), choice(null, t('lp.newProject'))]), project])
    : el('label', { className: 'lt-field' }, [el('span', { textContent: t('lp.field.project') }), project]);
  if (projects.length) project.setAttribute('aria-label', t('lp.field.newProject'));

  const wrong = el('p', { className: 'sc-note over', role: 'alert', hidden: true });
  const ok = el('button', { type: 'submit', className: 'btn primary', textContent: t('lp.save') });
  const save = async (e) => {
    e.preventDefault();
    ok.disabled = true;
    try {
      await onSave({ project: picked ?? project.value.trim(), name: name.value.trim() });
      m.close();
    } catch (err) {
      wrong.textContent = err.message;
      wrong.hidden = false;
      ok.disabled = false;
    }
  };
  m.body.append(
    el('form', { className: 'lp-form', onsubmit: save }, [
      about ? el('p', { className: 'lp-about' }, iconText('check', t('lp.about', { what: about }))) : '',
      el('label', { className: 'lt-field' }, [el('span', { textContent: t('lp.field.name') }), name]),
      projectField,
      ...notes.map((n) => el('p', { className: 'sc-note', textContent: n })),
      secrets ? el('details', { className: 'lp-not' }, [el('summary', { textContent: t('lp.notSaved') }), el('p', { className: 'sc-note', textContent: t('lp.notSavedText') })]) : '',
      wrong,
      el('div', { className: 'confirm-actions' }, [el('button', { type: 'button', className: 'btn', textContent: t('confirm.cancel'), onclick: m.close }), ok]),
    ]),
  );
  name.focus();
  name.select();
}

export const askOverwritePlan = (name) => confirmDialog({ title: t('lp.conflict'), text: t('lp.conflictText', { name }), ok: t('lp.conflictOk') });

/* ---------- The saved tests, and the bar above the form ---------- */

const few = () => (matchMedia('(max-width: 720px)').matches ? 3 : 6); // tests shown until the tester asks for all
let shownProject = ''; // '' = all projects
let showAll = false;

/**
 * `library`: every saved test as a tile, to open it in the form. `bar`: which test the form holds, whether it
 * is saved, and the button to save it.
 * `get()` → { plans, current (the saved test in the form, or null), dirty, blank (nothing filled in), draft (a
 * name for what is not saved yet) }; `lastRun(plan)` → { time, level, text } or null; `length(plan)` → "2 loops".
 */
export function formLibrary({ get, lastRun, length, importButton, onOpen, onRename, onDelete, onSave, onSaveAs, onNew }) {
  const button = (label, onclick, kind = '', ico = null) => el('button', { type: 'button', className: `btn ${kind}${ico ? ' has-ico' : ''}`, onclick }, ico ? iconText(ico, label) : label);

  /* The bar */
  const project = el('small');
  const name = el('strong');
  const state = el('span', { className: 'lp-state', role: 'status' });
  const copy = button(t('lp.saveAs'), onSaveAs, 'ghost');
  const save = button(t('lp.save'), () => (get().current ? onSave() : onSaveAs()), 'primary');
  const bar = el('section', { className: 'lp-bar' }, [el('span', { className: 'lp-bar-ico' }, icon('edit')), el('div', { className: 'lp-bar-name' }, [project, name]), state, el('div', { className: 'lp-bar-buttons' }, [copy, save])]);
  let shownBar = '';
  /** After every key typed in the form: cheap when nothing about it changed. */
  function update() {
    const { plans, current, dirty, blank, draft } = get();
    const now = JSON.stringify([!plans, current?.project, current?.name, dirty, blank, draft]);
    if (now === shownBar) return;
    shownBar = now;
    bar.hidden = !plans; // a server from before this existed
    project.textContent = current ? current.project : t(blank ? 'lp.newHint' : 'lp.unsavedHint');
    name.textContent = current?.name || draft || t('lp.newTest');
    const saved = current && !dirty;
    state.hidden = !current && blank;
    state.className = `lp-state ${saved ? 'pass' : 'warn'}`;
    state.replaceChildren(...(saved ? iconText('check', t('lp.isSaved')) : [t(current ? 'lp.dirty' : 'lp.unsaved')]));
    copy.hidden = !current || blank;
    save.hidden = saved || blank;
    save.textContent = t(current ? 'lp.saveChanges' : 'lp.save');
    fillTiles();
  }

  /* The tiles */
  const count = el('small');
  const empty = el('p', { className: 'sc-note', textContent: t('lp.lead') });
  const filter = el('div', { className: 'lp-filter', role: 'group', ariaLabel: t('lp.field.project') });
  const tiles = el('div', { className: 'lp-tiles' });
  const more = button('', () => ((showAll = !showAll), fillTiles(true)), 'small ghost lp-more');
  const library = el('section', { className: 'sc-card lp-card' }, [
    el('div', { className: 'lt-head' }, [el('h3', { className: 'has-ico' }, iconText('folder', t('lp.title'))), count, el('div', { className: 'lp-head-buttons' }, [importButton, button(t('lp.newTest'), onNew, 'small', 'plus')])]),
    empty,
    filter,
    tiles,
    more,
  ]);

  const tile = (p, current, dirty) => {
    const run = lastRun(p);
    const on = p.id === current?.id;
    const fact = (ico, text) => el('span', {}, iconText(ico, text));
    const open = el('button', { type: 'button', className: 'lp-open', title: p.first, onclick: () => onOpen(p) }, [
      el('small', { className: 'lp-project', textContent: p.project }),
      el('strong', { textContent: p.name }),
      el('span', { className: 'lp-facts' }, [fact('list', t('lp.requests', { n: p.requests })), fact('users', t('lp.users', { n: p.users ?? '?' })), length(p) ? fact(p.loops ? 'repeat' : 'clock', length(p)) : '']),
      el('span', { className: 'lp-foot' }, [
        el('span', { className: 'lp-last' }, run ? [run.text ? el('span', { className: `bchk-chip ${run.level}`, textContent: run.text }) : '', el('span', { textContent: run.time })] : t('lp.neverRun')),
        el('span', { className: 'lp-go' }, on ? t(dirty ? 'lp.reopen' : 'lp.isOpen') : [t('lp.open'), icon('next')]),
      ]),
    ]);
    if (on) open.setAttribute('aria-current', 'true');
    const act = (ico, label, onclick) => {
      const b = el('button', { type: 'button', className: `icon-btn sm${ico === 'trash' ? ' sc-hist-del' : ''}`, title: label, onclick }, icon(ico));
      b.setAttribute('aria-label', `${label}: ${p.name}`);
      return b;
    };
    const ask = async () => {
      if (!(await confirmDialog({ title: t('lp.deleteAsk'), text: t('lp.deleteText', { what: planTitle(p) }), ok: t('hist.delete') }))) return;
      try {
        await onDelete(p);
        toast(t('lp.deleted'), 'info');
      } catch (err) {
        toast(err.message);
      }
    };
    return el('div', { className: `lp-tile${on ? ' on' : ''}` }, [open, el('div', { className: 'lp-tools' }, [act('edit', t('lp.rename'), () => onRename(p)), act('trash', t('lp.delete'), ask)])]);
  };

  let shownTiles = '';
  function fillTiles(again = false) {
    const { plans, current, dirty } = get();
    const all = plans || [];
    const projects = [...new Set(all.map((p) => p.project))];
    if (!projects.includes(shownProject)) shownProject = '';
    const now = JSON.stringify([all, !plans, current?.id, dirty, all.map(lastRun)]);
    if (!again && now === shownTiles) return;
    shownTiles = now;
    const mine = shownProject ? all.filter((p) => p.project === shownProject) : all;
    count.textContent = all.length ? String(all.length) : '';
    empty.hidden = !plans || all.length > 0;
    filter.hidden = projects.length < 2;
    filter.replaceChildren(
      ...['', ...projects].map((p) => {
        const b = el('button', { type: 'button', onclick: () => ((shownProject = p), fillTiles(true), filter.querySelector('[aria-pressed="true"]')?.focus()) }, [p || t('lp.all'), el('small', { textContent: (p ? all.filter((x) => x.project === p) : all).length })]);
        b.setAttribute('aria-pressed', String(p === shownProject));
        return b;
      }),
    );
    tiles.hidden = !mine.length;
    // The first few, and always the one in the form.
    const first = mine.slice(0, few());
    const open = mine.find((p) => p.id === current?.id);
    if (open && !first.includes(open)) first.splice(-1, 1, open);
    tiles.replaceChildren(...(showAll ? mine : first).map((p) => tile(p, current, dirty)));
    more.hidden = mine.length <= few();
    more.textContent = t(showAll ? 'lp.fewer' : 'lp.showAll', { n: mine.length });
  }
  const fill = () => (update(), fillTiles());
  fill();
  return { library, bar, update, fill };
}
