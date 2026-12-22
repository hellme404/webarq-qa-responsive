/* API Testing module: collections of requests on the left, open tabs with a request and its answer on
 * the right, as testers know it from Postman. This file is the frame: the list, the tabs, saving, and
 * the dialogs. The parts: api-model (a request, variables), api-convert (Postman files, cURL), api-state
 * (what is stored where), api-run and api-script (sending, scripts), api-fields, api-editor, api-response
 * and api-runner (what is on screen). */

import './api-strings.js';
import { t, getLocale } from './i18n.js';
import { confirmDialog, downloadBlob, el, hostOf, keepFresh, openModal, safeName, toast } from './dom.js';
import { authOf, blankRequest, findItem, walk } from './api-model.js';
import { envToPostman, readImport, toCode, toPostman } from './api-convert.js';
import { changeCollection, currentOf, deleteCollection, deleteEnvironment, environment, forgetHistory, getterFor, isSecret, onChange, readTabs, refresh, remember, saveEnvChoice, saveEnvironment, saveLayout, saveOpen, saveTabs, scopesFor, setCurrent, sortedCollections, state } from './api-state.js';
import { TRASH, closeMenu, iconButton, openMenu, svg, tabRow } from './api-fields.js';
import { askOverwrite, environmentEditor, ownerEditor, requestEditor } from './api-editor.js';
import { copy, renderResponse } from './api-response.js';
import { requestsOf, runnerPage } from './api-runner.js';
import { openCookies } from './api-cookies.js';
import { execute } from './api-run.js';
import { warmScripts } from './api-script.js';

export const API_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 7l-5 5 5 5M16 7l5 5-5 5M13.5 5l-3 14"/></svg>';
const D = {
  chevron: 'M9 6l6 6-6 6',
  folder: 'M3 6h6l2 2h10v11H3z',
  box: 'M12 3l8 4.5v9L12 21l-8-4.5v-9zM4 7.5l8 4.5 8-4.5M12 12v9',
  env: 'M4 6h16M4 12h16M4 18h16M8 4v4M16 10v4M10 16v4',
  history: 'M4 12a8 8 0 1 0 2.5-5.8L4 8.5M4 4v4.5h4.5M12 8v4.5l3 1.8',
  plus: 'M12 5v14M5 12h14',
  import: 'M12 4v10M8 10l4 4 4-4M4 15v5h16v-5',
  dots: 'M5 12h.01M12 12h.01M19 12h.01',
  close: 'M6 6l12 12M18 6L6 18',
  code: 'M8 7l-5 5 5 5M16 7l5 5-5 5',
  eye: 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z',
  panel: 'M3 5h18v14H3zM9 5v14',
  example: 'M6 3h8l4 4v14H6zM14 3v4h4M9 13h6M9 17h4',
  globe: 'M12 3a9 9 0 1 0 0 18 9 9 0 0 0 0-18zM3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z',
};

let root;
let visible = () => false;
let parts = null; // the frame, once it is built
let side = 'collections';
let filter = '';
let tabs = [];
let activeId = '';
let tabSeq = 0;

const active = () => tabs.find((x) => x.id === activeId) || null;
const clone = (x) => structuredClone(x);
const uid = () => `t${Date.now().toString(36)}${++tabSeq}`;

/* ================================================================== */
/* Tabs                                                                */
/* ================================================================== */

/** What of an item is edited in a tab. */
const draftOf = (x) => {
  if (x.type === 'request') {
    const { id, rev, type, examples, ...rest } = clone(x);
    return blankRequest({ ...rest, id });
  }
  return { name: x.name, docs: x.docs, auth: clone(x.auth), scripts: clone(x.scripts), ...(x.vars ? { vars: clone(x.vars) } : {}) };
};
const stamp = (draft) => JSON.stringify({ ...draft, examples: undefined, id: undefined });
const dirty = (tab) => tab.kind !== 'run' && (tab.saved === null ? stamp(tab.draft) !== tab.origin && !!(tab.draft.url || tab.draft.body.mode !== 'none' || tab.draft.headers.length) : stamp(tab.draft) !== tab.saved);

/** Where the saved version of a tab is: { collection, item, above }, all optional. */
function placeOf(tab) {
  const collection = state.collections.get(tab.collectionId) || null;
  const at = collection && tab.itemId ? findItem(collection.items, tab.itemId) : null;
  return { collection, item: at?.item || null, above: at?.above || [] };
}

let saving;
function keepTabs() {
  clearTimeout(saving);
  saving = setTimeout(writeTabs, 300);
}
const writeTabs = () => saveTabs({ activeId, tabs: tabs.map(({ id, kind, preview, collectionId, itemId, envId, draft, saved, base, view, origin }) => ({ id, kind, preview, collectionId, itemId, envId, draft, saved, base, view, origin })) });

function addTab(tab, { preview = false } = {}) {
  const x = { id: uid(), view: {}, res: {}, saved: null, base: null, ...tab, preview };
  const old = preview ? tabs.findIndex((y) => y.preview && !dirty(y) && !y.running) : -1;
  if (old >= 0) tabs.splice(old, 1, x);
  else tabs.splice(tabs.findIndex((y) => y.id === activeId) + 1 || tabs.length, 0, x);
  show(x.id);
  return x;
}

function show(id) {
  activeId = id;
  keepTabs();
  drawTabs();
  drawPage();
  drawSide();
  parts?.root.classList.remove('side-open');
}

function openRequest(collectionId, itemId, { preview = true, example = null } = {}) {
  let tab = tabs.find((x) => x.kind === 'request' && x.itemId === itemId);
  if (tab) {
    if (!preview) tab.preview = false;
  } else {
    const { item } = placeOf({ collectionId, itemId });
    if (!item) return null;
    tab = { kind: 'request', collectionId, itemId, draft: draftOf(item), base: item.rev };
    tab.saved = stamp(tab.draft);
    if (!item.url.includes('?') && item.body.mode !== 'none') tab.view = { sub: 'body' }; // what is worth seeing first
    tab = addTab(tab, { preview });
  }
  if (example) {
    tab.example = example.name;
    tab.result = { answer: { ...example, text: example.body, size: null, tls: null, timing: null, request: { method: tab.draft.method, url: tab.draft.url, headers: [] } }, tests: [], logs: [] };
    tab.res = {};
  }
  show(tab.id);
  return tab;
}

function openOwner(collectionId, itemId = null, sub) {
  let tab = tabs.find((x) => (itemId ? x.kind === 'folder' && x.itemId === itemId : x.kind === 'collection' && x.collectionId === collectionId));
  if (!tab) {
    const { collection, item } = placeOf({ collectionId, itemId });
    const x = itemId ? item : collection;
    if (!x) return;
    tab = { kind: itemId ? 'folder' : 'collection', collectionId, itemId, draft: draftOf(x), base: x.rev };
    tab.saved = stamp(tab.draft);
    tab = addTab(tab);
  }
  if (sub) tab.view.sub = sub;
  show(tab.id);
}

function openEnvironment(envId) {
  const e = envId === 'globals' ? state.globals : state.environments.find((x) => x.id === envId);
  if (!e) return;
  const tab = tabs.find((x) => x.kind === 'env' && x.envId === envId);
  if (tab) return show(tab.id);
  const draft = { name: e.name, vars: clone(e.vars) };
  addTab({ kind: 'env', envId, draft, saved: stamp(draft), base: e.rev });
}

function openRunner(collectionId, itemId = null) {
  const tab = tabs.find((x) => x.kind === 'run' && x.collectionId === collectionId && (x.itemId || null) === itemId);
  if (tab) return show(tab.id);
  addTab({ kind: 'run', collectionId, itemId, draft: {} });
}

const newRequest = () => {
  const tab = addTab({ kind: 'request', draft: blankRequest() });
  parts.page.querySelector('.ap-url input')?.focus();
  return tab;
};

async function closeTab(tab) {
  if (dirty(tab) && !(await confirmDialog({ title: t('api.close.title'), text: t('api.close.text', { name: tabName(tab) }), ok: t('api.close.ok') }))) return;
  tab.abort?.abort();
  tab.run?.busy?.abort();
  const i = tabs.indexOf(tab);
  tabs = tabs.filter((x) => x !== tab);
  if (activeId === tab.id) activeId = (tabs[i] || tabs[i - 1])?.id || '';
  show(activeId);
}

function tabName(tab) {
  if (tab.kind === 'env') return tab.envId === 'globals' ? t('api.globals') : tab.draft.name;
  if (tab.kind === 'run') {
    const { collection, item } = placeOf(tab);
    return t('api.run.title', { name: (tab.itemId ? item : collection)?.name || '?' });
  }
  return tab.draft.name || (tab.kind === 'request' && tab.draft.url ? shortUrl(tab.draft.url) : t('api.untitled'));
}

const TAB_ICONS = { folder: D.folder, collection: D.box, env: D.env, run: 'M8 5l11 7-11 7z' };

function drawTabs() {
  if (!parts) return;
  const bar = parts.tabs;
  const at = bar.scrollLeft;
  bar.replaceChildren(...tabs.map((tab) => {
    const name = tabName(tab);
    const close = el('button', { type: 'button', className: 'ap-tab-x', title: t('api.close'), onclick: () => closeTab(tab) }, [svg(D.close, 12)]);
    close.setAttribute('aria-label', `${t('api.close')}: ${name}`);
    const open = el('button', { type: 'button', className: 'ap-tab-name', title: name, onclick: () => tab.id !== activeId && show(tab.id), ondblclick: () => tab.preview && ((tab.preview = false), keepTabs(), drawTabs()) }, [tab.kind === 'request' ? el('b', { className: `ap-tag m-${tab.draft.method.toLowerCase()}`, textContent: tab.draft.method }) : svg(TAB_ICONS[tab.kind], 14), el('span', { textContent: name })]);
    open.setAttribute('role', 'tab');
    open.setAttribute('aria-selected', String(tab.id === activeId));
    const node = el('div', { className: `ap-tab${tab.id === activeId ? ' on' : ''}${tab.preview ? ' preview' : ''}${dirty(tab) ? ' dirty' : ''}`, onauxclick: (e) => e.button === 1 && closeTab(tab) }, [open, tab.running || tab.run?.busy ? el('span', { className: 'ap-spin small' }) : dirty(tab) ? el('i', { className: 'ap-dot', title: t('api.unsaved') }) : null, close]);
    return node;
  }));
  bar.scrollLeft = at;
  bar.querySelector('.ap-tab.on')?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

/** Something in the open tab was edited. */
function edited(tab) {
  if (dirty(tab)) tab.preview = false;
  keepTabs();
  drawTabs();
  const save = parts.page.querySelector('.ap-save');
  if (save) save.disabled = !dirty(tab) && !!tab.saved;
}

/* ================================================================== */
/* The page of the open tab                                            */
/* ================================================================== */

function drawPage() {
  if (!parts) return;
  closeMenu();
  const tab = active();
  if (!tab) return parts.page.replaceChildren(welcome());
  const { collection, item, above } = placeOf(tab);
  if (tab.kind === 'run') {
    const owner = tab.itemId ? item : collection;
    const list = owner ? requestsOf(owner.items, tab.itemId ? [...above, item] : []) : [];
    return parts.page.replaceChildren(pageHead(tab), owner && list.length ? runnerPage(tab, { collection, list, onState: drawTabs }) : el('p', { className: 'ap-hint pad', textContent: t('api.run.empty') }));
  }
  const change = () => edited(tab);
  if (tab.kind === 'env') {
    return parts.page.replaceChildren(pageHead(tab), environmentEditor({ id: tab.envId, draft: tab.draft }, { onChange: change, onUse: () => (chooseEnv(tab.envId), drawPage()) }));
  }
  if (tab.kind !== 'request') {
    return parts.page.replaceChildren(pageHead(tab), collection ? ownerEditor(tab, { collection, above, onChange: change, onRun: () => openRunner(tab.collectionId, tab.itemId || null) }) : el('p', { className: 'ap-hint pad', textContent: t('err.api_gone') }));
  }
  const response = el('section', { className: 'ap-response' });
  response.setAttribute('aria-label', t('api.res.title'));
  tab.drawResponse = () =>
    response.isConnected &&
    renderResponse(response, {
      result: tab.result,
      view: tab.res,
      running: tab.running,
      example: tab.example,
      onCancel: () => tab.abort?.abort(),
      onSaveExample: tab.itemId && !tab.example ? (a) => saveExample(tab, a) : null,
      onHelp: (_what, names) => variablesDialog(collection, names),
    });
  const editor = requestEditor(tab, { collection, above, onChange: change, onSend: () => send(tab), onCancel: () => tab.abort?.abort(), onCookies: openCookies, running: !!tab.running, redraw: drawPage });
  parts.page.replaceChildren(pageHead(tab), el('div', { className: 'ap-split' }, [editor, splitter(), response]));
  parts.page.style.setProperty('--ap-res', `${state.layout.response}%`);
  tab.drawResponse();
}

function pageHead(tab) {
  const { collection, item, above } = placeOf(tab);
  const crumbs = [];
  if (tab.kind !== 'env' && collection) {
    const trail = [collection, ...above];
    if (tab.kind === 'collection' || (tab.kind === 'run' && !tab.itemId)) trail.length = 0;
    for (const x of trail) crumbs.push(el('button', { type: 'button', className: 'ap-crumb', textContent: x.name, onclick: () => openOwner(collection.id, x === collection ? null : x.id) }), el('span', { className: 'ap-sep', textContent: '/' }));
  }
  const fixed = tab.kind === 'run' || tab.envId === 'globals';
  const name = fixed
    ? el('strong', { className: 'ap-name', textContent: tabName(tab) })
    : el('input', { className: 'ap-name', value: tab.draft.name, placeholder: t('api.untitled'), spellcheck: false, maxLength: 200, oninput: () => ((tab.draft.name = name.value), edited(tab)) });
  if (!fixed) name.setAttribute('aria-label', t('api.name'));
  const tools = [];
  if (tab.kind === 'request') tools.push(iconButton(D.code, t('api.code'), () => codeDialog(tab)));
  if (tab.kind !== 'run') {
    const save = el('button', { type: 'button', className: 'btn small ap-save', textContent: t('api.save'), title: t('api.saveTitle'), disabled: !dirty(tab) && !!tab.saved, onclick: () => save_(tab) });
    tools.unshift(save);
  }
  return el('header', { className: 'ap-head' }, [el('div', { className: 'ap-crumbs' }, [...crumbs, name]), el('div', { className: 'ap-head-tools' }, [tab.saved !== null && tab.kind !== 'run' && tab.kind !== 'env' && !item && tab.itemId ? el('span', { className: 'ap-hint warn', textContent: t('api.wasDeleted') }) : null, ...tools])]);
}

function splitter() {
  const bar = el('div', { className: 'ap-hsplit', tabIndex: 0 });
  bar.setAttribute('role', 'separator');
  bar.setAttribute('aria-orientation', 'horizontal');
  bar.setAttribute('aria-label', t('api.resize'));
  const set = (v) => {
    state.layout.response = Math.min(Math.max(v, 12), 85);
    parts.page.style.setProperty('--ap-res', `${state.layout.response}%`);
  };
  bar.addEventListener('pointerdown', (e) => {
    bar.setPointerCapture(e.pointerId);
    const box = bar.parentElement.getBoundingClientRect();
    const move = (m) => set(((box.bottom - m.clientY) / box.height) * 100);
    bar.addEventListener('pointermove', move);
    bar.addEventListener('lostpointercapture', () => (bar.removeEventListener('pointermove', move), saveLayout()), { once: true });
  });
  bar.addEventListener('keydown', (e) => {
    if (e.key !== 'ArrowUp' && e.key !== 'ArrowDown') return;
    e.preventDefault();
    set(state.layout.response + (e.key === 'ArrowUp' ? 5 : -5));
    saveLayout();
  });
  return bar;
}

function welcome() {
  const card = (d, title, text, run) => el('button', { type: 'button', className: 'ap-start', onclick: run }, [svg(d, 22), el('strong', { textContent: title }), el('span', { textContent: text })]);
  return el('div', { className: 'ap-welcome' }, [
    el('h2', { textContent: t('api.welcome') }),
    el('p', { textContent: t('api.welcomeText') }),
    el('div', { className: 'ap-starts' }, [card(D.plus, t('api.new.request'), t('api.new.requestText'), newRequest), card(D.import, t('api.import'), t('api.importText'), () => importDialog()), card(D.box, t('api.new.collection'), t('api.new.collectionText'), newCollection)]),
  ]);
}

/* ================================================================== */
/* Send                                                                */
/* ================================================================== */

async function send(tab) {
  if (tab.running) return;
  const { collection, above } = placeOf(tab);
  const abort = new AbortController();
  Object.assign(tab, { abort, running: Date.now(), result: null, example: null, preview: false });
  const request = tab.draft;
  const view = () => activeId === tab.id && drawPageKeepingFocus();
  drawTabs();
  view();
  try {
    tab.result = await execute(request, { collection, above, signal: abort.signal });
  } catch (err) {
    tab.result = { tests: [], logs: [], problem: { code: 'refused', text: err.message } };
  }
  tab.running = 0;
  // Failed tests first: that is what the tester has to see.
  if (tab.result.tests.some((x) => !x.pass) && !tab.result.problem) tab.res.tab = 'tests';
  else if (tab.res.tab === 'tests' && !tab.result.tests.length) tab.res.tab = 'body';
  tab.res.lang = undefined;
  const { answer, problem } = tab.result;
  if (request.url.trim() && problem?.code !== 'missing') {
    const { examples, ...kept } = clone(request);
    remember({ at: Date.now(), request: kept, status: answer?.status || 0, ms: answer?.ms || 0 });
  }
  drawTabs();
  view();
  if (side === 'history') drawSide();
}

/** Draw the page again without taking the cursor away from the tester. */
function drawPageKeepingFocus() {
  const page = parts.page;
  const was = document.activeElement;
  const fields = [...page.querySelectorAll('input, textarea, select, button')];
  const i = page.contains(was) ? fields.indexOf(was) : -1;
  const at = i >= 0 && 'selectionStart' in was ? [was.selectionStart, was.selectionEnd] : null;
  const scroll = page.querySelector('.ap-panel')?.scrollTop || 0;
  drawPage();
  const panel = page.querySelector('.ap-panel');
  if (panel) panel.scrollTop = scroll;
  if (i < 0) return;
  const now = [...page.querySelectorAll('input, textarea, select, button')][i];
  if (now?.tagName !== was.tagName) return page.querySelector('.ap-send')?.focus();
  now.focus({ preventScroll: true });
  if (at?.[0] !== null && at) {
    try {
      now.setSelectionRange(...at);
    } catch {
      /* a field without a cursor */
    }
  }
}

/* ================================================================== */
/* Save                                                                */
/* ================================================================== */

const report = (err) => toast(err.message);

async function save_(tab, force = false) {
  if (tab.kind === 'run' || tab.busy) return;
  tab.busy = true;
  const body = clone(tab.draft);
  const now = stamp(tab.draft);
  try {
    if (tab.kind === 'env') {
      const e = await saveEnvironment(tab.envId, { ...body, base: tab.base, force });
      tab.base = e.rev;
    } else if (tab.kind === 'collection') {
      // Only what was changed here: somebody else may have saved another part in the meantime.
      const was = JSON.parse(tab.saved);
      for (const k of Object.keys(body)) if (JSON.stringify(body[k]) === JSON.stringify(was[k])) delete body[k];
      const { collection } = await changeCollection(`/${tab.collectionId}`, { method: 'PATCH', body });
      tab.base = collection.rev;
    } else {
      const { item } = placeOf(tab);
      if (!item) {
        tab.busy = false;
        return saveAs(tab);
      }
      delete body.examples; // saved apart, by "save as example"
      if (tab.kind === 'request' && !body.name.trim()) body.name = tab.draft.name = item.name;
      const { collection } = await changeCollection(`/${tab.collectionId}/items/${tab.itemId}`, { method: 'PUT', body: { item: body, base: tab.base, force } });
      tab.base = findItem(collection.items, tab.itemId).item.rev;
    }
    tab.saved = now;
    toast(t('api.saved'), 'info');
  } catch (err) {
    tab.busy = false;
    if (err.code === 'api_conflict') return (await askOverwrite(tabName(tab))) && save_(tab, true);
    return report(err);
  }
  tab.busy = false;
  edited(tab);
  drawSide();
}

/** Every place a request can be put: collections and their folders, as options. */
function placeOptions() {
  const out = [];
  for (const c of sortedCollections()) {
    out.push(el('option', { value: c.id, textContent: c.name }));
    walk(c.items, (x, above) => x.type === 'folder' && out.push(el('option', { value: `${c.id}/${x.id}`, textContent: `${'\u2003'.repeat(above.length + 1)}${x.name}` })));
  }
  return out;
}

function saveAs(tab) {
  const m = openModal({ title: t('api.saveAs.title'), className: 'ap-modal' });
  const guess = tab.draft.name || shortUrl(tab.draft.url).split('?')[0].replace(/^\//, '') || t('api.untitled');
  const name = el('input', { type: 'text', value: guess, maxLength: 200 });
  const where = el('select', {}, [...placeOptions(), el('option', { value: 'new', textContent: t('api.saveAs.new') })]);
  if (tab.collectionId && state.collections.has(tab.collectionId)) where.value = tab.collectionId;
  const fresh = el('input', { type: 'text', value: '', placeholder: t('api.new.collection'), maxLength: 200 });
  const freshRow = el('label', { className: 'ap-field' }, [el('span', { textContent: t('api.saveAs.newName') }), fresh]);
  const sync = () => (freshRow.hidden = where.value !== 'new');
  where.addEventListener('change', sync);
  sync();
  const ok = el('button', { type: 'submit', className: 'btn primary', textContent: t('api.save') });
  const form = el('form', { className: 'ap-form', onsubmit: async (e) => {
    e.preventDefault();
    ok.disabled = true;
    try {
      let [collectionId, parent] = where.value.split('/');
      if (collectionId === 'new') collectionId = (await changeCollection('', { method: 'POST', body: { name: fresh.value.trim() || t('api.new.collection') } })).collection.id;
      tab.draft.name = name.value.trim() || guess;
      const { collection, itemId } = await changeCollection(`/${collectionId}/items`, { method: 'POST', body: { parent: parent || null, item: { ...clone(tab.draft), type: 'request' } } });
      Object.assign(tab, { collectionId, itemId, base: findItem(collection.items, itemId).item.rev, saved: stamp(tab.draft), preview: false });
      reveal(collection, itemId);
      m.close();
      toast(t('api.saved'), 'info');
      show(tab.id);
    } catch (err) {
      ok.disabled = false;
      report(err);
    }
  } }, [el('label', { className: 'ap-field' }, [el('span', { textContent: t('api.name') }), name]), el('label', { className: 'ap-field' }, [el('span', { textContent: t('api.saveAs.where') }), where]), freshRow, el('div', { className: 'confirm-actions' }, [el('button', { type: 'button', className: 'btn', textContent: t('confirm.cancel'), onclick: m.close }), ok])]);
  m.body.append(form);
  name.focus();
  name.select();
}

async function saveExample(tab, a) {
  const { item } = placeOf(tab);
  if (!item) return;
  const name = await askName(t('api.example.title'), `${a.status} ${a.statusText || ''}`.trim());
  if (!name) return;
  const example = { name, status: a.status, statusText: a.statusText, headers: a.headers, body: a.text ?? '', ms: a.ms };
  await updateExamples(tab.collectionId, item, [...item.examples, example]);
  toast(t('api.example.saved'), 'info');
}

async function updateExamples(collectionId, item, examples) {
  try {
    const { collection } = await changeCollection(`/${collectionId}/items/${item.id}`, { method: 'PUT', body: { item: { examples } } });
    const tab = tabs.find((x) => x.itemId === item.id);
    if (tab) tab.base = findItem(collection.items, item.id).item.rev;
    state.open.add(item.id);
    saveOpen();
    drawSide();
  } catch (err) {
    report(err);
  }
}

function askName(title, value = '') {
  return new Promise((resolve) => {
    let answer = '';
    const m = openModal({ title, className: 'confirm-modal ap-modal', onClose: () => resolve(answer) });
    const input = el('input', { type: 'text', value, maxLength: 200 });
    input.setAttribute('aria-label', t('api.name'));
    m.body.append(el('form', { className: 'ap-form', onsubmit: (e) => (e.preventDefault(), (answer = input.value.trim()), answer && m.close()) }, [input, el('div', { className: 'confirm-actions' }, [el('button', { type: 'button', className: 'btn', textContent: t('confirm.cancel'), onclick: m.close }), el('button', { type: 'submit', className: 'btn primary', textContent: t('api.ok') })])]));
    input.focus();
    input.select();
  });
}

/* ================================================================== */
/* The list on the left                                                */
/* ================================================================== */

function toggle(id, on = !state.open.has(id)) {
  if (on) state.open.add(id);
  else state.open.delete(id);
  saveOpen();
  drawSide();
}

function reveal(collection, itemId) {
  const at = findItem(collection.items, itemId);
  for (const x of [collection, ...(at?.above || [])]) state.open.add(x.id);
  saveOpen();
}

const act = (fn) => async (...args) => {
  try {
    await fn(...args);
  } catch (err) {
    report(err);
  }
};

const newCollection = act(async () => {
  const name = await askName(t('api.new.collection'), t('api.new.collection'));
  if (!name) return;
  const { collection } = await changeCollection('', { method: 'POST', body: { name } });
  state.open.add(collection.id);
  saveOpen();
  openOwner(collection.id);
});

const addTo = act(async (collectionId, parent, type) => {
  const name = type === 'folder' ? await askName(t('api.new.folder'), t('api.new.folder')) : t('api.new.request');
  if (!name) return;
  const { collection, itemId } = await changeCollection(`/${collectionId}/items`, { method: 'POST', body: { parent, item: type === 'folder' ? { type, name } : blankRequest({ name }) } });
  reveal(collection, itemId);
  if (type === 'folder') toggle(itemId, true);
  else {
    openRequest(collectionId, itemId, { preview: false });
    parts.page.querySelector('input.ap-name')?.select();
  }
});

const rename = act(async (collectionId, x) => {
  const name = await askName(t('api.rename'), x.name);
  if (!name || name === x.name) return;
  if (x.type) await changeCollection(`/${collectionId}/items/${x.id}`, { method: 'PUT', body: { item: { name } } });
  else await changeCollection(`/${collectionId}`, { method: 'PATCH', body: { name } });
  for (const tab of tabs) {
    if (tab.kind === 'run' || tab.kind === 'env' || (x.type ? tab.itemId !== x.id : tab.kind !== 'collection' || tab.collectionId !== x.id)) continue;
    const clean = !dirty(tab);
    tab.draft.name = name;
    if (clean) tab.saved = stamp(tab.draft);
    if (x.type) tab.base = placeOf(tab).item.rev;
  }
  show(activeId);
});

const duplicate = act(async (collectionId, x) => {
  const at = findItem(state.collections.get(collectionId).items, x.id);
  await changeCollection(`/${collectionId}/items`, { method: 'POST', body: { parent: at.above.at(-1)?.id || null, index: at.index + 1, item: { ...x, name: t('api.copyOf', { name: x.name }) } } });
});

const removeThing = act(async (collectionId, x) => {
  const inside = x.items ? requestsOf(x.items, []).length : 0;
  const what = x.type === 'request' ? 'request' : x.type === 'folder' ? 'folder' : 'collection';
  if (!(await confirmDialog({ title: t(`api.delete.${what}`), text: t(what === 'request' ? 'api.delete.text' : 'api.delete.textMany', { name: x.name, n: inside }), ok: t('hist.delete') }))) return;
  if (x.type) await changeCollection(`/${collectionId}/items/${x.id}`, { method: 'DELETE' });
  else await deleteCollection(collectionId);
  // Tabs without unsaved work close with it; the others can be saved somewhere else.
  tabs = tabs.filter((tab) => tab.kind === 'env' || !tab.collectionId || (tab.kind === 'collection' || (tab.kind === 'run' && !tab.itemId) ? state.collections.has(tab.collectionId) : !!placeOf(tab).item || (tab.kind === 'request' && dirty(tab))));
  show(tabs.some((x2) => x2.id === activeId) ? activeId : tabs.at(-1)?.id || '');
});

const step = act(async (collectionId, x, by) => {
  const at = findItem(state.collections.get(collectionId).items, x.id);
  await changeCollection(`/${collectionId}/items/${x.id}/move`, { method: 'POST', body: { parent: at.above.at(-1)?.id || null, index: by < 0 ? at.index - 1 : at.index + 2 } });
});

const exportCollection = (c) => downloadBlob(new Blob([JSON.stringify(toPostman(c), null, 2)], { type: 'application/json' }), `${safeName(c.name)}.postman_collection.json`);
const exportEnvironment = (e) => downloadBlob(new Blob([JSON.stringify(envToPostman(e), null, 2)], { type: 'application/json' }), `${safeName(e.name)}.postman_${e.id === 'globals' ? 'globals' : 'environment'}.json`);

function menuFor(collectionId, x) {
  if (!x.type) {
    return [
      { label: t('api.add.request'), run: () => addTo(collectionId, null, 'request') },
      { label: t('api.add.folder'), run: () => addTo(collectionId, null, 'folder') },
      { label: t('api.run'), run: () => openRunner(collectionId) },
      null,
      { label: t('api.vars'), run: () => openOwner(collectionId, null, 'vars') },
      { label: t('api.rename'), run: () => rename(collectionId, x) },
      { label: t('api.export'), run: () => exportCollection(x) },
      null,
      { label: t('hist.delete'), danger: true, run: () => removeThing(collectionId, x) },
    ];
  }
  const { index, siblings } = findItem(state.collections.get(collectionId).items, x.id);
  const move = [
    { label: t('api.up'), off: index === 0, run: () => step(collectionId, x, -1) },
    { label: t('api.down'), off: index === siblings.length - 1, run: () => step(collectionId, x, 1) },
  ];
  const own = x.type === 'folder' ? [{ label: t('api.add.request'), run: () => addTo(collectionId, x.id, 'request') }, { label: t('api.add.folder'), run: () => addTo(collectionId, x.id, 'folder') }, { label: t('api.run'), run: () => openRunner(collectionId, x.id) }, null] : [];
  return [...own, { label: t('api.rename'), run: () => rename(collectionId, x) }, { label: t('api.duplicate'), run: () => duplicate(collectionId, x) }, ...move, null, { label: t('hist.delete'), danger: true, run: () => removeThing(collectionId, x) }];
}

/* ---- Dragging ---- */
let dragged = null;

function draggable(node, collectionId, x, above) {
  if (x.type) {
    node.draggable = true;
    node.addEventListener('dragstart', (e) => {
      dragged = { collectionId, id: x.id };
      e.dataTransfer.effectAllowed = 'move';
      e.dataTransfer.setData('text/plain', x.name);
    });
    node.addEventListener('dragend', () => ((dragged = null), parts.list.querySelectorAll('[data-drop]').forEach((n) => delete n.dataset.drop)));
  }
  const spot = (e) => {
    const r = node.getBoundingClientRect();
    const y = (e.clientY - r.top) / r.height;
    if (!x.type) return 'in';
    if (x.type === 'folder') return y < 0.25 ? 'before' : y > 0.75 && !state.open.has(x.id) ? 'after' : 'in';
    return y < 0.5 ? 'before' : 'after';
  };
  node.addEventListener('dragover', (e) => {
    if (!dragged || dragged.id === x.id || above.some((f) => f.id === dragged.id)) return;
    e.preventDefault();
    node.dataset.drop = spot(e);
  });
  node.addEventListener('dragleave', () => delete node.dataset.drop);
  node.addEventListener('drop', act(async (e) => {
    const from = dragged;
    const how = node.dataset.drop;
    delete node.dataset.drop;
    if (!from || !how) return;
    e.preventDefault();
    let body = { to: collectionId, parent: x.type ? x.id : null };
    if (how !== 'in') {
      const at = findItem(state.collections.get(collectionId).items, x.id);
      body = { to: collectionId, parent: at.above.at(-1)?.id || null, index: at.index + (how === 'after' ? 1 : 0) };
    } else state.open.add(x.id), saveOpen();
    const r = await changeCollection(`/${from.collectionId}/items/${from.id}/move`, { method: 'POST', body });
    if (from.collectionId !== collectionId) {
      // It has a new id over there; its open tab goes along.
      for (const tab of tabs) if (tab.itemId === from.id) Object.assign(tab, { collectionId, itemId: r.itemId, base: 1 });
      show(activeId);
    }
  }));
}

function treeRow({ collectionId, x, above, depth, open, count }) {
  const kids = x.items || x.examples;
  const isRequest = x.type === 'request';
  const tab = active();
  const on = tab && (x.type ? tab.itemId === x.id : tab.kind === 'collection' && tab.collectionId === x.id);
  const row = el('div', { className: `ap-node${on ? ' on' : ''}${x.type ? '' : ' top'}` });
  row.style.setProperty('--d', depth);
  const more = el('button', { type: 'button', className: 'icon-btn sm ap-more', title: t('api.more'), onclick: () => openMenu(more, menuFor(collectionId, x)) }, [svg(D.dots)]);
  more.setAttribute('aria-label', `${t('api.more')}: ${x.name}`);
  const fold = kids?.length || !isRequest ? el('button', { type: 'button', className: `ap-fold${open ? ' open' : ''}`, tabIndex: isRequest ? 0 : -1, onclick: () => toggle(x.id) }, [svg(D.chevron, 13)]) : el('span', { className: 'ap-fold' });
  if (fold.tagName === 'BUTTON') fold.setAttribute('aria-label', t(open ? 'api.fold' : 'api.unfold', { name: x.name }));
  const name = el('button', { type: 'button', className: 'ap-node-name', title: isRequest ? `${x.method} ${x.url || x.name}` : x.name, onclick: () => (isRequest ? openRequest(collectionId, x.id) : toggle(x.id)), ondblclick: () => (isRequest ? openRequest(collectionId, x.id, { preview: false }) : openOwner(collectionId, x.type ? x.id : null)) }, [
    isRequest ? el('b', { className: `ap-tag m-${x.method.toLowerCase()}`, textContent: x.method === 'DELETE' ? 'DEL' : x.method === 'OPTIONS' ? 'OPT' : x.method }) : svg(x.type ? D.folder : D.box, 15),
    el('span', { textContent: x.name }),
    count !== undefined ? el('small', { textContent: count }) : null,
  ]);
  if (!isRequest) name.setAttribute('aria-expanded', String(!!open));
  row.addEventListener('contextmenu', (e) => (e.preventDefault(), openMenu(more, menuFor(collectionId, x), { x: e.clientX, y: e.clientY })));
  row.append(fold, name, ...(isRequest ? [] : [iconButton(D.plus, t('api.add.request'), () => addTo(collectionId, x.type ? x.id : null, 'request'), 'ap-more')]), more);
  draggable(row, collectionId, x, above);
  return row;
}

function exampleRow(collectionId, x, example, depth) {
  const row = el('div', { className: 'ap-node example' });
  row.style.setProperty('--d', depth);
  row.append(
    el('span', { className: 'ap-fold' }),
    el('button', { type: 'button', className: 'ap-node-name', title: example.name, onclick: () => openRequest(collectionId, x.id, { example }) }, [svg(D.example, 14), el('span', { textContent: example.name }), el('small', { textContent: example.status || '' })]),
    iconButton(TRASH, t('api.example.delete'), async () => {
      if (await confirmDialog({ title: t('api.example.delete'), text: t('api.delete.text', { name: example.name }), ok: t('hist.delete') })) updateExamples(collectionId, x, x.examples.filter((e) => e.id !== example.id));
    }, 'ap-more'),
  );
  return row;
}

function collectionRows() {
  const q = filter.trim().toLowerCase();
  const hit = (x) => x.name.toLowerCase().includes(q) || (x.type === 'request' && (x.url.toLowerCase().includes(q) || x.method.toLowerCase() === q));
  const rows = [];
  const add = (collectionId, items, depth, above, all) => {
    for (const x of items) {
      const mine = !q || all || hit(x);
      if (x.type === 'request') {
        if (!mine) continue;
        const open = state.open.has(x.id);
        rows.push(treeRow({ collectionId, x, above, depth, open }));
        if (open) for (const e of x.examples) rows.push(exampleRow(collectionId, x, e, depth + 1));
        continue;
      }
      const at = rows.length;
      const open = q ? true : state.open.has(x.id);
      rows.push(null);
      if (open) add(collectionId, x.items, depth + 1, [...above, x], q ? mine : false);
      if (q && !mine && rows.length === at + 1) rows.pop();
      else rows[at] = treeRow({ collectionId, x, above, depth, open });
    }
  };
  for (const c of sortedCollections()) {
    const at = rows.length;
    const mine = !q || c.name.toLowerCase().includes(q);
    const open = q ? true : state.open.has(c.id);
    rows.push(null);
    if (open) {
      add(c.id, c.items, 1, [], q ? mine : false);
      if (!q && !c.items.length) rows.push(el('p', { className: 'ap-hint pad', textContent: t('api.emptyCollection') }));
    }
    if (q && !mine && rows.length === at + 1) rows.pop();
    else rows[at] = treeRow({ collectionId: c.id, x: c, above: [], depth: 0, open, count: requestsOf(c.items, []).length });
  }
  return rows;
}

function environmentRows() {
  const row = (e) => {
    const isGlobals = e.id === 'globals';
    const using = e.id === state.envId;
    const more = el('button', { type: 'button', className: 'icon-btn sm ap-more', title: t('api.more'), onclick: () => openMenu(more, menu) }, [svg(D.dots)]);
    more.setAttribute('aria-label', `${t('api.more')}: ${e.name}`);
    const menu = [
      ...(isGlobals ? [] : [{ label: t(using ? 'api.env.stop' : 'api.env.use'), run: () => chooseEnv(using ? '' : e.id) }, { label: t('api.duplicate'), run: act(() => saveEnvironment(null, { name: t('api.copyOf', { name: e.name }), vars: e.vars })) }]),
      { label: t('api.export'), run: () => exportEnvironment(e) },
      ...(isGlobals ? [] : [null, { label: t('hist.delete'), danger: true, run: act(async () => {
        if (!(await confirmDialog({ title: t('api.delete.env'), text: t('api.delete.text', { name: e.name }), ok: t('hist.delete') }))) return;
        await deleteEnvironment(e.id);
        tabs = tabs.filter((x) => x.envId !== e.id);
        show(tabs.some((x) => x.id === activeId) ? activeId : tabs.at(-1)?.id || '');
      }) }]),
    ];
    const tab = active();
    return el('div', { className: `ap-node${tab?.envId === e.id ? ' on' : ''}` }, [
      el('button', { type: 'button', className: 'ap-node-name', onclick: () => openEnvironment(e.id) }, [svg(isGlobals ? D.globe : D.env, 15), el('span', { textContent: isGlobals ? t('api.globals') : e.name }), using ? el('small', { className: 'ap-using', textContent: t('api.env.using') }) : el('small', { textContent: e.vars.length })]),
      more,
    ]);
  };
  const q = filter.trim().toLowerCase();
  return [row(state.globals), ...state.environments.filter((e) => !q || e.name.toLowerCase().includes(q)).map(row)];
}

function openHistory(h) {
  const draft = blankRequest({ ...clone(h.request), id: undefined, name: '' });
  addTab({ kind: 'request', draft, origin: stamp(draft) }, { preview: true });
}

/** An address without its {{base-url}}: what tells requests apart. */
const shortUrl = (url) => url.replace(/^(https?:\/\/|\{\{[^}]*\}\}(?=.))/, '');

function historyRows() {
  const q = filter.trim().toLowerCase();
  const list = state.history.filter((h) => !q || h.request.url.toLowerCase().includes(q));
  const rows = [];
  let day = '';
  for (const h of list) {
    const d = new Date(h.at).toLocaleDateString(getLocale(), { weekday: 'long', day: 'numeric', month: 'long' });
    if (d !== day) rows.push(el('h4', { textContent: (day = d) }));
    rows.push(el('div', { className: 'ap-node' }, [
      el('button', { type: 'button', className: 'ap-node-name', title: `${h.request.method} ${h.request.url}`, onclick: () => openHistory(h) }, [el('b', { className: `ap-tag m-${h.request.method.toLowerCase()}`, textContent: h.request.method }), el('span', { textContent: shortUrl(h.request.url) }), el('small', { className: h.status >= 400 || !h.status ? 'bad' : '', textContent: h.status || '!' })]),
      iconButton(TRASH, t('api.history.drop'), () => (forgetHistory(h.at), drawSide()), 'ap-more'),
    ]));
  }
  if (state.history.length && !q) rows.push(el('button', { type: 'button', className: 'btn small ghost danger', textContent: t('api.history.clear'), onclick: async () => (await confirmDialog({ title: t('api.history.clear'), text: t('api.history.clearText'), ok: t('hist.delete') })) && (forgetHistory(), drawSide()) }));
  return rows;
}

function drawSide() {
  if (!parts) return;
  for (const b of parts.nav.children) b.setAttribute('aria-selected', String(b.dataset.side === side));
  parts.add.hidden = side === 'history';
  parts.add.title = t(side === 'environments' ? 'api.new.environment' : 'api.new');
  const list = parts.list;
  const top = list.scrollTop;
  const rows = side === 'collections' ? collectionRows() : side === 'environments' ? environmentRows() : historyRows();
  if (state.error) rows.unshift(el('p', { className: 'ap-hint warn pad', textContent: state.error }));
  if (!rows.length) rows.push(el('p', { className: 'ap-hint pad', textContent: !state.loaded && side !== 'history' ? t('api.loading') : filter ? t('api.noMatch', { q: filter }) : t(`api.empty.${side}`) }));
  const focus = list.contains(document.activeElement) ? [...list.querySelectorAll('button')].indexOf(document.activeElement) : -1;
  list.replaceChildren(...rows);
  list.scrollTop = top;
  if (focus >= 0) list.querySelectorAll('button')[focus]?.focus({ preventScroll: true });
}

/* ================================================================== */
/* Environment choice, variables in use                                */
/* ================================================================== */

function chooseEnv(id) {
  state.envId = id;
  saveEnvChoice();
  drawEnv();
  drawSide();
  const tab = active();
  if (tab && tab.kind !== 'env') drawPageKeepingFocus(); // {{names}} change colour
}

function drawEnv() {
  if (!parts) return;
  parts.env.replaceChildren(el('option', { value: '', textContent: t('api.env.none') }), ...state.environments.map((e) => el('option', { value: e.id, textContent: e.name })));
  parts.env.value = state.envId;
}

/** Every variable a request can use now; `ask`: names without a value, to be filled in here. */
function variablesDialog(collection = placeOf(active() || {}).collection, ask = []) {
  const m = openModal({ title: t(ask.length ? 'api.fill.title' : 'api.look.title'), className: 'ap-modal wide', onClose: () => drawPageKeepingFocus() });
  if (ask.length) {
    const target = el('select', {}, [...state.environments.map((e) => el('option', { value: e.id, textContent: t('api.fill.env', { name: e.name }) })), ...(collection ? [el('option', { value: collection.id, textContent: t('api.fill.collection', { name: collection.name }) })] : []), el('option', { value: 'new', textContent: t('api.fill.new') })]);
    target.value = state.envId || (collection ? collection.id : target.options[0].value);
    const others = state.environments.filter((e) => e.id !== state.envId && ask.every((n) => e.vars.some((v) => v.key === n && v.value)));
    const fields = ask.map((name) => el('input', { type: 'text', placeholder: /url|host/i.test(name) ? 'https://staging.example.com' : t('api.row.value') }));
    m.body.append(
      ...(others.length ? [el('p', { className: 'modal-lead', textContent: t('api.fill.choose') }), el('div', { className: 'ap-choices' }, others.map((e) => el('button', { type: 'button', className: 'btn', textContent: e.name, onclick: () => (chooseEnv(e.id), m.close()) }))), el('p', { className: 'modal-lead', textContent: t('api.fill.or') })] : [el('p', { className: 'modal-lead', textContent: t('api.fill.text') })]),
      el('form', { className: 'ap-form', onsubmit: act(async (e) => {
        e.preventDefault();
        const add = ask.map((key, i) => ({ key, value: fields[i].value.trim() })).filter((v) => v.value).map((v) => ({ ...v, on: true, secret: false }));
        if (!add.length) return;
        const merge = (vars) => [...vars.map((v) => add.find((a) => a.key === v.key && !v.secret) || v), ...add.filter((a) => !vars.some((v) => v.key === a.key))];
        const id = target.value;
        if (collection && id === collection.id) await changeCollection(`/${id}`, { method: 'PATCH', body: { vars: merge(state.collections.get(id).vars) } });
        else if (id === 'new') state.envId = (await saveEnvironment(null, { name: t('api.new.environment'), vars: add })).id;
        else {
          await saveEnvironment(id, { vars: merge(state.environments.find((x) => x.id === id).vars) });
          state.envId = id;
        }
        const scope = id === 'new' ? state.envId : id;
        const known = (scope === collection?.id ? state.collections.get(scope) : environment())?.vars || [];
        for (const a of add) {
          // An older value of this browser, or a secret, would still win over what was just typed.
          if (known.find((v) => v.key === a.key)?.secret) setCurrent(scope, a.key, a.value);
          else if (Object.hasOwn(currentOf(scope), a.key)) setCurrent(scope, a.key, null);
        }
        saveEnvChoice();
        syncTabs();
        drawEnv();
        m.close();
      }) }, [...ask.map((name, i) => el('label', { className: 'ap-field' }, [el('span', { textContent: `{{${name}}}` }), fields[i]])), el('label', { className: 'ap-field' }, [el('span', { textContent: t('api.fill.where') }), target]), el('div', { className: 'confirm-actions' }, [el('button', { type: 'submit', className: 'btn primary', textContent: t('api.save') })])]),
    );
    fields[0].focus();
    return;
  }
  const open = { environment: () => (state.envId ? openEnvironment(state.envId) : ((side = 'environments'), drawSide())), collection: () => openOwner(collection.id, null, 'vars'), globals: () => openEnvironment('globals') };
  const seen = new Set();
  for (const s of scopesFor(collection).slice(1)) {
    if (s.name === 'collection' && !collection) continue;
    const title = s.name === 'environment' ? environment()?.name || t('api.env.none') : s.name === 'collection' ? collection.name : t('api.globals');
    const rows = Object.entries(s.vars).map(([k, v]) => {
      const covered = seen.has(k);
      seen.add(k);
      return el('tr', { className: covered ? 'covered' : '', title: covered ? t('api.look.covered') : '' }, [el('th', { textContent: k }), el('td', { textContent: isSecret(k, collection) ? '•••' : v })]);
    });
    m.body.append(el('div', { className: 'ap-look' }, [el('div', { className: 'ap-cookie-site' }, [el('h4', { textContent: `${t(`api.scope.${s.name}`)} · ${title}` }), el('button', { type: 'button', className: 'btn small ghost', textContent: t('api.edit'), onclick: () => (m.close(), open[s.name]()) })]), rows.length ? el('table', { className: 'ap-pairs' }, [el('tbody', {}, rows)]) : el('p', { className: 'modal-empty', textContent: t('api.look.empty') })]));
  }
}

/* ================================================================== */
/* Dialogs: code, import                                               */
/* ================================================================== */

function codeDialog(tab) {
  const m = openModal({ title: t('api.code'), className: 'ap-modal wide' });
  const { collection, above } = placeOf(tab);
  const { auth } = authOf(tab.draft, collection ? [collection, ...above] : above);
  let kind = 'curl';
  const draw = () => {
    const text = toCode(kind, tab.draft, { get: getterFor(collection), auth });
    m.body.replaceChildren(tabRow([{ id: 'curl', label: 'cURL' }, { id: 'fetch', label: 'JavaScript (fetch)' }], kind, (k) => ((kind = k), draw()), 'small'), el('p', { className: 'ap-hint warn', textContent: t('api.codeWarn') }), el('pre', { className: 'ap-text boxed', textContent: text }), el('div', { className: 'confirm-actions' }, [el('button', { type: 'button', className: 'btn primary', textContent: t('api.res.copy'), onclick: () => copy(text) })]));
  };
  draw();
}

async function importOne(source) {
  const { kind, data, notes } = readImport(source);
  if (kind === 'curl') {
    addTab({ kind: 'request', draft: blankRequest(data) });
    return { kind, text: t('api.imported.curl'), notes };
  }
  // Secrets stay in this browser: the server gets the name only.
  const secrets = (id, vars) => vars.filter((v) => v.secret && v.value).forEach((v) => setCurrent(id, v.key, v.value));
  if (kind === 'collection') {
    const { collection } = await changeCollection('', { method: 'POST', body: { ...data, name: data.name || t('api.new.collection') } });
    secrets(collection.id, data.vars);
    state.open.add(collection.id);
    saveOpen();
    return { kind, text: t('api.imported.collection', { name: collection.name, n: requestsOf(collection.items, []).length }), notes };
  }
  if (kind === 'globals') {
    const names = new Set(data.vars.map((v) => v.key));
    await saveEnvironment('globals', { vars: [...state.globals.vars.filter((v) => !names.has(v.key)), ...data.vars] });
    secrets('globals', data.vars);
    return { kind, text: t('api.imported.globals', { n: data.vars.length }), notes };
  }
  const e = await saveEnvironment(null, { name: data.name || t('api.new.environment'), vars: data.vars });
  secrets(e.id, data.vars);
  if (!state.envId) chooseEnv(e.id);
  return { kind, text: t('api.imported.environment', { name: e.name, n: e.vars.length }), notes };
}

function importDialog() {
  const m = openModal({ title: t('api.import'), className: 'ap-modal' });
  const out = el('ul', { className: 'ap-imported' });
  out.setAttribute('role', 'status');
  const files = el('input', { type: 'file', multiple: true, accept: '.json,application/json,.txt', hidden: true, onchange: () => take([...files.files]) });
  const drop = el('button', { type: 'button', className: 'ap-drop', onclick: () => files.click() }, [svg(D.import, 24), el('strong', { textContent: t('api.import.drop') }), el('span', { textContent: t('api.import.kinds') })]);
  const paste = el('textarea', { rows: 5, spellcheck: false, placeholder: "curl 'https://…'" });
  paste.setAttribute('aria-label', t('api.import.paste'));
  const go = el('button', { type: 'button', className: 'btn primary', textContent: t('api.import'), disabled: true, onclick: () => one(t('api.import.pasted'), paste.value) });
  paste.addEventListener('input', () => (go.disabled = !paste.value.trim()));
  async function one(name, text) {
    try {
      const r = await importOne(text);
      out.append(el('li', { className: 'ok' }, [el('strong', { textContent: r.text }), ...r.notes.map((n) => el('p', { textContent: t(`api.note.${n.code}`, { n: n.n, detail: n.detail }) }))]));
      paste.value = '';
      go.disabled = true;
      if (r.kind !== 'curl') side = r.kind === 'collection' ? 'collections' : 'environments';
      drawSide();
    } catch (err) {
      const key = `api.${err.code?.replace('_', '.')}`;
      out.append(el('li', { className: 'bad' }, [el('strong', { textContent: name }), el('p', { textContent: err.code?.startsWith('import_') ? t(key) : err.message })]));
    }
  }
  async function take(list) {
    for (const f of list) await one(f.name, await f.text());
    files.value = '';
  }
  m.dialog.addEventListener('dragover', (e) => (e.preventDefault(), drop.classList.add('over')));
  m.dialog.addEventListener('dragleave', () => drop.classList.remove('over'));
  m.dialog.addEventListener('drop', (e) => (e.preventDefault(), drop.classList.remove('over'), take([...e.dataTransfer.files])));
  m.body.append(drop, files, el('p', { className: 'ap-hint', textContent: t('api.import.how') }), out, el('label', { className: 'ap-field' }, [el('span', { textContent: t('api.import.paste') }), paste]), el('div', { className: 'confirm-actions' }, [go]));
}

/* ================================================================== */
/* The frame                                                           */
/* ================================================================== */

/** Take over what somebody else saved, in tabs without unsaved changes. */
function syncTabs() {
  let redraw = false;
  for (const tab of tabs) {
    if (tab.kind === 'run' || tab.busy || tab.saved === null) continue;
    const { collection, item } = placeOf(tab);
    const x = tab.kind === 'env' ? (tab.envId === 'globals' ? state.globals : state.environments.find((e) => e.id === tab.envId)) : tab.kind === 'collection' ? collection : item;
    if (!x || x.rev === tab.base) continue;
    const draft = tab.kind === 'env' ? { name: x.name, vars: clone(x.vars) } : draftOf(x);
    const text = stamp(draft);
    if (text === stamp(tab.draft)) Object.assign(tab, { saved: text, base: x.rev });
    else if (!dirty(tab)) {
      Object.assign(tab, { draft, saved: text, base: x.rev });
      redraw ||= tab.id === activeId;
    } else if (text === tab.saved) tab.base = x.rev; // only its examples or place changed
  }
  if (redraw) drawPageKeepingFocus();
}

function build() {
  const nav = el('div', { className: 'ap-nav' }, [['collections', D.box], ['environments', D.env], ['history', D.history]].map(([id, d]) => {
    const b = el('button', { type: 'button', onclick: () => ((side = id), drawSide()) }, [svg(d), el('span', { textContent: t(`api.side.${id}`) })]);
    b.dataset.side = id;
    b.setAttribute('role', 'tab');
    return b;
  }));
  nav.setAttribute('role', 'tablist');
  const search = el('input', { type: 'search', className: 'ap-in', value: filter, placeholder: t('api.filter'), oninput: () => ((filter = search.value), drawSide()) });
  search.setAttribute('aria-label', t('api.filter'));
  const add = iconButton(D.plus, t('api.new'), () => (side === 'environments' ? newEnvironment() : openMenu(add, [{ label: t('api.new.request'), run: newRequest }, { label: t('api.new.collection'), run: newCollection }, { label: t('api.new.environment'), run: newEnvironment }])));
  const list = el('div', { className: 'ap-list' });
  const sideBox = el('aside', { className: 'ap-side' }, [nav, el('div', { className: 'ap-side-tools' }, [search, add, iconButton(D.import, t('api.import'), importDialog)]), list]);
  sideBox.setAttribute('aria-label', t('api.side.collections'));
  const grip = el('div', { className: 'ap-vsplit' });
  grip.addEventListener('pointerdown', (e) => {
    grip.setPointerCapture(e.pointerId);
    const left = frame.getBoundingClientRect().left;
    const move = (m) => {
      state.layout.side = Math.min(Math.max(m.clientX - left, 200), 560);
      frame.style.setProperty('--ap-side', `${state.layout.side}px`);
    };
    grip.addEventListener('pointermove', move);
    grip.addEventListener('lostpointercapture', () => (grip.removeEventListener('pointermove', move), saveLayout()), { once: true });
  });
  const tabBar = el('div', { className: 'ap-tabs' });
  tabBar.setAttribute('role', 'tablist');
  tabBar.addEventListener('wheel', (e) => { if (!e.deltaX) tabBar.scrollLeft += e.deltaY; }, { passive: true });
  const env = el('select', { className: 'ap-env', title: t('api.env.pick'), onchange: () => chooseEnv(env.value) });
  env.setAttribute('aria-label', t('api.env.pick'));
  const menu = iconButton(D.panel, t('api.side.show'), () => frame.classList.toggle('side-open'), 'ap-side-btn');
  const page = el('div', { className: 'ap-page-box' });
  const main = el('div', { className: 'ap-main' }, [el('div', { className: 'ap-top' }, [menu, tabBar, iconButton(D.plus, t('api.new.request'), newRequest), el('span', { className: 'ap-grow' }), env, iconButton(D.eye, t('api.look.title'), () => variablesDialog())]), page]);
  const frame = el('div', { className: 'ap' }, [sideBox, grip, main]);
  frame.style.setProperty('--ap-side', `${state.layout.side}px`);
  main.addEventListener('pointerdown', (e) => !menu.contains(e.target) && frame.classList.remove('side-open'));
  root.classList.add('ap-root');
  root.replaceChildren(frame);
  parts = { root: frame, nav, list, add, tabs: tabBar, env, page };
}

const newEnvironment = act(async () => {
  const name = await askName(t('api.new.environment'), t('api.new.environment'));
  if (!name) return;
  const e = await saveEnvironment(null, { name, vars: [] });
  if (!state.envId) chooseEnv(e.id);
  side = 'environments';
  openEnvironment(e.id);
});

/** Shown, or the language changed. */
export function renderApi() {
  build();
  drawEnv();
  drawTabs();
  drawPage();
  drawSide();
  refresh();
  setTimeout(warmScripts, 500);
}

export function initApi(options) {
  root = options.root;
  visible = options.visible;
  const kept = readTabs();
  tabs = (kept?.tabs || []).filter((x) => x?.id && x.kind && x.draft).map((x) => ({ ...x, view: x.view || {}, res: {}, ...(x.kind === 'request' ? { draft: blankRequest(x.draft) } : {}) }));
  activeId = tabs.some((x) => x.id === kept?.activeId) ? kept.activeId : tabs[0]?.id || '';
  onChange(() => {
    if (!parts || !visible()) return;
    syncTabs();
    drawEnv();
    drawTabs();
    // A tab that waited for its collection (just opened page) can be drawn now.
    const tab = active();
    if (tab && tab.kind !== 'env' && !tab.run?.busy && tab.drawnFor !== !!placeOf(tab).collection) {
      tab.drawnFor = !!placeOf(tab).collection;
      drawPageKeepingFocus();
    }
    drawSide();
  });
  keepFresh(refresh, visible);
  addEventListener('beforeunload', writeTabs);
  document.addEventListener('keydown', (e) => {
    if (!visible() || !(e.ctrlKey || e.metaKey) || e.altKey || document.querySelector('dialog[open]')) return;
    const tab = active();
    if (e.key === 'Enter' && tab?.kind === 'request') e.preventDefault(), send(tab);
    else if (e.key.toLowerCase() === 's' && !e.shiftKey) {
      e.preventDefault();
      if (tab && tab.kind !== 'run' && (dirty(tab) || tab.saved === null)) save_(tab);
    }
  }, true);
}
