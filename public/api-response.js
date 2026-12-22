/* API Testing module: the answer to a request. Body (readable, raw or as a page), cookies, headers, test
 * results and what was really sent. */

import { t } from './i18n.js';
import { downloadBlob, el, safeName, toast } from './dom.js';
import { icon } from './icons.js';
import { prettyJson, prettyXml, sizeOf, timeOf } from './api-model.js';
import { colour, iconButton, openMenu, tabRow } from './api-fields.js';
import { parseSetCookieLine } from './api-cookies.js';

const COPY = 'M9 9h11v11H9zM5 15H4V4h11v1';
const SAVE = 'M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4.5 20h15';
const PRETTY_MAX = 2_000_000;
const LINES_MAX = 6000;

export async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
  } catch {
    // The clipboard needs https or localhost; on the office network the old way still works.
    const a = el('textarea', { value: text });
    (document.querySelector('dialog[open]') || document.body).append(a);
    a.select();
    document.execCommand('copy');
    a.remove();
  }
  toast(t('api.copied'), 'info');
}

const headerOf = (a, name) => a.headers.find(([k]) => k.toLowerCase() === name)?.[1] || '';

export function langOf(a) {
  const type = headerOf(a, 'content-type').toLowerCase();
  if (/json/.test(type)) return 'json';
  if (/html/.test(type)) return 'html';
  if (/xml/.test(type)) return 'xml';
  if (/javascript/.test(type)) return 'javascript';
  const s = (a.text || '').trimStart();
  if (/^[[{]/.test(s) && s.length < PRETTY_MAX && prettyJson(s) !== null) return 'json';
  return /^<(!doctype|html)/i.test(s) ? 'html' : /^</.test(s) ? 'xml' : 'text';
}

const statusClass = (s) => (s >= 500 ? 'err' : s >= 400 ? 'warn' : s >= 300 ? 'info' : 'ok');
export const statusChip = (a) => el('span', { className: `ap-status ${statusClass(a.status)}`, textContent: `${a.status} ${a.statusText || ''}`.trim() });

/** Text in numbered lines; huge ones as plain text. */
function codeLines(text, lang) {
  const lines = text.split('\n');
  if (lines.length > LINES_MAX || text.length > PRETTY_MAX) return el('pre', { className: 'ap-text', textContent: text });
  const pre = el('pre', { className: 'ap-lines' });
  pre.innerHTML = lines.map((l) => `<span class="l">${l.length > 20_000 ? colour(l, 'text') : colour(l, lang) || ' '}</span>`).join('');
  return pre;
}

/* ---------------- Search in the body ---------------- */

function searcher(getBox) {
  const can = globalThis.CSS?.highlights && globalThis.Highlight;
  const count = el('span', { className: 'ap-find-n' });
  const input = el('input', { type: 'search', className: 'ap-in', placeholder: t('api.res.find') });
  input.setAttribute('aria-label', t('api.res.find'));
  let ranges = [];
  let at = 0;
  const show = () => {
    CSS.highlights.set('ap-found', new Highlight(...ranges));
    CSS.highlights.set('ap-found-now', new Highlight(...ranges.slice(at, at + 1)));
    count.textContent = input.value ? (ranges.length ? `${at + 1}/${ranges.length}` : '0') : '';
    ranges[at]?.startContainer.parentElement?.scrollIntoView({ block: 'nearest' });
  };
  const find = () => {
    ranges = [];
    at = 0;
    const q = input.value.toLowerCase();
    if (q) {
      const nodes = [];
      let all = '';
      const w = document.createTreeWalker(getBox(), NodeFilter.SHOW_TEXT);
      while (w.nextNode()) (nodes.push([all.length, w.currentNode]), (all += w.currentNode.data));
      const low = all.toLowerCase();
      const place = (pos) => {
        let lo = 0;
        let hi = nodes.length - 1;
        while (lo < hi) {
          const mid = (lo + hi + 1) >> 1;
          if (nodes[mid][0] <= pos) lo = mid;
          else hi = mid - 1;
        }
        return [nodes[lo][1], pos - nodes[lo][0]];
      };
      for (let i = low.indexOf(q); i >= 0 && ranges.length < 1000; i = low.indexOf(q, i + q.length)) {
        const r = new Range();
        r.setStart(...place(i));
        const [n, o] = place(i + q.length - 1);
        r.setEnd(n, o + 1);
        ranges.push(r);
      }
    }
    show();
  };
  input.addEventListener('input', find);
  input.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !ranges.length) return;
    e.preventDefault();
    e.stopPropagation();
    at = (at + (e.shiftKey ? -1 : 1) + ranges.length) % ranges.length;
    show();
  });
  return { box: el('span', { className: 'ap-find', hidden: !can }, [input, count]), find: () => can && find() };
}

/* ---------------- The panels ---------------- */

function bodyPanel(a, view, redraw) {
  const lang = view.lang || langOf(a);
  if (a.text === null || a.text === undefined) {
    if (!a.base64) return [el('p', { className: 'ap-hint', textContent: t('api.res.empty') })];
    const type = headerOf(a, 'content-type').split(';')[0].trim();
    const save = el('button', { type: 'button', className: 'btn small', textContent: t('api.res.saveFile'), onclick: () => saveBody(a) });
    if (/^image\/(png|jpe?g|gif|webp|avif|bmp|x-icon|vnd\.microsoft\.icon)$/i.test(type)) return [el('div', { className: 'ap-image' }, [el('img', { src: `data:${type};base64,${a.base64}`, alt: t('api.res.image') })]), save];
    return [el('p', { className: 'ap-hint', textContent: t(a.undecodable ? 'api.res.undecodable' : 'api.res.binary', { type: type || '?', size: sizeOf(a.size.decoded) }) }), save];
  }
  if (!a.text) return [el('p', { className: 'ap-hint', textContent: t('api.res.empty') })];
  const mode = view.mode || 'pretty';
  const modes = [['pretty', t('api.res.pretty')], ['raw', t('api.res.raw')], ...(lang === 'html' ? [['preview', t('api.res.preview')]] : [])];
  const seg = el('span', { className: 'seg' }, modes.map(([id, label]) => {
    const b = el('button', { type: 'button', className: id === mode ? 'on' : '', textContent: label, onclick: () => ((view.mode = id), redraw()) });
    b.setAttribute('aria-pressed', String(id === mode));
    return b;
  }));
  const pick = el('select', { className: 'ap-type', onchange: () => ((view.lang = pick.value), redraw()) }, ['json', 'xml', 'html', 'javascript', 'text'].map((l) => el('option', { value: l, textContent: t(`api.lang.${l}`) })));
  pick.value = lang;
  pick.setAttribute('aria-label', t('api.res.format'));
  let text = a.text;
  if (mode === 'pretty' && text.length < PRETTY_MAX) text = lang === 'json' ? (prettyJson(text) ?? text) : lang === 'xml' || lang === 'html' ? prettyXml(text) : text;
  let content;
  if (mode === 'preview') {
    // As the server sent it, without running its scripts.
    content = el('iframe', { className: 'ap-preview', srcdoc: a.text, title: t('api.res.preview') });
    content.setAttribute('sandbox', '');
  } else content = codeLines(text, mode === 'raw' ? 'text' : lang);
  const search = searcher(() => content);
  const tools = el('div', { className: 'ap-res-tools' }, [seg, mode === 'pretty' ? pick : null, el('span', { className: 'ap-grow' }), mode === 'preview' ? null : search.box, iconButton(COPY, t('api.res.copy'), () => copy(text)), iconButton(SAVE, t('api.res.saveFile'), () => saveBody(a))]);
  return [tools, a.truncated ? el('p', { className: 'ap-hint warn', textContent: t('api.res.truncated', { size: sizeOf(a.text.length) }) }) : null, el('div', { className: 'ap-res-body' }, [content])];
}

function saveBody(a) {
  const type = headerOf(a, 'content-type').split(';')[0].trim() || 'text/plain';
  const ext = { json: 'json', html: 'html', xml: 'xml', javascript: 'js' }[a.text === null ? '' : langOf(a)] || { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/gif': 'gif', 'image/webp': 'webp', 'application/pdf': 'pdf', 'application/zip': 'zip', 'text/csv': 'csv' }[type] || (a.text === null ? 'bin' : 'txt');
  const data = a.text ?? Uint8Array.from(atob(a.base64 || ''), (c) => c.charCodeAt(0));
  let name = 'response';
  try {
    name = safeName(new URL(a.request.url).pathname.split('/').filter(Boolean).pop() || 'response').slice(0, 60);
  } catch {
    /* an example has no address */
  }
  downloadBlob(new Blob([data], { type }), name.endsWith(`.${ext}`) ? name : `${name}.${ext}`);
}

export function pairs(list) {
  return el('table', { className: 'ap-pairs' }, [el('tbody', {}, list.map(([k, v]) => el('tr', {}, [el('th', { textContent: k }), el('td', { textContent: v })])))]);
}

const cookieLines = (a) => a.headers.filter(([k]) => k.toLowerCase() === 'set-cookie').map(([, v]) => parseSetCookieLine(v));

function cookiePanel(a) {
  const list = cookieLines(a);
  if (!list.length) return [el('p', { className: 'ap-hint', textContent: t('api.res.noCookies') })];
  return [
    el('div', { className: 'ap-scroll' }, [
      el('table', { className: 'ap-pairs wide' }, [
        el('thead', {}, [el('tr', {}, ['name', 'value', 'domain', 'path', 'expires', 'flags'].map((k) => el('th', { textContent: t(`api.cookie.${k}`) })))]),
        el('tbody', {}, list.map((c) => el('tr', {}, [c.name, c.value, c.domain || '–', c.path || '/', c.expires || t('api.cookie.session'), c.flags || '–'].map((v) => el('td', { textContent: v }))))),
      ]),
    ]),
  ];
}

export function testList(tests) {
  return el('ul', { className: 'ap-tests' }, tests.map((x) =>
    el('li', { className: x.skipped ? 'skip' : x.pass ? 'ok' : 'bad' }, [
      el('span', { className: 'ap-verdict', textContent: t(x.skipped ? 'api.test.skipped' : x.pass ? 'api.test.pass' : 'api.test.fail') }),
      el('div', {}, [el('strong', { textContent: x.name }), x.from ? el('small', { textContent: ` · ${x.from}` }) : null, x.error ? el('p', { textContent: x.error }) : null]),
    ]),
  ));
}

function sentPanel(a, logs) {
  const out = [];
  if (logs.length) out.push(el('h4', { textContent: t('api.sent.logs') }), el('ul', { className: 'ap-logs' }, logs.map((l) => el('li', { className: l.level }, [el('small', { textContent: `${t(`api.phase.${l.phase}`)}${l.from ? ` · ${l.from}` : ''}` }), el('code', { textContent: l.text })]))));
  if (!a?.request) return out.length ? out : [el('p', { className: 'ap-hint', textContent: t('api.sent.none') })];
  if (a.hops?.length) out.push(el('h4', { textContent: t('api.sent.hops', { n: a.hops.length }) }), el('ol', { className: 'ap-hops' }, a.hops.map((h) => el('li', {}, [el('b', { textContent: `${h.status} ${h.method} ` }), `${h.url} → ${h.location}`]))));
  out.push(el('h4', { textContent: t('api.sent.request') }), el('p', { className: 'ap-sent-url' }, [el('b', { textContent: a.request.method }), ` ${a.request.url}`]), pairs(a.request.headers));
  if (a.sentBody && !(a.hops?.length && a.request.method === 'GET')) out.push(el('h4', { textContent: t('api.sent.body') }), codeLines(a.sentBody.length > 200_000 ? `${a.sentBody.slice(0, 200_000)}…` : a.sentBody, /^\s*[[{]/.test(a.sentBody) ? 'json' : 'text'));
  return out;
}

function timeMenu(a, button) {
  const parts = [['dns', a.timing.dns], ['tcp', a.timing.tcp], ['tls', a.timing.tls], ['wait', a.timing.wait], ['download', a.timing.download]].filter(([, v]) => v !== null && v !== undefined);
  openMenu(button, [...parts.map(([k, v]) => ({ label: `${t(`api.time.${k}`)}: ${timeOf(v)}`, run: () => {} })), null, { label: `${t('api.time.total')}: ${timeOf(a.ms)}`, run: () => {} }]);
}

/* ---------------- All of it ---------------- */

/**
 * @param {HTMLElement} box
 * @param {object} o
 * @param {object | null} o.result       from execute() (api-run.js)
 * @param {object} o.view                what the tester chose here: { tab, mode, lang }
 * @param {number} [o.running]           since when it is being sent
 * @param {string} [o.example]           the name of the saved example that is shown
 * @param {() => void} [o.onCancel]
 * @param {(answer: object) => void} [o.onSaveExample]
 * @param {(what: string) => void} [o.onHelp]   "choose an environment", "allow redirects"
 */
export function renderResponse(box, o) {
  const { result, view } = o;
  const redraw = () => renderResponse(box, o);
  const head = el('div', { className: 'ap-res-head' }, [el('strong', { textContent: t(o.example ? 'api.res.example' : 'api.res.title', { name: o.example }) })]);
  if (o.running) {
    box.replaceChildren(head, el('div', { className: 'ap-wait' }, [el('span', { className: 'ap-spin' }), el('p', { textContent: t('api.res.sending') }), el('button', { type: 'button', className: 'btn small', textContent: t('api.cancel'), onclick: o.onCancel })]));
    return;
  }
  if (!result) {
    box.replaceChildren(head, el('div', { className: 'ap-wait' }, [icon('next'), el('p', { textContent: t('api.res.none') })]));
    return;
  }
  const { answer: a, problem, tests = [], logs = [] } = result;
  const ran = tests.filter((x) => !x.skipped);
  const passed = ran.filter((x) => x.pass).length;
  const answered = !!a && !a.error;
  if (answered) {
    const time = a.ms ? el('button', { type: 'button', className: 'ap-meta', textContent: timeOf(a.ms), title: t('api.time.title'), onclick: () => a.timing && timeMenu(a, time) }) : null;
    head.append(
      statusChip(a),
      ...(time ? [time] : []),
      ...(a.size ? [el('span', { className: 'ap-meta', textContent: sizeOf(a.size.body), title: t('api.res.size', { body: sizeOf(a.size.body), decoded: sizeOf(a.size.decoded), headers: sizeOf(a.size.headers) }) })] : []),
      ...(a.tls && !a.tls.ok ? [el('span', { className: 'ap-meta warn', textContent: t('api.res.tls'), title: t('api.res.tlsWhy', { error: a.tls.error || '' }) })] : []),
      el('span', { className: 'ap-grow' }),
      ...(o.onSaveExample ? [el('button', { type: 'button', className: 'btn small ghost', textContent: t('api.res.saveExample'), title: t('api.res.saveExampleWhy'), onclick: () => o.onSaveExample(a) })] : []),
    );
  }
  const tabs = [
    ...(answered || problem ? [{ id: 'body', label: t('api.res.body') }] : []),
    ...(answered ? [{ id: 'cookies', label: t('api.res.cookies'), count: cookieLines(a).length }, { id: 'headers', label: t('api.res.headers'), count: a.headers.length }] : []),
    { id: 'tests', label: t('api.res.tests'), count: ran.length ? `${passed}/${ran.length}` : 0, bad: passed < ran.length },
    { id: 'sent', label: t('api.res.sent'), count: logs.length },
  ];
  let tab = tabs.some((x) => x.id === view.tab) ? view.tab : tabs[0].id;
  if (problem && !answered) tab = view.tab === 'sent' || view.tab === 'tests' ? view.tab : 'body';
  const panel = el('div', { className: 'ap-res-panel' });
  if (tab === 'tests') panel.append(tests.length ? testList(tests) : el('p', { className: 'ap-hint', textContent: t(answered ? 'api.test.none' : 'api.test.notRun') }));
  else if (tab === 'sent') panel.append(...sentPanel(a, logs));
  else if (problem && !answered) panel.append(problemBox(problem, o.onHelp));
  else if (tab === 'cookies') panel.append(...cookiePanel(a));
  else if (tab === 'headers') panel.append(pairs(a.headers));
  else if (result.skipped) panel.append(el('p', { className: 'ap-hint', textContent: t('api.res.skipped') }));
  else panel.append(...bodyPanel(a, view, redraw).filter(Boolean));
  box.replaceChildren(head, tabRow(tabs, tab, (id) => ((view.tab = id), redraw()), 'small'), panel);
}

function problemBox(p, onHelp) {
  const names = (p.names || []).map((n) => `{{${n}}}`).join(', ');
  const text = p.code === 'send' || p.code === 'refused' ? p.text : t(`api.problem.${p.code}`, { names, name: p.name });
  return el('div', { className: `ap-problem${p.code === 'cancelled' ? ' calm' : ''}` }, [
    icon(p.code === 'cancelled' ? 'clock' : 'alert'),
    el('div', {}, [
      el('strong', { textContent: p.code === 'send' ? t('api.problem.send') : text }),
      ...(p.code === 'send' ? [el('p', { textContent: text }), p.detail ? el('small', { textContent: p.detail }) : null] : []),
      ...(p.code === 'missing' ? [el('p', { textContent: t('api.problem.missingHow') }), el('button', { type: 'button', className: 'btn small primary', textContent: t('api.problem.missingFix'), onclick: () => onHelp?.('missing', p.names) })] : []),
      ...(p.code === 'no_file' ? [el('p', { textContent: t('api.problem.no_fileHow') })] : []),
    ]),
  ]);
}
