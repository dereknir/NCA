"""滿是紅球的浴缸 (クランベリージャムをかけて) — 立體轉盤規格。

實體設計
- 浴缸: 白色琺瑯貓腳浴缸, 平面是圓角長橢圓 (超橢圓 p=2.6), 長 ~92 格、前後寬 ~44 格 (長:寬 ≈ 2:1)。
  缸身從上往下收窄 (每一列的半長讀原圖寬度, 前後半寬 = 0.47 × 半長), 缸口一圈往外捲的厚邊, 缸是空心的。
  內壁、底面淺灰 (#d0d8dc), 外壁米白 (#f4f0e8), 外壁兩條細灰腰線繞一整圈, 捲邊頂上白色亮線、下緣一條灰線。
  四隻貓腳 (淺灰, 往外斜), 後兩隻跟前兩隻同 X、往後 20 格。
- 紅球堆: 一座前後對稱的小山, 山頂在缸的正中間。
  - 每顆球都是同一個 9×9 的球 (跟原圖一模一樣: #c8501e 外框、#e8603a 或 #f08a5a 本色、左上一格 #ffb08a 亮點),
    做成永遠朝著鏡頭的圖 (billboard), 所以從哪個角度看都是一顆乾淨的圓球, 亮點永遠在左上 (房間的光在左上前方)。
  - 每顆球底下還有一顆一樣大的實心球 (深紅 #c8501e) 負責擋住後面的球: 被前面的球擋住的地方不畫。
  - 正面 18 顆照原圖位置, 越下面越靠前 (離中線往前 2–14 格); 背面是同一批球前後鏡像 (球本身前後一樣, 可以鏡像),
    0° 時會露出來的就往下沉一點, 沉不下去就拿掉; 缸口那一圈另外鋪一層球 (球心在缸口上 1.5 格), 一樣要躲在正面球後面。
  - 球堆裡面是實心的深紅核 (#c8501e, 自己的光), 從球縫看進去是深紅的陰影, 不會看穿到缸底。
  - 原圖的球堆下面露出一條缸的內壁 (第 47–52 列的淺灰) 和後緣的捲邊 (球縫裡的白線):
    0° 那些格子的光線上不放核, 所以正面看得到內壁; 這條空隙只在正面附近看得到 (315°/45° 會看到那條灰內壁, 跟原圖一致),
    兩側和背面被球和核擋住。球縫裡露出的那一小段後緣捲邊 (第 44–46 列, 約 40 格) 改讓核補起來, 第 0 格那幾格變成球縫深紅,
    換來背面不會從球堆中間看穿到前緣的白邊。
  - 核和每顆實心球用 set_glow(0.01) 讓每個角度都是同一個深紅 (不會亮暗出褐色碎點); 核離缸內壁留 1.5 格, 不會從缸壁透出來。
  - 前半圈的內壁 (朝後) 是深紅: 從背面、斜後方透過球縫看到的是陰影, 不是白缸。
  - 後坡再補幾顆躺在核上的球: 0° 時露在原圖球外的每一格都要被前面的核或缸擋住才放。
  - 限制: 原圖的球堆上方有透空的縫、下面露內壁, 所以後坡不能堆得比正面高; 背面看到的是原圖那批球的背後 + 一圈深紅的球縫。
- 各面: 正面 = 原圖; 左右兩端 (90/270) = 缸的圓頭 + 捲邊 + 前後兩隻腳 + 冒出缸口的球山側面;
  背面 (180) = 白缸外壁、腰線、兩隻後腳, 上面是球山的後坡 (一顆顆完整的球, 兩種橘交錯)。
- 補畫 90/180/270 只修缸身: 原圖外框灰線被貼到缸頭上的那一圈改回 tub_col 的顏色。
"""
import math
from PIL import Image
from parts import *
from paintkit import *

BALLS = {'#c8501e', '#e8603a', '#f08a5a', '#ffb08a'}
KW = dict(phi=12, smooth=3, keep=0.5)
G = {}

XC = 47.0          # 浴缸中心 X
PEX = 2.6          # 平面超橢圓指數
KC = 0.47          # 前後半寬 / 半長
R = 4.5            # 球半徑 (9 格)
Y_TOP = 49.0       # 缸口頂 (立體 Y)
Y_BOT = 78.6       # 缸底
FZ = 10.0          # 貓腳離中線前後幾格
OCC = R + 0.6      # 球的圖被擋住的門檻 (自己那顆實心球不會擋到自己)
TPL = ['..ddddd..', '.dbbbbbd.', 'dbhbbbbbd', 'dbbbbbbbd', 'dbbbbbbbd',
       'dbbbbbbbd', 'dbbbbbbbd', '.dbbbbbd.', '..ddddd..']


def ball_img(col):
    im = Image.new('RGBA', (9, 9))
    cm = {'d': '#c8501e', 'h': '#ffb08a', 'b': col}
    for r, row in enumerate(TPL):
        for k, ch in enumerate(row):
            if ch != '.':
                h = cm[ch]; im.putpixel((k, r), (int(h[1:3], 16), int(h[3:5], 16), int(h[5:7], 16), 255))
    return im


def disc(x0, y0):
    return {(x0 + k, y0 + r) for r, row in enumerate(TPL) for k, ch in enumerate(row) if ch != '.'}


def build(b):
    Zc = b.Zc
    a_im = b.a
    hexs = lambda x, y: '#%02x%02x%02x' % tuple(a_im[y, x, :3])
    # ---- 缸身每一列的半長: 讀原圖 (只看缸的顏色) ----
    tubc = {'#f4f0e8', '#d0d8dc', '#9aa8ae', '#ffffff'}
    half = {}
    for r in range(44, 81):
        xs = [x for x in range(96) if a_im[r, x, 3] and hexs(x, r) in tubc]
        if xs: half[r] = (max(xs) - min(xs) + 1) / 2
    def a_of(Y):
        r = int(math.floor(b.ys_of(Y, Zc)))
        r = min(max(r, 49), 80)
        return half.get(r, 30) + 1.0
    X, Yv, Z = b.X, b.Yv, b.Z
    A_ = np.zeros(X.shape, np.float32)
    for j in range(X.shape[1]):
        A_[:, j, :] = a_of(j + .5)
    Cc = A_ * KC
    s = (np.abs(X - XC) / A_) ** PEX + (np.abs(Z - Zc) / Cc) ** PEX
    shell = (s <= 1) & (Yv >= Y_TOP) & (Yv < Y_BOT)
    Ai, Ci = A_ - 4.0, Cc - 4.0
    si = (np.abs(X - XC) / Ai) ** PEX + (np.abs(Z - Zc) / Ci) ** PEX
    cav = (si <= 1) & (Yv < Y_BOT - 3)
    shell &= ~cav

    def tub_col(x, Y, z, n):
        aa = a_of(Y); cc = aa * KC
        so = (abs(x - XC) / aa) ** PEX + (abs(z - Zc) / cc) ** PEX
        if Y > Y_BOT - 1.2: return '#d0d8dc'
        if so < 0.86 and Y > Y_TOP + 1.2:
            # 前半圈的內壁 (朝後, 0° 看不到): 只有從背面、斜後方透過球縫看得到, 是球堆的陰影 → 深紅
            sin_ = (abs(x - XC) / (aa - 3.0)) ** PEX + (abs(z - Zc) / (cc - 3.0)) ** PEX
            return '#c8501e' if (z > Zc + 4 and sin_ <= 1 and n is not None and n[2] < -.2) else '#d0d8dc'
        if Y < Y_TOP + 1.3: return '#ffffff'
        if Y < Y_TOP + 3.3: return '#f4f0e8'
        if Y < Y_TOP + 4.3: return '#9aa8ae'
        if abs(Y - 67.0) < .55 or abs(Y - 73.6) < .55: return '#d0d8dc'
        return '#f4f0e8'
    b.tub = b.add('tub', np.zeros((96, 96), bool), shell, zc=Zc, hidden=tub_col)
    b.set_outline(b.tub, '#9aa8ae')

    # ---- 四隻貓腳 ----
    feet = []
    for (xa, xb) in ((19.5, 17.5), (73.5, 75.5)):
        for zo in (FZ, -FZ):
            p0 = b.P(xa, 79.0, FZ); p1 = b.P(xb, 87.6, FZ)
            p0 = (p0[0], p0[1], Zc + zo); p1 = (p1[0], p1[1], Zc + zo)
            p = b.cyl3d(p0, p1, 3.8, color="#d0d8dc", r1=3.7)
            b.set_outline(p, '#9aa8ae'); feet.append(p)

    # ---- 原圖那 18 顆球 (左上角 x0, y0; 本色) ----
    H = [(x, y) for y in range(96) for x in range(96) if a_im[y, x, 3] and hexs(x, y) == '#ffb08a']
    orig = [(hx - 2, hy - 2, hexs(hx + 1, hy + 1)) for hx, hy in H]
    U = set()
    for x0, y0, _ in orig: U |= disc(x0, y0)
    balls = []        # (X, Y, Z, 本色, 是不是原圖的球)
    for x0, y0, col in orig:
        zoff = 2.0 + (y0 - 20) * 0.5
        if (x0, y0) == (66, 28): zoff = 2.0 + (33 - 20) * 0.5 + 1.0   # 原圖這顆壓在 (61,33) 上面
        balls.append((*b.P(x0 + 4.5, y0 + 4.5, zoff), col, True))

    def ok0(x3, Y3, z3):
        """0° 時整顆落在原圖的球裡, 而且在每顆跟它重疊的原圖球後面 (實心球才不會擋到原圖球)"""
        sx, sy = b.to_spr(x3, Y3, z3)
        if not disc(int(round(sx - 4.5)), int(round(sy - 4.5))) <= U: return False
        for i in range(len(orig)):
            ox, oY, oz = balls[i][:3]
            pu, pv = b.to_spr(ox, oY, oz)
            if (sx - pu) ** 2 + (sy - pv) ** 2 < 9.5 ** 2 and z3 > oz - 1.0: return False
        return True

    # 其他的球: 缸口範圍內六角格的每一欄, 找最高、0° 又躲得住的位置 (球山的後坡、兩側自然往下)
    ri = 0
    for li, zg in enumerate(np.arange(Zc - 18, Zc + 18.1, 7.4)):
        off = 4.3 if li % 2 else 0.0
        for xg in np.arange(XC - 42 + off, XC + 42, 8.6):
            aT = a_of(Y_TOP + 2) - 3 - R * .6; cT = aT * KC
            if (abs(xg - XC) / aT) ** PEX + (abs(zg - Zc) / cT) ** PEX > 1: continue
            ri += 1
            for Yc in np.arange(Y_TOP - 34, Y_TOP + 1.01, 0.5):
                if not ok0(xg, Yc, zg): continue
                if any((xg - q[0]) ** 2 + (Yc - q[1]) ** 2 + (zg - q[2]) ** 2 < 7.6 ** 2 for q in balls): continue
                balls.append((xg, Yc, zg, '#f08a5a' if ri % 3 == 0 else '#e8603a', False)); break

    # ---- 每顆球: 底下一顆實心深紅球 (擋後面的球) ----
    pids = []
    for x3, Y3, z3, col, _ in balls:
        p = b.sphere3d((x3, Y3, z3), R - 0.3, '#c8501e')
        b.set_glow(p, 0.01); b.set_outline(p, '#c8501e'); pids.append(p)   # 發光 0.01 = 每個角度都是同一個深紅 (不會亮暗成一塊塊褐色)
    # ---- 實心核: 每一欄頂 = 附近球心往下 1.5 格、往外坡度 0.7; 至少到缸口下 3 格 ----
    gx, gz = X[:, 0, :], Z[:, 0, :]
    top = np.full(gx.shape, Y_TOP + 3.0)
    for x3, Y3, z3, _, _ in balls:
        top = np.minimum(top, Y3 + 1.5 + 1.5 * np.hypot(gx - x3, gz - z3))
    s4 = (np.abs(X - XC) / (A_ - 5.5)) ** PEX + (np.abs(Z - Zc) / (Cc - 5.5)) ** PEX
    core = cav & (s4 <= 1) & (Yv >= top[:, None, :]) & (b.occ == 0)   # 離內壁留 1.5 格, 不會從缸壁的縫透出來
    b.core = b.add('core', np.zeros((96, 96), bool), core, zc=Zc, hidden=('plain', '#c8501e'))
    b.set_glow(b.core, 0.01); b.set_outline(b.core, '#c8501e')

    b.dropped = b.clip_to_sprite(grow=0, keep=())
    # ---- 0° 時落在「不是球」的原圖格子上的核、實心球格子拿掉 (正面要看得到內壁和後緣捲邊) ----
    redset = set(pids) | {b.core}
    # 球縫裡露出的那一小段後緣捲邊 (第 44–46 列, x 30–57): 讓核把它補起來 (第 0 格那幾格變成球縫的深紅),
    # 不然那條光線一路挖到缸後緣, 從背面看會從球堆中間看穿到前緣的白邊
    U2 = U | {(x, y) for y in range(44, 47) for x in range(30, 58) if a_im[y, x, 3] and hexs(x, y) in ('#9aa8ae', '#ffffff')}
    xs, Ys, zs = np.nonzero(b.occ > 0)
    pid = b.occ[xs, Ys, zs] - 1
    sel = np.isin(pid, list(redset))
    xs, Ys, zs = xs[sel], Ys[sel], zs[sel]
    foot = []                      # 每個紅格 0° 時蓋到的原圖格 (中心 ± 0.45)
    for dx in (-.45, .45):
        for dy in (-.45, .45):
            u, v = b.to_spr(xs + .5 + dx, Ys + .5 + dy, zs + .5)
            foot.append(np.floor(v).astype(int) * 96 + np.floor(u).astype(int))
    removed = 0
    for it in range(30):
        axis, vshift = b.framing(b.occ)
        badpix = set()
        for u, v, key in b.hit_pass(b.occ, 0, axis, vshift):
            sx, sy = u - int(S / 2 - math.floor(axis[0])), v - int(S / 2 + vshift - b.y0)
            if (sx, sy) in U2: continue
            if int(b.occ[key]) - 1 in redset: badpix.add(sy * 96 + sx)
        if not badpix: break
        bp = np.array(sorted(badpix))
        kill = np.zeros(len(xs), bool)
        for f in foot: kill |= np.isin(f, bp)
        kill &= b.occ[xs, Ys, zs] > 0
        b.occ[xs[kill], Ys[kill], zs[kill]] = 0; removed += int(kill.sum())
    bad = np.zeros(1); bad[0] = removed
    print('球', len(balls), '(原圖', len(orig), ') 修邊', b.dropped, '拿掉紅格', int(bad.sum()))

    # ---- 0° 被球的圖蓋住的格子: 原圖色改成底下真正的顏色 (不然球的花紋會烙在核、缸上, 轉開就是一塊塊) ----
    tc = np.array([0.0, -math.sin(b.phi), math.cos(b.phi)])      # 0° 朝鏡頭的方向
    def fix_col():
        axis, vshift = b.framing(b.occ); dep = {}
        for u, v, key in b.hit_pass(b.occ, 0, axis, vshift):
            sx, sy = u - int(S / 2 - math.floor(axis[0])), v - int(S / 2 + vshift - b.y0)
            dep[(sx, sy)] = float(np.dot(np.array(key) + .5, tc))
            if (sx, sy) not in U2: continue
            p = int(b.occ[key]) - 1
            if p == b.tub: b.col[(sx, sy)] = tub_col(key[0] + .5, key[1] + .5, key[2] + .5, None)
            elif p in feet: b.col[(sx, sy)] = '#d0d8dc'
            else: b.col[(sx, sy)] = '#c8501e'
        return dep
    dep = fix_col()

    # ---- 後坡再鋪一層球: 躺在核的表面上; 0° 時露在原圖球外面的每一格都要被前面的東西 (核、缸) 擋住 ----
    redm = np.isin(b.occ - 1, list(redset))
    colany = redm.any(axis=1)
    ytop = np.where(colany, np.argmax(redm, axis=1), 999)
    extra = 0; rej = [0, 0, 0]
    for li, zg in enumerate(np.arange(Zc - 19, Zc + 19.1, 7.0)):
        off = 4.0 if li % 2 else 0.0
        for xg in np.arange(XC - 44 + off, XC + 44, 8.0):
            i, k = int(xg), int(zg)
            if not (0 <= i < ytop.shape[0] and 0 <= k < ytop.shape[1]) or ytop[i, k] > 200: rej[0] += 1; continue
            got = None
            aT = a_of(Y_TOP + 2) - 3 - R * .6; cT = aT * KC
            if (abs(xg - XC) / aT) ** PEX + (abs(zg - Zc) / cT) ** PEX > 1: continue
            for Yc in np.arange(ytop[i, k] - 1.0, min(ytop[i, k] + 4.01, Y_TOP - 0.99), 0.5):
                if any((xg - q[0]) ** 2 + (Yc - q[1]) ** 2 + (zg - q[2]) ** 2 < 7.6 ** 2 for q in balls): rej[1] += 1; continue
                sx, sy = b.to_spr(xg, Yc, zg)
                wa = float(np.dot([xg, Yc, zg], tc))
                if any(px not in U and dep.get(px, -1e9) <= wa + OCC + 1.0 for px in disc(int(round(sx - 4.5)), int(round(sy - 4.5)))):
                    rej[2] += 1; continue
                if any((sx - pu) ** 2 + (sy - pv) ** 2 < 9.5 ** 2 and zg > oz - 1.0
                       for (pu, pv), oz in ((b.to_spr(*balls[oi][:3]), balls[oi][2]) for oi in range(len(orig)))): continue
                got = Yc; break
            if got is None: continue
            Yc = got
            extra += 1
            balls.append((xg, Yc, zg, '#f08a5a' if extra % 3 == 0 else '#e8603a', False))
            p = b.sphere3d((xg, Yc, zg), R - 0.3, '#c8501e')
            b.set_glow(p, 0.01); b.set_outline(p, '#c8501e')
    dep = fix_col()
    print('後坡加球', extra, rej)

    # ---- 球的圖: 後面的先畫, 原圖 18 顆最後畫 (0° 時照原圖疊) ----
    imgs = {c: ball_img(c) for c in ('#e8603a', '#f08a5a')}
    order = sorted(range(len(balls)), key=lambda i: (balls[i][4], balls[i][2]))
    for i in order:
        x3, Y3, z3, col, _ = balls[i]
        b.billboards.append(dict(img=imgs[col], anchor=(x3, Y3, z3), pivot=(4.5, 4.5), occlude=OCC))

    m = b.mask; inner = m.copy()
    inner[1:-1, 1:-1] = m[1:-1, 1:-1] & m[:-2, 1:-1] & m[2:, 1:-1] & m[1:-1, :-2] & m[1:-1, 2:]
    rim = m & ~inner
    rim[:, 1:] |= rim[:, :-1]; rim[:, :-1] |= rim[:, 1:]
    G.update(rim=rim & m, tub_col=tub_col, tub=b.tub, balls=[q[:3] for q in balls], red=set(redset) | set(range(len(b.parts))) - {b.tub} - set(feet))


def side_view(tmpl, ctx):
    """90 / 180 / 270:
    - 缸身: 原圖外框那一圈灰線被貼到缸頭上的格子改回 tub_col 的顏色
    (球堆的核不畫花紋: 畫上去的球在斜角會變形成一塊塊, 留一色深紅當球縫的陰影最乾淨)"""
    a = A(tmpl); h = hits(ctx); b = ctx['b']; done = np.zeros(a.shape[:2], bool)
    part, X, Y, Z, N = h['part'], h['X'], h['Y'], h['Z'], h['N']
    for v, u in zip(*np.nonzero(part == G['tub'])):
        sx, sy = b.to_spr(X[v, u], Y[v, u], Z[v, u])
        sx, sy = int(math.floor(sx)), int(math.floor(sy))
        if not (0 <= sx < 96 and 0 <= sy < 96 and G['rim'][sy, sx] and Z[v, u] > b.Zc): continue
        a[v, u] = H(G['tub_col'](X[v, u], Y[v, u], Z[v, u], N[v, u])); done[v, u] = True
    snap(a, ctx, where=done)
    return IMG(a)


VIEWS = {90: side_view, 180: side_view, 270: side_view}
