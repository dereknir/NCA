/* n247i.js — 像素ガラケー N247i (樣式 /css/n247i.css, 資料 /n247i.json)
 *
 *   N247i.mount(el)     首頁 hero: 一開始闔著 (外面小螢幕跑今日の一曲, 有新信就閃燈), 點一下掀開
 *   N247i.overlay()     手機上的導航: 疊在整頁上, 直接開在 MENU (site-shell 的指令列按鈕在觸控裝置上會叫這個)
 *
 * にしな = に・し・な = 2・4・7: 機型 N247i、鍵盤 2 4 7 的假名是「に し な」、撥 247 會打給にしな (電話帳裡也有),
 * 方向鍵是包著決定鍵的圓環 (上下左右), 跟鍵盤的方向鍵同一套: MENU 移動選取、清單上下移、歌詞上下捲。
 * 2:47 / 14:47 待受的時鐘會變金色。新着メール一天最多一封 (讀過就記在瀏覽器), 寄件人是手機自己 (N247i)。
 */
(function () {
  if (window.N247i) return;
  const pad = n => String(n).padStart(2, '0');
  const esc = s => String(s).replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
  // 一句歌詞的中文; 日文、中文一模一樣的 (整句英文、擬聲詞) 不再寫一次
  const zhOf = l => l.zh === l.ja ? '' : l.zh;
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  const jstDay = () => Math.floor((Date.now() + 9 * 36e5) / 864e5);
  const jstDate = () => new Date(Date.now() + 9 * 36e5).toISOString().slice(0, 10);
  const hhmm = d => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const is247 = d => (d.getHours() === 2 || d.getHours() === 14) && d.getMinutes() === 47;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
  };
  // 抓 json: 8 秒沒回就放棄 (圏外), 500 / 404 也算失敗; 失敗的 Error.name 是 'AbortError' 代表等太久
  function getJson(url) {
    const ac = new AbortController(), t = setTimeout(() => ac.abort(), 8000);
    return fetch(url, { signal: ac.signal }).then(r => { if (!r.ok) throw new Error(r.status); return r.json(); }).finally(() => clearTimeout(t));
  }
  let dataP = null;
  const loadData = () => dataP || (dataP = getJson('/n247i.json').catch(() => ({ songs: [], upcoming: [] })));

  /* ---------- 像素小圖示 ---------- */
  function bitmap(c, rows, color) {
    const g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); g.fillStyle = color;
    rows.forEach((r, y) => [...r].forEach((ch, x) => ch !== '.' && g.fillRect(x, y, 1, 1)));
    return c;
  }
  const canvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  // 標題列前面的小圖示 (8×8 放大兩倍), 跟 MENU 用同一套圖
  const titleIcon = (name, color) => { const c = bitmap(canvas(8, 8), ICONS[name], color); c.className = 'n2-ti'; c.setAttribute('aria-hidden', 'true'); return c; };
  const PICT = {
    ant: ['#.#......##', '#.#....####', '.#...######', '.#..#######', '.#..#######', '.#..#######', '.#..#######', '.#..#######'],
    mail: ['#########', '##.....##', '#.#...#.#', '#..#.#..#', '#...#...#', '#.......#', '#########'],
    bat: ['#########..', '#.##.##.###', '#.##.##.#.#', '#.##.##.#.#', '#.##.##.###', '#.......#..', '#########..'],
  };
  const ICONS = {
    lyric: ['...##...', '...###..', '...#.##.', '...#..#.', '...#....', '.###....', '####....', '.##.....'],
    full:  ['..####..', '.#....#.', '#..##..#', '#.####.#', '#.####.#', '#..##..#', '.#....#.', '..####..'],
    live:  ['.#....#.', '..#..#..', '########', '#......#', '#.####.#', '#.####.#', '#......#', '########'],
    uni:   ['...#....', '..###...', '.#####..', '#######.', '.#####..', '..###...', '...#....', '........'],
    index: ['.#####..', '#.....#.', '#.....#.', '#.....#.', '.#####..', '.....##.', '......##', '.......#'],
    star:  ['...#....', '...#....', '..###...', '#######.', '.#####..', '.##.##..', '.#...#..', '........'],
    list:  ['########', '........', '#.######', '........', '#.######', '........', '#.######', '........'],
    cam:   ['........', '..##....', '########', '#..##..#', '#.#..#.#', '#..##..#', '########', '........'],
    gacha: ['...##...', '..####..', '..#..#..', '...##...', '.##..##.', '########', '#..##..#', '.##..##.'],   // 一堆扭蛋 (上 1 下 2, 上半有色蓋、下半透明殼); 來源 art/gacha/n247i_gacha.aseprite
    how:   ['...##...', '.#.##.#.', '..####..', '###..###', '###..###', '..####..', '.#.##.#.', '...##...'],
    orbit: ['...##...', '..####..', '########', '.######.', '########', '..####..', '...##...', '........'],
    me:    ['..###...', '.#####..', '.#####..', '..###...', '........', '.#####..', '#######.', '#######.'],
  };

  /* 方向鍵: 圓環包著中間的決定鍵 (當年 N 系列的排法), 22×22 格、一格 4px, 跟外殼的輪廓同一個格子 (畫面很矮時用 18×18 格的小一號)。
     環的上下左右各是一個方向, 上面刻小三角; 按著的那一塊跟數字鍵一樣變金色 */
  const PAD_L = 22, PAD_S = 18, DIRS = { U: [0, -1], D: [0, 1], L: [-1, 0], R: [1, 0] };
  function drawPad(c, down, focus) {
    const PAD = c.width, g = c.getContext('2d'), m = PAD / 2, d2 = (x, y) => (x + .5 - m) ** 2 + (y + .5 - m) ** 2;
    const ring = (x, y) => x >= 0 && y >= 0 && x < PAD && y < PAD && d2(x, y) <= (m - .25) ** 2, btn = (x, y) => d2(x, y) <= (PAD === PAD_L ? 4 : 3) ** 2;
    const edge = (f, x, y) => !(f(x - 1, y) && f(x + 1, y) && f(x, y - 1) && f(x, y + 1));
    const side = (x, y) => { const dx = x + .5 - m, dy = y + .5 - m; return Math.abs(dx) > Math.abs(dy) ? (dx < 0 ? 'L' : 'R') : (dy < 0 ? 'U' : 'D'); };
    g.clearRect(0, 0, PAD, PAD);
    for (let y = 0; y < PAD; y++) for (let x = 0; x < PAD; x++) {
      if (!ring(x, y)) continue;
      const lit = x + y < PAD - 1, shade = x + y > PAD - 1;   // 光從左上來
      let col;
      if (btn(x, y)) col = edge(btn, x, y) ? '#3b335f' : down === 'C' ? '#e8c94a' : lit && (edge(btn, x - 1, y) || edge(btn, x, y - 1)) ? '#ffb89c' : '#ff8c69';
      else if (edge(ring, x, y)) col = '#3b335f';
      else if (side(x, y) === down) col = '#e8c94a';
      else col = lit && (edge(ring, x - 1, y) || edge(ring, x, y - 1)) ? '#ece8ff' : shade && (edge(ring, x + 1, y) || edge(ring, x, y + 1)) ? '#8279b5' : '#9d95c9';
      g.fillStyle = col; g.fillRect(x, y, 1, 1);
    }
    // 小三角: 尖端朝外, 2、4、6 格
    for (const [k, [ax, ay]] of Object.entries(DIRS)) {
      g.fillStyle = k === focus && k !== down ? '#fff3c4' : '#3b335f';
      for (let r = 0; r < 3; r++) for (let i = -1 - r; i <= r; i++) {
        const t = 2 + r;   // 離外緣幾格
        g.fillRect(ax ? (ax < 0 ? t : PAD - 1 - t) : m + i, ay ? (ay < 0 ? t : PAD - 1 - t) : m + i, 1, 1);
      }
    }
  }
  // 吊飾: 桌上那支掛在轉軸左邊的粉紅吊繩跟金色星星 (一格 4px)
  const STRAP = ['.........pp', '.......pp..', '......p....', '.....p.....', '....p......', '...p.......', '...p.......', '..p........', '..p........', '..p........', '..p........',
    '..y........', '.yhy.......', 'yhyyy......', '.yyy.......', '..y........'];
  function drawStrap(c) {
    const g = c.getContext('2d'), col = { p: '#d9507a', y: '#e8c94a', h: '#fff3c4' };
    STRAP.forEach((row, y) => [...row].forEach((ch, x) => { if (col[ch]) { g.fillStyle = col[ch]; g.fillRect(x, y, 1, 1); } }));
    return c;
  }

  /* 鍵盤 12 顆 = 選單上的 11 頁 (年表在 Live 底下) 加宇宙選單, 順序照 src/data/site-nav.json; 改選單時兩邊一起看 */
  const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '*', '0', '#'];
  const KANA = { 1: 'あ', 2: 'に', 3: 'さ', 4: 'し', 5: 'な', 6: 'は', 7: 'な', 8: 'や', 9: 'ら', 0: 'わ', '*': '', '#': '' };   // 2 4 7 = に し な
  const APPS = [
    ['lyric', '翻譯', '/translations', '#ff8c69'], ['full', '完整Live', '/live/full/', '#e8c94a'], ['live', 'Live', '/live/', '#ff8c69'],
    ['uni', '歌詞宇宙', '/lyric-universe/', '#f064a0'], ['index', '索引', '/kwic/', '#5ca8ff'], ['star', '星圖', '/star-map/', '#60e0d2'],
    ['list', 'Setlist', '/setlists/', '#e8c94a'], ['cam', '花絮', '/extras/', '#46be6e'], ['gacha', 'ガチャ', '/gacha/', '#e8c94a'],
    ['orbit', '宇宙', '/galaxy/', '#ffb347'], ['me', '關於', '/about', '#c86ef0'], ['how', '運作方式', '/about/how-nca-works/', '#b6c2e0'],
  ];

  let active = null;   // 鍵盤事件交給最近用過、而且打開著的那一支

  function build(root, { overlay = false, onClose } = {}) {
    root.classList.add('n2');
    root.innerHTML = `
      <div class="n2-shell n2-closed" role="button" tabindex="0" aria-label="打開 N247i">
        <span class="n2-cam"></span><span class="n2-led"></span>
        <div class="n2-sub"><div class="t"></div><div class="m"></div></div>
        <div class="n2-model">N247i</div><div class="n2-hint">點一下打開</div>
      </div>
      <div class="n2-open">
        <div class="n2-shell n2-top"><div class="n2-lcd">
          <div class="n2-pict"></div>
          <div class="n2-view" data-v="standby"></div>
          <div class="n2-view" data-v="menu"><div class="n2-menu"></div></div>
          <div class="n2-view n2-mail" data-v="mail"></div>
          <div class="n2-view n2-call" data-v="call"></div>
          <div class="n2-view n2-dial" data-v="dial"></div>
          <div class="n2-view n2-book" data-v="book"></div>
          <div class="n2-view n2-list" data-v="list"></div>
          <div class="n2-view n2-song" data-v="song"></div>
          <div class="n2-view n2-conn" data-v="conn"></div>
          <div class="n2-ring"><div>✉<b>新着メール 1件</b>N247i</div></div>
          <div class="n2-soft"><span></span><span></span><span></span></div>
          <i class="n2-off"></i>
        </div></div>
        <div class="n2-hinge"><i class="n2-hled"></i></div>
        <div class="n2-shell n2-bot">
          <div class="n2-dpad"><button type="button" data-k="L" aria-label="左ソフトキー"></button>
            <div class="n2-pad">
              <button type="button" data-d="U" aria-label="上"></button><button type="button" data-d="L" aria-label="左"></button>
              <button type="button" data-k="C" aria-label="決定"></button>
              <button type="button" data-d="R" aria-label="右"></button><button type="button" data-d="D" aria-label="下"></button>
            </div>
            <button type="button" data-k="R" aria-label="右ソフトキー"></button></div>
          <div class="n2-keys"></div>
          <div class="n2-brand">N247i</div>
          <div class="n2-lid" aria-hidden="true"><i class="cam"></i><i class="sub"></i></div>
        </div>
      </div>`;
    const $ = s => root.querySelector(s);
    const views = Object.fromEntries([...root.querySelectorAll('[data-v]')].map(e => [e.dataset.v, e]));
    const softEls = [...root.querySelectorAll('.n2-soft span')];
    const top = $('.n2-top');
    const phone = { root, isOpen: () => root.classList.contains('is-open'), key: null };

    // 狀態列: 天線 / 未讀 / 電池 (當年待受上方只有這些ピクト, 不會寫電信名稱)
    const pict = $('.n2-pict');
    const pAnt = bitmap(canvas(11, 8), PICT.ant, '#fff'), pMail = bitmap(canvas(9, 7), PICT.mail, '#e8c94a'), pBat = bitmap(canvas(11, 7), PICT.bat, '#fff');
    pMail.className = 'mailp';
    const sp = document.createElement('span'); sp.className = 'sp';
    pict.append(pAnt, pMail, sp, pBat);

    // MENU
    const menu = $('.n2-menu');
    let sel = 0;
    APPS.forEach(([ic, label, href, col], i) => {
      const a = document.createElement('a'); a.href = href;
      const c = bitmap(canvas(8, 8), ICONS[ic], col);
      a.append(c); a.insertAdjacentHTML('beforeend', `<span>${KEYS[i]} ${label}</span>`);
      a.addEventListener('click', e => { e.preventDefault(); if (sel !== i) pick(i); else launch(i); });
      menu.append(a);
    });
    const pick = i => { sel = i; [...menu.children].forEach((a, j) => a.classList.toggle('sel', j === i)); };
    pick(0);

    // 鍵盤
    const keys = $('.n2-keys');
    KEYS.forEach(k => {
      const b = document.createElement('button'); b.type = 'button';
      if ('247'.includes(k)) b.className = 'n247';
      b.innerHTML = `<span>${k}</span><small>${KANA[k] || ''}</small>`;
      b.addEventListener('click', () => press(k));
      keys.append(b);
    });

    let view = 'standby', ringing = false, number = '', song = null, data = { songs: [], upcoming: [] };
    // 網址上的 ?n2= 要在第一次 show() 之前先讀起來 (show 回待受時會把它清掉)
    const route = !overlay && new URLSearchParams(location.search).get('n2');
    const SOFT = {
      standby: ['メール', 'MENU', '完整Live'],
      menu: overlay ? ['検索', '選択', '閉じる'] : ['戻る', '選択', '完整Live'],
      mail: ['戻る', '', '完整Live'], call: ['', '終話', ''], dial: ['電話帳', '発信', 'クリア'], book: ['戻る', '発信', ''],
      list: ['戻る', '選択', ''], song: ['戻る', '解説', 'PC'], conn: ['', '', ''],
    };
    const RING = ['', '開く', ''];   // 新着メール 響的時候三顆鍵都是開信, 螢幕上只寫中間那顆
    function show(v, soft) {
      view = v;
      Object.entries(views).forEach(([k, e]) => e.classList.toggle('on', k === v));
      (soft || SOFT[v]).forEach((t, i) => { softEls[i].textContent = t; });
      if (!overlay && (v === 'standby' || v === 'menu')) setRoute(null);
    }

    /* ---------- App: 清單 (着うた的專輯 / 歌, ワンセグ的歌) ---------- */
    let list = null;     // { title, icon, msg, items: [{ label, sub, act }], sel, back }   icon: 標題前的像素圖示 (ICONS 的名字); msg: 項目上面的一行字 (読込中… / 失敗的原因)
    // at: 從下一層退回來的時候, 離開前選的那一列、捲到哪裡 (spot() 記的); 沒有就從第一列開始。要先 show() 才捲得動 (藏著的時候沒有高度)
    function openList(l, at) { list = { sel: at ? at.sel : 0, ...l }; show('list'); renderList(at ? at.top : 0); return list; }
    const spot = () => ({ sel: list.sel, top: views.list.scrollTop });
    function renderList(top) {
      views.list.innerHTML = `<div class="hd">${esc(list.title)}</div>` + (list.msg ? `<p class="none">${esc(list.msg)}</p>` : '') + list.items.map((it, i) =>
        `<div class="it${i === list.sel ? ' sel' : ''}" data-i="${i}"><span class="n">${i < 9 ? i + 1 : ''}</span><span class="l">${esc(it.label)}</span>${it.sub ? `<span class="s">${esc(it.sub)}</span>` : ''}</div>`).join('');
      if (list.icon) views.list.querySelector('.hd').prepend(titleIcon(list.icon, '#e8c94a'));
      if (top != null) views.list.scrollTop = top;
      views.list.querySelector('.sel')?.scrollIntoView({ block: 'nearest' });
    }
    function listMove(d) { if (!list.items.length) return; list.sel = (list.sel + d + list.items.length) % list.items.length; renderList(); }
    // 抓不到的畫面: 一行原因 + 「再試行」, 左鍵「戻る」退回上一層
    function openFail(title, e, back, retry) {
      openList({ title, msg: e && e.name === 'AbortError' ? '応答がありません（圏外？）' : '読込に失敗しました', back, items: [{ label: '再試行', act: retry }] });
    }
    views.list.addEventListener('click', e => { const it = e.target.closest('.it'); if (!it) return; active = phone; list.sel = +it.dataset.i; renderList(); list.items[list.sel].act(); });

    /* 着うた: 專輯資料夾 → 歌 → 歌詞 / 解説 (資料: /n247i/uta.json, /n247i/uta/<id>.json) */
    let utaP = null;
    const loadUta = () => utaP || (utaP = getJson('/n247i/uta.json').catch(e => { utaP = null; throw e; }));   // 失敗的不留著, 再試行才會真的再抓
    // at: 這一層要回到哪一列; up: 上一層 (專輯) 離開時在哪一列, 按「戻る」帶回去
    function openUta(albumIdx, at, up) {
      const back = albumIdx == null ? () => show('menu') : () => openUta(null, up);
      const waiting = openList({ title: '♪ 着うた', msg: '読込中…', items: [], back });
      loadUta().then(u => {
        if (list !== waiting || view !== 'list') return;   // 等的時候已經按走了, 晚到的不搶畫面
        if (albumIdx == null) {
          openList({ title: '♪ 着うた', back,
            items: u.albums.map((a, i) => ({ label: a.album, sub: `${a.year ? a.year + ' · ' : ''}${a.songs.length}曲`, act: () => openUta(i, null, spot()) })) }, at);
          setRoute('uta');
        } else {
          const a = u.albums[albumIdx];
          openList({ title: `♪ ${a.album}`, back,
            items: a.songs.map(sg => ({ label: sg.title, sub: sg.full ? '完整Live' : '', act: () => { const here = spot(); openSong(sg.id, () => openUta(albumIdx, here, up)); } })) }, at);
        }
      }, e => { if (list === waiting && view === 'list') openFail('♪ 着うた', e, back, () => openUta(albumIdx, at, up)); });
    }
    let cur = null, songMode = 'lyrics', songBack = null, songReq = 0;
    function openSong(id, back) {
      songBack = back || (() => openUta());
      const req = ++songReq;
      cur = null;   // 読込中的時候中鍵 / 右鍵沒東西可切
      views.song.innerHTML = '<div class="hd">読込中…</div>'; show('song', ['戻る', '', '']);
      const stale = () => req !== songReq || view !== 'song';   // 等的時候已經按走了 (或又開了別首), 晚到的不管
      getJson(`/n247i/uta/${id}.json`).then(d => { if (stale()) return; cur = d; songMode = 'lyrics'; renderSong(); setRoute('uta/' + id); },
        e => { if (!stale()) openFail('♪ 着うた', e, songBack, () => openSong(id, back)); });
    }
    function renderSong() {
      const d = cur;
      views.song.innerHTML = `<div class="hd">♪ ${esc(d.title)}<i>${esc(d.album)}${d.year ? ' · ' + d.year : ''}</i></div>` + (songMode === 'lyrics'
        ? (d.lines.length ? d.lines.map(l => `<div class="ln"><span class="ja">${esc(l.ja)}</span>${l.zh ? `<span class="zh">${esc(l.zh)}</span>` : ''}</div>`).join('') : '<p class="none">（インストゥルメンタル）</p>')
        : (d.note.length ? d.note.map(p => `<p>${esc(p)}</p>`).join('') : '<p class="none">（解説はまだありません）</p>'));
      views.song.scrollTop = 0;
      show('song', ['戻る', songMode === 'lyrics' ? '解説' : '歌詞', d.full ? '完整Live' : 'PC']);
    }

    const FULL = '完整 Live';
    /* ワンセグ: 可以從頭聽到尾的歌 → サイクロイド大螢幕。右邊寫專輯; 不是完整 Live 的寫它是哪一種 (留席) */
    function openSegList() {
      openList({ title: 'ワンセグ ・ Live', icon: 'live', back: () => show('menu'),
        items: data.songs.map(sg => ({ label: sg.title, sub: sg.kind === FULL ? sg.album : sg.kind, act: () => openSeg(sg) })) });
    }
    const segOf = (id, title = '') => data.songs.find(x => x.id === id) || { title, page: `/live/full/${encodeURIComponent(id)}/`, kind: FULL, id };   // 清單抓不到的時候當完整 Live 開

    /* 跳出去的頁面: 「接続中…」再走; 大型視覺化 (歌詞宇宙 / 索引 / 星圖) 用フルブラウザ */
    function connect(href, pc) {
      views.conn.innerHTML = `<div>${pc ? 'フルブラウザ' : 'iモード'}</div><b>接続中…</b><i><u></u></i>`;
      show('conn');
      setTimeout(() => { location.href = href; }, 520);
    }
    function launch(i) {
      if (i === 0) return openUta();
      if (i === 1) return openSegList();
      if (APPS[i][0] === 'orbit' && window.__shellUniverse) {   // 手機先收起來: 自己跳出來的關掉, 房間裡拿在手上的 (room.js 的 dialog) 放回桌上
        if (overlay) close(); else root.closest('dialog')?.dispatchEvent(new Event('cancel', { cancelable: true }));
        return window.__shellUniverse.open(false);
      }
      connect(APPS[i][2], i >= 3 && i <= 5);
    }

    /* 網址: 手機裡的畫面也有網址 (?n2=uta/<id>), 分享出去對方打開就直接開在那首歌 */
    function setRoute(r) {
      if (overlay) return;
      const u = new URL(location.href);
      if (r) u.searchParams.set('n2', r); else u.searchParams.delete('n2');
      if (u.href !== location.href) history.replaceState(history.state, '', u);
    }
    const daysToLive = () => {
      const today = jstDate(), next = data.upcoming.find(e => e.date >= today);
      return next ? { ev: next, days: Math.round((Date.parse(next.date) - Date.parse(today)) / 864e5) } : null;
    };
    const unread = () => store.get('n247i-mail') !== jstDate();

    /* 待受: 今日の一曲 (每天輪一首可以從頭聽到尾的歌), 歌詞像卡拉 OK 一句一句亮 */
    function buildStandby() {
      const st = views.standby;
      st.innerHTML = `<div class="n2-np-shade"></div><div class="n2-np-date"></div><div class="n2-np-clock"></div><div class="n2-np-msg"></div>
        <div class="n2-np-lyric"><span class="ja"></span><span class="zh"></span></div>
        <div class="n2-np-card"><div class="n2-np-row"></div><div class="n2-np-bar"><i></i></div><div class="n2-np-time"><span class="a">0:00</span><span>今日の一曲</span></div></div>`;
      const bg = canvas(24, 32); bg.className = 'n2-np-bg'; st.prepend(bg);
      const thumb = canvas(16, 16);
      $('.n2-np-row').append(thumb);
      if (!song) return;
      $('.n2-np-row').insertAdjacentHTML('beforeend', `<div class="n2-np-meta"><div class="n2-np-title">♪ ${esc(song.title)}</div><div class="n2-np-artist">にしな・${esc(song.album)}</div></div>`);
      if (song.cover) {
        const im = new Image();
        im.onload = () => { bg.getContext('2d').drawImage(im, 0, 0, 24, 32); thumb.getContext('2d').drawImage(im, 0, 0, 16, 16); };
        im.src = song.cover;
      }
      const ja = $('.n2-np-lyric .ja'), zh = $('.n2-np-lyric .zh'), bar = $('.n2-np-bar i'), a = $('.n2-np-time .a');
      const t0 = performance.now(), PER = 3600, n = song.lines.length;
      (function karaoke(t) {
        if (!root.isConnected) return;
        if (phone.isOpen() && view === 'standby') {
          const dt = Math.max(0, t - t0), k = Math.floor(dt / PER) % n, p = (dt % PER) / PER;
          const chars = [...song.lines[k].ja], cut = Math.ceil(chars.length * Math.min(1, p * 1.4));
          ja.innerHTML = `<i>${esc(chars.slice(0, cut).join(''))}</i>${esc(chars.slice(cut).join(''))}`;
          zh.textContent = zhOf(song.lines[k]);
          const frac = (dt % (n * PER)) / (n * PER); bar.style.width = frac * 100 + '%';
          const s = frac * n * 6; a.textContent = `${Math.floor(s / 60)}:${pad(Math.floor(s % 60))}`;
        }
        requestAnimationFrame(karaoke);
      })(t0);
    }
    function tick() {
      const d = new Date(), live = daysToLive();
      $('.n2-sub .t').textContent = hhmm(d);
      const c = $('.n2-np-clock'); if (!c) return;
      c.textContent = hhmm(d); c.classList.toggle('special', is247(d));
      $('.n2-np-date').textContent = `${d.getMonth() + 1}月${d.getDate()}日(${WD[d.getDay()]})`;
      $('.n2-np-msg').textContent = is247(d) ? '— に・し・な の時間 —' : live ? (live.days ? `ライブまであと ${live.days} 日` : '今日はライブ！') : '';
    }
    function refreshUnread() {
      const u = unread();
      $('.n2-led').classList.toggle('on', u && !overlay);
      $('.n2-hled').classList.toggle('on', u);
      pMail.classList.toggle('on', u);
      const live = daysToLive();
      $('.n2-sub .m').textContent = [song && `♪ 今日の一曲「${song.title}」`, 'N247i', u && '新着メール 1件', live && live.days && `ライブまであと ${live.days} 日`]
        .filter(Boolean).join(' ◆ ') + ' ◆';
    }

    /* 新着メール: 一天最多一封。今天的一首可以完整聽、下一場公演的日期場地和倒數 */
    function incoming() {
      if (!phone.isOpen() || !unread() || ringing || view !== 'standby') return;
      ringing = true; $('.n2-ring').classList.add('on');
      RING.forEach((t, i) => { softEls[i].textContent = t; });
      top.classList.remove('n2-shake'); void top.offsetWidth; top.classList.add('n2-shake');
    }
    function openMail() {
      ringing = false; $('.n2-ring').classList.remove('on');
      store.set('n247i-mail', jstDate()); refreshUnread();
      const live = daysToLive(), md = live && new Date(live.ev.date + 'T00:00:00Z');
      views.mail.innerHTML = `<div class="hd">From: N247i<br>Sub: 今日の一曲</div>`
        + (song ? `<p>「${esc(song.title)}」<br>${song.kind === FULL ? 'ライブ映像を' : 'ライブ映像のない部分はスタジオ音源で補い、'}最初から最後までご視聴いただけます。</p>` : '')
        + (live && live.days > 0 ? `<p><b>次回のライブ</b><br>${md.getUTCMonth() + 1}/${md.getUTCDate()}(${WD[md.getUTCDay()]}) ${[live.ev.name, live.ev.venue].filter((x, i, a) => x && a.indexOf(x) === i).map(esc).join('<br>')}<br>あと ${live.days} 日</p>` : '');
      show('mail');
    }

    /* 撥號: 待受直接按數字就開始撥 (跟真的ガラケー一樣), 決定鍵発信; 247 = にしな, 其他號碼是「現在使われておりません」 */
    function renderDial() { views.dial.innerHTML = `<div class="dl">電話番号</div><div class="num">${esc(number) || '&nbsp;'}</div>`; }
    function typeDigit(k) { if (view !== 'dial') { number = ''; show('dial'); } number = (number + k).slice(0, 16); renderDial(); }
    function clearDigit() { number = number.slice(0, -1); if (number) renderDial(); else show('standby'); }
    function placeCall() {
      if (!number) return;
      const n = number;
      views.call.innerHTML = n === '247' ? '<div>発信中…</div><div class="big">247</div><div class="kana">に し な</div>' : `<div>発信中…</div><div class="big2">${esc(n)}</div>`;
      show('call');
      setTimeout(() => {
        if (view !== 'call') return;
        if (n !== '247') { views.call.innerHTML = `<div class="big2">${esc(n)}</div><div class="ly">おかけになった電話番号は<br>現在使われておりません。</div>`; return; }
        const L = data.songs[Math.floor(Math.random() * data.songs.length)];
        const ln = L && L.lines[Math.floor(Math.random() * L.lines.length)];
        views.call.innerHTML = `<div>通話中 00:24</div><div class="big">247</div><div class="kana">に し な</div>`
          + (ln ? `<div class="ly">「${esc(ln.ja)}」<br>${zhOf(ln) ? `<span class="zh2">${esc(zhOf(ln))}</span><br>` : ''}<span class="zh2">—「${esc(L.title)}」</span></div>` : '');
      }, 1500);
    }
    function openBook() { views.book.innerHTML = '<div class="bh">電話帳</div><div class="be"><span>にしな</span><span>247</span></div>'; show('book'); }

    /* 按鍵 */
    const fullLive = () => { if (song) openSeg(song); };
    function flash(k) { const b = keys.children[KEYS.indexOf(k)]; if (!b) return; b.classList.add('hit'); setTimeout(() => b.classList.remove('hit'), 120); }
    function press(k) {
      active = phone;
      if (!phone.isOpen()) return open();
      flash(k);
      if (ringing) return openMail();
      if (view === 'menu') pick(KEYS.indexOf(k));
      else if (view === 'list' && /\d/.test(k) && +k >= 1 && +k <= list.items.length) { list.sel = +k - 1; renderList(); list.items[list.sel].act(); }
      else if (view === 'standby' || view === 'dial') typeDigit(k);
    }
    function soft(w) {
      active = phone;
      if (!phone.isOpen()) return open();
      if (ringing) return openMail();
      if (view === 'standby') { if (w === 'L') openMail(); if (w === 'C') show('menu'); if (w === 'R') fullLive(); }
      else if (view === 'list') { if (w === 'L') list.back(); if (w === 'C') list.items[list.sel]?.act(); }
      else if (view === 'song') {
        if (w === 'L') songBack();
        if (!cur) return;   // 還在読込中
        if (w === 'C') { songMode = songMode === 'lyrics' ? 'note' : 'lyrics'; renderSong(); }
        if (w === 'R') { if (cur.full) openSeg(segOf(cur.id, cur.title)); else connect(`/translations/${cur.id}/`, true); }
      }
      else if (view === 'conn') {}
      else if (view === 'menu') {
        if (w === 'C') launch(sel);
        if (overlay) { if (w === 'L') { close(); window.__shellCli?.open(); } if (w === 'R') close(); }
        else { if (w === 'L') show('standby'); if (w === 'R') fullLive(); }
      }
      else if (view === 'mail') { if (w === 'L') show('standby'); if (w === 'R') fullLive(); }
      else if (view === 'dial') { if (w === 'L') openBook(); if (w === 'C') placeCall(); if (w === 'R') clearDigit(); }
      else if (view === 'book') { if (w === 'L') show('standby'); if (w === 'C') { number = '247'; placeCall(); } }
      else if (view === 'call') show('standby');
    }
    // 方向: MENU 九宮格移動選取、清單上下移、歌詞上下捲; 其他畫面沒有作用
    function nav(d) {
      if (view === 'list') { if (d === 'U' || d === 'D') listMove(d === 'D' ? 1 : -1); }
      else if (view === 'song') { if (d === 'U' || d === 'D') views.song.scrollBy(0, d === 'D' ? 48 : -48); }
      else if (view === 'menu') pick((sel + { L: -1, R: 1, U: -3, D: 3 }[d] + APPS.length) % APPS.length);
    }
    function arrow(d) {
      active = phone;
      if (!phone.isOpen()) return open();
      if (ringing) return openMail();
      nav(d);
    }
    // 圓環: 按下去那一塊變色; 按著不放會連續 (0.4 秒後每 0.12 秒一下), 跟實體鍵一樣
    const padEl = $('.n2-pad'), padCv = canvas(PAD_L, PAD_L);
    padEl.prepend(padCv);
    let padDown = null, padFocus = null, padT = 0;
    const paintPad = () => drawPad(padCv, padDown, padFocus);
    const sizePad = n => { if (padCv.width !== n) { padCv.width = padCv.height = n; paintPad(); } };
    const release = () => { clearTimeout(padT); clearInterval(padT); if (padDown) { padDown = null; paintPad(); } };
    padEl.querySelectorAll('button').forEach(b => {
      const d = b.dataset.d || 'C';
      b.addEventListener('pointerdown', e => {
        if (e.pointerType === 'mouse' && e.button !== 0) return;
        release(); padDown = d; paintPad();
        if (d === 'C') return;
        arrow(d);
        padT = setTimeout(() => { padT = setInterval(() => arrow(d), 120); }, 400);
      });
      for (const ev of ['pointerup', 'pointerleave', 'pointercancel', 'blur']) b.addEventListener(ev, () => { if (padDown === d) release(); });   // 只放開自己 (按下另一塊時, 上一塊的 blur 晚一步才到)
      b.addEventListener('focus', () => { padFocus = b.matches(':focus-visible') ? d : null; paintPad(); });
      b.addEventListener('blur', () => { padFocus = null; paintPad(); });
      if (d !== 'C') b.addEventListener('click', e => { if (e.detail === 0) arrow(d); });   // 鍵盤 (Enter / 空白) 按的; 滑鼠、手指在 pointerdown 就動了
    });
    paintPad();
    $('.n2-open').append(drawStrap(Object.assign(canvas(11, 16), { className: 'n2-strap' })));
    root.querySelectorAll('[data-k]').forEach(b => b.addEventListener('click', () => soft(b.dataset.k)));
    $('.n2-ring').addEventListener('click', () => { active = phone; if (ringing) openMail(); });   // 通知畫面直接點也開信
    phone.key = e => {
      const k = e.key;
      if (KEYS.includes(k)) { e.preventDefault(); press(k); }
      else if (k === 'Enter') { e.preventDefault(); soft('C'); }
      else if (k === 'Backspace' && view === 'dial') { e.preventDefault(); clearDigit(); }
      else if (k === 'Escape') {
        e.preventDefault();
        if (view === 'list') list.back(); else if (view === 'song') songBack();
        else if (view === (overlay ? 'menu' : 'standby')) close(); else show(overlay ? 'menu' : 'standby');
      }
      else if (/^Arrow(Up|Down|Left|Right)$/.test(k) && (view === 'menu' || ((view === 'list' || view === 'song') && /Up|Down/.test(k)))) { e.preventDefault(); nav(k[5]); }
    };

    function open() {
      root.classList.add('is-open'); active = phone;
      if (root.contains(document.activeElement)) document.activeElement.blur();   // 焦點留在藏起來的外殼上, 下一個 Enter 會又「打開」一次
      show(overlay ? 'menu' : 'standby');
      if (!overlay) setTimeout(incoming, 2500);
    }
    function close() {
      ringing = false; $('.n2-ring').classList.remove('on');
      if (overlay) { onClose && onClose(); return; }
      root.classList.remove('is-open'); refreshUnread();
      if (active === phone) active = null;
    }
    const closedEl = $('.n2-closed');
    closedEl.addEventListener('click', open);
    closedEl.addEventListener('keydown', e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); open(); } });
    root.addEventListener('pointerdown', () => { active = phone; });

    loadData().then(d => {
      data = d; song = d.songs.length ? d.songs[jstDay() % d.songs.length] : null;
      if (song) for (const v of ['standby', 'menu', 'mail']) SOFT[v] = SOFT[v].map(t => t === '完整Live' ? song.kind.replace(' ', '') : t);   // 右鍵開今天這首: 寫它是哪一種
      if (SOFT[view] && view !== 'song' && view !== 'list') show(view, ringing && RING);   // 正在響的時候資料才到: 三顆鍵還是開信的字
      buildStandby(); tick(); refreshUnread();
      const r = route;
      if (r) {
        root.classList.add('is-open'); active = phone;
        const [app, id] = r.split('/');
        if (app === 'uta' && id) openSong(id); else if (app === 'uta') openUta();
        else if (app === 'seg' && id) { show('standby'); openSeg(segOf(id)); }
      }
    });
    const timer = setInterval(() => { if (!root.isConnected) return clearInterval(timer); tick(); }, 10000);
    show(overlay ? 'menu' : 'standby');
    phone.open = open;
    // 畫面放不下整支的時候: 螢幕維持原本大小 (像素字才不會糊), 先收型號字和邊距, 再縮按鍵的間距和高度 (假名排到數字旁邊);
    // 還不夠 (iPhone SE 的 Safari 只剩 553px) 就換小一號的方向鍵和更窄的邊 (n2-mini), 最矮 538px。
    // 連這樣都放不下 (很矮的橫向畫面) 才整支縮小。最後把位置對到整數像素。
    // spare: 按鍵縮到底還是超出時, 上下留白還能讓出來的高度。回傳: 不用縮排就放得下
    const openEl = $('.n2-open');   // 縮排用的 class 掛在這層 (root 的 class 有人在看: 開闔)
    phone.fit = (availH, availW, spare = 0) => {
      openEl.classList.remove('n2-tight', 'n2-squat', 'n2-mini');
      for (const k of ['--n2-kh', '--n2-kg', 'zoom', 'left', 'top']) root.style.removeProperty(k);
      if (!phone.isOpen()) return true;
      const over = () => root.offsetHeight - availH, whole = over() <= 0;
      const keyH = min => {   // 四列按鍵平分超出的高度, 最矮 min
        root.style.removeProperty('--n2-kh');
        const kh = Math.max(min, 44 - 2 * Math.ceil(Math.max(0, over()) / 8));
        root.style.setProperty('--n2-kh', kh + 'px');
        openEl.classList.toggle('n2-squat', kh < 44);
      };
      if (over() > 0) openEl.classList.add('n2-tight');
      if (over() > 0) { root.style.setProperty('--n2-kg', '4px'); keyH(24); }
      if (over() > spare) { openEl.classList.add('n2-mini'); keyH(28); }   // 上下兩列共用 4px 的框, 28px 裡有 24px 點得到
      sizePad(openEl.classList.contains('n2-mini') ? PAD_S : PAD_L);
      const z = Math.min(1, (availH + spare) / root.offsetHeight, availW / root.offsetWidth);
      if (z < 1) root.style.zoom = z.toFixed(3);
      // 用 left / top, 不用 translate: Safari 在 translate 是 0.5px 的時候, 外殼 (border-image) 的接縫會露出細線
      const r = root.getBoundingClientRect(), q = z < 1 ? +z.toFixed(3) : 1;
      root.style.left = `${(Math.round(r.left) - r.left) / q}px`; root.style.top = `${(Math.round(r.top) - r.top) / q}px`;
      return whole;
    };
    return phone;
  }

  /* ワンセグ: 螢幕轉 90 度變成橫的大螢幕 (サイクロイド), 裡面是播放頁的精簡版 (完整 Live 或留席那一頁加 ?embed=1)
     手機直拿的時候不轉, 直接全螢幕 */
  let tv = null;
  function openSeg({ id, title, page, kind }) {
    closeSeg();
    // <dialog> (showModal): 背後的頁面點不到、Tab 不會跑出去, 關掉時焦點回到按下ワンセグ的那顆鍵
    tv = document.createElement('dialog'); tv.className = 'n2-tv'; tv.setAttribute('aria-label', `ワンセグ ${kind}`);
    tv.innerHTML = `<div class="n2-tv-set"><div class="n2-tv-bar"><span>ワンセグ ・ ${esc(kind)}「${esc(title)}」</span>
        <button type="button" class="n2-tv-x">◀ 戻る</button></div>
      <div class="n2-tv-screen"><iframe title="${esc(kind)}「${esc(title)}」" src="${esc(page)}?embed=1" allow="autoplay; encrypted-media"></iframe></div></div>`;
    tv.querySelector('.n2-tv-bar span').prepend(titleIcon('live', '#3b335f'));
    document.body.append(tv);
    tv.tabIndex = -1;
    tv.showModal();
    tv.focus();   // 打開時焦點放在電視本身 (不是「戻る」上, 不會一打開就框一圈); Tab 再到按鈕
    tv.addEventListener('cancel', e => { e.preventDefault(); closeSeg(); });   // Esc
    const fr = tv.querySelector('iframe');
    fr.addEventListener('load', () => fr.classList.add('on'));
    tv.querySelector('.n2-tv-x').addEventListener('click', closeSeg);
    tv.addEventListener('click', e => { if (e.target === tv) closeSeg(); });
    requestAnimationFrame(() => tv && tv.classList.add('on'));
    const u = new URL(location.href);
    if (!document.querySelector('.n2-overlay')) { u.searchParams.set('n2', 'seg/' + id); history.replaceState(history.state, '', u); }
  }
  function closeSeg() {
    if (!tv) return;
    tv.close(); tv.remove(); tv = null;
    const u = new URL(location.href);
    if (u.searchParams.get('n2')?.startsWith('seg/')) { u.searchParams.delete('n2'); history.replaceState(history.state, '', u); }
  }

  addEventListener('keydown', e => {
    if (tv) return;   // 電視開著: Esc 由它自己的 <dialog> 處理, 手機不搶鍵
    if (!active || !active.isOpen() || !active.root.isConnected) return;
    if (e.metaKey || e.ctrlKey || e.altKey || e.isComposing) return;
    const t = e.target;
    if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    // 焦點在頁面其他地方 (例如某個連結) 時不搶按鍵, 不然 Enter 會被吃掉; 焦點在手機外面那層 <dialog> 上算手機的
    if (t && t !== document.body && !active.root.contains(t) && t !== active.root.closest('dialog')) return;
    active.key(e);
  });

  window.N247i = {
    mount(el) { return build(el); },
    // 手機上的導航: 疊一層, 直接開在 MENU; 關掉時把畫面還回去
    overlay() {
      // <dialog> (showModal): 背後的頁面點不到、Tab 不會跑出去, 關掉時焦點回到打開它的按鈕
      const wrap = document.createElement('dialog'); wrap.className = 'n2-overlay';
      wrap.setAttribute('aria-label', 'N247i 選單'); wrap.tabIndex = -1;
      const host = document.createElement('div'); wrap.append(host);
      document.body.append(wrap);
      const prevOverflow = document.documentElement.style.overflow;
      document.documentElement.style.overflow = 'hidden';
      let close = () => {
        if (!wrap.isConnected) return;
        wrap.close(); wrap.remove();
        document.documentElement.style.overflow = prevOverflow;
        if (active === phone) active = null;
      };
      const phone = build(host, { overlay: true, onClose: () => close() });
      wrap.addEventListener('click', e => { if (e.target === wrap) close(); });   // close 下面會換成連 resize 一起拆的版本
      wrap.addEventListener('cancel', e => { e.preventDefault(); close(); });   // 手機沒接走的 Esc (例如焦點在別的地方)
      wrap.showModal();
      phone.open();
      wrap.focus();   // 焦點放在這層上, 方向鍵、數字鍵直接給手機
      // 手機螢幕放不下整支就縮按鍵 (phone.fit), 鍵盤不會被切掉
      const fit = () => phone.fit(innerHeight - 16, innerWidth - 24, 8);
      fit(); addEventListener('resize', fit);
      const off = close; close = () => { removeEventListener('resize', fit); off(); };
      return phone;
    },
  };
})();
