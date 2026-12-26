/**
 * 今日の一曲輪得到的歌: 首頁牆上的畫、N247i 的待受和ワンセグ用同一份 (順序照歌曲 id, 每天換一首)。
 * 完整 Live 的歌, 加上留席裡已經可以播的歌; 湊齊的歌自己換成連到完整 Live。
 */
import type { FLSong } from './fullLive';
import { hallRows, PARTIAL_NAME } from './liveHall';

/** page = 播放頁, kind = 那一頁叫什麼 */
export interface TodaySong { song: FLSong; page: string; kind: string }

export function todaySongs(): TodaySong[] {
  const { full, partial } = hallRows();
  return [...full, ...partial].filter(r => r.playable)
    .map(r => ({ song: r.song, page: r.href, kind: r.complete ? '完整 Live' : PARTIAL_NAME }))
    .sort((a, b) => a.song.id.localeCompare(b.song.id));
}
