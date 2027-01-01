/* find.js — 搜尋: 打字的時候符合的星亮起來、其他暗下去; 選一句就湊近看, 選歌名就聚成那首歌的小物。 */
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) { e.textContent = text; e.lang = 'ja'; } return e; };
const fold = s => s.normalize('NFKC').toLowerCase();
const MOST = 40;

/** 句子和歌名裡找得到這幾個字的 @param {{ songs: any[], lines: any[] }} data */
export function makeIndex({ songs, lines }) {
  const text = lines.map(l => fold(`${l.ja}\n${l.zh}`)), titles = songs.map(s => fold(s.title));
  return q => { q = fold(q.trim()); return q ? { songs: songs.filter((_, k) => titles[k].includes(q)), lines: lines.flatMap((_, i) => text[i].includes(q) ? [i] : []) } : null; };
}

/** @param {HTMLElement} box @param {{ songs: any[], lines: any[] }} data @param {{ show(set: Set<number> | null): void, open(): void, line(i: number): void, song(k: number): void }} on */
export function makeFind(box, data, on) {
  const [button, input, list, none] = ['button', 'input', 'ul', 'p'].map(q => box.querySelector(q)), search = makeIndex(data);
  let options = [], at = -1;
  const active = () => button.getAttribute('aria-expanded') === 'true';
  function choose(i) {
    options[at]?.el.setAttribute('aria-selected', 'false'); at = i;
    const o = options[i];
    o?.el.setAttribute('aria-selected', 'true'); o?.el.scrollIntoView({ block: 'nearest' });
    if (o) input.setAttribute('aria-activedescendant', o.el.id); else input.removeAttribute('aria-activedescendant');
  }
  function look() {
    const hits = search(input.value);
    options = []; at = -1; list.replaceChildren(); input.removeAttribute('aria-activedescendant');
    const add = (e, run) => { e.id = `find-${options.length}`; e.setAttribute('role', 'option'); e.setAttribute('aria-selected', 'false'); e.addEventListener('click', run); list.append(e); options.push({ el: e, run }); };
    for (const s of hits?.songs ?? []) add(el('li', 'song', s.title), () => { close(); on.song(s.k); });
    for (const i of hits?.lines.slice(0, MOST) ?? []) {
      const l = data.lines[i], e = el('li');
      e.append(el('b', '', l.ja), el('span', '', data.songs[l.song].title)); add(e, () => { close(); on.line(i); });
    }
    const found = options.length > 0;
    list.hidden = !found; none.hidden = !hits || found; input.setAttribute('aria-expanded', String(found));
    on.show(hits ? new Set([...hits.lines, ...hits.songs.flatMap(s => s.ids)]) : null);
  }
  function open() {
    button.setAttribute('aria-expanded', 'true'); input.hidden = false; box.classList.add('on'); input.focus(); on.open();
    if (input.value) { input.select(); look(); }   // 直接打字就是找新的
  }
  function close(back) {
    if (!active()) return false;
    button.setAttribute('aria-expanded', 'false'); input.hidden = list.hidden = none.hidden = true; box.classList.remove('on'); input.setAttribute('aria-expanded', 'false'); on.show(null);
    if (back) button.focus();
    return true;
  }
  button.addEventListener('click', () => active() ? close(true) : open());
  input.addEventListener('input', look);
  input.addEventListener('keydown', e => {
    if (e.isComposing) return;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); if (options.length) choose((at + (e.key === 'ArrowDown' ? 1 : at < 0 ? 0 : -1) + options.length) % options.length); }
    else if (e.key === 'Enter') { e.preventDefault(); options[Math.max(at, 0)]?.run(); }
    else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(true); }
  });
  return { close, get active() { return active(); } };
}
