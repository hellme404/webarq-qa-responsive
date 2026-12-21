/**
 * Reads a JMeter test plan (.jmx) into the fields of the Load test form (loadtest.js): the thread
 * group, its HTTP requests with the defaults, headers, variables, extractors, assertions and timers
 * that apply to them, and the CSV data set. What this tool has no field for is never dropped in
 * silence: it comes back as a note. No DOM and no words here: the unit tests import this file, and the
 * texts are in loadtest.js (lt.jmx.*). The file is read in the browser and not sent anywhere.
 */

/** Functions the server fills in (FUNCTIONS in server/scenario.js). */
export const JMX_FUNCTIONS = ['__threadNum', '__iteration', '__UUID', '__time', '__Random', '__RandomString', '__urlencode'];
const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'];
const MAX = { users: 200, rampSec: 120, loops: 1000, durationSec: 300, pauseSec: 10, steps: 20, rows: 5, writes: 10 };
const MAX_TEXT = 64 * 1024;
const DEPTH = 100;

/* ---------------- XML ---------------- */

const ENTITY = { lt: '<', gt: '>', amp: '&', quot: '"', apos: "'" };
const unescapeXml = (s) =>
  s.replace(/&(?:#x([0-9a-f]{1,6})|#(\d{1,7})|(\w+));/gi, (all, hex, dec, name) => {
    if (name) return ENTITY[name] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code <= 0x10ffff ? String.fromCodePoint(code) : all;
  });

/** XML as { tag, attrs, children, text }, or null when it is not well-formed. Own entities and
 * external files (DOCTYPE) are not read. */
export function parseXml(source) {
  const token = /<!--[\s\S]*?-->|<\?[\s\S]*?\?>|<!\[CDATA\[([\s\S]*?)\]\]>|<(\/?)([\w:.-]+)((?:\s+[\w:.-]+\s*=\s*(?:"[^"]*"|'[^']*'))*)\s*(\/?)>|([^<]+)/y;
  const text = String(source ?? '').replace(/^﻿/, '');
  const top = { tag: '', attrs: {}, children: [], text: '' };
  const open = [top];
  while (token.lastIndex < text.length) {
    const m = token.exec(text);
    if (!m) return null;
    const node = open[open.length - 1];
    if (m[1] !== undefined) node.text += m[1];
    else if (m[6] !== undefined) node.text += unescapeXml(m[6]);
    else if (m[3] && m[2]) {
      if (open.length < 2 || node.tag !== m[3]) return null;
      open.pop();
    } else if (m[3]) {
      const child = { tag: m[3], attrs: {}, children: [], text: '' };
      for (const a of m[4].matchAll(/([\w:.-]+)\s*=\s*(?:"([^"]*)"|'([^']*)')/g)) child.attrs[a[1]] = unescapeXml(a[2] ?? a[3]);
      node.children.push(child);
      if (!m[5]) open.push(child);
    }
  }
  return open.length === 1 && top.children.length === 1 ? top.children[0] : null;
}

/* ---------------- JMeter's elements ---------------- */

const named = (node, name) => node?.children.find((c) => c.attrs.name === name);
const prop = (node, name) => named(node, name)?.text.trim() ?? '';
const rawProp = (node, name) => named(node, name)?.text ?? '';
const rows = (node, name) => named(node, name)?.children ?? [];
const classOf = (node) => (node.attrs.testclass || node.tag).split('.').pop();

/** The enabled elements of a hashTree, each with the hashTree that follows it (its children). */
function items(tree) {
  const out = [];
  const kids = tree?.children ?? [];
  kids.forEach((node, i) => {
    if (node.tag === 'hashTree' || node.attrs.enabled === 'false') return;
    out.push({ node, cls: classOf(node), kids: kids[i + 1]?.tag === 'hashTree' ? kids[i + 1] : null });
  });
  return out;
}

function each(tree, visit, depth = 0) {
  if (depth > DEPTH) return;
  for (const it of items(tree)) {
    visit(it);
    each(it.kids, visit, depth + 1);
  }
}

const HTTP = new Set(['HTTPSamplerProxy', 'HTTPSampler', 'HTTPSampler2']);
const THREADS = /ThreadGroup$/;
const AROUND = new Set(['SetupThreadGroup', 'PostThreadGroup']); // setUp and tearDown
// Listeners, caches and debugging: nothing of the load is lost without them.
const QUIET = new Set(['ResultCollector', 'Summariser', 'BackendListener', 'CacheManager', 'DNSCacheManager', 'DebugSampler', 'DebugPostProcessor', 'TestFragmentController', 'ConfigTestElement', 'ResultSaver', 'ResultAction']);
const GROUPING = new Set(['GenericController', 'TransactionController', 'RecordingController', 'OnceOnlyController', 'CriticalSectionController']);
const TIMERS = {
  ConstantTimer: (d) => d,
  UniformRandomTimer: (d, range) => d + range / 2,
  GaussianRandomTimer: (d) => d,
  PoissonRandomTimer: (d, range) => d + range,
};
const REF = /\$\{(?:[^{}]|\{[^{}]*\})*\}/g;
const META = /[\\^$|?*+()[\]{}]/; // a dot is taken as a dot

/** A regular expression that only means a fixed text, as that text; null when it is more. */
function plainText(pattern) {
  const marks = [];
  const s = pattern.replace(REF, (r) => `\u0001${marks.push(r) - 1}\u0001`).replace(/\\([^\w\s])/g, (_, c) => `\u0001${marks.push(c) - 1}\u0001`);
  return META.test(s) ? null : s.replace(/\u0001(\d+)\u0001/g, (_, i) => marks[i]);
}

const escapeRegex = (s) => s.replace(/[\\^$.|?*+()[\]{}/]/g, '\\$&');
const JSON_PATH = /^\$(?:\.{1,2}(?:[A-Za-z_$][\w$-]*|\*)|\[\s*(?:-?\d+|\*|'[^']*'|"[^"]*")\s*\])*$/;
const jsonPath = (p) => {
  const s = p.trim();
  const full = !s || s.startsWith('$') ? s : `$.${s}`; // JMeter adds the $ too
  return JSON_PATH.test(full) && full !== '$' ? full : null;
};

/** The status codes a check on the response code accepts, as "200, 302" or "2xx"; null otherwise. */
function statusList(patterns) {
  const out = patterns.flatMap((p) => p.replace(/^\^?\(?|\)?\$?$/g, '').split('|')).map((p) => (/^[1-5]\d\d$/.test(p) ? p : /^([1-5])(?:\.\.|\\d\\d|\\d\{2\}|\[0-9\]\[0-9\]|\.\*|\.\+)$/.test(p) ? `${p[0]}xx` : null));
  return out.length && out.length <= 10 && !out.includes(null) ? out.join(', ') : null;
}

/**
 * A .jmx file as { form, csv, notes } or { error }.
 * form: { users, rampSec, loops, infinite, durationSec, pauseSec, scenario: { onError, dataMode, steps } };
 *   a number the file does not give is left out.
 * csv: the CSV Data Set: { file, names, delimiter, skipFirst } or null.
 * notes: [{ id, ... }], what to check or what was left out.
 */
export function readJmx(source) {
  const root = parseXml(source);
  if (!root) return { error: 'notXml' };
  if (root.tag !== 'jmeterTestPlan') return { error: 'notJmx' };
  const plan = items(root.children.find((c) => c.tag === 'hashTree')).find((it) => it.cls === 'TestPlan');
  if (!plan) return { error: 'notJmx' };

  const notes = [];
  const lists = new Map(); // notes that name several things are shown once
  const note = (id, data = {}) => notes.push({ id, ...data });
  const noteName = (id, name) => {
    if (!lists.has(id)) lists.set(id, new Set());
    lists.get(id).add(name);
  };

  /* Variables with a fixed value are written out: this tool only has CSV columns and values taken */
  const fixed = new Map();
  const changing = new Set();
  const addFixed = (list) => {
    for (const a of list) if (prop(a, 'Argument.name')) fixed.set(prop(a, 'Argument.name'), rawProp(a, 'Argument.value'));
  };
  addFixed(rows(named(plan.node, 'TestPlan.user_defined_variables'), 'Arguments.arguments'));
  const csvs = [];
  each(plan.kids, ({ node, cls }) => {
    if (cls === 'Arguments') addFixed(rows(node, 'Arguments.arguments'));
    else if (cls === 'CSVDataSet') csvs.push(node);
    else if (cls === 'RegexExtractor') changing.add(prop(node, 'RegexExtractor.refname'));
    else if (cls === 'BoundaryExtractor') changing.add(prop(node, 'BoundaryExtractor.refname'));
    else if (cls === 'JSONPostProcessor') prop(node, 'JSONPostProcessor.referenceNames').split(';').forEach((n) => changing.add(n.trim()));
  });
  const csvNames = csvs.length ? prop(csvs[0], 'variableNames').split(/[,;\t]/).map((s) => s.trim().replace(/^"(.*)"$/, '$1')).filter(Boolean) : [];
  csvNames.forEach((n) => changing.add(n));

  const sub = (text) => {
    let s = String(text ?? '');
    for (let pass = 0; pass < 5 && s.includes('${') && s.length < MAX_TEXT; pass++) {
      const before = s;
      s = s
        .replace(/\$\{__P\(([^,()]*)(?:,([^()]*))?\)\}/g, (_, name, usual) => (noteName('property', name.trim()), usual ?? '1'))
        .replace(/\$\{__property\(([^,()]*)(?:,[^,()]*)?(?:,([^()]*))?\)\}/g, (_, name, usual) => (noteName('property', name.trim()), usual ?? ''))
        .replace(/\$\{([^{}()]+)\}/g, (all, name) => (fixed.has(name.trim()) && !changing.has(name.trim()) ? fixed.get(name.trim()) : all));
      if (s === before) break;
    }
    return s;
  };
  const get = (node, name) => sub(prop(node, name)).trim();
  const number = (text) => (text.trim() === '' || !Number.isFinite(Number(text)) ? null : Number(text));

  /* The thread group: the first one with HTTP requests */
  const groups = items(plan.kids).filter((it) => THREADS.test(it.cls));
  const hasHttp = (it) => {
    let found = false;
    each(it.kids, ({ cls }) => (found ||= HTTP.has(cls)));
    return found;
  };
  const usable = groups.filter((it) => !AROUND.has(it.cls) && hasHttp(it));
  const group = usable[0];
  if (!group) return { error: 'noRequests' };
  if (usable.length > 1) note('groups', { used: group.node.attrs.testname || '1', others: usable.slice(1).map((g) => g.node.attrs.testname || classOf(g.node)) });
  if (groups.some((it) => AROUND.has(it.cls) && hasHttp(it))) note('setup');

  const form = {};
  const clamp = (key, value, lo, hi = MAX[key]) => {
    if (value === null) return false;
    const v = Math.min(hi, Math.max(lo, Math.round(value)));
    if (v !== value) note('clamped', { key, from: value, to: v });
    form[key] = v;
    return true;
  };
  if (!clamp('users', number(get(group.node, 'ThreadGroup.num_threads')), 1)) note('threads');
  clamp('rampSec', number(get(group.node, 'ThreadGroup.ramp_time')), 0);
  const main = named(group.node, 'ThreadGroup.main_controller');
  const loops = number(get(main, 'LoopController.loops'));
  const scheduled = prop(group.node, 'ThreadGroup.scheduler') === 'true';
  const seconds = scheduled ? number(get(group.node, 'ThreadGroup.duration')) : null;
  form.infinite = prop(main, 'LoopController.continue_forever') === 'true' ? loops === null || loops < 0 : loops !== null && loops < 0;
  if (form.infinite) {
    if (!seconds || !clamp('durationSec', seconds, 10)) note('forever');
  } else {
    clamp('loops', loops, 1);
    if (seconds) note('lifetime', { s: seconds });
  }
  if (scheduled && number(get(group.node, 'ThreadGroup.delay'))) note('delay');
  const onError = prop(group.node, 'ThreadGroup.on_sample_error') || 'continue';
  if (/^stop/.test(onError)) note('stopOnError');

  /* Elements that apply to every request next to or below them */
  const extractors = {
    RegexExtractor(node) {
      const name = prop(node, 'RegexExtractor.refname');
      const expr = get(node, 'RegexExtractor.regex');
      const field = prop(node, 'RegexExtractor.useHeaders') || 'false';
      const out = { name, pick: pick(prop(node, 'RegexExtractor.match_number')), fallback: get(node, 'RegexExtractor.default') };
      if (!/^\s*(\$1\$)?\s*$/.test(prop(node, 'RegexExtractor.template'))) return null;
      if (field === 'true') {
        const cookie = /^Set-Cookie:\s*(?:\\s\*)?([\w.-]+)=\(/i.exec(expr);
        const header = /^\^?([\w-]+):\s*(?:\\s\*)?\(\.[+*]\??\)\$?$/.exec(expr);
        return cookie ? { ...out, from: 'cookie', expr: cookie[1] } : header ? { ...out, from: 'header', expr: header[1] } : null;
      }
      if (field !== 'false' && field !== 'unescaped') return null;
      try {
        new RegExp(expr);
      } catch {
        return null;
      }
      return expr ? { ...out, from: 'regex', expr } : null;
    },
    BoundaryExtractor(node) {
      const left = get(node, 'BoundaryExtractor.lboundary');
      const right = get(node, 'BoundaryExtractor.rboundary');
      if ((prop(node, 'BoundaryExtractor.useHeaders') || 'false') !== 'false' || !left || !right) return null;
      return { name: prop(node, 'BoundaryExtractor.refname'), from: 'regex', expr: `${escapeRegex(left)}([\\s\\S]*?)${escapeRegex(right)}`, pick: pick(prop(node, 'BoundaryExtractor.match_number')), fallback: get(node, 'BoundaryExtractor.default') };
    },
    JSONPostProcessor(node) {
      const part = (name) => sub(prop(node, `JSONPostProcessor.${name}`)).split(';').map((s) => s.trim());
      const [paths, usual, numbers] = ['jsonPathExprs', 'defaultValues', 'match_numbers'].map(part);
      return prop(node, 'JSONPostProcessor.referenceNames')
        .split(';')
        .map((name, i) => (jsonPath(paths[i] || '') ? { name: name.trim(), from: 'json', expr: jsonPath(paths[i]), pick: pick(numbers[i]), fallback: usual[i] || '' } : null));
    },
  };
  const pick = (n) => {
    if (n && n !== '0' && n !== '1') noteName('match', n);
    return n === '0' ? 'random' : 'first';
  };

  const checks = {
    ResponseAssertion(node) {
      const type = Number(prop(node, 'Assertion.test_type')) || 0;
      const not = !!(type & 4);
      const any = !!(type & 32);
      const how = type & 27; // 1 matches, 2 contains, 8 equals, 16 substring
      const field = prop(node, 'Assertion.test_field');
      // JMeter writes "Asserion" in its files.
      const texts = (rows(node, 'Asserion.test_strings').length ? rows(node, 'Asserion.test_strings') : rows(node, 'Assertion.test_strings')).map((c) => sub(c.text).trim()).filter(Boolean);
      if (!texts.length) return [];
      if (field.endsWith('response_code')) {
        const value = not ? null : statusList(texts);
        return value ? { type: 'status', value } : null;
      }
      if (!field.endsWith('response_data') || (how !== 16 && how !== 2) || (any && texts.length > 1)) return null;
      return texts.map((s) => (how === 16 ? s : plainText(s))).map((value) => (value ? { type: not ? 'not_text' : 'text', value } : null));
    },
    JSONPathAssertion(node) {
      const path = jsonPath(get(node, 'JSON_PATH'));
      if (!path || prop(node, 'INVERT') === 'true') return null;
      if (prop(node, 'JSONVALIDATION') !== 'true') return { type: 'json', value: path };
      if (prop(node, 'EXPECT_NULL') === 'true') return { type: 'json', value: `${path} = null` };
      const expected = get(node, 'EXPECTED_VALUE');
      const value = prop(node, 'ISREGEX') === 'false' ? expected : plainText(expected);
      return value === null ? null : { type: 'json', value: `${path} = ${value}` };
    },
    DurationAssertion(node) {
      const n = number(get(node, 'DurationAssertion.duration'));
      return n ? { type: 'max_ms', value: String(Math.round(n)) } : [];
    },
  };

  /** What one level of the tree adds for the requests in it. */
  function collect(scope, tree) {
    const s = { ...scope, headers: new Map(scope.headers), defaults: [...scope.defaults], extract: [...scope.extract], assert: [...scope.assert] };
    const take = (key, made, what) => {
      for (const x of [made].flat()) {
        if (x) s[key].push(x);
        else noteName('unsupported', what);
      }
    };
    for (const { node, cls } of items(tree)) {
      const what = node.attrs.testname && node.attrs.testname !== cls ? `${node.attrs.testname} (${cls})` : cls;
      if (cls === 'HeaderManager') {
        for (const h of rows(node, 'HeaderManager.headers')) {
          const name = get(h, 'Header.name');
          if (name) s.headers.set(name.toLowerCase(), `${name}: ${get(h, 'Header.value').replace(/\s*[\r\n]+\s*/g, ' ')}`);
        }
      } else if (cls === 'ConfigTestElement') s.defaults.unshift(node);
      else if (Object.hasOwn(extractors, cls)) take('extract', extractors[cls](node), what);
      else if (Object.hasOwn(checks, cls)) take('assert', checks[cls](node), what);
      else if (Object.hasOwn(TIMERS, cls)) s.pauseMs += TIMERS[cls](number(get(node, 'ConstantTimer.delay')) || 0, number(get(node, 'RandomTimer.range')) || 0);
      else if (cls === 'CookieManager') {
        if (rows(node, 'CookieManager.cookies').length) note('cookies');
      } else if (cls === 'AuthManager') {
        if (rows(node, 'AuthManager.auth_list').length) note('auth');
      } else if (!QUIET.has(cls) && !HTTP.has(cls) && !THREADS.test(cls) && !/Controll?er?$/.test(cls) && !['Arguments', 'CSVDataSet', 'TestPlan'].includes(cls)) noteName('unsupported', what);
    }
    return s;
  }

  const steps = [];
  const pauses = [];
  function request(node, scope) {
    const from = (name) => get(node, name) || scope.defaults.map((d) => get(d, name)).find(Boolean) || '';
    const name = (node.attrs.testname || '').trim();
    const method = (get(node, 'HTTPSampler.method') || 'GET').toUpperCase();
    if (!METHODS.includes(method)) return noteName('method', `${method} ${name}`.trim());
    const argsOf = (n) => rows(named(n, 'HTTPsampler.Arguments'), 'Arguments.arguments').map((a) => ({ name: get(a, 'Argument.name'), value: sub(rawProp(a, 'Argument.value')), encoded: prop(a, 'HTTPArgument.always_encode') === 'false' }));

    const path = from('HTTPSampler.path');
    const domain = from('HTTPSampler.domain').replace(/^https?:\/\//i, '').replace(/\/+$/, '');
    const port = from('HTTPSampler.port');
    const protocol = (from('HTTPSampler.protocol') || (port === '443' ? 'https' : 'http')).toLowerCase().replace(/:.*$/, '');
    let url = path;
    if (!/^https?:\/\//i.test(path)) {
      const site = domain ? `${protocol}://${domain}${port && port !== '0' && port !== (protocol === 'https' ? '443' : '80') ? `:${port}` : ''}` : '';
      url = `${site}${path.startsWith('/') ? '' : '/'}${path}`;
      if (!site) noteName('noSite', name || path || '/');
    }
    if (/^https?:\/\/[^/?#]*\$\{/i.test(url)) noteName('siteVar', url.match(/\$\{[^}]*\}/)[0]);

    const args = argsOf(node);
    const raw = prop(node, 'HTTPSampler.postBodyRaw') === 'true' || (method !== 'GET' && args.length > 0 && args.every((a) => !a.name));
    const body = raw ? args.map((a) => a.value).join('') : '';
    if (raw && method === 'GET' && body.trim()) noteName('getBody', name || path);
    const params = raw ? [] : [...args, ...scope.defaults.flatMap(argsOf).filter((d) => !args.some((a) => a.name === d.name))].filter((a) => a.name);
    if (rows(named(node, 'HTTPsampler.Files'), 'HTTPFileArgs.files').length) noteName('files', name || path);
    else if (prop(node, 'HTTPSampler.DO_MULTIPART_POST') === 'true' && method !== 'GET') noteName('multipart', name || path);

    const cap = (list) => {
      if (list.length > MAX.rows) noteName('tooManyRows', name || path);
      return list.slice(0, MAX.rows);
    };
    const follow = prop(node, 'HTTPSampler.follow_redirects');
    pauses.push(scope.pauseMs);
    steps.push({
      name: /^HTTP Request$/i.test(name) || name === url || name === path ? '' : name.slice(0, 60),
      method,
      url,
      once: scope.once,
      follow: follow !== 'false' || prop(node, 'HTTPSampler.auto_redirects') === 'true',
      params: params.map((a) => ({ name: a.name, value: a.encoded ? decoded(a.value) : a.value })),
      headers: [...scope.headers.values()].join('\n'),
      body: method === 'GET' ? '' : body,
      extract: cap(scope.extract).map((x) => ({ ...x, fallback: x.fallback || fixed.get(x.name) || '' })),
      assert: cap(scope.assert).map((x) => ({ ...x })),
    });
  }

  function walk(tree, scope, depth = 0) {
    if (depth > DEPTH) return;
    for (const { node, cls, kids } of items(tree)) {
      if (HTTP.has(cls)) request(node, collect(scope, kids));
      else if (THREADS.test(cls) || cls === 'TestFragmentController') continue;
      else if (/Controll?er?$|InterleaveControl$/.test(cls)) {
        const one = cls === 'LoopController' && get(node, 'LoopController.loops') === '1';
        if (cls === 'ModuleController' || cls === 'IncludeController') noteName('include', node.attrs.testname || cls);
        else if (!GROUPING.has(cls) && !one) noteName('controller', node.attrs.testname || cls);
        walk(kids, { ...collect(scope, kids), once: scope.once || cls === 'OnceOnlyController' }, depth + 1);
      }
    }
  }
  const base = collect({ headers: new Map(), defaults: [], extract: [], assert: [], pauseMs: 0, once: false }, plan.kids);
  walk(group.kids, collect(base, group.kids));
  if (!steps.length) return { error: 'noRequests' };

  /* One test puts load on one site */
  const originOf = (u) => {
    try {
      return /^https?:/i.test(u) ? new URL(u.replace(REF, 'x')).origin : '';
    } catch {
      return '';
    }
  };
  const site = steps.map((s) => originOf(s.url)).find(Boolean) || '';
  const kept = steps.map((s, i) => ({ s, pause: pauses[i], origin: originOf(s.url) })).filter(({ origin }) => {
    if (!origin || origin === site) return true;
    noteName('otherSite', new URL(origin).host);
    return false;
  });
  if (kept.length > MAX.steps) note('tooManySteps', { n: kept.length, max: MAX.steps });
  const used = kept.slice(0, MAX.steps);
  if (used.filter(({ s }) => s.method !== 'GET').length > MAX.writes) note('writes', { max: MAX.writes });

  /* Timers: one pause for all requests here */
  const pauseMs = used.reduce((a, u) => a + u.pause, 0) / used.length;
  if (new Set(used.map((u) => u.pause)).size > 1) note('pause');
  form.pauseSec = Math.min(MAX.pauseSec, Math.round(pauseMs / 100) / 10);
  if (pauseMs > MAX.pauseSec * 1000) note('clamped', { key: 'pauseSec', from: Math.round(pauseMs / 100) / 10, to: MAX.pauseSec });

  /* Test data */
  let csv = null;
  if (csvs.length) {
    const mark = get(csvs[0], 'delimiter');
    csv = { file: get(csvs[0], 'filename').split(/[\\/]/).pop(), names: csvNames, delimiter: mark === '\\t' ? '\t' : mark || ',', skipFirst: prop(csvs[0], 'ignoreFirstLine') === 'true' };
    if (csvs.length > 1) note('csvMore', { used: csv.file });
  }

  /* Names this tool cannot fill in */
  const known = new Set(changing);
  for (const { s } of used) {
    for (const text of [s.url, s.body, s.headers, ...s.params.map((p) => p.value), ...s.assert.map((a) => a.value)]) {
      for (const m of text.matchAll(/\$\{\s*(__\w+|[A-Za-z_][\w.-]*)\s*(?:\}|\(([^()]*))/g)) {
        if (!m[1].startsWith('__')) {
          if (!known.has(m[1]) && !(csv && !csv.names.length)) noteName('unknownVar', m[1]);
        } else if (!JMX_FUNCTIONS.includes(m[1])) noteName('unknownFunction', m[1]);
        else if (m[1] === '__time' && m[2]?.trim()) noteName('unknownFunction', `__time(${m[2].trim()})`);
      }
    }
  }
  for (const [id, names] of lists) note(id, { names: [...names] });

  form.scenario = { onError: onError === 'continue' ? 'continue' : 'next', dataMode: 'iteration', dataName: csv?.file || '', steps: used.map(({ s }) => s) };
  return { form, csv, notes };
}

/** A value the plan holds already encoded, as plain text: it is encoded again when it is sent. */
function decoded(value) {
  try {
    return value
      .split(/(\$\{(?:[^{}]|\{[^{}]*\})*\})/)
      .map((part, i) => (i % 2 ? part : decodeURIComponent(part.replace(/\+/g, ' '))))
      .join('');
  } catch {
    return value;
  }
}

/** The text of a CSV file with the header row this tool needs: JMeter keeps the names in the plan. */
export function csvWithHeader(text, csv) {
  let s = text.replace(/^﻿/, '');
  if (!csv?.names.length) return s;
  if (csv.skipFirst) s = s.replace(/^[^\r\n]*(\r\n|\r|\n|$)/, '');
  return `${csv.names.join(csv.delimiter)}\n${s}`;
}
