/* scope.js — 望遠鏡裡的字: 中間那一句大字和翻譯, 旁邊意思近的小字, 虛線連到別首歌裡呼應的句子。
   字只放在圓裡面、不互相壓到, 也不壓到虛線; 放不下的不放。 */
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const put = (e, x, y) => { e.style.transform = `translate(${Math.round(x)}px,${Math.round(y)}px)`; };
const ja = (tag, cls, text) => { const e = el(tag, cls, text); e.lang = 'ja'; return e; };
/** 把相同的那幾個字標出來 */
function mark(e, text, word) {
  const i = word ? text.indexOf(word) : -1;
  if (i < 0) { e.textContent = text; return; }
  e.replaceChildren(text.slice(0, i), el('mark', '', word), text.slice(i + word.length));
}

/** @param {HTMLElement} box @param {any} sky @param {(i: number) => void} go 換到另一句 @param {(k: number) => void} gather 聚成那首歌 */
export function makeScope(box, sky, go, gather) {
  const { lines, songs, echo, X, Y, cam } = sky, main = box.querySelector('.st-main'), line = box.querySelector('.st-ja'), zh = box.querySelector('.st-zh'), title = box.querySelector('.st-song');
  const RAY = 46;   // 主星的直光往上幾格 (stars.webp 最大的那一種)
  let laid = -1, above = false, ties = [], beside = [];
  const rise = (cell = sky.cell) => Math.round(RAY * cell) + 4;   // 字放上面的時候讓到直光的上面
  title.addEventListener('click', () => gather(lines[laid].song));

  function hide() { laid = -1; ties = beside = []; sky.shown = []; box.classList.remove('on'); box.hidden = true; }

  function lay(i) {
    hide(); laid = i;
    const o = lines[i], x = X[i], y = Y[i], R = cam.radius, cx = cam.W / 2, cy = cam.H / 2, song = j => lines[j].song;
    box.querySelectorAll('.st-near, .st-echo').forEach(e => e.remove());
    // 呼應: 最多兩句, 兩首不同的歌
    const pairs = [];
    for (const e of echo[i]) if (pairs.length < 2 && !pairs.some(p => song(p.i) === song(e.i))) pairs.push({ ...e });
    mark(line, o.ja, pairs[0]?.mine); zh.textContent = o.zh; title.textContent = songs[o.song].title;
    box.hidden = false;
    const w0 = main.offsetWidth, h0 = main.offsetHeight, taken = [];
    for (const e of pairs) {
      const dx = X[e.i] - x, dy = Y[e.i] - y, l = Math.hypot(dx, dy) || 1;
      Object.assign(e, { ux: dx / l, uy: dy / l, far: l, inside: l < R * .72, dots: [] });
      for (let r = 22; r < Math.min(l, R * 1.02); r += 6) e.dots.push([x + e.ux * r, y + e.uy * r]);
    }
    // 主句放星的下面; 虛線多半往下的時候放上面
    const most = rise(Math.max(cam.cell, cam.fine));   // 跟不上的時候格子會放大, 位置先留著
    above = pairs.reduce((a, e) => a + e.uy, 0) > .25 && y - most - h0 > cy - R * .95;
    taken.push(above ? [x - w0 / 2 - 8, y - most - 4 - h0, x + w0 / 2 + 8, y - rise() + 2] : [x - w0 / 2 - 8, y + 18, x + w0 / 2 + 8, y + 26 + h0], [x - 22, y - 22, x + 22, y + 22]);
    const free = (a, b, w, h, r) => [[a, b], [a + w, b], [a, b + h], [a + w, b + h]].every(([p, q]) => Math.hypot(p - cx, q - cy) <= r && p >= 6 && p <= cam.W - 6)
      && taken.every(t => a > t[2] + 6 || a + w < t[0] - 6 || b > t[3] + 4 || b + h < t[1] - 4);
    const crossed = (a, b, w, h, list) => list.some(e => e.dots.some(([p, q]) => p > a - 5 && p < a + w + 5 && q > b - 3 && q < b + h + 3));

    // 呼應的句子: 靠著自己那條虛線的外側。兩句一樣大, 有一句放不下大字就都用小字
    const first = taken.length;
    for (const small of [0, 1]) {
      taken.length = first; ties.forEach(e => e.el.remove()); ties = [];
      let uneven = false;
      for (const e of pairs) {
        const b = ja('button', 'st-echo'), text = ja('b'), { ux, uy } = e, side = ux < 0 ? -1 : 1;
        b.type = 'button'; mark(text, lines[e.i].ja, e.theirs); b.append(text, ja('span', '', songs[song(e.i)].title)); b.addEventListener('click', () => go(e.i)); box.append(b);
        let spot = null, w = 0, h = 0;
        for (const [size, loose, inner] of [[0, 0, .44], [1, 0, .44], [2, 0, .44], [1, 0, .2], [2, 0, .2], [2, 1, .16]]) {
          if (size < small) continue;
          b.classList.toggle('sm', size > 0); b.classList.toggle('wrap', size > 1);
          w = b.offsetWidth; h = b.offsetHeight;
          const px = 10 + Math.min(90, Math.abs(ux) / Math.max(Math.abs(uy), .05) * h / 2), py = 8 + Math.min(90, Math.abs(uy) / Math.max(Math.abs(ux), .05) * w / 2);
          const around = [[px, -h / 2], [-w - px, -h / 2], [-w / 2, py], [-w / 2, -h - py], [12, 4], [-w - 12, 4], [12, -h - 4], [-w - 12, -h - 4]].sort((a, c) => side * (c[0] - a[0]));
          for (let r = e.inside ? e.far : R * .9; r > R * inner && !spot; r -= 7) {
            for (const [p, q] of around) { const a = ux * r + p, c = uy * r + q; if (free(x + a, y + c, w, h, R * .975) && !crossed(x + a, y + c, w, h, loose ? pairs.filter(o => o !== e) : pairs)) { spot = [a, c]; break; } }
            if (e.inside) break;
          }
          if (spot) break;
        }
        if (!spot) { b.remove(); uneven = true; continue; }
        if (b.classList.contains('sm')) uneven = true;
        taken.push([x + spot[0], y + spot[1], x + spot[0] + w, y + spot[1] + h]);
        // 虛線畫到字的前面為止
        let stop = Math.min(e.far - 8, e.inside ? 1e9 : R * 1.02);
        for (const [p, q] of e.dots) if (p > x + spot[0] - 5 && p < x + spot[0] + w + 5 && q > y + spot[1] - 4 && q < y + spot[1] + h + 4) { stop = Math.min(stop, Math.hypot(p - x, q - y) - 6); break; }
        ties.push({ ...e, el: b, spot, from: 22, to: stop });
      }
      if (!uneven) break;
    }

    // 旁邊: 意思近的就在旁邊
    const close = [], said = new Set([o.ja]);
    for (let j = 0; j < lines.length; j++) { const d = Math.hypot(X[j] - x, Y[j] - y); if (j !== i && d < R * .9 && !ties.some(e => e.i === j)) close.push([d, j]); }
    for (const [, j] of close.sort((a, b) => a[0] - b[0])) {
      if (beside.length >= (cam.W < 600 ? 4 : 7)) break;
      if (said.has(lines[j].ja)) continue;
      const b = ja('button', 'st-near', lines[j].ja);
      b.type = 'button'; b.addEventListener('click', () => go(j)); box.append(b);
      const w = b.offsetWidth, h = b.offsetHeight;
      const spot = [[11, -h / 2], [-w - 11, -h / 2], [11, -h + 2], [11, -2], [-w - 11, -h + 2], [-w - 11, -2], [-w / 2, 10], [-w / 2, -h - 10], [-w * .2, 10], [-w * .8, 10], [-w * .2, -h - 10], [-w * .8, -h - 10]]
        .find(([p, q]) => free(X[j] + p, Y[j] + q, w, h, R * .96) && !crossed(X[j] + p, Y[j] + q, w, h, pairs));
      if (!spot) { b.remove(); continue; }
      said.add(lines[j].ja); taken.push([X[j] + spot[0], Y[j] + spot[1], X[j] + spot[0] + w, Y[j] + spot[1] + h]); beside.push({ j, el: b, spot });
    }
    sky.shown = ties; follow();
    requestAnimationFrame(() => { if (laid === i) box.classList.add('on'); });
  }
  /** 字跟著星走 */
  function follow() {
    if (laid < 0) return;
    const x = X[laid], y = Y[laid];
    put(main, x - main.offsetWidth / 2, above ? y - rise() - main.offsetHeight : y + 24);
    for (const e of ties) put(e.el, x + e.spot[0], y + e.spot[1]);
    for (const { j, el, spot } of beside) put(el, X[j] + spot[0], Y[j] + spot[1]);
  }
  /** 中間那一句佔的地方, 後面的星和雲氣要暗一點: [中心 x、y, 半寬, 半高] */
  const room = () => { if (laid < 0) return; const h = main.offsetHeight / 2; return [X[laid], Y[laid] + (above ? -rise() - h : 24 + h), main.offsetWidth / 2 + 6, h + 2]; };
  return { lay, hide, follow, get laid() { return laid; }, room };
}
