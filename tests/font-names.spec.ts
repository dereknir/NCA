import { test, expect } from '@playwright/test';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
// @ts-ignore fontverter 沒有型別宣告
import fontverter from 'fontverter';
import { SUBSET_OPTIONS } from '../src/integrations/page-fonts.mjs';

// 站上放的字型檔都是從上游字型切出來的子集 (public/fonts 的大檔和切片 + build 時切的每頁小檔), 這裡不開瀏覽器, 直接讀 dist 裡每個檔的 name 表:
//   1. 指名字型的欄位 (1 家族名、3 識別字串、4 全名、6 PostScript 名、16 排版用家族名) 不能用上游保留的字型名稱。
//      切子集算改作, 改作不能用保留名稱 (OFL 1.1 第 3 條); 保留名稱裡任何一個完整的單字都不能用。
//   2. 著作權 (0)、授權說明 (13)、授權網址 (14) 要留著; 來源有商標 (7) 的也要留著; 改過名的要有說明 (10) 寫出處。
//      每頁小檔是 build 時再切一次的, 切字的工具預設會把 7 以後的欄位丟掉 (page-fonts.mjs 的 SUBSET_OPTIONS 指定留著)。
// CSS 的 font-family 也是指定字型的名字, 一樣不能用保留字。
// 保留字的清單跟 scripts/build_pixel_fonts.py 的 RESERVED / RESERVED_ANYWHERE 一樣 (出處寫在那邊), 兩邊一起改。

const RESERVED = ['open', 'huninn', 'varela', 'round', 'fusion', 'pixel', 'ark', 'cubic', 'boutiquebitmap'];
const RESERVED_ANYWHERE = ['huninn', 'varela', 'boutiquebitmap', 'fusionpixel', 'arkpixel', '俐方體', '精品點陣體', '精品点阵体'];

function reservedIn(name: string): string[] {
  const low = name.toLowerCase();
  const words = new Set(low.match(/[a-z]+/g) ?? []);
  const joined = low.replace(/[\s_-]+/g, '');
  const hits = RESERVED.filter((w) => words.has(w));
  return [...hits, ...RESERVED_ANYWHERE.filter((w) => joined.includes(w) && !hits.includes(w))];
}

/** woff2 → name 表: nameID → 值 (同一個 ID 有好幾筆時留第一筆) */
async function nameTable(file: string): Promise<Map<number, string>> {
  const sfnt: Buffer = Buffer.from(await fontverter.convert(await readFile(file), 'sfnt'));
  const out = new Map<number, string>();
  for (let i = 0; i < sfnt.readUInt16BE(4); i++) {
    const rec = 12 + 16 * i;
    if (sfnt.toString('latin1', rec, rec + 4) !== 'name') continue;
    const at = sfnt.readUInt32BE(rec + 8), strings = at + sfnt.readUInt16BE(at + 4);
    for (let j = 0; j < sfnt.readUInt16BE(at + 2); j++) {
      const r = at + 6 + 12 * j;
      const platform = sfnt.readUInt16BE(r), id = sfnt.readUInt16BE(r + 6);
      const raw = sfnt.subarray(strings + sfnt.readUInt16BE(r + 10), strings + sfnt.readUInt16BE(r + 10) + sfnt.readUInt16BE(r + 8));
      if (!out.has(id)) out.set(id, platform === 1 ? raw.toString('latin1') : new TextDecoder('utf-16be').decode(raw));
    }
  }
  return out;
}

async function walk(dir: string, ext: string): Promise<string[]> {
  return (await readdir(dir, { recursive: true })).map((f) => join(dir, f)).filter((f) => f.endsWith(ext));
}

test('reservedIn: 整個單字才算, 連寫的保留名稱、中文的名稱出現就算', () => {
  expect(reservedIn('Fusion Pixel 10px Prop ja')).toEqual(['fusion', 'pixel', 'fusionpixel']);
  expect(reservedIn('jf-openhuninn-2.1')).toEqual(['huninn']);
  expect(reservedIn('Varela Round')).toEqual(['varela', 'round']);
  expect(reservedIn('俐方體11號')).toEqual(['俐方體']);
  for (const ok of ['Read Subset', 'ReadSubset-Regular', 'Grid Subset 12px zh_hant', 'GridSubset8pxja-Regular', 'DotGothic16', 'READ', 'READ-fb', 'PX-ZH', 'PX10-JA'])
    expect(reservedIn(ok), ok).toEqual([]);
});

test('每個字型檔: 名稱欄位沒有保留字, 著作權和授權欄位都在', async ({}, info) => {
  test.skip(info.project.name !== 'desktop', '跑一次就好');
  test.setTimeout(180_000);
  const files = await walk('dist/fonts', '.woff2');
  expect(files.length).toBeGreaterThan(100);
  const bad: string[] = [];
  let page = 0;
  for (const file of files) {
    const n = await nameTable(file);
    const where = file.replaceAll('\\', '/').slice('dist'.length);
    if (where.includes('/page/')) page++;
    for (const id of [1, 3, 4, 6, 16]) {
      const hit = reservedIn(n.get(id) ?? '');
      if (hit.length) bad.push(`${where}: name ${id}「${n.get(id)}」用到保留字 ${hit.join('、')}`);
    }
    // DotGothic16 沒有保留名稱, 沿用原名、沒有另外寫說明; 像素字的來源沒有商標欄位
    const dot = n.get(1) === 'DotGothic16', read = where.startsWith('/fonts/openhuninn/');
    const need = [0, 13, 14, ...(dot ? [] : [10]), ...(dot || read ? [7] : [])];
    const missing = need.filter((id) => !n.get(id));
    if (missing.length) bad.push(`${where}: 少了 name ${missing.join('、')}`);
  }
  expect(page, '每頁小檔也要掃到').toBeGreaterThan(100);
  expect(bad.slice(0, 20), `${bad.length} 個檔有問題`).toEqual([]);
});

test('每頁小檔切的時候指定留著商標、說明、授權欄位', () => {
  expect(SUBSET_OPTIONS.preserveNameIds).toEqual(expect.arrayContaining([7, 10, 13, 14]));
});

test('CSS 宣告的字型名稱沒有保留字', async ({}, info) => {
  test.skip(info.project.name !== 'desktop', '跑一次就好');
  const families = new Map<string, string>();
  for (const file of [...await walk('dist', '.css'), ...await walk('dist', '.html')]) {
    const text = await readFile(file, 'utf-8');
    for (const face of text.matchAll(/@font-face\s*\{[^}]*\}/g)) {
      const fam = face[0].match(/font-family:\s*(?:'([^']+)'|"([^"]+)"|([^;}]+))/);
      const name = (fam?.[1] ?? fam?.[2] ?? fam?.[3] ?? '').trim();
      if (name && !families.has(name)) families.set(name, file);
    }
  }
  expect(families.size).toBeGreaterThan(5);
  const bad = [...families].filter(([name]) => reservedIn(name).length).map(([name, file]) => `${name} (${file})`);
  expect(bad).toEqual([]);
});

test('替身字型找蘋方時用全名和 PostScript 名, 不用 family 名', async ({}, info) => {
  test.skip(info.project.name !== 'desktop', '跑一次就好');
  // Mac 的 Firefox 用 family 名找得到蘋方, 但字形對不上: 網路字型到之前整頁中文變成別的字
  const css = await readFile('dist/css/site-shell.css', 'utf-8');
  const names = [...css.matchAll(/local\(["']?([^"')]*PingFang[^"')]*)["']?\)/g)].map((m) => m[1]);
  expect(new Set(names)).toEqual(new Set(['PingFangTC-Regular', 'PingFang TC Regular']));
});
