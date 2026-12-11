/**
 * public 底下幾個資料夾的圖, build 時另外產生一份縮小的 WebP: /setlists/covers/x.jpg → /img/setlists/covers/x.webp
 * 檔案由 src/pages/img/[...file].ts 用 sharp 產生 (不放大)。原圖留著, 分享圖 (og:image) 還是用原本的 jpg。
 * 寬度是顯示尺寸的 2 倍: setlist 巡演封面顯示 112px → 224。
 * 原圖本身是 webp 也一樣走縮圖 (抓封面時圖床有時回 jpg、有時回 webp, 資料裡的副檔名會跟著變)。
 */
export const IMAGE_DIRS = {
  'setlists/covers': 224,
} as const;

export function webpOf(src: string | undefined | null): string | undefined {
  if (!src) return undefined;
  const m = src.match(/^\/(.+)\/([^/]+)\.(jpe?g|png|webp)$/i);
  if (!m || !Object.hasOwn(IMAGE_DIRS, m[1])) return src;
  return `/img/${m[1]}/${m[2]}.webp`;
}
