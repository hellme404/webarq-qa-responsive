/* Mobile App module, "Record & replay": record steps on the phone, edit and save them as a test, play
 * it back and look at the result step by step. Without an open device, tests and results can still be
 * looked at and edited. Passwords are asked for at every run and never kept. */

import { t } from './i18n.js';
import { el, toast, openModal, confirmDialog, historyList } from './dom.js';
import { iconText } from './icons.js';

let m = null; // given by mobile.js: { api, call, errorText, device(), apps(), redraw() }
let tests = [];
let runs = [];
let runsInfo = null;
let run = null; // the result shown
let draft = null; // { id?, name, pkg, steps } in the editor

export function initTests(o) {
  m = o;
}

const when = (ms) => new Date(ms).toLocaleString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const heading = (ico, text) => el('h3', { className: 'has-ico' }, iconText(ico, text));
const btn = (label, onclick, cls = '') => el('button', { type: 'button', className: `btn ${cls}`, textContent: label, onclick });
const fail = (err) => toast(err.message);

export async function refreshTests() {
  try {
    const [a, b] = await Promise.all([m.api('/mobile/tests'), m.api('/mobile/runs')]);
    tests = a.tests;
    runs = b.runs;
    runsInfo = b.history;
    m.redraw();
  } catch {
    /* the server is away: what is on the page stays */
  }
}

/** The result of one recorded test, for the next time the page is drawn. */
export const showRun = async (id) => void (run = await m.api(`/mobile/runs/${id}`));

/** The device was opened (again): a run that goes on is shown. */
export function testsState(state) {
  if (state.run) run = state.run;
}
export function onRun(next) {
  const was = run?.id === next.id ? run.status : 'running';
  run = next;
  if (was === 'running' && next.status === 'done') toast(t(next.pass ? 'mb.run.toast.pass' : 'mb.run.toast.fail', { name: next.name }), next.pass ? 'info' : 'error');
  if (next.status !== 'running') refreshTests();
}

/* ---------------- Steps in words ---------------- */

function swipeDirection(s) {
  const dx = s.x2 - s.x;
  const dy = s.y2 - s.y;
  return Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : dy > 0 ? 'down' : 'up';
}
export function stepText(s) {
  switch (s.type) {
    case 'launch':
      return t(s.clear ? 'mb.step.launchClear' : 'mb.step.launch', { pkg: s.pkg });
    case 'tap':
    case 'long': {
      const what = s.sel ? s.sel.label || s.sel.value : t('mb.step.pos', { x: Math.round(s.x * 100), y: Math.round(s.y * 100) });
      return `${t(`mb.step.${s.type}`, { what })}${s.sel?.index ? ` ${t('mb.step.nth', { n: s.sel.index + 1 })}` : ''}`;
    }
    case 'swipe':
      return t(`mb.step.swipe.${swipeDirection(s)}`);
    case 'text':
      return s.secret ? t('mb.step.secret', { name: s.secret }) : t('mb.step.text', { text: s.text });
    case 'key': {
      const name = t(`mb.key.${s.key}`);
      return t('mb.step.key', { key: name === `mb.key.${s.key}` ? s.key : name });
    }
    case 'link':
      return t('mb.step.link', { url: s.url });
    case 'wait':
      return t('mb.step.wait', { s: s.ms / 1000 });
    default:
      return t(`mb.step.${s.type}`, { text: s.text });
  }
}

/* ---------------- Panel ---------------- */

/** @returns {Node[]} the content of the tab (or of the page, without a device) */
export function testsPanel() {
  const d = m.device();
  if (d?.recording) return [recordingCard(d.recording)];
  if (draft) return [editorCard()];
  return [
    el('div', { className: 'sc-card' }, [
      heading('record', t('mb.test.saved')),
      el('p', { className: 'sc-note', textContent: t(d ? 'mb.test.lead' : 'mb.test.needDevice') }),
      el('div', { className: 'mb-tests' }, tests.length ? tests.map(testRow) : [el('p', { className: 'sc-empty', textContent: t('mb.test.none') })]),
      d && el('div', { className: 'sc-actions' }, [btn(t('mb.test.record'), startRecording, 'primary')]),
    ]),
    run && runCard(),
    historyCard(),
  ].filter(Boolean);
}

function testRow(x) {
  const d = m.device();
  return el('div', { className: 'mb-row' }, [
    el('div', { className: 'mb-row-main' }, [el('strong', { textContent: x.name }), el('small', { textContent: [t('mb.test.meta', { n: x.steps }), x.pkg, when(x.updatedAt)].filter(Boolean).join(' · ') })]),
    d && Object.assign(btn(t('mb.test.play'), () => play(x), 'small primary'), { disabled: run?.status === 'running' }),
    btn(t('mb.test.edit'), () => edit(x.id), 'small'),
    btn(t('mb.test.delete'), () => remove(x), 'small danger'),
  ]);
}

function historyCard() {
  const box = el('div', { className: 'sc-history' });
  historyList(box, {
    items: runs,
    activeId: run?.id,
    info: runsInfo,
    empty: t('mb.test.noRuns'),
    render: (h) => [el('strong', { textContent: h.name }), el('small', { textContent: when(h.createdAt) }), el('small', { className: h.pass ? 'mb-pass' : h.status === 'done' ? 'mb-fail' : '', textContent: outcome(h) }), el('small', { textContent: `${h.device} · Android ${h.android}` })],
    describe: (h) => `${h.name}, ${when(h.createdAt)}`,
    onOpen: (h) =>
      m
        .api(`/mobile/runs/${h.id}`)
        .then((r) => ((run = r), m.redraw()))
        .catch(fail),
    onDelete: async (h) => {
      await m.api(`/mobile/runs/${h.id}`, { method: 'DELETE' });
      if (run?.id === h.id) run = null;
      await refreshTests();
    },
  });
  return el('div', { className: 'sc-card' }, [heading('history', t('mb.test.history')), box]);
}

/** Of a full result or of a line in the history. */
function outcome(r) {
  const passed = typeof r.passed === 'number' ? r.passed : r.results.filter((x) => x.ok).length;
  const total = typeof r.steps === 'number' ? r.steps : r.steps.length;
  if (r.status === 'running') return t('mb.run.running', { n: Math.min(total, passed + 1), total });
  if (r.status === 'cancelled') return t('mb.run.stopped');
  if (r.pass) return `✓ ${t('mb.run.pass')}`;
  return `✕ ${r.stop ? m.errorText(r.stop) : t('mb.run.fail', { n: Math.min(total, passed + 1) })}`;
}

/* ---------------- Recording ---------------- */

async function startRecording() {
  try {
    run = run?.status === 'running' ? run : null;
    m.device().recording = (await m.call('record')).recording;
    m.redraw();
  } catch (err) {
    fail(err);
  }
}

let checkDraft = '';
function recordingCard(rec) {
  const input = el('input', { type: 'text', className: 'sc-input', placeholder: t('mb.test.seePh'), value: checkDraft, oninput: () => (checkDraft = input.value) });
  input.dataset.keep = 'check';
  const check = async (type) => {
    const text = input.value.trim();
    if (!text) return input.focus();
    try {
      const { ok } = await m.call('check', { text, type });
      checkDraft = '';
      toast(t(ok ? 'mb.test.checkOk' : 'mb.test.checkBad'), ok ? 'info' : 'error');
      m.redraw();
    } catch (err) {
      fail(err);
    }
  };
  input.addEventListener('keydown', (e) => e.key === 'Enter' && check('see'));
  const stop = btn(
    t('mb.test.stop'),
    async () => {
      stop.disabled = true;
      try {
        const { steps, pkg } = await m.call('recordStop');
        m.device().recording = null;
        if (steps.length) draft = { name: '', pkg, steps };
        else toast(t('mb.test.empty'));
        m.redraw();
      } catch (err) {
        stop.disabled = false;
        fail(err);
      }
    },
    'primary',
  );
  return el('div', { className: 'sc-card mb-recording' }, [
    el('h3', {}, [el('i', { className: 'mb-dot' }), t('mb.test.recording')]),
    el('p', { className: 'sc-note', textContent: t('mb.test.slow') }),
    el('ol', { className: 'mb-steps' }, rec.steps.length ? rec.steps.map((s) => el('li', { textContent: stepText(s) })) : [el('li', { className: 'mb-empty', textContent: t('mb.test.noSteps') })]),
    el('div', { className: 'sc-row' }, [input, btn(t('mb.test.see'), () => check('see')), btn(t('mb.test.gone'), () => check('gone'))]),
    el('div', { className: 'sc-actions mb-end' }, [stop]),
  ]);
}

/* ---------------- Editor ---------------- */

async function edit(id) {
  try {
    draft = await m.api(`/mobile/tests/${id}`);
    m.redraw();
  } catch (err) {
    fail(err);
  }
}

const ADD = {
  see: (v) => ({ type: 'see', text: v }),
  gone: (v) => ({ type: 'gone', text: v }),
  wait: (v) => ({ type: 'wait', ms: Number(v.replace(',', '.')) * 1000 || 1000 }),
  text: (v) => ({ type: 'text', text: v }),
  back: () => ({ type: 'key', key: 'back' }),
  link: (v) => ({ type: 'link', url: v }),
  launch: (v) => ({ type: 'launch', pkg: v }),
};
let addType = 'see';

function editorCard() {
  const name = el('input', { type: 'text', className: 'sc-input', value: draft.name, placeholder: t('mb.test.name'), maxLength: 120, oninput: () => (draft.name = name.value) });
  name.setAttribute('aria-label', t('mb.test.name'));
  const icon = (label, char, onclick, disabled) => {
    const b = el('button', { type: 'button', className: 'icon-btn sm', textContent: char, title: label, disabled: !!disabled, onclick });
    b.setAttribute('aria-label', label);
    return b;
  };
  const { steps } = draft;
  const move = (i, to) => {
    steps.splice(to, 0, ...steps.splice(i, 1));
    m.redraw();
  };
  const list = steps.map((s, i) => {
    const clear = s.type === 'launch' && el('input', { type: 'checkbox', checked: s.clear, onchange: () => ((s.clear = clear.checked), m.redraw()) });
    return el('li', {}, [
      el('span', { className: 'mb-step-text', textContent: stepText(s) }),
      clear && el('label', { className: 'toggle' }, [clear, t('mb.test.clear')]),
      el('span', { className: 'mb-step-tools' }, [
        icon(t('mb.test.up'), '↑', () => move(i, i - 1), i === 0),
        icon(t('mb.test.down'), '↓', () => move(i, i + 1), i === steps.length - 1),
        icon(t('mb.test.remove'), '×', () => (steps.splice(i, 1), m.redraw())),
      ]),
    ]);
  });
  const type = el('select', { onchange: () => ((addType = type.value), (value.hidden = addType === 'back')) }, Object.keys(ADD).map((k) => el('option', { value: k, textContent: t(`mb.type.${k}`), selected: k === addType })));
  const value = el('input', { type: 'text', className: 'sc-input', hidden: addType === 'back' });
  value.setAttribute('aria-label', t('mb.test.add'));
  const add = () => {
    const v = value.value.trim();
    if (!v && addType !== 'back') return value.focus();
    steps.push(ADD[addType](v));
    m.redraw();
  };
  value.addEventListener('keydown', (e) => e.key === 'Enter' && add());
  const save = btn(
    t('mb.test.save'),
    async () => {
      save.disabled = true;
      try {
        const saved = await m.api('/mobile/tests', { body: { id: draft.id, name: draft.name, pkg: draft.pkg, steps } });
        draft = null;
        toast(t('mb.test.savedToast', { name: saved.name }), 'info');
        await refreshTests();
      } catch (err) {
        save.disabled = false;
        fail(err);
      }
    },
    'primary',
  );
  const discard = async () => {
    if (!draft.id && !(await confirmDialog({ title: t('mb.test.discard'), text: t('mb.test.discardAsk'), ok: t('mb.test.discard') }))) return;
    draft = null;
    m.redraw();
  };
  return el('div', { className: 'sc-card' }, [
    el('div', { className: 'sc-row' }, [name]),
    el('ol', { className: 'mb-steps mb-edit' }, list),
    el('div', { className: 'sc-row' }, [type, value, btn(t('mb.test.add'), add)]),
    el('div', { className: 'sc-actions mb-end' }, [btn(t(draft.id ? 'confirm.cancel' : 'mb.test.discard'), discard), save]),
  ]);
}

async function remove(x) {
  if (!(await confirmDialog({ title: t('mb.test.delete'), text: t('mb.test.deleteAsk', { name: x.name }), ok: t('mb.test.delete') }))) return;
  await m.api(`/mobile/tests/${x.id}`, { method: 'DELETE' }).catch(fail);
  refreshTests();
}

/* ---------------- Play back ---------------- */

async function play(x) {
  const secrets = x.secrets.length ? await askSecrets(x.secrets) : {};
  if (!secrets) return;
  try {
    await m.call('replay', { testId: x.id, secrets });
  } catch (err) {
    fail(err);
  }
}

export function askSecrets(names) {
  return new Promise((resolve) => {
    let answer = null;
    const box = openModal({ title: t('mb.test.secretTitle'), className: 'confirm-modal', onClose: () => resolve(answer) });
    const inputs = names.map((name) => el('input', { type: 'password', name, autocomplete: 'off', required: true }));
    const form = el('form', { className: 'mb-secrets' }, [
      el('p', { className: 'confirm-text', textContent: t('mb.test.secretLead') }),
      ...inputs.map((i) => el('label', {}, [i.name, i])),
      el('div', { className: 'confirm-actions' }, [btn(t('confirm.cancel'), () => box.close()), el('button', { type: 'submit', className: 'btn primary', textContent: t('mb.test.play') })]),
    ]);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      answer = Object.fromEntries(inputs.map((i) => [i.name, i.value]));
      box.close();
    });
    box.body.append(form);
    inputs[0].focus();
  });
}

function runCard() {
  const running = run.status === 'running';
  const steps = run.steps.map((s, i) => {
    const r = run.results[i];
    const now = running && i === run.results.length;
    const state = r ? (r.ok ? 'ok' : 'bad') : now ? 'now' : 'skip';
    const notes = [r?.fail && m.errorText(r.fail), r?.how === 'position' && t('mb.run.position'), !r && !running && t('mb.run.notRun')].filter(Boolean);
    return el('li', { className: state }, [
      el('i', { textContent: { ok: '✓', bad: '✕', now: '…', skip: '·' }[state] }),
      el('span', { className: 'mb-step-text' }, [stepText(s), ...notes.map((n) => el('small', { textContent: n }))]),
      r && el('small', { className: 'num', textContent: `${(r.ms / 1000).toFixed(1)} s` }),
      r?.shot && el('a', { href: `/api/mobile/runs/${run.id}/shot/${i}`, target: '_blank', rel: 'noopener' }, [el('img', { src: `/api/mobile/runs/${run.id}/shot/${i}`, alt: stepText(s), loading: 'lazy' })]),
    ]);
  });
  return el('div', { className: `sc-card mb-run ${running ? '' : run.pass ? 'pass' : 'fail'}` }, [
    el('div', { className: 'sc-progress-top' }, [
      el('strong', { textContent: run.name }),
      el('span', { className: run.pass ? 'mb-pass' : running ? '' : 'mb-fail', textContent: outcome(run) }),
      el('span', { className: 'sc-meta', textContent: [`${run.device.name} · Android ${run.device.android}`, run.app && `${run.pkg} ${run.app}`, when(run.createdAt)].filter(Boolean).join(' · ') }),
      running && m.device() ? btn(t('mb.test.stopRun'), () => m.call('replayStop').catch(fail), 'small danger') : btn(t('mb.run.close'), () => ((run = null), m.redraw()), 'small'),
    ]),
    el('ol', { className: 'mb-steps mb-result' }, steps),
    ...run.crashes.map((c) => el('details', { className: 'mb-crash' }, [el('summary', { textContent: `${t(`mb.crash.${c.type}`)}: ${c.title}` }), el('pre', { textContent: c.text })])),
  ]);
}

export const savedTests = () => tests;
export const testsBadge = () => (run?.status === 'running' ? `${run.results.length}/${run.steps.length}` : null);
