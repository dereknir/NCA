import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';

/** 翻譯頁那一圈換頁的時候, 這幾支會留在原地不重抓 (網址一樣)。內容算成一個代號寫進每一頁, 換了版才認得出來 (BaseLayout) */
const STAYS = ['css/scrollbar.css', 'css/site-shell.css', 'css/ground.css', 'css/universe.css', 'css/n247i.css',
  'js/site-shell.js', 'js/stars.js', 'js/ground.js', 'js/universe.js', 'js/n247i.js'];

let version = '';
export function shellVersion() {
  // 開發的時候檔案一直在改, 每次重算; 建置的時候算一次就好
  if (version && import.meta.env.PROD) return version;
  const hash = createHash('sha1');
  for (const file of STAYS) hash.update(readFileSync(`public/${file}`));
  return version = hash.digest('hex').slice(0, 10);
}
