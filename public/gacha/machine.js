/**
 * gacha/machine.js — 扭蛋機場景: 把機台、旋鈕、扭蛋的 sprite (public/gacha/art/) 疊成一張 ImageData。純 JS, 不碰 DOM。
 * 版面數字照 art/gacha/machine.aseprite / capsule_open.aseprite (改圖要一起改)。
 *
 * 位置和大小一律用「格」寫 (一格 = 原本的 1 點, 網頁 4px)。圖是細的, 一格切成 S×S 個點: 2.5 (螢幕放大 125% 的倍數) 或 2。S 看圖的寬度算, 換圖不用改這裡。
 * 位置乘 S 之後落在半點的 (單數格 × 2.5) 一律四捨五入到整點, 產圖的程式也是同一個收法。
 *
 * 場景 160×148: 機台 88×140 置中, 右邊那塊地板給滾出來的扭蛋開蛋 (左邊同寬留空, 待機時機台才在正中間)。
 * 疊法 (由下往上): interior → pile (轉旋鈕時整層晃, 切在窗洞裡) → [取物口裡的扭蛋, 切在洞裡] → body → overlay → 旋鈕
 *                 → [滾出來的扭蛋] → 紙花 → [開蛋]
 */
export const SCENE_W = 160, SCENE_H = 148;
export const MX = 36, MY = 4;                         // 機台左上角
const MW = 88;
const WIN = [MX + 7, MY + 28, MX + 80, MY + 77];      // 窗洞往外多一格 (含頭含尾): 多的那圈被機身的框蓋住, 晃的時候邊邊才不會空掉
const HOLE = [MX + 50, MY + 95, MX + 77, MY + 119];   // 取物口的洞, 上左右多一格 (被框蓋住)
export const CHUTE = [MX + 52, MY + 97];              // 取物口裡的扭蛋左上角 (art_machine.CHUTE_CAP)
export const KNOB_AT = [MX + 10, MY + 86], KNOB = 36;
export const FLOOR_Y = MY + 139 - 23;                 // 地板上的扭蛋左上角 y: 底邊跟機台腳同一列
const CAP = 24, OPEN = 40, OPEN_BX = 12, OPEN_BY = 16;
export const KNOB_MS = 90;                            // knob_turn.gif: 4 格 = 半圈
export const OPEN_MS = [80, 40, 70, 70, 70, 70, 70, 400];   // capsule_open.gif
export const OPEN_GLOW = 3;                           // 開蛋第幾格光最寬 (紙花從這格飛出來)
export const CAP_COLORS = 5;                          // capsule.png 由左到右: 顏色 c 的朝向 d 在第 c*8+d 格
export const CAP_LIGHT = [[217, 80, 122], [126, 224, 176], [242, 155, 74], [92, 168, 255], [157, 149, 201]];   // 每色的本色 (art_capsule.CAPS)
export const CONFETTI = [[232, 201, 74], [255, 210, 122], [255, 243, 196], [236, 232, 255]];   // 色盤裡的金 / 淺金 / 米白 / 白

// 演出路徑 (場景座標)。轉旋鈕時窗裡的扭蛋堆每格的位移:
export const JIGGLE = [[1, 0], [0, -1], [-1, 0], [0, 1], [1, -1], [-1, 0], [0, -1], [0, 0]];
export const DROP = [-18, -12, -6, 0];                // 取物口裡往下掉 (洞上面被機身擋住)
// 跳出取物口再滾到地板: [x, y, 朝向]。滾 1/8 圈 ≈ 9 格 (直徑 24); 空中 6 格 + 落地 + 滾 2 格, 朝向剛好轉一圈回到蓋子朝上 (開蛋第一格)。
// 落地那格朝向不變 (撞地), 但水平照空中的速度往前 5 格, 不會在落地時幾乎停住再突然加速; 之後 7、6 格慢慢停
export const HOP = [[3, -6, 1], [7, -9, 2], [11, -8, 3], [14, -3, 4], [17, 5, 5], [20, 13, 6]]
  .map(([dx, dy, d]) => [CHUTE[0] + dx, CHUTE[1] + dy, d])
  .concat([[MX + 77, FLOOR_Y, 6], [MX + 84, FLOOR_Y, 7], [MX + 90, FLOOR_Y, 0]]);
export const HOP_MS = [40, 40, 40, 40, 40, 40, 60, 80, 110];

// sheet 第 i 張 (每張 w×h 格) 貼到 dst 的 (dx, dy); clip = [x0, y0, x1, y1] 含頭含尾。alpha 不到 255 的是玻璃反光和框的影子: 照比例跟底下混
function blit(dst, sheet, S, i, w, h, dx, dy, clip = null) {
  const R = v => Math.round(v * S), W = w * S, H = h * S, X0 = R(dx), Y0 = R(dy), sx = i * W;
  const [x0, y0, x1, y1] = clip ? [R(clip[0]), R(clip[1]), R(clip[2] + 1) - 1, R(clip[3] + 1) - 1] : [0, 0, dst.width - 1, dst.height - 1];
  const sd = sheet.data, dd = dst.data;
  for (let y = Math.max(0, y0 - Y0); y < H && Y0 + y <= y1; y++) for (let x = Math.max(0, x0 - X0); x < W && X0 + x <= x1; x++) {
    const s = (y * sheet.width + sx + x) * 4, a = sd[s + 3];
    if (!a) continue;
    const d = ((Y0 + y) * dst.width + X0 + x) * 4, k = a / 255;
    for (let c = 0; c < 3; c++) dd[d + c] = a === 255 ? sd[s + c] : dd[d + c] * (1 - k) + sd[s + c] * k;
    dd[d + 3] = 255;
  }
}

/** 這套圖一格切成幾點 (2.5 或 2) */
export const artScale = art => art.machine.width / (4 * MW);

/**
 * s = { knob: 0..3, pile: [dx, dy],
 *       cap:  null | { x, y, d (朝向 0..7), color, inChute },   inChute = 還在取物口裡 (畫在機身後面、切在洞裡)
 *       open: null | { x, y, frame (0..7), color },              x, y = 扭蛋本體左上角 (跟 cap 同一套座標)
 *       confetti: [{ x, y, c }] }
 */
export function paintMachine(img, art, s) {
  img.data.fill(0);
  const S = artScale(art), layer = k => blit(img, art.machine, S, k, MW, 140, MX, MY);
  layer(0);
  const [jx, jy] = s.pile.map(v => Math.trunc(v * S) / S);   // 晃 1 格 = 2 個點, 左右一樣多
  blit(img, art.machine, S, 1, MW, 140, MX + jx, MY + jy, WIN);
  if (s.cap?.inChute) blit(img, art.capsule, S, s.cap.color * 8 + s.cap.d, CAP, CAP, s.cap.x, s.cap.y, HOLE);
  layer(2); layer(3);
  blit(img, art.knob, S, s.knob, KNOB, KNOB, KNOB_AT[0], KNOB_AT[1]);
  if (s.cap && !s.cap.inChute) blit(img, art.capsule, S, s.cap.color * 8 + s.cap.d, CAP, CAP, s.cap.x, s.cap.y);
  // 紙花在開蛋圖後面: 從殼裡往外飛, 不蓋在紙條上。一張 2×2 格的紙, 邊掉邊翻: 正面 → 斜的 → 側邊 → 背面斜的; 落地就躺平
  s.confetti.forEach((p, i) => {
    const X = Math.round(p.x * S), Y = Math.round(p.y * S), n = Math.round(2 * S), turn = p.landed ? 4 : (i + Math.floor(p.y / 3) + 64) % 4, back = turn === 2 || turn === 3;
    const tall = [n, n - 2, 1, n - 2, 2][turn], skew = [0, 1, 0, -1, 0][turn], lie = i % 2 && !p.landed, off = p.landed ? n - tall : (n - tall) >> 1;
    const c = back ? p.c.map(v => Math.round(v * .68)) : p.c;
    for (let v = 0; v < tall; v++) for (let u = 0; u < n; u++) {
      const a = u + (v * 2 < tall ? skew : 0), b = v + off, x = X + (lie ? b : a), y = Y + (lie ? a : b);
      if (x < 0 || y < 0 || x >= img.width || y >= img.height) continue;
      const d = (y * img.width + x) * 4;
      img.data[d] = c[0]; img.data[d + 1] = c[1]; img.data[d + 2] = c[2]; img.data[d + 3] = 255;
    }
  });
  if (s.open) blit(img, art.open, S, s.open.color * 8 + s.open.frame, OPEN, OPEN, s.open.x - OPEN_BX, s.open.y - OPEN_BY);
}

/** 旋鈕的圓 (場景座標) — 點擊判定用 */
export const KNOB_HIT = { x: KNOB_AT[0] + KNOB / 2, y: KNOB_AT[1] + KNOB / 2, r: KNOB / 2 + 2 };
