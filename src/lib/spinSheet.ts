/** 會轉的圖排成幾欄幾列: 往右走完一列再換下一列, 最後一格接回第一格。一格的寬高寫在元素的 --w --h。
 * 整條只有一個時鐘: 分成往右、往下兩條動畫的話, 換列的那一瞬間會先換一邊, 閃一下
 * @param name @keyframes 的名字 */
export function spinFrames(name: string, [cols, rows]: number[]) {
  const at = (x: number, y: number) => `background-position:${x ? `calc(var(--w)*-${x})` : 0} ${y ? `calc(var(--h)*-${y})` : 0}`;
  const pc = (n: number) => `${+n.toFixed(4)}%`;
  return `@keyframes ${name}{${Array.from({ length: rows }, (_, r) => `${pc(100 * r / rows)}{${at(0, r)};animation-timing-function:steps(${cols},jump-none)}`
    + `${pc(100 * (r + 1) / rows - (r < rows - 1 ? .0001 : 0))}{${at(cols - 1, r)}}`).join('')}}`;
}
