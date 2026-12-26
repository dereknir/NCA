/**
 * /live/full/words.json、/live/partial/words.json — 清單頁指到座位浮出的歌詞 (src/lib/hallList.ts), 滑到觀眾席才抓。
 * { 歌曲 id: [[日文, 中文, 坐著的那幾句播的是哪一種影片], …] }, 一句一個座位; 可以折行的地方先標好記號 (src/lib/phrase.ts)
 */
import type { APIRoute } from 'astro';
import { hallRows, type HallRow } from '../../../lib/liveHall';
import { phrase } from '../../../lib/phrase';

export const getStaticPaths = () => (['full', 'partial'] as const).map(side => ({ params: { side }, props: { rows: hallRows()[side] } }));

export const GET: APIRoute<{ rows: HallRow[] }> = ({ props }) => {
  const words = Object.fromEntries(props.rows.map(r => [r.song.id, r.song.lines.map((l, i) => {
    const line = [phrase(l.ja, 'ja'), phrase(l.zh.replaceAll('⋯', '…'), 'zh')], kind = r.kinds[i];      // 像素字沒有 ⋯
    return kind ? [...line, kind] : line;
  })]));
  return new Response(JSON.stringify(words), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
};
