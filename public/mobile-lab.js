/* Mobile App module, "Test an APK": upload an app, pick virtual phones it can run on, and let the
 * server install it and try it out on each of them (server/apptest.js). No real phone needed. */

import { t } from './i18n.js';
import { el, toast, openModal, confirmDialog, historyList, download } from './dom.js';
import { askSecrets } from './mobile-tests.js';

let m = null; // given by mobile.js: { api, errorText, redraw(), visible(), open(serial), upload(), tests() }
let lab = null; // GET /api/mobile/lab
let history = { tests: [], history: null };
let result = null; // the test shown
let timer = null;
let upload = null; // { name, pct }
let opening = null; // name of the virtual phone to open by hand as soon as it is ready

const PICK_KEY = 'wqa:mobile:lab';
const CHECKS = ['dark', 'font', 'landscape', 'offline', 'explore'];
const pick = { apk: null, phones: ['pixel-8/34'], checks: [...CHECKS], test: '', ...JSON.parse(localStorage.getItem(PICK_KEY) || '{}') };
const keep = () => localStorage.setItem(PICK_KEY, JSON.stringify(pick));

export const initLab = (o) => (m = o);
export const labApks = () => lab?.apks || [];
export const labBadge = () => {
  if (result?.status !== 'running') return null;
  return `${result.phones.filter((p) => p.state === 'done').length}/${result.phones.length}`;
};

const when = (ms) => new Date(ms).toLocaleString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const nf = (v, digits = 0) => v.toLocaleString(document.documentElement.lang || undefined, { maximumFractionDigits: digits });
const sizeText = (b) => (b >= 1e9 ? `${nf(b / 1e9, 1)} GB` : `${nf(Math.max(0.1, b / 1e6), b < 1e7 ? 1 : 0)} MB`);
const btn = (label, onclick, cls = '') => el('button', { type: 'button', className: `btn ${cls}`, textContent: label, onclick });
const lead = (text) => el('p', { className: 'sc-note', textContent: text });
const card = (title, children, cls = '') => el('div', { className: `sc-card ${cls}` }, [el('h3', { textContent: title }), ...children]);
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
export const pauseLab = () => clearTimeout(timer);

function openWhenReady() {
  if (!opening) return;
  const p = lab.phones.find((x) => x.name === opening);
  if (p?.state === 'ready') {
    opening = null;
    m.open(p.serial);
  } else if (!p) {
    opening = null;
    toast(t('mb.lab.noStart'));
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
    ),
    props,
  );

/* ---------------- The page ---------------- */

/** @returns {Node[]} */
export function labPanel() {
  if (!lab) return [el('div', { className: 'sc-card' }, [lead(t('mb.loading'))])];
  return [
    result && resultCard(),
    apkCard(),
    phonesCard(),
    runCard(),
    lab.phones.length > 0 && runningCard(),
    historyCard(),
  ].filter(Boolean);
}

/* ---- 1. The app ---- */

function apkCard() {
  if (!lab.apks.some((a) => a.id === pick.apk)) pick.apk = lab.apks[0]?.id || null;
  const rows = lab.apks.map((a) => {
    const radio = el('input', { type: 'radio', name: 'mb-apk', checked: a.id === pick.apk, onchange: () => ((pick.apk = a.id), keep(), m.redraw()) });
    const about = [a.versionName && `v${a.versionName}`, t('mb.lab.from', { v: androidOf(a.minSdk) }), a.abis.length ? a.abis.join(', ') : t('mb.lab.allCpu'), sizeText(a.size), when(a.at)].filter(Boolean).join(' · ');
    return el('div', { className: 'mb-row' }, [
      el('label', { className: 'mb-apk' }, [radio, el('span', { className: 'mb-row-main' }, [el('strong', { textContent: a.name }), el('small', { textContent: a.pkg }), el('small', { textContent: about }), a.split && el('small', { className: 'mb-warn', textContent: t('mb.lab.split') })])]),
      act(
        t('mb.test.delete'),
        async () => {
          if (await confirmDialog({ title: t('mb.lab.deleteApk'), text: t('mb.lab.deleteApkAsk', { name: a.name }), ok: t('mb.test.delete') })) await m.api(`/mobile/apks/${a.id}`, { method: 'DELETE' });
        },
        'small danger',
        { disabled: lab.running && result?.apk.id === a.id },
      ),
    ]);
  });
  const box = m.dropBox({ upload, label: t('mb.install.pick'), onFile: send });
  return card(t('mb.lab.step1'), [lead(t('mb.lab.apkLead')), ...rows, el('div', { className: 'mb-gap' }, [box])]);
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
/** The ticked phones that can really be used: downloaded, and fit for this app. */
function chosen() {
  const apk = apkNow();
  return pick.phones
    .map((k) => k.split('/'))
    .filter(([model, api]) => lab.models.some((x) => x.id === model) && lab.images.some((x) => x.api === api && x.installed && !apk?.fit[api]))
    .map(([model, api]) => ({ model, api }));
}

function phonesCard() {
  if (lab.error) return card(t('mb.lab.step2'), [el('p', { className: 'mb-warn', textContent: m.errorText(lab.error) })]);
  const apk = apkNow();
  const missing = lab.tools.filter((x) => !x.installed);
  const toggle = (key, on) => {
    pick.phones = on ? [...pick.phones, key] : pick.phones.filter((k) => k !== key);
    keep();
    m.redraw();
  };
  const row = (x) => {
    const no = apk?.fit[x.api];
    const job = lab.jobs.find((j) => j.id === x.id);
    let cells;
    if (no) cells = [el('td', { colSpan: lab.models.length + 1, className: 'mb-no', textContent: m.errorText(no) })];
    else if (job && job.state !== 'error') cells = [el('td', { colSpan: lab.models.length }, [jobLine(job)]), el('td', {}, [act(t('confirm.cancel'), () => m.api(`/mobile/sdk?id=${encodeURIComponent(x.id)}`, { method: 'DELETE' }), 'small')])];
    else if (!x.installed)
      cells = [
        el('td', { colSpan: lab.models.length, className: 'mb-no' }, [job ? el('span', { className: 'mb-fail', textContent: m.errorText(job.error) }) : t('mb.lab.notHere')]),
        el('td', {}, [btn(t('mb.lab.get', { size: sizeText(x.size) }), () => get(x, missing), 'small')]),
      ];
    else
      cells = [
        ...lab.models.map((p) => {
          const key = `${p.id}/${x.api}`;
          const box = el('input', { type: 'checkbox', checked: pick.phones.includes(key), onchange: () => toggle(key, box.checked) });
          box.setAttribute('aria-label', `${modelName(p)}, Android ${x.name}`);
          return el('td', { className: 'mb-tick' }, [el('label', {}, [box])]);
        }),
        el('td', {}, [act(t('mb.test.delete'), () => drop(x), 'small', { title: t('mb.lab.dropTitle'), disabled: !!lab.running })]),
      ];
    return el('tr', { className: no ? 'off' : '' }, [el('th', { scope: 'row' }, [`Android ${x.name}`]), ...cells]);
  };
  const tools = lab.jobs.filter((j) => lab.tools.some((x) => x.id === j.id));
  return card(t('mb.lab.step2'), [
    lead(t(apk ? 'mb.lab.phonesLead' : 'mb.lab.phonesNoApk')),
    ...tools.map((j) => el('div', { className: 'mb-gap' }, [j.state === 'error' ? el('p', { className: 'mb-fail', textContent: `${j.id}: ${m.errorText(j.error)}` }) : jobLine(j, j.id)])),
    lab.accel && !lab.accel.ok && el('p', { className: 'mb-fail', textContent: t('err.mb_no_accel', { message: lab.accel.message }) }),
    el('div', { className: 'mb-grid' }, [
      el('table', {}, [
        el('thead', {}, [el('tr', {}, [el('th', {}), ...lab.models.map((p) => el('th', { scope: 'col' }, [modelName(p), el('small', { textContent: `${p.w}×${p.h}` })])), el('th', {})])]),
        el('tbody', {}, lab.images.map(row)),
      ]),
    ]),
    el('p', { className: 'sc-hist-note', textContent: t('mb.lab.phonesNote') }),
  ]);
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
    return el('label', { className: 'toggle' }, [box, t(`mb.check.${c}`)]);
  });
  const test = el('select', { onchange: () => ((pick.test = test.value), keep()) }, [el('option', { value: '', textContent: t('mb.lab.noTest') }), ...tests.map((x) => el('option', { value: x.id, textContent: x.name, selected: x.id === pick.test }))]);
  const start = act(
    phones.length > 1 ? t('mb.lab.runMany', { n: phones.length }) : t('mb.lab.run'),
    async () => {
      const saved = tests.find((x) => x.id === pick.test);
      const secrets = saved?.secrets.length ? await askSecrets(saved.secrets) : {};
      if (!secrets) return;
      result = await m.api('/mobile/apptest', { body: { apk: pick.apk, phones, checks: pick.checks, testId: saved?.id, secrets } });
      m.redraw();
      m.top();
    },
    'primary',
    { disabled: !apk || !phones.length || !!lab.running },
  );
  const hand = act(
    t('mb.lab.byHand'),
    async () => {
      opening = (await m.api('/mobile/virtual', { body: phones[0] })).name;
      toast(t('mb.lab.startingToast'), 'info');
    },
    '',
    { disabled: phones.length !== 1 || !!lab.running || !!opening, title: t('mb.lab.byHandTitle') },
  );
  return card(t('mb.lab.step3'), [
    lead(t('mb.lab.always')),
    el('div', { className: 'mb-perms' }, boxes),
    pick.checks.includes('explore') && el('p', { className: 'sc-hist-note mb-gap', textContent: t('mb.lab.exploreNote') }),
    tests.length > 0 && el('div', { className: 'sc-row mb-gap' }, [el('label', {}, [t('mb.lab.andTest'), test])]),
    el('div', { className: 'sc-actions mb-end' }, [hand, start]),
    el('p', { className: 'sc-hist-note mb-right-note', textContent: !apk ? t('mb.lab.needApk') : !phones.length ? t('mb.lab.needPhone') : t('mb.lab.time') }),
  ]);
}

/** Phones that run now: each takes memory, so they can be stopped. */
function runningCard() {
  const auto = result?.status === 'running' ? result.phones.find((p) => ['starting', 'testing'].includes(p.state))?.serial : null;
  return card(
    t('mb.lab.running'),
    lab.phones.map((p) =>
      el('div', { className: 'mb-row' }, [
        el('div', { className: 'mb-row-main' }, [el('strong', { textContent: `${p.title} · Android ${p.android}` }), el('small', { textContent: p.state === 'starting' ? t('mb.lab.booting', { t: clock(Date.now() - p.at) }) : p.serial })]),
        el('span', { className: `mb-state ${p.state === 'ready' ? 'ok' : 'wait'}`, textContent: t(p.serial === auto ? 'mb.lab.inTest' : `mb.lab.state.${p.state}`) }),
        p.state === 'ready' && btn(t(p.serial === auto ? 'mb.lab.watch' : 'mb.use'), () => m.open(p.serial), 'small primary'),
        p.serial !== auto && p.state !== 'stopping' && act(t('mb.lab.stopPhone'), () => ((opening = null), m.api(`/mobile/virtual/${encodeURIComponent(p.name)}`, { method: 'DELETE' })), 'small'),
      ]),
    ),
  );
}

const clock = (ms) => `${Math.floor(ms / 60_000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}`;

/* ---------------- The result ---------------- */

const MARK = { ok: '✓', warn: '!', bad: '✕', skip: '–', running: '…' };

function resultCard() {
  const r = result;
  const running = r.status === 'running';
  const url = (name) => `/api/mobile/apptest/${r.id}/shot/${name}`;
  const now = r.phones.find((p) => ['starting', 'testing'].includes(p.state));
  return el('div', { className: `sc-card mb-run ${running ? '' : { ok: 'pass', warn: 'warn', bad: 'fail' }[r.verdict] || ''}` }, [
    el('div', { className: 'sc-progress-top' }, [
      el('strong', { textContent: r.apk.name }),
      el('span', { className: running ? '' : tone(r.verdict), textContent: outcome(r) }),
      el('span', { className: 'sc-meta', textContent: [r.apk.pkg, r.apk.versionName && `v${r.apk.versionName}`, when(r.createdAt)].filter(Boolean).join(' · ') }),
      running && now?.state === 'testing' && now.serial && btn(t('mb.lab.watch'), () => m.open(now.serial), 'small'),
      running ? act(t('mb.test.stopRun'), () => m.api(`/mobile/apptest/${r.id}`, { method: 'DELETE' }), 'small danger') : btn(t('mb.perf.csv'), () => download(`/api/mobile/apptest/${r.id}/results.csv`, ''), 'small'),
      !running && btn(t('mb.run.close'), () => ((result = null), m.redraw()), 'small'),
    ]),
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
    render: (h) => [el('strong', { textContent: h.name }), el('small', { textContent: when(h.createdAt) }), el('small', { className: h.status === 'done' ? tone(h.verdict || 'bad') : '', textContent: h.status === 'running' ? t('mb.lab.phone.testing') : h.status === 'cancelled' ? t('mb.run.stopped') : t(`mb.lab.verdict.${h.verdict || 'bad'}`) }), el('small', { textContent: t('mb.lab.passed', { n: h.passed, total: h.phones }) })],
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
  return card(t('mb.test.history'), [box]);
}
