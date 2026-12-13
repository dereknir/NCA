/**
 * gacha/machine.js — 扭蛋機場景: 把 art/gacha/*.aseprite 匯出的 sprite (public/gacha/art/) 疊成一張 ImageData。純 JS, 不碰 DOM。
 * 版面數字照 art/gacha/tools/art_machine.py / art_capsule_open.py (改圖要一起改)。
 *
 * 場景 160×148: 機台 88×140 置中, 右邊那塊地板給滾出來的扭蛋開蛋 (左邊同寬留空, 待機時機台才在正中間)。
 * 疊法 (由下往上): interior → pile (轉旋鈕時整層晃, 切在窗洞裡) → [取物口裡的扭蛋, 切在洞裡] → body → overlay → 旋鈕
 *                 → [滾出來的扭蛋] → 紙花 → [開蛋]
 */
export const SCENE_W = 160, SCENE_H = 148;
export const MX = 36, MY = 4;                         // 機台左上角
const MW = 88;
const WIN = [MX + 8, MY + 29, MX + 79, MY + 76];      // 窗洞 (含頭含尾)
const HOLE = [MX + 51, MY + 96, MX + 76, MY + 120];   // 取物口洞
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

// sheet 的 (sx, sy, w, h) 貼到 dst 的 (dx, dy); alpha < 128 不畫; clip = [x0, y0, x1, y1] 含頭含尾
function blit(dst, sheet, sx, sy, w, h, dx, dy, clip = null) {
  const [x0, y0, x1, y1] = clip ?? [0, 0, dst.width - 1, dst.height - 1];
  const sd = sheet.data, dd = dst.data;
  for (let y = 0; y < h; y++) {
    const Y = dy + y;
    if (Y < y0 || Y > y1) continue;
    for (let x = 0; x < w; x++) {
      const X = dx + x;
      if (X < x0 || X > x1) continue;
      const s = ((sy + y) * sheet.width + sx + x) * 4;
      if (sd[s + 3] < 128) continue;
      const d = (Y * dst.width + X) * 4;
      dd[d] = sd[s]; dd[d + 1] = sd[s + 1]; dd[d + 2] = sd[s + 2]; dd[d + 3] = 255;
    }
  }
}

/**
 * s = { knob: 0..3, pile: [dx, dy],
 *       cap:  null | { x, y, d (朝向 0..7), color, inChute },   inChute = 還在取物口裡 (畫在機身後面、切在洞裡)
 *       open: null | { x, y, frame (0..7), color },              x, y = 扭蛋本體左上角 (跟 cap 同一套座標)
 *       confetti: [{ x, y, c }] }
 */
export function paintMachine(img, art, s) {
  img.data.fill(0);
  const layer = k => blit(img, art.machine, k * MW, 0, MW, 140, MX, MY);
  layer(0);
  blit(img, art.machine, MW, 0, MW, 140, MX + s.pile[0], MY + s.pile[1], WIN);
  if (s.cap?.inChute) blit(img, art.capsule, (s.cap.color * 8 + s.cap.d) * CAP, 0, CAP, CAP, s.cap.x, s.cap.y, HOLE);
  layer(2); layer(3);
  blit(img, art.knob, s.knob * KNOB, 0, KNOB, KNOB, KNOB_AT[0], KNOB_AT[1]);
  if (s.cap && !s.cap.inChute) blit(img, art.capsule, (s.cap.color * 8 + s.cap.d) * CAP, 0, CAP, CAP, s.cap.x, s.cap.y);
  for (const p of s.confetti) {   // 紙花在開蛋圖後面: 從殼裡往外飛, 不蓋在紙條上
    for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) {
      const X = Math.round(p.x) + i, Y = Math.round(p.y) + j;
      if (X < 0 || Y < 0 || X >= SCENE_W || Y >= SCENE_H) continue;
      const d = (Y * SCENE_W + X) * 4;
      img.data[d] = p.c[0]; img.data[d + 1] = p.c[1]; img.data[d + 2] = p.c[2]; img.data[d + 3] = 255;
    }
  }
  if (s.open) blit(img, art.open, (s.open.color * 8 + s.open.frame) * OPEN, 0, OPEN, OPEN, s.open.x - OPEN_BX, s.open.y - OPEN_BY);
}

/** 旋鈕的圓 (場景座標) — 點擊判定用 */
export const KNOB_HIT = { x: KNOB_AT[0] + KNOB / 2, y: KNOB_AT[1] + KNOB / 2, r: KNOB / 2 + 2 };
