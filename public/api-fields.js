/* API Testing module: the fields every form of it is made of.
 *  - varInput: a text field that colours {{variables}} and completes their names
 *  - rowTable: key / value rows; a new empty row appears as soon as the last one is used
 *  - codeEditor: a text area with colours, for bodies and scripts
 *  - openMenu: the "…" menus */

import { t } from './i18n.js';
import { el } from './dom.js';
import { icon } from './icons.js';
import { DYNAMIC, emptyRow, used } from './api-model.js';
import { chosenFiles } from './api-run.js';

export const TRASH = 'M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3';
export const svg = (d, size = 16) => el('span', { className: 'ico', innerHTML: `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="${d}"/></svg>` });

export function iconButton(d, label, onclick, className = '') {
  const b = el('button', { type: 'button', className: `icon-btn sm ${className}`, title: label, onclick }, [svg(d)]);
  b.setAttribute('aria-label', label);
  return b;
}

const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);

/* ---------------- Colours ---------------- */

const VAR = /\{\{\s*([^{}]+?)\s*\}\}/g;

/** Text as HTML with its {{variables}} marked: known ones blue, unknown ones red. */
function markVars(html, get) {
  return get ? html.replace(VAR, (m, name) => `<span class="ap-var ${get(name) || Object.hasOwn(DYNAMIC, name) ? 'ok' : 'bad'}">${m}</span>`) : html;
}

const TOKENS = {
  json: /("(?:[^"\\]|\\.)*")(\s*:)?|\b(true|false|null)\b|(-?\b\d[\d.eE+-]*\b)/g,
  js: /(\/\/.*$|\/\*[\s\S]*?\*\/)|("(?:[^"\\\n]|\\.)*"|'(?:[^'\\\n]|\\.)*'|`(?:[^`\\]|\\.)*`)|\b(const|let|var|function|return|if|else|for|while|of|in|new|async|await|try|catch|finally|throw|typeof|true|false|null|undefined|class|switch|case|break|continue|default)\b|\b(\d[\d.]*)\b/gm,
  xml: /(<!--[\s\S]*?-->)|(<\/?[\w:.-]+|\/?>)|("[^"]*")/g,
};
/** Code as HTML with colours. */
export function colour(text, lang) {
  const cls = (c, s) => `<span class="ap-${c}">${esc(s)}</span>`;
  const re = lang === 'html' ? TOKENS.xml : lang === 'javascript' ? TOKENS.js : TOKENS[lang];
  if (!re) return esc(text);
  let out = '';
  let at = 0;
  for (const m of text.matchAll(re)) {
    out += esc(text.slice(at, m.index));
    if (re === TOKENS.json) out += m[1] ? (m[2] !== undefined ? cls('key', m[1]) + esc(m[2]) : cls('str', m[1])) : m[3] ? cls('word', m[3]) : cls('num', m[4]);
    else if (re === TOKENS.js) out += m[1] ? cls('note', m[1]) : m[2] ? cls('str', m[2]) : m[3] ? cls('word', m[3]) : cls('num', m[4]);
    else out += m[1] ? cls('note', m[1]) : m[2] ? cls('key', m[2]) : cls('str', m[3]);
    at = m.index + m[0].length;
  }
  return out + esc(text.slice(at));
}

/* ---------------- Completing {{names ---------------- */

let popup = null;
function closePopup() {
  popup?.box.remove();
  popup = null;
}

/** @param {HTMLInputElement | HTMLTextAreaElement} input  @param {() => {name: string, value: string}[]} names */
function completeVars(input, names, changed) {
  const typed = () => /\{\{\s*([\w$.-]*)$/.exec(input.value.slice(0, input.selectionStart));
  const choose = (name) => {
    const m = typed();
    if (!m) return closePopup();
    const start = input.selectionStart - m[1].length;
    const after = input.value.slice(input.selectionStart).replace(/^[\w$.-]*(\s*\}\})?/, '');
    input.value = `${input.value.slice(0, start)}${name}}}${after}`;
    input.selectionStart = input.selectionEnd = start + name.length + 2;
    closePopup();
    changed();
  };
  const show = () => {
    const m = typed();
    if (!m || document.activeElement !== input) return closePopup();
    const q = m[1].toLowerCase();
    const list = [...names(), ...Object.keys(DYNAMIC).map((name) => ({ name, value: t('api.var.dynamic') }))].filter((v) => v.name.toLowerCase().includes(q)).slice(0, 8);
    closePopup();
    if (!list.length) return;
    const r = input.getBoundingClientRect();
    const box = el('div', { className: 'ap-complete' }, list.map((v, i) => el('button', { type: 'button', tabIndex: -1, className: i ? '' : 'on', onmousedown: (e) => (e.preventDefault(), choose(v.name)) }, [el('b', { textContent: v.name }), el('span', { textContent: v.value })])));
    // Inside an open dialog, which covers everything outside it.
    (input.closest('dialog') || document.body).append(box);
    const top = input.tagName === 'TEXTAREA' ? Math.min(r.bottom, r.top + 28) : r.bottom + 2;
    box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - box.offsetWidth - 8))}px`;
    box.style.top = `${top + box.offsetHeight > innerHeight ? Math.max(8, r.top - box.offsetHeight - 2) : top}px`;
    popup = { box, input, list, at: 0, choose };
  };
  input.addEventListener('input', show);
  input.addEventListener('blur', closePopup);
  input.addEventListener('keydown', (e) => {
    if (popup?.input !== input) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      popup.at = (popup.at + (e.key === 'ArrowDown' ? 1 : -1) + popup.list.length) % popup.list.length;
      [...popup.box.children].forEach((b, i) => b.classList.toggle('on', i === popup.at));
    } else if (e.key === 'Enter' || e.key === 'Tab') popup.choose(popup.list[popup.at].name);
    else if (e.key === 'Escape') closePopup();
    else return;
    e.preventDefault();
    e.stopImmediatePropagation();
  });
}

/* ---------------- One line ---------------- */

/**
 * @param {object} o
 * @param {string} o.value
 * @param {(value: string) => void} o.onInput
 * @param {{ get: (name: string) => object | undefined, names: () => object[], hidden: (name: string) => boolean }} [o.vars]
 */
export function varInput({ value = '', placeholder = '', label = placeholder, onInput, vars, className = '', list, secret = false }) {
  const input = el('input', { value, placeholder, spellcheck: false, autocomplete: 'off', type: secret ? 'password' : 'text' });
  input.setAttribute('aria-label', label);
  if (list) input.setAttribute('list', list);
  if (!vars) {
    input.className = `ap-in ${className}`;
    input.addEventListener('input', () => onInput(input.value));
    return Object.assign(input, { input, set: (v) => (input.value = v) });
  }
  const back = el('span', { className: 'ap-back' });
  back.setAttribute('aria-hidden', 'true');
  const box = el('span', { className: `ap-vi ${className}${secret ? ' secret' : ''}` }, [back, input]);
  const paint = () => {
    back.innerHTML = `${markVars(esc(input.value), vars.get)} `;
    back.scrollLeft = input.scrollLeft;
    const names = [...new Set([...input.value.matchAll(VAR)].map((m) => m[1]))];
    input.title = names.map((n) => `{{${n}}} = ${vars.hidden(n) ? '•••' : (vars.get(n)?.value ?? (Object.hasOwn(DYNAMIC, n) ? t('api.var.dynamic') : t('api.var.unknown')))}`).join('\n');
  };
  const changed = () => (paint(), onInput(input.value));
  completeVars(input, vars.names, changed);
  input.addEventListener('input', changed);
  for (const ev of ['scroll', 'keyup', 'click', 'focus', 'blur', 'select']) input.addEventListener(ev, () => (back.scrollLeft = input.scrollLeft));
  paint();
  return Object.assign(box, { input, paint, set: (v) => ((input.value = v), paint()) });
}

/* ---------------- Rows ---------------- */

const COMMON_HEADERS = ['Accept', 'Accept-Language', 'Authorization', 'Cache-Control', 'Content-Type', 'Cookie', 'If-Modified-Since', 'If-None-Match', 'Origin', 'Referer', 'User-Agent', 'X-API-Key', 'X-CSRF-Token', 'X-Requested-With'];

const bulkText = (rows) => rows.filter(used).map((r) => `${r.on ? '' : '// '}${r.key}: ${r.value}`).join('\n');
const fromBulk = (text, old) =>
  text.split('\n').filter((l) => l.trim()).map((l) => {
    const on = !/^\s*\/\//.test(l);
    const s = l.replace(/^\s*\/\/\s?/, '');
    const at = s.indexOf(':');
    const key = (at < 0 ? s : s.slice(0, at)).trim();
    return { on, key, value: at < 0 ? '' : s.slice(at + 1).trim(), desc: old.find((r) => r.key === key)?.desc || '' };
  });

/**
 * Rows of on / key / value / description.
 * @param {object} o
 * @param {string} [o.title]
 * @param {object[]} o.rows
 * @param {(rows: object[]) => void} o.onChange
 * @param {object} o.vars            as for varInput
 * @param {boolean} [o.fixed]        the keys come from elsewhere (path variables)
 * @param {boolean} [o.files]        a row can be a file
 * @param {boolean} [o.headers]      suggest header names
 */
export function rowTable({ title, rows, onChange, vars, fixed = false, files = false, headers = false }) {
  let list = rows;
  let bulk = false;
  const box = el('div', { className: 'ap-rows-box' });
  const listId = headers ? `ap-h-${Math.random().toString(36).slice(2, 8)}` : null;
  const emit = () => onChange(fixed ? list : list.filter(used));

  const rowNode = (r) => {
    const node = el('div', { className: `ap-row${r.on ? '' : ' off'}` });
    const on = el('input', { type: 'checkbox', checked: r.on, onchange: () => ((r.on = on.checked), node.classList.toggle('off', !r.on), emit()) });
    on.setAttribute('aria-label', t('api.row.on'));
    // The last row became used: there is a new empty one below it.
    const touched = () => {
      delete r.bare;
      if (!fixed && list.at(-1) === r && used(r)) {
        const next = emptyRow();
        list = [...list, next];
        node.after(rowNode(next));
        node.classList.remove('last');
      }
      emit();
    };
    const key = varInput({ value: r.key, placeholder: t('api.row.key'), vars, list: listId, onInput: (v) => ((r.key = v), touched()) });
    if (fixed) key.input.readOnly = true;
    let value;
    if (r.type === 'file') {
      const file = chosenFiles.get(r);
      const pick = el('input', { type: 'file', hidden: true });
      const name = el('button', { type: 'button', className: `ap-file${file ? '' : ' none'}`, textContent: file?.name || (r.file ? t('api.file.again', { name: r.file }) : t('api.file.choose')), onclick: () => pick.click() });
      pick.addEventListener('change', () => {
        if (!pick.files[0]) return;
        chosenFiles.set(r, pick.files[0]);
        r.file = pick.files[0].name;
        name.textContent = r.file;
        name.classList.remove('none');
        touched();
      });
      value = el('span', { className: 'ap-file-cell' }, [name, pick]);
    } else value = varInput({ value: r.value, placeholder: t('api.row.value'), vars, onInput: (v) => ((r.value = v), touched()) });
    const cells = [fixed ? el('span') : on, key];
    if (files) {
      const type = el('select', { className: 'ap-type', onchange: () => {
        if (type.value === 'file') Object.assign(r, { type: 'file', value: '' });
        else delete r.type, delete r.file;
        node.replaceWith(rowNode(r));
        emit();
      } }, [el('option', { value: 'text', textContent: t('api.row.text') }), el('option', { value: 'file', textContent: t('api.row.file') })]);
      type.value = r.type || 'text';
      type.setAttribute('aria-label', t('api.row.type'));
      cells.push(type);
    }
    cells.push(value, varInput({ value: r.desc, placeholder: t('api.row.desc'), onInput: (v) => ((r.desc = v), touched()) }));
    cells.push(fixed ? el('span') : iconButton(TRASH, t('api.row.delete'), () => {
      const i = list.indexOf(r);
      list = list.filter((x) => x !== r);
      const near = node.nextElementSibling || node.previousElementSibling;
      node.remove();
      emit();
      near?.querySelector('input:not([type=checkbox])')?.focus();
      if (i < 0) draw();
    }, 'ap-row-del'));
    if (!fixed && !used(r)) node.classList.add('last');
    node.append(...cells);
    return node;
  };

  function draw() {
    const head = title || !fixed ? el('div', { className: 'ap-rows-title' }, [el('strong', { textContent: title || '' }), ...(fixed ? [] : [el('button', { type: 'button', className: 'btn small ghost', textContent: t(bulk ? 'api.row.table' : 'api.row.bulk'), onclick: () => ((bulk = !bulk), draw()) })])]) : null;
    if (bulk) {
      const area = el('textarea', { className: 'ap-bulk', value: bulkText(list), spellcheck: false, placeholder: t('api.row.bulkHint'), oninput: () => {
        // Rows with a file have no text form: they stay as they are.
        const kept = list.filter((r) => r.type === 'file');
        list = [...fromBulk(area.value, list), ...kept];
        emit();
      } });
      area.setAttribute('aria-label', t('api.row.bulk'));
      box.replaceChildren(head, area);
      return;
    }
    if (!fixed && (!list.length || used(list.at(-1)))) list = [...list, emptyRow()];
    const names = el('div', { className: 'ap-row head' }, [el('span'), el('span', { textContent: t('api.row.key') }), ...(files ? [el('span')] : []), el('span', { textContent: t('api.row.value') }), el('span', { textContent: t('api.row.desc') }), el('span')]);
    const data = listId ? el('datalist', { id: listId }, COMMON_HEADERS.map((value) => el('option', { value }))) : null;
    box.replaceChildren(...[head, data, el('div', { className: `ap-rows${files ? ' files' : ''}` }, [names, ...list.map(rowNode)])].filter(Boolean));
  }
  draw();
  /** Show other rows (the address changed). */
  box.setRows = (next) => ((list = next), draw());
  return box;
}

/* ---------------- Code ---------------- */

export function codeEditor({ value = '', lang = 'text', placeholder = '', label, onInput, vars, className = '' }) {
  const back = el('pre', { className: 'ap-code-back' });
  back.setAttribute('aria-hidden', 'true');
  const area = el('textarea', { value, placeholder, spellcheck: false, autocomplete: 'off' });
  area.setAttribute('aria-label', label || placeholder);
  const paint = () => {
    const html = area.value.length > 200_000 ? esc(area.value) : colour(area.value, lang);
    back.innerHTML = `${markVars(html, vars?.get)}\n`;
    scroll();
  };
  const scroll = () => ((back.scrollTop = area.scrollTop), (back.scrollLeft = area.scrollLeft));
  const changed = () => (paint(), onInput(area.value));
  if (vars) completeVars(area, vars.names, changed);
  let leaving = false; // Esc, then Tab leaves the field instead of indenting
  area.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') return void (leaving = true);
    if (e.key === 'Tab' && !leaving && !e.shiftKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault();
      area.setRangeText('  ', area.selectionStart, area.selectionEnd, 'end');
      changed();
    } else if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
      const line = area.value.slice(0, area.selectionStart).split('\n').at(-1);
      const indent = /^\s*/.exec(line)[0] + (/[{[(]\s*$/.test(line) ? '  ' : '');
      if (indent) {
        e.preventDefault();
        area.setRangeText(`\n${indent}`, area.selectionStart, area.selectionEnd, 'end');
        changed();
      }
    }
    if (e.key !== 'Tab') leaving = false;
  });
  area.addEventListener('input', changed);
  area.addEventListener('scroll', scroll);
  const box = el('div', { className: `ap-code ${className}` }, [back, area]);
  paint();
  return Object.assign(box, {
    area,
    set: (v) => ((area.value = v), changed()),
    setLang: (l) => ((lang = l), paint()),
    insert: (text) => {
      const gap = area.value.trim() ? '\n\n' : '';
      area.value = `${area.value.trimEnd()}${gap}${text}`;
      changed();
      area.focus();
      area.scrollTop = area.scrollHeight;
    },
  });
}

/* ---------------- Menus ---------------- */

let menu = null;
export function closeMenu() {
  if (!menu) return;
  menu.box.remove();
  document.removeEventListener('pointerdown', menu.outside, true);
  removeEventListener('blur', closeMenu);
  const { from } = menu;
  menu = null;
  if (from.isConnected) from.focus?.();
}

/** @param {HTMLElement} from  @param {({ label: string, run: () => void, danger?: boolean, off?: boolean } | null)[]} items  null: a line */
export function openMenu(from, items, at = null) {
  const again = menu?.from === from && !at;
  closeMenu();
  if (again) return;
  const box = el('div', { className: 'ap-menu' }, items.map((x) => (x ? el('button', { type: 'button', className: x.danger ? 'danger' : '', disabled: !!x.off, textContent: x.label, onclick: () => (closeMenu(), x.run()) }) : el('hr'))));
  box.setAttribute('role', 'menu');
  box.querySelectorAll('button').forEach((b) => b.setAttribute('role', 'menuitem'));
  document.body.append(box);
  const r = from.getBoundingClientRect();
  const x = at ? at.x : r.right - box.offsetWidth;
  const y = at ? at.y : r.bottom + 4;
  box.style.left = `${Math.max(8, Math.min(x, innerWidth - box.offsetWidth - 8))}px`;
  box.style.top = `${y + box.offsetHeight > innerHeight - 8 ? Math.max(8, (at ? y : r.top) - box.offsetHeight - 4) : y}px`;
  box.addEventListener('keydown', (e) => {
    const all = [...box.querySelectorAll('button:not(:disabled)')];
    const i = all.indexOf(document.activeElement);
    if (e.key === 'Escape') closeMenu();
    else if (e.key === 'ArrowDown') all[(i + 1) % all.length].focus();
    else if (e.key === 'ArrowUp') all[(i - 1 + all.length) % all.length].focus();
    else return;
    e.preventDefault();
    e.stopPropagation();
  });
  menu = { box, from, outside: (e) => !box.contains(e.target) && !from.contains(e.target) && closeMenu() };
  document.addEventListener('pointerdown', menu.outside, true);
  addEventListener('blur', closeMenu);
  box.querySelector('button:not(:disabled)')?.focus();
}

/** A row of choices where one is on. */
export function tabRow(items, active, onPick, className = '') {
  const row = el('div', { className: `ap-tabs-row ${className}` }, items.map((x) => {
    const b = el('button', { type: 'button', onclick: () => onPick(x.id) }, [x.icon ? icon(x.icon) : null, el('span', { textContent: x.label }), x.count ? el('span', { className: `ap-count${x.bad ? ' bad' : ''}`, textContent: x.count }) : null, x.dot ? el('i', { className: 'ap-dot' }) : null]);
    b.setAttribute('role', 'tab');
    b.setAttribute('aria-selected', String(x.id === active));
    b.dataset.tab = x.id;
    return b;
  }));
  row.setAttribute('role', 'tablist');
  return row;
}
