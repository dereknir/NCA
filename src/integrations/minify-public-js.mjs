// public/js/ 底下我自己手寫的外殼 JS 不經過 Vite, 原本是連註解一起原封不動送出去。
// site-shell.js 每一頁都載 (gzip 後 ~13 KB, 一半是註解和長變數名), 歌詞頁的 JS 預算 35 KB 因此一直很緊,
// 之前好幾次為了擠進預算只好砍註解 (N247i、N89)。
// 改成 build 完在 dist/ 裡把這幾支壓過: 原始檔 (public/js/) 註解照寫, 送出去的是壓過的。
// - 只動 dist/ 的副本, 原始檔不碰; 壓失敗 (語法錯之類) 就 warn 並保留原檔, 不擋 build
// - 要放在 pageFonts 之後: 它從 dist/js/site-shell.js 收外殼會畫的字, 先讓它讀原檔
// - 都是一般 <script>, 最外層名字不會被改名 (window.N247i 之類照舊)
// - 星圖 (star-map/) 是十幾支 module, 合成一支再送: 一起壓比較小, 開頁也少十幾個請求。搜尋和沒有 WebGL 時的清單要用到才載, 照舊分開
// 用的是 Vite 自帶的壓縮器 (Astro 本來就裝了 Vite), 不多裝套件。Vite 之後改版拿掉這個 export 的話只是不壓, 不會擋 build。
// 輸出語法鎖在 es2022, 不讓壓縮器自己換成比原始檔更新的寫法。
// public/css/ 也一樣是手寫的, 註解佔了傳輸量將近三成: 只拿掉註解和行首的空白, 規則一個字都不改 (不合併、不改寫,
// 給舊瀏覽器的備用寫法才不會被當成重複的刪掉)。自己一份 HTML 的那幾頁 (扭蛋、年表…) 寫在 <head> 裡的樣式也是。
// 例外是兩個角落的圖 (inlineCorners): 送出去的 site-shell.css 直接帶著, 不另外抓。
// 地面的圖 (/img/ground/) 瀏覽器會留 10 分鐘 (vercel.json), 網址後面加上內容的代號 (stampGround): 換了圖就是新網址, 馬上看得到。
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { readdir, readFile, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { join } from 'node:path';
import { gzipSync } from 'node:zlib';

export const FILES = ['site-shell.js', 'stars.js', 'n247i.js', 'room.js', 'room-carry.js', 'room-window.js', 'room-window-pick.js', 'room-drape.js', 'rail.js', 'ground.js', 'clock.js', 'universe.js'];

/** @param {string} name @param {string} src */
export async function minifyScript(name, src) {
  const { minify } = await import('vite');
  if (typeof minify !== 'function') throw new Error('這版 Vite 沒有 minify');
  const out = await minify(name, src, { compress: { target: 'es2022' }, mangle: true });
  if (out.errors?.length) throw new Error(out.errors.map(e => e.message).join('; '));
  return out.code;
}

/** 著色器寫在樣板字串裡, 壓縮的工具不會動: 註解、縮排、符號旁邊的空白在這裡拿掉 (後面又是正負號的不動, a - -b 不能黏在一起) @param {string} s */
const stripShader = (s) => s.replace(/[ \t]*\/\/[^\n`]*/g, '').replace(/\n\s+/g, '\n').replace(/ *([=*<>?:,;(){}&|]) */g, '$1').replace(/ ([+\/-]) (?![+-])/g, '$1').replace(/([;{},])\n(?!#)/g, '$1');

/** 星圖的 module 合成一支 page.js, 回傳合好的每一支 @param {string} folder */
export async function bundleStarMap(folder) {
  const { build } = await import('vite');
  const out = /** @type {any} */ (await build({
    root: folder, configFile: false, envFile: false, publicDir: false, logLevel: 'error',
    plugins: [{ name: 'shaders', transform: (code, id) => id.endsWith('/gl.js') ? { code: code.replace(/`[^`]*`/g, stripShader), map: null } : null }],
    build: { write: false, target: 'es2022', modulePreload: false, reportCompressedSize: false,
      rollupOptions: { input: join(folder, 'page.js'), preserveEntrySignatures: false, output: { format: 'es', entryFileNames: '[name].js', chunkFileNames: '[name].js' } } },
  }));
  return /** @type {{ fileName: string, code: string }[]} */ (out.output);
}

/** 拿掉註解和行首行尾的空白; 字串和 url() 裡面的不動 @param {string} src */
export const stripCss = (src) => src
  .replace(/("(?:[^"\\]|\\.)*"|'(?:[^'\\]|\\.)*'|url\([^)"']*\))|\/\*[\s\S]*?\*\//g, (_, keep) => keep ?? '')
  .split('\n').map((line) => line.trim()).filter(Boolean).join('\n');

/** 兩個角落的圖每一頁都有, 直接寫進樣式檔 (共 1 KB)。另外抓的話要再問一次伺服器, Safari 不等它就先畫, 換頁的時候角落會空一下
 * @param {string} css @param {string} root 圖從哪個資料夾讀 */
export const inlineCorners = (css, root) => css.replace(/url\((\/icons\/corner-[\w-]+\.webp)\)/g,
  (_, path) => `url(data:image/webp;base64,${readFileSync(join(root, path)).toString('base64')})`);

/** 地面的圖的網址加上代號; 樣板字串裡拼出來的也算 @param {string} text @param {string} v */
export const stampGround = (text, v) => text.replace(/\/img\/ground\/(?:\$\{[^}]*\}|[^\s"'`()<>?$])*\.webp(?!\?)/g, `$&?v=${v}`);

/** <head> 裡的 <style> 也拿掉註解; <script> 裡的字不碰 @param {string} html */
export const stripStyles = (html) => {
  const at = html.indexOf('</head>');
  return at < 0 ? html : html.slice(0, at).replace(/<script\b[\s\S]*?<\/script>|(<style\b[^>]*>)([\s\S]*?)<\/style>/g, (all, tag, css) => tag ? `${tag}${stripCss(css)}</style>` : all) + html.slice(at);
};

export default function minifyPublicJs() {
  return {
    name: 'minify-public-js',
    hooks: {
      'astro:build:done': async (/** @type {{ dir: URL, logger: any }} */ { dir, logger }) => {
        const root = fileURLToPath(dir);
        const art = join(root, 'img', 'ground'), sum = createHash('sha1');
        for (const f of (await readdir(art, { recursive: true }).catch(() => [])).filter((f) => f.endsWith('.webp')).sort()) sum.update(f.replaceAll('\\', '/')).update(await readFile(join(art, f)));
        const v = sum.digest('hex').slice(0, 6);
        const done = [], kb = (/** @type {string} */ s) => (gzipSync(s).length / 1024).toFixed(1);
        for (const name of FILES) {
          const file = join(root, 'js', name);
          let src;
          try { src = stampGround(await readFile(file, 'utf-8'), v); } catch { continue; }
          try {
            const code = await minifyScript(name, src);
            await writeFile(file, code);
            done.push(`${name} ${kb(src)} → ${kb(code)} KB`);
          } catch (e) {
            await writeFile(file, src);
            logger.warn(`${name} 壓縮失敗, 沒有壓: ${e instanceof Error ? e.message : e}`);
          }
        }
        const stars = join(root, 'js', 'star-map');
        try {
          const old = await readdir(stars), page = join(root, 'star-map', 'index.html'), made = await bundleStarMap(stars);
          for (const { fileName, code } of made) await writeFile(join(stars, fileName), code);
          for (const name of old.filter((f) => !made.some((m) => m.fileName === f))) await rm(join(stars, name));
          await writeFile(page, (await readFile(page, 'utf-8')).replace(/<link rel="modulepreload" href="\/js\/star-map\/(?!page\.js)[\w-]+\.js">\n/g, ''));
          done.push(`star-map 合成 ${made.map((m) => `${m.fileName} ${kb(m.code)} KB`).join('、')}`);
        } catch (e) {
          logger.warn(`星圖沒有合成一支, 照原樣送: ${e instanceof Error ? e.message : e}`);
        }
        for (const name of (await readdir(join(root, 'css')).catch(() => [])).filter((f) => f.endsWith('.css'))) {
          const file = join(root, 'css', name), src = await readFile(file, 'utf-8'), css = stampGround(inlineCorners(stripCss(src), root), v);
          await writeFile(file, css);
          done.push(`${name} ${kb(src)} → ${kb(css)} KB`);
        }
        // 扭蛋頁的程式寫在頁面裡 (<script type="module">), 一樣壓過再送
        const gacha = join(root, 'gacha', 'index.html');
        try {
          const html = await readFile(gacha, 'utf-8'), [all, src] = html.match(/<script type="module">([\s\S]*?)<\/script>/) ?? [];
          if (!all) throw new Error('找不到那段程式');
          const code = (await minifyScript('gacha.mjs', src)).replace(/<\/(?=script)/gi, '<\\/');
          await writeFile(gacha, html.replace(all, () => `<script type="module">${code}</script>`));
          done.push(`扭蛋頁的程式 ${kb(src)} → ${kb(code)} KB`);
        } catch (e) {
          logger.warn(`扭蛋頁的程式照原樣送: ${e instanceof Error ? e.message : e}`);
        }
        let saved = 0;
        for (const name of (await readdir(root, { recursive: true })).filter((f) => f.endsWith('.html'))) {
          const file = join(root, name), html = await readFile(file, 'utf-8'), out = stampGround(stripStyles(html), v);
          if (out === html) continue;
          await writeFile(file, out);
          saved += gzipSync(html).length - gzipSync(out).length;
        }
        done.push(`各頁 <head> 的樣式 -${(saved / 1024).toFixed(1)} KB`);
        logger.info(`外殼的 JS 和 CSS 壓縮 (gzip 後): ${done.join(', ') || '沒有檔案'}`);
      },
    },
  };
}
