/** 公告的日期寫法 (「2027.2.20–21（擇一）」) → 第一天的 YYYY-MM-DD; 沒寫到哪一天的 → null */
export const firstDay = (text?: string | null) => {
  const m = /^(\d{4})\.(\d{1,2})\.(\d{1,2})(?!\d)/.exec(text ?? '');
  return m && `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`;
};
