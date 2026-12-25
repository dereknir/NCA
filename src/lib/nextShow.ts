/**
 * 接下來的場次: 售票資料 (live/upcoming.json, e+ 每日抓) + 官方公告的出演 + 巡演各站, 合成一份照日期排。
 *
 * - 只公告日期範圍的 (「2027.2.20–21（擇一）」): 照範圍的第一天排。連日期都還沒公布的不列。
 * - 同一天只留一筆: 巡演的站 / 出演的名稱優先, 售票頁的網址補上去。
 * - e+ 的活動名稱有時是售票階段 (「◆オフィシャル2次先行」這一類), 不是活動本身的名字:
 *   這種改用同一年、最近一則個人公演公告的標題; 找不到就不放名稱, 只留場地。
 * 「今天」由用的地方決定 (頁面在瀏覽器用日本時間算), 這裡只負責給完整的清單。
 */
import events from '../../live/data/nishina_live_events.json';
import news from '../../live/data/nishina_news_classified.json';
import tours from '../../live/data/tour_stops.json';
import upcoming from '../../live/upcoming.json';
import { firstDay } from './showDate';

export interface Show { date: string; name: string; venue: string; url?: string }

const web = (u?: string | null) => (u && /^https:\/\//.test(u) ? u : undefined);
const ISO = /^\d{4}-\d{2}-\d{2}$/;
/** 售票階段的名稱, 不是活動名 */
// 開頭是 ◆■★ 這類記號, 或結尾是先行 / 一般發售 (日文寫法的最後一個字用 \u58F2) / 抽選 / 受付
export const isSaleStage = (name: string) => /^[\u25C6\u25C7\u25A0\u25A1\u25CF\u25CB\u2605\u2606\u25BC\u25BD]/.test(name) || /(先行|一般発\u58F2|一般販\u58F2|抽選|受付)$/.test(name.trim());
/** 公告標題 → 活動名: 去掉開頭的【分類】、後面的「※…」註記和日期 */
export const cleanTitle = (title: string) => title.replace(/^(【[^】]*】\s*)+/, '').replace(/\s*※.*$/, '')
  .replace(/\s*[-–—]\s*\d{4}[.\d\s\-–—()A-Za-z]*$/, '').trim();

const dot = (d: string) => d.replace(/\./g, '-').replace(/-(\d)(?=-|$)/g, '-0$1');
/** 這場個人公演叫什麼: 同一年 (標題有寫年份的話)、活動日之前最近的一則個人公演公告 */
function tourNameFor(date: string): string {
  const year = date.slice(0, 4);
  const hit = (news as Array<{ date: string; title: string; live_type?: string }>)
    .filter(n => n.live_type === 'ONEMAN' && dot(n.date.slice(0, 10)) <= date)
    .filter(n => { const y = cleanTitle(n.title).match(/20\d{2}/); return !y || y[0] === year; })
    .sort((a, b) => dot(b.date.slice(0, 10)).localeCompare(dot(a.date.slice(0, 10))))[0];
  return hit ? cleanTitle(hit.title) : '';
}

export function allShows(): Show[] {
  const byDate = new Map<string, Show>();
  for (const t of [...tours.tours, ...tours.planned]) for (const st of t.stops) {
    if (ISO.test(st.date)) byDate.set(st.date, { date: st.date, name: t.name, venue: st.venue ?? '', url: web(t.news_url) });
  }
  for (const ev of events.appearance as Array<{ name: string; event_date?: string | null; date_text?: string | null; venue?: string | null; news_url?: string | null }>) {
    const date = ev.event_date && ISO.test(ev.event_date) ? ev.event_date : firstDay(ev.date_text);
    if (!date || byDate.has(date)) continue;
    byDate.set(date, { date, name: ev.name, venue: ev.venue ?? '', url: web(ev.news_url) });
  }
  for (const ev of upcoming.events as Array<{ date?: string | null; name: string; venue?: string | null; url?: string | null }>) {
    if (!ev.date || !ISO.test(ev.date)) continue;
    const venue = (ev.venue ?? '').replace(/\u00a0/g, ' ');
    const same = byDate.get(ev.date);
    if (same) { same.url = web(ev.url) ?? same.url; same.venue ||= venue; continue; }
    byDate.set(ev.date, { date: ev.date, name: isSaleStage(ev.name) ? tourNameFor(ev.date) : ev.name, venue, url: web(ev.url) });
  }
  return [...byDate.values()].sort((a, b) => a.date.localeCompare(b.date));
}

/** 日本時間的今天 (YYYY-MM-DD) */
export const jstToday = (now = Date.now()) => new Date(now + 9 * 36e5).toISOString().slice(0, 10);

/** 從某一天起還沒過的場次 (含當天) */
export const showsFrom = (from: string) => allShows().filter(s => s.date >= from);
