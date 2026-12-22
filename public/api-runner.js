/* API Testing module: run a collection or a folder: its requests one after another, with their tests. */

import { t } from './i18n.js';
import { el, openModal } from './dom.js';
import { iconText } from './icons.js';
import { timeOf, walk } from './api-model.js';
import { execute } from './api-run.js';
import { renderResponse, testList } from './api-response.js';
import { environment } from './api-state.js';

/** The requests of a folder or collection, in order, with the folders above them. */
export function requestsOf(items, above) {
  const out = [];
  walk(items, (x, over) => x.type === 'request' && out.push({ item: x, above: over }), above);
  return out;
}

const DELAY_MAX = 60_000;
const wait = (ms, signal) =>
  new Promise((resolve) => {
    const timer = setTimeout(resolve, ms);
    signal.addEventListener('abort', () => (clearTimeout(timer), resolve()), { once: true });
  });

const ranTests = (r) => r.tests.filter((x) => !x.skipped);
/** An error status nobody wrote a test for. With tests, those decide: a 401 can be what is expected. */
const errorStatus = (r) => !r.problem && !ranTests(r).length && r.answer?.status >= 400;
const failed = (r) => !!r.problem || errorStatus(r) || ranTests(r).some((x) => !x.pass);

/**
 * @param {object} tab  { run: { off: Set, times, delay, stop, results, busy, abort } }
 * @param {{ collection: object, list: { item: object, above: object[] }[], name: string, onState: () => void }} o
 */
export function runnerPage(tab, { collection, list, onState }) {
  const run = (tab.run ??= { off: new Set(), times: 1, delay: 0, stop: false, results: [], busy: null });
  const box = el('div', { className: 'ap-page ap-runner' });
  tab.redrawRun = () => box.isConnected && draw();

  async function start() {
    const chosen = list.filter(({ item }) => !run.off.has(item.id));
    if (!chosen.length || run.busy) return;
    const abort = new AbortController();
    Object.assign(run, { results: [], busy: abort, total: chosen.length * run.times, startedAt: Date.now(), finishedAt: null });
    onState();
    const which = box.querySelector('.ap-pick');
    if (which) which.open = false; // room for the results
    tab.redrawRun();
    outer: for (let n = 1; n <= run.times; n++) {
      let jumps = 0;
      for (let i = 0; i < chosen.length; i++) {
        if (abort.signal.aborted) break outer;
        const { item, above } = chosen[i];
        run.now = item.name;
        tab.redrawRun();
        const r = await execute(structuredClone(item), { collection, above, signal: abort.signal, iteration: n, iterations: run.times }).catch((err) => ({ tests: [], logs: [], problem: { code: 'refused', text: err.message } }));
        if (r.problem?.code === 'cancelled') break outer;
        run.results.push({ ...r, item, n });
        onState();
        if (run.stop && failed(r)) break outer;
        if (r.next === null) break; // setNextRequest(null): this round is over
        if (r.next !== undefined) {
          const to = chosen.findIndex((x) => x.item.name === r.next || x.item.id === r.next);
          if (to >= 0 && jumps++ < 100) i = to - 1; // a script that jumps back for ever is stopped after 100 times
        }
        if (run.delay && (i < chosen.length - 1 || n < run.times)) await wait(run.delay, abort.signal);
      }
    }
    Object.assign(run, { busy: null, now: '', finishedAt: Date.now(), stopped: abort.signal.aborted });
    onState();
    tab.redrawRun();
  }

  const number = (key, max, label) => {
    const input = el('input', { type: 'number', className: 'ap-in', min: key === 'times' ? 1 : 0, max, value: run[key], disabled: !!run.busy, onchange: () => {
      run[key] = Math.min(Math.max(Math.round(Number(input.value)) || 0, key === 'times' ? 1 : 0), max);
      input.value = run[key];
    } });
    return el('label', { className: 'ap-field' }, [el('span', { textContent: label }), input]);
  };

  function detail(r) {
    const m = openModal({ title: `${r.item.method} ${r.item.name}`, className: 'ap-modal wide' });
    const res = el('div', { className: 'ap-response in-modal' });
    m.body.append(res);
    renderResponse(res, { result: r, view: { tab: r.tests.length ? 'tests' : 'body' } });
  }

  function draw() {
    const on = list.filter(({ item }) => !run.off.has(item.id)).length;
    const writes = list.filter(({ item }) => !run.off.has(item.id) && !['GET', 'HEAD', 'OPTIONS'].includes(item.method)).length;
    const tests = run.results.flatMap((r) => r.tests.filter((x) => !x.skipped));
    const bad = run.results.filter(failed).length;
    const go = run.busy
      ? el('button', { type: 'button', className: 'btn', textContent: t('api.run.stopNow'), onclick: () => run.busy?.abort() })
      : el('button', { type: 'button', className: 'btn primary has-ico', disabled: !on, onclick: start }, iconText('play', t('api.run.start', { n: on * run.times })));
    const stop = el('input', { type: 'checkbox', checked: run.stop, disabled: !!run.busy, onchange: () => (run.stop = stop.checked) });
    const pick = el('details', { className: 'ap-pick', open: !run.results.length && !run.busy }, [
      el('summary', { textContent: t('api.run.which', { n: on, all: list.length }) }),
      el('ul', {}, list.map(({ item, above }) => {
        const c = el('input', { type: 'checkbox', checked: !run.off.has(item.id), disabled: !!run.busy, onchange: () => (c.checked ? run.off.delete(item.id) : run.off.add(item.id), draw()) });
        return el('li', {}, [el('label', {}, [c, el('b', { className: `ap-tag m-${item.method.toLowerCase()}`, textContent: item.method }), el('span', { textContent: item.name }), above.length ? el('small', { textContent: above.map((f) => f.name).join(' / ') }) : null])]);
      })),
    ]);
    const done = run.results.length;
    const summary = run.busy || done
      ? el('div', { className: `ap-run-sum ${run.busy ? '' : bad ? 'bad' : run.stopped ? '' : 'ok'}` }, [
          el('strong', { textContent: run.busy ? t('api.run.busy', { n: Math.min(done + 1, run.total), all: run.total, name: run.now }) : run.stopped ? t('api.run.stopped', { n: done, all: run.total }) : bad ? t('api.run.failed', { n: bad, all: done }) : t('api.run.passed', { n: done }) }),
          el('span', { textContent: t('api.run.tests', { ok: tests.filter((x) => x.pass).length, all: tests.length }) }),
          run.finishedAt ? el('span', { textContent: timeOf(run.finishedAt - run.startedAt) }) : null,
        ])
      : null;
    const open = pickOpen(box);
    if (open !== null) pick.open = open;
    box.replaceChildren(
      el('div', { className: 'ap-run-form' }, [number('times', 100, t('api.run.times')), number('delay', DELAY_MAX, t('api.run.delay')), el('label', { className: 'toggle' }, [stop, el('span', { textContent: t('api.run.stop') })]), el('span', { className: 'ap-grow' }), go]),
      el('p', { className: `ap-hint${writes ? ' warn' : ''}`, textContent: `${environment() ? t('api.run.env', { name: environment().name }) : t('api.run.noEnv')} ${writes ? t('api.run.writes', { n: writes }) : ''}` }),
      pick,
      ...(summary ? [summary] : []),
      el('ul', { className: 'ap-run-list' }, run.results.map((r) => {
        const a = r.answer;
        const ran = r.tests.filter((x) => !x.skipped);
        const li = el('li', { className: failed(r) ? 'bad' : 'ok' }, [
          el('button', { type: 'button', className: 'ap-run-row', onclick: () => detail(r) }, [
            el('b', { className: `ap-tag m-${r.item.method.toLowerCase()}`, textContent: r.item.method }),
            el('span', { className: 'ap-run-name', textContent: run.times > 1 ? `${r.item.name} · ${t('api.run.round', { n: r.n })}` : r.item.name }),
            el('span', { className: 'ap-run-code', textContent: a && !a.error ? `${a.status} · ${timeOf(a.ms)}` : r.skipped ? t('api.test.skipped') : t('api.run.notSent') }),
            el('span', { className: 'ap-run-tests', textContent: ran.length ? t('api.run.tests', { ok: ran.filter((x) => x.pass).length, all: ran.length }) : t('api.run.noTests') }),
          ]),
        ]);
        const wrong = r.tests.filter((x) => !x.pass && !x.skipped);
        if (wrong.length) li.append(testList(wrong));
        if (r.problem) li.append(el('p', { className: 'ap-run-why', textContent: r.problem.text || t(`api.problem.${r.problem.code}`, { names: (r.problem.names || []).map((n) => `{{${n}}}`).join(', '), name: r.problem.name }) }));
        if (errorStatus(r)) li.append(el('p', { className: 'ap-run-why', textContent: t('api.run.errorStatus', { status: a.status }) }));
        return li;
      })),
    );
  }
  draw();
  return box;
}

/** Whether the list of requests is open now (null: not on screen yet). */
const pickOpen = (box) => box.querySelector('.ap-pick')?.open ?? null;
