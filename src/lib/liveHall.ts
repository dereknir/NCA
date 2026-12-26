/**
 * 音樂廳的座位表: 一首歌一排, 一句歌詞一個座位。清單頁、播放頁、首頁的今日の一曲、手機都從這裡拿歌。
 *
 * 分兩區: 完整 Live (summary().complete) 和留席 (還湊不齊的歌, 見 partialLive.ts), 一首歌只會在其中一區。
 * 座位照實際會播的排法 (planOf) 當場算: 多審一支短片, 空椅就變少; 湊齊的歌自己搬到完整 Live, 不用另外改。
 */
import full from '../data/full_live.json' with { type: 'json' };
import partial from '../data/partial_live.json' with { type: 'json' };
import { summary, type FLSong } from './fullLive.ts';
import { liveLines, partialSongs, partialSummary, planOf, playable, type PLExtra, type PLSong } from './partialLive.ts';

/** 這一區的名字 (只寫在這裡) */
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
  playable: boolean;
  href: string;                                            // 能播的連到播放頁, 其他連到歌詞頁
  need: number;                                            // 估計還差幾則短片 (完整 Live = 0)
  segs: number;                                            // 有唱歌的段落 (補的前奏 / 間奏 / 尾奏不算)
  duration: number;                                        // 秒。還不能播的歌, 段數和長度都只是照現有短片估的
  empty: { from: number; to: number; text: string }[];     // 連在一起的空椅; text = 寫在下面的那一句
  label: string;                                           // 讀螢幕用
}

/** 空椅寫的是那一段的第一句; 這幾首改寫同一段裡的另一句 (那一句補到短片之後就照一般的規則) */
const EMPTY_LINE: Record<string, string> = {
  'nishina-glory': '素知らぬ顔して花は揺れ',               // 第一句單獨截出來, 意思會被看偏
};

function emptySeats(song: FLSong, seats: Seat[]): HallRow['empty'] {
  const out: HallRow['empty'] = [];
  for (let from = seats.indexOf('none'); from >= 0;) {
    let to = from;
    while (seats[to + 1] === 'none') to++;
    const other = song.lines.findIndex((l, i) => i >= from && i <= to && l.ja === EMPTY_LINE[song.id]);
    const at = other < 0 ? from : other;
    out.push({ from, to, text: song.lines[at].ja + (at < to ? '…' : '') });
    from = seats.indexOf('none', to + 1);
  }
  return out;
}

function completeRow(song: FLSong): HallRow {
  const n = song.lines.length, sum = summary(song), seats = new Array<Seat>(n).fill('none');
  for (const g of planOf(song)) if (!g.gap) seats.fill(g.live ? 'live' : 'other', g.from, g.to + 1);
  const live = seats.filter(s => s === 'live').length, shot = seats.filter(s => s !== 'none').length;
  return { song, complete: true, seats, playable: true, href: `/live/full/${song.id}/`, need: 0, segs: sum.segs, duration: sum.duration,
    empty: emptySeats(song, seats),
    label: `${song.title}，` + (live === n ? `${n} 句都有現場` : `${shot === n ? `${n} 句都有影片` : `${n} 句裡 ${shot} 句有影片`}，${live} 句是現場`) };
}

function partialRow(song: PLSong): HallRow<PLSong> {
  const seats = liveLines(song).map((v): Seat => v ? 'live' : 'none'), sum = partialSummary(song), play = playable(song);
  return { song, complete: false, seats, playable: play, href: play ? `/live/partial/${song.id}/` : `/translations/${song.id}/`, need: song.need,
    segs: planOf(song).filter(g => !g.gap && g.to >= g.from).length, duration: sum.duration, empty: emptySeats(song, seats),
    label: `${song.title}，${sum.lines} 句裡 ${sum.live} 句有現場，${needText(song.need)}` };
}

/** 兩區的歌, 照頁面上的順序: 完整 Live 是現場短片多的在前; 留席是差得少的在前, 一樣多就看有現場的比例 (一句現場都沒有的不列) */
export function hallRows(songs = full.songs as unknown as FLSong[], extra = partial.songs as unknown as Record<string, PLExtra>):
  { full: HallRow[]; partial: HallRow<PLSong>[] } {
  const ratio = (r: HallRow) => r.seats.filter(s => s === 'live').length / r.seats.length;
  return {
    full: songs.filter(s => summary(s).complete).map(song => ({ row: completeRow(song), n: summary(song).liveShorts }))
      .sort((a, b) => b.n - a.n).map(x => x.row),
    partial: partialSongs(songs, extra).map(partialRow).filter(r => ratio(r) > 0).sort((a, b) => a.need - b.need || ratio(b) - ratio(a)),
  };
}
