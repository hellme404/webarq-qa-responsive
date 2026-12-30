/* Mobile App module, "Test an APK": upload an app, pick virtual phones it can run on, and let the
 * server install it and try it out on each of them (server/apptest.js). No real phone needed. */

import { t } from './i18n.js';
import { el, toast, openModal, confirmDialog, historyList, download } from './dom.js';
import { icon, iconText } from './icons.js';
import { askSecrets } from './mobile-tests.js';

let m = null; // given by mobile.js: { api, errorText, redraw(), visible(), open(serial), upload(), tests() }
let lab = null; // GET /api/mobile/lab
let history = { tests: [], history: null };
let result = null; // the test shown
let timer = null;
let upload = null; // { name, pct }
const OPEN_KEY = 'wqa:mobile:opening';
let opening = sessionStorage.getItem(OPEN_KEY); // name of the virtual phone to open by hand as soon as it is ready
const setOpening = (name) => ((opening = name), name ? sessionStorage.setItem(OPEN_KEY, name) : sessionStorage.removeItem(OPEN_KEY));
const FOLLOW_KEY = 'wqa:mobile:follow';
let follow = JSON.parse(sessionStorage.getItem(FOLLOW_KEY) || 'null'); // { id, seen }: the test started here, whose phones are shown by themselves
const setFollow = (v) => ((follow = v), v ? sessionStorage.setItem(FOLLOW_KEY, JSON.stringify(v)) : sessionStorage.removeItem(FOLLOW_KEY));

const PICK_KEY = 'wqa:mobile:lab';
const CHECKS = ['dark', 'font', 'landscape', 'offline', 'explore'];
const CHECK_ICON = { dark: 'moon', font: 'text', landscape: 'landscape', offline: 'offline', explore: 'crawl' };
const CAN = { touch: 'touch', evidence: 'camera', conditions: 'sliders', perf: 'gauge', record: 'record' };
const pick = { apk: null, models: ['pixel-8'], apis: ['34'], checks: [...CHECKS], test: '', fast: false, ...JSON.parse(localStorage.getItem(PICK_KEY) || '{}') };
delete pick.phones; // from when every phone had a box for every version
const keep = () => localStorage.setItem(PICK_KEY, JSON.stringify(pick));

export const initLab = (o) => (m = o);
export const labApks = () => lab?.apks || [];
export const labBadge = () => {
  if (result?.status !== 'running') return null;
  return `${result.phones.filter((p) => p.state === 'done').length}/${result.phones.length}`;
};

export const when = (ms) => new Date(ms).toLocaleString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nf = (v, digits = 0) => v.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: digits });
const sizeText = (b) => (b >= 1e9 ? `${nf(b / 1e9, 1)} GB` : `${nf(Math.max(0.1, b / 1e6), b < 1e7 ? 1 : 0)} MB`);
const btn = (label, onclick, cls = '', ico = '') => el('button', { type: 'button', className: `btn ${cls}${ico ? ' has-ico' : ''}`, onclick }, ico ? iconText(ico, label) : [label]);
const lead = (text) => el('p', { className: 'sc-note', textContent: text });
const card = (title, children, cls = '', ico = '') => el('div', { className: `sc-card ${cls}` }, [ico ? el('h3', { className: 'has-ico' }, iconText(ico, title)) : el('h3', { textContent: title }), ...children]);
const tile = (name) => el('span', { className: 'mb-tile' }, [icon(name)]);
const sub = (name, text) => el('h4', { className: 'mb-sub has-ico' }, iconText(name, text));
const fail = (err) => toast(err.message);
const modelName = (x) => (x.small ? t('mb.lab.small') : x.name);

/* ---------------- Keeping up with the server ---------------- */

let drawn = '';
export async function refreshLab({ all = false } = {}) {
  clearTimeout(timer);
  if (!m.visible()) return;
  try {
    const first = !lab;
    const [next, past] = await Promise.all([m.api('/mobile/lab'), first || all ? m.api('/mobile/apptests') : null]);
    lab = next;
    if (past) history = past;
    if (lab.running && result?.id !== lab.running && (first || result?.status !== 'running')) result = await m.api(`/mobile/apptest/${lab.running}`);
    else if (result?.status === 'running') {
      result = await m.api(`/mobile/apptest/${result.id}`);
      if (result.status !== 'running') {
        toast(t(`mb.lab.toast.${result.status === 'cancelled' ? 'cancelled' : result.verdict || 'bad'}`, { name: result.apk.name }), result.verdict === 'ok' ? 'info' : 'error');
        history = await m.api('/mobile/apptests');
      }
    }
    openWhenReady();
    openTested();
    // A phone that is starting shows for how long: drawn every time.
    const now = JSON.stringify([lab, result, history, lab.phones.some((p) => p.state === 'starting') && Date.now()]);
    if (now !== drawn) {
      drawn = now;
      m.redraw();
    }
  } catch (err) {
    if (!lab) toast(err.message);
  }
  const busy = lab && (lab.jobs.some((j) => j.state !== 'error') || lab.running || lab.phones.some((p) => p.state !== 'ready'));
  clearTimeout(timer);
  timer = setTimeout(refreshLab, busy ? 2000 : 8000);
}
/** The result of one APK test, for the next time the page is drawn. */
export const showAppTest = async (id) => void (result = await m.api(`/mobile/apptest/${id}`));
export const pauseLab = () => clearTimeout(timer);

/** The phone of the test started on this page: shown as soon as it is tested, each phone once. */
function openTested() {
  if (!follow || result?.id !== follow.id) return;
  if (result.status !== 'running') return void setFollow(null);
  const i = result.phones.findIndex((p) => p.state === 'testing');
  if (i < 0 || i <= follow.seen || !result.phones[i].serial) return;
  setFollow({ ...follow, seen: i });
  m.open(result.phones[i].serial);
}
/** The tester closed the screen: it stays closed for the rest of this test. */
export const unfollow = () => setFollow(null);
/** Beside the screen of a phone that is being tested: how far the test is. */
export const testedPanel = () => (result ? [resultCard({ watching: true })] : [el('div', { className: 'sc-card' }, [lead(t('mb.loading'))])]);

function openWhenReady() {
  if (!opening) return;
  const p = lab.phones.find((x) => x.name === opening);
  if (p?.state === 'ready') {
    setOpening(null);
    m.open(p.serial);
  } else if (!p) {
    setOpening(null);
    toast(t('mb.lab.noStart'));
  }
}

/** Somebody wants to use a phone that is still starting: show how far it is and open it when it is ready. False: it is not starting. */
export async function openLater(serial) {
  lab = await m.api('/mobile/lab');
  const p = lab.phones.find((x) => x.serial === serial && x.state === 'starting');
  if (!p) return false;
  setOpening(p.name);
  return true;
}

/** The same phone with the same app, from the start: its screen was lost. */
export async function startAgain(serial) {
  lab = await m.api('/mobile/lab');
  const p = lab.phones.find((x) => x.serial === serial);
  if (!p) return;
  const apk = lab.apks.some((x) => x.id === pick.apk) ? pick.apk : null;
  setOpening((await m.api('/mobile/virtual', { body: { model: p.model, api: p.api, fast: p.fast, again: true, apk } })).name);
  m.redraw();
}

/**
 * Start a phone by hand. When there is no room for it, the phone that is on the longest makes place.
 * The server refuses to turn off a phone that a tester on another computer or an automatic test is using.
 */
async function startByHand(body) {
  const start = () => m.api('/mobile/virtual', { body });
  try {
    return await start();
  } catch (err) {
    if (err.code !== 'mb_virtual_full') throw err;
    lab = await m.api('/mobile/lab');
    const old = lab.phones.filter((p) => p.model !== body.model || p.api !== body.api).sort((a, b) => a.at - b.at)[0];
    if (!old) throw err;
    toast(t('mb.lab.makeRoom', { phone: `${old.title} · Android ${old.android}` }), 'info');
    await m.api(`/mobile/virtual/${encodeURIComponent(old.name)}?take=1`, { method: 'DELETE' });
    return start();
  }
}

/** Run something on a click, then look at the server again. */
const act = (label, fn, cls, props = {}) =>
  Object.assign(
    btn(
      label,
      async (e) => {
        const b = e.currentTarget;
        b.disabled = true;
        try {
          await fn();
        } catch (err) {
          fail(err);
        }
        b.disabled = !!props.disabled;
        refreshLab({ all: true });
      },
      cls,
      props.ico,
    ),
    props,
  );

/* ---------------- The page ---------------- */

/** @returns {Node[]} */
export function labPanel() {
  if (!lab) return [el('div', { className: 'sc-card' }, [lead(t('mb.loading'))])];
  return [
    opening && openingCard(),
    lab.phones.length > 0 && runningCard(),
    result && resultCard(),
    apkCard(),
    phonesCard(),
    runCard(),
    historyCard(),
  ].filter(Boolean);
}

/** A phone to use by hand is starting. */
function openingCard() {
  const p = lab.phones.find((x) => x.name === opening);
  return card(
    t(p?.app ? 'mb.lab.openingTitle' : 'mb.lab.openingPhone', { app: p?.app || '', phone: p ? `${p.title} · Android ${p.android}` : '' }),
    [
      ...(p?.boot ? bootProgress(p) : [el('p', { className: 'mb-booting' }, [el('i', { className: 'spinner', ariaHidden: 'true' }), el('span', { textContent: t('mb.loading') })])]),
      lead(t(p?.app ? 'mb.lab.openingLead' : 'mb.lab.openingLeadPhone')),
    ],
  );
}

const BOOT_STEPS = ['power', 'android', 'apps', 'calm'];
/** How long still, as far as the start before this one tells. */
const bootLeft = (b) => (b.late ? t('mb.boot.late') : b.leftMs < 5000 ? t('mb.boot.soon') : t(b.first ? 'mb.boot.leftFirst' : 'mb.boot.left', { t: clock(b.leftMs) }));
function bootBar(p) {
  const fill = el('span', { className: 'batch-bar-fill' });
  fill.style.width = `${p.boot.pct}%`;
  const bar = el('div', { className: 'batch-bar mb-boot-bar', role: 'progressbar' }, [fill]);
  for (const [k, v] of Object.entries({ valuemin: 0, valuemax: 100, valuenow: p.boot.pct, label: t('mb.boot.label', { phone: p.title }) })) bar.setAttribute(`aria-${k}`, v);
  return bar;
}

/** How far a phone is with starting: what the server sees happen, step by step. */
function bootProgress(p) {
  const now = BOOT_STEPS.indexOf(p.boot.step);
  return [
    el('div', { className: 'mb-boot-top' }, [el('strong', { textContent: `${p.boot.pct}%` }), el('span', { textContent: bootLeft(p.boot) }), el('small', { textContent: t('mb.boot.since', { t: clock(p.boot.ms) }) })]),
    bootBar(p),
    el(
      'ol',
      { className: 'mb-boot-steps' },
      BOOT_STEPS.map((id, i) => {
        const li = el('li', { className: i < now ? 'done' : i === now ? 'now' : '' }, [el('i', { ariaHidden: 'true', className: i === now ? 'spinner' : '', textContent: i < now ? '✓' : '' }), el('span', { textContent: t(`mb.boot.${id}`) })]);
        if (i === now) li.setAttribute('aria-current', 'step');
        return li;
      }),
    ),
  ];
}

/* ---- 1. The app ---- */

function apkCard() {
  if (!lab.apks.some((a) => a.id === pick.apk)) pick.apk = lab.apks[0]?.id || null;
  const rows = lab.apks.map((a) => {
    const radio = el('input', { type: 'radio', name: 'mb-apk', checked: a.id === pick.apk, onchange: () => ((pick.apk = a.id), keep(), m.redraw()) });
    const about = [a.versionName && `v${a.versionName}`, t('mb.lab.from', { v: androidOf(a.minSdk) }), a.abis.length ? a.abis.join(', ') : t('mb.lab.allCpu'), sizeText(a.size), when(a.at)].filter(Boolean).join(' · ');
    return el('div', { className: 'mb-row' }, [
      el('label', { className: 'mb-apk' }, [radio, tile('android'), el('span', { className: 'mb-row-main' }, [el('strong', { textContent: a.name }), el('small', { textContent: a.pkg }), el('small', { textContent: about }), a.split && el('small', { className: 'mb-warn', textContent: t('mb.lab.split') })])]),
      act(
        t('mb.test.delete'),
        async () => {
          if (await confirmDialog({ title: t('mb.lab.deleteApk'), text: t('mb.lab.deleteApkAsk', { name: a.name }), ok: t('mb.test.delete') })) await m.api(`/mobile/apks/${a.id}`, { method: 'DELETE' });
        },
        'small danger',
        { disabled: lab.running && result?.apk.id === a.id, ico: 'trash' },
      ),
    ]);
  });
  const box = m.dropBox({ upload, label: t('mb.install.pick'), onFile: send });
  return card(t('mb.lab.step1'), [lead(t('mb.lab.apkLead')), ...rows, el('div', { className: 'mb-gap' }, [box])], '', 'apk');
}

/** Android's number for an API level, as far as the list of versions knows it. */
const androidOf = (api) => lab.images.find((x) => Number(x.api) === api)?.name || (api < 24 ? { 23: '6.0', 22: '5.1', 21: '5.0' }[api] || `API ${api}` : `API ${api}`);

function send(file) {
  upload = { name: file.name, pct: 0 };
  m.redraw();
  m.upload({
    url: `/api/mobile/apks?name=${encodeURIComponent(file.name)}`,
    file,
    progress: (pct) => {
      upload = { name: file.name, pct };
      m.redraw();
    },
    done: (err, apk) => {
      upload = null;
      if (err) fail(err);
      else {
        pick.apk = apk.id;
        keep();
        toast(t('mb.lab.uploaded', { name: file.name }), 'info');
      }
      m.redraw();
      refreshLab();
    },
  });
}

/* ---- 2. The phones ---- */

const apkNow = () => lab.apks.find((a) => a.id === pick.apk) || null;
/** Android versions that are here and can run this app. */
const usable = () => lab.images.filter((x) => x.installed && !apkNow()?.fit[x.api]);
/** The phones to use: every picked model with every picked Android version. */
function chosen() {
  const apis = usable().filter((x) => pick.apis.includes(x.api));
  return lab.models.filter((p) => pick.models.includes(p.id)).flatMap((p) => apis.map((x) => ({ model: p.id, api: x.api })));
}

let manage = false; // the list to download and delete versions is open

/** The outline of a phone, all on the same scale, so the sizes can be compared. */
function outline(p) {
  const perInch = (p.inch * 10) / Math.hypot(p.w, p.h);
  const o = el('i', { className: 'mb-outline', ariaHidden: 'true' });
  o.style.width = `${Math.round(p.w * perInch)}px`;
  o.style.height = `${Math.round(p.h * perInch)}px`;
  return o;
}

function phonesCard() {
  if (lab.error) return card(t('mb.lab.step2'), [el('p', { className: 'mb-warn', textContent: m.errorText(lab.error) })], '', 'both');
  const apk = apkNow();
  const missing = lab.tools.filter((x) => !x.installed);
  const choice = (key, value, children, cls, title = '') => {
    const box = el('input', {
      type: 'checkbox',
      checked: pick[key].includes(value),
      onchange: () => {
        pick[key] = box.checked ? [...pick[key], value] : pick[key].filter((v) => v !== value);
        keep();
        m.redraw();
      },
    });
    return el('label', { className: `mb-choice ${cls}`, title }, [box, ...children]);
  };
  const models = lab.models.map((p) =>
    choice('models', p.id, [el('span', { className: 'mb-stage' }, [outline(p)]), el('strong', { textContent: modelName(p) }), el('small', { textContent: t(p.tablet ? 'mb.lab.tabletSize' : p.small ? 'mb.lab.smallSize' : 'mb.lab.phoneSize', { inch: nf(p.inch, 1) }) })], 'mb-model', t('mb.lab.pixels', { w: p.w, h: p.h })),
  );
  const ready = usable();
  const versions = ready.map((x) => choice('apis', x.api, [icon('android'), el('span', { textContent: `Android ${x.name}` })], 'mb-version'));
  // Versions that cannot run this app: one line per reason.
  const unfit = new Map();
  for (const x of lab.images) if (apk?.fit[x.api]) unfit.set(m.errorText(apk.fit[x.api]), [...(unfit.get(m.errorText(apk.fit[x.api])) || []), x.name]);
  const row = (x) => {
    const job = lab.jobs.find((j) => j.id === x.id);
    const loading = job && job.state !== 'error';
    return el('div', { className: 'mb-row' }, [
      el('div', { className: 'mb-row-main' }, [el('strong', { textContent: `Android ${x.name}` }), loading ? jobLine(job) : el('small', { className: job ? 'mb-fail' : '', textContent: job ? m.errorText(job.error) : x.installed ? t('mb.lab.here', { size: sizeText(x.size) }) : t('mb.lab.notHere') })]),
      loading
        ? act(t('confirm.cancel'), () => m.api(`/mobile/sdk?id=${encodeURIComponent(x.id)}`, { method: 'DELETE' }), 'small')
        : x.installed
          ? act(t('mb.test.delete'), () => drop(x), 'small', { title: t('mb.lab.dropTitle'), disabled: !!lab.running, ico: 'trash' })
          : btn(t('mb.lab.get', { size: sizeText(x.size) }), () => get(x, missing), 'small', 'download'),
    ]);
  };
  const tools = lab.jobs.filter((j) => lab.tools.some((x) => x.id === j.id));
  const loading = lab.jobs.some((j) => j.state !== 'error');
  const listed = lab.images.filter((x) => x.installed || !apk?.fit[x.api]);
  const more = el('details', { className: 'mb-more mb-manage', open: manage || loading || !ready.length }, [
    el('summary', { textContent: t('mb.lab.manage', { n: listed.filter((x) => !x.installed).length }) }),
    ...listed.map(row),
  ]);
  more.addEventListener('toggle', () => (manage = more.open));
  const n = chosen().length;
  return card(t('mb.lab.step2'), [
    lead(t(apk ? 'mb.lab.phonesLead' : 'mb.lab.phonesNoApk')),
    ...tools.map((j) => el('div', { className: 'mb-gap' }, [j.state === 'error' ? el('p', { className: 'mb-fail', textContent: `${j.id}: ${m.errorText(j.error)}` }) : jobLine(j, j.id)])),
    lab.accel && !lab.accel.ok && el('p', { className: 'mb-fail', textContent: t('err.mb_no_accel', { message: lab.accel.message }) }),
    sub('mobile', t('mb.lab.model')),
    el('div', { className: 'mb-models', role: 'group', ariaLabel: t('mb.lab.model') }, models),
    sub('android', t('mb.lab.version')),
    versions.length ? el('div', { className: 'mb-versions', role: 'group', ariaLabel: t('mb.lab.version') }, versions) : lead(t('mb.lab.noVersion')),
    ...[...unfit].map(([why, names]) => el('p', { className: 'sc-hist-note', textContent: t('mb.lab.unfit', { names: names.join(', '), why }) })),
    n > 1 && el('p', { className: 'mb-total', textContent: t('mb.lab.total', { n, models: n / ready.filter((x) => pick.apis.includes(x.api)).length, versions: ready.filter((x) => pick.apis.includes(x.api)).length }) }),
    more,
    el('p', { className: 'sc-hist-note', textContent: t('mb.lab.phonesNote') }),
  ], '', 'both');
}

function jobLine(j, name = '') {
  const pct = Math.floor((j.done / j.total) * 100);
  const text = j.state === 'download' ? t('mb.lab.downloading', { done: sizeText(j.done), total: sizeText(j.total) }) : t(`mb.lab.job.${j.state}`);
  return el('div', { className: 'mb-job' }, [el('progress', { max: 100, value: pct }), el('span', { textContent: [name, text].filter(Boolean).join(': ') })]);
}

/** Download an Android version (and the emulator, the first time) after its licence was accepted. */
async function get(x, missing) {
  const list = [...missing, x];
  const licences = [...new Set(list.map((p) => p.licence))];
  let texts;
  try {
    texts = await Promise.all(licences.map((id) => m.api(`/mobile/sdk/licence/${encodeURIComponent(id)}`)));
  } catch (err) {
    return fail(err);
  }
  const box = openModal({ title: t('mb.lab.getTitle', { v: x.name }), className: 'mb-licence' });
  const go = btn(
    t('mb.lab.accept'),
    async () => {
      go.disabled = true;
      try {
        await m.api('/mobile/sdk', { body: { ids: list.map((p) => p.id), licences } });
        box.close();
      } catch (err) {
        go.disabled = false;
        fail(err);
      }
      refreshLab();
    },
    'primary',
  );
  return box.body.append(
    el('p', { className: 'confirm-text', textContent: t('mb.lab.getLead', { size: sizeText(list.reduce((n, p) => n + p.size, 0)) }) }),
    ...texts.map((l) => el('pre', { className: 'lt-pre', tabIndex: 0, textContent: l.text })),
    el('div', { className: 'confirm-actions' }, [btn(t('confirm.cancel'), () => box.close()), go]),
  );
}

async function drop(x) {
  if (await confirmDialog({ title: t('mb.lab.dropTitle'), text: t('mb.lab.dropAsk', { v: x.name, size: sizeText(x.size) }), ok: t('mb.test.delete') })) await m.api(`/mobile/sdk/android/${x.api}`, { method: 'DELETE' });
}

/* ---- 3. What to do ---- */

function runCard() {
  const phones = chosen();
  const apk = apkNow();
  const tests = m.tests().filter((x) => !apk || !x.pkg || x.pkg === apk.pkg);
  if (!tests.some((x) => x.id === pick.test)) pick.test = '';
  const boxes = CHECKS.map((c) => {
    const box = el('input', { type: 'checkbox', checked: pick.checks.includes(c), onchange: () => ((pick.checks = CHECKS.filter((x) => (x === c ? box.checked : pick.checks.includes(x)))), keep(), m.redraw()) });
    return el('label', { className: 'mb-option' }, [box, icon(CHECK_ICON[c]), el('span', {}, [el('b', { textContent: t(`mb.check.${c}`) }), el('small', { textContent: t(`mb.lab.about.${c}`) })])]);
  });
  const test = el('select', { onchange: () => ((pick.test = test.value), keep()) }, [el('option', { value: '', textContent: t('mb.lab.noTest') }), ...tests.map((x) => el('option', { value: x.id, textContent: x.name, selected: x.id === pick.test }))]);
  const start = act(
    phones.length > 1 ? t('mb.lab.runMany', { n: phones.length }) : t('mb.lab.run'),
    async () => {
      const saved = tests.find((x) => x.id === pick.test);
      const secrets = saved?.secrets.length ? await askSecrets(saved.secrets) : {};
      if (!secrets) return;
      setFollow(null);
      result = await m.api('/mobile/apptest', { body: { apk: pick.apk, phones, checks: pick.checks, testId: saved?.id, secrets } });
      setFollow({ id: result.id, seen: -1 });
      m.redraw();
      m.top();
    },
    '',
    { disabled: !apk || !phones.length || !!lab.running, ico: 'robot' },
  );
  const hand = act(
    t('mb.lab.openApp'),
    async () => {
      setOpening((await startByHand({ ...phones[0], apk: pick.apk, fast: pick.fast })).name);
      m.top();
    },
    'primary',
    { disabled: !apk || !phones.length || !!lab.running || !!opening, ico: 'play' },
  );
  // What stops the buttons, or else what they are going to use.
  const blocked = !apk ? 'mb.lab.needApk' : !phones.length ? 'mb.lab.needPhone' : lab.running ? 'mb.lab.waitTest' : '';
  const note = (text) => el('p', { className: `mb-way-note ${blocked ? 'mb-warn' : ''}`, textContent: blocked ? t(blocked) : text });
  const first = phones[0] && `${modelName(lab.models.find((x) => x.id === phones[0].model))} · Android ${lab.images.find((x) => x.api === phones[0].api).name}`;
  const on = phones[0] && lab.phones.some((p) => p.model === phones[0].model && p.api === phones[0].api && p.state === 'ready' && (!lab.chooseGpu || p.fast === pick.fast));
  // Two ways to draw the phone's screen: each has its price, so the tester picks.
  const speed =
    lab.chooseGpu &&
    el('div', { className: 'mb-speed' }, [
      el('span', { textContent: t('mb.lab.speed') }),
      el('div', { className: 'seg', role: 'group', ariaLabel: t('mb.lab.speed') }, [false, true].map((v) => el('button', { type: 'button', className: v === pick.fast ? 'on' : '', ariaPressed: String(v === pick.fast), textContent: t(v ? 'mb.lab.fast' : 'mb.lab.steady'), onclick: () => ((pick.fast = v), keep(), m.redraw()) }))),
      el('small', { textContent: t(pick.fast ? 'mb.lab.fastNote' : 'mb.lab.steadyNote') }),
    ]);
  const way = (ico, title, text, children) => el('section', { className: 'mb-way' }, [el('header', {}, [tile(ico), el('div', {}, [el('h4', { textContent: title }), lead(text)])]), ...children]);
  return card(t('mb.lab.step3'), [
    el('div', { className: 'mb-ways' }, [
      way('touch', t('mb.lab.way1'), t('mb.lab.way1Lead'), [
        el('ul', { className: 'mb-can' }, Object.entries(CAN).map(([k, name]) => el('li', {}, iconText(name, t(`mb.lab.can.${k}`))))),
        speed,
        el('div', { className: 'mb-way-go' }, [hand, note(t(on ? 'mb.lab.onAlready' : 'mb.lab.bootTime', { phone: first }))]),
      ]),
      way('robot', t('mb.lab.way2'), t('mb.lab.way2Lead'), [
        el('p', { className: 'mb-always', textContent: t('mb.lab.always') }),
        el('div', { className: 'mb-options' }, boxes),
        tests.length > 0 && el('div', { className: 'sc-row mb-gap' }, [el('label', {}, [t('mb.lab.andTest'), test])]),
        el('div', { className: 'mb-way-go' }, [start, note(phones.length > 1 ? t('mb.lab.time', { n: phones.length }) : t('mb.lab.timeOne', { phone: first }))]),
      ]),
    ]),
  ], '', 'play');
}

/** Phones that run now, on top so nobody misses them: each takes memory, so they can be stopped. */
function runningCard() {
  const auto = result?.status === 'running' ? result.phones.find((p) => ['starting', 'testing'].includes(p.state))?.serial : null;
  return card(
    t('mb.lab.running'),
    lab.phones.map((p) =>
      el('div', { className: 'mb-row' }, [
        tile('mobile'),
        el('div', { className: 'mb-row-main' }, [el('strong', { textContent: `${p.title} · Android ${p.android}` }), el('small', { textContent: p.boot ? `${p.boot.pct}% · ${t(`mb.boot.${p.boot.step}`)} · ${bootLeft(p.boot)}` : p.serial }), p.boot && p.name !== opening && bootBar(p)]),
        el('span', { className: `mb-state ${p.state === 'ready' ? 'ok' : 'wait'}`, textContent: t(p.serial === auto ? 'mb.lab.inTest' : `mb.lab.state.${p.state}`) }),
        p.state === 'ready' && btn(t(p.serial === auto ? 'mb.lab.watch' : 'mb.use'), () => m.open(p.serial), 'primary', 'touch'),
        p.serial !== auto && p.state !== 'stopping' && act(t('mb.lab.stopPhone'), () => (setOpening(null), m.api(`/mobile/virtual/${encodeURIComponent(p.name)}`, { method: 'DELETE' })), 'mb-off', { ico: 'power' }),
      ]),
    ),
    'mb-active',
    'power',
  );
}

const clock = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/* ---------------- The result ---------------- */

const MARK = { ok: '✓', warn: '!', bad: '✕', skip: '–', running: '…' };

function resultCard({ watching = false } = {}) {
  const r = result;
  const running = r.status === 'running';
  const url = (name) => `/api/mobile/apptest/${r.id}/shot/${name}`;
  const now = r.phones.find((p) => ['starting', 'testing'].includes(p.state));
  return el('div', { className: `sc-card mb-run ${running ? '' : { ok: 'pass', warn: 'warn', bad: 'fail' }[r.verdict] || ''}` }, [
    el('div', { className: 'sc-progress-top' }, [
      el('strong', { textContent: r.apk.name }),
      el('span', { className: running ? '' : tone(r.verdict), textContent: outcome(r) }),
      el('span', { className: 'sc-meta', textContent: [r.apk.pkg, r.apk.versionName && `v${r.apk.versionName}`, when(r.createdAt)].filter(Boolean).join(' · ') }),
      running && !watching && now?.state === 'testing' && now.serial && btn(t('mb.lab.watch'), () => m.open(now.serial), 'small primary'),
      running ? act(t('mb.test.stopRun'), () => m.api(`/mobile/apptest/${r.id}`, { method: 'DELETE' }), 'small danger') : btn(t('mb.perf.csv'), () => download(`/api/mobile/apptest/${r.id}/results.csv`, ''), 'small'),
      !running && btn(t('mb.run.close'), () => ((result = null), m.redraw()), 'small'),
    ]),
    running && now?.state === 'starting' && lead(t(follow?.id === r.id ? 'mb.lab.willOpen' : 'mb.lab.bootNote')),
    !running && lead(t('mb.lab.judge')),
    ...r.phones.map((p) => phoneResult(p, url)),
  ]);
}

const tone = (v) => ({ ok: 'mb-pass', warn: 'mb-warn', bad: 'mb-fail' })[v] || '';
function outcome(r) {
  if (r.status === 'running') return t('mb.lab.progress', { n: Math.min(r.phones.length, r.phones.filter((p) => p.state === 'done').length + 1), total: r.phones.length });
  if (r.status === 'cancelled') return t('mb.run.stopped');
  return `${MARK[r.verdict] || ''} ${t(`mb.lab.verdict.${r.verdict || 'bad'}`)}`;
}

function phoneResult(p, url) {
  const facts = [p.startMs && t('mb.lab.startMs', { ms: nf(p.startMs) }), p.memMb && t('mb.lab.mem', { mb: nf(p.memMb) }), p.ms && clock(p.ms)].filter(Boolean).join(' · ');
  const state = p.error ? m.errorText(p.error) : p.state === 'done' ? t(`mb.lab.verdict.${p.verdict || 'bad'}`) : p.state === 'starting' ? t('mb.lab.booting', { t: clock(Date.now() - p.at) }) : t(`mb.lab.phone.${p.state}`);
  return el('section', { className: 'mb-phone-result' }, [
    el('header', {}, [el('h4', { textContent: `${p.name === 'HD+ 6.5"' ? t('mb.lab.small') : p.name} · Android ${p.android}` }), el('span', { className: p.error ? 'mb-fail' : p.state === 'done' ? tone(p.verdict) : 'mb-muted', textContent: state }), facts && el('small', { textContent: facts })]),
    el(
      'div',
      { className: 'mb-checks' },
      p.checks.map((c) =>
        el('div', { className: `mb-check ${c.state}` }, [
          c.shots.length ? el('a', { href: url(c.shots[0]), target: '_blank', rel: 'noopener' }, [el('img', { src: url(c.shots[0]), alt: `${t(`mb.check.${c.id}`)}, ${p.name}`, loading: 'lazy' })]) : el('div', { className: 'mb-noshot', textContent: MARK[c.state] }),
          el('b', { className: tone(c.state), textContent: `${MARK[c.state]} ${t(`mb.check.${c.id}`)}` }),
          c.fail && el('small', { textContent: m.errorText(c.fail) }),
          c.id === 'explore' && c.taps !== undefined && el('small', { textContent: t('mb.lab.explored', { taps: c.taps, screens: c.screens }) }),
          c.id === 'test' && c.steps && el('small', { textContent: t('mb.lab.testSteps', { n: c.steps.passed, total: c.steps.total }) }),
        ]),
      ),
    ),
    ...p.checks
      .filter((c) => c.shots.length > 1)
      .map((c) => el('details', { className: 'mb-more' }, [el('summary', { textContent: t('mb.lab.moreShots', { n: c.shots.length }) }), el('div', { className: 'mb-media' }, c.shots.map((s) => el('a', { href: url(s), target: '_blank', rel: 'noopener' }, [el('img', { src: url(s), alt: '', loading: 'lazy' })])))])),
    ...p.crashes.map((c) => {
      const path = p.checks.find((x) => x.id === c.check)?.path;
      return el('details', { className: 'mb-crash', open: p.crashes.length === 1 }, [
        el('summary', {}, [el('b', { textContent: `${t(`mb.crash.${c.type}`)} · ${t(`mb.check.${c.check}`)}` }), el('span', { textContent: c.title })]),
        path?.length > 0 && el('p', { className: 'sc-note', textContent: `${t('mb.lab.path')} ${path.map((s) => (s.type === 'tap' ? `"${s.label || '?'}"` : t(`mb.path.${s.type}`))).join(' → ')}` }),
        el('pre', { textContent: c.text }),
      ]);
    }),
  ]);
}

function historyCard() {
  const box = el('div', { className: 'sc-history' });
  historyList(box, {
    items: history.tests,
    activeId: result?.id,
    info: history.history,
    empty: t('mb.lab.noRuns'),
    render: (h) => [el('strong', { className: 'has-ico' }, iconText('android', h.name)), el('small', { textContent: when(h.createdAt) }), el('small', { className: `has-ico ${h.status === 'done' ? tone(h.verdict || 'bad') : ''}` }, iconText(h.status === 'running' ? 'clock' : h.status === 'cancelled' ? 'cross' : { ok: 'check', warn: 'alert' }[h.verdict] || 'cross', h.status === 'running' ? t('mb.lab.phone.testing') : h.status === 'cancelled' ? t('mb.run.stopped') : t(`mb.lab.verdict.${h.verdict || 'bad'}`))), el('small', { textContent: t('mb.lab.passed', { n: h.passed, total: h.phones }) })],
    describe: (h) => `${h.name}, ${when(h.createdAt)}`,
    onOpen: (h) =>
      m
        .api(`/mobile/apptest/${h.id}`)
        .then((r) => ((result = r), m.redraw(), m.top()))
        .catch(fail),
    onDelete: async (h) => {
      await m.api(`/mobile/apptest/${h.id}?purge=1`, { method: 'DELETE' });
      if (result?.id === h.id) result = null;
      await refreshLab({ all: true });
    },
  });
  return card(t('mb.test.history'), [box], '', 'history');
}
