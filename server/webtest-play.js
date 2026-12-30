/* Web Tests: does one step on a page, the way a person would: wait until the element is there, click or
 * tap it, type letter by letter. Says in a code why it did not work; the page puts that into words. */

import { installToolkit } from './webtest-page.js';

const LOOK_MS = 150;
const NAV_MS = 45_000;
const LINK_MS = 2000; // how long a link may take to change the address
const QUIET_MS = 2000; // how long requests of a page may hold up the next step
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const firstLine = (err) => String(err?.message || err).split('\n')[0];

const ENTITY = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
/**
 * Texts from the website go into the result, and a website may repeat what was typed: in an address, an
 * error, the HTML of an element. Each secret becomes dots there, plain or encoded, before the text is cut.
 */
export function redactor(secrets) {
  const plain = (s) => s.replace(/[.*+?^${}()|[\]\\/-]/g, '\\$&');
  const letter = (ch) => {
    const coded = [...Buffer.from(ch)].map((b) => `%${b.toString(16).padStart(2, '0')}`).join('');
    return `(?:${[plain(ch), coded, ch === ' ' && '\\+', ENTITY[ch]].filter(Boolean).join('|')})`;
  };
  const list = Object.values(secrets || {}).filter((s) => s.length >= 3).sort((a, b) => b.length - a.length);
  const all = list.length ? new RegExp(list.map((s) => [...s].map(letter).join('')).join('|'), 'gi') : null;
  return (text, max = 300) => (all ? String(text).replace(all, '•••') : String(text)).slice(0, max);
}
const fail = (code, params = {}) => ({ ok: false, code, params });
const ok = (extra) => ({ ok: true, ...extra });

/** Follows what the page loads, so that a step does not act on a page that is about to go. */
export function watchPage({ context, page }, { error, failure, say }) {
  const w = { nav: 0, busy: new Set(), crashed: false, status: 0 };
  const main = (r) => r.isNavigationRequest() && r.frame() === page.mainFrame();
  page.on('request', (r) => {
    try {
      if (main(r)) w.nav = Date.now();
      else if (/^(xhr|fetch)$/.test(r.resourceType())) w.busy.add(r);
    } catch {
      /* a frame that is gone already */
    }
  });
  const over = (r) => {
    w.busy.delete(r);
    try {
      if (main(r) && r.failure()) w.nav = 0;
    } catch {
      /* same */
    }
  };
  page.on('requestfinished', over);
  page.on('requestfailed', over);
  page.on('framenavigated', (f) => {
    if (f !== page.mainFrame()) return;
    w.nav = 0;
    w.busy.clear();
  });
  page.on('response', (r) => {
    try {
      if (main(r.request())) w.status = r.status();
    } catch {
      /* same */
    }
    if (r.status() >= 500) failure(r.status(), say(r.url(), 500));
  });
  page.on('pageerror', (e) => error(say(firstLine(e))));
  page.on('crash', () => (w.crashed = true));
  page.on('dialog', (d) => d.accept().catch(() => {}));
  // As while recording: everything stays in one tab.
  context.on('page', async (popup) => {
    if (popup === page) return;
    w.nav = Date.now();
    await popup.waitForURL((u) => u.href !== 'about:blank', { timeout: 5000 }).catch(() => {});
    const url = popup.url();
    await popup.close().catch(() => {});
    if (/^https?:/.test(url)) page.goto(url, { waitUntil: 'domcontentloaded', timeout: NAV_MS }).catch(() => (w.nav = 0));
    else w.nav = 0;
  });
  return w;
}

/** After a step: a page that is opening opens, and what it asked its server for arrives. */
export async function settle({ page, watch, signal, going }) {
  await sleep(120);
  const began = Date.now();
  // A site that changes pages by itself (Nuxt, Next) loads the code of the next one first: nothing else tells.
  while (going && !watch.nav && page.url() === going && Date.now() - began < LINK_MS && !signal.aborted && !page.isClosed()) await sleep(50);
  let opened = false;
  while (watch.nav && Date.now() - began < NAV_MS && !signal.aborted && !page.isClosed()) {
    opened = true;
    await sleep(50);
  }
  await page.waitForLoadState('domcontentloaded', { timeout: 15_000 }).catch(() => {});
  // Buttons of a page made on the server work only once its scripts have run.
  if (opened) await page.waitForLoadState('load', { timeout: 8000 }).catch(() => {});
  const quiet = Date.now();
  while (watch.busy.size && Date.now() - quiet < QUIET_MS && !signal.aborted) await sleep(50);
}

/** Runs in the page; a page that is just being replaced counts as "not there yet". */
async function ask(frame, fn, arg) {
  try {
    return await frame.evaluate(fn, arg);
  } catch (err) {
    if (/Target.*closed|has been closed|crashed/i.test(firstLine(err))) throw err;
    return undefined;
  }
}

/** Looks until `fn` gives something else than undefined, or the time is up. */
async function until({ timeout, signal, watch }, fn) {
  const began = Date.now();
  for (;;) {
    if (signal.aborted) return undefined;
    if (watch.crashed) throw new Error('page crashed');
    const spent = Date.now() - began;
    const found = await fn(spent);
    if (found !== undefined || spent >= timeout) return found;
    await sleep(LOOK_MS);
  }
}

const MENUS = 3; // a menu, a part of it, and a part of that

/** @returns {Promise<{el: import('playwright').ElementHandle, how: string, menu?: string} | {state: string}>} */
async function locate(ctx, sel, check = false, before) {
  const { page } = ctx;
  let state = 'none';
  let hovered = 0;
  const opened = before || { used: [], name: undefined, at: 0 };
  const menuAt = ctx.touch ? 800 : 1900; // the page may show it by itself, and with a mouse it may take a hover
  const lateAt = Math.min(3000, ctx.timeout * 0.4);
  const found = await until(ctx, async (spent) => {
    if (ctx.watch.nav && spent < ctx.timeout) return undefined;
    const r = await ask(page.mainFrame(), ([s, late, check]) => window.__wqaT?.find(s, late, check), [sel, spent >= lateAt, check]);
    if (!r) return undefined;
    state = r.state;
    if (r.state === 'ok') {
      const el = (await page.evaluateHandle(() => window.__wqaT?.hit).catch(() => null))?.asElement();
      return el ? { el, how: r.how, menu: opened.name } : undefined;
    }
    // A menu that opens under the mouse pointer: put the pointer there, as the tester did.
    if (r.state === 'hidden' && !ctx.touch && hovered < 3 && spent > hovered * 600) {
      hovered++;
      const at = await ask(page.mainFrame(), () => window.__wqaT?.opener());
      if (at) await page.mouse.move(at.x, at.y, { steps: 3 }).catch(() => {});
    }
    // In a menu that is closed at this screen size: open it, as a visitor has to. Not for a check: that asks what is to be seen.
    if (r.state === 'hidden' && !check && spent >= menuAt && Date.now() - opened.at > 700 && opened.used.length < MENUS) {
      const menu = await ask(page.mainFrame(), (used) => window.__wqaT?.menu(used), opened.used);
      const button = menu && (await page.evaluateHandle(() => window.__wqaT?.hit).catch(() => null))?.asElement();
      if (button) {
        opened.used.push(menu.key);
        const how = { timeout: 1500, noWaitAfter: true };
        await point(ctx, button);
        const done = await (ctx.touch ? button.tap(how) : button.click(how)).then(() => true, () => false);
        if (done) opened.name ??= ctx.say(menu.name, 80);
        opened.at = Date.now();
      }
    }
    return undefined;
  });
  return found || { state };
}

const missing = (state) => fail(state === 'hidden' ? 'hidden' : 'not_found');
const noted = ({ how, menu }) => ({ ...(how !== 'same' ? { note: how } : menu !== undefined && { note: 'menu' }), ...(menu !== undefined && { menu }) });
// "[&>*]:p-0" is a class name too: a > between quotes does not end the tag.
const COVER = /(<[a-z][\w-]*(?:"[^"]*"|[^">\n])*>)[^\n]*intercepts pointer events/i;

/** Where on the screen a step acts, for the film. */
async function point(ctx, el, pos) {
  await el.scrollIntoViewIfNeeded({ timeout: 1000 }).catch(() => {});
  const b = await el.boundingBox().catch(() => null);
  if (!b) return;
  const { width, height } = ctx.page.viewportSize();
  const part = (v, all) => Math.round((v / all) * 10_000) / 10_000;
  if (ctx.marks.length < 10) ctx.marks.push({ t: Date.now() - ctx.began, x: part(b.x, width), y: part(b.y, height), w: part(b.width, width), h: part(b.height, height), ...(pos && { pos }) });
}
/** The address now, when this is a link to another page in the same tab. */
const leaving = (el) =>
  el
    .evaluate((e) => {
      const a = e.closest('a[href]');
      const bare = (u) => u.split('#')[0];
      return a && /^https?:/.test(a.href) && !/^_blank$/i.test(a.target) && !a.hasAttribute('download') && bare(a.href) !== bare(location.href) ? location.href : null;
    })
    .catch(() => null);

/** An action on an element, again when the page drew it anew in between. */
async function act(ctx, sel, fn) {
  const began = Date.now();
  const opened = { used: [], name: undefined, at: 0 };
  for (let tries = 0; ; tries++) {
    const got = await locate(ctx, sel, false, opened);
    if (!got.el) return missing(got.state);
    try {
      const out = await fn(got.el, Math.max(3000, ctx.timeout - (Date.now() - began)));
      return out || ok(noted(got));
    } catch (err) {
      const text = String(err?.message || err);
      if (/not attached|detached|Execution context was destroyed|Cannot find context/i.test(text) && tries < 5 && Date.now() - began < ctx.timeout) {
        await sleep(LOOK_MS);
        continue;
      }
      if (/Target.*closed|has been closed|crashed/i.test(firstLine(err))) throw err;
      const cover = COVER.exec(text);
      if (cover) return fail('covered', { by: ctx.say(cover[1].replace(/\svalue=("[^"]*"|'[^']*')/gi, ''), 160) });
      if (/not enabled|is disabled|not editable/i.test(text)) return fail('disabled');
      if (/outside of the viewport|not visible|not stable|is inert|Timeout \d+ms exceeded/i.test(text)) return fail('unreachable');
      return fail('failed', { detail: ctx.say(firstLine(err)) });
    }
  }
}

const readValue = (el) => el.evaluate((e) => (typeof e.value === 'string' ? e.value : e.innerText)).catch(() => null);

async function type(el, value, timeout) {
  const plain = await el.evaluate((e) => e.localName === 'textarea' || (e.localName === 'input' && /^(text|search|email|tel|url|password|number)$/.test(e.type)));
  await el.scrollIntoViewIfNeeded({ timeout });
  await el.fill('', { timeout }).catch((err) => {
    if (plain) throw err;
  });
  if (plain && value && value.length <= 300 && !/\n/.test(value)) {
    // Letter by letter: search suggestions and input masks react to keys.
    await el.type(value, { timeout: Math.max(timeout, value.length * 100) });
    if ((await readValue(el)) === value) return;
  }
  await el.fill(value, { timeout });
}

async function open(ctx, go) {
  ctx.watch.status = 0;
  try {
    const res = await go();
    const status = res?.status() || ctx.watch.status;
    ctx.watch.nav = 0;
    await ctx.page.waitForLoadState('load', { timeout: 15_000 }).catch(() => {});
    if (status === 401) return fail('login_needed');
    if (status >= 500) return fail('http', { status });
    return ok(status >= 400 ? { note: 'http', status } : {});
  } catch (err) {
    if (err?.code === 'no_back') return fail('no_back');
    const text = firstLine(err);
    if (/Target.*closed|has been closed|crashed/i.test(text)) throw err;
    if (/interrupted by another navigation/i.test(text)) return ok(); // the page itself went on to another one
    return fail('open_failed', { detail: ctx.say(text) });
  }
}

const decoded = (url) => {
  try {
    return decodeURI(url);
  } catch {
    return url;
  }
};

/** @returns {Promise<{ok: boolean, code?: string, params?: object, note?: string}>} */
export async function playStep(ctx, step) {
  const { page, timeout, signal } = ctx;
  ctx.marks = [];
  ctx.going = null;
  const nav = { waitUntil: 'domcontentloaded', timeout: NAV_MS };
  // Seen in any frame; "faded" is on the page but see-through (still, or until it is scrolled to).
  const sees = async () => {
    const looks = await Promise.all(page.frames().map((f) => ask(f, (t) => window.__wqaT?.sees(t), step.text)));
    return looks[0] === undefined ? undefined : ['yes', 'faded'].find((x) => looks.includes(x)) || 'no';
  };
  try {
    // A page that was open before the toolkit could be added to it (about:blank).
    if (step.type !== 'goto') await ask(page.mainFrame(), installToolkit);
    switch (step.type) {
      case 'goto':
        return await open(ctx, () => page.goto(step.url, nav));
      case 'back':
        return await open(ctx, async () => {
          const from = page.url();
          const res = await page.goBack(nav);
          if ((!res && page.url() === from) || page.url() === 'about:blank') throw Object.assign(new Error('no page to go back to'), { code: 'no_back' });
          return res;
        });
      case 'reload':
        return await open(ctx, () => page.reload(nav));
      case 'click':
        return await act(ctx, step.sel, async (el, ms) => {
          const box = step.pos && (await el.boundingBox());
          const at = box ? { position: { x: Math.min(box.width - 1, box.width * step.pos[0]), y: Math.min(box.height - 1, box.height * step.pos[1]) } } : {};
          await point(ctx, el, step.pos);
          ctx.going = await leaving(el);
          await (ctx.touch ? el.tap({ timeout: ms, noWaitAfter: true, ...at }) : el.click({ timeout: ms, noWaitAfter: true, ...at }));
        });
      case 'fill':
        return await act(ctx, step.sel, async (el, ms) => {
          await point(ctx, el);
          if (step.secret) {
            ctx.typed.add(ctx.secrets[step.secret]); // from now on not in a screenshot
            await el.evaluate((e) => window.__wqaT?.seal(e)).catch(() => {});
            if (!(await el.evaluate((e) => e.type === 'password').catch(() => false))) ctx.hush();
          }
          await type(el, step.secret ? ctx.secrets[step.secret] : step.value, ms);
        });
      case 'select':
        return await act(ctx, step.sel, async (el, ms) => {
          // The options may still be on their way: cities after a province was chosen.
          const value = await until({ ...ctx, timeout: ms }, () =>
            el.evaluate((e, w) => {
              const same = (o) => o.text.replace(/\s+/g, ' ').trim() === w.label;
              const list = [...(e.options || [])].filter((o) => !o.disabled);
              const o = list.find((x) => x.value === w.value && same(x)) || list.find(same) || list.find((x) => x.value === w.value);
              return o ? { index: o.index } : undefined;
            }, step),
          );
          if (!value) return fail('no_option', { option: step.label || step.value });
          await point(ctx, el);
          await el.selectOption(value, { timeout: ms });
          return undefined;
        });
      case 'key':
        if (step.sel) return await act(ctx, step.sel, (el, ms) => el.press(step.key, { timeout: ms, noWaitAfter: true }).then(() => undefined));
        await page.keyboard.press(step.key);
        return ok();
      case 'wait': {
        const end = Date.now() + step.ms;
        while (Date.now() < end && !signal.aborted) await sleep(Math.min(200, end - Date.now()));
        return ok();
      }
      case 'see':
        return (await until(ctx, async () => (await sees()) === 'yes' || undefined)) ? ok() : fail('no_text');
      case 'gone': {
        // Twice in a row: a page that is being drawn has no text at all for a moment.
        let absent = 0;
        const gone = await until(ctx, async () => {
          const seen = await sees();
          absent = seen === 'no' || seen === 'faded' ? absent + 1 : 0;
          if (absent === 1) await sleep(seen === 'faded' ? 1000 : 350);
          return absent >= 2 || undefined;
        });
        return gone ? ok() : fail('still_text');
      }
      case 'url': {
        const wanted = decoded(step.value).toLowerCase();
        const good = await until(ctx, () => decoded(page.url()).toLowerCase().includes(wanted) || undefined);
        return good ? ok() : fail('other_url', { url: ctx.say(page.url(), 500) });
      }
      case 'shown': {
        const got = await locate(ctx, step.sel, true);
        return got.el ? ok(noted(got)) : missing(got.state);
      }
      default:
        return fail('failed', { detail: step.type });
    }
  } catch (err) {
    if (signal.aborted) return fail('stopped');
    if (/closed|crashed/i.test(firstLine(err))) return fail('browser');
    return fail('failed', { detail: ctx.say(firstLine(err)) });
  }
}

/** Is no secret to be read on the page now? Null when none was typed. For the film. */
export function clean({ page, typed }) {
  if (!typed.size) return null;
  const secrets = [...typed];
  const look = (f) => Promise.race([ask(f, (s) => window.__wqaT?.leaks(s), secrets), sleep(1000)]);
  return Promise.all(page.frames().map(look)).then((all) => all.every((x) => x === false));
}

/** The page after a step, with dots for every secret that was typed. No picture is better than one that shows them. */
export async function shoot({ page, typed }, file) {
  const secrets = [...typed];
  const each = (fn, arg) => Promise.all(page.frames().map((f) => ask(f, fn, arg)));
  try {
    if (secrets.length) {
      const masked = async () => (await each((s) => window.__wqaT?.mask(s), secrets)).every((n) => n !== undefined);
      if (!(await masked()) && !(await sleep(500), await masked())) return false;
    }
    await page.screenshot({ path: file, type: 'jpeg', quality: 60, scale: 'css', timeout: 8000 });
    return true;
  } catch {
    return false; // the result of the step matters more than its picture
  } finally {
    if (secrets.length) await each(() => window.__wqaT?.unmask()).catch(() => {});
  }
}
