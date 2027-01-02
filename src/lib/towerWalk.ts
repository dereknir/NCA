/**
 * 小樓裡的人怎麼走 (指到、點了別間才載)。掛回 RoomTower 上; 站著的樣子在 roomTower.ts。
 */
import { RoomTower, SPOTS, type Leg, type Way } from './roomTower';

// 通道的兩頭, 接在每間站的地方後面 (第 8 個開始)
SPOTS.push([124, 0], [124, 43], [133, 43], [71, 43], [58, 51], [8, 51], [8, 90], [79, 90], [133, 90], [87, 129], [76, 129], [62, 141]);
/** 從哪到哪、怎麼過去、開了幾間才通。滑桿只能往下 */
const WAYS: [number, number, Way, number][] = [[0, 1, 'walk', 2], [1, 8, 'walk', 3], [8, 9, 'ladder', 3], [9, 2, 'walk', 3], [2, 11, 'walk', 4], [11, 12, 'stairs', 4], [12, 3, 'walk', 4], [3, 13, 'walk', 5], [13, 14, 'basket', 5], [14, 4, 'walk', 5],
  [4, 15, 'walk', 6], [15, 5, 'walk', 6], [5, 16, 'walk', 6], [16, 10, 'pole', 6], [9, 10, 'walk', 6], [15, 17, 'spiral', 7], [17, 6, 'walk', 7], [17, 18, 'walk', 8], [18, 19, 'stairs', 8], [19, 7, 'walk', 8]];
const PACE = { walk: .019, stairs: .024, ladder: .018, basket: .022, spiral: .025, pole: .008 };   // 一格幾秒
const LEGS: Leg[][] = [];
/** 開了這麼多間的時候走得到的每一段 */
const legs = (rooms: number) => LEGS[rooms] ??= WAYS.filter(w => w[3] <= rooms).flatMap(([from, to, way]) => {
  const [x0, y0] = SPOTS[from], [x1, y1] = SPOTS[to], time = PACE[way] * Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)), leg = { from, to, way, time };
  return way === 'pole' ? [leg] : [leg, { ...leg, from: to, to: from }];
});
/** 每一個點走到 goal 要幾秒 */
function costs(all: Leg[], goal: number) {
  const c = SPOTS.map((_, n) => n === goal ? 0 : Infinity);
  for (let more = true; more;) { more = false; for (const l of all) if (c[l.to] + l.time < c[l.from] - 1e-9) { c[l.from] = c[l.to] + l.time; more = true; } }
  return c;
}
/** 近的照平常走, 越遠走越快, 最久兩秒 */
export const quick = (time: number) => 2 * (1 - Math.exp(-time / 2));

class Walk extends RoomTower {
  /** 往第 n 間。走在半路上的, 往前走或回頭都可以, 看哪邊近 */
  head(n: number) {
    if (n === this.goal) return;
    this.goal = n; const c = costs(legs(this.rooms), n), l = this.leg; let time = c[this.spot];
    if (l) {
      const on = (1 - this.t) * l.time + c[l.to], back = l.way === 'pole' ? Infinity : this.t * l.time + c[l.from];
      if (back < on) { this.leg = { ...l, from: l.to, to: l.from }; this.t = 1 - this.t; }
      time = Math.min(on, back);
    }
    this.rate = time / quick(time);
  }
  move(dt: number) {
    const all = legs(this.rooms), c = costs(all, this.goal); dt *= this.rate;
    while (dt > 0) {
      this.leg ??= this.spot === this.goal ? null : all.filter(l => l.from === this.spot).reduce((a, b) => c[a.to] + a.time <= c[b.to] + b.time ? a : b);
      const l = this.leg; if (!l) return;
      const d = Math.min(dt, (1 - this.t) * l.time); this.t += d / l.time; this.gone += d / PACE.walk; dt -= d;
      if (this.t > 1 - 1e-6) { this.spot = l.to; this.leg = null; this.t = 0; } else return;
    }
  }
  /** 這一次會從哪一頭上吊籃 (多高), 不會坐就 null */
  next() {
    const all = legs(this.rooms), c = costs(all, this.goal); let n = this.leg ? this.leg.to : this.spot;
    for (let m = 0; n !== this.goal && m < 20; m++) { const l = all.filter(l => l.from === n).reduce((a, b) => c[a.to] + a.time <= c[b.to] + b.time ? a : b); if (l.way === 'basket') return SPOTS[n][1]; n = l.to; }
    return null;
  }
  /** 走在這一段的幾成: 姿勢和位置 */
  stride({ from, to, way }: Leg) {
    const [x0, y0] = SPOTS[from], [x1, y1] = SPOTS[to], t = this.t, x = Math.round(x0 + (x1 - x0) * t), y = Math.round(y0 + (y1 - y0) * t), L = x1 < x0 ? 'L' : '';
    if (way === 'ladder') return { pose: (y >> 2) % 2 ? 'climb1' : 'climb2', x, y };
    if (way === 'pole') return { pose: 'climb1', x, y: Math.round(y0 + (y1 - y0) * t * t) };
    if (way === 'basket') return { pose: 'stand', x, y: y + 1 };
    const u = this.gone / (10 * this.rate) % 1, fly = u > .15 && u < .85, hop = fly ? u > .3 && u < .7 ? 2 : 1 : 0;
    if (way === 'spiral') { const q = 2 * Math.PI * (y - 89) / 26, up = y1 > y0; return { pose: (fly ? 'hop' : 'crouch') + (Math.sin(q) > 0 === up ? '' : 'L'), x: 83 - Math.round(4 * Math.cos(q)), y, behind: Math.sin(q) < 0 }; }
    return { pose: (fly ? 'hop' : 'crouch') + L, x, y: (way === 'stairs' ? Math.min(y0, y1) + 2 * Math.round((y - Math.min(y0, y1)) / 2) : y) + hop };
  }
}
for (const [name, it] of Object.entries(Object.getOwnPropertyDescriptors(Walk.prototype))) if (name !== 'constructor') Object.defineProperty(RoomTower.prototype, name, it);
