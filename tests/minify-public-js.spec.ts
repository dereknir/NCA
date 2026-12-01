import { test, expect } from '@playwright/test';
import { readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { FILES, minifyScript } from '../src/integrations/minify-public-js.mjs';

// N127: public/js/ 的外殼 JS build 完在 dist/ 裡壓過 (src/integrations/minify-public-js.mjs)。
// 原始檔註解照寫, 送出去的是壓過的; 壓失敗時保留原檔不擋 build。
// 頁面行為由其他測試管 (shell-*、n247i-*、pwa、pixel-font-per-page…), 這裡只確認真的壓了、而且壓的是對的東西。

test.describe.configure({ mode: 'parallel' });

for (const name of FILES) {
  test(`dist/js/${name} 是壓過的, 比原檔小一半左右`, async () => {
    const [src, out] = await Promise.all([readFile(`public/js/${name}`, 'utf-8'), readFile(`dist/js/${name}`, 'utf-8')]);
    // 原檔開頭那段 /* 檔名 — 說明 */ 不該出現在送出去的檔裡
    const head = src.match(/^\/\*\s*(\S+ — [^\n]{0,20})/)?.[1];
    expect(head, '原檔開頭沒有說明註解').toBeTruthy();
    expect(out, '還留著原檔的註解').not.toContain(head!);
    expect(gzipSync(out).length, '壓完 gzip 後沒有小到 7 成以下').toBeLessThan(gzipSync(src).length * 0.7);
  });
}

test('一般 script 最外層的名字不被改 (window.N247i 之類照舊), 字串原樣保留', async () => {
  const out = await minifyScript('t.js', 'var keepMe = 1; window.N247i = { mount() { return "選單 MENU" } };');
  expect(out).toContain('keepMe');
  expect(out).toContain('N247i');
  expect(out).toContain('選單 MENU');
});

test('語法錯的檔會丟錯 (integration 接到就保留原檔), 不會默默吐出壞掉的東西', async () => {
  await expect(minifyScript('bad.js', 'function (')).rejects.toThrow();
});
