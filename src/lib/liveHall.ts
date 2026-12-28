/**
 * 音樂廳的座位表: 一首歌一排, 一句歌詞一個座位。清單頁、播放頁、首頁的今日の一曲、手機都從這裡拿歌。
 *
 * 分兩邊: 完整 Live (summary().complete) 和留席 (還湊不齊的歌, 見 partialLive.ts), 一首歌只會在其中一邊。
 * 座位照實際會播的排法 (planOf) 當場算: 多審一支短片, 空椅就變少; 湊齊的歌自己搬到完整 Live, 不用另外改。
 */
import full from '../data/full_live.json' with { type: 'json' };
import partial from '../data/partial_live.json' with { type: 'json' };
import { summary, type FLSong } from './fullLive.ts';
import { liveLines, partialSongs, partialSummary, planOf, playable, type PLExtra, type PLSong } from './partialLive.ts';

/** 還湊不齊的那一邊的名字 (只寫在這裡) */
export const PARTIAL_NAME = '留席';
/** 還差多少 (清單、播放頁、讀螢幕的名稱都用這一句) */
export const needText = (n: number) => `差 ${n} 則短片`;

/** 一句歌詞一個座位: live 有現場 (站著) / other 有官方影片但不是現場, 只在完整 Live 出現 (坐著) /
 *  none 沒有現場 (空椅): 留席的歌由錄音室版唱; 完整 Live 只有確認沒人拍到、直接跳過的句子才會是 */
export type Seat = 'live' | 'other' | 'none';

export interface HallRow<S extends FLSong = FLSong> {
  song: S;
  complete: boolean;
  seats: Seat[];                                           // 跟 song.lines 一樣長
  kinds: (string | undefined)[];                           // 坐著的那幾句播的是哪一種影片 (MV、錄音室版…), 其他句沒有; 跟 seats 一樣長
  playable: boolean;
  href: string;                                            // 能播的連到播放頁, 其他連到歌詞頁
  need: number;                                            // 估計還差幾則短片, 空椅才會坐滿 (沒有空椅 = 0)
  segs: number;                                            // 有唱歌的段落 (補的前奏 / 間奏 / 尾奏不算)
  duration: number;                                        // 秒。還不能播的歌, 段數和長度都只是照現有短片估的
  label: string;                                           // 讀螢幕用
}

function completeRow(song: FLSong): HallRow {
  const n = song.lines.length, sum = summary(song), seats = new Array<Seat>(n).fill('none'), kinds = new Array<string | undefined>(n).fill(undefined);
  for (const g of planOf(song)) {
    if (g.gap) continue;
    seats.fill(g.live ? 'live' : 'other', g.from, g.to + 1);
    if (!g.live) kinds.fill(g.kind, g.from, g.to + 1);
  }
  const live = seats.filter(s => s === 'live').length, shot = seats.filter(s => s !== 'none').length;
  return { song, complete: true, seats, kinds, playable: true, href: `/live/full/${song.id}/`, need: 0, segs: sum.segs, duration: sum.duration,
    label: `${song.title}，` + (live === n ? `${n} 句都有現場` : `${shot === n ? `${n} 句都有影片` : `${n} 句裡 ${shot} 句有影片`}，${live} 句是現場`) };
}

function partialRow(song: PLSong): HallRow<PLSong> {
  const seats = liveLines(song).map((v): Seat => v ? 'live' : 'none'), sum = partialSummary(song), play = playable(song);
  return { song, complete: false, seats, kinds: seats.map(() => undefined), playable: play, href: play ? `/live/partial/${song.id}/` : `/translations/${song.id}/`,
    need: song.need, segs: planOf(song).filter(g => !g.gap && g.to >= g.from).length, duration: sum.duration,
    label: [song.title, `${sum.lines} 句裡 ${sum.live} 句有現場`, song.need && needText(song.need)].filter(Boolean).join('，') };
}

/** 句數由少到多 (一排比一排寬, 像扇形), 一樣多照 id */
const byLines = (a: HallRow, b: HallRow) => a.seats.length - b.seats.length || (a.song.id < b.song.id ? -1 : 1);

/** 兩邊的歌, 照頁面上的順序 (byLines)。留席裡一句現場都沒有的不列 */
export function hallRows(songs = full.songs as unknown as FLSong[], extra = partial.songs as unknown as Record<string, PLExtra>):
  { full: HallRow[]; partial: HallRow<PLSong>[] } {
  return {
    full: songs.filter(s => summary(s).complete).map(completeRow).sort(byLines),
    partial: partialSongs(songs, extra).map(partialRow).filter(r => r.seats.includes('live')).sort(byLines),
  };
}
