import { test, expect } from '@playwright/test';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import siteUrl, { siteFromEnv } from '../src/integrations/site-url.mjs';

// 正式網址從哪裡來: 分享圖要完整網址, 社群平台才抓得到
test('正式網址: SITE_URL 優先, 沒設用平台給的正式網址, 都沒有就留空', () => {
  expect(siteFromEnv({ SITE_URL: 'https://a.test', VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBe('https://a.test');
  // 平台給的值不含 https://
  expect(siteFromEnv({ VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBe('https://b.test');
  // 空字串當作沒設
  expect(siteFromEnv({ SITE_URL: '', VERCEL_PROJECT_PRODUCTION_URL: 'b.test' })).toBe('https://b.test');
  expect(siteFromEnv({ SITE_URL: '', VERCEL_PROJECT_PRODUCTION_URL: '' })).toBeUndefined();
  expect(siteFromEnv({})).toBeUndefined();
});

test('靜態子站: 有網址就把分享圖改成完整網址、補 canonical 和 og:url, 沒網址原封不動', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'site-url-'));
  const src = '<head><meta property="og:image" content="/og/kwic.png"><meta name="twitter:image" content="/og/kwic.png"></head>';
  const file = join(dir, 'kwic/index.html');
  mkdirSync(join(dir, 'kwic'));
  writeFileSync(file, src);
  writeFileSync(join(dir, 'robots.txt'), 'User-agent: *\n');
  const run = (site?: string) => siteUrl({ site, staticPages: ['/kwic/'] }).hooks['astro:build:done'](
    { dir: pathToFileURL(dir + '/'), logger: { info: () => {} } } as never);
  await run();
  expect(readFileSync(file, 'utf-8')).toBe(src);
  await run('https://b.test');
  const html = readFileSync(file, 'utf-8');
  expect(html).toContain('<meta property="og:image" content="https://b.test/og/kwic.png">');
  expect(html).toContain('<meta name="twitter:image" content="https://b.test/og/kwic.png">');
  expect(html).toContain('<link rel="canonical" href="https://b.test/kwic/">');
  expect(html).toContain('<meta property="og:url" content="https://b.test/kwic/">');
  expect(readFileSync(join(dir, 'robots.txt'), 'utf-8')).toContain('Sitemap: https://b.test/sitemap-index.xml');
  rmSync(dir, { recursive: true });
});
