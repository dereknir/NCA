/* gl.js — 天空的畫法 (WebGL2)。整個場景畫在一張低解析度的畫布上, 一個點就是一格, 再由 CSS 整數倍放大, 所以全部落在格子上。
   投影是立體投影 r = 2f·tan(θ/2), 小範圍的形狀不變形。這裡只管畫, 誰在哪裡、多亮都是 sky.js 算好傳進來的。 */
const HEAD = `#version 300 es
precision highp float; precision highp int;
uniform mat3 view, sky; uniform float f, focus, blur; uniform vec2 mid, size;
const float BAYER[16] = float[16](0.,8.,2.,10.,12.,4.,14.,6.,3.,11.,1.,9.,15.,7.,13.,5.);
float bayer(vec2 p){ ivec2 i = ivec2(p) & 3; return (BAYER[i.y * 4 + i.x] + .5) / 16.; }
float hash(vec2 p){ vec3 a = fract(vec3(p.xyx) * .1031); a += dot(a, a.yzx + 33.33); return fract((a.x + a.y) * a.z); }
vec2 proj(vec3 c){ return mid + 2. * f * c.xy / max(1. + c.z, 1e-3); }
vec3 ray(vec2 p){ vec2 a = (p - mid) / (2. * f); float k = dot(a, a); return vec3(2. * a, 1. - k) / (1. + k); }
vec4 at(vec2 p){ return vec4(p / size * 2. - 1., 0., 1.); }
const vec4 NOWHERE = vec4(9.);
// 字後面的那一塊: 1 是照常, 0 是壓暗
uniform vec4 box; uniform float hush, edge;
float open(vec2 p, float k){ return smoothstep(0., edge * k, length(max(abs(p - box.xy) - box.zw, 0.))); }
`;
const FULL = `${HEAD}void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

/** 望遠鏡裡最多幾團雲氣 */
export const CLOUDS = 10;
/** 算好的銀河涵蓋銀緯幾度以內 */
const BAND = 52;
// 銀河的細節算一次就好, 存成一張: 紅是多亮, 綠是多暖, 藍是紅色的星雲。橫的是銀經, 直的是銀緯
const MILKY = `${HEAD}uniform sampler2D tex; out vec4 o;
// 沿著銀道面繞一圈接得起來的雜訊: per 是一圈有幾格
float ring(vec2 p, float per){ vec2 i = floor(p), u = p - i; u = u * u * (3. - 2. * u); float x0 = mod(i.x, per), x1 = mod(i.x + 1., per); return mix(mix(hash(vec2(x0, i.y)), hash(vec2(x1, i.y)), u.x), mix(hash(vec2(x0, i.y + 1.)), hash(vec2(x1, i.y + 1.)), u.x), u.y); }
float cloudy(vec2 p, float per){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * ring(p, per); p = p * 2. + vec2(5.37, 17.3); per *= 2.; a *= .5; } return s / .97; }
float ridge(vec2 p, float per){ float s = 0., a = .55; for (int i = 0; i < 4; i++){ float r = 1. - abs(2. * ring(p, per) - 1.); s += a * r * r; p = p * 2. + vec2(3.71, 9.1); per *= 2.; a *= .5; } return s; }
// 幾團紅的星雲: 銀經、銀緯 (度)、多大。位置是真的: 船底座、礁湖、老鷹、北美洲、薔薇、獵戶座
const vec3 NEBULA[6] = vec3[6](vec3(-72.4, -.7, 1.5), vec3(6., -1.3, 1.), vec3(17., .8, .8), vec3(85., -1., 1.6), vec3(-153.7, -2., 1.2), vec3(-151., -19.4, 1.1));
void main(){
  vec2 deg = vec2(gl_FragCoord.x / size.x * 360. - 180., (gl_FragCoord.y / size.y * 2. - 1.) * ${BAND}.), p = vec2(deg.x + 180., deg.y) / 10.; float n = cloudy(p * vec2(1., 1.6) + vec2(0., 3.), 36.), m = cloudy(p * vec2(2., 3.) + vec2(0., 40.), 72.);
  vec2 w = vec2(n, m) - .5, q = vec2(p.x, p.y + .5 * w.x), torn = deg + w * vec2(16., 11.) + (vec2(cloudy(p * vec2(4., 6.) + vec2(0., 210.), 144.), cloudy(p * vec2(4., 6.) + vec2(0., 250.), 144.)) - .5) * vec2(5., 4.);   // 整塊的亮暗也跟著撕開
  vec4 t = textureLod(tex, vec2(torn.x / 360. + .5, .5 - torn.y / 180.), 0.);
  float veil = ridge(q * vec2(2., 7.) + w * vec2(1.6, 3.) + vec2(0., 80.), 72.), near = exp(-deg.y * deg.y / 110.);
  // 暗帶: 雲厚的地方遮住後面, 兩層, 邊緣清楚。用雲的深淺來切, 不用脊線, 不然亮的雲裡會繞出一圈一圈的線
  float dust = cloudy(q * vec2(1., 3.) + w * vec2(.5, 1.1) + vec2(0., 130.), 36.) + .22 * (veil - .35) + .06 * near, lane = (.5 * smoothstep(.56, .60, dust) + .5 * smoothstep(.64, .68, dust)) * near;
  float v = t.r * (.34 + .85 * n * n + 2.3 * (m - .22) * veil) * (1. - .78 * lane) * 1.08; if (v > .45) v = .45 + .46 * (1. - exp((.45 - v) / .55));   // 越亮收越多: 不搶星, 裡面的絲也還在
  float warm = clamp(t.g * 1.5 + .5 * lane + .9 * (n - .52), 0., 1.), red = 0.;
  for (int i = 0; i < 6; i++){ vec2 e = (deg - NEBULA[i].xy) / NEBULA[i].z; float r = dot(e, e); if (r < 9.) red = max(red, exp(-r) * (.35 + 2.08 * m * veil)); }
  o = vec4(clamp(vec3(v, warm, red * (1. - lane)), 0., 1.), 1.); }`;
// 銀河二十階、望遠鏡裡的雲氣二十四階, 階和階之間用一點點網點
const SKY = `${HEAD}
uniform sampler2D tex, mistTex; uniform mat3 galaxy; uniform float milky, haze; uniform vec3 east, north; uniform vec2 snap; out vec4 o;
// 銀河的顏色: 由暗到亮七個, 中間再分, 一共二十階; 冷的在兩臂, 暖的在中心和暗帶旁邊, 星雲是紅的
const vec3 COLD[7] = vec3[7](vec3(10,10,21), vec3(13,15,33), vec3(19,24,50), vec3(31,40,78), vec3(52,65,114), vec3(88,102,154), vec3(140,150,196));
const vec3 WARM[7] = vec3[7](vec3(10,10,21), vec3(17,15,29), vec3(33,25,40), vec3(58,42,54), vec3(95,70,72), vec3(146,112,100), vec3(202,168,142));
vec3 ramp(vec3 a[7], float t){ int i = int(min(floor(t * 6.), 5.)); return mix(a[i], a[i + 1], t * 6. - float(i)); }
const vec3 GREY[10] = vec3[10](vec3(10,10,21), vec3(14,16,29), vec3(20,23,40), vec3(28,33,54), vec3(39,47,72), vec3(54,65,95), vec3(74,88,122), vec3(100,117,153), vec3(134,152,186), vec3(178,193,220));
const vec3 GOLD[10] = vec3[10](vec3(10,10,21), vec3(17,16,25), vec3(27,24,31), vec3(40,34,38), vec3(58,48,46), vec3(82,67,56), vec3(113,92,69), vec3(150,123,86), vec3(191,161,112), vec3(228,202,150));
vec3 ramp10(vec3 a[10], float t){ int i = int(min(floor(t * 9.), 8.)); return mix(a[i], a[i + 1], t * 9. - float(i)); }
vec3 milk(vec3 g, float d){
  float b = degrees(asin(clamp(g.z, -1., 1.))); if (abs(b) > ${BAND}.) return ramp(COLD, 0.);
  vec3 t = textureLod(tex, vec2(atan(g.y, g.x) / 6.2831853 + .5, b / ${2 * BAND}. + .5), 0.).rgb; float soft = mix(.5, d, .55), k = min(floor(clamp(t.r * milky, 0., 1.) * 20. + soft), 20.) / 20.;
  return mix(ramp(COLD, k), ramp(WARM, k), floor(t.g * 5. + d) / 5.) + vec3(92., 26., 48.) * floor(clamp(t.b * milky * 1.5, 0., 1.) * 8. + soft) / 8.;
}
void main(){
  float d = bayer(gl_FragCoord.xy), dd = mix(.5, d, .92);
  o = vec4(vec3(10., 10., 21.) / 255., 1.);
  if (milky > .004) o.rgb = milk(galaxy * (transpose(sky) * (transpose(view) * ray(gl_FragCoord.xy))), d) / 255.;
  if (haze > .003){
    // 用離主星幾格來算: 天在漂的時候, 雲氣跟著星星整片一起換格; 網點留在螢幕上不動, 不然每換一格整片網點會反過來, 像在閃
    vec3 c = transpose(sky) * (transpose(view) * ray(snap + floor(gl_FragCoord.xy) - floor(snap))); vec2 p = vec2(dot(c, east), dot(c, north)) * 57.2958 / ${2 * 3.8} + .5;
    if (max(abs(p.x - .5), abs(p.y - .5)) > .5) return;
    vec3 t = textureLod(mistTex, p, 0.).rgb; float x = t.r * 3. * haze * (1. - hush * (1. - open(gl_FragCoord.xy, 4.))); x = max(x / (1. + .42 * x) - .05, 0.); float k = min(floor(clamp(x, 0., 1.) * 24. + mix(.5, d, .6)), 24.) / 24.;
    o.rgb = max(o.rgb, mix(ramp10(GREY, k), ramp10(GOLD, k), floor(clamp((t.g - .15) / .7, 0., 1.) * 6. + d) / 6.) / 255.); }
}`;

// 望遠鏡裡的雲氣, 換主星的時候算一次。一顆亮星一團: cloud 是離主星幾度 (東, 北)、多亮、多大 (度); drift 是多暖 (0 灰藍、1 金)、往哪一邊散、偏一邊多少
const MIST = `${HEAD}
uniform float seed; uniform vec4 cloud[${CLOUDS}], drift[${CLOUDS}]; uniform int clouds; out vec4 o;
float noise(vec2 p){ vec2 i = floor(p), u = fract(p); u = u * u * (3. - 2. * u); return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
float noise2(vec2 p){ return .64 * noise(p) + .36 * noise(mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3); }
float noise3(vec2 p){ float s = 0., a = .57; for (int i = 0; i < 3; i++){ s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; } return s; }
void main(){
  vec2 p = (gl_FragCoord.xy / size - .5) * ${2 * 3.8}, s = p + seed, w = vec2(noise2(s * 1.7 + 3.1), noise2(s * 1.7 + 19.7)) - .5; float wide = 0., hot = 0., gold = 0.;
  for (int i = 0; i < clouds; i++){
    vec2 q = p - cloud[i].xy; float r0 = length(q), size = cloud[i].w; q += w * .9 * min(r0, .6);   // 邊緣不是圓的: 越外面推得越歪
    float r = length(q) / (size * (1. + drift[i].w * dot(q, drift[i].yz) / max(r0, .02))), a = exp(-r * .6), b = 1. / (1. + r0 * r0 / (.42 * size)), b3 = b * b * b;
    wide += cloud[i].z * (a * a * a + .22 * a); hot += cloud[i].z * b3; gold = max(gold, drift[i].x * b3 * b * b); }
  // 一絲一絲的: 順著同一個方向拉長的雜訊, 粗細三層, 只留脊線; 暗的塵埃把亮的地方撕開
  vec2 u = vec2(cos(seed * 1.7), sin(seed * 1.7)), v = s + w * .5 + (vec2(noise(s * 7.), noise(s * 7. + 9.)) - .5) * .12, l = vec2(dot(v, u), dot(v, vec2(-u.y, u.x)));
  float f1 = 1. - abs(2. * noise(vec2(l.x * 1.3, l.y * 6.5)) - 1.), f2 = 1. - abs(2. * noise(vec2(l.x * 2.6 + 5., l.y * 15.) + 31.) - 1.), f3 = 1. - abs(2. * noise(vec2(l.x * 5. + 9., l.y * 34.) + 77.) - 1.);
  float n = .8 * noise3(s * 2.6 + w * 1.8) + .2 * noise2(v * 13.), lane = smoothstep(.56, .68, noise3(vec2(l.x * 1.6, l.y * 4.2) + 50.) + .1 * (noise(v * 17.) - .5));
  float x = wide * (.3 + 1.35 * smoothstep(.25, .75, n)) * (.5 + .55 * f1 * f1 * smoothstep(.2, .6, n) + .3 * f2 * f2 + .22 * f3 * f3 * f3) * (1. - .6 * lane) + .6 * hot * (1. - .25 * lane);
  o = vec4(x * 1.45 / 3., gold, 0., 1.); }`;

// 小物的淡圖: 貼在天球上的一塊, 切成 9×9 才彎得過來
const FIGURE_V = `${HEAD}
layout(location=0) in vec2 uv; uniform vec3 fc, fr, fu; uniform vec2 wh, from; uniform float unit; out vec2 t;
void main(){ vec2 a = (uv - .5) * wh * vec2(1., -1.) / (2. * unit); float k = dot(a, a); vec3 c = view * (sky * ((2. * a.x * fr + 2. * a.y * fu + (1. - k) * fc) / (1. + k)));
  t = from + uv * wh; gl_Position = c.z < -.6 ? NOWHERE : at(proj(c)); }`;
const FIGURE_F = `${HEAD}
in vec2 t; uniform sampler2D tex; uniform vec2 wh, from; uniform float show, lit, level; out vec4 o;
const vec3 TONE[10] = vec3[10](vec3(10,10,21), vec3(16,21,42), vec3(21,28,57), vec3(28,38,76), vec3(37,50,98), vec3(48,65,122), vec3(62,83,147), vec3(81,105,173), vec3(107,133,199), vec3(140,166,222));
float tone(ivec2 p){ return texelFetch(tex, p, 0).r * 255. / 28.; }
// 圖上一點差不多是畫面上一格, 歪著、拉近的時候才對不齊: 每一階自己的邊順成曲線, 還是一刀切開不糊; 階和階之間補半階
void main(){
  if (show < bayer(gl_FragCoord.xy)) discard;
  vec2 i = floor(t), x = t - i - .5; float part[9] = float[9](0., 0., 0., 0., 0., 0., 0., 0., 0.), sum = 0.;
  vec3 wx = vec3(.5 * (.5 - x.x) * (.5 - x.x), .75 - x.x * x.x, .5 * (.5 + x.x) * (.5 + x.x)), wy = vec3(.5 * (.5 - x.y) * (.5 - x.y), .75 - x.y * x.y, .5 * (.5 + x.y) * (.5 + x.y));
  for (int b = 0; b < 3; b++) for (int a = 0; a < 3; a++){ ivec2 c = ivec2(i) + ivec2(a - 1, b - 1); bool out_ = c.x < int(from.x) || c.y < int(from.y) || c.x >= int(from.x + wh.x) || c.y >= int(from.y + wh.y);
    int l = out_ ? 0 : int(tone(c) + .5); float w = wx[a] * wy[b]; part[l] += w; sum += w * float(l); }
  float cover = 1. - part[0]; if (cover < .5) discard;
  int k = 1; for (int l = 2; l < 9; l++) if (part[l] > part[k]) k = l;
  float l = float(k) + floor(clamp(sum / cover - float(k), -.5, .5) * 2. + .5) * .5 + (lit > .5 ? 1. : 0.); int n = int(l); o = vec4(mix(TONE[n], TONE[min(n + 1, 9)], l - float(n)) / 255. * level, .86); }`;

// 星的圖 (stars.webp): 十一種大小一種一格 95×95, 紅是多亮, 綠是多白。REACH 是從中心往外幾格, CORE 是還沒對到焦的時候當成多大的圓
const SIZES = `const float REACH[11] = float[11](0., 1., 1., 2., 3., 5., 8., 15., 22., 28., 46.), CORE[11] = float[11](.5, .5, 1., 1.3, 1.8, 2.2, 2.6, 3., 3.6, 4.2, 5.4);
`;
// 星: 一顆一個小方塊。慢慢走的時候, 換到隔壁那一格是用亮度交過去 (總亮度不變), 不是跳過去, 不然整片看起來在抖
const STAR_F = `${HEAD}${SIZES}
flat in vec2 spot; flat in vec3 col; flat in float light, kind, gold; uniform float soft, grow; uniform sampler2D tex; out vec4 o;
vec2 shape(int k, ivec2 d){ int m = max(abs(d.x), abs(d.y)); if (m > 47) return vec2(0.); vec2 c = texelFetch(tex, ivec2(k * 95 + 47 + d.x, 47 - d.y), 0).rg;
  if (focus > 0. && k > 6) c.x *= smoothstep(0., .15, .62 + .5 * grow - float(m) / REACH[k]); return c; }   // 望遠鏡裡光芒慢慢長出來
void main(){
  int k = int(kind + .5); float I = 0.; vec2 p = gl_FragCoord.xy, s = vec2(0.);
  if (blur > .3){   // 還沒對到焦: 一片圓。小的星光攤開就淡掉, 不然幾千顆一起變大會閃一下
    float r = length(p - floor(spot) - .5), R = CORE[k] + blur; I = r < R + .5 ? (.2 + .8 / (1. + blur * blur * .05)) * (.8 + .35 * smoothstep(.55, 1., r / R)) : 0.;
    if (k < 6) I *= max(1. / (1. + blur * blur * (k < 4 ? .7 : .16)), k < 4 ? 0. : .5); s.y = .55; }
  else {
    vec2 q = spot - .5, b = floor(q), g = smoothstep(.5 - soft, .5 + soft, fract(q)); ivec2 d = ivec2(floor(p)) - ivec2(b);
    for (int j = 0; j < 4; j++){ ivec2 n = ivec2(j & 1, j >> 1); float w = (n.x == 1 ? g.x : 1. - g.x) * (n.y == 1 ? g.y : 1. - g.y); if (w > 0.){ vec2 c = shape(k, d - n); s += w * vec2(c.x * c.x, c.y); } }
    I = sqrt(s.x); }
  I = floor(I * (kind > 1.5 ? mix(light, 1., s.y) : light) * 20. + .5) / 20.; if (I < .04) discard;   // 變暗的是光暈, 核心留白
  o = vec4(mix(mix(col, col * col, .75), vec3(1.), s.y * (gold > .5 ? .75 : 1.)) * I, 1.);
}`;
// 歌詞的星: 位置每一格由 sky.js 算 (要拿來點、拿來放字)。望遠鏡裡大一兩號, 主星最大
const LYRIC_V = `${HEAD}${SIZES}
layout(location=0) in vec4 a; layout(location=1) in vec4 b; flat out vec2 spot; flat out vec3 col; flat out float light, kind, gold;
void main(){ spot = a.xy; light = a.z; kind = a.w; col = b.rgb; gold = b.a; float size = 15.;
  // 變暗是換小一號, 不是整顆變透明: 核心小一點還是白的, 光芒跟著縮。最小的那號才真的暗下去
  kind = focus > 0. ? gold > .5 ? 10. : kind + (kind > 2.5 ? 4. : 3.) : gold > .5 ? 9. : kind + 2.; if (focus > 0.) spot = floor(spot) + .5;
  float s = (1. - clamp(light, 0., 1.)) * kind, n = min(floor(s), kind - 1.);
  kind -= n; light = light < .01 ? 0. : kind < 1.5 ? 1. - .9 * (s - n) : 1. - .2 * (s - n); size = 2. * REACH[int(kind + .5)] + 4.;
  gl_Position = light < .01 ? NOWHERE : at(floor(spot) + .5); gl_PointSize = size + blur * 2.; }`;
// 背景的小星: 只有方向和亮度, 位置在這裡算。望遠鏡裡跟主星一起換格 (snap), 整片一起走
const DUST = `
layout(location=0) in vec4 a; layout(location=1) in vec2 b; uniform float limit, gain;
vec3 tint(float t){ return t < .55 ? vec3(.68, .76, 1.) : t < .8 ? vec3(.93, .94, 1.) : t < .93 ? vec3(1., .86, .7) : vec3(1., .72, .55); }
float seen(){ return clamp((limit - a.w) / .8, 0., 1.) * b.x * gain; }`;
// land 是地面的形狀 (earth.js): 星碰到星球、崖、船的整顆不畫, 不切一半
// 站在地面就看得到一成 (最亮的不算, 靠近地平線更少), 亮度跟躺下以後一樣; 標題和按鈕後面 (keep) 沒有
const DUST_V = `${HEAD}${SIZES}${DUST} uniform vec2 snap; uniform float standing; uniform vec4 keep[8], drop; uniform sampler2D land; flat out vec2 spot; flat out vec3 col; flat out float light, kind, gold;
void main(){ vec3 w = sky * a.xyz, c = view * w; spot = proj(c); light = seen();
  float few = a.w < 3.6 ? 0. : clamp(((a.w < 5.6 ? .34 : .2) * mix(.25, 1., smoothstep(.02, .5, w.z)) - fract(float(gl_VertexID) * .618034)) * 60., 0., 1.);
  if (few > 0.){ if (standing > 0.) for (int i = 0; i < 8; i++) few *= mix(1., smoothstep(0., edge, length(max(abs(spot - keep[i].xy) - keep[i].zw, 0.))), standing); light = max(light, clamp((7. - a.w) / .8, 0., 1.) * b.x * gain * few); }
  kind = a.w < 4.3 ? 2. : a.w < 5.3 ? 1. : 0.; gold = -1.; col = tint(b.y); float size = kind > .5 ? 5. : 3., clear = 1. - hush * (1. - open(spot, 1.));
  if (focus > 0.){ kind = a.w < 5.2 ? 6. : a.w < 5.9 ? 5. : a.w < 6.4 ? 4. : a.w < 6.75 ? 3. : a.w < 7.8 ? 2. : a.w < 9.4 ? 1. : 0.; if (kind > 2.5) light = clamp((limit - a.w) / .8, 0., 1.) * gain; kind = floor(kind * clear + .01);   // 大的星核心不會變暗, 字後面的換成小的
    spot = floor(snap) + floor(spot - snap + .5) + .5; size = 2. * REACH[int(kind)] + 3.; }
  if (drop.x > 0.) light *= smoothstep(size + 4., size + 9., texture(land, spot * drop.xy + drop.zw).r * 64.);
  light *= clear; gl_Position = c.z < -.75 || light < .02 ? NOWHERE : at(floor(spot) + .5); gl_PointSize = size + blur * 2.; }`;

// 線段: 一格寬、一格接一格。連線、虛線、尾巴 (這一格畫面和上一格畫面之間連一段) 都用這個
const SEGMENT = `
flat out vec2 p0, p1; flat out vec3 col; flat out float dash;
void segment(vec2 A, vec2 B){ vec2 d = B - A; float l = length(d); vec2 u = l > 1e-4 ? d / l : vec2(1, 0), n = vec2(-u.y, u.x), k = vec2(float(gl_VertexID & 1), float(gl_VertexID >> 1));
  p0 = A; p1 = B; gl_Position = at(mix(A - u * .8, B + u * .8, k.x) + n * (k.y * 2. - 1.) * .8); }`;
const LINE_V = `${HEAD}${SEGMENT} layout(location=0) in vec4 a; layout(location=1) in vec4 b; void main(){ col = b.rgb; dash = b.a; segment(a.xy, a.zw); }`;
const TAIL_V = `${HEAD}${SEGMENT} layout(location=0) in vec4 a; layout(location=1) in vec4 b; uniform float gain;
void main(){ col = b.rgb * gain; dash = 0.; if (b.a <= 0. || distance(a.xy, a.zw) > size.x * .8){ gl_Position = NOWHERE; return; } segment(a.xy, a.zw); }`;
const DUST_TAIL_V = `${HEAD}${DUST}${SEGMENT} uniform mat3 view0, sky0; uniform float f0; uniform vec2 mid0;
void main(){ vec3 c = view * (sky * a.xyz), e = view0 * (sky0 * a.xyz); vec2 A = mid0 + 2. * f0 * e.xy / max(1. + e.z, 1e-3), B = proj(c); float v = seen(); col = tint(b.y) * v; dash = 0.;
  if (v < .02 || a.w > limit - .6 || min(c.z, e.z) < -.7 || distance(A, B) > size.x * .8){ gl_Position = NOWHERE; return; } segment(A, B); }`;
const LINE_F = `${HEAD}
flat in vec2 p0, p1; flat in vec3 col; flat in float dash; out vec4 o;
void main(){ vec2 p = gl_FragCoord.xy, A = floor(p0) + .5, D = floor(p1) + .5 - A; bool flat_ = abs(D.x) >= abs(D.y); float m = flat_ ? D.x : D.y;
  if (abs(m) < .5){ if (distance(p, A) > .6) discard; }
  else { float s = (flat_ ? p.x - A.x : p.y - A.y) / m, e = flat_ ? p.y - A.y - D.y * s : p.x - A.x - D.x * s; if (s < -.001 || s > 1.001 || e > .5 || e <= -.5) discard; }
  if (dash > 0. && mod(floor(max(abs(p.x - A.x), abs(p.y - A.y)) + .5), dash) >= dash * .5) discard;
  o = vec4(col, 1.); }`;
// 尾巴累積在另一張圖上, 每一格畫面變暗一點; 貼上來的時候收成 18 階, 末端才會真的淡到黑
const TAILS = `${HEAD}uniform sampler2D tex; out vec4 o;
void main(){ vec3 c = texelFetch(tex, ivec2(gl_FragCoord.xy), 0).rgb * (1. - min(hush * 1.33, 1.) * (1. - open(gl_FragCoord.xy, 1.))); float m = max(c.r, max(c.g, c.b)), l = floor(m * 18. + .5) / 18.; if (m < .035 || l <= 0.) discard; o = vec4(c * l / m, 1.); }`;
const FLAT = `${HEAD}uniform vec4 colour; out vec4 o; void main(){ o = colour; }`;
// 四個角的按鈕後面: 從螢幕的角往外慢慢暗下去, 字才看得清楚。box 是角的位置和往橫、往直各暗到多遠
const CORNER = `${HEAD}out vec4 o; void main(){ float k = 1. - smoothstep(.1, 1., length((gl_FragCoord.xy - box.xy) / box.zw)), a = floor(hush * k * 20. + bayer(gl_FragCoord.xy)) / 20.; if (a <= 0.) discard; o = vec4(vec3(10., 10., 21.) / 255., a); }`;
// 望遠鏡的圓
const TUBE = `${HEAD}uniform float radius; uniform vec2 hole; out vec4 o;
void main(){ float r = length(gl_FragCoord.xy - hole), a = clamp((r - radius + 12.) / 12., 0., 1.); a = r > radius ? 1. : floor(a * a * 12. + mix(.5, bayer(gl_FragCoord.xy), .6)) / 12.; if (a <= 0.) discard; o = vec4(vec3(4., 4., 8.) / 255., a); }`;

const TEX = { tails: 0, milky: 1, figures: 2, stars: 3, band: 4, mist: 5, land: 6 }, MESH = 9;

/** @param {HTMLCanvasElement} canvas @param {number} stars 歌詞的星有幾顆 @param {{ milky: string, figures: string, stars: string }} pictures */
export async function makeGL(canvas, stars, pictures) {
  const g = canvas.getContext('webgl2', { alpha: false, antialias: false, preserveDrawingBuffer: true, powerPreference: 'high-performance' });
  if (!g) return null;
  const half = g.getExtension('EXT_color_buffer_float') || g.getExtension('EXT_color_buffer_half_float');

  const shader = (type, src) => {
    const s = g.createShader(type);
    g.shaderSource(s, src); g.compileShader(s);
    if (!g.getShaderParameter(s, g.COMPILE_STATUS) && !g.isContextLost()) throw new Error(g.getShaderInfoLog(s));
    return s;
  };
  const program = (v, f) => {
    const p = g.createProgram(), uniforms = {};
    g.attachShader(p, shader(g.VERTEX_SHADER, v)); g.attachShader(p, shader(g.FRAGMENT_SHADER, f)); g.linkProgram(p);
    if (!g.getProgramParameter(p, g.LINK_STATUS) && !g.isContextLost()) throw new Error(g.getProgramInfoLog(p));
    for (let i = 0, n = g.getProgramParameter(p, g.ACTIVE_UNIFORMS); i < n; i++) { const u = g.getActiveUniform(p, i); uniforms[u.name.replace('[0]', '')] = [g.getUniformLocation(p, u.name), u.type]; }
    return { p, uniforms };
  };
  /** 可以畫上去的一張圖 */
  const texture = (w, h, format, type, unit, filter) => {
    const t = g.createTexture(), target = g.createFramebuffer();
    g.activeTexture(g.TEXTURE0 + unit); g.bindTexture(g.TEXTURE_2D, t); g.texImage2D(g.TEXTURE_2D, 0, format, w, h, 0, g.RGBA, type, null);
    for (const k of [g.TEXTURE_MIN_FILTER, g.TEXTURE_MAG_FILTER]) g.texParameteri(g.TEXTURE_2D, k, filter);
    g.bindFramebuffer(g.FRAMEBUFFER, target); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, t, 0);
    g.clearColor(0, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT); g.bindFramebuffer(g.FRAMEBUFFER, null);
    return { t, target };
  };
  const none = g.createVertexArray();
  const P = {
    milky: program(FULL, MILKY), mist: program(FULL, MIST), sky: program(FULL, SKY), figure: program(FIGURE_V, FIGURE_F), lyric: program(LYRIC_V, STAR_F), dust: program(DUST_V, STAR_F), line: program(LINE_V, LINE_F),
    tail: program(TAIL_V, LINE_F), dustTail: program(DUST_TAIL_V, LINE_F), tails: program(FULL, TAILS), flat: program(FULL, FLAT), tube: program(FULL, TUBE), corner: program(FULL, CORNER),
  };
  const put = {
    [g.FLOAT]: (l, v) => g.uniform1f(l, v), [g.FLOAT_VEC2]: (l, v) => g.uniform2fv(l, v), [g.FLOAT_VEC3]: (l, v) => g.uniform3fv(l, v),
    [g.FLOAT_VEC4]: (l, v) => g.uniform4fv(l, v), [g.FLOAT_MAT3]: (l, v) => g.uniformMatrix3fv(l, false, v), [g.SAMPLER_2D]: (l, v) => g.uniform1i(l, v), [g.INT]: (l, v) => g.uniform1i(l, v),
  };
  const set = (prog, values) => { for (const k in values) { const u = prog.uniforms[k]; if (u && values[k] !== undefined) put[u[1]](u[0], values[k]); } };

  // 銀河的圖留一份給背景的小星用: 亮的地方星多
  let map = null; const sheets = [];
  const chart = im => { const c = Object.assign(document.createElement('canvas'), { width: 360, height: 180 }), x = c.getContext('2d', { willReadFrequently: true }); x.drawImage(im, 0, 0, 360, 180); map = x.getImageData(0, 0, 360, 180).data; };
  /** 銀經、銀緯 (度) 這裡的銀河多亮, 0 到 1。銀河的圖沒抓到就只少銀河 */
  const glow = (l, b) => map && map[(Math.min(Math.floor(90 - b), 179) * 360 + Math.min(Math.floor(l + 180), 359)) * 4] / 255;
  const picture = async (src, unit, smooth) => {
    const im = new Image(); im.src = src; await im.decode(); if (smooth) chart(im);
    upload(im, unit, smooth);
  };
  const upload = (im, unit, smooth) => {
    g.activeTexture(g.TEXTURE0 + unit); g.bindTexture(g.TEXTURE_2D, sheets[unit] ??= g.createTexture());
    g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL, g.NONE);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, im);
    const kind = smooth ? g.LINEAR : g.NEAREST;
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, kind], [g.TEXTURE_MAG_FILTER, kind], [g.TEXTURE_WRAP_S, smooth ? g.REPEAT : g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
  };
  await Promise.all([picture(pictures.milky, TEX.milky, true).catch(() => {}), picture(pictures.figures, TEX.figures), picture(pictures.stars, TEX.stars)]);

  const buffer = data => { const b = g.createBuffer(); g.bindBuffer(g.ARRAY_BUFFER, b); g.bufferData(g.ARRAY_BUFFER, data, typeof data === 'number' ? g.DYNAMIC_DRAW : g.STATIC_DRAW); return b; };
  /** 每一項: [buffer, 幾個數字, 一筆多長, 從哪裡開始]; each 是一筆畫一次 (instanced) */
  const layout = (specs, each) => {
    const v = g.createVertexArray(); g.bindVertexArray(v);
    specs.forEach(([b, n, stride, from], i) => { g.bindBuffer(g.ARRAY_BUFFER, b); g.enableVertexAttribArray(i); g.vertexAttribPointer(i, n, g.FLOAT, false, stride, from); if (each) g.vertexAttribDivisor(i, 1); });
    g.bindVertexArray(null);
    return v;
  };
  /** 每一格畫面都要重寫的一對陣列 */
  const pair = (n, each) => {
    const a = buffer(n * 16), b = buffer(n * 16), v = layout([[a, 4, 16, 0], [b, 4, 16, 0]], each);
    return { v, fill(x, y, count) { for (const [buf, data] of [[a, x], [b, y]]) { g.bindBuffer(g.ARRAY_BUFFER, buf); g.bufferSubData(g.ARRAY_BUFFER, 0, data, 0, count * 4); } } };
  };
  // 銀河分 16 段算、雲氣 8 段, 一格畫面算一段, 不會頓一下
  const wide = Math.min(innerWidth > 820 ? 4096 : 2048, g.getParameter(g.MAX_TEXTURE_SIZE)), tall = Math.round(wide * 2 * BAND / 360), STRIPS = 16, fog = innerWidth > 820 ? 1024 : 640, PARTS = 8;
  let strip = 0, part = PARTS, misty = -1;
  const band = texture(wide, tall, g.RGBA8, g.UNSIGNED_BYTE, TEX.band, g.LINEAR);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.REPEAT);
  const mist = texture(fog, fog, g.RGBA8, g.UNSIGNED_BYTE, TEX.mist, g.LINEAR);
  /** 在 target 那張圖 (w×h) 上算第 i 段, 總共 n 段 */
  function bake(target, w, h, i, n, prog, values) {
    g.bindFramebuffer(g.FRAMEBUFFER, target); g.viewport(0, 0, w, h); g.disable(g.BLEND); g.enable(g.SCISSOR_TEST); g.scissor(0, Math.floor(h * i / n), w, Math.ceil(h / n) + 1);
    g.useProgram(prog.p); set(prog, { size: [w, h], ...values }); g.bindVertexArray(none); g.drawArrays(g.TRIANGLES, 0, 3);
    g.disable(g.SCISSOR_TEST); g.bindFramebuffer(g.FRAMEBUFFER, null);
  }
  const mesh = [];
  for (let y = 0; y < MESH; y++) for (let x = 0; x < MESH; x++) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) mesh.push((x + i) / MESH, (y + j) / MESH);
  const sheet = layout([[buffer(new Float32Array(mesh)), 2, 8, 0]]), lyric = pair(stars), tail = pair(stars, true), line = pair(1600, true), dust = [];
  let tails = null, tw = 0, th = 0, tailing = false, idle = 0;

  function resize(w, h) {
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (tw === w && th === h) return;
    tw = w; th = h; tailing = false;
    if (tails) { g.deleteTexture(tails.t); g.deleteFramebuffer(tails.target); }
    tails = texture(w, h, half ? g.RGBA16F : g.RGBA8, half ? g.HALF_FLOAT : g.UNSIGNED_BYTE, TEX.tails, g.NEAREST);
  }

  /** 背景的小星換一批。每顆六個數字: 方向、多暗、亮度、顏色; 亮的排前面, 尾巴只給前 most 顆 */
  function stardust(i, data, most = 1400) {
    if (dust[i]) { g.deleteBuffer(dust[i].b); g.deleteVertexArray(dust[i].points); g.deleteVertexArray(dust[i].tails); }
    const b = buffer(data), n = data.length / 6, spec = [[b, 4, 24, 0], [b, 2, 24, 16]];
    dust[i] = { b, n, most: Math.min(most, n), points: layout(spec), tails: layout(spec, true) };
  }

  /** 一格畫面 @param {any} s 見 sky.js 的 paint */
  function draw(s) {
    const { cam } = s, common = { view: cam.view, sky: s.sky, f: cam.f, mid: cam.mid, size: [canvas.width, canvas.height], focus: s.focus, blur: s.blur, snap: s.snap, grow: s.grow, box: s.box, hush: s.hush, edge: s.edge };
    const use = (prog, values) => { g.useProgram(prog.p); set(prog, common); set(prog, values); };
    const fill = (prog, values) => { use(prog, values); g.bindVertexArray(none); g.drawArrays(g.TRIANGLES, 0, 3); };
    // 望遠鏡裡的兩批 (1、2) 靠近了才畫
    const each = (prog, gain, job) => dust.forEach((d, i) => { if (!d.n || i && s.deep < .01) return; set(prog, { gain: i ? gain * s.deep : gain }); job(d); });
    g.disable(g.DEPTH_TEST); if (strip < STRIPS) bake(band.target, wide, tall, strip++, STRIPS, P.milky, { tex: TEX.milky });
    if (s.mist.id >= 0 && s.mist.id !== misty) { misty = s.mist.id; part = 0; }
    if (part < PARTS) bake(mist.target, fog, fog, part++, PARTS, P.mist, s.mist);
    g.viewport(0, 0, canvas.width, canvas.height);
    const brightest = () => { g.enable(g.BLEND); g.blendEquation(g.MAX); g.blendFunc(g.ONE, g.ONE); };

    if (s.tail > .01) { tailing = true; idle = 0; }
    if (tailing) {
      g.bindFramebuffer(g.FRAMEBUFFER, tails.target); g.enable(g.BLEND);
      if (half) { const k = Math.exp(-s.dt / s.fade); g.blendEquation(g.FUNC_ADD); g.blendFunc(g.ZERO, g.CONSTANT_COLOR); g.blendColor(k, k, k, 1); fill(P.flat, { colour: [0, 0, 0, 1] }); }
      else { const k = Math.max(1 / 255, s.dt / s.fade * .4); g.blendEquation(g.FUNC_REVERSE_SUBTRACT); g.blendFunc(g.ONE, g.ONE); fill(P.flat, { colour: [k, k, k, 0] }); }
      brightest();
      if (s.tail > .01) {
        if (s.dustTail) { use(P.dustTail, { limit: s.limit, view0: s.before.view, sky0: s.before.sky, f0: s.before.f, mid0: s.before.mid }); each(P.dustTail, s.tail * .55, d => { g.bindVertexArray(d.tails); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, d.most); }); }
        tail.fill(s.path, s.pathColour, stars); use(P.tail, { gain: s.tail }); g.bindVertexArray(tail.v); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, stars);
      } else if ((idle += s.dt) > s.fade * 7) tailing = false;
      g.bindFramebuffer(g.FRAMEBUFFER, null);
    }

    g.disable(g.BLEND); fill(P.sky, { tex: TEX.band, mistTex: TEX.mist, galaxy: s.galaxy, milky: s.milky, haze: part < PARTS ? 0 : s.mist.haze, east: s.mist.east, north: s.mist.north }); brightest();
    if (s.figures.length) {
      g.blendEquation(g.FUNC_ADD); g.blendFunc(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA);   // 蓋在銀河上, 只透一點點
      use(P.figure, { tex: TEX.figures, unit: s.unit }); g.bindVertexArray(sheet);
      for (const q of s.figures) { set(P.figure, { fc: q.c, fr: q.r, fu: q.u, ...q.art, lit: q.lit ? 1 : 0, level: q.level, show: q.show }); g.drawArrays(g.TRIANGLES, 0, mesh.length / 2); }
      brightest();
    }
    if (tailing) fill(P.tails, { tex: TEX.tails });
    if (s.lineCount) { line.fill(s.lines, s.lineColour, s.lineCount); use(P.line); g.bindVertexArray(line.v); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, s.lineCount); }
    g.blendEquation(g.FUNC_ADD); g.blendFunc(g.ONE, g.ONE_MINUS_SRC_COLOR);   // 星光疊上去, 銀河前面的小星也看得到
    use(P.dust, { limit: s.limit, standing: s.standing, keep: s.keep, soft: s.soft, tex: TEX.stars, land: TEX.land, drop: s.drop }); each(P.dust, s.dust, d => { g.bindVertexArray(d.points); g.drawArrays(g.POINTS, 0, Math.ceil(d.n * s.share)); });
    lyric.fill(s.stars, s.starColour, stars); use(P.lyric, { soft: s.soft, tex: TEX.stars }); g.bindVertexArray(lyric.v); g.drawArrays(g.POINTS, 0, stars);
    g.blendEquation(g.FUNC_ADD); g.blendFunc(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA);
    if (s.corners.length) {
      g.enable(g.SCISSOR_TEST);
      for (const c of s.corners) { const [x, y, w, h] = c.box; g.scissor(Math.floor(x - w), Math.floor(y - h), Math.ceil(2 * w) + 1, Math.ceil(2 * h) + 1); fill(P.corner, c); }
      g.disable(g.SCISSOR_TEST);
    }
    if (s.radius) fill(P.tube, { radius: s.radius, hole: s.hole });
    g.bindVertexArray(null);
  }
  return { canvas, draw, resize, stardust, glow, land: im => upload(im, TEX.land) };
}
