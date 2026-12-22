/* API Testing module: the page of one open tab: a request, a folder or collection, an environment. */

import { t } from './i18n.js';
import { confirmDialog, el, toast } from './dom.js';
import { iconText } from './icons.js';
import { AUTH_TYPES, METHODS, RAW_LANGS, autoHeaders, authOf, jsonProblem, paramsFromUrl, pathVarsFromUrl, prettyJson, prettyXml, urlFromParams, used } from './api-model.js';
import { currentOf, getterFor, isSecret, scopesFor, setCurrent, state } from './api-state.js';
import { TRASH, codeEditor, iconButton, rowTable, tabRow, varInput } from './api-fields.js';
import { chosenFiles } from './api-run.js';
import { parseCurl } from './api-convert.js';

const EYE = 'M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7-10-7-10-7zM12 9a3 3 0 1 0 0 6 3 3 0 0 0 0-6z';

/** What the fields need to know about variables. */
export const varsFor = (collection) => ({
  get: (name) => getterFor(collection)(name),
  hidden: (name) => isSecret(name, collection),
  names: () => {
    const seen = new Map();
    for (const s of scopesFor(collection)) for (const [name, value] of Object.entries(s.vars)) if (!seen.has(name)) seen.set(name, isSecret(name, collection) ? '•••' : value);
    return [...seen].map(([name, value]) => ({ name, value }));
  },
});

const field = (label, input) => el('label', { className: 'ap-field' }, [el('span', { textContent: label }), input]);

/* ---------------- Authorization ---------------- */

function secretField(label, value, vars, onInput) {
  // A {{variable}} is no secret by itself, and has to be readable to be checked.
  const hide = !!value && !value.includes('{{');
  const f = varInput({ value, label, vars, secret: hide, onInput });
  const eye = iconButton(EYE, t('api.auth.show'), () => {
    const shown = f.input.type === 'text';
    f.input.type = shown ? 'password' : 'text';
    f.classList.toggle('secret', shown);
  });
  return el('label', { className: 'ap-field' }, [el('span', { textContent: label }), el('span', { className: 'ap-with-btn' }, [f, eye])]);
}

function authPanel(owner, { vars, inherited, onChange }) {
  const box = el('div', { className: 'ap-auth' });
  const draw = () => {
    const a = owner.auth;
    const set = (k) => (v) => ((a[k] = v), onChange());
    const type = el('select', { onchange: () => {
      owner.auth = { type: type.value, ...(type.value === 'bearer' ? { token: '' } : type.value === 'basic' ? { username: '', password: '' } : type.value === 'apikey' ? { key: 'X-API-Key', value: '', in: 'header' } : {}) };
      onChange();
      draw();
    } }, AUTH_TYPES.filter((x) => x !== 'inherit' || inherited).map((x) => el('option', { value: x, textContent: t(`api.auth.${x}`) })));
    type.value = a.type;
    const right = el('div', { className: 'ap-auth-fields' });
    if (a.type === 'inherit') {
      const { auth, from } = inherited();
      right.append(el('p', { className: 'ap-hint', textContent: from ? t('api.auth.from', { type: t(`api.auth.${auth.type}`), name: from.name }) : t('api.auth.fromNone') }));
    } else if (a.type === 'none') right.append(el('p', { className: 'ap-hint', textContent: t('api.auth.noneHint') }));
    else if (a.type === 'bearer') right.append(secretField(t('api.auth.token'), a.token, vars, set('token')));
    else if (a.type === 'basic') right.append(field(t('api.auth.username'), varInput({ value: a.username, label: t('api.auth.username'), vars, onInput: set('username') })), secretField(t('api.auth.password'), a.password, vars, set('password')));
    else {
      const where = el('select', { onchange: () => set('in')(where.value) }, ['header', 'query'].map((x) => el('option', { value: x, textContent: t(`api.auth.in.${x}`) })));
      where.value = a.in;
      right.append(field(t('api.auth.key'), varInput({ value: a.key, label: t('api.auth.key'), vars, onInput: set('key') })), secretField(t('api.auth.value'), a.value, vars, set('value')), field(t('api.auth.in'), where));
    }
    if (['bearer', 'basic', 'apikey'].includes(a.type)) right.append(el('p', { className: 'ap-hint', textContent: t('api.auth.shared', { token: '{token}' }) }));
    box.replaceChildren(field(t('api.auth.type'), type), right);
  };
  draw();
  return box;
}

/* ---------------- Scripts ---------------- */

const SNIPPETS = {
  test: [
    ['status', `pm.test("Status 200", () => {\n  pm.response.to.have.status(200);\n});`],
    ['time', `pm.test("Response < 1000 ms", () => {\n  pm.expect(pm.response.responseTime).to.be.below(1000);\n});`],
    ['json', `pm.test("JSON value", () => {\n  const data = pm.response.json();\n  pm.expect(data.success).to.eql(true);\n});`],
    ['property', `pm.test("Has data", () => {\n  pm.expect(pm.response.json()).to.have.property("data");\n});`],
    ['text', `pm.test("Body contains text", () => {\n  pm.expect(pm.response.text()).to.include("text");\n});`],
    ['header', `pm.test("Content-Type is JSON", () => {\n  pm.expect(pm.response.headers.get("Content-Type")).to.include("application/json");\n});`],
    ['save', `// {{token}}\nconst data = pm.response.json();\npm.environment.set("token", data.token);`],
  ],
  pre: [
    ['set', `pm.environment.set("name", "value");`],
    ['timestamp', `pm.environment.set("timestamp", new Date().toISOString());`],
    ['login', `const login = await pm.sendRequest({\n  url: "{{base-url}}/login",\n  method: "POST",\n  header: { "Content-Type": "application/json" },\n  body: { mode: "raw", raw: JSON.stringify({ email: "", password: "" }) },\n});\npm.environment.set("token", login.json().token);`],
  ],
};

function scriptsPanel(owner, view, onChange) {
  const box = el('div', { className: 'ap-scripts' });
  const draw = () => {
    const phase = view.phase || (owner.scripts.pre && !owner.scripts.test ? 'pre' : 'test');
    const editor = codeEditor({ value: owner.scripts[phase], lang: 'javascript', label: t(`api.script.${phase}`), placeholder: t(`api.script.${phase}Hint`), onInput: (v) => ((owner.scripts[phase] = v), onChange()) });
    const tabs = tabRow([{ id: 'pre', label: t('api.script.pre'), dot: !!owner.scripts.pre.trim() }, { id: 'test', label: t('api.script.test'), dot: !!owner.scripts.test.trim() }], phase, (id) => ((view.phase = id), draw()), 'small');
    const side = el('div', { className: 'ap-snippets' }, [el('strong', { textContent: t('api.script.snippets') }), ...SNIPPETS[phase].map(([id, code]) => el('button', { type: 'button', textContent: t(`api.snippet.${id}`), title: code, onclick: () => editor.insert(code) }))]);
    box.replaceChildren(tabs, el('p', { className: 'ap-hint', textContent: t(`api.script.${phase}About`) }), el('div', { className: 'ap-script-grid' }, [editor, side]));
  };
  draw();
  return box;
}

function docsPanel(owner, onChange) {
  return codeEditor({ value: owner.docs, lang: 'text', className: 'docs', label: t('api.docs'), placeholder: t('api.docsHint'), onInput: (v) => ((owner.docs = v), onChange()) });
}

/* ---------------- Body ---------------- */

function bodyPanel(r, { vars, onChange, redraw }) {
  const b = r.body;
  const box = el('div', { className: 'ap-body-edit' });
  const modes = el('div', { className: 'ap-modes' }, ['none', 'form', 'urlencoded', 'raw', 'file', 'graphql'].map((m) => {
    const input = el('input', { type: 'radio', name: 'ap-body-mode', value: m, checked: b.mode === m, onchange: () => ((b.mode = m), onChange(), redraw()) });
    return el('label', {}, [input, el('span', { textContent: t(`api.body.${m}`) })]);
  }));
  box.append(modes);
  if (b.mode === 'none') box.append(el('p', { className: 'ap-hint', textContent: t('api.body.noneHint') }));
  if (b.mode === 'form') box.append(rowTable({ rows: b.form, files: true, vars, onChange: (rows) => ((b.form = rows), onChange()) }));
  if (b.mode === 'urlencoded') box.append(rowTable({ rows: b.urlencoded, vars, onChange: (rows) => ((b.urlencoded = rows), onChange()) }));
  if (b.mode === 'raw') {
    const problem = el('p', { className: 'ap-hint warn', hidden: true });
    problem.setAttribute('role', 'status');
    const check = () => {
      const p = b.lang === 'json' ? jsonProblem(b.raw) : null;
      problem.hidden = !p;
      if (p) problem.textContent = t('api.body.badJson', { line: p.line });
    };
    const editor = codeEditor({ value: b.raw, lang: b.lang, vars, label: t('api.body.raw'), placeholder: b.lang === 'json' ? '{\n  "email": "{{email}}"\n}' : '', onInput: (v) => ((b.raw = v), check(), onChange()) });
    const lang = el('select', { className: 'ap-type', onchange: () => ((b.lang = lang.value), editor.setLang(b.lang), check(), tidy.toggleAttribute('hidden', !canTidy()), onChange()) }, RAW_LANGS.map((l) => el('option', { value: l, textContent: t(`api.lang.${l}`) })));
    lang.value = b.lang;
    lang.setAttribute('aria-label', t('api.res.format'));
    const canTidy = () => ['json', 'xml', 'html'].includes(b.lang);
    const tidy = el('button', { type: 'button', className: 'btn small ghost', textContent: t('api.body.tidy'), hidden: !canTidy(), onclick: () => {
      const next = b.lang === 'json' ? prettyJson(b.raw) : prettyXml(b.raw);
      if (next === null) toast(t('api.body.badJson', { line: jsonProblem(b.raw)?.line ?? '?' }));
      else editor.set(next);
    } });
    modes.append(lang, el('span', { className: 'ap-grow' }), tidy);
    check();
    box.append(editor, problem);
  }
  if (b.mode === 'file') {
    const pick = el('input', { type: 'file', hidden: true });
    const file = chosenFiles.get(b);
    const name = el('button', { type: 'button', className: `ap-file${file ? '' : ' none'}`, textContent: file?.name || (b.file ? t('api.file.again', { name: b.file }) : t('api.file.choose')), onclick: () => pick.click() });
    pick.addEventListener('change', () => {
      if (!pick.files[0]) return;
      chosenFiles.set(b, pick.files[0]);
      b.file = pick.files[0].name;
      name.textContent = b.file;
      name.classList.remove('none');
      onChange();
    });
    box.append(el('div', { className: 'ap-file-body' }, [name, pick]), el('p', { className: 'ap-hint', textContent: t('api.file.kept') }));
  }
  if (b.mode === 'graphql') {
    box.append(el('div', { className: 'ap-gql' }, [
      el('div', {}, [el('strong', { textContent: t('api.body.query') }), codeEditor({ value: b.graphql.query, lang: 'javascript', vars, label: t('api.body.query'), onInput: (v) => ((b.graphql.query = v), onChange()) })]),
      el('div', {}, [el('strong', { textContent: t('api.body.variables') }), codeEditor({ value: b.graphql.variables, lang: 'json', vars, label: t('api.body.variables'), onInput: (v) => ((b.graphql.variables = v), onChange()) })]),
    ]));
  }
  return box;
}

/* ---------------- Settings ---------------- */

function settingsPanel(r, onChange) {
  const s = r.settings;
  const flag = (id, on, set) => {
    const input = el('input', { type: 'checkbox', checked: on, onchange: () => (set(input.checked), onChange()) });
    return el('label', { className: 'ap-setting' }, [input, el('span', {}, [el('strong', { textContent: t(`api.set.${id}`) }), el('small', { textContent: t(`api.set.${id}Why`) })])]);
  };
  const time = el('input', { type: 'number', className: 'ap-in', min: 100, max: 300000, step: 100, placeholder: '30000', value: s.timeoutMs || '', oninput: () => {
    if (Number(time.value) >= 100) s.timeoutMs = Math.min(Math.round(Number(time.value)), 300_000);
    else delete s.timeoutMs;
    onChange();
  } });
  return el('div', { className: 'ap-settings' }, [
    flag('follow', s.follow !== false, (on) => (on ? delete s.follow : (s.follow = false))),
    flag('verifyTls', !!s.verifyTls, (on) => (on ? (s.verifyTls = true) : delete s.verifyTls)),
    el('label', { className: 'ap-setting' }, [time, el('span', {}, [el('strong', { textContent: t('api.set.timeout') }), el('small', { textContent: t('api.set.timeoutWhy') })])]),
  ]);
}

/* ---------------- A request ---------------- */

/**
 * @param {object} tab   the open tab (apitest.js): { draft, view, … }
 * @param {object} o     { collection, above, onChange, onSend, onCancel, onCookies, running }
 * @returns {HTMLElement & { focusUrl: () => void }}
 */
export function requestEditor(tab, o) {
  const r = tab.draft;
  const vars = varsFor(o.collection);
  const box = el('div', { className: 'ap-req' });
  const panel = el('div', { className: 'ap-panel' });
  const tabsBox = el('div', { className: 'ap-subtabs' });
  const auth = () => authOf(r, o.collection ? [o.collection, ...o.above] : o.above);
  let table = null; // the parameter table, while it is on screen
  let pathTable = null;

  const change = () => {
    drawTabs();
    o.onChange();
  };

  const method = el('select', { className: `ap-method m-${r.method.toLowerCase()}`, onchange: () => {
    r.method = method.value;
    method.className = `ap-method m-${r.method.toLowerCase()}`;
    change();
  } }, [...new Set([...METHODS, r.method])].map((m) => el('option', { value: m, textContent: m })));
  method.value = r.method;
  method.setAttribute('aria-label', t('api.method'));

  const url = varInput({ value: r.url, placeholder: t('api.urlHint'), label: t('api.url'), vars, className: 'ap-url', onInput: (v) => {
    r.url = v;
    r.params = paramsFromUrl(v, r.params);
    const names = r.pathVars.map((p) => p.key).join();
    r.pathVars = pathVarsFromUrl(v, r.pathVars);
    if (table) table.setRows(r.params);
    if (names !== r.pathVars.map((p) => p.key).join() && view() === 'params') drawPanel();
    change();
  } });
  // A cURL command pasted in the address becomes the whole request, as in Postman.
  url.input.addEventListener('paste', (e) => {
    const text = e.clipboardData?.getData('text') || '';
    if (!/^\s*\$?\s*curl(\.exe)?\s/i.test(text)) return;
    e.preventDefault();
    const { name, docs, scripts, ...rest } = parseCurl(text);
    Object.assign(r, rest, { examples: r.examples });
    toast(t('api.curl.done'), 'info');
    o.onChange();
    o.redraw();
  });
  const send = o.running
    ? el('button', { type: 'button', className: 'btn ap-send', textContent: t('api.cancel'), onclick: o.onCancel })
    : el('button', { type: 'button', className: 'btn primary ap-send has-ico', title: t('api.sendTitle'), onclick: o.onSend }, iconText('play', t('api.send')));

  const view = () => tab.view.sub || 'params';
  function drawTabs() {
    const headers = r.headers.filter((h) => h.on && h.key).length;
    const items = [
      { id: 'docs', label: t('api.docs'), dot: !!r.docs.trim() },
      { id: 'params', label: t('api.params'), count: r.params.filter((p) => p.on && used(p)).length + r.pathVars.length || 0 },
      { id: 'auth', label: t('api.auth'), dot: auth().auth.type !== 'none' },
      { id: 'headers', label: t('api.headers'), count: headers },
      { id: 'body', label: t('api.body'), dot: r.body.mode !== 'none' },
      { id: 'scripts', label: t('api.scripts'), dot: !!(r.scripts.pre.trim() || r.scripts.test.trim()) },
      { id: 'settings', label: t('api.settings'), dot: Object.keys(r.settings).length > 0 },
    ];
    tabsBox.replaceChildren(tabRow(items, view(), (id) => {
      tab.view.sub = id;
      drawTabs();
      drawPanel();
      tabsBox.querySelector(`[data-tab="${id}"]`)?.focus();
    }), el('button', { type: 'button', className: 'btn small ghost', textContent: t('api.cookies'), onclick: o.onCookies }));
  }

  function drawPanel() {
    table = pathTable = null;
    const id = view();
    if (id === 'docs') panel.replaceChildren(docsPanel(r, change));
    else if (id === 'params') {
      table = rowTable({ title: t('api.query'), rows: r.params, vars, onChange: (rows) => {
        r.params = rows;
        r.url = urlFromParams(r.url, rows);
        url.set(r.url);
        change();
      } });
      if (r.pathVars.length) pathTable = rowTable({ title: t('api.path'), rows: r.pathVars, fixed: true, vars, onChange: change });
      panel.replaceChildren(table, ...(pathTable ? [pathTable] : []));
    } else if (id === 'auth') panel.replaceChildren(authPanel(r, { vars, inherited: () => authOf({ auth: { type: 'inherit' } }, o.collection ? [o.collection, ...o.above] : o.above), onChange: change }));
    else if (id === 'headers') {
      const auto = el('details', { className: 'ap-auto', open: !!tab.view.auto, ontoggle: () => (tab.view.auto = auto.open) });
      const drawAuto = () => {
        const list = autoHeaders(r, auth().auth);
        // The value of an authorization stays hidden here: this list is only to know what is added.
        auto.replaceChildren(el('summary', { textContent: t('api.headers.auto', { n: list.length + 1 }) }), el('p', { className: 'ap-hint', textContent: t('api.headers.autoWhy') }), el('dl', {}, [...list, ['Host', t('api.headers.computed')]].flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', { textContent: /^authorization$/i.test(k) || auth().auth.type === 'apikey' && k === auth().auth.key ? '•••' : v })])));
      };
      drawAuto();
      panel.replaceChildren(rowTable({ title: t('api.headers'), rows: r.headers, headers: true, vars, onChange: (rows) => ((r.headers = rows), drawAuto(), change()) }), auto);
    } else if (id === 'body') panel.replaceChildren(bodyPanel(r, { vars, onChange: change, redraw: drawPanel }));
    else if (id === 'scripts') panel.replaceChildren(scriptsPanel(r, tab.view, change));
    else panel.replaceChildren(settingsPanel(r, change));
  }

  box.append(el('div', { className: 'ap-bar' }, [el('div', { className: 'ap-address' }, [method, url]), send]), tabsBox, panel);
  drawTabs();
  drawPanel();
  box.focusUrl = () => url.input.focus();
  return box;
}

/* ---------------- Variables (environment, globals, collection) ---------------- */

/**
 * Rows of name / shared value / value in this browser / secret.
 * @param {string} scopeId  whose current values
 */
function varsTable(scopeId, rows, onChange) {
  let list = rows;
  const box = el('div', { className: 'ap-vars' });
  const usedVar = (v) => !!(v.key || v.value);
  const emit = () => onChange(list.filter(usedVar));
  const rowNode = (v) => {
    const node = el('div', { className: `ap-vrow${v.on ? '' : ' off'}` });
    const mine = () => currentOf(scopeId);
    const touched = () => {
      if (list.at(-1) === v && usedVar(v)) {
        const next = { on: true, key: '', value: '', secret: false };
        list = [...list, next];
        node.after(rowNode(next));
        node.classList.remove('last');
      }
      emit();
    };
    const on = el('input', { type: 'checkbox', checked: v.on, onchange: () => ((v.on = on.checked), node.classList.toggle('off', !v.on), emit()) });
    on.setAttribute('aria-label', t('api.row.on'));
    const key = varInput({ value: v.key, placeholder: t('api.vars.name'), onInput: (x) => {
      const old = v.key;
      v.key = x.trim();
      // The value of this browser belongs to the variable, whatever its name is.
      if (old && Object.hasOwn(mine(), old) && !list.some((y) => y !== v && y.key === old)) {
        const value = mine()[old];
        setCurrent(scopeId, old, null);
        if (v.key) setCurrent(scopeId, v.key, value);
      }
      touched();
    } });
    const shared = varInput({ value: v.value, placeholder: v.secret ? t('api.vars.notShared') : t('api.vars.shared'), onInput: (x) => {
      v.value = x;
      if (!Object.hasOwn(mine(), v.key)) now.input.placeholder = x || t('api.vars.same');
      touched();
    } });
    shared.input.disabled = v.secret;
    const now = varInput({ value: mine()[v.key] ?? '', placeholder: v.value || t('api.vars.same'), label: t('api.vars.current'), secret: v.secret, onInput: (x) => {
      if (!v.key) return;
      setCurrent(scopeId, v.key, x === '' ? null : x);
      onChange(null);
    } });
    const secret = el('input', { type: 'checkbox', checked: v.secret, onchange: () => {
      v.secret = secret.checked;
      // From now on it stays here: what was shared becomes the value of this browser.
      if (v.secret && v.value && v.key && !Object.hasOwn(mine(), v.key)) setCurrent(scopeId, v.key, v.value);
      if (v.secret) v.value = '';
      node.replaceWith(rowNode(v));
      emit();
    } });
    secret.setAttribute('aria-label', t('api.vars.secret'));
    node.append(on, key, shared, now, el('label', { className: 'ap-secret', title: t('api.vars.secretWhy') }, [secret]), iconButton(TRASH, t('api.row.delete'), () => {
      list = list.filter((x) => x !== v);
      if (v.key) setCurrent(scopeId, v.key, null);
      node.remove();
      if (!list.length || usedVar(list.at(-1))) draw();
      emit();
    }, 'ap-row-del'));
    if (!usedVar(v)) node.classList.add('last');
    return node;
  };
  const draw = () => {
    if (!list.length || usedVar(list.at(-1))) list = [...list, { on: true, key: '', value: '', secret: false }];
    const known = new Set(list.map((v) => v.key));
    const extra = Object.keys(currentOf(scopeId)).filter((k) => !known.has(k));
    box.replaceChildren(
      el('div', { className: 'ap-vrow head' }, [el('span'), el('span', { textContent: t('api.vars.name') }), el('span', { textContent: t('api.vars.shared'), title: t('api.vars.sharedWhy') }), el('span', { textContent: t('api.vars.current'), title: t('api.vars.currentWhy') }), el('span', { textContent: t('api.vars.secret'), title: t('api.vars.secretWhy') }), el('span')]),
      ...list.map(rowNode),
      ...(extra.length
        ? [el('div', { className: 'ap-extra' }, [el('strong', { textContent: t('api.vars.fromScripts') }), ...extra.map((k) => el('div', {}, [el('code', { textContent: k }), el('span', { textContent: currentOf(scopeId)[k] }), el('button', { type: 'button', className: 'btn small ghost', textContent: t('api.vars.keep'), onclick: () => ((list = [...list.filter(usedVar), { on: true, key: k, value: '', secret: false }]), draw(), emit()) }), iconButton(TRASH, t('api.row.delete'), () => (setCurrent(scopeId, k, null), draw(), onChange(null)))]))])]
        : []),
    );
  };
  draw();
  return el('div', {}, [el('p', { className: 'ap-hint', textContent: t('api.vars.about', { name: '{name}' }) }), el('div', { className: 'ap-scroll' }, [box])]);
}

/** @param {object} tab  { kind: 'env', id, draft: { name, vars } } */
export function environmentEditor(tab, { onChange, onUse }) {
  const isGlobals = tab.id === 'globals';
  const inUse = state.envId === tab.id;
  return el('div', { className: 'ap-page' }, [
    el('div', { className: 'ap-page-head' }, [
      el('p', { className: 'ap-hint', textContent: t(isGlobals ? 'api.env.globalsAbout' : inUse ? 'api.env.inUse' : 'api.env.notInUse') }),
      ...(isGlobals || inUse || !tab.id ? [] : [el('button', { type: 'button', className: 'btn small', textContent: t('api.env.use'), onclick: onUse })]),
    ]),
    // null: only a value of this browser changed, there is nothing to save
    varsTable(tab.id, tab.draft.vars, (rows) => (rows && (tab.draft.vars = rows), onChange())),
  ]);
}

/* ---------------- A folder or a collection ---------------- */

export function ownerEditor(tab, { collection, above, onChange, onRun }) {
  const x = tab.draft;
  const isFolder = tab.kind === 'folder';
  const box = el('div', { className: 'ap-page' });
  const vars = varsFor(collection);
  const draw = () => {
    const id = tab.view.sub || 'docs';
    const items = [
      { id: 'docs', label: t('api.docs'), dot: !!x.docs.trim() },
      { id: 'auth', label: t('api.auth'), dot: !['none', 'inherit'].includes(x.auth.type) },
      { id: 'scripts', label: t('api.scripts'), dot: !!(x.scripts.pre.trim() || x.scripts.test.trim()) },
      ...(isFolder ? [] : [{ id: 'vars', label: t('api.vars'), count: x.vars.length }]),
    ];
    const panel = id === 'auth' ? authPanel(x, { vars, inherited: isFolder ? () => authOf({ auth: { type: 'inherit' } }, [collection, ...above]) : null, onChange }) : id === 'scripts' ? scriptsPanel(x, tab.view, onChange) : id === 'vars' ? varsTable(collection.id, x.vars, (rows) => (rows && (x.vars = rows), onChange())) : docsPanel(x, onChange);
    const about = { docs: 'api.owner.docs', auth: 'api.owner.auth', scripts: 'api.owner.scripts', vars: 'api.owner.vars' }[id];
    box.replaceChildren(
      el('div', { className: 'ap-subtabs' }, [tabRow(items, id, (next) => ((tab.view.sub = next), draw())), el('button', { type: 'button', className: 'btn small has-ico', onclick: onRun }, iconText('play', t('api.run')))]),
      el('div', { className: 'ap-panel' }, [el('p', { className: 'ap-hint', textContent: t(about) }), panel]),
    );
  };
  draw();
  return box;
}

/** Somebody else saved the same thing: overwrite it? */
export const askOverwrite = (name) => confirmDialog({ title: t('api.conflict.title'), text: t('api.conflict.text', { name }), ok: t('api.conflict.ok') });

