/* page-rail.js — 長頁面右邊的一排小橫線: 一條是一段, 大段長、小段短, 現在看到的那一段是金色。
 *
 * 滑到線上, 左邊打開一張清單: 停的那一段在中間 (標題和開頭兩行), 上下各三段; 沿著線移動清單跟著滾, 頁面不動。
 * 滑鼠可以移進清單, 用滾輪看全部; 點線或點清單都捲到那一段。段落 = 看得到的標題, 加上歌詞的每一段 (空行分開的)。
 * 照規則自己出現: 有滑鼠、比三個畫面高、至少四段、內容右邊還有空位 (滿版的頁沒有); 哪一項不合了就拿掉。
 * 第一次遇到夠高的頁由 site-shell.js 載進來 (wireRoll 的 measure), 之後頁面的高度、視窗變了自己重算。樣式在 site-shell.css 的 .pr。
 * 這一排對鍵盤和讀螢幕的軟體隱藏: 標題本來就跳得到, 歌曲頁另外有「目錄」(這一排在的時候, 走到它才出現)。
 */
(() => {
  const ROOM = 44, EDGE = 112, MIN = 8, MAX = 16;   // 這一排多寬; 離畫面上下多遠 (避開兩個角落); 線和線的距離
  const root = document.documentElement, mouse = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1160px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  let box = null, list, roll, bars = [], rows = [], marks = [], per = 1, step = 0, head = 0, tall = 0, on = -1, at = -1, held = -1, goal = 0, there = false, wait = 0;

  const find = main => [...main.querySelectorAll('h2, h3:not(.sh-label), .lyrics-line:first-child, :is(.lyrics-break, .lyrics-singer) + .lyrics-line')].filter(e => e.offsetHeight > 4 && !e.closest('dialog'));
  const big = e => e.matches('h2, .shelf-title') ? 'big' : '';
  const el = (tag, className = '', textContent = '') => Object.assign(document.createElement(tag), { className, textContent });
  const mark = (name, i) => {   // on: 現在讀到的; at: 滑鼠停的。線和清單一起標
    for (const e of box.querySelectorAll('.' + name)) e.classList.remove(name);
    for (const e of [bars[i / per | 0], rows[i]]) e?.classList.add(name);
  };

  function build() {
    const main = document.querySelector('main'), room = Math.max(0, innerHeight - 2 * EDGE), was = marks;
    marks = main && mouse.matches && root.scrollHeight > innerHeight * 3 && main.getBoundingClientRect().right <= root.clientWidth - ROOM ? find(main) : [];
    if (marks.length < 4) { box?.remove(); return; }
    // 圖載進來、頁面變高, 段落還是那幾段: 不重畫, 開著的清單才不會收掉
    if (box?.isConnected && tall === innerHeight && !was[marks.length] && marks.every((e, i) => e === was[i])) return see();
    if (!box?.isConnected) {   // 翻譯頁圈內換頁會換掉整個 body
      box = el('div', 'pr'); box.ariaHidden = 'true';
      box.onpointermove = aim;
      box.onpointerleave = () => box.classList.remove('open');
      box.onmousedown = e => e.preventDefault();   // 點清單以後, 空白鍵、方向鍵還是捲頁面
      box.onclick = e => { const i = rows.findIndex(r => r.contains(e.target)); go(i < 0 ? which(e) : i); };
      list = el('div', 'pr-list'); list.tabIndex = -1;   // 捲得動的框 Chrome 會讓 Tab 停上來
      list.append(roll = el('div'));
      document.body.append(box);
    }
    tall = innerHeight;
    per = Math.ceil(marks.length * MIN / room);   // 放不下: 相鄰的幾段併成一條, 清單照樣全部列
    bars = [];
    marks.forEach((e, i) => { (bars[i / per | 0] ??= el('i')).className ||= big(e); });
    step = Math.min(MAX, Math.floor(room / bars.length / 2) * 2);
    head = Math.round((innerHeight - step * bars.length) / 2);
    box.className = 'pr'; box.style.cssText = `top: ${head}px; --step: ${step}px`;
    box.replaceChildren(...bars, list);
    rows = []; on = held = -1;
    see();
  }

  // 現在看到哪一段: 開頭在畫面上半、最靠上的那一段; 都沒有就是剛捲過去的那一段。捲到底是最後一段
  function now() {
    if (scrollY + innerHeight > root.scrollHeight - 2) return marks.length - 1;
    const tops = marks.map(e => e.getBoundingClientRect().top), next = tops.findIndex(y => y >= 60);
    return next < 0 ? marks.length - 1 : tops[next] < innerHeight / 2 ? next : Math.max(0, next - 1);
  }
  function see(ended) {
    if (!box?.isConnected) return;
    if (!marks[0].isConnected) return build();   // 年表篩選的時候整張重畫
    // 剛點的那一段先亮著 (靠近頁尾的捲不到最上面), 到了以後又離開、或半路停下來才照位置算
    const near = Math.abs(scrollY - goal) < 4;
    there ||= near;
    if (!near && (there || ended)) held = -1;
    const k = held < 0 ? now() : held;
    if (k !== on) mark('on', on = k);
  }

  const font = e => getComputedStyle(e).fontFamily;
  // 那一段的開頭: 歌詞是前兩句中文, 年表是前兩件事, 條列是前兩項, 其他是標題底下的那段字
  function under(e) {
    let n = e.nextElementSibling ?? e.parentElement.nextElementSibling;
    if (e.matches('.lyrics-line')) return [e, n].map(x => x?.querySelector('.zh')).filter(Boolean);
    while (n && (!n.offsetHeight || n.matches('.rv, .lyr-modes, figure'))) n = n.nextElementSibling;   // 年度回顧的牌子、歌詞上面的按鈕和熱度不算
    const parts = n ? [...n.querySelectorAll('li, .zh, .t > a:first-child')] : [];
    return parts.length || !n ? parts.slice(0, 2) : [n];
  }
  function fill() {   // 每次打開重讀: 中文可以在頁面上直接改
    rows = marks.map(e => {
      const ja = e.querySelector('.ja'), r = el('div', big(e) || (ja ? 'ja' : ''));
      r.style.fontFamily = font(ja ?? e);   // 用頁面上同一種字: 每頁的字型小檔裡一定有這些字。內文是粉圓, 其他的預覽跟標題一樣用像素字
      r.append(el('p', '', (ja ?? e.firstChild).textContent), ...under(e).map(x => el('small', /^\W?READ/.test(font(x)) ? 'read' : '', x.innerText)));
      return r;
    });
    roll.replaceChildren(...rows);
    mark('on', on);
    at = -1;
  }

  const which = e => Math.min(marks.length - 1, (e.clientY - head) / step * per | 0);
  function aim(e) {
    if (e.pointerType === 'touch' || list.contains(e.target)) return;   // 手指沒有「停在上面」, 點了直接過去
    if (!marks[0].isConnected) return build();
    if (!box.matches('.open')) fill();
    box.classList.add('open');
    point(which(e));
  }
  function point(i) {
    const row = rows[i], from = at < 0 || still.matches ? 0 : Math.sign(i - at) * 28;
    mark('at', at = i);
    const z = rows[i + 3] ?? rows.at(-1), top = (rows[i - 3] ?? rows[0]).offsetTop, h = z.offsetTop + z.offsetHeight - top + 4;   // 4 是框
    // 停的那一段跟那條線一樣高; 靠近畫面上下的時候讓開角落
    const want = ((i / per | 0) + .5) * step - (row.offsetTop + row.offsetHeight / 2 - top) - 2;
    list.style.cssText = `height: ${h}px; top: ${Math.round(Math.max(60 - head, Math.min(innerHeight - head - 12 - h, want)))}px`;
    list.scrollTop = top;
    if (from) roll.animate({ translate: [`0 ${from}px`, '0 0'] }, 120);   // 從下一行的位置滾過來
  }
  function go(i) {
    // 沒有自己留距離的停在 120: 讓開角落和黏在它下面的那一條 (歌詞的聲波、年表的篩選)
    const y = marks[i].getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(marks[i]).scrollMarginTop) || 120);
    held = i; goal = Math.min(y, root.scrollHeight - innerHeight); there = false;
    scrollTo({ top: goal, behavior: still.matches ? 'instant' : 'smooth' });
    see();
  }

  addEventListener('scroll', () => see());
  addEventListener('scrollend', see);
  const later = () => { clearTimeout(wait); wait = setTimeout(build, 160); };
  addEventListener('resize', later);
  document.addEventListener('astro:page-load', later);
  new ResizeObserver(later).observe(root);   // 看 <html>: 換頁的時候 body 整個換掉, 它還在
  build();
})();
