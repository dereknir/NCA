/**
 * /site-index.json — 頁首選單 + 指令列的資料
 * 靜態頁 (public/ 底下的歌詞宇宙、索引、星圖、ガチャ、live/*) 沒有 Astro layout,
 * 頁首要從這裡拿選單; 指令列搜尋歌名也查這份。
 */
import { getCollection } from 'astro:content';
import { NAV_GROUPS, PLANETS, UNIVERSE } from '../config';
import { planetIcon } from '../lib/planetIcon';

export async function GET() {
  const songs = (await getCollection('translations'))
    .map(t => ({
      id: t.id,
      title: t.data.title,
      album: t.data.album ?? '單曲',
      track: t.data.trackNumber ?? 0,
      year: t.data.albumYear ?? 0,
      artist: t.data.artist,
      cover: t.data.coverImage ?? null,
      instrumental: t.data.instrumental === true,
    }))
    .sort((a, b) => b.year - a.year || a.album.localeCompare(b.album) || a.track - b.track);

  // icon = 選單右邊的小行星
  const planets = Object.fromEntries(Object.entries(PLANETS).map(([id, p]) => [id, { ...p, icon: planetIcon(id, p) }]));
  return new Response(JSON.stringify({ universe: UNIVERSE, groups: NAV_GROUPS, planets, songs }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
