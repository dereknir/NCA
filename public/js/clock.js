/* clock.js — 鬧鐘上的數字: 黑底綠字, 跟著現在的時間走
   50×16 格, 只畫字 (黑色的面板在圖上)。七段數字 6×10, 跟收音機的 247 同一套: 外緣亮一格, 沒亮的段看得到一點點。
   房間書櫃上的鬧鐘由 room.js 呼叫 (它要跟著房間換大小); 帶到年表頁的那個 (canvas.gd-digits) 這裡自己畫、每秒走一次 */
(() => {
  const SEG = [[1, 0, 4, 2], [4, 1, 2, 4], [4, 5, 2, 4], [1, 8, 4, 2], [0, 5, 2, 4], [0, 1, 2, 4], [1, 4, 4, 2]];   // a b c d e f g: x y 寬 高
  const DIG = [63, 6, 91, 79, 102, 109, 125, 7, 127, 111];   // 第幾位是 1 就是第幾段亮

  /** 把現在的時間畫上去; cx 是一格一個單位的 2D context, 已經清空 */
  function paint(cx, d = new Date()) {
    const hh = String(d.getHours()).padStart(2, '0'), mm = String(d.getMinutes()).padStart(2, '0');
    const [col, rim, off] = mm === '47' && (hh === '02' || hh === '14') ? ['#d9507a', '#f07a9c', '#21101d'] : ['#5fc797', '#8ef0c0', '#0e1c1c'];   // にしな = 2:47
    const box = (c, x, y, w, h) => { cx.fillStyle = c; cx.fillRect(x, y, w, h); };
    [...hh, ':', ...mm].forEach((ch, i) => {
      const x0 = 8 + i * 8 - (i > 2 ? 4 : 0), y0 = 3;
      if (ch === ':') { if (d.getSeconds() % 2 === 0) { box(rim, x0, y0 + 2, 2, 2); box(rim, x0, y0 + 6, 2, 2); } return; }
      for (const lit of [0, 1]) SEG.forEach(([x, y, w, h], n) => {
        if ((DIG[ch] >> n & 1) !== lit) return;
        box(lit ? col : off, x0 + x, y0 + y, w, h);
        if (!lit) return;
        if (x !== 1) box(rim, x0 + (x ? 5 : 0), y0 + y, 1, h); else if (y !== 4) box(rim, x0 + x, y0 + (y ? 9 : 0), w, 1);
      });
    });
  }
  window.paintClock = paint;

  const own = document.querySelector('canvas.gd-digits');
  if (!own) return;
  const cx = own.getContext('2d'), tick = () => { cx.clearRect(0, 0, own.width, own.height); paint(cx); };
  tick(); setInterval(tick, 1000);
})();
