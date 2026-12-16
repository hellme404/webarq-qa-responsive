/* Mobile App module, record & replay: what is on the screen (the XML of `uiautomator dump`), how a
 * recorded tap finds its element again on another run, another phone or another screen size, and the
 * steps of a saved test. Pure: no device needed. */

import { mobileError, packageName, typedLines } from './adb.js';

const ENTITY = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };
const decode = (s) =>
  s.replace(/&(?:#x([0-9a-f]+)|#(\d+)|(\w+));/gi, (m, hex, dec, name) =>
    hex || dec ? String.fromCodePoint(Math.min(0x10ffff, parseInt(hex || dec, hex ? 16 : 10))) : (ENTITY[name] ?? m),
  );

/** The elements of a screen in document order, each with its parent; [] when the dump failed. */
export function parseScreen(xml) {
  const nodes = [];
  const stack = [];
  for (const m of String(xml).matchAll(/<node\b((?:\s+[\w-]+="[^"]*")*)\s*(\/?)>|<\/node>/g)) {
    if (m[0] === '</node>') {
      stack.pop();
      continue;
    }
    const a = Object.fromEntries([...m[1].matchAll(/([\w-]+)="([^"]*)"/g)].map((x) => [x[1], decode(x[2])]));
    const b = (a.bounds || '').match(/^\[(-?\d+),(-?\d+)\]\[(-?\d+),(-?\d+)\]$/);
    const node = {
      id: a['resource-id'] || '',
      text: a.text || '',
      desc: a['content-desc'] || '',
      cls: a.class || '',
      pkg: a.package || '',
      clickable: a.clickable === 'true' || a['long-clickable'] === 'true' || a.checkable === 'true',
      password: a.password === 'true',
      focused: a.focused === 'true',
      box: b ? b.slice(1).map(Number) : [0, 0, 0, 0],
      parent: stack.at(-1) ?? null,
    };
    nodes.push(node);
    if (!m[2]) stack.push(node);
  }
  return nodes;
}

const visible = (n) => n.box[2] > n.box[0] && n.box[3] > n.box[1];
const area = (n) => (n.box[2] - n.box[0]) * (n.box[3] - n.box[1]);
const contains = (n, x, y) => x >= n.box[0] && x < n.box[2] && y >= n.box[1] && y < n.box[3];
const isField = (n) => /EditText|AutoComplete/.test(n.cls);
/** The button an element belongs to: itself or the nearest clickable one around it. */
const owner = (n) => {
  for (let a = n; a; a = a.parent) if (a.clickable) return a;
  return null;
};
export const centre = (n) => [Math.round((n.box[0] + n.box[2]) / 2), Math.round((n.box[1] + n.box[3]) / 2)];

const KEYS = { id: (n) => n.id, text: (n) => n.text, desc: (n) => n.desc, cls: (n) => n.cls };

/** Every element a selector matches, in document order. */
export function findAll(nodes, sel) {
  const key = KEYS[sel.by];
  return key ? nodes.filter((n) => visible(n) && key(n) === sel.value) : [];
}
export const findOne = (nodes, sel) => findAll(nodes, sel)[sel.index || 0] || null;

/** Is this text on the screen (in a text or a description, upper and lower case alike)? */
export function screenHas(nodes, text) {
  const want = String(text).trim().toLowerCase();
  return nodes.some((n) => visible(n) && (n.text.toLowerCase().includes(want) || n.desc.toLowerCase().includes(want)));
}

/** Is the tester typing into a password field? Also yes when the screen could not be read: a password must never be recorded by accident. */
export const typingSecret = (nodes) => !nodes.length || nodes.some((n) => n.password && n.focused);

/**
 * How to find the element at (x, y) again: by its id, its text or its description when that names one
 * element only, else by the n-th of several. null when nothing there can be named, or it is so large
 * that the place inside it matters (a game, a map, a web page drawn as one picture): the step then
 * keeps its position on the screen.
 */
export function selectorAt(nodes, x, y) {
  let hit = null;
  for (const n of nodes) if (visible(n) && contains(n, x, y) && (!hit || area(n) <= area(hit))) hit = n;
  if (!hit) return null;
  const target = owner(hit) || hit;
  if (!target.clickable && !target.text && !target.desc) return null;
  const screen = Math.max(...nodes.map(area));
  if (area(target) > screen * 0.4) return null;
  // The labels of this button, not those of a smaller button inside it.
  const labels = target.clickable ? nodes.filter((n) => n !== target && visible(n) && !isField(n) && owner(n) === target) : [];
  const label = ((isField(target) ? '' : target.text) || target.desc || labels.map((n) => n.text || n.desc).find(Boolean) || target.id.replace(/^.*\//, '') || target.cls.replace(/^.*\./, '')).slice(0, 80);
  const tries = [];
  const add = (by, n) => {
    const value = KEYS[by](n);
    if (value && value.length <= 200) tries.push({ by, value, n });
  };
  for (const n of new Set([target, hit])) {
    add('id', n);
    if (!isField(n)) add('text', n); // what is typed in a field differs per run
    add('desc', n);
  }
  for (const n of labels) {
    add('text', n);
    add('desc', n);
  }
  const unique = tries.find((s) => findAll(nodes, s).length === 1);
  if (unique) return { by: unique.by, value: unique.value, index: 0, label };
  // Text first among what repeats: "the 2nd Buy" survives a list that loads more rows below it.
  const best = tries.find((s) => s.by !== 'id') || tries[0] || (isField(target) ? { by: 'cls', value: target.cls, n: target } : null);
  if (!best) return null;
  return { by: best.by, value: best.value, index: Math.max(0, findAll(nodes, best).indexOf(best.n)), label };
}

/* ---------------- Steps of a saved test ---------------- */

export const KEYCODES = Object.freeze({ back: 4, home: 3, recent: 187, enter: 66, delete: 67, tab: 61, escape: 111, up: 19, down: 20, left: 21, right: 22, power: 26, wake: 224, volup: 24, voldown: 25 });
const MAX_STEPS = 200;
const SECRET = /^[A-Za-z]\w{0,39}$/;

const ratio = (v) => (Number.isFinite(Number(v)) ? Math.min(1, Math.max(0, Math.round(Number(v) * 10_000) / 10_000)) : 0);
const clamp = (v, min, max, def) => (Number.isFinite(Number(v)) && v !== null && v !== '' ? Math.min(max, Math.max(min, Math.round(Number(v)))) : def);

/** http(s) links and links of apps (myapp://…); nothing that reads files or runs code. */
export function deepLink(v) {
  const s = String(v ?? '').trim();
  if (!/^[a-z][a-z0-9+.-]{1,40}:\S+$/i.test(s) || /^(javascript|file|content|data|intent|vbscript|about):/i.test(s) || s.length > 2000)
    throw mobileError(400, 'mb_bad_link', {}, 'Not a link that can be opened: use https://… or the link of the app, such as myapp://product/1.');
  return s;
}

function cleanSelector(s) {
  if (!s || !Object.hasOwn(KEYS, s.by) || !String(s.value || '')) return null;
  return { by: s.by, value: String(s.value).slice(0, 200), index: clamp(s.index, 0, 500, 0), label: String(s.label || '').slice(0, 80) };
}

/** Steps from the page as steps that can run; what is wrong is said with the step number. */
export function cleanSteps(list) {
  if (!Array.isArray(list) || !list.length) throw mobileError(400, 'mb_no_steps', {}, 'This test has no steps yet.');
  if (list.length > MAX_STEPS) throw mobileError(400, 'mb_many_steps', { max: MAX_STEPS }, `At most ${MAX_STEPS} steps in one test.`);
  return list.map((s, i) => {
    const bad = () => mobileError(400, 'mb_bad_step', { n: i + 1 }, `Step ${i + 1} is not complete.`);
    switch (s?.type) {
      case 'launch':
        return { type: 'launch', pkg: packageName(s.pkg), clear: s.clear === true };
      case 'tap':
      case 'long':
        return { type: s.type, sel: cleanSelector(s.sel), x: ratio(s.x), y: ratio(s.y) };
      case 'swipe':
        return { type: 'swipe', x: ratio(s.x), y: ratio(s.y), x2: ratio(s.x2), y2: ratio(s.y2), ms: clamp(s.ms, 50, 5000, 300) };
      case 'text': {
        if (s.secret) {
          if (!SECRET.test(s.secret)) throw bad();
          return { type: 'text', secret: s.secret }; // the value is asked for at every run, never saved
        }
        if (!s.text) throw bad();
        typedLines(s.text);
        return { type: 'text', text: String(s.text).slice(0, 1000) };
      }
      case 'key':
        if (!Object.hasOwn(KEYCODES, s.key)) throw bad();
        return { type: 'key', key: s.key };
      case 'link':
        return { type: 'link', url: deepLink(s.url) };
      case 'see':
      case 'gone': {
        const text = String(s.text ?? '').trim().slice(0, 200);
        if (!text) throw bad();
        return { type: s.type, text };
      }
      case 'wait':
        return { type: 'wait', ms: clamp(s.ms, 100, 60_000, 1000) };
      default:
        throw bad();
    }
  });
}

export const secretsOf = (steps) => [...new Set(steps.filter((s) => s.type === 'text' && s.secret).map((s) => s.secret))];
