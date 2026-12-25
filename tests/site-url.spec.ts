import { test, expect } from '@playwright/test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import siteUrl, { shareBaseFromEnv, siteFromEnv } from '../src/integrations/site-url.mjs';

test('正式網址只看 SITE_URL: 沒設就不輸出 sitemap、RSS、canonical', () => {
  expect(siteFromEnv({ SITE_URL: 'https://a.test', VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBe('https://a.test');
  expect(siteFromEnv({ VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBeUndefined();
  expect(siteFromEnv({ SITE_URL: '', VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBeUndefined();   // 空字串當作沒設
  expect(siteFromEnv({})).toBeUndefined();
});

// 分享圖要完整網址, 社群平台才抓得到
test('分享圖的網址: SITE_URL 優先, 沒設用平台給的正式網址, 都沒有就留空', () => {
  expect(shareBaseFromEnv({ SITE_URL: 'https://a.test', VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBe('https://a.test');
  expect(shareBaseFromEnv({ VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBe('https://b.test');   // 平台給的值不含 https://
  expect(shareBaseFromEnv({ SITE_URL: '', VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBe('https://b.test');
  expect(shareBaseFromEnv({ SITE_URL: '', VERCEL_PROJECT_PRODUCTION_URL: '' })).toBeUndefined();
  expect(shareBaseFromEnv({})).toBeUndefined();
});

test('靜態子站: 只有分享圖的網址時只補分享圖, 有正式網址才補 canonical、og:url 和 Sitemap, 都沒有就原封不動', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'site-url-'));
  const src = '<head><meta property="og:image" content="/og/kwic.png"><meta name="twitter:image" content="/og/kwic.png"></head>';
  const file = join(dir, 'kwic/index.html'), robots = join(dir, 'robots.txt');
  mkdirSync(join(dir, 'kwic'));
  writeFileSync(file, src);
  writeFileSync(robots, 'User-agent: *\n');
  const run = (opts: { site?: string; shareBase?: string }) => siteUrl({ ...opts, staticPages: ['/kwic/'] }).hooks['astro:build:done'](
    { dir: pathToFileURL(dir + '/'), logger: { info: () => {} } } as never);
  await run({});
  expect(readFileSync(file, 'utf-8')).toBe(src);

  await run({ shareBase: 'https://b.test' });
  const share = readFileSync(file, 'utf-8');
  expect(share).toContain('<meta property="og:image" content="https://b.test/og/kwic.png">');
  expect(share).toContain('<meta name="twitter:image" content="https://b.test/og/kwic.png">');
  expect(share).not.toContain('canonical');
  expect(share).not.toContain('og:url');
  expect(readFileSync(robots, 'utf-8')).not.toContain('Sitemap');

  writeFileSync(file, src);
  await run({ site: 'https://a.test', shareBase: 'https://a.test' });
  const html = readFileSync(file, 'utf-8');
  expect(html).toContain('<meta property="og:image" content="https://a.test/og/kwic.png">');
  expect(html).toContain('<link rel="canonical" href="https://a.test/kwic/">');
  expect(html).toContain('<meta property="og:url" content="https://a.test/kwic/">');
  expect(readFileSync(robots, 'utf-8')).toContain('Sitemap: https://a.test/sitemap-index.xml');
  rmSync(dir, { recursive: true });
});
