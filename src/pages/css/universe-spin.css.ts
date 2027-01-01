/**
 * /css/universe-spin.css — 宇宙選單的行星怎麼自轉: 每一條 /img/universe/spin-*.webp 一段 @keyframes, 幾欄幾列寫在 universe.json。
 * 選單打開、停好以後才跟那些圖一起抓 (/js/universe.js)
 */
import universe from '../../data/universe.json';
import { spinFrames } from '../../lib/spinSheet';

export function GET() {
  return new Response(Object.entries(universe.art.grid).map(([name, grid]) => spinFrames(`uv-spin-${name}`, grid)).join('\n') + '\n', {
    headers: { 'Content-Type': 'text/css; charset=utf-8' },
  });
}
