/* sw.js — 讓網站可以「加到主畫面」, 網路不穩時看過的頁還打得開
   原則: 只快取外殼 (頁面、CSS/JS、字型、圖示), 資料 (*.json)、圖片、影音都不攔, 一律走網路。
   - 頁面 (換頁, 以及翻譯頁圈內 ClientRouter 自己 fetch 的 HTML): 先走網路 (永遠最新版),
     斷線或 4 秒沒回才拿上次看過的; 沒看過就給離線頁 (503), 不假裝是別頁
   - /css/ /js/ /fonts/ /icons/ (檔名不帶 hash, 部署會換內容; 選單的叉也在 icons): 一樣先走網路, 斷線才拿快取。再慢都等,
     不然剛換版的時候會拿到新的頁面配舊的樣式; 頁面本身就是快取裡的 (斷線、太慢), 才直接拿一起存的那一份
   - /_astro/ (檔名帶 hash, 內容不會變): 先拿快取
   - /fonts/openhuninn/page/ (每頁自己的粉圓小檔, 檔名是內容 hash): 先拿快取, 另外放一個快取、自己的上限。
     資料一變就換檔名, 舊檔不會再用到, 放在外殼快取裡會越積越多、把 CSS/JS 擠掉 (看 30 頁就有 81 個)
   - /fonts/pixel/page/ (每頁自己的像素字小檔, 一樣是內容 hash): 同上, 再另外一個快取 (一頁最多 5 個, 40 頁 = 200)
   - 標注工具 (/annotate/)、後台 (/admin/)、跨網域、Range 請求、預抓都不存
   存的東西或網址的寫法變了才把 VERSION 加一: 舊的快取會在 activate 時清掉, 每個人看過的頁斷線就打不開了, 要再看一次才有 */
const VERSION = 'v2';
const SHELL = `shell-${VERSION}`;
const PAGES = `pages-${VERSION}`;
const FONTS = `page-fonts-${VERSION}`;
const PXFONTS = `page-px-${VERSION}`;
const OFFLINE = '/offline.html';
const LIMIT = { [SHELL]: 150, [PAGES]: 40, [FONTS]: 120, [PXFONTS]: 200 };
const TIMEOUT = 4000;

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(SHELL).then((c) => c.addAll([OFFLINE])).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => !(k in LIMIT)).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

async function store(name, key, res) {
  const cache = await caches.open(name);
  await cache.put(key, res);
  // Safari 重存同一個檔, 位置不會往後: 每一頁都用的樣式永遠排最前面, 滿了先丟的就是它。整個存好了再拿出來重放 (先拿掉的話, 下載斷在一半就沒了)
  const hit = await cache.match(key);
  if (hit) { await cache.delete(key); await cache.put(key, hit); }
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - LIMIT[name]; i++) if (new URL(keys[i].url).pathname !== OFFLINE) await cache.delete(keys[i]);
}

// 同一頁的 /about 與 /about/ 存成同一筆
const pageKey = (url) => url.origin + (url.pathname.endsWith('/') || /\.[a-z0-9]+$/i.test(url.pathname) ? url.pathname : url.pathname + '/');

function fetchWithTimeout(req) {
  return new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('timeout')), TIMEOUT);
    fetch(req).then((r) => { clearTimeout(t); resolve(r); }, (err) => { clearTimeout(t); reject(err); });
  });
}

// 現在看的是快取裡那一份頁面的分頁
const old = new Set();

async function networkFirst(e, name, key) {
  const page = name === PAGES, id = e.resultingClientId || e.clientId;
  if (!page && old.has(id)) { const hit = await caches.match(key); if (hit) return hit; }
  const prefetch = /prefetch|prerender/.test(e.request.headers.get('Sec-Purpose') || '');
  try {
    const res = await (page ? fetchWithTimeout(e.request) : fetch(e.request));
    if (page && !prefetch) old.delete(id);
    // 只存正常的 200 (404、轉址、預抓都不存); 存在背景做, 不擋頁面顯示
    const ok = res.status === 200 && res.type === 'basic' && !prefetch
      && (!page || (res.headers.get('content-type') || '').startsWith('text/html'));
    if (ok) e.waitUntil(store(name, key, res.clone()));
    return res;
  } catch (err) {
    const hit = await caches.match(key, { ignoreSearch: true });
    if (hit) { if (page) old.add(id); return hit; }
    if (!page) return Response.error();
    const off = await caches.match(OFFLINE);
    return off ? new Response(off.body, { status: 503, statusText: 'Offline', headers: off.headers }) : Response.error();
  }
}

// 只查自己那個快取: 粉圓小檔不會跑去外殼快取裡找, 外殼也不會被小檔擠掉
// 拿到快取時在背景重存一次, 排到最後面 → 超過上限先丟的是最久沒用到的, 不是最早存的
// (不然常看的那頁 HTML 還在, 小檔卻先被丟, 斷線時字會掉回系統字)
async function cacheFirst(e, name) {
  const cache = await caches.open(name);
  const hit = await cache.match(e.request);
  if (hit) {
    const copy = hit.clone();
    e.waitUntil(cache.delete(e.request).then(() => cache.put(e.request, copy)));
    return hit;
  }
  const res = await fetch(e.request);
  if (res.status === 200 && res.type === 'basic') e.waitUntil(store(name, e.request, res.clone()));
  return res;
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || req.headers.has('range')) return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  const p = url.pathname;
  if (p.startsWith('/annotate/') || p.startsWith('/admin/') || p === '/sw.js') return;

  // ClientRouter 的 fetch 帶 Accept: */*, 只能看網址: 沒有副檔名的就當頁面 (存之前再確認是 text/html)
  const html = req.mode === 'navigate' || (req.destination === '' && !/\.[a-z0-9]+$/i.test(p));
  if (html) return e.respondWith(networkFirst(e, PAGES, pageKey(url)));
  if (p.startsWith('/_astro/')) return e.respondWith(cacheFirst(e, SHELL));
  if (p.startsWith('/fonts/openhuninn/page/')) return e.respondWith(cacheFirst(e, FONTS));
  if (p.startsWith('/fonts/pixel/page/')) return e.respondWith(cacheFirst(e, PXFONTS));
  if (/^\/(css|js|fonts|icons)\//.test(p)) return e.respondWith(networkFirst(e, SHELL, url.origin + p));
});
