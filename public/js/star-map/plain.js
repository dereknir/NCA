/* plain.js — 畫不出星空的電腦 (沒有 WebGL2): 改成一份依歌排的歌詞, 能搜尋、能點到歌詞頁。 */

/** @param {HTMLElement} main @param {{ songs: any[], lines: any[] }} data @param {(song: any) => string} href @param {typeof import('./find.js').makeIndex} makeIndex */
export function makePlain(main, data, href, makeIndex) {
  const box = document.createElement('div'), input = document.createElement('input'), none = document.createElement('p'), search = makeIndex(data), rows = [];
  box.className = 'st-plain sh-wrap';
  Object.assign(input, { type: 'search', placeholder: '搜尋歌詞' }); input.setAttribute('aria-label', '搜尋歌詞，日文或中文');
  Object.assign(none, { textContent: '沒有符合的句子', hidden: true }); none.setAttribute('role', 'status');
  box.append(input, none);
  for (const s of data.songs) {
    const part = document.createElement('section'), h = document.createElement('h2'), a = Object.assign(document.createElement('a'), { href: href(s), textContent: s.title }), list = document.createElement('ul');
    a.lang = 'ja'; h.append(a); part.append(h, list);
    for (const i of s.ids) {
      const li = document.createElement('li'), ja = document.createElement('b'), zh = document.createElement('span'), l = data.lines[i];
      li.id = l.key; ja.lang = 'ja'; ja.textContent = l.ja; zh.textContent = l.zh; li.append(ja, zh); list.append(li); rows[i] = li;
    }
    box.append(part);
  }
  input.addEventListener('input', () => {
    const hits = search(input.value), show = hits && new Set([...hits.lines, ...hits.songs.flatMap(s => s.ids)]);
    rows.forEach((e, i) => { e.hidden = !!show && !show.has(i); });
    box.querySelectorAll('section').forEach((e, k) => { e.hidden = data.songs[k].ids.every(i => rows[i].hidden); });
    none.hidden = !show || show.size > 0;
  });
  main.querySelector('#stage').replaceWith(box);
  if (location.hash) document.getElementById(location.hash.slice(1))?.scrollIntoView({ block: 'center' });
}
