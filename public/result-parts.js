/* The pieces the results of Lighthouse and of a load test are made of, so both pages read the same:
 * the answer on top (passed or not), key figures, bars against a limit, empty notes. */

import { el } from './dom.js';
import { icon, iconText } from './icons.js';

const BADGE = { pass: 'check', fail: 'cross' };

/**
 * The card on top of a result. Built once; set() only changes what is different, so a button keeps its
 * focus while a running test is redrawn every second. More content can be appended to `box`.
 * @param {{ chips: [string, string][], actions: Node[] }} o  chips: [icon, text]
 */
export function resultHero({ chips, actions }) {
  const badge = el('span', { className: 'rs-badge' });
  const word = el('p', { className: 'rs-word' });
  const title = el('h3');
  const status = el('p', { className: 'rs-status' });
  const fill = el('span', { className: 'batch-bar-fill' });
  const bar = el('div', { className: 'batch-bar' }, fill);
  const chipRow = el('div', { className: 'rs-chips' }, chips.map(([ico, text]) => el('span', {}, iconText(ico, text))));
  const box = el('section', { className: 'sc-card rs-hero' }, [
    el('div', { className: 'rs-hero-top' }, [badge, el('div', { className: 'rs-hero-text' }, [word, title, status, chipRow]), el('div', { className: 'sc-actions' }, actions)]),
    bar,
  ]);
  let shown = '';
  return {
    box,
    status,
    /** level: pass, warn, fail or none. progress: 0 to 1 while running, else null. */
    set({ level, ico, sofar = false, word: w = '', note = '', title: text, status: line = '', broke = false, progress = null }) {
      box.className = `sc-card rs-hero ${level}${sofar ? ' sofar' : ''}`;
      const name = BADGE[level] || ico;
      if (shown !== name) badge.replaceChildren(icon((shown = name)));
      word.hidden = !w;
      word.replaceChildren(el('strong', { textContent: w }), note ? el('small', { textContent: note }) : '');
      title.textContent = text;
      status.textContent = line;
      status.hidden = !line;
      status.classList.toggle('lt-stopped', broke);
      bar.hidden = progress === null;
      fill.style.width = `${Math.min(100, 100 * (progress ?? 1))}%`;
    },
  };
}

/** One key figure: icon, number, what it is, and what it means in a few words. */
export const resultTile = ({ ico, value, label, note, level = '', title }) =>
  el('div', { className: `rs-tile ${level}`, title }, [icon(ico), el('div', {}, [el('strong', { textContent: value }), el('span', { textContent: label }), el('small', { textContent: note })])]);

const percent = (part) => `${Math.max(0, Math.min(100, 100 * part))}%`;

/** A bar, with a mark where the limit is. Both 0 to 1 of the track; only a picture of the number beside it. */
export function barTrack(part, limit = null) {
  const fill = el('i', { className: 'rs-bar-fill' });
  fill.style.width = percent(part);
  const mark = limit === null ? null : el('i', { className: 'rs-bar-limit' });
  if (mark) mark.style.left = percent(limit);
  return el('div', { className: 'rs-bar', ariaHidden: 'true' }, [fill, mark]);
}

/** Nothing to show, and why; with the check icon it is good news. */
export const emptyNote = (ico, text) => el('p', { className: `rs-empty${ico === 'check' ? ' pass' : ''}` }, iconText(ico, text));
