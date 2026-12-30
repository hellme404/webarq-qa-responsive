/* Web Tests module: record a flow on a live screen, look over its steps, play it back on many devices and
 * read per device where it went wrong. The recording screen is in webtest-recorder.js, the rules for
 * steps in webtest-steps.js, the playing on the server (server/webtest.js). */

import './webtest-strings.js';
import { $, el, toast, openModal, confirmDialog, historyList, keepFresh, serverFetch, hostOf } from './dom.js';
import { getLocale, t } from './i18n.js';
import { icon, iconText } from './icons.js';
import { loadAuth, openLoginsModal } from './logins.js';
import { resultHero } from './result-parts.js';
import { urlField } from './url-field.js';
import { filmPlayer } from './webtest-film.js';
import { LiveScreen } from './webtest-recorder.js';
import { CHECKS, STEP_LIMITS, canSkip, cleanStep, mergeStep, secretNames, webAddress } from './webtest-steps.js';

export const WEBTEST_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8.5h18M6 6.3h.01M8.5 6.3h.01"/><path d="M10 11.5l5 3-5 3z"/></svg>';

const ENGINES = { chromium: 'Chromium', webkit: 'WebKit (Safari)', firefox: 'Firefox' };
// A Windows laptop with Chrome, a Mac with Safari, an iPhone and an Android phone.
const COMMON = { 'desktop-1366': 'chromium', 'desktop-1440': 'webkit', 'iphone-15': 'webkit', 'galaxy-s24': 'chromium' };
const RECORD_ON = 'desktop-1366';
const MAX_DEVICES = 12;
const TIMEOUTS = [5, 10, 20, 30];
const PICKED_KEY = 'wqa-webtest-devices';
const EDITABLE = ['goto', 'fill', 'see', 'gone', 'url', 'wait', 'manual'];

let ctx = { root: null, visible: () => false, devices: () => [], badge: () => {}, show: () => {} };
let data = null; // { tests, runs, history }
let problem = null; // 'old', or a message
let run = null; // the result that is open
let look = { device: 0, step: null }; // what of it is shown; step null: the last one
let work = null; // the test being recorded or edited: { id, name, steps, deviceId, screen, adding, editing, url }
let form = { url: '', device: RECORD_ON };
let timer = null;
let film = null; // the film of the device that is shown: { key, player, on }
let hand = null; // the screen of a running test that waits for the tester: { key, k, box, screen }

/* ---------------- Talking to the server ---------------- */

async function api(path, { method = 'GET', body } = {}) {
  const res = await serverFetch(`/api/webtest${path}`, { method, ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) });
  const out = await res.json().catch(() => null);
  if (res.ok) return out;
  if (!out) throw Object.assign(new Error(t('wt.old')), { old: true }); // public/ is newer than the running server
  throw Object.assign(new Error(said(out) || res.statusText), { code: out.code });
}
function said({ code, params, message, error }) {
  const key = `err.${code}`;
  const text = code ? t(key, params || {}) : key;
  return text === key ? message || error : text;
}
const fail = (err) => toast(err.message);

async function refresh() {
  try {
    data = await api('');
    problem = null;
  } catch (err) {
    problem = err.old ? 'old' : err.message;
  }
  if (ctx.visible() && !work) drawList();
}

/* ---------------- Module life ---------------- */

export function initWebTests(c) {
  ctx = { ...ctx, ...c };
  keepFresh(refresh, () => ctx.visible() && !work);
  document.addEventListener('visibilitychange', watch);
  window.addEventListener('beforeunload', (e) => work?.steps.length > 1 && work.dirty && e.preventDefault());
}

/** The module was opened, or the language changed. */
export function renderWebTests() {
  if (!ctx.root) return;
  watch();
  if (work) return drawWork();
  ctx.root.replaceChildren(el('div', { className: 'sc wt' }));
  drawList();
  refresh();
}
export const hideWebTests = () => watch();

/** Nobody looks at the recording screen: no pictures, the website stays as it is. */
function watch() {
  const seen = ctx.visible() && document.visibilityState === 'visible';
  work?.screen?.send({ t: 'pause', on: !seen });
  hand?.screen.send({ t: 'pause', on: !seen || Boolean(work) });
  if (!seen || work) film?.player.pause();
}

/** From the landing page. */
export async function openWebRun(id) {
  try {
    await showRun(id);
    ctx.show();
  } catch (err) {
    fail(err);
  }
}

/* ---------------- Steps in words ---------------- */

const cut = (s, n = 90) => (s.length > n ? `${s.slice(0, n)}…` : s);
const shortUrl = (url) => cut(url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, ''));
export function stepText(s) {
  const label = s.sel?.label;
  const kind = s.sel && t(`wt.kind.${s.sel.kind}`);
  switch (s.type) {
    case 'goto':
      return t('wt.step.goto', { url: shortUrl(s.url) });
    case 'fill':
      return s.secret ? t('wt.step.secret', { name: s.secret, label }) : s.value ? t('wt.step.fill', { value: cut(s.value), label }) : t('wt.step.clear', { label });
    case 'select':
      return t('wt.step.select', { value: s.label || s.value, label });
    case 'wait':
      return t('wt.step.wait', { n: s.ms / 1000 });
    default:
      return t(`wt.step.${s.type}`, { kind, label, key: s.key, text: s.text && cut(s.text), value: s.value });
  }
}
const isCheck = (s) => CHECKS.includes(s.type);

/* ---------------- Small parts ---------------- */

const btn = (label, onclick, cls = '', ico = '') => el('button', { type: 'button', className: `btn ${cls}${ico ? ' has-ico' : ''}`, onclick }, ico ? iconText(ico, label) : label);
const card = (title, children, { cls = '', ico = '' } = {}) => el('section', { className: `sc-card ${cls}` }, [title && el('h3', ico ? { className: 'has-ico' } : {}, ico ? iconText(ico, title) : title), ...children]);
const note = (text, cls = '') => el('p', { className: `sc-note ${cls}`, textContent: text });
const iconBtn = (svg, label, onclick, disabled = false) => {
  const b = el('button', { type: 'button', className: 'icon-btn sm', title: label, onclick, disabled });
  b.innerHTML = `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${svg}</svg>`;
  b.setAttribute('aria-label', label);
  return b;
};
const SVG = { up: '<path d="M6 15l6-6 6 6"/>', down: '<path d="M6 9l6 6 6-6"/>', edit: '<path d="M4 20l1-4L16 5l3 3L8 19z"/>', cross: '<path d="M6 6l12 12M18 6L6 18"/>', back: '<path d="M15 18l-6-6 6-6"/>', reload: '<path d="M20 11a8 8 0 1 0-2.3 6M20 5v6h-6"/>' };
const when = (ms) => new Date(ms).toLocaleString(getLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const seconds = (ms) => `${(ms / 1000).toLocaleString(getLocale(), { maximumFractionDigits: 1 })} ${getLocale() === 'id-ID' ? 'dtk' : 's'}`;

function deviceSelect(value, onchange) {
  const groups = { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' };
  const select = el('select', {}, Object.entries(groups).map(([cat, label]) =>
    el('optgroup', { label }, ctx.devices().filter((d) => d.category === cat).map((d) => el('option', { value: d.id, textContent: `${d.name} · ${d.viewport.width}×${d.viewport.height}` }))),
  ));
  select.value = value;
  select.addEventListener('change', () => onchange(select.value));
  return select;
}

/* ---------------- First page: record, saved tests, results ---------------- */

/** Drawn again every few seconds: what is being typed, and the buttons with the focus, stay. */
function drawList() {
  let box = $(':scope > .sc.wt', ctx.root);
  if (!box) ctx.root.replaceChildren((box = el('div', { className: 'sc wt' })));
  const head = el('div', { className: 'sc-head has-ico' }, [el('span', { className: 'ico', innerHTML: WEBTEST_ICON }), el('div', {}, [el('h2', { textContent: t('wt.title') }), el('p', { textContent: t('wt.lead') })])]);
  const lang = getLocale();
  if (problem || !data) {
    box.dataset.lang = '';
    return box.replaceChildren(head, card('', [note(problem === 'old' ? t('wt.old') : problem || t('wt.loading'))]));
  }
  if (box.dataset.lang !== lang) {
    box.dataset.lang = lang;
    box.replaceChildren(head, el('div', { className: 'wt-hand' }), el('div', { className: 'wt-result' }), newCard(), el('div', { className: 'wt-tests' }), el('div', { className: 'wt-runs' }));
    drawn = {};
    hero = null;
  }
  part(box, 'wt-tests', data.tests, testsCard);
  part(box, 'wt-runs', [data.runs, run?.id, data.history], runsCard);
  drawRun();
}
let drawn = {};
function part(box, cls, state, make) {
  const now = JSON.stringify(state);
  if (drawn[cls] === now) return;
  drawn[cls] = now;
  $(`.${cls}`, box).replaceChildren(make());
}

function newCard() {
  const input = el('input', { id: 'wt-url', className: 'sc-input', type: 'text', placeholder: 'https://staging.example.com', value: form.url, spellcheck: false });
  input.addEventListener('input', () => ((form.url = input.value), (error.hidden = true)));
  input.setAttribute('aria-label', t('wt.url'));
  const error = el('p', { className: 'hm-error', role: 'alert', textContent: t('wt.badUrl'), hidden: true });
  const start = (e) => {
    e.preventDefault();
    const url = webAddress(input.value);
    const host = url && new URL(url).hostname;
    if (!url || !(host.includes('.') || host === 'localhost' || host.startsWith('['))) {
      error.hidden = false;
      return input.focus();
    }
    startRecording(url, form.device);
  };
  return card(t('wt.new'), [
    el('form', { className: 'wt-new', onsubmit: start }, [
      urlField(input),
      el('label', { className: 'wt-on' }, [el('span', { textContent: t('wt.device') }), deviceSelect(form.device, (v) => (form.device = v))]),
      el('button', { type: 'submit', className: 'btn primary has-ico' }, iconText('record', t('wt.start'))),
    ]),
    error,
    note(t('wt.start.note')),
  ], { ico: 'record' });
}

function testsCard() {
  const rows = data.tests.map((x) =>
    el('li', { className: 'mb-row' }, [
      el('span', { className: 'mb-row-main' }, [el('strong', { textContent: x.name }), el('small', { textContent: t('wt.test.info', { host: hostOf(x.start), n: x.steps }) })]),
      el('span', { className: 'sc-actions' }, [
        btn(t('wt.run'), () => openPlay(x), 'small primary', 'play'),
        btn(t('wt.edit'), () => editTest(x.id), 'small'),
        btn(t('wt.delete'), () => deleteTest(x), 'small ghost'),
      ]),
    ]),
  );
  return card(t('wt.tests'), [rows.length ? el('ul', { className: 'wt-list' }, rows) : note(t('wt.tests.none'))], { ico: 'list' });
}

async function deleteTest(x) {
  if (!(await confirmDialog({ title: t('wt.delete.title'), text: t('wt.delete.text', { name: x.name }), ok: t('wt.delete') }))) return;
  await api(`/tests/${x.id}`, { method: 'DELETE' }).catch(fail);
  refresh();
}

function runsCard() {
  const box = el('div', { className: 'sc-history' });
  historyList(box, {
    items: data.runs,
    activeId: run?.id,
    info: data.history,
    empty: t('wt.runs.none'),
    describe: (r) => `${r.name}, ${when(r.createdAt)}`,
    onOpen: (r) => showRun(r.id).then(() => ctx.root.scrollTo({ top: 0, behavior: 'smooth' }), fail),
    onDelete: async (r) => {
      await api(`/runs/${r.id}?purge=1`, { method: 'DELETE' });
      if (run?.id === r.id) run = null;
      await refresh();
    },
    render: (r) => {
      const state = r.status === 'done' ? (r.pass ? 'pass' : 'fail') : r.status;
      return [
        el('strong', { textContent: r.name }),
        el('span', {}, [el('b', { className: `wt-state ${state}`, textContent: t(r.status === 'done' ? `wt.res.${state}` : `wt.status.${state}`) }), ` · ${t('wt.run.info', r)}`]),
        el('span', { textContent: `${hostOf(r.start)} · ${when(r.createdAt)}` }),
      ];
    },
  });
  return card(t('wt.runs'), [box], { ico: 'history' });
}

/* ---------------- Recording and editing ---------------- */

function startRecording(url, deviceId) {
  const device = ctx.devices().find((d) => d.id === deviceId) || ctx.devices()[0];
  work = { id: null, name: '', steps: [cleanStep({ type: 'goto', url })], deviceId: device.id, device, start: url, url, adding: null, editing: -1, dirty: true, state: 'opening' };
  work.screen = new LiveScreen({ device, url, label: t('wt.rec.screen'), on: onScreen });
  ctx.badge('REC');
  drawWork();
}

async function editTest(id) {
  try {
    const test = await api(`/tests/${id}`);
    work = { id: test.id, name: test.name, steps: test.steps, deviceId: test.deviceId, screen: null, adding: null, editing: -1, dirty: false };
    drawWork();
  } catch (err) {
    fail(err);
    refresh();
  }
}

function endWork() {
  work?.screen?.close();
  work = null;
  ctx.badge(run?.status === 'running' ? '…' : null);
  ctx.root.replaceChildren();
  drawList();
  refresh();
}

async function quitWork() {
  const lose = work.dirty && work.steps.length > 1;
  if (lose && !(await confirmDialog({ title: t('wt.rec.quit.title'), text: t('wt.rec.quit.text'), ok: t('wt.rec.quit.ok') }))) return;
  endWork();
}

async function saveWork(button) {
  if (!work.name.trim()) {
    toast(t('err.wt_no_name'));
    return $('.wt-name', ctx.root).focus();
  }
  button.disabled = true;
  try {
    const { id, name, steps, deviceId } = work;
    await api('/tests', { method: 'POST', body: { id, name, steps, deviceId } });
    toast(t('wt.saved'), 'info');
    endWork();
  } catch (err) {
    fail(err);
    button.disabled = false;
  }
}

const noted = new Set(); // hints already given in this recording
function onScreen(e) {
  if (!work) return;
  if (e.step) {
    addStep(e.step);
  } else if (e.note) {
    if (!work.byHand && !noted.has(e.note)) toast(t(`wt.note.${e.note}`), 'info');
    noted.add(e.note);
  } else if (e.pick) onPick(e.pick);
  else if (e.options) showOptions(e.options, work.screen);
  else if (e.url) {
    work.url = e.url;
    const field = $('.wt-address input', ctx.root);
    if (field && field !== document.activeElement) field.value = e.url === 'about:blank' ? '' : e.url;
    closeOptions();
  } else if (e.frame) setState(null);
  else if (e.auth) setState('auth', { origin: e.auth });
  else if (e.lost) work.state !== 'error' && setState('lost');
  else if (e.error) {
    if (e.error.fatal) setState('error', { text: said(e.error) });
    else toast(said(e.error));
  }
}

function addStep(step) {
  if (work.byHand) return; // what the tester does by hand is not part of the test
  const before = work.steps.length;
  if (before >= STEP_LIMITS.steps && step.type !== 'fill') toast(t('wt.note.full', { max: STEP_LIMITS.steps }));
  work.steps = mergeStep(work.steps, step);
  work.dirty = true;
  drawSteps({ end: work.steps.length > before });
}

/* ---- The page ---- */

function drawWork() {
  const rec = work.screen;
  const name = el('input', { className: 'sc-input wt-name', type: 'text', value: work.name, placeholder: t('wt.name.ph'), maxLength: 120, ariaLabel: t('wt.name') });
  name.addEventListener('input', () => ((work.name = name.value), (work.dirty = true)));
  const save = btn(t('wt.save'), () => saveWork(save), 'primary', 'check');
  name.addEventListener('keydown', (e) => e.key === 'Enter' && saveWork(save));
  const head = el('div', { className: 'wt-bar' }, [
    rec ? el('span', { className: 'wt-rec' }, [el('i', { className: 'mb-dot' }), t('wt.rec.title')]) : el('strong', { textContent: t('wt.edit.title') }),
    name,
    save,
    btn(t('wt.rec.quit'), quitWork),
  ]);
  const side = el('div', { className: 'wt-side' }, [
    card(t('wt.steps'), [el('ol', { className: 'mb-steps wt-steps' })], { ico: 'list', cls: 'wt-steps-card' }),
    card(t('wt.check'), [el('div', { className: 'wt-check' })], { ico: 'check' }),
  ]);
  const cols = rec ? el('div', { className: `wt-cols ${work.device.category}` }, [screenPart(), side]) : side;
  ctx.root.replaceChildren(el('div', { className: `sc wt-work${rec ? ' live' : ''}` }, [head, cols]));
  drawSteps({ end: true });
  drawCheck();
  setState(work.state, work.stateParams);
  watch();
}

function screenPart() {
  const { screen } = work;
  const address = el('input', { type: 'text', value: work.url || '', spellcheck: false, ariaLabel: t('wt.rec.address') });
  const go = (e) => {
    e.preventDefault();
    const url = webAddress(address.value);
    if (!url) return toast(t('wt.badUrl'));
    address.blur();
    addStep(cleanStep({ type: 'goto', url }));
    screen.send({ t: 'goto', url });
  };
  const nav = (type) => () => {
    addStep({ type });
    screen.send({ t: 'history', a: type });
  };
  return el('div', { className: 'wt-live' }, [
    el('form', { className: 'wt-address', onsubmit: go }, [iconBtn(SVG.back, t('wt.rec.back'), nav('back')), iconBtn(SVG.reload, t('wt.rec.reload'), nav('reload')), address]),
    el('div', { className: 'wt-stage' }, [screen.box, el('div', { className: 'overlay wt-over', role: 'status', hidden: true }), el('div', { className: 'wt-options', hidden: true })]),
    el('p', { className: 'sc-hist-note', textContent: `${work.device.name} · ${work.device.viewport.width}×${work.device.viewport.height}` }),
  ]);
}

/** What lies over the picture: opening, lost, a login is needed. Null: nothing. */
function setState(state, params = {}) {
  Object.assign(work, { state, stateParams: params });
  const over = $('.wt-over', ctx.root);
  if (!over) return;
  over.hidden = !state;
  if (!state) return;
  const again = () => {
    setState('opening');
    noted.clear();
    if (work.steps.length > 1) toast(t('wt.rec.again.note'), 'info');
    work.screen.again();
  };
  const text = { opening: t('wt.rec.opening'), lost: t('wt.rec.lost'), auth: t('wt.rec.auth', params), error: params.text }[state];
  over.replaceChildren(
    ...[
      el('p', { textContent: text }),
      state === 'auth' && btn(t('wt.rec.login'), openLoginsModal, 'primary'),
      state !== 'opening' && btn(t('wt.rec.again'), again, state === 'auth' ? '' : 'primary'),
    ].filter(Boolean),
  );
}

/** A dropdown of the website: its list is not part of the picture, so it is shown here. */
function showOptions({ label, value, options }, screen) {
  const box = $('.wt-options', ctx.root);
  if (!box) return;
  const list = el('div', { role: 'listbox', ariaLabel: label, className: 'wt-option-list' }, options.map((o) =>
    el('button', { type: 'button', role: 'option', ariaSelected: String(o.value === value), textContent: o.text || '–', onclick: () => {
      screen.send({ t: 'rec_select', value: o.value });
      closeOptions();
      screen.keys.focus({ preventScroll: true });
    } }),
  ));
  box.replaceChildren(el('div', { className: 'wt-options-head' }, [el('strong', { textContent: t('wt.rec.choose', { label }) }), iconBtn(SVG.cross, t('wt.res.close'), closeOptions)]), list);
  box.onkeydown = (e) => {
    if (e.key === 'Escape') return closeOptions();
    const to = { ArrowDown: 'nextElementSibling', ArrowUp: 'previousElementSibling' }[e.key];
    if (!to) return undefined;
    e.preventDefault();
    return document.activeElement[to]?.focus();
  };
  box.hidden = false;
  (list.querySelector('[aria-selected=true]') || list.firstElementChild)?.focus();
}
function closeOptions() {
  const box = $('.wt-options', ctx.root);
  if (box) box.hidden = true;
}

/* ---- Steps ---- */

function drawSteps({ end = false } = {}) {
  const list = $('.wt-steps', ctx.root);
  if (!list) return;
  const change = (fn, focus) => {
    fn();
    work.dirty = true;
    work.editing = -1;
    drawSteps();
    drawCheck();
    if (focus) $$row(focus)?.focus();
  };
  const $$row = ([i, n]) => list.children[i]?.querySelectorAll('.mb-step-tools button')[n];
  const move = (i, d) => () =>
    change(() => {
      const [s] = work.steps.splice(i, 1);
      work.steps.splice(i + d, 0, s);
    }, [i + d, d < 0 ? 0 : 1]);
  list.replaceChildren(
    ...work.steps.map((s, i) => {
      if (work.editing === i) return el('li', {}, [stepEditor(s, i)]);
      const first = i === 0; // the page the test starts on: only its address can be changed
      return el('li', { className: isCheck(s) ? 'wt-is-check' : '' }, [
        el('span', { className: 'mb-step-text' }, [stepText(s), s.maySkip && el('small', { className: 'wt-may-skip', textContent: t('wt.skip.tag') })].filter(Boolean)),
        el('span', { className: 'mb-step-tools' }, [
          iconBtn(SVG.up, t('wt.up'), move(i, -1), first || i === 1),
          iconBtn(SVG.down, t('wt.down'), move(i, 1), first || i === work.steps.length - 1),
          EDITABLE.includes(s.type) || canSkip(s) ? iconBtn(SVG.edit, t('wt.change'), () => ((work.editing = i), drawSteps(), list.children[i].querySelector('input')?.focus())) : el('span', { className: 'wt-gap' }),
          iconBtn(SVG.cross, t('wt.remove'), () => change(() => work.steps.splice(i, 1), [Math.min(i, work.steps.length - 2), 3]), first),
        ]),
      ]);
    }),
  );
  if (end) list.scrollTop = list.scrollHeight;
  const none = $('.wt-check-none', ctx.root);
  if (none) none.hidden = work.steps.some(isCheck);
}

function stepEditor(s, i) {
  const field = (label, value, props = {}) => {
    const input = el('input', { className: 'sc-input', type: 'text', value, ...props });
    return { input, node: el('label', { className: 'wt-field' }, [el('span', { textContent: label }), input]) };
  };
  let read;
  let nodes;
  if (s.type === 'fill') {
    const value = field(t('wt.field.value'), s.value || '');
    const name = field(t('wt.field.secretName'), s.secret || s.sel.label);
    const secret = el('input', { type: 'checkbox', checked: Boolean(s.secret) });
    const sync = () => ((value.node.hidden = secret.checked), (name.node.hidden = !secret.checked));
    secret.addEventListener('change', sync);
    sync();
    nodes = [value.node, name.node, el('label', { className: 'toggle' }, [secret, el('span', { textContent: t('wt.field.secret') })])];
    read = () => (secret.checked ? { type: 'fill', sel: s.sel, secret: name.input.value } : { type: 'fill', sel: s.sel, value: value.input.value });
  } else if (canSkip(s)) {
    nodes = [el('p', { className: 'wt-editor-what', textContent: stepText(s) })];
    read = () => s;
  } else {
    const key = { goto: 'url', url: 'value', wait: 'ms' }[s.type] || 'text';
    const name = { goto: 'goto', url: 'url', wait: 'wait', manual: 'manual' }[s.type] || 'text';
    const one = field(t(`wt.field.${name}`), s.type === 'wait' ? s.ms / 1000 : s[key], s.type === 'wait' ? { type: 'number', min: 0.5, max: 30, step: 0.5 } : {});
    nodes = [one.node];
    read = () => ({ ...s, [key]: s.type === 'wait' ? one.input.value * 1000 : one.input.value });
  }
  const skip = canSkip(s) && el('input', { type: 'checkbox', checked: Boolean(s.maySkip) });
  if (skip) nodes.push(el('label', { className: 'toggle' }, [skip, el('span', { textContent: t('wt.field.skip') })]));
  const done = (e) => {
    e.preventDefault();
    const next = cleanStep({ ...read(), maySkip: Boolean(skip?.checked) });
    if (!next) return toast(s.type === 'goto' ? t('wt.badUrl') : t('err.wt_bad_steps'));
    work.steps[i] = next;
    work.dirty = true;
    work.editing = -1;
    return drawSteps();
  };
  return el('form', { className: 'wt-editor', onsubmit: done }, [...nodes, el('div', { className: 'sc-actions' }, [el('button', { type: 'submit', className: 'btn small primary', textContent: t('wt.done') }), btn(t('confirm.cancel'), () => ((work.editing = -1), drawSteps()), 'small')])]);
}

/* ---- Adding a check ---- */

function drawCheck() {
  const box = $('.wt-check', ctx.root);
  if (!box) return;
  const live = Boolean(work.screen);
  if (work.byHand) {
    work.screen.pick(false);
    const go = btn(t('wt.hand.recGo'), () => ((work.byHand = false), drawCheck()), 'primary', 'record');
    box.replaceChildren(el('p', { className: 'wt-byhand', role: 'status', textContent: t('wt.hand.rec') }), el('div', { className: 'sc-actions' }, [go]));
    return;
  }
  const kinds = ['see', 'gone', ...(live ? ['shown'] : []), 'url', 'wait', 'manual'];
  const choose = (type) => () => {
    work.adding = work.adding === type ? null : type;
    drawCheck();
    $('.wt-check input', ctx.root)?.focus();
  };
  const buttons = el('div', { className: 'sc-actions' }, kinds.map((type) => {
    const b = btn(t(`wt.add.${type}`), choose(type), `small${work.adding === type ? ' on' : ''}`);
    b.setAttribute('aria-pressed', String(work.adding === type));
    return b;
  }));
  const picking = live && (work.adding === 'see' || work.adding === 'shown');
  work.screen?.pick(picking);
  const parts = [note(t('wt.check.lead')), buttons];
  if (!work.adding) parts.push(el('p', { className: 'sc-note wt-check-none', textContent: t('wt.check.none'), hidden: work.steps.some(isCheck) }));
  else {
    const type = work.adding;
    const hint = note(t(type === 'see' && !live ? 'wt.hint.see.edit' : type === 'manual' && live ? 'wt.hint.manual.rec' : `wt.hint.${type}`));
    if (type === 'shown') parts.push(hint);
    else {
      let path = '';
      try {
        const u = new URL(work.url);
        path = u.pathname + u.search;
      } catch {
        /* no page yet */
      }
      const input = el('input', { className: 'sc-input', ...(type === 'wait' ? { type: 'number', min: 0.5, max: 30, step: 0.5, value: 2 } : { type: 'text', value: type === 'url' ? path : type === 'manual' ? t('wt.hand.default') : '' }) });
      input.setAttribute('aria-label', t(`wt.field.${['url', 'wait', 'manual'].includes(type) ? type : 'text'}`));
      parts.push(
        el('form', { className: 'wt-add', onsubmit: (e) => (e.preventDefault(), addCheck({ type, text: input.value, value: input.value, ms: input.value * 1000 })) }, [input, el('button', { type: 'submit', className: 'btn primary', textContent: t('wt.add') })]),
        hint,
      );
    }
  }
  box.replaceChildren(...parts);
}

function addCheck(step) {
  const clean = cleanStep(step);
  if (!clean) return $('.wt-check input', ctx.root)?.focus();
  work.adding = null;
  addStep(clean);
  if (clean.type === 'manual' && work.screen) work.byHand = true; // now the tester does it, unrecorded
  drawCheck();
}

function onPick(p) {
  if (work.adding === 'shown') return addCheck({ type: 'shown', sel: p.sel });
  if (work.adding !== 'see') return;
  const input = $('.wt-check input', ctx.root);
  // A whole paragraph is more than a check needs, and changes sooner.
  input.value = p.text.length > 80 ? p.text.slice(0, 80).replace(/\s\S*$/, '') : p.text;
  input.focus();
}

/* ---------------- Running ---------------- */

function pickedDevices() {
  try {
    const list = JSON.parse(localStorage.getItem(PICKED_KEY));
    const known = list.filter((d) => ctx.devices().some((x) => x.id === d.deviceId));
    if (known.length) return new Map(known.map((d) => [d.deviceId, d.engine]));
  } catch {
    /* never chosen */
  }
  return commonDevices();
}
const commonDevices = () => new Map(ctx.devices().filter((d) => COMMON[d.id]).map((d) => [d.id, COMMON[d.id]]));

function openPlay(test) {
  let picked = pickedDevices();
  const m = openModal({ title: t('wt.play.title', { name: test.name }), className: 'wt-play' });
  const secrets = test.secrets.map((name) => el('input', { className: 'sc-input', type: 'password', name, autocomplete: 'off', required: true }));
  const count = el('span', { className: 'sc-note', role: 'status' });
  const start = el('button', { type: 'submit', className: 'btn primary has-ico' }, iconText('play', t('wt.run')));
  const list = el('div', { className: 'batch-devices' });
  const sync = () => {
    count.textContent = picked.size > MAX_DEVICES ? t('wt.play.max', { max: MAX_DEVICES }) : picked.size ? t('wt.play.picked', { n: picked.size }) : t('wt.play.none');
    start.disabled = !picked.size || picked.size > MAX_DEVICES;
  };
  const row = (d) => {
    const check = el('input', { type: 'checkbox', checked: picked.has(d.id) });
    const engine = el('select', { className: 'batch-engine', ariaLabel: `${t('wt.play.engine')}: ${d.name}`, disabled: !check.checked }, Object.entries(ENGINES).map(([value, textContent]) => el('option', { value, textContent })));
    engine.value = picked.get(d.id) || d.defaultEngine;
    const line = el('div', { className: `batch-device${check.checked ? ' on' : ''}` }, [el('label', { className: 'batch-dev-name' }, [check, el('span', { textContent: d.name }), el('small', { textContent: `${d.viewport.width}×${d.viewport.height}` })]), engine]);
    const update = () => {
      if (check.checked) picked.set(d.id, engine.value);
      else picked.delete(d.id);
      engine.disabled = !check.checked;
      line.classList.toggle('on', check.checked);
      sync();
    };
    check.addEventListener('change', update);
    engine.addEventListener('change', update);
    return line;
  };
  const drawDevices = () => {
    list.replaceChildren(...['desktop', 'tablet', 'mobile'].map((cat) => el('div', { className: 'batch-group' }, [el('h5', { textContent: { desktop: 'Desktop', tablet: 'Tablet', mobile: 'Mobile' }[cat] }), ...ctx.devices().filter((d) => d.category === cat).map(row)])));
    sync();
  };
  drawDevices();
  const timeout = el('select', {}, TIMEOUTS.map((n) => el('option', { value: n, textContent: t('wt.play.sec', { n }) })));
  timeout.value = 10;
  const go = async (e) => {
    e.preventDefault();
    start.disabled = true;
    const devices = [...picked].map(([deviceId, engine]) => ({ deviceId, engine }));
    localStorage.setItem(PICKED_KEY, JSON.stringify(devices));
    try {
      const next = await api('/runs', { method: 'POST', body: { testId: test.id, devices, timeoutSec: Number(timeout.value), auth: loadAuth(), secrets: Object.fromEntries(secrets.map((i) => [i.name, i.value])) } });
      m.close();
      setRun(next);
      ctx.root.scrollTo({ top: 0, behavior: 'smooth' });
      refresh();
    } catch (err) {
      fail(err);
      sync();
    }
  };
  m.body.append(
    el('form', { className: 'wt-play-form', onsubmit: go }, [
      ...(secrets.length ? [el('fieldset', {}, [el('legend', { textContent: t('wt.play.secrets') }), ...secrets.map((i) => el('label', { className: 'wt-field' }, [el('span', { textContent: i.name }), i])), note(t('wt.play.secrets.lead'))])] : []),
      el('div', { className: 'batch-col-head' }, [
        el('h4', { textContent: t('wt.play.devices') }),
        el('div', { className: 'batch-quick' }, [btn(t('wt.play.common'), () => ((picked = commonDevices()), drawDevices()), 'small'), btn(t('wt.play.clear'), () => (picked.clear(), drawDevices()), 'small')]),
      ]),
      list,
      el('div', { className: 'sc-row' }, [el('label', {}, [t('wt.play.timeout'), timeout])]),
      test.manual > 0 && el('p', { className: 'sc-note wt-byhand', textContent: t('wt.play.manual', { n: test.manual }) }),
      note(t('wt.play.data')),
      el('div', { className: 'wt-play-end' }, [count, start]),
    ].filter(Boolean)),
  );
  (secrets[0] || start).focus();
}

/* ---------------- One result ---------------- */

const finished = (d) => !['pending', 'running', 'waiting'].includes(d.status);

async function showRun(id) {
  setRun(await api(`/runs/${id}`));
}

function setRun(next) {
  const was = run?.id === next.id ? run : null;
  run = next;
  if (!was) {
    const bad = next.devices.findIndex((d) => d.status === 'fail' || d.status === 'error');
    look = { device: Math.max(0, bad), step: null };
    hero = null;
  }
  const passed = next.devices.filter((d) => d.status === 'pass').length;
  if (was?.status === 'running' && next.status === 'done') {
    toast(next.pass ? t('wt.res.toast.pass', { name: next.name }) : t('wt.res.toast.fail', { name: next.name, n: next.devices.length - passed, total: next.devices.length }), next.pass ? 'info' : 'error');
    // The first device that failed is what the tester wants to see, unless a device was chosen meanwhile.
    if (!look.chosen) look.device = Math.max(0, next.devices.findIndex((d) => d.status !== 'pass'));
    refresh();
  }
  const calls = next.devices.findIndex((d) => d.status === 'waiting');
  if (calls >= 0) {
    if (next.devices[look.device]?.status !== 'waiting') look = { ...look, device: calls, step: null };
    if (was?.devices[calls].status !== 'waiting') toast(t('wt.hand.toast', { name: next.devices[calls].name }), 'info');
  }
  if (!work) ctx.badge(next.status !== 'running' ? null : calls >= 0 ? '!' : `${next.devices.filter(finished).length}/${next.devices.length}`);
  clearTimeout(timer);
  if (next.status === 'running') timer = setTimeout(poll, 800);
  if (ctx.visible() && !work && data) drawList();
}

async function poll() {
  const id = run?.id;
  try {
    const next = await api(`/runs/${id}`);
    if (run?.id === id) setRun(next);
  } catch (err) {
    if (run?.id !== id) return;
    if (err.code === 'wt_run_gone') closeRun();
    else timer = setTimeout(poll, 3000); // the server is away for a moment
  }
}

function closeRun() {
  clearTimeout(timer);
  run = hero = null;
  endHand();
  endFilm();
  if (!work) ctx.badge(null);
  drawList();
}

/* ---- A step by hand ---- */

function endHand() {
  hand?.screen.close();
  hand = null;
}

/** The screen of the device that waits. Apart from the results below, which are drawn again all the time. */
function drawHand() {
  const place = $('.wt-hand', ctx.root);
  const k = run?.devices[look.device]?.status === 'waiting' ? look.device : -1;
  const key = k < 0 ? null : [run.id, k, run.devices[k].results.length, getLocale()].join();
  if (hand && hand.key !== key) endHand();
  if (key && !hand) hand = makeHand(key, k);
  if (!hand) return place.replaceChildren();
  $('.wt-hand-left', hand.box).textContent = t('wt.hand.left', { n: Math.max(1, Math.ceil((run.devices[k].waitUntil - Date.now()) / 60_000)) });
  if (place.firstChild === hand.box) return undefined;
  place.replaceChildren(hand.box);
  return watch();
}

function makeHand(key, k) {
  const { id, steps, devices } = run;
  const d = devices[k];
  const over = el('div', { className: 'overlay wt-over', role: 'status' });
  const cover = (text, button) => {
    over.hidden = !text;
    over.replaceChildren(...[text && el('p', { textContent: text }), button].filter(Boolean));
  };
  const screen = new LiveScreen({
    device: { ...d, hasTouch: ctx.devices().find((x) => x.id === d.id)?.hasTouch === true },
    hand: { run: id, k },
    label: t('wt.hand.screen', { name: d.name }),
    on: (e) => {
      if (e.frame) cover(null);
      else if (e.options) showOptions(e.options, screen);
      else if (e.lost && !sent) cover(t('wt.hand.lost'), btn(t('wt.hand.show'), () => (cover(t('wt.rec.opening')), screen.again()), 'primary'));
    },
  });
  let sent = false;
  const answer = (ok) => async () => {
    sent = goOn.disabled = no.disabled = true;
    cover(t('wt.hand.going'));
    try {
      setRun(await api(`/runs/${id}/hand/${k}`, { method: 'POST', body: { ok } }));
    } catch (err) {
      fail(err);
      if (err.code !== 'wt_not_waiting') sent = goOn.disabled = no.disabled = false;
      if (!sent) cover(null);
    }
  };
  const goOn = btn(t('wt.hand.ok'), answer(true), 'primary', 'check');
  const no = btn(t('wt.hand.no'), answer(false));
  cover(t('wt.rec.opening'));
  const box = card(t('wt.hand.title', { name: d.name }), [
    el('div', { className: `wt-cols wt-hand-cols ${d.category}` }, [
      el('div', { className: 'wt-stage' }, [screen.box, over, el('div', { className: 'wt-options', hidden: true })]),
      el('div', { className: 'wt-hand-side' }, [
        el('p', { className: 'wt-byhand', textContent: steps[d.results.length]?.text || '' }),
        note(t('wt.hand.lead')),
        el('div', { className: 'sc-actions' }, [goOn, no]),
        note('', 'wt-hand-left'),
      ]),
    ]),
  ], { ico: 'play', cls: 'wt-hand-card' });
  return { key, k, box, screen };
}

let hero = null;
let stopBtn;
/* ---- The film of a device ---- */

function endFilm() {
  film?.player.close();
  film = null;
}

/** Outside of what is drawn again and again, so that it goes on playing. */
function filmOf(d, k) {
  const key = d.film && finished(d) ? [run.id, k, getLocale()].join() : null;
  if (film && film.key !== key) endFilm();
  if (key && !film) {
    const id = run.id;
    const mine = (film = { key, on: false, player: null });
    mine.player = filmPlayer({
      load: async () => {
        const res = await serverFetch(`/api/webtest/runs/${id}/film/${k}`);
        if (!res.ok) throw new Error(t('wt.film.gone'));
        return res.arrayBuffer();
      },
      frames: d.film.frames,
      results: d.results,
      byHand: (i) => run?.steps[i]?.type === 'manual',
      viewport: d.viewport,
      onError: fail,
      onStep: (i, started) => {
        if (film !== mine || !run) return;
        look = { ...look, step: i, chosen: true };
        if (started && !mine.on) {
          mine.on = true;
          return drawRun();
        }
        // Only what changes: drawing the list again would let go of the slider.
        for (const [n, row] of [...ctx.root.querySelectorAll('.wt-out li')].entries()) {
          row.classList.toggle('sel', n === i);
          row.querySelector('button')?.setAttribute('aria-pressed', String(n === i));
        }
        $('.wt-shot figcaption', ctx.root).textContent = filmLine(i);
        drawn.run = JSON.stringify([run, look]);
      },
    });
  }
  return film;
}
const filmLine = (i) => (run.steps[i].type === 'manual' ? t('wt.film.manual', { n: i + 1 }) : t('wt.film.line', { n: i + 1, total: run.steps.length, step: stepText(run.steps[i]) }));

let againBtn;
function drawRun() {
  const box = $('.wt-result', ctx.root);
  drawHand();
  if (!run) return box.replaceChildren();
  const running = run.status === 'running';
  const total = run.devices.length;
  const passed = run.devices.filter((d) => d.status === 'pass').length;
  const skipping = run.devices.filter(skippedOn).length;
  if (!hero || !box.contains(hero.box)) {
    const id = run.id;
    stopBtn = btn(t('wt.res.stop'), () => api(`/runs/${id}`, { method: 'DELETE' }).then(setRun, fail), 'danger');
    againBtn = btn(t('wt.res.again'), () => {
      const test = data.tests.find((x) => x.id === run.testId);
      if (test) openPlay(test);
      else toast(t('err.wt_test_gone'));
    }, 'primary', 'play');
    hero = resultHero({ chips: [['globe', hostOf(run.start)], ['clock', when(run.createdAt)], ['list', t('wt.test.info', { host: '', n: run.steps.length }).replace(/^ · /, '')]], actions: [stopBtn, againBtn, btn(t('wt.res.close'), closeRun)] });
    box.replaceChildren(hero.box, el('section', { className: 'sc-card wt-devices' }));
    drawn.run = '';
  }
  stopBtn.hidden = !running;
  againBtn.hidden = running;
  const steps = run.devices.reduce((n, d) => n + (finished(d) ? run.steps.length : d.results.length), 0);
  const word = running ? 'running' : run.status === 'cancelled' ? 'cancelled' : run.pass ? 'pass' : 'fail';
  hero.set({
    level: running || word === 'cancelled' ? 'none' : word,
    ico: running ? 'play' : 'clock',
    word: t(`wt.res.${word}`),
    title: run.name,
    status: running ? t('wt.res.doing', { done: run.devices.filter(finished).length, total }) : `${t('wt.res.line', { passed, total })}${skipping ? ` · ${t('wt.res.skipping', { n: skipping })}` : ''}`,
    progress: running ? steps / (run.steps.length * total) : null,
  });
  const now = JSON.stringify([run, look]);
  if (drawn.run === now) return undefined;
  drawn.run = now;
  return drawDevicesOf($('.wt-devices', box));
}

const STATE_ICON = { pass: 'check', fail: 'cross', error: 'alert', cancelled: 'cross', pending: 'clock', running: 'play', waiting: 'alert' };

const skippedOn = (d) => d.results.filter((r) => r.skipped).length;

/** Under the steps of a device that stopped at something the website hides there: let the test go on without it. */
function skipOffer(d) {
  const i = d.results.length - 1;
  const step = run.steps[i];
  if (!finished(d) || d.results[i]?.code !== 'hidden' || !canSkip(step)) return null;
  if (allowed.has(`${run.id} ${i}`)) return el('div', { className: 'wt-offer', role: 'status' }, [note(t('wt.skip.done', { n: i + 1 }))]);
  const id = run.id;
  const allow = btn(t('wt.skip.allow'), async () => {
    allow.disabled = true;
    try {
      const test = await api(`/tests/${run.testId}`);
      const same = (a, b) => JSON.stringify({ ...a, maySkip: 0 }) === JSON.stringify({ ...b, maySkip: 0 });
      if (!test.steps[i] || !same(test.steps[i], step)) throw new Error(t('wt.skip.changed'));
      test.steps[i].maySkip = true;
      const saved = await api('/tests', { method: 'POST', body: test });
      if (!saved.steps[i].maySkip) throw new Error(t('wt.old')); // a server from before this existed leaves it out
      allowed.add(`${id} ${i}`);
      drawn.run = '';
      await refresh();
    } catch (err) {
      allow.disabled = false;
      fail(err);
    }
  }, 'small');
  return el('div', { className: 'wt-offer' }, [note(t('wt.skip.lead', { n: i + 1 })), allow]);
}
const allowed = new Set(); // "run step": allowed from this result, which itself stays as it was

function pickStep(i) {
  look.step = i;
  if (film) {
    film.on = false; // its screenshot, sharper than the film
    film.player.goTo(i);
  }
  drawRun();
}

function drawDevicesOf(box) {
  const active = document.activeElement;
  const focus = box.contains(active) ? active.dataset.key : null;
  const keyed = (node, key) => ((node.dataset.key = key), node);
  const d = run.devices[look.device];
  const tabs = el('div', { className: 'wt-tabs', role: 'tablist', ariaLabel: t('wt.res.devices') }, run.devices.map((x, k) => {
    const engine = `${ENGINES[x.engine]}${x.engineVersion ? ` ${x.engineVersion.split('.')[0]}` : ''}`;
    return keyed(el('button', { type: 'button', role: 'tab', ariaSelected: String(k === look.device), className: `wt-tab ${x.status}`, onclick: () => (endFilm(), (look = { device: k, step: null, chosen: true }), drawRun()) }, [
      icon(STATE_ICON[x.status]),
      el('span', {}, [el('strong', { textContent: x.name }), el('small', { textContent: engine }), el('small', { className: 'wt-state', textContent: `${t(`wt.dev.${x.status}`)}${x.status === 'pending' ? '' : ` · ${t('wt.res.steps', { done: x.results.filter((r) => r.ok && !r.skipped).length, total: run.steps.length })}`}${skippedOn(x) ? ` · ${t('wt.res.skipped', { n: skippedOn(x) })}` : ''}` })]),
    ]), `d${k}`);
  }));

  const at = look.step ?? Math.max(0, d.results.length - 1);
  const list = el('ol', { className: 'mb-steps mb-result wt-out' }, run.steps.map((s, i) => {
    const r = d.results[i];
    const now = ['running', 'waiting'].includes(d.status) && i === d.results.length;
    const state = r ? (r.skipped ? 'skip' : r.ok ? 'ok' : 'bad') : now ? 'now' : 'skip';
    const why = r && !r.ok && t(`wt.why.${r.code}`, r.params);
    const info = r?.note && t(`wt.info.${r.note}`, r);
    const text = el('span', { className: 'mb-step-text' }, [stepText(s), why && el('small', { textContent: why }), info && el('small', { className: 'wt-info', textContent: info }), now && d.status === 'waiting' && el('small', { className: 'wt-info', textContent: t('wt.dev.waiting') }), !r && finished(d) && el('small', { textContent: t('wt.res.notRun') })]);
    const children = [el('i', { textContent: { ok: '✓', bad: '✕', now: '…', skip: r?.skipped ? '–' : '·' }[state] }), text, r && el('small', { className: 'num', textContent: seconds(r.ms) })];
    const row = r ? keyed(el('button', { type: 'button', ariaPressed: String(i === at), onclick: () => pickStep(i) }, children), `s${i}`) : el('span', { className: 'wt-row' }, children);
    return el('li', { className: `${state}${r && i === at ? ' sel' : ''}` }, [row]);
  }));

  const r = d.results[at];
  const movie = filmOf(d, look.device);
  const src = r?.shot && `/api/webtest/runs/${run.id}/shot/${look.device}/${at}`;
  const shot = el('figure', { className: `wt-shot ${d.category}` }, [
    movie?.player.box, // above the picture: below one of a phone it would be off the screen
    movie?.on
      ? movie.player.canvas
      : src
      ? el('a', { href: src, target: '_blank', rel: 'noopener' }, [el('img', { src, width: d.viewport.width, height: d.viewport.height, alt: t('wt.res.shot', { n: at + 1 }) })])
      : el('p', { className: 'sc-note', textContent: r ? t('wt.res.noShot') : d.status === 'pending' ? t('wt.res.waiting') : d.status === 'running' || d.status === 'waiting' ? t('wt.res.opening') : t('wt.res.noShot') }),
    (src || movie?.on) && el('figcaption', { textContent: movie?.on ? filmLine(at) : t('wt.res.shot', { n: at + 1 }) }),
  ].filter(Boolean));

  const seen = (key, items, line) => items.length > 0 && el('details', {}, [el('summary', { textContent: t(key, { n: items.length }) }), el('ul', {}, items.map((x) => el('li', { textContent: `${t('wt.res.at', { n: x.step + 1 })}: ${line(x)}` })))]);
  const extra = [seen('wt.res.errors', d.errors, (x) => x.text), seen('wt.res.failures', d.failures, (x) => `${x.status} ${x.url}`)].filter(Boolean);
  box.replaceChildren(
    ...[
      tabs,
      d.error && note(d.error, 'over'),
      el('div', { className: `wt-detail ${d.viewport.width > d.viewport.height ? 'wide' : 'tall'}` }, [el('div', {}, [list, skipOffer(d)].filter(Boolean)), shot]),
      extra.length && el('div', { className: 'wt-extra' }, [note(t('wt.res.info')), ...extra]),
    ].filter(Boolean),
  );
  if (focus) box.querySelector(`[data-key="${focus}"]`)?.focus({ preventScroll: true });
}
