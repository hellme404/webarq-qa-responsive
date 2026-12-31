/* Line icons for the forms and results of the Site Audit and Performance modules: one style (24 x 24, stroke in
 * the text colour). Always decoration next to a text label, so hidden from screen readers. */

import { el } from './dom.js';

const PATHS = {
  // Modules
  tools: '<path d="M13 19H5a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2h13a2 2 0 0 1 2 2v2.5"/><path d="M3 8.5h11M6 6.3h.01M8.3 6.3h.01"/><path d="M6.5 13.5l2 2 3.5-4"/><rect x="15.5" y="11" width="6" height="10" rx="1.5"/><path d="M18 18.7h1"/>',
  webtest: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M3 8.5h18M6 6.3h.01M8.5 6.3h.01"/><path d="M10 11.5l5 3-5 3z"/>',
  audit: '<path d="M12 3l7 3v5c0 4.5-3 8.3-7 10-4-1.7-7-5.5-7-10V6z"/><path d="M9 12l2 2 4-4"/>',
  gauge: '<path d="M4 18a8 8 0 1 1 16 0"/><path d="M12 18l4-6"/><circle cx="12" cy="18" r="1.2"/>',
  load: '<path d="M3 12h4l3-8 4 16 3-8h4"/>',
  // Which pages
  single: '<path d="M6 3h8l4 4v14H6z"/><path d="M14 3v4h4"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.01M4.5 12h.01M4.5 18h.01"/>',
  sitemap: '<rect x="9" y="3" width="6" height="5" rx="1"/><rect x="3" y="16" width="6" height="5" rx="1"/><rect x="15" y="16" width="6" height="5" rx="1"/><path d="M12 8v4M6 16v-4h12v4"/>',
  crawl: '<circle cx="12" cy="12" r="9"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  globe: '<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3c2.5 2.6 3.8 5.6 3.8 9s-1.3 6.4-3.8 9c-2.5-2.6-3.8-5.6-3.8-9S9.5 5.6 12 3z"/>',
  // What to check
  security: '<rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V7.5a4 4 0 0 1 8 0V11M12 15v2"/>',
  links: '<path d="M10 14a4 4 0 0 0 5.7 0l3-3A4 4 0 0 0 13 5.3l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>',
  seo: '<circle cx="11" cy="11" r="7"/><path d="M20 20l-4-4M8.5 11h5M11 8.5v5"/>',
  a11y: '<circle cx="12" cy="4.5" r="1.8"/><path d="M5 9l7 1.5L19 9M12 10.5V15M12 15l-3 6M12 15l3 6"/>',
  // How to measure
  mobile: '<rect x="7" y="2.5" width="10" height="19" rx="2"/><path d="M11 18.5h2"/>',
  desktop: '<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/>',
  both: '<path d="M11 17H4a1 1 0 0 1-1-1V5a1 1 0 0 1 1-1h14a1 1 0 0 1 1 1v2M7 20.5h4"/><rect x="14" y="10" width="7" height="11" rx="1.5"/>',
  once: '<circle cx="12" cy="12" r="9"/><path d="M10.5 9.5L12.5 8v8"/>',
  repeat: '<path d="M4 11V9.5A3.5 3.5 0 0 1 7.5 6H20M17 3l3 3-3 3M20 13v1.5a3.5 3.5 0 0 1-3.5 3.5H4M7 21l-3-3 3-3"/>',
  compare: '<path d="M6 20V10M12 20V4M18 20v-7M3 20h18"/>',
  // Results
  check: '<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  cross: '<path d="M6.5 6.5l11 11M17.5 6.5l-11 11"/>',
  users: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0M16 4.8a3.5 3.5 0 0 1 0 6.4M18.5 14.5a6.5 6.5 0 0 1 3 5.5"/>',
  clock: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
  traffic: '<path d="M7.5 20V4M4 7.5L7.5 4 11 7.5M16.5 4v16M13 16.5l3.5 3.5 3.5-3.5"/>',
  bolt: '<path d="M13 3L5 13.5h6L10 21l8-10.5h-6z"/>',
  smile: '<circle cx="12" cy="12" r="9"/><path d="M8.5 14.5a4.5 4.5 0 0 0 7 0M9 9.5h.01M15 9.5h.01"/>',
  frown: '<circle cx="12" cy="12" r="9"/><path d="M8.5 16a4.5 4.5 0 0 1 7 0M9 9.5h.01M15 9.5h.01"/>',
  alert: '<path d="M12 4L2.8 20h18.4z"/><path d="M12 10v4.5M12 17.2h.01"/>',
  bulb: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.8 10.6c.8.7 1.3 1.5 1.3 2.4h5c0-.9.5-1.7 1.3-2.4A6 6 0 0 0 12 3z"/>',
  // Mobile App
  apk: '<path d="M12 3l8 4.5v9L12 21l-8-4.5v-9z"/><path d="M4 7.5l8 4.5 8-4.5M12 12v9"/>',
  android: '<path d="M4 17a8 8 0 0 1 16 0z"/><path d="M7.5 10L5.5 6.5M16.5 10l2-3.5M9 13.5h.01M15 13.5h.01"/>',
  plug: '<path d="M9 3v5M15 3v5M6.5 8h11v3a5.5 5.5 0 0 1-11 0zM12 16.5V21"/>',
  power: '<path d="M12 4v8"/><path d="M7 7a7 7 0 1 0 10 0"/>',
  robot: '<rect x="4" y="8" width="16" height="11" rx="2.5"/><path d="M12 8V4.5M9 13h.01M15 13h.01M9.5 16h5M2 12.5v3M22 12.5v3"/>',
  touch: '<path d="M9 11.5V5a1.5 1.5 0 0 1 3 0v5.5l5 1.2a2 2 0 0 1 1.5 2.3l-.8 4A3 3 0 0 1 14.8 20.5H12a4 4 0 0 1-3.2-1.6L5.5 14.5a1.5 1.5 0 0 1 2.3-1.9z"/>',
  camera: '<path d="M4 8h3.5L9 5.5h6L16.5 8H20a1 1 0 0 1 1 1v9a1 1 0 0 1-1 1H4a1 1 0 0 1-1-1V9a1 1 0 0 1 1-1z"/><circle cx="12" cy="13" r="3.2"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  record: '<circle cx="12" cy="12" r="9"/><circle cx="12" cy="12" r="3.5" fill="currentColor"/>',
  moon: '<path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/>',
  text: '<path d="M3 18l4.5-12L12 18M4.5 14h6M14 18l3-8 3 8M15 15.5h4"/>',
  landscape: '<rect x="2.5" y="7" width="19" height="10" rx="2"/><path d="M18.5 11v2"/>',
  offline: '<path d="M3 3l18 18M8.5 15.5a5 5 0 0 1 7 0M5 12a10 10 0 0 1 4.5-2.5M19 12a10 10 0 0 0-5-2.7M12 19h.01"/>',
  // Actions and the rest
  upload: '<path d="M12 16V5M7.5 9.5L12 5l4.5 4.5M4.5 20h15"/>',
  folder: '<path d="M3 18V6.5A1.5 1.5 0 0 1 4.5 5h4.7l2.3 2.5h8A1.5 1.5 0 0 1 21 9v9a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5.5M14 11v5.5"/>',
  next: '<path d="M9 6l6 6-6 6"/>',
  play: '<path d="M8 5l11 7-11 7z"/>',
  pause: '<path d="M8.5 5v14M15.5 5v14"/>',
  download: '<path d="M12 4v11M7.5 11l4.5 4.5 4.5-4.5M4.5 20h15"/>',
  history: '<path d="M4 12a8 8 0 1 0 2.5-5.8L4 8.5"/><path d="M4 4v4.5h4.5M12 8v4.5l3 1.8"/>',
};

export const icon = (name) =>
  el('span', {
    className: 'ico',
    innerHTML: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${PATHS[name]}</svg>`,
  });

/** Icon + text, as the children of a button, label or heading. */
export const iconText = (name, text) => [icon(name), el('span', { textContent: text })];
