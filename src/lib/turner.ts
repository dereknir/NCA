/**
 * 整個箱子轉著看 (情景箱、收藏盤的近看): 每一格體素是一個點, 在顯示卡上畫成小方塊, 前後遮擋交給深度。停著的時候一格一個像素。
 * 一圈停八個地方: 0、90… 度是斜角, 45、135… 是正對著的一面 (跟房間的正面同一個俯角)。轉到中間, 鏡頭從一種慢慢變成另一種: 橫 E (x - y), 直 Q (x + y) - z。
 * 光留在畫面的左上, 不跟著箱子轉。資料由 scripts/gacha/build_room.py --turn 打包, 打開近看才載。
 */
export type XY = [number, number];
type XYZ = [number, number, number];
/** 一件的格子: at 從檔案的第幾個位元組開始; same: 四個方向一樣; far: 隔得遠的那幾格; faces、wide: 材質表一格材質幾列、幾種; dup: 正面哪幾欄畫兩次 (四個方向); mask: 影子在圖上的哪裡 (四個方向) */
export interface Part { shape: XYZ; n: number; at: number; same: boolean; far: number[]; faces: number; kinds: number; pal: string; dup: number[][]; over?: boolean; lvl?: boolean; mask?: number[][]; clear?: [XY, XY, XY]; lift?: { top?: number; side?: number } }
/** 畫好、放進顯示卡的一件 */
interface Ready extends Part { vao: WebGLVertexArrayObject; row: number; map: number }
/** 怎麼排: size 畫布多大, mid 箱子的中心在畫布的哪裡, box 箱子幾格, sun 從太陽看出去的範圍 */
export interface Plan { size: XY; mid: XY; box: XY; g: number; vh: number; sun: [number, number, number, number]; soft: boolean; parts: number }
/** 這一刻要畫的一件。o: 方塊的角落在第幾格; star: 訪客能動的; rail: 在軌道上 (影子偏一點); hop: 畫的時候移幾個像素; top: 畫在最前面; spin: 自己多轉幾度、中心在哪、離地幾格 */
export interface Put { id: string; o: XYZ; k: number; star?: boolean; rail?: boolean; hop?: XY; top?: boolean; noShadow?: boolean; spin?: { a: number; c: XY; up: number } }
export interface Look { rim?: number; foot?: number[] | null; lit?: number[] | null }

/** 角度 -> 停在斜角沒有、第幾面、走到下一面的幾成、轉了多少 */
export const pose = (angle: number) => { const q = angle / 90, near = Math.round(q), iso = Math.abs(q - near) < 1e-6, v = ((iso ? near : Math.floor(q)) % 4 + 4) % 4, t = iso ? 0 : q - Math.floor(q), a = angle * Math.PI / 180; return { iso, v, t, cs: (iso ? [[1, 0], [0, 1], [-1, 0], [0, -1]][v] : [Math.cos(a), Math.sin(a)]) as XY }; };
export const smooth = (a: number, b: number, x: number) => { const t = Math.max(0, Math.min(1, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
export const camera = (f: number) => ({ cam: [1 + f * (1.25 / Math.SQRT2 - 1), .5 + f * (.5 / Math.SQRT2 - .5), f], L: [-1 + .75 * f, 1 + .75 * f, (1.685 + f * (1.5 * Math.SQRT2 - 1.685)) * 1.25] });
const HEAD = `#version 300 es
precision highp float; precision highp int; precision highp sampler2D;
ivec2 quarter(ivec2 a, ivec2 n, int k) { k &= 3; return k == 1 ? ivec2(n.y - 1 - a.y, a.x) : k == 2 ? n - 1 - a : k == 3 ? ivec2(a.y, n.x - 1 - a.x) : a; }
`;
/* 停著和轉著是兩支程式: 合成一支的時候, 有的驅動編譯會失敗 */
const ATTR = `
layout(location = 0) in uvec4 p; layout(location = 1) in uvec4 mats; layout(location = 2) in uvec4 opens; layout(location = 3) in uvec4 more;
uniform ivec3 o; uniform ivec2 n, box, home; uniform int k, row, v, own, mapRow; uniform vec2 size, mid, hub, hop, cs; uniform vec3 cam, L; uniform vec4 sun, foot, lit; uniform float bias, up, ahead, S; uniform sampler2D pal, sunD, sunId, wide;
vec3 tone(uint m, int f) { return texelFetch(pal, ivec2(int(m), row + f), 0).rgb; }
vec3 spot() { vec2 b = vec2(quarter(ivec2(p.xy), n, k)) + .5 - vec2((k & 1) == 1 ? n.yx : n) / 2.; return vec3(hub + vec2(b.x * cs.x - b.y * cs.y, b.x * cs.y + b.y * cs.x), float(int(p.z) + o.z) + .5 + up); }   // 轉過去之後在哪裡
vec3 sunward(vec3 a) { float m = dot(L.xy, L.xy), w = dot(a.xy, L.xy) / m; return vec3((vec2((a.x * L.y - a.y * L.x) * sqrt(2. / m), a.z - L.z * w) - sun.xy) / sun.zw, w); }   // 從太陽看在哪裡, 往太陽還有多遠
uint of(uvec4 a, int i) { return i == 0 ? a.x : i == 1 ? a.y : i == 2 ? a.z : a.w; }
bool inside(vec4 r) { vec2 a = vec2(p.xy) + .5; return r.z > r.x && a.x >= r.x && a.y >= r.y && a.x < r.z && a.y < r.w; }
vec3 mark(vec3 c, bool top) { return own > 0 || !top ? c : inside(foot) ? mix(c, vec3(.0235, .0314, .0863), .45) : inside(lit) ? c * 1.13 + .012 : c; }   // 手上這一件會落在哪裡
bool foot1(uint m) { return abs(texelFetch(pal, ivec2(int(m), row), 0).a - .25) < .1; }   // 腳邊貼著絨布的那一圈: 比絨布前面一點點, 拿起來就沒有
bool gone(uint m) { return (hop != vec2(0) || up != 0.) && foot1(m); }
void put(vec2 px, float depth) { gl_PointSize = 1.; gl_Position = vec4((px.x + hop.x + .5) / size.x * 2. - 1., 1. - (px.y + hop.y + .5) / size.y * 2., -(depth - 1100.) / 1500. - ahead, 1); }
`;
/* soft: 收藏盤的盤子, 影子分四階 (材質表一面四列); tray: 收藏盤裡的東西, 自己的影子算好了, 隔板的影子落在它身上 */
const tones = (soft: boolean, tray: boolean) => `ivec2 cell(vec3 m, ivec2 e) { return ivec2((m.xy + .5) * vec2(textureSize(sunD, 0))) + e; }
float hit(vec3 m, ivec2 q) { return any(lessThan(q, ivec2(0))) || any(greaterThanEqual(q, textureSize(sunD, 0))) ? 0. : step(m.z + bias, (.5 - texelFetch(sunD, q, 0).r) * 1600.); }   // 往太陽的路上有沒有東西 (一格一格問, 影子的邊就是格子的邊)
float tap(vec3 a, ivec2 e) {
  vec3 m = sunward(a); ivec2 q = cell(m, e); float h = hit(m, q); ${soft ? 'return h;' : `vec2 w = texelFetch(sunId, q, 0).rg; float id = w.x * 255.; return own == 0 ? h : h * max(step(abs(id - float(own)), .5) * (1. - w.y), ${tray ? 'step(id, .5)' : '0.'});`}
}
float wallDark(vec3 a) { vec3 m = sunward(a); ivec2 q = cell(m, ivec2(0)); return hit(m, q) * step(texelFetch(sunId, q, 0).r * 255., .5); }   // 只算盤子擋到的
float itemDark(vec3 a, ivec2 e) { vec3 m = sunward(a); ivec2 q = cell(m, e); return hit(m, q) * step(.5, texelFetch(sunId, q, 0).r * 255.); }   // 只算東西擋到的
#define AROUND(F) (F(a, ivec2(0)) + F(a, ivec2(3, 0)) + F(a, ivec2(-3, 0)) + F(a, ivec2(0, 3)) + F(a, ivec2(0, -3)) + F(a, ivec2(2, 2)) + F(a, ivec2(-2, 2)) + F(a, ivec2(2, -2)) + F(a, ivec2(-2, -2)))
float steps(float s) { return s > 5.5 ? 2. : s > 1.5 ? 1. : 0.; }
float floorDark(vec3 a) { ${soft ? 'return steps(AROUND(tap));' : 'return tap(a, ivec2(0));'} }
/** 材質 m 的第 f 面 (0 上, 1 左, 2 右), 影子 d */
vec3 paint(uint m, int f, float d) { ${soft ? 'int l = int(d); return mix(tone(m, f * 4 + l), tone(m, f * 4 + min(l + 1, 3)), fract(d));' : 'return mix(tone(m, f), tone(m, f + 3), d);'} }
`;
const OUT = `flat in vec3 col; flat in float mine; uniform int own, star; layout(location = 0) out vec4 c; layout(location = 1) out vec4 who;
`;
const DOT = OUT + 'void main() { c = vec4(col, 1); who = vec4(float(own) * mine / 255., float(star) * mine, 0, 1); }';
/** 停在斜角 */
const rest = (soft: boolean, tray: boolean) => ATTR + tones(soft, tray) + `uniform sampler2D mask; flat out vec3 col; flat out float mine;   // mine: 算不算這一件的 (腳邊那一圈不算, 亮邊才貼著東西)
void main() {
  mine = 1.;
  int ka = (k + v) & 3, z = int(p.z) + o.z, wd = (v & 1) == 1 ? box.y - box.x : box.x - box.y; uint op = of(opens, ka); ivec2 q = quarter(ivec2(p.xy), n, ka), h = q + home, i = ivec2(p.xy) - 12; gl_Position = vec4(3, 3, 3, 1); gl_PointSize = 1.; col = vec3(0); if ((p.w >> ka & 1u) == 0u) return;
  int f = (op & 1u) > 0u ? 0 : (op >> (((1 - ka) & 3) + 1) & 1u) > 0u ? 1 : (op >> (((0 - ka) & 3) + 1) & 1u) > 0u ? 2 : 0; vec2 px = mid + vec2(h.x - h.y - wd / 2, ((h.x + h.y) >> 1) - (box.x + box.y) / 4 - z); uint m = of(mats, ka); float d = float(p.w >> (ka + 4) & 1u), near = 0.; if (own > 0 && foot1(m)) { if (hop != vec2(0) || up != 0.) return; near = .6; mine = 0.; }
${soft ? '  vec3 a = spot() + (f == 0 ? vec3(0, 0, 1) : f == 1 ? vec3(0, 1, 0) : vec3(1, 0, 0)); d = float(more.x >> uint(2 * ka) & 3u); if (f < 2) d = max(d, steps(AROUND(itemDark)));' : tray ? '  d = max(d, wallDark(spot() + (f == 0 ? vec3(0, 0, 1) : f == 1 ? vec3(0, 1, 0) : vec3(1, 0, 0))));' : '  if (own == 0) d = f == 0 && i.x >= 0 && i.y >= 0 && i.x < box.x - 24 && i.y < box.y - 24 ? max(step(.5, texelFetch(mask, ivec2(px), 0).r), float(inside(foot))) : 0.;'}
  col = mark(paint(m, f, d), f == 0); put(px, float(h.x + h.y + z) + near);
}`;
/** 停在正面: 高一格一個像素, 深兩格一個, 寬照 wide 這張表 (有的欄畫兩次, again) */
const front = (soft: boolean, tray: boolean) => ATTR + tones(soft, tray) + `uniform int again; flat out vec3 col; flat out float mine;
void main() {
  mine = 1.; uint u = ${soft ? '0u' : 'of(more, (k + v) & 3)'};   // u: 正面自己的材質 + 1; 255 是正面沒有這一格
  int ka = (k + v) & 3, z = int(p.z) + o.z; uint bits = p.w >> 8; ivec2 q = quarter(ivec2(p.xy), n, ka), h = q + home, b = (v & 1) == 1 ? box.yx : box, i = ivec2(p.xy) - 12; vec4 w = texelFetch(wide, ivec2(q.x, mapRow + ka), 0) * 255.;
  bool face = (bits >> (ka + 4) & 1u) > 0u, flag = (bits >> ka & 1u) > 0u; gl_PointSize = 1.; gl_Position = vec4(3, 3, 3, 1); col = vec3(0); if (u == 255u || ((p.w >> ka & 1u) == 0u && u == 0u) || (again == 1 && w.z < .5)) return;
  vec2 px = mid + vec2(int(floor(float(home.x) * 1.25 + .5)) + int(w.x + w.y * 256. + .5) + again - b.x * 5 / 8, (h.y >> 1) - b.y / 4 - z); float d = flag ? 1. : 0.; vec3 r = spot(), a = r + (face ? vec3(.7071, .7071, 0) : vec3(0, 0, 1)); uint m = u > 0u ? u - 1u : of(mats, ka); if (own > 0 && foot1(m)) { if (gone(m)) return; mine = 0.; }
${soft ? '  d = face ? 2. * tap(a, ivec2(0)) : floorDark(a);' : `${tray ? '  d = max(d, wallDark(a));' : '  if (own == 0) d = i.x >= 0 && i.y >= 0 && i.x < box.x - 24 && i.y < box.y - 24 ? max(tap(a, ivec2(0)), float(!face && inside(foot))) : 0.;'}`}
  col = mark(paint(m, face ? 1 : 0, d), !face); put(px, (float(h.y) + .5 - float(b.y) / 2.) * 1.41421 + float(b.x + b.y) / 2. + float(z) + (own == 0 && flag ? 2.2 : own > 0 && foot1(m) ? .6 : 0.));
}`;
/** 轉著: 一格一個顏色, 從這一面走到正面, 再走到下一面; 快停住的時候融成停著的顏色, 停住那一刻就不會跳 */
const move = (soft: boolean, tray: boolean) => ATTR + tones(soft, tray) + `uniform float t; uniform int lid; flat out vec3 col; flat out float mine; flat out vec2 ctr; flat out float fat;
void main() {
  int ka = (k + v) & 3, kb = (ka + 1) & 3, at = t < .25 ? ka : kb; uint ma = of(mats, ka), mb = of(mats, kb), op = of(opens, at); bool top = (op & 1u) > 0u; gl_Position = vec4(3, 3, 3, 1); gl_PointSize = ceil(S * 2.3) + 1.; col = vec3(0); ctr = vec2(0); fat = 1.; if ((p.w >> at & 1u) == 0u) return; bool low = own > 0 && foot1(t < .5 ? ma : mb); if (low && gone(ma)) return; mine = low ? 0. : 1.;
  uint ex = p.w & 15u; if (int(p.z) >= lid && (ex & (ex - 1u)) == 0u && fract(sin(dot(vec2(p.xy), vec2(12.9898, 78.233))) * 43758.5453) > (t < .25 ? 1. - smoothstep(.06, .24, t) : smoothstep(.26, .44, t))) return;   // 玻璃蓋上的反光只有停著的那一面有: 轉開就散掉, 到了下一面再長出來
  vec2 dir = vec2(cs.x + cs.y, cs.x - cs.y); vec3 r = spot(); ctr = mid + hop + .5 + vec2(cam.x * (r.x - r.y) - .5 * cam.z, cam.y * (r.x + r.y) - r.z);
  float near = mapRow < 0 ? 0. : smoothstep(.75, 1., cam.z); if (near > 0.) { int x = quarter(ivec2(p.xy), n, kb).x; vec4 w = texelFetch(wide, ivec2(x, mapRow + kb), 0) * 255.; float u = w.z > .5 ? 1. : 0.; ctr.x += (w.x + w.y * 256. + .5 + u * .5 - 1.25 * (float(x) + .5)) * near; fat = mix(1., (1. + u) / 1.25, near); }   // 轉近正面: 每一欄慢慢變成停著的寬度
  // 影子: 朝上的看上面; 直的看朝光的那一面, 光快要跟牆平行的時候淡掉, 不然牆上會有一條一條的
  float d = 0., len = length(L.xy); ivec2 rim = ivec2(p.xy) - 12; ${soft || tray ? '' : 'if (own == 0 && (rim.x < 0 || rim.y < 0 || rim.x >= box.x - 24 || rim.y >= box.y - 24)) d = 0.; else '}if (top) d = floorDark(r + vec3(0, 0, 1)); else {
    float sx = dir.x > 0. ? 1. : -1., sy = dir.y > 0. ? 1. : -1.; int gx = sx > 0. ? 0 : 2, gy = sy > 0. ? 1 : 3; bool ox = (op >> (((gx - k) & 3) + 1) & 1u) > 0u, oy = (op >> (((gy - k) & 3) + 1) & 1u) > 0u;
    float lx = smoothstep(.2, .5, sx * dot(cs, L.xy) / len), ly = smoothstep(.2, .5, sy * (cs.x * L.y - cs.y * L.x) / len), dx = ox && lx > 0. ? lx * tap(r + sx * vec3(cs.x, cs.y, 0), ivec2(0)) : 0., dy = oy && ly > 0. ? ly * tap(r + sy * vec3(-cs.y, cs.x, 0), ivec2(0)) : 0.;
    d = ${soft ? '2. * ' : ''}(ox && oy ? mix(dy, dx, t < .5 ? smoothstep(.2, .45, t) : 1.) : ox ? dx : dy);
  }
  float w = 1. - smoothstep(0., .16, min(t, 1. - t));${soft || tray ? '' : ' if (own == 0 && !top) d *= 1. - w;'}
  uint bits = mapRow < 0 ? 0u : p.w >> 8; int fa = top ? 0 : (of(opens, ka) >> (((1 - ka) & 3) + 1) & 1u) > 0u ? 1 : 2, fc = top ? 0 : (of(opens, kb) >> (((1 - kb) & 3) + 1) & 1u) > 0u ? 1 : 2, ff = top && (bits >> (kb + 4) & 1u) == 0u ? 0 : 1;
${soft ? '  d = mix(d, max(d, float(more.x >> uint(2 * at) & 3u)), w);' : ''}
  if (t < .5) { float u = smoothstep(0., .5, t), m = smoothstep(${soft || tray ? '.18, .36' : '.05, .45'}, t); col = mix(mix(paint(ma, fa, d), paint(ma, ff, d), u), mix(paint(mb, fa, d), paint(mb, ff, d), u), m); } else col = mix(paint(mb, ff, d), paint(mb, fc, d), smoothstep(.5, 1., t));
${soft ? '' : `  if (own > 0) { int fe = t < .5 ? fa : fc; float wall = ${tray ? 'top ? tap(r + vec3(0, 0, 1), ivec2(0)) : d' : '0.'}; col = mix(col, paint(t < .5 ? ma : mb, fe, max(wall, float(p.w >> (at + 4) & 1u))), w); uint m = of(more, kb); if (m == 255u) m = 0u; col = mix(col, paint(m > 0u ? m - 1u : mb, ff, max(wall, float(bits >> kb & 1u))), near); }`}
  gl_Position = vec4(ctr.x / size.x * 2. - 1., 1. - ctr.y / size.y * 2., -(r.x + r.y + r.z + float(box.x + box.y) / 2. + (low ? .6 : 0.) - 1100.) / 1500. - ahead, 1);
}`;
const CUBE = OUT + `flat in vec2 ctr; flat in float fat; uniform vec2 cs, size; uniform vec3 cam; uniform float S;
void main() {
  vec2 d = vec2(gl_FragCoord.x / S, size.y - gl_FragCoord.y / S) - ctr; d.x /= fat; vec2 q = vec2(d.y / cam.y + d.x / cam.x, d.y / cam.y - d.x / cam.x) / 2.;
  vec3 a = vec3(q.x * cs.x + q.y * cs.y, q.y * cs.x - q.x * cs.y, 0), e = vec3(cs.x + cs.y, cs.x - cs.y, 2. * cam.y); if (abs(e.x) < 1e-4) e.x = 1e-4; if (abs(e.y) < 1e-4) e.y = 1e-4;
  vec3 h = (sign(e) * .502 - a) / e, l = (-sign(e) * .502 - a) / e; if (max(l.x, max(l.y, l.z)) > min(h.x, min(h.y, h.z))) discard;
  c = vec4(col, 1); who = vec4(float(own) * mine / 255., float(star) * mine, 0, 1);
}`;
const SHADE = ATTR + `uniform float t; flat out float self;
void main() {
  int ka = (k + v) & 3, at = t < .25 ? ka : (ka + 1) & 3; gl_Position = vec4(3, 3, 3, 1); gl_PointSize = 3.;
  float a0 = texelFetch(pal, ivec2(int(of(mats, at)), row), 0).a; self = a0 < .75 ? 1. : 0.; if ((p.w >> at & 1u) == 0u || a0 < .4) return;
  vec3 a = sunward(spot()); gl_Position = vec4(a.xy * 2., -a.z / 800., 1);
}`;
const SHADE_F = 'uniform int own; flat in float self; out vec4 c; void main() { c = vec4(float(own) / 255., self, 0, 1); }';   // self: 不擋同一件 (瓷碟、絨布杯)
/* 一個點、一片色塊: 位置 x y 深度, 顏色 (乘過透明度) */
const FLAT = 'layout(location = 0) in vec3 p; layout(location = 1) in vec4 c; uniform vec2 size; uniform float S; flat out vec4 e; void main() { e = c; gl_PointSize = S; vec2 a = p.xy + (S > 0. ? .5 : 0.); gl_Position = vec4(a.x / size.x * 2. - 1., 1. - a.y / size.y * 2., p.z, 1); }';
const FLAT_F = 'flat in vec4 e; out vec4 c; void main() { c = e; }';
const QUAD = 'layout(location = 0) in vec2 q; uniform vec4 to, src; uniform vec2 size; out vec2 uv; void main() { uv = src.xy + q * src.zw; gl_Position = vec4((to.xy + q * to.zw) / size * 2. - 1., 0, 1); }';
const MASK_F = 'in vec2 uv; uniform sampler2D im; out vec4 c; void main() { if (texelFetch(im, ivec2(uv), 0).r < .5) discard; c = vec4(1); }';
/** 畫大 N 倍, 縮回一格一個顏色。rim: 能動的東西外面一圈亮邊, 幾個像素 (後面有別的東西才畫) */
const DOWN = `in vec2 uv; uniform sampler2D im, ids, deep; uniform int N, rim; out vec4 c;
void main() {
  ivec2 b = ivec2(gl_FragCoord.xy) * N, m = b + N / 2; c = vec4(0); for (int y = 0; y < N; y++) for (int x = 0; x < N; x++) c += texelFetch(im, b + ivec2(x, y), 0); c /= float(N * N); if (rim == 0) return;
  float me = texelFetch(ids, m, 0).r, z = texelFetch(deep, m, 0).r, near = (float(rim) * 3. + 2.) / 3000.;   // near: 東西腳前的地面比東西近一點點, 也要亮, 不然下緣只剩一條細線
  for (int i = 0; i < 4; i++) { ivec2 q = m + (i == 0 ? ivec2(1, 0) : i == 1 ? ivec2(-1, 0) : i == 2 ? ivec2(0, 1) : ivec2(0, -1)) * rim * N; if (q.x < 0 || q.y < 0 || q.x >= textureSize(ids, 0).x || q.y >= textureSize(ids, 0).y) continue; vec4 w = texelFetch(ids, q, 0); if (w.g > .5 && abs(w.r - me) > .002 && texelFetch(deep, q, 0).r < z + near) { c = vec4(1, .984, .902, 1); return; } }
}`;

interface Prog { p: WebGLProgram; u: Record<string, WebGLUniformLocation | null> }
type Values = Record<string, number | number[] | boolean>;
const M = 2048, WHOLE = ['o', 'n', 'box', 'home'], REAL = ['t', 'S', 'bias', 'up', 'ahead'];   // 影子的圖多大; 整數的、小數的
const turned = ([x, y]: XY, [nx, ny]: XY, k: number): XY => k === 1 ? [ny - y, x] : k === 2 ? [nx - x, ny - y] : k === 3 ? [y, nx - x] : [x, y];

/** 解開一個檔: parts 是裡面有哪幾件, gz 是一欄一欄的格子 (gzip 再轉成字) */
export async function unzip(res: Response) {
  const { parts, gz } = await res.json() as { parts: Record<string, Part>; gz: string }, s = atob(gz), b = new Uint8Array(s.length); for (let i = 0; i < s.length; i++) b[i] = s.charCodeAt(i);
  return { parts, raw: new Uint8Array(await new Response(new Blob([b]).stream().pipeThrough(new DecompressionStream('gzip'))).arrayBuffer()) };
}

export class Turner {
  private gl!: WebGL2RenderingContext;
  private made!: { rest: Prog[]; front: Prog[]; move: Prog[]; cast: Prog; flat: Prog; stamp: Prog; down: Prog };
  private tx!: Record<'pal' | 'wide' | 'mask' | 'atlas' | 'sunD' | 'sunId', WebGLTexture>; private fb!: Record<'mask' | 'sun', WebGLFramebuffer>;
  private big: { S: number; im: WebGLTexture; ids: WebGLTexture; deep: WebGLTexture; f: WebGLFramebuffer } | null = null;
  private quad!: WebGLVertexArrayObject; private loose!: { vao: WebGLVertexArrayObject; buf: WebGLBuffer };
  protected items = new Map<string, Ready>(); private rows = 0; private maps = 0;
  private shown: { list: Put[]; S: number } = { list: [], S: 1 }; protected cs: XY = [1, 0]; protected cam = [1, .5, 0];
  /** 最上面的線和光 (玻璃箱): x, y, 深度, 顏色 */
  lines: ((a: { v: number; t: number; cs: XY; cam: number[]; still: boolean }) => Float32Array) | null = null;

  constructor(readonly cv: HTMLCanvasElement, readonly plan: Plan) {
    [cv.width, cv.height] = plan.size; this.start();
  }
  /** 程式、材質表、暫存的圖。顯示卡中途重開的時候再做一次, 東西要重載 */
  start() {
    this.gl ??= this.cv.getContext('webgl2', HOW)!; if (!this.gl) throw new Error('webgl2');
    const { gl, plan } = this, { soft, size: [W, H] } = plan; this.items.clear(); this.rows = this.maps = 0; this.big = null;
    const prog = (v: string, f: string): Prog => {
      const p = gl.createProgram()!;
      for (const [type, src] of [[gl.VERTEX_SHADER, v], [gl.FRAGMENT_SHADER, f]] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, HEAD + src); gl.compileShader(s); gl.attachShader(p, s); }
      gl.linkProgram(p); return { p, u: {} };
    };
    const pair = (make: (soft: boolean, tray: boolean) => string, f: string) => soft ? [prog(make(true, true), f), prog(make(false, true), f)] : [prog(make(false, false), f)];
    const m = this.made = { rest: pair(rest, DOT), front: pair(front, DOT), move: pair(move, CUBE), cast: prog(SHADE, SHADE_F), flat: prog(FLAT, FLAT_F), stamp: prog(QUAD, MASK_F), down: prog(QUAD, DOWN) };
    for (const q of Object.values(m).flat()) {   // 全部送出去再一支一支等, 才能一起編
      if (!gl.getProgramParameter(q.p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(q.p) || 'shader');
      for (let i = 0; i < gl.getProgramParameter(q.p, gl.ACTIVE_UNIFORMS); i++) { const a = gl.getActiveUniform(q.p, i)!; q.u[a.name] = gl.getUniformLocation(q.p, a.name); }
    }
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    this.tx = { pal: this.tex(256, plan.parts * 12, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE), wide: this.tex(2048, plan.parts * 4, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE), mask: this.tex(W, H, gl.R8, gl.RED, gl.UNSIGNED_BYTE), atlas: this.tex(1, 1, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE), sunD: this.tex(M, M, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT), sunId: this.tex(M, M, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE) };
    this.fb = { mask: this.frame([this.tx.mask]), sun: this.frame([this.tx.sunId], this.tx.sunD) };
    this.quad = gl.createVertexArray()!; gl.bindVertexArray(this.quad); gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const vao = gl.createVertexArray()!, buf = gl.createBuffer()!; gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, buf); for (const [i, n, at] of [[0, 3, 0], [1, 4, 12]]) { gl.enableVertexAttribArray(i); gl.vertexAttribPointer(i, n, gl.FLOAT, false, 28, at); } this.loose = { vao, buf };
    gl.bindVertexArray(null); gl.enable(gl.DEPTH_TEST);
  }
  private tex(w: number, h: number, inner: number, fmt: number, type: number) {
    const { gl } = this, t = gl.createTexture()!; gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, inner, w, h, 0, fmt, type, null);
    for (const k of [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER]) gl.texParameteri(gl.TEXTURE_2D, k, gl.NEAREST); for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T]) gl.texParameteri(gl.TEXTURE_2D, k, gl.CLAMP_TO_EDGE); return t;
  }
  private frame(colors: WebGLTexture[], depth?: WebGLTexture) {
    const { gl } = this, f = gl.createFramebuffer()!; gl.bindFramebuffer(gl.FRAMEBUFFER, f); colors.forEach((c, n) => gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0 + n, gl.TEXTURE_2D, c, 0)); gl.drawBuffers(colors.map((_, n) => gl.COLOR_ATTACHMENT0 + n));
    if (depth) gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, depth, 0); return f;
  }
  /** 畫大 S 倍的那一組: 顏色、每一點是哪一件、深度 */
  private sheet(S: number) {
    if (this.big?.S === S) return this.big; const { gl, plan: { size: [W, H] } } = this;
    if (this.big) { for (const t of [this.big.im, this.big.ids, this.big.deep]) gl.deleteTexture(t); gl.deleteFramebuffer(this.big.f); }
    const im = this.tex(W * S, H * S, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE), ids = this.tex(W * S, H * S, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE), deep = this.tex(W * S, H * S, gl.DEPTH_COMPONENT24, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT); return this.big = { S, im, ids, deep, f: this.frame([im, ids], deep) };
  }
  get lost() { return this.gl.isContextLost(); }

  /* ---------- 東西 ---------- */
  has(id: string) { return this.items.has(id); }
  size(id: string) { return this.items.get(id)!.shape; }
  /** 四個方向算好的影子 (停在斜角的時候蓋在地上) */
  shadows(im: ImageBitmap) { const { gl } = this; gl.bindTexture(gl.TEXTURE_2D, this.tx.atlas); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, gl.RGBA, gl.UNSIGNED_BYTE, im); }
  /** 轉著的、停在斜角的先各畫一次: 顯示卡第一次用到才編, 不先編, 第一下拖會卡住 */
  warm(a: number, list: Put[]) { for (const b of [a + 5, a + 45, a]) this.draw(b, list, b === a ? 1 : 2); }
  add({ parts, raw }: Awaited<ReturnType<typeof unzip>>) { for (const [id, m] of Object.entries(parts)) if (!this.items.has(id)) this.items.set(id, this.upload(m, raw)); }
  /** 一點 16 個位元組: x y z (有哪幾面 | 影子 | 正面的), 四個方向的材質, 四個方向露在外面的面 */
  protected upload(m: Part, bytes: Uint8Array): Ready {
    const { gl } = this, [, ny, nz] = m.shape, n = m.n, col = (i: number) => bytes.subarray(m.at + n * i, m.at + n * (i + 1)), lo = col(0), hi = col(1), mats = [2, 3, 4, 5].map(col), op = (m.same ? [6, 6, 6, 6] : [6, 7, 8, 9]).map(col), at = m.same ? 7 : 10, bits = col(at), face = col(at + 1);
    const buf = new ArrayBuffer(n * 16), u16 = new Uint16Array(buf), u8 = new Uint8Array(buf); let key = 0, f = 0;
    for (let i = 0; i < n; i++) {
      const s = lo[i] | hi[i] << 8; key += s === 65535 ? m.far[f++] : s; const z = key % nz, r = (key - z) / nz, y = r % ny, a = i * 8, b = i * 16;
      u16[a] = (r - y) / ny; u16[a + 1] = y; u16[a + 2] = z; u16[a + 3] = bits[i] | face[i] << 8; u8[b + 8] = mats[0][i];
      for (let k = 1; k < 4; k++) u8[b + 8 + k] = mats[0][i] ^ mats[k][i]; for (let k = 0; k < 4; k++) u8[b + 12 + k] = op[k][i];
    }
    const vao = gl.createVertexArray()!, load = (d: ArrayBufferView) => { gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer()); gl.bufferData(gl.ARRAY_BUFFER, d, gl.STATIC_DRAW); }; gl.bindVertexArray(vao); load(u8);
    for (const [i, type, off] of [[0, gl.UNSIGNED_SHORT, 0], [1, gl.UNSIGNED_BYTE, 8], [2, gl.UNSIGNED_BYTE, 12]]) { gl.enableVertexAttribArray(i); gl.vertexAttribIPointer(i, 4, type, 16, off); }
    if (m.over || m.lvl) { const more = new Uint8Array(n * 4), wide = m.over ? 4 : 1; for (let k = 0; k < wide; k++) { const c = col(at + 2 + k); for (let i = 0; i < n; i++) more[i * 4 + k] = c[i]; } load(more); gl.enableVertexAttribArray(3); gl.vertexAttribIPointer(3, 4, gl.UNSIGNED_BYTE, 0, 0); }
    gl.bindVertexArray(null);
    const pal = Uint8Array.from(m.pal.match(/../g)!, v => parseInt(v, 16)), row = this.rows, map = this.maps; this.rows += m.faces; this.maps += 4;
    gl.bindTexture(gl.TEXTURE_2D, this.tx.pal); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, row, m.kinds, m.faces, gl.RGBA, gl.UNSIGNED_BYTE, pal);
    const px = new Uint8Array(4 * 2048 * 4); m.dup.forEach((dup, k) => { const two = new Set(dup); for (let x = 0, to = 0; x < 2048; x++, to++) { const d = two.has(x); px.set([to & 255, to >> 8, +d, 255], (k * 2048 + x) * 4); if (d) to++; } });   // 正面每一欄往右移到第幾個像素, 要不要畫兩次
    gl.bindTexture(gl.TEXTURE_2D, this.tx.wide); gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, map, 2048, 4, gl.RGBA, gl.UNSIGNED_BYTE, px); return { ...m, pal: '', vao, row, map };
  }

  /* ---------- 箱子的格子和畫布的像素 ---------- */
  /** 箱子的第 (x, y, z) 格 (可以有小數) 畫在哪裡 */
  at(x: number, y: number, z: number): XY { const { box: [NX, NY], mid } = this.plan, [c, s] = this.cs, a = x - NX / 2, b = y - NY / 2, X = a * c - b * s, Y = a * s + b * c; return [mid[0] + this.cam[0] * (X - Y) + .5 - .5 * this.cam[2], mid[1] + this.cam[1] * (X + Y) - z + .5]; }
  /** 畫布上的一點是高 z 格的那一面的哪裡 */
  ground(px: number, py: number, z: number): XY { const { box: [NX, NY], mid } = this.plan, [c, s] = this.cs, d = (px - mid[0] - .5 + .5 * this.cam[2]) / this.cam[0], e = (py - mid[1] + z - .5) / this.cam[1], X = (e + d) / 2, Y = (e - d) / 2; return [X * c + Y * s + NX / 2, Y * c - X * s + NY / 2]; }
  /** 這一件佔的方塊畫在哪裡: 左、上、寬、高 */
  rect(p: Put) { const [a, b, h] = this.size(p.id), [w, d] = p.k & 1 ? [b, a] : [a, b], [x, y, z] = p.o, q = [0, 1, 2, 3, 4, 5, 6, 7].map(n => this.at(x + (n & 1 ? w : 0), y + (n & 2 ? d : 0), z + (n & 4 ? h : 0))), xs = q.map(c => c[0]), ys = q.map(c => c[1]), l = Math.min(...xs), t = Math.min(...ys); return { x: l, y: t, w: Math.max(...xs) - l, h: Math.max(...ys) - t }; }
  /** 畫布上 (x, y) 附近半徑 r 裡, 最近的一件; 照剛才畫的那一張 */
  pick(x: number, y: number, r: number, want: (n: Put) => boolean) {
    const { gl, big, plan: { size: [W, H] } } = this; if (!big || x < -r || y < -r || x > W + r || y > H + r) return null;
    const S = this.shown.S, n = Math.ceil(r), x0 = Math.floor(x) - n, y0 = Math.floor(y) - n, w = 2 * n + 1, px = new Uint8Array((w * S) ** 2 * 4); gl.bindFramebuffer(gl.FRAMEBUFFER, big.f); gl.readBuffer(gl.COLOR_ATTACHMENT1); gl.readPixels(x0 * S, (H - y0 - w) * S, w * S, w * S, gl.RGBA, gl.UNSIGNED_BYTE, px); gl.readBuffer(gl.COLOR_ATTACHMENT0);
    let best: Put | null = null, far = r + .01;
    for (let j = 0; j < w; j++) for (let i = 0; i < w; i++) { const at = (((w - 1 - j) * S + (S >> 1)) * w * S + i * S + (S >> 1)) * 4, p = px[at + 3] ? this.shown.list[px[at]] : null, d = Math.hypot(i - n, j - n); if (p && d < far && want(p)) { best = p; far = d; } }
    return best;
  }

  /* ---------- 畫 ---------- */
  /** 停在第 v 面時, 這一件的方塊角落在哪一格 (圓的東西要落在偶數格上, 邊才平順) */
  protected home(i: Put, v: number, even: boolean): XY {
    const [NX, NY] = this.plan.box, s = this.size(i.id), [a, b] = i.k & 1 ? [s[1], s[0]] : s, [x, y] = i.o, q: XY = v === 1 ? [NY - y - b, x] : v === 2 ? [NX - x - a, NY - y - b] : v === 3 ? [y, NX - x - a] : [x, y]; if (even && (q[0] + q[1]) & 1) q[0]++; return q;
  }
  /** angle: 度。list 的第一個是底座。S: 畫大幾倍再縮 */
  draw(angle: number, list: Put[], S: number, { rim = 0, foot = null, lit = null }: Look = {}) {
    const { gl, plan: d, made, tx } = this; if (!list.every(i => this.items.has(i.id)) || this.lost) return; const [W, H] = d.size, [NX, NY] = d.box;
    const { iso, v, t, cs } = pose(angle), face = Math.abs(t - .5) < 1e-6, still = iso || face, { cam, L } = camera(face ? 1 : iso ? 0 : (1 - Math.cos(2 * Math.PI * t)) / 2), s = still ? 1 : S, big = this.sheet(s); this.cs = cs; this.cam = cam; this.shown = { list, S: s };
    const use = (p: Prog, set: Values) => { gl.useProgram(p.p); for (const k in set) { const u = p.u[k], x = set[k]; if (!u) continue; if (k === 'o') gl.uniform3iv(u, x as number[]); else if (WHOLE.includes(k)) gl.uniform2iv(u, x as number[]); else if (Array.isArray(x)) (x.length === 2 ? gl.uniform2fv(u, x) : x.length === 3 ? gl.uniform3fv(u, x) : gl.uniform4fv(u, x)); else if (REAL.includes(k)) gl.uniform1f(u, +x); else gl.uniform1i(u, +x); } };
    const bind = (n: number, t: WebGLTexture | null) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); }, own = (n: number) => n;
    const all: Values = { box: d.box, v, t, cs, cam, L, size: d.size, mid: d.mid, S: s, sun: d.sun, pal: 0, mask: 1, wide: 1, sunD: 2, sunId: 3, foot: foot ?? [0, 0, 0, 0], lit: lit ?? [0, 0, 0, 0] };
    /** 每一件自己的數字: 中心轉過去在哪裡、現在朝哪裡 */
    const each = (p: Prog, pick: (n: number, i: Put) => boolean, extra: (i: Put) => Values) => list.forEach((i, n) => {
      if (!pick(n, i)) return; const m = this.items.get(i.id)!, [a, b] = i.k & 1 ? [m.shape[1], m.shape[0]] : m.shape, [x, y] = i.spin?.c ?? [i.o[0] + a / 2, i.o[1] + b / 2], X = x - NX / 2, Y = y - NY / 2, self = i.spin ? pose(angle + i.spin.a) : { v, t, cs };
      use(p, { o: i.o, n: m.shape.slice(0, 2), k: i.k, row: m.row, lid: m.clear ? Math.round(m.clear[2][1] * d.vh) - 1 : 9999, mapRow: i.spin ? -1 : m.map, own: own(n), star: !!i.star, hub: [X * cs[0] - Y * cs[1], X * cs[1] + Y * cs[0]], up: i.spin?.up ?? 0, hop: i.hop ?? [0, 0], ahead: i.top ? .6 : 0, ...(i.spin ? { v: self.v, t: self.t, cs: self.cs } : extra(i)) }); gl.bindVertexArray(m.vao); gl.drawArrays(gl.POINTS, 0, m.n);
    });
    for (let n = 0; n < 4; n++) bind(n, null); gl.vertexAttribI4ui(3, 0, 0, 0, 0); gl.disable(gl.BLEND);
    if (iso && !d.soft) {   // 停在斜角, 地上的影子: 每一件算好的影子蓋上去
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb.mask); gl.viewport(0, 0, W, H); gl.disable(gl.DEPTH_TEST); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); bind(0, tx.atlas); gl.bindVertexArray(this.quad);
      list.forEach(i => { const a = i.spin ? (i.k + Math.round(i.spin.a / 90)) & 3 : i.k, m = !i.noShadow && this.items.get(i.id)!.mask?.[(a + v) & 3]; if (!m) return; const [x, y] = this.home(i, v, true), [sx, sy, w, h, ax, ay] = m, off = i.rail ? 4 : 0;
        use(made.stamp, { im: 0, size: d.size, src: [sx, sy, w, h], to: [d.mid[0] + x - y - (v & 1 ? NY - NX : NX - NY) / 2 - ax + off, d.mid[1] + ((x + y) >> 1) - (NX + NY) / 4 - i.o[2] - ay + off, w, h] }); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); });
      gl.enable(gl.DEPTH_TEST);
    } else {   // 其他的: 從太陽看一次
      gl.bindFramebuffer(gl.FRAMEBUFFER, this.fb.sun); gl.viewport(0, 0, M, M); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); bind(0, tx.pal); use(made.cast, all); each(made.cast, (n, i) => !i.noShadow && (n > 0 || d.soft), () => ({ v, t, cs }));
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, big.f); gl.viewport(0, 0, W * s, H * s); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    bind(0, tx.pal); bind(1, iso && !d.soft ? tx.mask : tx.wide); bind(2, iso && !d.soft ? null : tx.sunD); bind(3, iso && !d.soft ? null : tx.sunId);
    const clear = (i: Put) => !!this.items.get(i.id)!.clear, w = face ? (v + 1) & 3 : v, prog = iso ? made.rest : face ? made.front : made.move, [floor, thing] = [prog[0], prog[1] ?? prog[0]], board = d.soft ? 3.6 : 1.6;
    const pass = (pick: (n: number, i: Put) => boolean) => {
      for (const p of new Set([floor, thing])) { const mine = (n: number, i: Put) => !i.spin && pick(n, i) && (n ? thing : floor) === p; use(p, { ...all, v: w, bias: p === thing ? 1.6 : board }); for (const again of face ? [0, 1] : [0]) each(p, mine, i => ({ v: w, t, cs, home: this.home(i, w, !face && i !== list[0]), again })); }
      const q = made.move.at(-1)!; if (list.some(i => i.spin)) { use(q, { ...all, bias: 1.6 }); each(q, (n, i) => !!i.spin && pick(n, i), () => ({})); }
    };
    pass((_, i) => !clear(i)); const glassy = list.filter(clear); if (glassy.length) { gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false); this.loosely(this.panes(glassy), gl.TRIANGLES, 0); gl.depthMask(true); gl.disable(gl.BLEND); bind(0, tx.pal); pass((_, i) => clear(i)); }
    const pts = this.lines?.({ v, t, cs, cam, still }); if (pts) this.loosely(pts, gl.POINTS, s);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.viewport(0, 0, W, H); gl.disable(gl.DEPTH_TEST); bind(0, big.im); bind(1, big.ids); bind(2, big.deep); bind(3, null);
    use(made.down, { im: 0, ids: 1, deep: 2, N: s, rim, size: [1, 1], to: [0, 0, 1, 1], src: [0, 0, 1, 1] }); gl.bindVertexArray(this.quad); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); gl.enable(gl.DEPTH_TEST); for (let n = 0; n < 3; n++) bind(n, null); gl.bindVertexArray(null);
  }
  /** 透明方塊朝著鏡頭的三面: 隔著它看到的東西亮一兩階 */
  protected panes(items: Put[]) {
    const { g, vh, box: [NX, NY] } = this.plan, [c, s] = this.cs, out: number[] = [];
    for (const i of items) {
      const m = this.items.get(i.id)!, [[x0, x1], [y0, y1], [z0, z1]] = m.clear!, [hx, hy] = i.hop ?? [0, 0];
      const P = (x: number, y: number, z: number) => { const [a, b] = turned([x * g, y * g], [m.shape[0], m.shape[1]], i.k), X = a + i.o[0], Y = b + i.o[1], Z = z * vh + i.o[2], q = this.at(X, Y, Z), u = X - NX / 2, w = Y - NY / 2; return [q[0] + hx, q[1] + hy, -(u * (c + s) + w * (c - s) + Z + (NX + NY) / 2 - 1100) / 1500 - (i.top ? .6 : 0)]; };
      const ring = [[x0, y0], [x1, y0], [x1, y1], [x0, y1]], add = (q: number[][], a: number) => { for (const n of [0, 1, 2, 0, 2, 3]) out.push(...q[n], a, a, a, a); };
      add(ring.map(([x, y]) => P(x, y, z1)), 1 - .925 ** (m.lift?.top ?? 0)); const mid = P((x0 + x1) / 2, (y0 + y1) / 2, z0)[1];
      for (let n = 0; n < 4; n++) { const a = ring[n], b = ring[(n + 1) % 4], q = [P(a[0], a[1], z0), P(b[0], b[1], z0), P(b[0], b[1], z1), P(a[0], a[1], z1)]; if ((q[0][1] + q[1][1]) / 2 > mid + 1e-3) add(q, 1 - .925 ** (m.lift?.side ?? 0)); }
    }
    return new Float32Array(out);
  }
  /** 每一點: x, y, 深度, 顏色四個。不算是哪一件 */
  private loosely(pts: Float32Array, kind: number, S: number) {
    const { gl, made: { flat }, plan: { size } } = this; gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.NONE]); gl.bindVertexArray(this.loose.vao); gl.bindBuffer(gl.ARRAY_BUFFER, this.loose.buf); gl.bufferData(gl.ARRAY_BUFFER, pts, gl.STREAM_DRAW);
    gl.useProgram(flat.p); gl.uniform2fv(flat.u.size, size); gl.uniform1f(flat.u.S, S); gl.drawArrays(kind, 0, pts.length / 7); gl.drawBuffers([gl.COLOR_ATTACHMENT0, gl.COLOR_ATTACHMENT1]);
  }
}

/** 轉盤: 手拖多少就轉多少, 放手帶著手的速度滑到最近的一個停住。不要動畫的人: 直接換過去 */
export class Dial {
  angle = 315; private to = 315; private speed = 0; private held: { x: number; from: number; last: XY[] } | null = null; private last = 0;
  private still = matchMedia('(prefers-reduced-motion: reduce)');
  /** reach: 拖幾個螢幕像素是一弧度; moved: 要再畫 */
  constructor(private reach: () => number, private moved: () => void) {}
  get busy() { return !!this.held || this.angle !== this.to || !!this.speed; }
  /** 看過去是第幾個方向: 斜角和它右邊的正面算同一個 (箱子的 x 往畫面的右邊) */
  get side() { return ((Math.ceil(this.to / 90 - 1e-6) % 4) + 4) % 4; }
  reset() { this.angle = this.to = 315; this.speed = 0; this.held = null; }
  grab(x: number) { this.held = { x, from: this.angle, last: [[performance.now(), this.angle]] }; this.speed = 0; }
  drag(x: number) {
    const h = this.held; if (!h) return; const a = h.from - (x - h.x) / this.reach() * 180 / Math.PI; this.angle = this.still.matches ? Math.round(a / 45) * 45 : a;
    h.last.push([performance.now(), this.angle]); if (h.last.length > 6) h.last.shift(); this.moved();
  }
  /** calm: 瀏覽器拿去捲頁面了, 不帶速度 */
  drop(calm = false) {
    const h = this.held; if (!h) return; this.held = null; const now = performance.now(), a = h.last.find(p => now - p[0] < 90);
    this.speed = !calm && !this.still.matches && a && now > a[0] + 8 ? Math.max(-540, Math.min(540, (this.angle - a[1]) / (now - a[0]) * 1000)) : 0;
    this.to = Math.round((this.angle + this.speed * .22) / 45) * 45; if (this.still.matches) this.reset2(); this.last = now; this.moved();
  }
  /** 鍵盤: 轉 n 個停的地方。按住不放也是一個一個轉 */
  turn(n: number) { if (this.held || Math.abs(this.to - this.angle) > 50) return; if (!this.busy) this.last = performance.now(); this.to = Math.round(this.to / 45 + n) * 45; if (this.still.matches) this.reset2(); this.moved(); }
  private reset2() { this.angle = this.to = ((this.to % 360) + 360) % 360; this.speed = 0; }
  private ms = 0; private was = 0;
  /** 轉著的時候畫大幾倍再縮。看到的比一格一個像素小很多, 或是這台跟不上 (手機), 就不放大 */
  fine(zoom: number) { const now = performance.now(), dt = now - this.was; this.was = now; if (this.busy && dt < 200) this.ms = this.ms * .9 + dt * .1; return zoom * (devicePixelRatio || 1) > .6 && this.ms < 24 ? 2 : 1; }
  /** 走到現在: 像有重量的轉盤 */
  step(now: number) {
    const dt = Math.min(.1, (now - this.last) / 1000); this.last = now; if (this.held || (this.angle === this.to && !this.speed) || dt <= 0) return;
    const w = 5.5, n = Math.max(1, Math.ceil(dt / .004)), h = dt / n; for (let i = 0; i < n; i++) { this.speed += (-2 * w * this.speed - w * w * (this.angle - this.to)) * h; this.angle += this.speed * h; }
    if (Math.abs(this.angle - this.to) < .12 && Math.abs(this.speed) < 2) this.reset2();
  }
}
const HOW: WebGLContextAttributes = { antialias: false, alpha: true, premultipliedAlpha: true, powerPreference: 'high-performance' };
/** 這台用哪一種畫: 真的畫二十萬個點量一下。顯示卡不到一毫秒; 沒有顯示卡、用軟體模擬的要十幾毫秒以上, 改用 turnPlain.ts。不看顯示卡的名字 */
export function fast() {
  const gl = document.createElement('canvas').getContext('webgl2', HOW); if (!gl || gl.getParameter(gl.MAX_TEXTURE_SIZE) < 4096) return false; const p = gl.createProgram()!, px = new Uint8Array(4);
  for (const [type, src] of [[gl.VERTEX_SHADER, 'void main() { gl_PointSize = 2.; gl_Position = vec4(float(gl_VertexID % 499) / 250. - 1., float(gl_VertexID / 499) / 200. - 1., 0, 1); }'], [gl.FRAGMENT_SHADER, 'out vec4 c; void main() { c = vec4(1); }']] as const) { const s = gl.createShader(type)!; gl.shaderSource(s, HEAD + src); gl.compileShader(s); gl.attachShader(p, s); }
  gl.linkProgram(p); gl.useProgram(p); let ms = 1e9; for (let n = 0; n < 4; n++) { const t = performance.now(); gl.drawArrays(gl.POINTS, 0, 2e5); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px); ms = Math.min(ms, performance.now() - t); } gl.getExtension('WEBGL_lose_context')?.loseContext(); return ms < 6;
}
