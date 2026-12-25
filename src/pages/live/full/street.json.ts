/**
 * /live/full/street.json — 街上每扇窗的那一句: { 歌曲 id: [[日文, 中文], …] }
 * 街快捲到的時候才抓 (LiveStreet.astro), 不寫在 /live/full/ 的 HTML 裡: 只看上半部的人不用下載 22 首歌詞和它們的字
 */
import type { APIRoute } from 'astro';
import { houses } from '../../../lib/liveStreet';

export const GET: APIRoute = () =>
  new Response(JSON.stringify(Object.fromEntries(houses().map(({ song }) => [song.id, song.lines.map(l => [l.ja, l.zh])]))),
    { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
