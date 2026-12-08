import { devices as pwDevices } from 'playwright';

/**
 * What a device tells websites about itself: user agent, navigator.platform and touch points.
 *
 * Facts this follows (checked December 2026):
 * - Since Safari 26, Safari reports a frozen iOS version in its user agent ("iPhone OS 18_x"),
 *   so the real iOS version cannot be read from it; only the Safari version can.
 *   Playwright's iPhone presets already follow this, so the frozen value is taken from them.
 * - Since iPadOS 13, Safari on iPad requests desktop websites by default and identifies as a
 *   Mac ("Macintosh; Intel Mac OS X 10_15_7"). Sites tell it apart from a real Mac by
 *   navigator.platform === 'MacIntel' together with navigator.maxTouchPoints > 1.
 * - Headless Chromium says "HeadlessChrome" in its user agent, which bot protection and some
 *   analytics treat as a bot. Real Chrome reports "Chrome/<major>.0.0.0".
 * - Every engine here runs on the QA server, so navigator.platform would say "Win32" even for an
 *   iPhone. It is set to what the real device reports.
 */

const IPHONE_UA = pwDevices['iPhone 16']?.userAgent || '';
const FROZEN_IOS = IPHONE_UA.match(/iPhone OS ([\d_]+)/)?.[1] || '18_6';
const PRESET_SAFARI = IPHONE_UA.match(/Version\/([\d.]+)/)?.[1] || '26.0';
const TOUCH_POINTS = 5; // what iPhone, iPad and most Android phones report

const chromeUA = (os, major) => {
  const platform = os === 'mac' ? 'Macintosh; Intel Mac OS X 10_15_7' : 'Windows NT 10.0; Win64; x64';
  return `Mozilla/5.0 (${platform}) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/${major}.0.0.0 Safari/537.36`;
};

/**
 * @param {object} device  from devices.js (uses family, userAgent, hasTouch)
 * @param {string} engine  chromium | webkit | firefox
 * @param {string} engineVersion  browser.version()
 * @param {{ desktopSite?: boolean }} options  iPad only: request desktop websites (Safari's default)
 * @returns {{ userAgent?: string, platform?: string, maxTouchPoints?: number }}
 */
export function buildIdentity(device, engine, engineVersion, { desktopSite = true } = {}) {
  const major = String(engineVersion || '').split('.')[0] || '0';
  const safari = engine === 'webkit' && engineVersion ? engineVersion : PRESET_SAFARI;
  const touch = device.hasTouch ? TOUCH_POINTS : undefined;

  switch (device.family) {
    case 'iphone':
      return { userAgent: device.userAgent, platform: 'iPhone', maxTouchPoints: touch };
    case 'ipad':
      return desktopSite
        ? {
            userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${safari} Safari/605.1.15`,
            platform: 'MacIntel',
            maxTouchPoints: touch,
          }
        : {
            userAgent: `Mozilla/5.0 (iPad; CPU OS ${FROZEN_IOS} like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/${safari} Mobile/15E148 Safari/604.1`,
            platform: 'iPad',
            maxTouchPoints: touch,
          };
    case 'android':
      return { userAgent: device.userAgent, platform: 'Linux armv81', maxTouchPoints: touch };
    case 'mac':
      if (engine === 'chromium') return { userAgent: chromeUA('mac', major), platform: 'MacIntel' };
      if (engine === 'firefox')
        return { userAgent: `Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:${major}.0) Gecko/20100101 Firefox/${major}.0`, platform: 'MacIntel' };
      return { platform: 'MacIntel' }; // WebKit's own UA already is Safari on macOS
    default:
      // Windows desktops and custom sizes. WebKit only exists as Safari on macOS, so it says so.
      if (engine === 'chromium') return { userAgent: chromeUA('windows', major), maxTouchPoints: touch };
      if (engine === 'webkit') return { platform: 'MacIntel', maxTouchPoints: touch };
      return { maxTouchPoints: touch };
  }
}

/**
 * Chromium also identifies itself through User-Agent Client Hints (navigator.userAgentData and the
 * Sec-CH-UA-* request headers), which otherwise still say "HeadlessChrome" and the server's OS.
 * Returns the CDP userAgentMetadata for a real Chrome on the device's OS, or null where the real
 * browser has no client hints at all (Safari on iPhone/iPad).
 */
export function clientHints(device, engineVersion, userAgent) {
  if (device.family === 'iphone' || device.family === 'ipad') return null;
  const major = String(engineVersion || '').split('.')[0] || '0';
  const brands = [
    { brand: 'Not/A)Brand', version: '8' },
    { brand: 'Chromium', version: major },
    { brand: 'Google Chrome', version: major },
  ];
  const full = [
    { brand: 'Not/A)Brand', version: '8.0.0.0' },
    { brand: 'Chromium', version: engineVersion },
    { brand: 'Google Chrome', version: engineVersion },
  ];
  const ua = String(userAgent || '');
  let platform = 'Windows';
  let platformVersion = '15.0.0'; // Windows 11
  let model = '';
  if (device.family === 'android') {
    platform = 'Android';
    platformVersion = ua.match(/Android ([\d.]+)/)?.[1] || '14';
    model = ua.match(/Android [\d.]+; ([^;)]+)/)?.[1]?.trim() || '';
  } else if (device.family === 'mac') {
    platform = 'macOS';
    platformVersion = '15.0.0';
  }
  return {
    brands,
    fullVersionList: full,
    fullVersion: engineVersion,
    platform,
    platformVersion,
    architecture: device.family === 'android' ? 'arm' : 'x86',
    bitness: '64',
    model,
    mobile: device.category === 'mobile',
    wow64: false,
  };
}

/** Runs in every frame before the page's own scripts. */
export function navigatorOverrides({ platform, maxTouchPoints, noUserAgentData }) {
  const define = (name, value) => {
    try {
      Object.defineProperty(Navigator.prototype, name, { get: () => value, configurable: true });
    } catch {
      /* already locked down by the page: leave it */
    }
  };
  if (platform) define('platform', platform);
  if (typeof maxTouchPoints === 'number') define('maxTouchPoints', maxTouchPoints);
  // Safari has no navigator.userAgentData; sites use its presence to tell Chromium apart.
  if (noUserAgentData && 'userAgentData' in Navigator.prototype) {
    try {
      delete Navigator.prototype.userAgentData;
    } catch {
      /* not configurable */
    }
  }
}

/**
 * Turn the final user agent into labels for the UI.
 * @returns {{ os: string, osVersion: string, osFrozen: boolean, browser: string, browserVersion: string, desktopSite: boolean }}
 */
export function describeIdentity(userAgent, device) {
  const ua = String(userAgent || '');
  const out = { os: '', osVersion: '', osFrozen: false, browser: '', browserVersion: '', desktopSite: false };
  let m;
  if ((m = ua.match(/Firefox\/([\d.]+)/))) Object.assign(out, { browser: 'Firefox', browserVersion: m[1].split('.')[0] });
  else if ((m = ua.match(/Chrome\/([\d.]+)/))) Object.assign(out, { browser: 'Chrome', browserVersion: m[1].split('.')[0] });
  else if ((m = ua.match(/Version\/([\d.]+).*Safari/))) Object.assign(out, { browser: 'Safari', browserVersion: m[1] });

  const safariMajor = out.browser === 'Safari' ? Number(out.browserVersion.split('.')[0]) : 0;
  if ((m = ua.match(/iPhone OS ([\d_]+)/))) Object.assign(out, { os: 'iOS', osVersion: m[1].replace(/_/g, '.'), osFrozen: safariMajor >= 26 });
  else if ((m = ua.match(/iPad; CPU OS ([\d_]+)/))) Object.assign(out, { os: 'iPadOS', osVersion: m[1].replace(/_/g, '.'), osFrozen: safariMajor >= 26 });
  else if (device?.family === 'ipad' && /Macintosh/.test(ua)) Object.assign(out, { os: 'iPadOS', desktopSite: true });
  else if ((m = ua.match(/Android ([\d.]+)/))) Object.assign(out, { os: 'Android', osVersion: m[1] });
  else if (/Macintosh/.test(ua)) out.os = 'macOS';
  else if (/Windows NT/.test(ua)) out.os = 'Windows';
  else if (/Linux/.test(ua)) out.os = 'Linux';
  return out;
}
