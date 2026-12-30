/* Web Tests: what runs inside the page. Both functions are sent to the browser as they are
 * (Playwright's addInitScript / evaluate), so they may not use anything from outside themselves.
 *
 * Recording and playing back find elements with the same code. That matters more than how clever it is:
 * what was the only "Log in" button while recording is counted the same way when the test runs. */

/** Installs window.__wqaT: describe an element in several ways, and find it again. */
export function installToolkit() {
  if (window.__wqaT) return;
  const norm = (s) => String(s ?? '').replace(/\s+/g, ' ').trim();
  // Without white space: "Rp<br>10" is "Rp 10" to the eye and "Rp10" to textContent.
  const squash = (s) => String(s ?? '').replace(/\s+/g, '').toLowerCase();
  const attr = (el, name) => norm(el.getAttribute?.(name));

  /* ---- Reading the page, open shadow roots included ---- */

  function roots() {
    const found = [document];
    for (let i = 0; i < found.length; i++) for (const el of found[i].querySelectorAll('*')) if (el.shadowRoot) found.push(el.shadowRoot);
    return found;
  }
  const all = (css) => {
    try {
      return roots().flatMap((r) => [...r.querySelectorAll(css)]);
    } catch {
      return []; // not a selector this browser knows
    }
  };
  const parentOf = (el) => el.parentElement || (el.getRootNode() instanceof ShadowRoot ? el.getRootNode().host : null);

  /** Can somebody see it, perhaps after scrolling? */
  function visible(el) {
    if (!el?.isConnected) return false;
    const r = el.getBoundingClientRect();
    if (r.width < 1 || r.height < 1) return false;
    if (getComputedStyle(el).visibility !== 'visible') return false;
    // Pushed out to the left or above the page, where scrolling does not reach: closed side menus, texts for screen readers.
    if (r.right + scrollX <= 0 || r.bottom + scrollY <= 0) return false;
    for (let p = parentOf(el); p && p !== document.body && p !== document.documentElement; p = parentOf(p)) {
      const s = getComputedStyle(p);
      if (s.overflowX === 'visible' && s.overflowY === 'visible') continue;
      const b = p.getBoundingClientRect();
      if (s.display !== 'contents' && (b.width < 1 || b.height < 1)) return false; // a closed accordion
    }
    return !pushedOut(el);
  }

  /** Does this element hold what is fixed inside it, so that it moves along with it? */
  const holds = (s) => [s.transform, s.perspective, s.filter, s.backdropFilter, s.translate, s.scale, s.rotate].some((v) => v && v !== 'none') || /paint|layout|strict|content/.test(s.contain);
  /** In a side menu that waits next to the screen: what is fixed to the screen does not come closer by scrolling. */
  function pushedOut(el) {
    const beside = (r) => r.right <= 0 || r.bottom <= 0 || r.left >= innerWidth || r.top >= innerHeight;
    let box = el.getBoundingClientRect();
    if (!beside(box)) return false;
    for (let p = el; p; p = parentOf(p)) {
      const s = getComputedStyle(p);
      // Inside a part that scrolls, that part is what has to be on the screen.
      if (p !== el && s.display !== 'contents' && (s.overflowX !== 'visible' || s.overflowY !== 'visible')) box = p.getBoundingClientRect();
      if (s.position !== 'fixed' || !beside(box)) continue;
      let held = false;
      for (let q = parentOf(p); q && !held; q = parentOf(q)) held = holds(getComputedStyle(q));
      if (!held) return true;
    }
    return false;
  }
  /** Switched off for visitors by the page itself: a closed menu, or everything behind a dialog. */
  function inert(el) {
    for (let p = el; p; p = parentOf(p)) if (p.inert || p.hasAttribute('inert')) return true;
    return false;
  }
  const usable = (el) => visible(el) && !inert(el);

  /** Drawn, but see-through: a message that is always on the page, or a text that appears once it is scrolled to. */
  function faded(el) {
    for (let p = el; p; p = parentOf(p)) if (Number(getComputedStyle(p).opacity) < 0.05) return true;
    return false;
  }
  /** As a visitor would: go there, which is what makes such a text appear. */
  function goTo(el) {
    const r = el.getBoundingClientRect();
    if (r.bottom <= 0 || r.top >= innerHeight) el.scrollIntoView({ block: 'center', behavior: 'instant' });
  }

  /* ---- What an element is called ---- */

  const FIELD = 'input:not([type=hidden]):not([type=submit]):not([type=button]):not([type=reset]):not([type=image]), textarea, select, [contenteditable=""], [contenteditable=true]';
  const ROLES = {
    link: 'a[href], [role=link]',
    button: 'button, summary, input[type=submit], input[type=button], input[type=reset], input[type=image], [role=button]',
    field: FIELD,
    tab: '[role=tab]',
    menuitem: '[role=menuitem]',
    option: '[role=option]',
    checkbox: '[role=checkbox], [role=switch]',
    radio: '[role=radio]',
    label: 'label',
  };
  const ROLE_ORDER = ['tab', 'menuitem', 'option', 'checkbox', 'radio', 'button', 'link', 'field', 'label'];
  const roleOf = (el) => ROLE_ORDER.find((r) => el.matches(ROLES[r])) || null;

  function textIn(el) {
    const own = norm(el.innerText ?? el.textContent);
    return own || norm([...el.querySelectorAll('img[alt], svg title')].map((x) => x.getAttribute('alt') || x.textContent).join(' '));
  }
  /** Close to the accessible name; what a field contains is never part of it. */
  function nameOf(el) {
    const by = attr(el, 'aria-labelledby');
    const from = by && norm(by.split(' ').map((id) => el.getRootNode().getElementById?.(id)?.textContent || '').join(' '));
    if (from) return from;
    if (attr(el, 'aria-label')) return attr(el, 'aria-label');
    if (el.matches(FIELD)) {
      const label = [...(el.labels || [])].map((l) => norm([...l.childNodes].filter((n) => n !== el && !(n.contains && n.contains(el) && n.matches?.('select, textarea'))).map((n) => (n.nodeType === 3 ? n.data : n.matches?.('select, textarea') ? '' : n.textContent)).join(' '))).find(Boolean);
      return label || attr(el, 'placeholder') || attr(el, 'title');
    }
    if (el.matches('input')) return norm(el.value) || attr(el, 'alt') || attr(el, 'title') || (el.type === 'submit' ? 'Submit' : '');
    if (el.matches('img')) return attr(el, 'alt') || attr(el, 'title');
    return textIn(el) || attr(el, 'title');
  }

  /* ---- Finding ---- */

  /** The innermost elements whose text is, or contains, this one. */
  function byText(wanted, whole) {
    const w = squash(wanted);
    if (!w) return [];
    const hits = [];
    const walk = (el) => {
      if (/^(SCRIPT|STYLE|NOSCRIPT|TEMPLATE)$/.test(el.nodeName)) return false;
      const s = squash(el.textContent);
      if (!s.includes(w)) return false;
      let inside = false;
      for (const c of el.children) inside = walk(c) || inside;
      if (inside) return true;
      if (whole && s !== w) return false;
      hits.push(el);
      return true;
    };
    for (const r of roots()) if (r === document) document.body && walk(document.body);
      else for (const c of r.children) walk(c);
    return hits;
  }
  function matches(c) {
    if (c.by === 'css' || c.by === 'path') return all(c.value);
    if (c.by === 'text') return byText(c.value, true);
    if (c.by === 'name') return all(ROLES[c.role] || ROLES.button).filter((el) => roleOf(el) === c.role && squash(nameOf(el)) === squash(c.value));
    return [];
  }

  /** Ids made up by a program change with every build or visit. */
  const steady = (id) => /^[a-z][\w-]*$/i.test(id) && !/\d{3,}|[0-9a-f]{8,}|^(react|ember|radix|headlessui|mui|chakra|mantine|el-id|ng-|yui|ext-)/i.test(id);
  function pathOf(el) {
    const parts = [];
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      if (e !== el && e.id && steady(e.id)) {
        parts.unshift(`#${CSS.escape(e.id)}`);
        break;
      }
      const tag = CSS.escape(e.localName);
      if (e.localName === 'body' || e.localName === 'html') {
        parts.unshift(tag);
        break;
      }
      const same = e.parentElement ? [...e.parentElement.children].filter((x) => x.localName === e.localName) : [e];
      parts.unshift(same.length > 1 ? `${tag}:nth-of-type(${same.indexOf(e) + 1})` : tag);
    }
    return parts.join(' > ');
  }

  const names = new WeakMap();
  const page = Math.random().toString(36).slice(2, 8);
  let count = 0;
  const keyOf = (el) => {
    if (!names.has(el)) names.set(el, `${page}.${++count}`);
    return names.get(el);
  };

  function describe(el) {
    const tag = el.localName;
    const role = roleOf(el);
    const field = el.matches(FIELD);
    const name = nameOf(el).slice(0, 200);
    const quote = (a) => `[${a}="${CSS.escape(el.getAttribute(a))}"]`;
    const ways = [];
    const css = (value) => ways.push({ by: 'css', value });
    for (const a of ['data-testid', 'data-test', 'data-test-id', 'data-cy', 'data-qa']) if (attr(el, a)) css(quote(a));
    if (el.id && steady(el.id)) css(`#${CSS.escape(el.id)}`);
    if (field && attr(el, 'name')) css(`${tag}${quote('name')}${/^(radio|checkbox)$/.test(el.type) && el.hasAttribute('value') ? quote('value') : ''}`);
    if (role && name && name.length <= 120) ways.push({ by: 'name', role, value: name });
    if (field && attr(el, 'placeholder')) css(`${tag}${quote('placeholder')}`);
    if (!role && !field) {
      const own = norm(el.textContent);
      if (own && own.length <= 120) ways.push({ by: 'text', value: own });
    }
    if (tag === 'a' && attr(el, 'href')) css(`a${quote('href')}`);
    if (tag === 'img' && attr(el, 'alt')) css(`img${quote('alt')}`);
    ways.push({ by: 'path', value: pathOf(el) });

    const any = [];
    for (const w of ways) {
      const list = matches(w).filter(usable);
      const n = list.indexOf(el);
      if (n >= 0) any.push({ ...w, n, of: list.length });
    }
    // Alone on the page beats "the third of five"; the place in the page is the last resort.
    any.sort((a, b) => (a.by === 'path') - (b.by === 'path') || (a.of > 1) - (b.of > 1));
    const label = (name || attr(el, 'placeholder') || attr(el, 'name') || norm(el.textContent) || `<${tag}>`).slice(0, 80);
    return { sel: { label, kind: field ? 'field' : role || 'element', any: any.slice(0, 6) }, el: keyOf(el) };
  }

  const sealed = new WeakSet();
  const T = {
    norm, all, visible, nameOf, roleOf, describe, keyOf, FIELD,
    hit: null,
    hidden: null,

    /**
     * Looks once. As recorded (the third of five) is right at once. `late`, when that did not happen for a
     * while, accepts what is close to it, and says how it was found so that the tester can judge.
     * `check`: it is not to be used but to be seen, so another element in its place will not do.
     */
    find(sel, late, check) {
      T.hit = T.hidden = null;
      const lists = sel.any.map((c) => {
        const found = matches(c);
        return { c, found, list: found.filter(check ? visible : usable) };
      });
      const hit = (el, how) => {
        if (check && faded(el)) {
          goTo(el);
          return { state: 'hidden' };
        }
        T.hit = el;
        return { state: 'ok', how };
      };
      const good = lists.filter(({ c }) => c.by !== 'path');
      for (const { c, list } of good.length ? good : lists) if (list.length === c.of) return hit(list[c.n], 'same');
      if (late) {
        for (const { list } of good) if (list.length === 1) return hit(list[0], 'many'); // there were more of them
        for (const { c, list } of good) if (list.length) return hit(list[Math.min(c.n, list.length - 1)], 'many');
        // Something is at that place, but nothing it was known by is there any more.
        const place = lists.find(({ c, list }) => c.by === 'path' && list.length === 1);
        if (place && !check && !good.some(({ found }) => found.length)) return hit(place.list[0], 'place');
      }
      // For a check, whatever else is at that place now does not count as the element.
      for (const { c, found } of check && good.length ? good : lists) if (found.length) T.hidden ??= found[c.n] || found[0];
      return { state: T.hidden ? 'hidden' : 'none' };
    },

    /** A menu that opens under the pointer: where to put it. The nearest part that can be seen. */
    opener() {
      let p = T.hidden && parentOf(T.hidden);
      while (p && p !== document.body && !visible(p)) p = parentOf(p);
      if (!p || p === document.body || p === document.documentElement) return null;
      p.scrollIntoView({ block: 'nearest', behavior: 'instant' });
      const r = p.getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    },

    /**
     * The button that opens the closed menu around the hidden element, as a visitor on a phone would use it.
     * The page says which one that is (aria-controls), or it is called a menu. `used`: tried already.
     */
    menu(used) {
      const buttons = all(`${ROLES.button}, label, a[href^="#"], a:not([href])`).filter((b) => usable(b) && !faded(b) && b.getAttribute('aria-expanded') !== 'true' && !used.includes(keyOf(b)));
      const give = (b) => {
        T.hit = b;
        return { key: keyOf(b), name: nameOf(b).slice(0, 80) };
      };
      const around = [];
      for (let p = T.hidden; p && p !== document.body; p = parentOf(p)) around.push(p);
      for (const p of around) {
        const summary = p.localName === 'details' && !p.open && [...p.children].find((c) => c.localName === 'summary');
        if (summary && buttons.includes(summary)) return give(summary);
        const opens = (b) => attr(b, 'aria-controls').split(' ').includes(p.id) || ['data-bs-target', 'data-target', 'href'].some((a) => attr(b, a) === `#${p.id}`);
        const b = p.id && p !== T.hidden && buttons.find((x) => opens(x) && (!x.matches('a') || x.matches('[role=button], [aria-controls], [data-toggle], [data-bs-toggle]')));
        if (b) return give(b);
      }
      const words = (el) => [el.id, el.getAttribute('class'), attr(el, 'aria-label')].join(' ');
      const inMenu = around.some((p) => p.matches('nav, header, [role=navigation], [role=menu]') || /(^|[\s_-])(menu|nav|navbar|navigation|drawer|sidebar|offcanvas)([\s_-]|$)/i.test(words(p)));
      if (!inMenu) return null;
      const called = (b) => /^(open |buka |toggle )?(main |mobile |side )?(menu|navigation|navigasi)( utama)?$/i.test(nameOf(b)) || /(^|[\s_-])(hamburger|burger|(menu|nav|navbar|navigation|drawer|sidebar)[_-]?(toggler?|btn|button|open|icon|trigger))([\s_-]|$)/i.test(words(b));
      const b = buttons.find((x) => called(x) && !/close|tutup/i.test(`${words(x)} ${nameOf(x)}`) && !(x.matches('a[href]') && attr(x, 'href').length > 1));
      return b ? give(b) : null;
    },

    /** @returns {'yes'|'faded'|'no'} */
    sees(text) {
      const w = squash(text);
      const shows = (el) => el.type !== 'password' && typeof el.value === 'string' && squash(el.localName === 'select' ? el.selectedOptions[0]?.text : el.value).includes(w);
      const found = [...byText(text, false), ...all(FIELD).filter(shows)].filter(visible);
      if (found.some((el) => !faded(el))) return 'yes';
      if (found.length) goTo(found[0]);
      return found.length ? 'faded' : 'no';
    },

    /** A secret was typed into this field: whatever it makes of it stays secret, also half of it. */
    seal: (el) => void sealed.add(el),
    /** Fields and texts that show a secret in plain letters. */
    telling(secrets) {
      const bare = (s) => String(s ?? '').replace(/[\s-]+/g, '').toLowerCase(); // card numbers get spaces while typing
      const wanted = secrets.map(bare).filter(Boolean);
      const holds = (el) => typeof el.value === 'string' && el.value && (sealed.has(el) || wanted.some((w) => bare(el.value).includes(w)));
      return [...all('input, textarea').filter((el) => el.type !== 'password' && holds(el)), ...secrets.filter((s) => s.length >= 4).flatMap((s) => byText(s, false))];
    },
    /** For the film: could somebody read a secret now? */
    leaks: (secrets) => T.telling(secrets).some(visible),
    /** Before a screenshot: what the tester filled in as a secret becomes dots. unmask() puts it back. */
    mask(secrets) {
      const shown = T.telling(secrets);
      T.masked = shown.map((el) => [el, el.style.getPropertyValue('-webkit-text-security'), el.style.getPropertyPriority('-webkit-text-security')]);
      for (const el of shown) el.style.setProperty('-webkit-text-security', 'disc', 'important');
      return shown.length;
    },
    unmask() {
      for (const [el, value, priority] of T.masked || []) el.style.setProperty('-webkit-text-security', value, priority);
      T.masked = null;
    },
  };
  Object.defineProperty(window, '__wqaT', { value: T, enumerable: false, configurable: true });
}

/** Reports what the tester does on the page to the server (binding __wqaWebtest). Needs the toolkit. */
export function installRecorder() {
  if (window.__wqaRec) return;
  Object.defineProperty(window, '__wqaRec', { value: true, enumerable: false });
  const T = () => window.__wqaT;
  const send = (m) => window.__wqaWebtest?.(m);
  const inFrame = window !== window.top;
  const target = (e) => {
    const el = e.composedPath()[0];
    return el?.nodeType === 1 ? el : el?.parentElement || null;
  };
  const CLICKABLE = 'a[href], button, summary, label, input, select, textarea, [role=button], [role=link], [role=tab], [role=menuitem], [role=option], [role=checkbox], [role=radio], [role=switch], [contenteditable=""], [contenteditable=true], [onclick]';
  const TYPED = /^(text|search|email|tel|url|password|number|date|time|month|week|datetime-local|color|range)$/;
  const isText = (el) => el.localName === 'textarea' || el.isContentEditable || (el.localName === 'input' && TYPED.test(el.type));
  const editable = (el) => {
    let e = el;
    while (e.isContentEditable && e.parentElement?.isContentEditable) e = e.parentElement;
    return e;
  };
  // Once a password, always a password: the eye button turns the field into a text field, sometimes into a new one.
  const secrets = new WeakSet();
  const secretKeys = new Set();
  const keysOf = (el) => [el.id && `i:${el.id}`, el.name && `n:${el.name}`, el.placeholder && `p:${el.placeholder}`].filter(Boolean);
  const remember = (el) => {
    secrets.add(el);
    for (const k of keysOf(el)) secretKeys.add(k);
  };
  const secret = (el) => {
    if (el.type === 'password' || /current-password|new-password|cc-number|cc-csc|cc-exp/.test(el.autocomplete || '')) remember(el);
    return secrets.has(el) || keysOf(el).some((k) => secretKeys.has(k));
  };
  const known = new WeakMap(); // described once per field, not at every letter
  const described = (el) => {
    if (!known.has(el)) known.set(el, T().describe(el));
    return known.get(el);
  };
  let keyAt = -1e9;
  let labelled = null;

  const on = (type, fn) =>
    window.addEventListener(
      type,
      (e) => {
        if (!e.isTrusted) return; // the page's own scripts
        const el = target(e);
        if (!el || !T()) return;
        try {
          fn(e, el);
        } catch (err) {
          send({ t: 'problem', message: String(err?.message || err).slice(0, 200) });
        }
      },
      true,
    );

  on('focusin', (_e, el) => el.localName === 'input' && secret(el));
  // Before the page itself reacts: its eye button may be used before anything was typed.
  const passwords = () => T().all('input[type=password]').forEach(remember);
  on('pointerdown', passwords);
  on('touchstart', passwords);
  on('click', passwords);
  on('keydown', (e) => (e.key === 'Enter' || e.key === ' ') && passwords());

  on('click', (e, el) => {
    if (inFrame) return send({ t: 'frame' });
    if (e.detail === 0 && performance.now() - keyAt < 300) return; // Enter or space on a button: that key is the step
    if (labelled && labelled.control === el && performance.now() - labelled.at < 80) return; // a label clicks its field
    const it = el.closest(CLICKABLE) || (el.ownerSVGElement ? el.ownerSVGElement : el);
    if (it === document.body || it === document.documentElement || it.localName === 'select') return;
    if (it.localName === 'input' && it.type === 'file') return send({ t: 'file' });
    if (it.localName === 'label' && it.control) {
      if (it.control.type === 'file') return send({ t: 'file' });
      labelled = { control: it.control, at: performance.now() };
    }
    const step = { type: 'click', ...(isText(it) ? described(editable(it)) : T().describe(it)) };
    if (!T().roleOf(it) && !it.matches(CLICKABLE)) {
      // A picture, a map, the dark area around a dialog: where on it matters.
      const r = it.getBoundingClientRect();
      if (r.width && r.height) step.pos = [(e.clientX - r.x) / r.width, (e.clientY - r.y) / r.height].map((v) => Math.min(1, Math.max(0, v)));
    }
    send({ t: 'step', step });
  });

  const typed = (_e, el) => {
    const it = editable(el);
    if (!isText(it)) return;
    if (inFrame) return send({ t: 'frame' });
    const d = described(it);
    if (it.localName === 'input' && secret(it)) return send({ t: 'step', step: { type: 'fill', ...d, secret: d.sel.label } });
    send({ t: 'step', step: { type: 'fill', ...d, value: it.localName === 'input' || it.localName === 'textarea' ? it.value : it.innerText } });
  };
  on('input', typed);

  on('change', (_e, el) => {
    if (el.localName !== 'select' || inFrame) return;
    if (el.multiple) return send({ t: 'multiple' });
    send({ t: 'step', step: { type: 'select', ...T().describe(el), value: el.value, label: T().norm(el.selectedOptions[0]?.text) } });
  });

  on('keydown', (e, el) => {
    if (inFrame) return;
    if (e.key === 'Enter' || e.key === ' ') keyAt = performance.now();
    const text = el.localName === 'textarea' || el.isContentEditable;
    const list = el.getAttribute('role') === 'combobox' || el.hasAttribute('aria-autocomplete') || el.hasAttribute('aria-activedescendant');
    if (e.key === 'Enter' && !text && el !== document.body) send({ t: 'step', step: { type: 'key', key: 'Enter', ...(isText(el) ? described(el) : T().describe(el)) } });
    else if (e.key === ' ' && T().roleOf(el) && !isText(el)) send({ t: 'step', step: { type: 'key', key: 'Space', ...T().describe(el) } });
    else if (e.key === 'Escape') send({ t: 'step', step: { type: 'key', key: 'Escape' } });
    else if ((e.key === 'ArrowDown' || e.key === 'ArrowUp') && list) send({ t: 'step', step: { type: 'key', key: e.key, ...T().describe(el) } });
  });
}

/** The list of a <select> is drawn by the operating system and never in the picture: the tester chooses in the dashboard. Needs the toolkit. */
export function installChooser() {
  if (window.__wqaChooser || window !== window.top) return;
  Object.defineProperty(window, '__wqaChooser', { value: true, enumerable: false });
  window.addEventListener(
    'mousedown',
    (e) => {
      const T = window.__wqaT;
      const it = e.isTrusted && T && e.composedPath()[0]?.closest?.('select');
      if (!it || it.multiple || it.size > 1) return;
      e.preventDefault();
      it.focus();
      const options = [...it.options].filter((o) => !o.disabled && !o.hidden).slice(0, 500);
      window.__wqaSelect = it;
      window.__wqaWebtest?.({ t: 'options', label: T.describe(it).sel.label, value: it.value, options: options.map((o) => ({ value: o.value, text: T.norm(o.text).slice(0, 120) })) });
    },
    true,
  );
}

/** What is under the pointer, for a check on an element or its text. Needs the toolkit. */
export function pickAt({ x, y }) {
  const T = window.__wqaT;
  if (!T) return null;
  let el = document.elementFromPoint(x, y);
  for (let inner; (inner = el?.shadowRoot?.elementFromPoint(x, y)) && inner !== el; ) el = inner;
  if (!el || el === document.body || el === document.documentElement) return null;
  const it = el.closest('a[href], button, summary, select, [role=button], [role=link], [role=tab], [role=menuitem]') || el.ownerSVGElement || el;
  const r = it.getBoundingClientRect();
  return { sel: T.describe(it).sel, text: T.norm(it.innerText ?? '').slice(0, 300), rect: { x: r.x, y: r.y, w: r.width, h: r.height } };
}

/** The tester chose an option of the <select> the recorder reported. */
export function describeSelect(value) {
  const el = window.__wqaSelect;
  const option = el?.isConnected && [...el.options].find((o) => o.value === value);
  return option ? { ...window.__wqaT.describe(el), label: window.__wqaT.norm(option.text) } : null;
}
