/**
 * 清單頁浮出的那一句, 放不下一行的時候怎麼折。可以折的地方只有空格和 phrase.ts 標的記號 (U+200B)。
 * 自己折, 不交給瀏覽器: 同一條 CSS (word-break: keep-all), Safari 會折在括號和 ' 的後面, Firefox 會折在「々」的後面。
 * 行數最少; 同樣行數裡最長的那一行最短, 差不多的時候挑順的地方: 換氣的空格、標點後面最好, 英文句子中間、括號裡面盡量不要。
 * 播放頁的歌詞是另一套 (lineBreaks.ts): 那邊只有幾種固定的寬度, 建站時挑好位置交給瀏覽器排; 這裡的寬度跟著視窗, 要當場算。
 * 兩套可以折的位置不一樣, 換成對方的, 同一句會折在別的地方。
 */
export const BREAK = '\u200b';
const latin = (c = '') => /[\x21-\x7e]/.test(c);

/** 在 a 和 b 中間折有多不順 (單位: 幾個字寬)。open = 是不是在括號裡面 */
function cost(a: string, b: string, open: boolean): number {
  const last = a.trimEnd().at(-1) ?? '', more = open ? 3 : 0;
  if (/[這那]/.test(last) || /\d, ?$/.test(a) && /^\d/.test(b)) return more + 8;      // 「這 Crazy night」「1, 2, 3」不拆
  if (/[、。，！？!?,…」』）)]/.test(last)) return more;
  if (/[ァ-ヶー一-鿿]/.test(last) && /^(?:し[たてな]|する|さ[せれ])/.test(b)) return more + 5;      // 「ゲームオーバーした」盡量不拆
  if (a.endsWith(' ')) return more + (!latin(last) ? 0 : latin(b[0]) ? 4 : /^[のにはがをとも]/.test(b) ? 8 : 0);      // 英文後面接助詞 (kiss に) 不拆
  return more + (last === 'の' ? 4.5 : 2);
}

/** text 折成幾行 (字和空格都留著, 只拿掉記號)。room = 一行多寬, width = 量一段字多寬, used = 第一行前面已經用掉多寬 */
export function wrap(text: string, room: number, width: (s: string) => number, used = 0): string[] {
  const bits = text.replaceAll(' ', ' ' + BREAK).split(BREAK), last = bits.length, em = width('字'), gap = width(' '), at = [0], bad = [0];
  bits.forEach((t, i) => {
    const s = bits.slice(0, i + 1).join(''), open = s.replace(/[^（(「『]/g, '').length > s.replace(/[^）)」』]/g, '').length;
    at.push(at[i] + width(t));
    bad.push(i + 1 < last ? em * cost(t, bits[i + 1], open) : 0);
  });
  const wide = (a: number, b: number) => at[b] - at[a] + (a ? 0 : used) - (bits[b - 1].endsWith(' ') ? gap : 0);
  /** 從第 a 段開始排 n 行: 最長的一行多寬、不順的地方加起來、從哪幾段折 */
  const best = (a: number, n: number): { long: number; sum: number; cuts: number[] } | null => {
    if (n === 1) return wide(a, last) > room ? null : { long: wide(a, last), sum: 0, cuts: [] };
    let top: ReturnType<typeof best> = null;
    for (let b = a + 1; b <= last - n + 1 && wide(a, b) <= room; b++) {
      const q = best(b, n - 1);
      if (!q) continue;
      const long = Math.max(q.long, wide(a, b)), sum = q.sum + bad[b];
      if (!top || long + sum < top.long + top.sum - .5) top = { long, sum, cuts: [b, ...q.cuts] };      // 差不到半格的當作一樣, 取前面的: 每個瀏覽器才會折在同一個地方
    }
    return top;
  };
  for (let n = 1; n <= last; n++) {
    const q = best(0, n);
    if (q) return [0, ...q.cuts].map((a, i) => bits.slice(a, q.cuts[i]).join(''));
  }
  return [bits.join('')];                                  // 有一段自己就放不下: 交給瀏覽器
}

let pen: CanvasRenderingContext2D | null = null;           // 一張看不見的畫布, 只用來量字多寬
/** 把一句寫進 el, 放不下一行就折。像素字要站在整數格上, 不然會糊: 寬是單數的那一行補 1 px (.odd), 置中才不會落在半格 */
export function write(el: HTMLElement, text: string, room: number, used = 0) {
  const css = getComputedStyle(el), g = pen ??= document.createElement('canvas').getContext('2d')!;
  g.font = `${css.fontSize} ${css.fontFamily}`;
  const width = (t: string) => g.measureText(t).width;
  el.replaceChildren(...wrap(text, room, width, used).flatMap((t, i) => {
    const odd = Math.round(width(t.trimEnd()) + (i ? 0 : used)) % 2;
    return [...(i ? [document.createElement('br')] : []), odd ? Object.assign(document.createElement('span'), { className: 'odd', textContent: t }) : t];
  }));
}
