import { devices as pwDevices } from 'playwright';

/**
 * Curated device presets for WEBARQ QA.
 * Mobile/tablet entries reuse Playwright's descriptors (UA, viewport, DPR, touch)
 * so they stay accurate when Playwright is upgraded.
 */

// family decides what the device reports to websites (see identity.js).
const DESKTOP = [
  { id: 'desktop-1920', name: 'Desktop Full HD', width: 1920, height: 1080, family: 'windows' },
  { id: 'desktop-1536', name: 'Windows Laptop (125%)', width: 1536, height: 864, family: 'windows' },
  { id: 'desktop-1440', name: 'MacBook Air', width: 1440, height: 900, family: 'mac' },
  { id: 'desktop-1366', name: 'HD Laptop', width: 1366, height: 768, family: 'windows' },
  { id: 'desktop-1280', name: 'Small Laptop', width: 1280, height: 800, family: 'windows' },
  { id: 'desktop-1024', name: 'Desktop 1024', width: 1024, height: 768, family: 'windows' },
];

const TABLET = ['iPad Pro 11', 'iPad (gen 11)', 'iPad Mini', 'Galaxy Tab S9', 'Galaxy Tab S4'];

const MOBILE = [
  'iPhone 17 Pro Max',
  'iPhone 17 Pro',
  'iPhone 16',
  'iPhone 15',
  'iPhone SE (3rd gen)',
  'Galaxy S24',
  'Galaxy A55',
  'Galaxy Z Fold 7',
  'Galaxy Z Flip 7',
  'Pixel 10',
  'Pixel 8',
  'Moto G4',
];

const slug = (s) => s.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/(^-|-$)/g, '');

const familyOf = (name, ua = '') =>
  /iPhone/.test(name) ? 'iphone' : /iPad/.test(name) ? 'ipad' : /Android/.test(ua) ? 'android' : null;

function fromPlaywright(name, category) {
  const d = pwDevices[name];
  if (!d) return null; // preset removed in a future Playwright version
  return {
    id: slug(name),
    name,
    category,
    family: familyOf(name, d.userAgent),
    viewport: { ...d.viewport },
    screen: d.screen ? { ...d.screen } : null, // full screen size, when Playwright knows it (device bars, chrome.js)
    deviceScaleFactor: d.deviceScaleFactor,
    isMobile: d.isMobile,
    hasTouch: d.hasTouch,
    userAgent: d.userAgent,
    defaultEngine: d.defaultBrowserType || 'chromium',
  };
}

export const DEVICES = [
  ...DESKTOP.map((d) => ({
    id: d.id,
    name: d.name,
    category: 'desktop',
    family: d.family,
    viewport: { width: d.width, height: d.height },
    deviceScaleFactor: 1,
    isMobile: false,
    hasTouch: false,
    userAgent: undefined, // engine default UA
    defaultEngine: 'chromium',
  })),
  ...TABLET.map((n) => fromPlaywright(n, 'tablet')),
  ...MOBILE.map((n) => fromPlaywright(n, 'mobile')),
].filter(Boolean);

const byId = new Map(DEVICES.map((d) => [d.id, d]));

const clamp = (n, min, max) => Math.min(max, Math.max(min, Math.round(Number(n) || 0)));

/**
 * Resolve a device from a client request. Supports `custom` sizes for breakpoint checks.
 * @returns {object|null}
 */
export function resolveDevice(deviceId, custom) {
  if (deviceId === 'custom' && custom) {
    const width = clamp(custom.width, 240, 3840);
    const height = clamp(custom.height, 240, 2400);
    const touch = width < 1024;
    return {
      id: 'custom',
      name: `Custom ${width}×${height}`,
      category: width < 768 ? 'mobile' : width < 1024 ? 'tablet' : 'desktop',
      family: null, // no OS claim for a custom size
      viewport: { width, height },
      deviceScaleFactor: clamp(custom.dpr ?? (touch ? 2 : 1), 1, 4),
      isMobile: touch,
      hasTouch: touch,
      userAgent: undefined,
      defaultEngine: 'chromium',
    };
  }
  return byId.get(deviceId) || null;
}
