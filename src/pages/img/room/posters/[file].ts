/**
 * /img/room/posters/<封面檔名>-{d,n}.webp — 牆上的畫裡還沒畫的那幾張, 建站時先打底 (見 src/lib/roomPoster.ts)。
 * 畫好的直接放在 public/img/room/posters/, 不經過這裡; 全部都畫好的時候這一頁不產生任何檔案。
 */
import path from 'node:path';
import { getCollection } from 'astro:content';
import data from '../../../../data/full_live.json';
import { summary, type FLSong } from '../../../../lib/fullLive';
import { posterAt, posterBase, isPainted } from '../../../../lib/roomPoster';

export async function getStaticPaths() {
  const meta = Object.fromEntries((await getCollection('translations')).map(t => [t.id, t.data]));
  const covers = new Set((data.songs as FLSong[]).filter(s => summary(s).complete).map(s => meta[s.id]?.coverImage).filter(c => !!c && !isPainted(c)) as string[]);
  return [...covers].flatMap(cover => (['d', 'n'] as const).map(t => ({
    params: { file: `${path.basename(posterAt(cover)!)}-${t}.webp` }, props: { cover, t },
  })));
}

const made = new Map<string, ReturnType<typeof posterBase>>();   // 白天、夜裡一起算, 不要算兩次
export async function GET({ props }: { props: { cover: string; t: 'd' | 'n' } }) {
  if (!made.has(props.cover)) made.set(props.cover, posterBase(path.join(process.cwd(), 'public', props.cover)));
  return new Response(new Uint8Array((await made.get(props.cover)!)[props.t]), { headers: { 'Content-Type': 'image/webp' } });
}
