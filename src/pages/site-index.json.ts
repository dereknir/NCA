/**
 * /site-index.json — 指令列、快捷鍵說明的資料: 每一頁的名字和鍵、行星的顏色、每一首歌
 */
import { getCollection } from 'astro:content';
import { NAV_GROUPS, PLANETS, UNIVERSE } from '../config';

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

  return new Response(JSON.stringify({ universe: UNIVERSE, groups: NAV_GROUPS, planets: PLANETS, songs }), {
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}
