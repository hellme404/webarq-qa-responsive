/* Device chrome: status bar, notch / Dynamic Island / camera hole, and the browser's own bars
 * (Safari, Chrome) drawn around the emulated viewport. The viewport of a preset is the area the
 * page really gets, so the bars sit outside it, never over the page: they show where the real
 * browser UI is relative to the content (e.g. a fixed bottom bar sits right above Safari's
 * toolbar). Sizes are typical values in CSS pixels; they are an approximation, not a screenshot. */

import { t, addStrings } from './i18n.js';
import { el } from './dom.js';

addStrings({
  en: {
    'chrome.toggle': 'Device bars',
    'chrome.toggleTitle': 'Show the status bar, notch and browser bars (Safari / Chrome) around phones and tablets. They are drawn outside the page area, like on the real device.',
    'chrome.hidden': '≈{px}px behind browser bars',
    'chrome.hiddenTitle': 'This preset\'s viewport is the whole screen. On the real device the status bar and browser bars take about {px}px, so this part of the page is not visible until the bars hide on scroll (100vh elements get cut here).',
  },
  id: {
    'chrome.toggle': 'Bar perangkat',
    'chrome.toggleTitle': 'Tampilkan status bar, notch, dan bar browser (Safari / Chrome) di sekitar HP dan tablet. Digambar di luar area halaman, seperti di perangkat asli.',
    'chrome.hidden': '≈{px}px tertutup bar browser',
    'chrome.hiddenTitle': 'Viewport preset ini adalah layar penuh. Di perangkat asli status bar dan bar browser memakan sekitar {px}px, jadi bagian halaman ini belum terlihat sampai bar tersembunyi saat scroll (elemen 100vh terpotong di sini).',
  },
});

const ICON = {
  signal: '<svg viewBox="0 0 18 12" fill="currentColor"><rect x="0" y="8" width="3" height="4" rx="1"/><rect x="5" y="5.5" width="3" height="6.5" rx="1"/><rect x="10" y="3" width="3" height="9" rx="1"/><rect x="15" y="0" width="3" height="12" rx="1"/></svg>',
  wifi: '<svg viewBox="0 0 16 12" fill="currentColor"><path d="M8 2.2c2.4 0 4.6.9 6.3 2.5l1.2-1.3A10.6 10.6 0 0 0 8 .4 10.6 10.6 0 0 0 .5 3.4l1.2 1.3A8.8 8.8 0 0 1 8 2.2zm0 3.6c1.4 0 2.7.5 3.7 1.4l1.2-1.3A7.2 7.2 0 0 0 8 4a7.2 7.2 0 0 0-4.9 1.9l1.2 1.3c1-.9 2.3-1.4 3.7-1.4zM8 9.4l2.2-2.3a3.4 3.4 0 0 0-4.4 0z"/></svg>',
  battery: '<svg viewBox="0 0 27 12" fill="none"><rect x="0.5" y="0.5" width="23" height="11" rx="3" stroke="currentColor" opacity=".45"/><rect x="2" y="2" width="18" height="8" rx="1.6" fill="currentColor"/><path d="M25 4v4c.8-.3 1.3-1 1.3-2s-.5-1.7-1.3-2z" fill="currentColor" opacity=".45"/></svg>',
  lock: '<svg viewBox="0 0 12 14" fill="currentColor"><path d="M3 6V4a3 3 0 0 1 6 0v2h.5c.8 0 1.5.7 1.5 1.5v5c0 .8-.7 1.5-1.5 1.5h-7C1.7 14 1 13.3 1 12.5v-5C1 6.7 1.7 6 2.5 6zm1.5 0h3V4a1.5 1.5 0 0 0-3 0z"/></svg>',
  reload: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M13.5 8a5.5 5.5 0 1 1-1.6-3.9"/><path d="M13.5 2.5V5H11"/></svg>',
  back: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M10 3L5 8l5 5"/></svg>',
  fwd: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M6 3l5 5-5 5"/></svg>',
  share: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M8 1.5v8M5 4.5l3-3 3 3"/><path d="M4.5 7H3.5v7.5h9V7h-1"/></svg>',
  book: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2 3c2-1 4-1 6 .5C10 2 12 2 14 3v10.5c-2-1-4-1-6 .5-2-1.5-4-1.5-6-.5z"/><path d="M8 3.5V14"/></svg>',
  tabs: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4.5" y="1.5" width="10" height="10" rx="2"/><path d="M11.5 14.5h-8a2 2 0 0 1-2-2v-8"/></svg>',
  dots: '<svg viewBox="0 0 4 16" fill="currentColor"><circle cx="2" cy="2.5" r="1.6"/><circle cx="2" cy="8" r="1.6"/><circle cx="2" cy="13.5" r="1.6"/></svg>',
  home: '<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round"><path d="M2.5 7.5L8 2.5l5.5 5V14h-11z"/></svg>',
};

const i = (name) => el('span', { className: `dc-i dc-${name}`, innerHTML: ICON[name] });

/** Which bars a device has, and how big they are (CSS px). null = none (desktop, custom). */
export function chromeSpec(device, landscape) {
  if (!device || device.category === 'desktop' || device.id === 'custom') return null;
  const name = device.name || '';
  if (device.family === 'iphone') {
    const cutout = /SE/.test(name) ? 'none' : /iPhone (1[5-9]|2\d)|iPhone 14 Pro/.test(name) ? 'island' : 'notch';
    if (landscape) {
      const side = cutout === 'none' ? 0 : 59;
      return { kind: 'iphone', cutout, landscape, top: 0, bottom: cutout === 'none' ? 0 : 21, left: side, right: side };
    }
    const top = cutout === 'island' ? 54 : cutout === 'notch' ? 47 : 20;
    const screenH = device.screen?.height;
    const bottom = screenH && screenH - device.viewport.height - top >= 60 ? screenH - device.viewport.height - top : cutout === 'none' ? 83 : 115;
    return { kind: 'iphone', cutout, landscape, top, bottom, left: 0, right: 0 };
  }
  if (device.family === 'ipad') return { kind: 'ipad', cutout: 'none', landscape, top: 24 + 50, bottom: 0, left: 0, right: 0 };
  if (device.family === 'android') {
    if (device.category === 'tablet') return { kind: 'android', cutout: 'hole', landscape, top: 24 + 56, bottom: 0, left: 0, right: 0 };
    return landscape
      ? { kind: 'android', cutout: 'hole', landscape, top: 56, bottom: 0, left: 0, right: 0 }
      : { kind: 'android', cutout: 'hole', landscape, top: 24 + 56, bottom: 16, left: 0, right: 0 };
  }
  return null;
}

/** The bar elements; sizes come from CSS variables set by the pane (--dc-z = zoom). */
export function chromeNodes(spec, host) {
  if (!spec) return [];
  const status = (dark) =>
    el('div', { className: `dc-status${dark ? ' dark' : ''}` }, [
      el('span', { className: 'dc-time', textContent: '9:41' }),
      spec.cutout === 'island' ? el('span', { className: 'dc-island' }) : spec.cutout === 'notch' ? el('span', { className: 'dc-notch' }) : spec.cutout === 'hole' ? el('span', { className: 'dc-hole' }) : el('span'),
      el('span', { className: 'dc-icons' }, [i('signal'), i('wifi'), i('battery')]),
    ]);
  const address = (cls) => el('div', { className: `dc-address ${cls || ''}` }, [i('lock'), el('span', { className: 'dc-host', textContent: host || '' })]);

  if (spec.kind === 'iphone') {
    if (spec.landscape) {
      const side = (where) =>
        el('div', { className: `dc-side dc-${where}` }, where === 'left' && spec.cutout !== 'none' ? [el('span', { className: spec.cutout === 'island' ? 'dc-island v' : 'dc-notch v' })] : []);
      const nodes = [side('left'), side('right')];
      if (spec.bottom) nodes.push(el('div', { className: 'dc-bottom dc-ios-landscape' }, [el('span', { className: 'dc-homebar' })]));
      return nodes;
    }
    // Safari (iOS 15+): the address bar and toolbar sit at the bottom by default.
    return [
      el('div', { className: 'dc-top dc-ios' }, [status()]),
      el('div', { className: 'dc-bottom dc-ios' }, [
        el('div', { className: 'dc-ios-address' }, [el('span', { className: 'dc-aa', textContent: 'AA' }), address('pill'), i('reload')]),
        el('div', { className: 'dc-toolbar' }, [i('back'), i('fwd'), i('share'), i('book'), i('tabs')]),
        spec.cutout === 'none' ? null : el('span', { className: 'dc-homebar' }),
      ]),
    ];
  }
  if (spec.kind === 'ipad') {
    return [
      el('div', { className: 'dc-top dc-ipad' }, [
        status(),
        el('div', { className: 'dc-ipad-bar' }, [el('span', { className: 'dc-group' }, [i('back'), i('fwd')]), address('pill center'), el('span', { className: 'dc-group' }, [i('share'), i('tabs')])]),
      ]),
    ];
  }
  // Android Chrome: address bar at the top, gesture bar at the bottom.
  const nodes = [
    el('div', { className: 'dc-top dc-android' }, [
      spec.landscape ? null : status(true),
      el('div', { className: 'dc-chrome-bar' }, [i('home'), address('pill'), el('span', { className: 'dc-tabcount', textContent: '1' }), i('dots')]),
    ]),
  ];
  if (spec.bottom) nodes.push(el('div', { className: 'dc-bottom dc-android' }, [el('span', { className: 'dc-homebar' })]));
  return nodes;
}
