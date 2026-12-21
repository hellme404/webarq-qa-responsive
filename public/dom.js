/* Small DOM helpers shared by app.js and the feature modules. */

import { t, addStrings } from './i18n.js';

addStrings({
  en: {
    'err.server_unreachable': 'The QA server cannot be reached. Is it running (npm start)? Reload this page once it runs again.',
    'hist.more': 'Show all ({n})',
    'hist.less': 'Show fewer',
    'hist.delete': 'Delete',
    'hist.deleteTitle': 'Delete this result from the server, for every tester',
    'hist.confirmTitle': 'Delete this result?',
    'hist.confirm': '{what} is deleted from the server for every tester, with its files and exports. This cannot be undone.',
    'hist.deleted': 'Result deleted.',
    'hist.kept': 'Saved on the server for {days} days, so it survives a restart. In use: {used} of {max}; the oldest results go first when full.',
    'hist.keptShort': 'Saved on the server for {days} days.',
    'confirm.cancel': 'Cancel',
  },
  id: {
    'err.server_unreachable': 'Server QA tidak bisa dihubungi. Apakah servernya berjalan (npm start)? Muat ulang halaman ini setelah server berjalan lagi.',
    'hist.more': 'Tampilkan semua ({n})',
    'hist.less': 'Tampilkan lebih sedikit',
    'hist.delete': 'Hapus',
    'hist.deleteTitle': 'Hapus hasil ini dari server, untuk semua tester',
    'hist.confirmTitle': 'Hapus hasil ini?',
    'hist.confirm': '{what} dihapus dari server untuk semua tester, beserta file dan ekspornya. Tidak bisa dibatalkan.',
    'hist.deleted': 'Hasil dihapus.',
    'hist.kept': 'Disimpan di server selama {days} hari, tetap ada walau server restart. Terpakai: {used} dari {max}; hasil paling lama dihapus lebih dulu bila penuh.',
    'hist.keptShort': 'Disimpan di server selama {days} hari.',
    'confirm.cancel': 'Batal',
  },
});

/**
 * fetch() to this app's own server. When the server cannot be reached at all (stopped, restarting,
 * network gone) the browser only says "Failed to fetch"; this says what is wrong instead.
 */
export async function serverFetch(url, init) {
  try {
    return await fetch(url, init);
  } catch (err) {
    if (err?.name === 'AbortError') throw err;
    throw Object.assign(new Error(t('err.server_unreachable')), { status: 0, code: 'server_unreachable' });
  }
}

export const $ = (sel, root = document) => root.querySelector(sel);
export const $$ = (sel, root = document) => [...root.querySelectorAll(sel)];

export const el = (tag, props = {}, children = []) => {
  const node = document.createElement(tag);
  // A property left out (title: undefined) stays unset: the browser would show the word "undefined".
  for (const [k, v] of Object.entries(props)) if (v != null) node[k] = v;
  for (const c of [].concat(children)) if (c != null && c !== false) node.append(c);
  return node;
};

export function toast(text, kind = 'error') {
  const node = el('div', { className: `toast ${kind}`, textContent: text });
  // An open modal sits in the browser's top layer, above everything else: show toasts inside it.
  const dialog = [...document.querySelectorAll('dialog[open]')].pop();
  const box = dialog ? dialog.querySelector(':scope > .toasts') || dialog.appendChild(el('div', { className: 'toasts' })) : $('#toasts');
  box.append(node);
  setTimeout(() => node.remove(), kind === 'error' ? 6000 : 2500);
}

export const CLOSE_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>';

/**
 * A modal dialog (native <dialog>: focus trap, Esc to close, backdrop). Removed from the page on close.
 * @returns {{dialog: HTMLDialogElement, body: HTMLElement, head: HTMLElement, close: () => void}}
 */
export function openModal({ title, className = '', onClose }) {
  const titleId = `m-${Math.random().toString(36).slice(2, 8)}`;
  const closeBtn = el('button', { type: 'button', className: 'icon-btn sm', innerHTML: CLOSE_ICON });
  const h = el('h3', { id: titleId, textContent: title });
  const head = el('div', { className: 'modal-head' }, [h, closeBtn]);
  const body = el('div', { className: 'modal-body' });
  const dialog = el('dialog', { className: `modal ${className}` }, [head, body]);
  dialog.setAttribute('aria-labelledby', titleId);
  const close = () => dialog.open && dialog.close();
  closeBtn.addEventListener('click', close);
  // Click on the backdrop (outside the box) closes, but not a drag that started inside it.
  let downInside = false;
  dialog.addEventListener('pointerdown', (e) => (downInside = e.target !== dialog));
  dialog.addEventListener('click', (e) => {
    if (e.target === dialog && !downInside) close();
  });
  dialog.addEventListener('close', () => {
    dialog.remove();
    onClose?.();
  });
  document.body.append(dialog);
  dialog.showModal();
  return { dialog, body, head, title: h, closeBtn, close };
}

/** Ask before something that cannot be undone. Resolves true when the tester confirms. */
export function confirmDialog({ title, text, ok, danger = true }) {
  return new Promise((resolve) => {
    let answer = false;
    const m = openModal({ title, className: 'confirm-modal', onClose: () => resolve(answer) });
    const yes = el('button', { type: 'button', className: `btn ${danger ? 'danger-solid' : 'primary'}`, textContent: ok });
    const no = el('button', { type: 'button', className: 'btn', textContent: t('confirm.cancel') });
    yes.addEventListener('click', () => ((answer = true), m.close()));
    no.addEventListener('click', () => m.close());
    m.body.append(el('p', { className: 'confirm-text', textContent: text }), el('div', { className: 'confirm-actions' }, [no, yes]));
    no.focus();
  });
}

const TRASH_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7h16M10 11v6M14 11v6M6 7l1 12a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-12M9 7V4h6v3"/></svg>';

/** 1.2 GB, 340 MB */
export function sizeText(bytes) {
  if (!(bytes > 0)) return '0 MB';
  const gb = bytes / 1024 ** 3;
  return gb >= 1 ? `${gb.toFixed(gb >= 10 ? 0 : 1)} GB` : `${Math.max(1, Math.round(bytes / 1024 ** 2))} MB`;
}

/**
 * The "earlier results" list of a module, newest first: the first few with "show all", a delete
 * button on every finished one, and how long the server keeps results.
 * @param {HTMLElement} box
 * @param {object} o
 * @param {object[]} o.items          history lines from the server ({ id, status, … })
 * @param {string} [o.activeId]       the result shown now
 * @param {(h: object) => Node[]} o.render  the lines of one entry (first one bold)
 * @param {(h: object) => void} o.onOpen
 * @param {(h: object) => Promise<void>} [o.onDelete]  delete on the server (after the tester confirmed)
 * @param {(h: object) => string} [o.describe]  "example.com, 3 Dec 14:05" for the confirmation
 * @param {{days: number, usedBytes: number, maxBytes: number}} [o.info]
 * @param {string} o.empty
 * @param {number} [o.limit]
 */
export function historyList(box, { items, activeId, render, onOpen, onDelete, describe, info, empty, limit = 8 }) {
  const all = box.dataset.all === '1';
  const shown = all ? items : items.slice(0, limit);
  const rows = shown.map((h) => {
    const open = el('button', { type: 'button', className: `sc-hist-open${h.id === activeId ? ' on' : ''}`, onclick: () => onOpen(h) }, render(h));
    if (!onDelete || h.status === 'running') return el('div', { className: 'sc-hist-row' }, [open]);
    const del = el('button', { type: 'button', className: 'icon-btn sm sc-hist-del', innerHTML: TRASH_ICON, title: t('hist.deleteTitle') });
    del.setAttribute('aria-label', t('hist.delete'));
    del.addEventListener('click', async () => {
      const sure = await confirmDialog({ title: t('hist.confirmTitle'), text: t('hist.confirm', { what: describe ? describe(h) : '' }).trim(), ok: t('hist.delete') });
      if (!sure) return;
      del.disabled = true;
      try {
        await onDelete(h);
        toast(t('hist.deleted'), 'info');
      } catch (err) {
        toast(err.message);
        del.disabled = false;
      }
    });
    return el('div', { className: 'sc-hist-row' }, [open, del]);
  });
  const more =
    items.length > limit
      ? el('button', {
          type: 'button',
          className: 'btn small ghost sc-hist-more',
          textContent: all ? t('hist.less') : t('hist.more', { n: items.length }),
          onclick: () => {
            box.dataset.all = all ? '' : '1';
            historyList(box, { items, activeId, render, onOpen, onDelete, describe, info, empty, limit });
          },
        })
      : null;
  const note = info ? el('p', { className: 'sc-hist-note', textContent: info.maxBytes ? t('hist.kept', { days: info.days, used: sizeText(info.usedBytes), max: sizeText(info.maxBytes) }) : t('hist.keptShort', { days: info.days }) }) : null;
  box.replaceChildren(...(items.length ? rows : [el('p', { className: 'sc-empty', textContent: empty })]), ...(more ? [more] : []), ...(note ? [note] : []));
}

/** Keep a history list up to date while it is on screen: runs of another tab or tester show up too. */
export function keepFresh(refresh, active) {
  const run = () => !document.hidden && active() && refresh();
  setInterval(run, 10_000);
  document.addEventListener('visibilitychange', run);
}

export function download(href, name) {
  const a = el('a', { href, download: name });
  document.body.append(a);
  a.click();
  a.remove();
}

export function downloadBlob(blob, name) {
  const url = URL.createObjectURL(blob);
  download(url, name);
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}

/** 20261207-101500 */
export function stamp(d = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(d.getMinutes())}${pad(d.getSeconds())}`;
}

export function hostOf(url, fallback = 'page') {
  try {
    return new URL(url).hostname.replace(/^www\./, '') || fallback;
  } catch {
    return fallback;
  }
}

export const safeName = (s) => String(s).replace(/[^\w.-]+/g, '-').replace(/-+/g, '-');
