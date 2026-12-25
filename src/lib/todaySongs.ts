/**
 * 今日の一曲輪得到的歌: 首頁牆上的畫、N247i 的待受和ワンセグ用同一份 (順序照歌曲 id, 每天換一首)。
 * 完整 Live 的歌, 加上未完 Live 裡已經可以播的歌; 湊齊的歌自己換成連到完整 Live。
 */
import full from '../data/full_live.json';
import { summary, type FLSong } from './fullLive';
import { houses, PARTIAL_NAME } from './liveStreet';

/** page = 播放頁, kind = 那一頁叫什麼 */
export interface TodaySong { song: FLSong; page: string; kind: string }

export const todaySongs = (): TodaySong[] => [
  ...(full.songs as unknown as FLSong[]).filter(s => summary(s).complete).map(song => ({ song, page: `/live/full/${song.id}/`, kind: '完整 Live' })),
  ...houses().filter(h => h.playable).map(h => ({ song: h.song, page: h.href, kind: PARTIAL_NAME })),
].sort((a, b) => a.song.id.localeCompare(b.song.id));
