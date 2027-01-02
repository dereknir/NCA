/* page-rail.js — 長頁面右邊的一排小橫線: 一條是一段, 現在看到的那一段比較亮、比較長。
 *
 * 停上去頁面不動, 左邊一張小卡寫那一段的開頭; 點了才捲過去。段落 = 看得到的標題, 加上歌詞的每一段 (空行分開的, 小卡多一行中文)。
 * 照規則自己出現: 有滑鼠、比三個畫面高、至少四段、內容右邊還有空位 (滿版的頁沒有); 哪一項不合了就拿掉。
 * 第一次遇到夠高的頁由 site-shell.js 載進來 (wireRoll 的 measure), 之後頁面的高度、視窗變了自己重算。樣式在 site-shell.css 的 .pr。
 * 標題本來就能用鍵盤和讀螢幕的軟體跳, 所以這一排對它們隱藏。
 */
(() => {
  const ROOM = 44, EDGE = 112, MIN = 8, MAX = 16;   // 這一排多寬; 離畫面上下多遠 (避開兩個角落); 線和線的距離
  const root = document.documentElement, mouse = matchMedia('(hover: hover) and (pointer: fine) and (min-width: 1160px)'), still = matchMedia('(prefers-reduced-motion: reduce)');
  let box = null, card, bars = [], marks = [], step = 0, on = -1, at = -1, held = -1, goal = 0, there = false, raf = 0, wait = 0;

  function find(main) {
    const all = [...main.querySelectorAll('h2, h3:not(.sh-label), .lyrics-section > :first-child, .lyrics-break')].map(e => {
      if (!/^H\d$/.test(e.tagName)) while (e && !e.matches('.lyrics-line')) e = e.nextElementSibling;
      return e;
    });
    return [...new Set(all)].filter(e => e?.offsetHeight > 4 && !e.closest('dialog'));
  }

  function build() {
    const main = document.querySelector('main'), room = Math.max(0, innerHeight - 2 * EDGE);
    marks = main && mouse.matches && root.scrollHeight > innerHeight * 3 && main.getBoundingClientRect().right <= root.clientWidth - ROOM ? find(main) : [];
    const per = Math.ceil(marks.length * MIN / room);   // 放不下: 相鄰的幾段併成一條
    if (per > 1) marks = marks.filter((_, i) => i % per === 0);
    if (marks.length < 4) { box?.remove(); return; }
    if (!box?.isConnected) {   // 翻譯頁圈內換頁會換掉整個 body
      box = document.createElement('div'); box.className = 'pr'; box.ariaHidden = 'true';
      box.addEventListener('pointermove', aim);
      box.addEventListener('pointerleave', () => point(-1));
      box.addEventListener('click', e => { aim(e); go(); if (e.pointerType === 'touch') point(-1); });   // 手指點完沒有「離開」, 小卡自己收
      card = document.createElement('div'); card.className = 'pr-card';
      document.body.append(box);
    }
    step = Math.min(MAX, Math.floor(room / marks.length / 2) * 2);
    bars = marks.map(() => document.createElement('i'));
    box.replaceChildren(...bars, card);
    box.style.cssText = `top: ${Math.round((innerHeight - step * marks.length) / 2)}px; --step: ${step}px`;
    on = at = held = -1;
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
    if (k !== on) { bars[on]?.classList.remove('on'); bars[on = k].classList.add('on'); }
  }

  const words = e => { const c = e.cloneNode(true); c.querySelectorAll('.h-anchor, small').forEach(x => x.remove()); return c.textContent.replace(/\s+/g, ' ').trim(); };
  function point(i) {
    if (i === at) return;
    bars[at]?.classList.remove('at'); at = i;
    if (i < 0) return;
    bars[i].classList.add('at');
    const mark = marks[i], ja = mark.querySelector(':scope > .ja'), head = ja || mark, p = document.createElement('p'), sub = document.createElement('small');
    p.textContent = words(head); p.lang = head.closest('[lang]').lang;
    p.style.fontFamily = getComputedStyle(head).fontFamily;   // 跟頁面上同一種字: 每頁的字型小檔裡一定有這些字
    if (ja) sub.textContent = words(mark.querySelector(':scope > .zh'));
    card.replaceChildren(p, sub);
    card.style.width = ''; card.style.width = `${Math.ceil(card.getBoundingClientRect().width)}px`;   // 湊成整數, 像素字才不會落在半格上
    card.style.top = `${Math.round((i + .5) * step - card.offsetHeight / 2)}px`;
  }
  function aim(e) {
    if (!marks[0].isConnected) build();
    point(Math.min(marks.length - 1, Math.max(0, Math.floor((e.clientY - box.getBoundingClientRect().top) / step))));
  }
  function go() {
    // 沒有自己留距離的停在 120: 讓開角落和黏在它下面的那一條 (歌詞的聲波、年表的篩選)
    const y = marks[at].getBoundingClientRect().top + scrollY - (parseFloat(getComputedStyle(marks[at]).scrollMarginTop) || 120);
    held = at; goal = Math.min(Math.max(0, y), root.scrollHeight - innerHeight); there = false;
    scrollTo({ top: goal, behavior: still.matches ? 'instant' : 'smooth' });
    see();
  }

  addEventListener('scroll', () => { raf ||= requestAnimationFrame(() => { raf = 0; see(); }); }, { passive: true });
  addEventListener('scrollend', () => see(true));
  const later = () => { clearTimeout(wait); wait = setTimeout(build, 160); };
  const size = new ResizeObserver(later), watch = () => { size.disconnect(); size.observe(document.body); };
  addEventListener('resize', later);
  document.addEventListener('astro:page-load', watch);
  watch();
  build();
})();
