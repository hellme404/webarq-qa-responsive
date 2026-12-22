/* API Testing module: the cookie jar of this browser, and reading a Set-Cookie line. */

import { t } from './i18n.js';
import { el, openModal } from './dom.js';
import { saveJar, state } from './api-state.js';
import { iconButton, TRASH } from './api-fields.js';

export function parseSetCookieLine(line) {
  const [first, ...rest] = String(line).split(';');
  const at = first.indexOf('=');
  const attrs = Object.fromEntries(rest.map((p) => [p.split('=')[0].trim().toLowerCase(), p.includes('=') ? p.slice(p.indexOf('=') + 1).trim() : true]));
  const flags = ['httponly', 'secure'].filter((k) => attrs[k]).map((k) => (k === 'httponly' ? 'HttpOnly' : 'Secure'));
  if (attrs.samesite) flags.push(`SameSite=${attrs.samesite}`);
  const age = attrs['max-age'];
  return { name: first.slice(0, at).trim(), value: first.slice(at + 1).trim(), domain: typeof attrs.domain === 'string' ? attrs.domain : '', path: typeof attrs.path === 'string' ? attrs.path : '', expires: age !== undefined ? `Max-Age=${age}` : typeof attrs.expires === 'string' ? attrs.expires : '', flags: flags.join(', ') };
}

export function openCookies() {
  const m = openModal({ title: t('api.cookies.title'), className: 'ap-modal' });
  const draw = () => {
    const sites = Map.groupBy ? Map.groupBy(state.jar, (c) => c.domain.replace(/^\./, '')) : state.jar.reduce((map, c) => map.set(c.domain.replace(/^\./, ''), [...(map.get(c.domain.replace(/^\./, '')) || []), c]), new Map());
    const drop = (gone) => {
      state.jar = state.jar.filter((c) => !gone.includes(c));
      saveJar();
      draw();
    };
    m.body.replaceChildren(
      el('p', { className: 'modal-lead', textContent: t('api.cookies.lead') }),
      ...[...sites].flatMap(([site, list]) => [
        el('div', { className: 'ap-cookie-site' }, [el('h4', { textContent: site }), el('button', { type: 'button', className: 'btn small ghost danger', textContent: t('api.cookies.dropSite'), onclick: () => drop(list) })]),
        el('div', { className: 'ap-cookie-list' }, list.map((c) => el('div', {}, [el('b', { textContent: c.name }), el('code', { textContent: c.value }), el('small', { textContent: `${c.path} · ${c.expires > 0 ? new Date(c.expires * 1000).toLocaleString() : t('api.cookie.session')}` }), iconButton(TRASH, t('api.cookies.drop', { name: c.name }), () => drop([c]))]))),
      ]),
      ...(state.jar.length ? [] : [el('p', { className: 'modal-empty', textContent: t('api.cookies.none') })]),
    );
  };
  draw();
}
