/* Logins: staging passwords (HTTP Basic Auth) and a site login shared by all devices.
 *
 * - Basic Auth logins are saved per origin in this browser (localStorage) and sent with every
 *   device start, so a password-protected staging site opens on every device without asking again.
 * - A shared login is the cookies + localStorage of one device, copied to the tester's other
 *   devices (and to devices added later). It lives in memory only: a reload forgets it.
 * Nothing is shared between testers: everything goes through this browser.
 */

import { t, addStrings, applyI18n } from './i18n.js';
import { el, toast, openModal } from './dom.js';

const AUTH_KEY = 'wqa:auth:v1';

export const KEY_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4"/><path d="M10.8 12.2L20 3M16 7l3 3M14 9l2 2"/></svg>';

addStrings({
  en: {
    'login.button': 'Logins',
    'login.buttonTitle': 'Staging passwords and a login shared by all devices',
    'login.title': 'Logins & staging access',
    'login.basicTitle': 'Staging passwords (Basic Auth)',
    'login.basicLead': 'For sites that ask for a username and password before the page opens. Every device uses them automatically.',
    'login.none': 'No staging passwords saved yet.',
    'login.site': 'Site',
    'login.sitePh': 'https://staging.example.com',
    'login.username': 'Username',
    'login.password': 'Password',
    'login.save': 'Save',
    'login.remove': 'Remove',
    'login.show': 'Show',
    'login.badSite': 'Enter the site address, e.g. https://staging.example.com',
    'login.needUser': 'Enter the username.',
    'login.saved': 'Saved. Devices on {origin} log in again.',
    'login.sharedTitle': 'Shared login',
    'login.sharedLead': 'Log in once on one device (a CMS, member area, checkout…), then copy that login to every other device. Devices you add later get it too.',
    'login.sharedOff': 'Not active.',
    'login.sharedOn': 'Active: copied from {label} at {time} ({cookies} cookies, {items} storage items).',
    'login.copyFrom': 'Copy login from',
    'login.copyBtn': 'Copy to all devices',
    'login.stop': 'Stop sharing',
    'login.stopped': 'Shared login stopped. Devices already logged in stay logged in until they restart.',
    'login.noPanes': 'Open a device first.',
    'login.note': 'Passwords are saved in this browser only. A shared login stays in memory and is gone after a reload.',
    'login.paneShare': 'Copy this device’s login to all devices',
    'login.copying': 'Copying the login from {label}…',
    'login.nothing': '{label} has no cookies or storage to copy yet. Log in on it first.',
    'login.copied': ({ label, n }) => `Login from ${label} copied to ${n} other device${n === 1 ? '' : 's'}. New devices get it too.`,
    'login.copiedSolo': 'Login from {label} saved. Devices you add get it too.',
    'login.required': 'Login required',
    'login.requiredLead': '{origin} asks for a username and password.',
    'login.realm': 'Area: {realm}',
    'login.failed': 'That username or password was refused. Try again.',
    'login.submit': 'Log in on all devices',
    'login.formNote': 'Saved in this browser and used by every device that opens this site.',
    'err.state_rejected': 'The shared login could not be applied on this device: {detail}',
  },
  id: {
    'login.button': 'Login',
    'login.buttonTitle': 'Password staging dan login yang dipakai bersama semua perangkat',
    'login.title': 'Login & akses staging',
    'login.basicTitle': 'Password staging (Basic Auth)',
    'login.basicLead': 'Untuk situs yang meminta username dan password sebelum halaman terbuka. Semua perangkat memakainya otomatis.',
    'login.none': 'Belum ada password staging yang disimpan.',
    'login.site': 'Situs',
    'login.sitePh': 'https://staging.contoh.com',
    'login.username': 'Username',
    'login.password': 'Password',
    'login.save': 'Simpan',
    'login.remove': 'Hapus',
    'login.show': 'Lihat',
    'login.badSite': 'Masukkan alamat situs, mis. https://staging.contoh.com',
    'login.needUser': 'Masukkan username.',
    'login.saved': 'Tersimpan. Perangkat di {origin} login ulang.',
    'login.sharedTitle': 'Login bersama',
    'login.sharedLead': 'Login sekali di satu perangkat (CMS, area member, checkout…), lalu salin login itu ke semua perangkat lain. Perangkat yang ditambahkan nanti juga ikut.',
    'login.sharedOff': 'Tidak aktif.',
    'login.sharedOn': 'Aktif: disalin dari {label} pukul {time} ({cookies} cookie, {items} item storage).',
    'login.copyFrom': 'Salin login dari',
    'login.copyBtn': 'Salin ke semua perangkat',
    'login.stop': 'Hentikan',
    'login.stopped': 'Login bersama dihentikan. Perangkat yang sudah login tetap login sampai dibuka ulang.',
    'login.noPanes': 'Buka perangkat dulu.',
    'login.note': 'Password hanya disimpan di browser ini. Login bersama hanya ada di memori dan hilang setelah reload.',
    'login.paneShare': 'Salin login perangkat ini ke semua perangkat',
    'login.copying': 'Menyalin login dari {label}…',
    'login.nothing': '{label} belum punya cookie atau storage untuk disalin. Login dulu di perangkat itu.',
    'login.copied': ({ label, n }) => `Login dari ${label} disalin ke ${n} perangkat lain. Perangkat baru juga ikut.`,
    'login.copiedSolo': 'Login dari {label} disimpan. Perangkat yang ditambahkan nanti ikut memakainya.',
    'login.required': 'Perlu login',
    'login.requiredLead': '{origin} meminta username dan password.',
    'login.realm': 'Area: {realm}',
    'login.failed': 'Username atau password ditolak. Coba lagi.',
    'login.submit': 'Login di semua perangkat',
    'login.formNote': 'Disimpan di browser ini dan dipakai semua perangkat yang membuka situs ini.',
    'err.state_rejected': 'Login bersama tidak bisa dipakai di perangkat ini: {detail}',
  },
});

let ctx = { panes: () => [], active: () => null, locale: () => undefined };
let shared = null; // { state, from, at }
let modal = null; // the open Logins dialog, re-rendered when something changes

export function initLogins(context) {
  ctx = { ...ctx, ...context };
}

/* ---------------- Basic Auth list ---------------- */

export function loadAuth() {
  try {
    const list = JSON.parse(localStorage.getItem(AUTH_KEY));
    return Array.isArray(list) ? list.filter((a) => a && a.origin && a.username) : [];
  } catch {
    return [];
  }
}

function saveAuth(list, retryOrigin) {
  localStorage.setItem(AUTH_KEY, JSON.stringify(list));
  for (const pane of ctx.panes()) {
    const retry = Boolean(retryOrigin) && pane.authPrompt === retryOrigin;
    if (retry) {
      pane.authPrompt = null;
      pane.hasFrame = false; // the overlay goes once the reopened device shows its first frame
      pane.showOverlay('overlay.preparing');
    }
    pane.send({ t: 'set_auth', auth: list, ...(retry && { retry: true }) });
  }
  renderModal();
}

export function originOf(input) {
  const s = String(input || '').trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    const hostOk = u.hostname.includes('.') || u.hostname === 'localhost';
    return /^https?:$/.test(u.protocol) && hostOk ? u.origin : null;
  } catch {
    return null;
  }
}

function setLogin(origin, username, password, retry) {
  const list = loadAuth().filter((a) => a.origin !== origin);
  list.push({ origin, username, password });
  list.sort((a, b) => a.origin.localeCompare(b.origin));
  saveAuth(list, retry ? origin : null);
}

function removeLogin(origin) {
  saveAuth(loadAuth().filter((a) => a.origin !== origin));
}

/** Added to every 'start' message. */
export function startExtras() {
  return { auth: loadAuth(), ...(shared && { storageState: shared.state }) };
}

/** Whether a saved password or a login shared from a device goes along with these pages. */
export function usesLogins(urls) {
  const { auth, storageState } = startExtras();
  return Boolean(urls.length && (storageState || urls.some((u) => auth.some((a) => a.origin === originOf(u)))));
}

/* ---------------- Messages from a device ---------------- */

/** @returns {boolean} true if the message was for this module */
export function onPaneMessage(pane, msg) {
  switch (msg.t) {
    case 'auth_required':
      showAuthForm(pane, msg);
      return true;
    case 'state':
      receiveState(pane, msg);
      return true;
    case 'state_imported':
      return true;
    default:
      return false;
  }
}

function showAuthForm(pane, { origin, realm, failed }) {
  pane.authPrompt = origin;
  const saved = loadAuth().find((a) => a.origin === origin);
  pane.showCustomOverlay(() => {
    const user = el('input', { name: 'username', autocomplete: 'username', placeholder: t('login.username'), value: saved?.username || '', required: true });
    const pass = el('input', { name: 'password', type: 'password', autocomplete: 'current-password', placeholder: t('login.password') });
    const form = el('form', { className: 'auth-form' }, [
      el('span', { className: 'auth-ico', innerHTML: KEY_ICON }),
      el('h4', { textContent: t('login.required') }),
      el('p', { className: 'auth-lead', textContent: t('login.requiredLead', { origin }) }),
      realm ? el('p', { className: 'auth-realm', textContent: t('login.realm', { realm }) }) : null,
      failed ? el('p', { className: 'auth-err', textContent: t('login.failed') }) : null,
      user,
      pass,
      el('button', { type: 'submit', className: 'btn primary', textContent: t('login.submit') }),
      el('small', { textContent: t('login.formNote') }),
    ]);
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      if (!user.value.trim()) return user.focus();
      setLogin(origin, user.value.trim(), pass.value, true);
    });
    // Keys typed here are for the form, not for the device.
    form.addEventListener('keydown', (e) => e.stopPropagation());
    requestAnimationFrame(() => (saved ? pass : user).focus({ preventScroll: true }));
    return [form];
  });
}

/** Ask a device for its cookies + storage, then copy them to all the others. */
export function shareLoginFrom(pane) {
  if (!pane) return toast(t('login.noPanes'));
  pane.wantsShare = true;
  pane.send({ t: 'export_state' });
  toast(t('login.copying', { label: pane.label }), 'info');
}

function receiveState(pane, { state }) {
  if (!pane.wantsShare) return;
  pane.wantsShare = false;
  const items = (state.origins || []).reduce((n, o) => n + o.localStorage.length, 0);
  const cookies = (state.cookies || []).length;
  if (!cookies && !items) return toast(t('login.nothing', { label: pane.label }), 'info');
  shared = { state, from: pane.label, at: new Date(), cookies, items };
  const others = ctx.panes().filter((p) => p !== pane);
  for (const p of others) p.send({ t: 'import_state', state });
  toast(others.length ? t('login.copied', { label: pane.label, n: others.length }) : t('login.copiedSolo', { label: pane.label }), 'info');
  renderModal();
}

/* ---------------- Logins dialog ---------------- */

export function openLoginsModal() {
  if (modal) return;
  modal = openModal({ title: t('login.title'), className: 'logins-modal', onClose: () => (modal = null) });
  renderModal();
}

/** Re-render after a language switch or a change. Keeps what was typed in the add form. */
export function renderModal() {
  if (!modal) return;
  const typed = Object.fromEntries([...modal.body.querySelectorAll('.login-add input')].map((i) => [i.name, i.value]));
  modal.title.textContent = t('login.title');
  modal.body.replaceChildren(basicSection(typed), sharedSection(), el('p', { className: 'modal-note', textContent: t('login.note') }));
  applyI18n(modal.body);
}

function basicSection(typed) {
  const list = loadAuth();
  const rows = list.map((a) => {
    const pass = el('span', { className: 'login-pass', textContent: a.password ? '••••••••' : '—' });
    const show = el('button', { type: 'button', className: 'btn small ghost', textContent: t('login.show') });
    show.addEventListener('click', () => {
      const hidden = pass.textContent.startsWith('•');
      pass.textContent = hidden ? a.password : '••••••••';
    });
    const remove = el('button', { type: 'button', className: 'btn small danger', textContent: t('login.remove') });
    remove.addEventListener('click', () => removeLogin(a.origin));
    return el('li', { className: 'login-row' }, [
      el('span', { className: 'login-origin', textContent: a.origin, title: a.origin }),
      el('span', { className: 'login-user', textContent: a.username }),
      pass,
      a.password ? show : el('span'),
      remove,
    ]);
  });

  const activeOrigin = originOf(ctx.active()?.currentUrl);
  const site = el('input', { name: 'site', placeholder: t('login.sitePh'), value: typed.site ?? (activeOrigin && !list.some((a) => a.origin === activeOrigin) ? activeOrigin : '') });
  const user = el('input', { name: 'username', autocomplete: 'off', placeholder: t('login.username'), value: typed.username || '' });
  const pass = el('input', { name: 'password', type: 'password', autocomplete: 'new-password', placeholder: t('login.password'), value: typed.password || '' });
  const form = el('form', { className: 'login-add' }, [site, user, pass, el('button', { type: 'submit', className: 'btn primary small', textContent: t('login.save') })]);
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const origin = originOf(site.value);
    if (!origin) return toast(t('login.badSite'));
    const username = user.value.trim();
    if (!username) return toast(t('login.needUser'));
    const password = pass.value;
    site.value = user.value = pass.value = '';
    setLogin(origin, username, password);
    toast(t('login.saved', { origin }), 'info');
  });

  return el('section', { className: 'modal-section' }, [
    el('h4', { textContent: t('login.basicTitle') }),
    el('p', { className: 'modal-lead', textContent: t('login.basicLead') }),
    rows.length ? el('ul', { className: 'login-list' }, rows) : el('p', { className: 'modal-empty', textContent: t('login.none') }),
    form,
  ]);
}

function sharedSection() {
  const panes = ctx.panes();
  const status = shared
    ? t('login.sharedOn', {
        label: shared.from,
        time: shared.at.toLocaleTimeString(ctx.locale(), { hour: '2-digit', minute: '2-digit' }),
        cookies: shared.cookies,
        items: shared.items,
      })
    : t('login.sharedOff');
  const select = el(
    'select',
    { className: 'login-from' },
    panes.map((p) => el('option', { value: p.id, textContent: `${p.label || p.deviceId}${p.currentUrl && p.currentUrl !== 'about:blank' ? ` · ${p.currentUrl}` : ''}`, selected: p === ctx.active() })),
  );
  const copy = el('button', { type: 'button', className: 'btn primary small', textContent: t('login.copyBtn'), disabled: !panes.length });
  copy.addEventListener('click', () => shareLoginFrom(panes.find((p) => p.id === select.value)));
  const stop = el('button', { type: 'button', className: 'btn small', textContent: t('login.stop'), hidden: !shared });
  stop.addEventListener('click', () => {
    shared = null;
    toast(t('login.stopped'), 'info');
    renderModal();
  });
  return el('section', { className: 'modal-section' }, [
    el('h4', { textContent: t('login.sharedTitle') }),
    el('p', { className: 'modal-lead', textContent: t('login.sharedLead') }),
    el('p', { className: `login-status${shared ? ' on' : ''}` }, [el('span', { className: `state-dot ${shared ? 'on' : 'off'}` }), status]),
    panes.length
      ? el('div', { className: 'login-share' }, [el('label', { textContent: t('login.copyFrom') }), select, copy, stop])
      : el('p', { className: 'modal-empty', textContent: t('login.noPanes') }),
  ]);
}

