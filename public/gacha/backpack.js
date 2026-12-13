/**
 * public/gacha/backpack.js — RPG 收集冊背包元件(照 backpack-spec.md)
 * 純 vanilla ES module。不 fetch、不碰 localStorage、不含抽卡邏輯。
 * 用法: const bp = createBackpack(el, opts); bp.refresh(log, 剛收進來的 identity); bp.highlightLatest(identity);
 * opts.art (可選): 像素圖版的格框 / 翻頁鈕 (art/gacha/tools/art_slots.py, art_pager.py), 都是 data URL:
 *   { slots: { empty, N, R, SR, LIVE, LIVE2, latest } (12×12 九宮格), pager: { prev_n, prev_h, prev_d, next_n, next_h, next_d } (16×16),
 *     q: 空格的「?」(7×10) }。有給的話每格 80×62 (縮圖 72×54 + 4px 框, 1 倍), 縮圖由 renderSlotArt(identity, 張數) 畫 (含 ×張數)
 */

let styleInjected = false;
function injectStyle() {
  if (styleInjected) return;
  styleInjected = true;
  const css = `
  .bp{font-family:inherit;display:flex;flex-direction:column;gap:10px}
  .bp.chrome{background:var(--panel,#141d31);border:1px solid var(--line,#243154);
      border-radius:8px;padding:14px}
  .bp-tabs{display:flex;gap:8px;flex-wrap:wrap}
  .bp-tab{border:1px solid var(--line,#243154);border-radius:8px;padding:7px 14px;
      font-size:13px;color:var(--dim,#8b97b8);cursor:pointer;background:transparent;
      font-family:inherit;position:relative}
  .bp-tab:not(.locked):hover{text-decoration:underline;
      text-decoration-color:var(--accent,#3d63ff);text-underline-offset:4px}
  .bp-tab.active{background:var(--accent,#3d63ff);color:#fff;border-color:var(--accent,#3d63ff)}
  .bp-tab.locked{opacity:.4;cursor:not-allowed}
  .bp-tab .bp-count{font-size:11px;opacity:.85;margin-left:6px;font-variant-numeric:tabular-nums}
  .bp-pager{display:flex;align-items:center;justify-content:center;gap:12px;padding:0 2px;user-select:none}
  .bp-pager button{background:var(--panel-2,#1a2440);color:var(--text,#e8ecf6);
      border:2px solid var(--line,#243154);width:34px;height:34px;box-shadow:3px 3px 0 rgba(0,0,0,.5);
      font-size:12px;cursor:pointer;font-family:inherit;padding:0;
      display:flex;align-items:center;justify-content:center}
  .bp-pager button[data-dir="1"]{padding-left:2px}   /* ▶ 的字形本身偏左 1px */
  .bp-pager button:not(:disabled):hover{border-color:var(--gold,#e8c94a)}
  .bp-pager button:not(:disabled):active{transform:translate(3px,3px);box-shadow:none}
  .bp-pager button:focus-visible{outline:2px solid var(--gold,#e8c94a);outline-offset:-6px}
  .bp-pager button:disabled{opacity:.3;cursor:not-allowed;box-shadow:none}
  .bp-pager .bp-p-num{font-size:12px;color:var(--dim,#8b97b8);font-variant-numeric:tabular-nums;
      min-width:70px;text-align:center}
  .bp-grid-wrap{transition:opacity .2s steps(2,start),transform .2s steps(2,start)}   /* 換歌手逐格 (2 格); start: JS 200ms 後換內容時已經淡完 */
  .bp.switching .bp-grid-wrap{opacity:0;transform:translateX(8px)}
  .bp-grid{display:grid;grid-template-columns:repeat(8,1fr);gap:6px}
  .bp.narrow .bp-grid{grid-template-columns:repeat(4,1fr)}
  .bp-slot{aspect-ratio:4/3;border:1px solid var(--line,#243154);
      background:var(--panel-2,#1a2440);position:relative;overflow:hidden;
      display:flex;flex-direction:column;align-items:center;justify-content:center;
      background-size:cover;background-position:center;image-rendering:pixelated}
  .bp-slot.empty{opacity:.35}
  .bp-slot.empty .bp-q{font-size:var(--bp-q-size,16px);color:var(--dim,#8b97b8)}
  .bp-slot.owned{cursor:pointer;opacity:1}
  .bp-slot.owned:hover{transform:translateY(-2px);filter:brightness(1.1)}
  .bp-slot.r-N{border-color:var(--line,#243154)}
  .bp-slot.r-R{border-color:var(--accent,#3d63ff);border-width:2px}
  .bp-slot.r-SR,.bp-slot.r-LIVE{border-color:var(--gold,#e8c94a);border-width:2px}
  .bp-slot .bp-title{font-size:8px;line-height:1.3;color:var(--text,#e8ecf6);
      text-align:center;padding:0 3px;word-break:break-all;
      font-family:'JP8','JP12',monospace}
  .bp-slot .bp-line{font-size:9px;color:rgba(255,255,255,.6);margin-top:3px;
      font-family:monospace}
  /* 有 pixel-art 縮圖時, 隱藏 fallback 文字, 只留角落標 */
  .bp-slot.has-art .bp-title,.bp-slot.has-art .bp-line{display:none}
  .bp-slot .bp-live{position:absolute;top:2px;left:2px;font:10px/12px var(--sh-px10,monospace);
      color:var(--gold,#e8c94a);background:#0a0a15;padding:0 2px}
  .bp-slot .bp-dup{position:absolute;right:2px;bottom:2px;font:10px/12px var(--sh-px10,monospace);
      color:rgba(255,255,255,.9);background:#0a0a15;padding:0 2px}
  .bp-slot.filling{animation:bp-fill .16s steps(1,end)}   /* 落地: 卡飛到格子上時就是格子大小, 不再縮放; 往上跳 4px 再落定 (一格 80ms, 跟大卡登場同節奏) */
  @keyframes bp-fill{0%{transform:translateY(-4px)}50%,100%{transform:none}}
  .bp-slot.latest{box-shadow:0 0 0 2px var(--gold,#e8c94a);
      animation:bp-pulse 1s steps(1,end) 3}   /* 金框 2px / 4px 交替閃, 不漸變 */
  /* 剛收進來的那格同時是 filling 跟 latest: 原本 latest 的 animation 會蓋掉填格, 新卡那格從來沒跳過。兩個一起跑 (改的屬性不同) */
  .bp-slot.filling.latest{animation:bp-fill .16s steps(1,end),bp-pulse 1s steps(1,end) .16s 3}
  @keyframes bp-pulse{0%,100%{box-shadow:0 0 0 2px var(--gold,#e8c94a)}
      50%{box-shadow:0 0 0 4px var(--gold,#e8c94a)}}
  /* ---- 像素圖版 (opts.art): 格框 = border-image 九宮格 (slice 4 / 4px, 1 倍), 縮圖貼在框裡 72×54 ---- */
  /* 欄數看容器寬 (container query): 格子是固定 80px, 用 ResizeObserver 的話 8 欄會先把容器撐到 696, 之後永遠量不到「窄」 */
  .bp-art{container:bp/inline-size}
  .bp-art .bp-grid{grid-template-columns:repeat(8,80px);gap:8px;justify-content:center}
  @container bp (width < 696px){.bp-art .bp-grid{grid-template-columns:repeat(6,80px)}}   /* 8×80 + 7×8; 一頁 24 格 = 3 / 4 / 6 / 8 列 */
  @container bp (width < 520px){.bp-art .bp-grid{grid-template-columns:repeat(4,80px)}}   /* 6×80 + 5×8 */
  @container bp (width < 344px){.bp-art .bp-grid{grid-template-columns:repeat(3,80px)}}   /* 4×80 + 3×8 */
  .bp-art .bp-slot{box-sizing:border-box;aspect-ratio:auto;width:80px;height:62px;display:block;
      border:4px solid transparent;border-image:var(--bp-cur) 4 fill / 4px stretch;
      background:transparent 0 0 / 72px 54px no-repeat padding-box;--bp-cur:var(--bp-f-N)}   /* 一定要 border-box: 框畫在 80×62 裡面 */
  .bp-art .bp-slot.r-R{--bp-cur:var(--bp-f-R)}
  .bp-art .bp-slot.r-SR{--bp-cur:var(--bp-f-SR)}
  .bp-art .bp-slot.r-LIVE{--bp-cur:var(--bp-f-LIVE);animation:bp-live .8s steps(1,end) infinite}   /* 四角的燈每 400ms 換一條對角線亮; 不動的時候停在 LIVE (左上 + 右下亮, 跟 mock 一樣) */
  @keyframes bp-live{0%{border-image-source:var(--bp-f-LIVE)}50%{border-image-source:var(--bp-f-LIVE2)}}
  .bp-art .bp-slot.r-LIVE.filling{animation:bp-fill .16s steps(1,end),bp-live .8s steps(1,end) infinite}   /* 上面那條比 .bp-slot.filling 具體, 不寫的話 LIVE 格落地不會跳 */
  .bp-art .bp-slot.empty{opacity:1;--bp-cur:var(--bp-f-empty)}
  .bp-art .bp-slot.empty .bp-q{position:absolute;left:33px;top:22px;width:7px;height:10px;font-size:0;background:var(--bp-q)}   /* 72×54 的開口裡置中: 字身 6 格 + 右邊 1 格影子, 字身左右各空 33 (跟 mock 一樣) */
  .bp-art .bp-slot.owned:hover{filter:none}
  .bp-art .bp-slot.owned:not(.has-art){display:flex;flex-direction:column;align-items:center;justify-content:center}   /* 縮圖畫失敗時的備用: 歌名 + 句號置中在框裡 */
  /* 剛收進來的那格: 亮金框, 跟它原本稀有度的框輪流閃 3 下, 之後停在亮金框 */
  .bp-art .bp-slot.latest{box-shadow:none;border-image-source:var(--bp-f-latest);animation:bp-latest .8s steps(1,end) 3}   /* 一邊 400ms, 跟 mock 的 GIF 一樣 */
  .bp-art .bp-slot.filling.latest{animation:bp-fill .16s steps(1,end),bp-latest .8s steps(1,end) .16s 3}
  @keyframes bp-latest{0%,100%{border-image-source:var(--bp-f-latest)}50%{border-image-source:var(--bp-cur)}}
  .bp-art .bp-pager button{width:32px;height:32px;border:0;padding:0;box-shadow:none;font-size:0;color:transparent;
      background:var(--bp-pg-next_n) 0 0 / 32px 32px no-repeat;image-rendering:pixelated}
  .bp-art .bp-pager button[data-dir="-1"]{background-image:var(--bp-pg-prev_n)}
  .bp-art .bp-pager button[data-dir="1"]:not(:disabled):hover{background-image:var(--bp-pg-next_h)}
  .bp-art .bp-pager button[data-dir="-1"]:not(:disabled):hover{background-image:var(--bp-pg-prev_h)}
  .bp-art .bp-pager button[data-dir="1"]:disabled{background-image:var(--bp-pg-next_d);opacity:1}
  .bp-art .bp-pager button[data-dir="-1"]:disabled{background-image:var(--bp-pg-prev_d);opacity:1}
  .bp-art .bp-pager button:not(:disabled):active{transform:translateY(2px);box-shadow:none}   /* 圖裡下方 2px 是按鈕的厚度: 按下去 = 往下 2px */
  .bp-art .bp-pager button:focus-visible{outline-offset:2px}
  @media (prefers-reduced-motion: reduce){
    .bp *{animation:none!important;transition:none!important;transform:none!important}
  }`;
  const el = document.createElement('style');
  el.dataset.backpack = '1';
  el.textContent = css;
  document.head.appendChild(el);
}

const artistOf = songId => songId.split('-')[0];

export function createBackpack(container, opts) {
  injectStyle();
  const state = {
    active: opts.activeArtist,
    log: (opts.log || []).slice(),   // 拷一份, 只在 refresh 時更新
    slotEls: new Map(),          // identityId (on current page) -> element
    ro: null,
    page: 0,
    pageSize: opts.pageSize ?? 24,
  };

  const root = document.createElement('div');
  root.className = 'bp' + (opts.chromeless ? '' : ' chrome');
  root.innerHTML =
    `<div class="bp-tabs"></div>` +
    `<div class="bp-pager"></div>` +
    `<div class="bp-grid-wrap"><div class="bp-grid"></div></div>`;
  container.appendChild(root);
  if (opts.art) {
    root.classList.add('bp-art');
    for (const [k, u] of Object.entries(opts.art.slots)) root.style.setProperty(`--bp-f-${k}`, `url(${u})`);
    for (const [k, u] of Object.entries(opts.art.pager)) root.style.setProperty(`--bp-pg-${k}`, `url(${u})`);
    root.style.setProperty('--bp-q', `url(${opts.art.q})`);
  }
  const tabsEl = root.querySelector('.bp-tabs');
  const pagerEl = root.querySelector('.bp-pager');
  const wrapEl = root.querySelector('.bp-grid-wrap');
  const gridEl = root.querySelector('.bp-grid');

  /* ---- 收集統計 ---- */
  function ownedMap(artistId) {
    // identityId -> { count, latest: logEntry }
    const m = new Map();
    for (const e of state.log) {
      if (artistOf(e.id) !== artistId) continue;
      const cur = m.get(e.id);
      if (cur) { cur.count++; if (e.ts >= cur.latest.ts) cur.latest = e; }
      else m.set(e.id, { count: 1, latest: e });
    }
    return m;
  }

  /* ---- Tabs ---- */
  function renderTabs() {
    if (opts.showTabs === false) { tabsEl.style.display = 'none'; return; }
    tabsEl.innerHTML = '';
    for (const a of opts.artists) {
      const btn = document.createElement('button');
      btn.className = 'bp-tab' + (a.locked ? ' locked' : '') + (a.id === state.active ? ' active' : '');
      const owned = a.locked ? 0 : ownedMap(a.id).size;
      btn.innerHTML = a.locked
        ? `\u{1F512} ${a.displayName}`
        : `${a.displayName}<span class="bp-count">${owned}/${a.totalCards}</span>`;
      if (!a.locked) btn.onclick = () => {
        if (a.id === state.active) return;
        setActive(a.id);
        opts.onTabSwitch && opts.onTabSwitch(a.id);
      };
      tabsEl.appendChild(btn);
    }
  }

  /* ---- Identities (該歌手全部 slot 的 flat 順序清單, 分頁前的來源) ---- */
  function currentIdentities() {
    const songs = opts.getSongsForArtist(state.active) || [];
    const list = [];
    for (const s of songs) for (const l of s.lines) list.push({ song: s, line: l });
    return list;
  }

  /* ---- Pager ---- */
  function renderPager(total) {
    const pageSize = state.pageSize;
    const pages = Math.max(1, Math.ceil(total / pageSize));
    if (state.page >= pages) state.page = pages - 1;
    if (state.page < 0) state.page = 0;
    if (pages <= 1) { pagerEl.innerHTML = ''; pagerEl.style.display = 'none'; return; }
    pagerEl.style.display = 'flex';
    const start = state.page * pageSize + 1;
    const end = Math.min(total, (state.page + 1) * pageSize);
    pagerEl.innerHTML =
      `<button class="bp-p-btn" data-dir="-1" aria-label="上一頁" ${state.page === 0 ? 'disabled' : ''}>◀&#xFE0E;</button>` +
      `<span class="bp-p-num">${start}–${end} / ${total}</span>` +
      `<button class="bp-p-btn" data-dir="1" aria-label="下一頁" ${state.page >= pages - 1 ? 'disabled' : ''}>▶&#xFE0E;</button>`;
    // 頁碼固定寬 (照這個歌手最寬的那頁), 不然翻到第一頁 (數字比較短) 時兩顆按鈕會跟著位移。
    // 直接在頁面上量 (字型缺字會退到別的字型, canvas 量的不準); 換歌手 / refresh (字型晚到會叫) 時重量
    const numEl = pagerEl.querySelector('.bp-p-num');
    if (state.numKey !== total) {
      const probe = numEl.cloneNode();
      probe.style.cssText = 'position:absolute;visibility:hidden;min-width:0';
      pagerEl.appendChild(probe);
      let w = 0;
      for (let k = 0; k < pages; k++) {
        probe.textContent = `${k * pageSize + 1}–${Math.min(total, (k + 1) * pageSize)} / ${total}`;
        w = Math.max(w, probe.getBoundingClientRect().width);
      }
      probe.remove();
      if (w > 0) state.numKey = total;   // 量到 0 = 背包還沒顯示 (放在 display:none 裡建的): 下次畫的時候再量
      state.numW = Math.ceil(w);
    }
    numEl.style.minWidth = state.numW ? `${state.numW}px` : '';
    pagerEl.querySelectorAll('.bp-p-btn').forEach(b => {
      b.onclick = () => {
        const next = state.page + Number(b.dataset.dir);
        if (next < 0 || next >= pages) return;
        const had = document.activeElement === b, ring = had && b.matches(':focus-visible');   // 滑鼠點的不要亮框
        state.page = next;
        renderGrid();
        if (had) (pagerEl.querySelector(`.bp-p-btn[data-dir="${b.dataset.dir}"]:not(:disabled)`)
                  || pagerEl.querySelector('.bp-p-btn:not(:disabled)'))?.focus({ focusVisible: ring });
      };
    });
  }

  /* ---- Grid (每次只畫當前頁) ---- */
  function renderGrid(animateId = null) {   // animateId: 只有這格跳填格動畫
    const list = currentIdentities();
    const owned = ownedMap(state.active);
    const start = state.page * state.pageSize;
    const pageItems = list.slice(start, start + state.pageSize);
    gridEl.innerHTML = '';
    state.slotEls.clear();
    const frag = document.createDocumentFragment();
    for (const { song, line } of pageItems) {
      const id = `${song.id}#${line.i}`;
      const got = owned.get(id);
      const el = document.createElement('div');
      el.dataset.id = id;
      if (!got) {
        el.className = 'bp-slot empty';
        el.innerHTML = `<div class="bp-q">?</div>`;
      } else {
        const r = got.latest.rarity;
        const identity = { song, line, rarity: r, seed: got.latest.seed };
        // 優先要真實 pixel-art 縮圖; 沒有(或呼叫失敗)才 fallback 到 accent + 文字
        let artUrl = null;
        if (opts.renderSlotArt) {
          try { artUrl = opts.renderSlotArt(identity, got.count); } catch (e) { artUrl = null; }
        }
        el.className = `bp-slot owned r-${r}` + (id === animateId ? ' filling' : '') + (artUrl ? ' has-art' : '');
        if (artUrl) {
          el.style.backgroundImage = `url(${artUrl})`;
        } else if (opts.art) {
          el.style.backgroundColor = hexDim(song.accent);   // 只換底色: 簡寫會把 72×54 / padding-box 也蓋掉
        } else {
          el.style.background = hexDim(song.accent);
        }
        const tags = !opts.art;   // 像素圖版: LIVE 看格框跑馬燈, ×張數畫在縮圖裡 (縮圖失敗的備用格也不放角落標, 會壓到框)
        el.innerHTML =
          (tags && r === 'LIVE' ? `<div class="bp-live">LIVE</div>` : '') +
          (artUrl ? '' :
            `<div class="bp-title">${esc([...song.title].slice(0, 6).join(''))}</div>` +
            `<div class="bp-line">${opts.art   // 像素圖版的備用格: 句號跟張數照迷你卡的寫法 (第幾句 + 1, line.i 有跳號)
              ? `#${song.lines.indexOf(line) + 1}${got.count > 1 ? ` ×${got.count}` : ''}` : `#${line.i}`}</div>`) +
          (tags && got.count > 1 ? `<div class="bp-dup">×${got.count}</div>` : '');
        el.onclick = () => opts.onSlotClick && opts.onSlotClick(identity);
      }
      state.slotEls.set(id, el);
      frag.appendChild(el);
    }
    gridEl.appendChild(frag);
    renderPager(list.length);
  }

  /* ---- 導頁到某 identity 所在頁, 回傳該 slot element (若不在該歌手池 → null) ---- */
  function pageIndexOf(identity) {
    if (artistOf(identity.song.id) !== state.active) return -1;
    const id = `${identity.song.id}#${identity.line.i}`;
    const list = currentIdentities();
    return list.findIndex(({ song, line }) => `${song.id}#${line.i}` === id);
  }
  function showIdentity(identity) {
    const idx = pageIndexOf(identity);
    if (idx < 0) return null;
    const targetPage = Math.floor(idx / state.pageSize);
    if (targetPage !== state.page) {
      state.page = targetPage;
      renderGrid();
    }
    return state.slotEls.get(`${identity.song.id}#${identity.line.i}`) || null;
  }

  function hexDim(hex) {
    const v = hex.replace('#', '');
    const [r, g, b] = [0, 2, 4].map(i => parseInt(v.slice(i, i + 2), 16));
    return `rgb(${Math.round(r * 0.32 + 12)},${Math.round(g * 0.32 + 15)},${Math.round(b * 0.32 + 24)})`;
  }
  const esc = s => s.replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  /* ---- API ---- */
  function setActive(artistId) {
    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    state.active = artistId;
    state.page = 0;
    state.numKey = null;
    if (reduced) { renderTabs(); renderGrid(); return; }
    root.classList.add('switching');
    setTimeout(() => {
      renderTabs(); renderGrid();
      root.classList.remove('switching');
    }, 200);
  }

  function refresh(newLog, identity = null) {   // identity: 剛收進來的那張, 只有它那格跳落地動畫
    state.log = newLog ? newLog.slice() : state.log;
    state.numKey = null;   // 字型晚到時會 refresh: 頁碼寬度重量
    renderTabs();
    renderGrid(identity && `${identity.song.id}#${identity.line.i}`);
  }

  function highlightLatest(identity) {
    // 先跳頁到 identity 所在頁, 再加 latest pulse
    const el = showIdentity(identity);
    if (!el) return;
    for (const other of state.slotEls.values()) other.classList.remove('latest');
    el.classList.add('latest');
  }

  function destroy() {
    state.ro && state.ro.disconnect();
    root.remove();
  }

  /* ---- 響應式(以容器寬決定欄數) ---- */
  state.ro = new ResizeObserver(entries => {
    for (const e of entries)
      root.classList.toggle('narrow', !opts.art && e.contentRect.width < 640);   // 像素圖版的欄數交給 container query
  });
  state.ro.observe(container);

  renderTabs();
  renderGrid();
  return { highlightLatest, refresh, setActive, destroy, showIdentity };
}
