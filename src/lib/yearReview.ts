// 年度回顧用的小計算: 都從資料算, 不寫死巡演名稱或數量 (同一年多個巡演、還沒有曲目資料的巡演都要對)
export type SetlistTour = { title: string; date: string; tracks: unknown[] };
export type StopTour = { name: string; period: string; stops: { date: string; pref: string; venue: string }[] };

/** 這一年的巡演 (setlists.json 的 date 以該年開頭; 跨年的巡演算在開始那一年), 不管有沒有曲目資料 */
export const toursOfYear = (tours: SetlistTour[], year: string) => tours.filter(t => t.date.startsWith(year));

/** 每個巡演的花絮支數: 標注時歸到「巡演花絮」並選了巡演的 shorts (shorts_tours.json 的 by_tour)。只留有花絮的巡演 */
export function recapCounts(tours: SetlistTour[], byTour: Record<string, unknown[]>, year: string) {
  return toursOfYear(tours, year)
    .map(t => ({ title: t.title, n: byTour[t.title]?.length ?? 0 }))
    .filter(x => x.n > 0);
}

/** 「其中 日々散漫 巡演花絮 13 支。」; 多個巡演: 「其中巡演花絮: A 13 支、B 5 支。」; 沒有就空字串 */
export function recapText(rows: { title: string; n: number }[]) {
  if (rows.length === 0) return '';
  if (rows.length === 1) return `其中 ${rows[0].title} 巡演花絮 ${rows[0].n} 支。`;
  return `其中巡演花絮: ${rows.map(r => `${r.title} ${r.n} 支`).join('、')}。`;
}

/** 這一年有場次的巡演, 各自只留這一年的場次 (照日期排) */
export function stopsByTour(tours: StopTour[], year: string) {
  return tours
    .map(t => ({ name: t.name, period: t.period, stops: t.stops.filter(s => s.date.startsWith(year)).sort((a, b) => a.date.localeCompare(b.date)) }))
    .filter(t => t.stops.length > 0)
    .sort((a, b) => a.stops[0].date.localeCompare(b.stops[0].date));
}
