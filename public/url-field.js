/* An address field that suggests what was checked before (Site Audit and Lighthouse together), to check it
 * again without typing. Clicking into the field shows everything, typing narrows it down. Picking one only
 * fills the field: the tester still starts the check. The addresses come from the saved results, so one
 * whose results were deleted is no longer suggested. */

import { t, addStrings } from './i18n.js';
import { el, serverFetch } from './dom.js';
import { icon } from './icons.js';
import { scannedUrls, findUrls, markParts } from './scanned-urls.js';

addStrings({
  en: {
    'uf.label': 'Addresses checked before',
    'uf.kind.sitecheck': 'Site Audit',
    'uf.kind.perf': 'Lighthouse',
  },
  id: {
    'uf.label': 'Alamat yang pernah dicek',
    'uf.kind.sitecheck': 'Audit Situs',
    'uf.kind.perf': 'Lighthouse',
  },
});

const SOURCES = { sitecheck: '/api/sitechecks', perf: '/api/perfs' };
const FRESH_MS = 10_000;
let lists = {}; // kept while the page is open, so the list is there at once
let readAt = 0;
let reading = null;

/** Read both histories again, at most every few seconds. One that cannot be read keeps what was known. */
function refresh() {
  if (Date.now() - readAt < FRESH_MS) return Promise.resolve();
  return (reading ??= Promise.all(
    Object.entries(SOURCES).map(async ([kind, url]) => {
      const res = await serverFetch(url).catch(() => null);
      const body = res?.ok ? await res.json().catch(() => null) : null;
      if (body?.checks) lists = { ...lists, [kind]: body.checks };
    }),
  ).finally(() => ((readAt = Date.now()), (reading = null))));
}

const timeLabel = (ms) => new Date(ms).toLocaleString(document.documentElement.lang || undefined, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
let fields = 0;

/**
 * @param {HTMLInputElement} input  its own "input" listeners hear a picked address too
 * @param {{icon?: string, sites?: boolean}} [o]  sites: suggest whole sites, not pages
 * @returns {HTMLElement} the field with its icon and list
 */
export function urlField(input, { icon: name = 'globe', sites = false } = {}) {
  const id = `url-list-${++fields}`;
  const list = el('div', { id, className: 'uf-list', role: 'listbox', ariaLabel: t('uf.label'), hidden: true });
  const box = el('div', { className: 'sc-ico-field' }, [icon(name), input, list]);
  Object.assign(input, { autocomplete: 'off', role: 'combobox', ariaAutoComplete: 'list', ariaExpanded: 'false' });
  input.setAttribute('aria-controls', id);
  let typed = false; // what stands in the field was typed now, not left from the last check
  let open = false;
  let shown = [];
  let active = -1;
  let drawn = '';

  function close() {
    open = false;
    active = -1;
    list.hidden = true;
    input.ariaExpanded = 'false';
    input.removeAttribute('aria-activedescendant');
  }

  function mark(i) {
    active = i;
    [...list.children].forEach((o, n) => (o.ariaSelected = String(n === i)));
    const row = list.children[i];
    if (!row) return input.removeAttribute('aria-activedescendant');
    input.setAttribute('aria-activedescendant', row.id);
    row.scrollIntoView({ block: 'nearest' });
  }

  function pick(x) {
    input.value = x.url;
    typed = false;
    close();
    input.dispatchEvent(new Event('input', { bubbles: true }));
    close(); // the event above counts as typing
    typed = false;
  }

  function draw() {
    if (!open) return;
    const query = typed ? input.value : '';
    const before = shown[active]?.url;
    shown = findUrls(scannedUrls(lists, { sites }), query);
    if (typed && shown.length === 1 && shown[0].url === input.value.trim()) shown = []; // nothing left to complete
    const now = JSON.stringify([shown, query]);
    if (now !== drawn) {
      drawn = now; // the same list stays as it is: a click may be under way
      list.replaceChildren(
        ...shown.map((x, i) =>
          el('div', { id: `${id}-${i}`, className: 'uf-item', role: 'option', ariaSelected: 'false', onclick: () => pick(x) }, [
            el('span', { className: 'uf-url' }, markParts(x.url, query).map(([text, hit]) => (hit ? el('mark', { textContent: text }) : text))),
            el('small', { textContent: `${x.kinds.map((k) => t(`uf.kind.${k}`)).join(', ')} · ${timeLabel(x.at)}` }),
          ]),
        ),
      );
    }
    list.hidden = !shown.length;
    input.ariaExpanded = String(shown.length > 0);
    mark(shown.findIndex((x) => x.url === before));
  }

  function show() {
    open = true;
    draw();
    refresh().then(draw);
  }

  input.addEventListener('click', () => open || show());
  input.addEventListener('input', () => {
    typed = true;
    show();
  });
  input.addEventListener('blur', close);
  list.addEventListener('mousedown', (e) => e.preventDefault()); // the field keeps the focus
  // On the way down, before the field's own Enter (which starts the check).
  box.addEventListener(
    'keydown',
    (e) => {
      if (e.isComposing) return;
      const up = e.key === 'ArrowUp';
      if (up || e.key === 'ArrowDown') {
        e.preventDefault();
        if (!open || list.hidden) return show();
        mark(active < 0 ? (up ? shown.length - 1 : 0) : (active + (up ? -1 : 1) + shown.length) % shown.length);
      } else if (e.key === 'Enter' && open && active >= 0) {
        e.preventDefault();
        e.stopPropagation();
        pick(shown[active]);
      } else if (e.key === 'Enter') close();
      else if (e.key === 'Escape' && open && !list.hidden) {
        e.preventDefault();
        e.stopPropagation();
        close();
      }
    },
    true,
  );
  return box;
}
