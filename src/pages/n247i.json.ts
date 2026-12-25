/**
 * /n247i.json — 像素ガラケー N247i 要用的資料 (public/js/n247i.js 打開手機時才抓)
 *   songs     能完整播的歌 (今日の一曲每天輪一首): 歌名 / 專輯 / 小封面 (手機 80px、房間的海報 132px) / 歌詞
 *   upcoming  接下來的場次 (待受顯示離下一場幾天, 新着メール也會提; 房間的月曆圈的也是這一份)。跟 /live/ 的「下一場」同一份清單
 */
import { getCollection } from 'astro:content';
import data from '../data/full_live.json';
import { summary, type FLSong } from '../lib/fullLive';
import { coverAt } from '../lib/covers';
import { showsFrom, jstToday } from '../lib/nextShow';

export async function GET() {
  const meta = Object.fromEntries((await getCollection('translations')).map(t => [t.id, t.data]));
  const songs = (data.songs as FLSong[])
    .filter(s => summary(s).complete)
    .map(s => ({
      id: s.id, title: s.title, album: meta[s.id]?.album ?? '',
      cover: coverAt(meta[s.id]?.coverImage, 80) ?? null,
      poster: coverAt(meta[s.id]?.coverImage, 132) ?? null,
      lines: s.lines.filter(l => l.ja),
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
  // 手機的畫面是日文的: 地名用日文的寫法
  const events = showsFrom(jstToday()).map(({ date, name, venue }) => ({ date, name, venue: venue.replaceAll('台灣', '台湾') }));
  return new Response(JSON.stringify({ songs, upcoming: events }), { headers: { 'Content-Type': 'application/json; charset=utf-8' } });
}
