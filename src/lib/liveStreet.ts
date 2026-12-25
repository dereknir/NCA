/**
 * 還湊不成完整 Live 的歌: 一首歌一棟公寓, 一句歌詞一扇窗, 有現場的亮燈 (/live/full/ 下半部、/live/partial/<id>/)
 *
 * 公寓的圖在 public/img/street/ (每棟三張: 窗全暗、窗全亮、窗裡的冷光), 每扇窗的位置在 src/data/street.json。
 * 哪幾扇亮、差幾則、能不能播都由 partialLive.ts 算: 多審一支短片, 窗就多亮; 湊齊的歌自動搬到上面的完整 Live, 這裡就沒有那一棟。
 */
import layout from '../data/street.json';
import full from '../data/full_live.json';
import extra from '../data/partial_live.json';
import type { FLSong } from './fullLive';
import { liveLines, partialSongs, playable, type PLExtra, type PLSong } from './partialLive';

/** 這一區的名字 (只寫在這裡) */
export const PARTIAL_NAME = '未完 Live';

export type Block = { w: number; h: number; cells: [number, number, number, number][] };
export const BLOCKS = layout as unknown as Record<string, Block>;

export interface House { song: PLSong; live: boolean[]; lit: number; playable: boolean; href: string; label: string }

/** 街上的公寓: 差得少的排前面, 一樣多就看現場的比例。能播的連到播放頁, 其他連到歌詞頁 */
export function houses(): House[] {
  return partialSongs(full.songs as unknown as FLSong[], extra.songs as unknown as Record<string, PLExtra>).map(song => {
    const live = liveLines(song), lit = live.filter(Boolean).length, play = playable(song);
    return { song, live, lit, playable: play, href: play ? `/live/partial/${song.id}/` : `/translations/${song.id}/`,
      label: `${song.title}，${live.length} 句裡 ${lit} 句有現場，差 ${song.need} 則` };
  }).filter(h => h.lit > 0 && BLOCKS[h.song.id]?.cells.length === h.live.length)
    .sort((a, b) => a.song.need - b.song.need || b.lit / b.live.length - a.lit / a.live.length);
}

/** 亮著的窗在圖上的範圍 (clip-path 用) */
export const litPath = (cells: Block['cells'], live: boolean[]) =>
  cells.map(([x, y, w, h], i) => live[i] ? `M${x} ${y}h${w}v${h}h${-w}z` : '').join('');
