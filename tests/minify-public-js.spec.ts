import { test, expect } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { gzipSync } from 'node:zlib';
import { FILES, inlineCorners, minifyScript, stampGround, stripCss, stripStyles } from '../src/integrations/minify-public-js.mjs';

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

test('dist/css/ 沒有註解; 拿掉以後瀏覽器讀到的規則跟原檔一條不差', async ({ page }, info) => {
  test.skip(info.project.name !== 'desktop', '跟寬度無關, 跑一次就好');
  const names = (await readdir('public/css')).filter((f) => f.endsWith('.css'));
  expect(names).toContain('site-shell.css');
  for (const name of names) {
    const [src, out] = await Promise.all([readFile(`public/css/${name}`, 'utf-8'), readFile(`dist/css/${name}`, 'utf-8')]);
    expect(out, name).not.toContain('/*');
    // 送出去的那份還改過字型的部分 (page-fonts.mjs 換成每頁自己的小檔): @font-face 不比, 其他的規則一條一條比
    const [a, b] = await page.evaluate((both) => both.map((css) => {
      const s = document.createElement('style'); s.textContent = css; document.head.append(s);
      const rules = [...s.sheet!.cssRules].filter((r) => !(r instanceof CSSFontFaceRule)).map((r) => r.cssText); s.remove(); return rules;
    }), [inlineCorners(src, 'public'), out.replace(/(\/img\/ground\/[\w/-]+\.webp)\?v=\w+/g, '$1')]);
    expect(a.length, name).toBeGreaterThan(0);
    // 自訂變數的值瀏覽器照原文留著, 換行後面的縮排不一樣是同一個值
    const flat = (rules: string[]) => rules.map((r) => r.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\s+/g, ' '));
    expect(flat(b), name).toEqual(flat(a));
  }
});

// 另外抓的話 Safari 換頁的時候角落會空一下, 有 service worker 的時候最久
test('兩個角落的圖寫在 site-shell.css 裡: 跟 /icons/ 的是同一張, 換頁、斷線都不用再抓', async ({ page }) => {
  const css = await readFile('dist/css/site-shell.css', 'utf-8');
  for (const name of ['corner-window', 'corner-planets']) expect(css, name).toContain((await readFile(`public/icons/${name}.webp`)).toString('base64'));
  const asked: string[] = [];
  page.on('request', (r) => { if (r.url().includes('/icons/corner-')) asked.push(r.url()); });
  await page.goto('/about/');
  const size = (q: string, pseudo?: string) => page.locator(q).evaluate(async (e, pseudo) => {
    const i = new Image();
    i.src = getComputedStyle(e, pseudo).backgroundImage.slice(5, -2);
    await i.decode();
    return [i.src.slice(0, 16), i.naturalWidth, i.naturalHeight];
  }, pseudo);
  expect(await size('.sh-corner-home i')).toEqual(['data:image/webp;', 36, 11]);
  expect(await size('.sh-corner-uni i', '::before')).toEqual(['data:image/webp;', 504, 11]);
  await page.goto('/live/');
  await page.waitForLoadState('networkidle');
  expect(asked).toEqual([]);
});

test('字串和 url() 裡面像註解的字不動', () => {
  expect(stripCss('/* a */\n  .x::before { content: "/* 留著 */"; } /* b */\n\n.y { background: url(/a/*.png); }')).toBe('.x::before { content: "/* 留著 */"; }\n.y { background: url(/a/*.png); }');
});

test('自己一份 HTML 的頁: <head> 的樣式沒有註解, 其他一個字都沒變', async () => {
  expect(stripStyles('<head><script>const s = "<style>/* a */</style>";</script><style data-x>/* b */\n  .y { color: red; }</style></head><style>/* c */</style>'))
    .toBe('<head><script>const s = "<style>/* a */</style>";</script><style data-x>.y { color: red; }</style></head><style>/* c */</style>');
  for (const page of ['gacha', 'kwic', 'star-map', 'lyric-universe', 'live/timeline', 'live/concerts', 'live/footprint']) {
    const head = (await readFile(`dist/${page}/index.html`, 'utf-8')).split('</head>')[0].replace(/<script\b[\s\S]*?<\/script>/g, '');
    expect([...head.matchAll(/<style\b[^>]*>([\s\S]*?)<\/style>/g)].map((m) => m[1]).join(''), page).not.toMatch(/\/\*/);
  }
});

test('一般 script 最外層的名字不被改 (window.N247i 之類照舊), 字串原樣保留', async () => {
  const out = await minifyScript('t.js', 'var keepMe = 1; window.N247i = { mount() { return "選單 MENU" } };');
  expect(out).toContain('keepMe');
  expect(out).toContain('N247i');
  expect(out).toContain('選單 MENU');
});

test('語法錯的檔會丟錯 (integration 接到就保留原檔), 不會默默吐出壞掉的東西', async () => {
  await expect(minifyScript('bad.js', 'function (')).rejects.toThrow();
});

test('地面的圖加上代號: 樣式、標籤、樣板字串都認得, 加過的不再加, 別的圖不動', () => {
  expect(stampGround('url(/img/ground/ship-25.webp), <link href="/img/ground/mars/air.webp"> /img/hall/a.webp', 'x')).toBe('url(/img/ground/ship-25.webp?v=x), <link href="/img/ground/mars/air.webp?v=x"> /img/hall/a.webp');
  expect(stampGround("`/img/ground/things/${n}${fine ? '-25' : ''}.webp`", 'x')).toBe("`/img/ground/things/${n}${fine ? '-25' : ''}.webp?v=x`");
  expect(stampGround(stampGround('url(/img/ground/ship.webp)', 'x'), 'x')).toBe('url(/img/ground/ship.webp?v=x)');
});
