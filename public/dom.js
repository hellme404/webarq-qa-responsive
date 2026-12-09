/* Small DOM helpers shared by app.js and the feature modules. */

import { t, addStrings } from './i18n.js';

addStrings({
  en: { 'err.server_unreachable': 'The QA server cannot be reached. Is it running (npm start)? Reload this page once it runs again.' },
  id: { 'err.server_unreachable': 'Server QA tidak bisa dihubungi. Apakah servernya berjalan (npm start)? Muat ulang halaman ini setelah server berjalan lagi.' },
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
  const node = Object.assign(document.createElement(tag), props);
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
