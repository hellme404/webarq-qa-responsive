/* Visitor conditions per device: light/dark, reduced motion, network, CPU, language and time zone.
 * Defaults are an Indonesian visitor (id-ID, Asia/Jakarta). "Apply to all devices" also makes the
 * settings the default for devices added later and for batch screenshots. */

import { t, addStrings } from './i18n.js';
import { el } from './dom.js';

export const COND_ICON =
  '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6h9M17 6h3M4 12h3M11 12h9M4 18h11M19 18h1"/><circle cx="15" cy="6" r="2"/><circle cx="9" cy="12" r="2"/><circle cx="17" cy="18" r="2"/></svg>';

export const DEFAULT_CONDITIONS = Object.freeze({
  colorScheme: 'light',
  reducedMotion: false,
  network: 'none',
  cpu: 1,
  locale: 'id-ID',
  timezone: 'Asia/Jakarta',
});
const DEFAULTS_KEY = 'wqa:conditions:v1';
const NETWORKS = ['none', 'fast4g', 'slow4g', '3g', 'offline'];
const CPUS = [1, 4, 6];
const LOCALES = ['id-ID', 'en-US', 'en-GB', 'en-SG', 'en-AU', 'ms-MY', 'nl-NL', 'de-DE', 'fr-FR', 'ja-JP', 'ko-KR', 'zh-CN', 'ar-SA'];
const TIMEZONES = [
  'Asia/Jakarta',
  'Asia/Makassar',
  'Asia/Jayapura',
  'Asia/Singapore',
  'Asia/Kuala_Lumpur',
  'Asia/Tokyo',
  'Asia/Dubai',
  'Australia/Sydney',
  'Europe/London',
  'Europe/Amsterdam',
  'America/New_York',
  'America/Los_Angeles',
  'UTC',
];

addStrings({
  en: {
    'cond.paneButton': 'Visitor conditions: dark mode, network, CPU, language',
    'cond.title': 'Visitor conditions · {label}',
    'cond.appearance': 'Appearance',
    'cond.light': 'Light',
    'cond.dark': 'Dark',
    'cond.reducedMotion': 'Reduce motion',
    'cond.network': 'Network',
    'cond.net.none': 'No throttling',
    'cond.net.fast4g': 'Fast 4G',
    'cond.net.slow4g': 'Slow 4G',
    'cond.net.3g': '3G (slow)',
    'cond.net.offline': 'Offline',
    'cond.cpu': 'CPU',
    'cond.cpu.1': 'Normal',
    'cond.cpu.4': '4× slower (mid-range phone)',
    'cond.cpu.6': '6× slower (low-end phone)',
    'cond.locale': 'Language',
    'cond.timezone': 'Time zone',
    'cond.reopenNote': 'Changing language or time zone reopens the device (logins stay).',
    'cond.approxNote': 'On {engine}, network speed is approximated (page loads get the latency, images and files also the bandwidth) and CPU slowdown is not available. Use Chromium for exact numbers.',
    'cond.applyAll': 'Apply to all devices',
    'cond.reset': 'Reset',
    'cond.appliedAll': 'Conditions applied to all devices, and used for new devices and batch screenshots.',
    'cond.chipTitle': 'Visitor conditions of this device. Click to change.',
    'cond.cpuChip': 'CPU {n}×',
  },
  id: {
    'cond.paneButton': 'Kondisi pengunjung: mode gelap, jaringan, CPU, bahasa',
    'cond.title': 'Kondisi pengunjung · {label}',
    'cond.appearance': 'Tampilan',
    'cond.light': 'Terang',
    'cond.dark': 'Gelap',
    'cond.reducedMotion': 'Kurangi animasi',
    'cond.network': 'Jaringan',
    'cond.net.none': 'Tanpa pembatasan',
    'cond.net.fast4g': '4G cepat',
    'cond.net.slow4g': '4G lambat',
    'cond.net.3g': '3G (lambat)',
    'cond.net.offline': 'Offline',
    'cond.cpu': 'CPU',
    'cond.cpu.1': 'Normal',
    'cond.cpu.4': '4× lebih lambat (HP kelas menengah)',
    'cond.cpu.6': '6× lebih lambat (HP murah)',
    'cond.locale': 'Bahasa',
    'cond.timezone': 'Zona waktu',
    'cond.reopenNote': 'Mengganti bahasa atau zona waktu membuka ulang perangkat (login tetap).',
    'cond.approxNote': 'Di {engine}, kecepatan jaringan hanya perkiraan (halaman mendapat latency, gambar dan file juga bandwidth) dan perlambatan CPU tidak tersedia. Pakai Chromium untuk angka yang tepat.',
    'cond.applyAll': 'Terapkan ke semua perangkat',
    'cond.reset': 'Reset',
    'cond.appliedAll': 'Kondisi diterapkan ke semua perangkat, dan dipakai untuk perangkat baru serta screenshot batch.',
    'cond.chipTitle': 'Kondisi pengunjung perangkat ini. Klik untuk mengubah.',
    'cond.cpuChip': 'CPU {n}×',
  },
});

let ctx = { panes: () => [], toast: () => {}, save: () => {} };
let pop = null; // { node, pane, anchor }

export function initConditions(context) {
  ctx = { ...ctx, ...context };
  document.addEventListener('pointerdown', (e) => {
    if (pop && !pop.node.contains(e.target) && !pop.anchor.contains(e.target)) closeConditions();
  });
  document.addEventListener('keydown', (e) => e.key === 'Escape' && closeConditions());
  window.addEventListener('resize', () => pop && position());
}

export function normalizeConditions(c) {
  const d = DEFAULT_CONDITIONS;
  c = c && typeof c === 'object' ? c : {};
  return {
    colorScheme: c.colorScheme === 'dark' ? 'dark' : 'light',
    reducedMotion: Boolean(c.reducedMotion),
    network: NETWORKS.includes(c.network) ? c.network : d.network,
    cpu: CPUS.includes(Number(c.cpu)) ? Number(c.cpu) : 1,
    locale: typeof c.locale === 'string' && c.locale ? c.locale : d.locale,
    timezone: typeof c.timezone === 'string' && c.timezone ? c.timezone : d.timezone,
  };
}

export function loadDefaults() {
  try {
    return normalizeConditions(JSON.parse(localStorage.getItem(DEFAULTS_KEY)));
  } catch {
    return { ...DEFAULT_CONDITIONS };
  }
}

const same = (a, b) => JSON.stringify(normalizeConditions(a)) === JSON.stringify(normalizeConditions(b));
export const isDefault = (c) => same(c, DEFAULT_CONDITIONS);

/** Short text for what differs from a normal visitor, e.g. "Dark · Slow 4G · CPU 4×". Empty when nothing. */
export function conditionsLabel(c, { full = false } = {}) {
  const d = DEFAULT_CONDITIONS;
  const parts = [];
  if (full || c.colorScheme !== d.colorScheme) parts.push(t(c.colorScheme === 'dark' ? 'cond.dark' : 'cond.light'));
  if (c.reducedMotion) parts.push(t('cond.reducedMotion'));
  if (full || c.network !== 'none') parts.push(t(`cond.net.${c.network}`));
  if (c.cpu !== 1) parts.push(t('cond.cpuChip', { n: c.cpu }));
  if (full || c.locale !== d.locale) parts.push(c.locale);
  if (full || c.timezone !== d.timezone) parts.push(c.timezone);
  return parts.join(' · ');
}

/** Change one device. Language and time zone reopen it on the server; the rest is live. */
function setPane(pane, next) {
  pane.conditions = normalizeConditions(next);
  pane.send({ t: 'conditions', conditions: pane.conditions });
  pane.renderConditions();
  ctx.save();
}

/* ---------------- Popover ---------------- */

export function toggleConditions(pane, anchor) {
  if (pop?.pane === pane) return closeConditions();
  closeConditions();
  const node = el('div', { className: 'popover cond-pop', role: 'dialog' });
  document.body.append(node);
  pop = { node, pane, anchor };
  anchor.setAttribute('aria-expanded', 'true');
  renderConditionsPopover();
}

export function closeConditions() {
  if (!pop) return;
  pop.anchor.setAttribute('aria-expanded', 'false');
  pop.node.remove();
  pop = null;
}

/** Re-render after a language switch or a change from elsewhere. */
export function renderConditionsPopover() {
  if (!pop) return;
  const { pane, node } = pop;
  if (!pane.node.isConnected) return closeConditions();
  const c = pane.conditions;
  const update = (patch) => {
    setPane(pane, { ...pane.conditions, ...patch });
    renderConditionsPopover();
  };
  const seg = el(
    'div',
    { className: 'seg' },
    ['light', 'dark'].map((scheme) => {
      const b = el('button', { type: 'button', textContent: t(scheme === 'dark' ? 'cond.dark' : 'cond.light'), className: c.colorScheme === scheme ? 'on' : '' });
      b.addEventListener('click', () => update({ colorScheme: scheme }));
      return b;
    }),
  );
  const motion = el('input', { type: 'checkbox', checked: c.reducedMotion });
  motion.addEventListener('change', () => update({ reducedMotion: motion.checked }));
  const select = (options, value, label, onChange, disabled = false) => {
    const s = el('select', { disabled }, options.map((o) => el('option', { value: o, textContent: label(o), selected: String(o) === String(value) })));
    s.addEventListener('change', () => onChange(s.value));
    return s;
  };
  const exact = pane.engine === 'chromium' || !pane.engine;
  const row = (labelKey, control) => el('label', { className: 'cond-row' }, [el('span', { textContent: t(labelKey) }), control]);
  const applyAll = el('button', { type: 'button', className: 'btn small primary', textContent: t('cond.applyAll') });
  applyAll.addEventListener('click', () => {
    localStorage.setItem(DEFAULTS_KEY, JSON.stringify(pane.conditions));
    for (const p of ctx.panes()) if (p !== pane && !same(p.conditions, pane.conditions)) setPane(p, { ...pane.conditions });
    ctx.toast(t('cond.appliedAll'), 'info');
  });
  const reset = el('button', { type: 'button', className: 'btn small ghost', textContent: t('cond.reset') });
  reset.addEventListener('click', () => update({ ...DEFAULT_CONDITIONS }));

  const children = [
    el('div', { className: 'popover-head' }, [el('h3', { textContent: t('cond.title', { label: pane.label || pane.deviceId }) })]),
    row('cond.appearance', seg),
    el('label', { className: 'toggle cond-check' }, [motion, el('span', { textContent: t('cond.reducedMotion') })]),
    row('cond.network', select(NETWORKS, c.network, (n) => t(`cond.net.${n}`), (v) => update({ network: v }))),
    row('cond.cpu', select(CPUS, exact ? c.cpu : 1, (n) => t(`cond.cpu.${n}`), (v) => update({ cpu: Number(v) }), !exact)),
    row('cond.locale', select(LOCALES.includes(c.locale) ? LOCALES : [c.locale, ...LOCALES], c.locale, (l) => localeName(l), (v) => update({ locale: v }))),
    row('cond.timezone', select(TIMEZONES.includes(c.timezone) ? TIMEZONES : [c.timezone, ...TIMEZONES], c.timezone, (z) => z.replace('_', ' '), (v) => update({ timezone: v }))),
    el('p', { className: 'popover-tip', textContent: t('cond.reopenNote') }),
    exact ? null : el('p', { className: 'popover-tip cond-approx', textContent: t('cond.approxNote', { engine: pane.engine === 'webkit' ? 'WebKit' : 'Firefox' }) }),
    el('div', { className: 'cond-actions' }, [reset, applyAll]),
  ];
  node.replaceChildren(...children.filter(Boolean));
  position();
}

function localeName(code) {
  try {
    const name = new Intl.DisplayNames([document.documentElement.lang || 'en'], { type: 'language' }).of(code);
    return `${name} (${code})`;
  } catch {
    return code;
  }
}

function position() {
  const { node, anchor } = pop;
  const r = anchor.getBoundingClientRect();
  const w = node.offsetWidth;
  const left = Math.max(12, Math.min(window.innerWidth - w - 12, r.left + r.width / 2 - w / 2));
  node.style.left = `${left}px`;
  node.style.top = `${r.bottom + 10}px`;
  node.style.setProperty('--caret-x', `${r.left + r.width / 2 - left}px`);
  node.style.maxHeight = `${window.innerHeight - r.bottom - 22}px`;
}
