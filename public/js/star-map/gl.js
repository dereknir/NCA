// 天空的畫法 (WebGL2)。整個場景畫在一張低解析度的畫布上, 一個點就是一格, 再由 CSS 整數倍放大, 所以全部落在格子上。
// 投影是立體投影 r = 2f·tan(θ/2), 小範圍的形狀不變形。這裡只管畫, 誰在哪裡、多亮都是 sky.js 算好傳進來的。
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
float open(vec2 p){ return smoothstep(0., edge, length(max(abs(p - box.xy) - box.zw, 0.))); }
`;
const FULL = `${HEAD}void main(){ vec2 p = vec2((gl_VertexID << 1) & 2, gl_VertexID & 2); gl_Position = vec4(p * 2. - 1., 0., 1.); }`;

// 底色、銀河、望遠鏡裡的星雲: 各八階, 階和階之間用網點
const SKY = `${HEAD}
uniform sampler2D tex; uniform mat3 galaxy; uniform float milky, cloud, seed; uniform vec4 source[6]; uniform vec3 east, north, centre; out vec4 o;
float noise(vec2 p){ vec2 i = floor(p), u = fract(p); u = u * u * (3. - 2. * u); return mix(mix(hash(i), hash(i + vec2(1, 0)), u.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), u.x), u.y); }
float fbm(vec2 p){ float s = 0., a = .5; for (int i = 0; i < 5; i++){ s += a * noise(p); p = mat2(1.6, 1.2, -1.2, 1.6) * p + 7.3; a *= .5; } return s; }
const vec3 COLD[8] = vec3[8](vec3(10,10,21), vec3(14,15,32), vec3(20,22,45), vec3(29,32,61), vec3(42,45,80), vec3(61,62,101), vec3(86,84,124), vec3(116,112,148));
const vec3 WARM[8] = vec3[8](vec3(10,10,21), vec3(16,15,31), vec3(26,22,42), vec3(41,33,54), vec3(62,49,69), vec3(88,70,86), vec3(118,97,106), vec3(150,128,130));
const vec3 BLUE[8] = vec3[8](vec3(10,10,21), vec3(12,16,36), vec3(16,26,56), vec3(23,40,82), vec3(35,59,112), vec3(54,84,143), vec3(84,118,174), vec3(126,158,204));
int tone(float v, float d){ return int(min(floor(clamp(v, 0., 1.) * 7. + d), 7.)); }
void main(){
  vec3 c = transpose(sky) * (transpose(view) * ray(gl_FragCoord.xy)), g = galaxy * c; float d = bayer(gl_FragCoord.xy), dd = mix(.5, d, .92), v = 0., warm = 0.;
  if (milky > .004){ vec4 t = textureLod(tex, vec2(atan(g.y, g.x) / 6.2831853 + .5, .5 - asin(clamp(g.z, -1., 1.)) / 3.14159265), 0.); v = t.r * milky; warm = t.g; }
  int t = tone(v, dd); o = vec4((warm > .25 + .5 * d ? WARM[t] : COLD[t]) / 255., 1.);
  if (cloud > .003 && dot(c, centre) > .9){
    vec2 p = vec2(dot(c, east), dot(c, north)) * 57.2958, s = p * 1.15 + seed, w = vec2(fbm(s * 1.1 + 3.1), fbm(s * 1.1 + 9.7)) - .5;
    float n = fbm(s * 1.7 + w * 2.6), k = 1. - abs(2. * fbm(vec2(dot(s, vec2(.82, .57)) * .9, dot(s, vec2(-.57, .82)) * 5.) + w * 1.6) - 1.), e = 0.;
    for (int i = 0; i < 6; i++){ if (source[i].w <= 0.) continue; float r = length(vec2(dot(source[i].xyz, east), dot(source[i].xyz, north)) * 57.2958 - p); e += source[i].w * (.6 * exp(-r * r / .2) + .55 * exp(-r / .8)); }
    float x = e * (.18 + 1.5 * smoothstep(.28, .78, n)) * (.72 + .5 * k * k); x = max(x / (1. + .55 * x) - .05, 0.) * cloud;
    o.rgb = max(o.rgb, BLUE[tone(x, dd)] / 255.); }
}`;

// 小物的淡圖: 貼在天球上的一塊, 切成 9×9 才彎得過來
const FIGURE_V = `${HEAD}
layout(location=0) in vec2 uv; uniform vec3 fc, fr, fu; uniform vec2 wh, from; uniform float unit; out vec2 t;
void main(){ vec2 a = (uv - .5) * wh * vec2(1., -1.) / (2. * unit); float k = dot(a, a); vec3 c = view * (sky * ((2. * a.x * fr + 2. * a.y * fu + (1. - k) * fc) / (1. + k)));
  t = from + uv * wh; gl_Position = c.z < -.6 ? NOWHERE : at(proj(c)); }`;
const FIGURE_F = `${HEAD}
in vec2 t; uniform sampler2D tex; uniform float show, lit, level; out vec4 o;
const vec3 TONE[7] = vec3[7](vec3(0), vec3(16,21,41), vec3(23,30,60), vec3(31,41,80), vec3(41,54,103), vec3(55,71,129), vec3(76,96,160));
void main(){ int l = int(texelFetch(tex, ivec2(t), 0).r * 255. / 50. + .5); if (l == 0 || show < bayer(gl_FragCoord.xy)) discard; if (lit > .5) l++; o = vec4(TONE[l] / 255. * level, 1.); }`;

// 星: 一顆一個小方塊。慢慢走的時候, 換到隔壁那一格是用亮度交過去 (總亮度不變), 不是跳過去, 不然整片看起來在抖
const STAR_F = `${HEAD}
flat in vec2 spot; flat in vec3 col; flat in float light, kind, gold; uniform float soft; out vec4 o;
float shape(int k, ivec2 d){ ivec2 a = abs(d); int m = max(a.x, a.y), n = min(a.x, a.y);
  if (k <= 1) return m == 0 ? 1. : 0.;
  if (k == 2) return d.x >= 0 && d.x <= 1 && d.y >= 0 && d.y <= 1 ? 1. : 0.;
  if (k == 3) return a.x + a.y <= 1 ? 1. : 0.;
  if (k == 4) return m <= 1 ? (n == 0 ? 1. : .72) : n == 0 && m == 2 ? .7 : 0.;
  if (k == 5) return m <= 1 ? (n == 0 ? 1. : .8) : n == 0 && m <= 3 ? (m == 2 ? .85 : .5) : 0.;
  return m <= 1 ? 1. : n == 0 && m <= 5 ? 1. - float(m) * .13 : 0.; }
void main(){
  int k = int(kind + .5); float I = 0., hot = 0.; vec2 p = gl_FragCoord.xy;
  if (focus > 0. && k > 0){   // 望遠鏡裡: 白的圓點, 外面一圈淡淡的光; 還沒對到焦的時候是一片圓
    float r = length(p - floor(spot) - .5), core = (k == 1 ? (gold < -.5 ? .8 : 1.35) : k == 2 ? 1.75 : k == 3 ? 2.2 : k == 4 ? 3. : 4.) * focus, R = core + blur;
    float disc = 1. - smoothstep(R - .5, R + .7, r); disc *= mix(1., (.2 + .8 / (1. + blur * blur * .12)) * (.8 + .35 * smoothstep(.55, 1., r / R)), clamp(blur, 0., 1.));
    float halo = k > 1 ? .62 * exp(-max(r - core, 0.) / (.9 + core * .95)) * (1. - clamp(blur * .4, 0., 1.)) : 0.;
    I = floor(max(disc, halo) * 6. + bayer(p) * .9) / 6.; hot = blur > .5 ? .55 : disc;
  } else {
    k = max(k, 1); vec2 q = spot - .5 - (k == 2 ? .5 : 0.), b = floor(q), g = smoothstep(.5 - soft, .5 + soft, fract(q)); ivec2 d = ivec2(floor(p)) - ivec2(b);
    if (blur > .3){ float r = length(p - floor(spot) - .5); I = r < blur + .5 ? .5 / (1. + blur * .5) : 0.; }
    else I = sqrt((1. - g.x) * (1. - g.y) * shape(k, d) + g.x * (1. - g.y) * shape(k, d - ivec2(1, 0)) + (1. - g.x) * g.y * shape(k, d - ivec2(0, 1)) + g.x * g.y * shape(k, d - ivec2(1, 1)));
    hot = k >= 3 && max(abs(d.x), abs(d.y)) == 0 ? 1. : 0.;
  }
  I = floor(I * light * 12. + .5) / 12.; if (I < .02) discard;
  o = vec4(mix(col, vec3(1.), hot * (gold > .5 ? .55 : k >= 3 ? .9 : .25)) * I, 1.);
}`;
// 歌詞的星: 位置每一格由 sky.js 算 (要拿來點、拿來放字)
const LYRIC_V = `${HEAD}
layout(location=0) in vec4 a; layout(location=1) in vec4 b; flat out vec2 spot; flat out vec3 col; flat out float light, kind, gold;
void main(){ spot = a.xy; light = a.z; kind = a.w; col = b.rgb; gold = b.a; gl_Position = light < .01 ? NOWHERE : at(floor(spot) + .5); gl_PointSize = (focus > 0. ? 34. * max(1., focus) : 15.) + blur * 2.; }`;
// 背景的小星: 只有方向和亮度, 位置在這裡算
const DUST = `
layout(location=0) in vec4 a; layout(location=1) in vec2 b; uniform float limit, gain;
vec3 tint(float t){ return t < .55 ? vec3(.68, .76, 1.) : t < .8 ? vec3(.93, .94, 1.) : t < .93 ? vec3(1., .86, .7) : vec3(1., .72, .55); }
float seen(){ return clamp((limit - a.w) / .8, 0., 1.) * b.x * gain; }`;
const DUST_V = `${HEAD}${DUST} flat out vec2 spot; flat out vec3 col; flat out float light, kind, gold;
void main(){ vec3 c = view * (sky * a.xyz); spot = proj(c); light = seen(); kind = focus > 0. && a.w < 7.9 ? 1. : 0.; if (kind > 0.) light = min(1., light * 1.8);
  light *= 1. - hush * (1. - open(spot)); gold = -1.; col = tint(b.y); gl_Position = c.z < -.75 || light < .02 ? NOWHERE : at(floor(spot) + .5); gl_PointSize = (kind > 0. ? 22. * focus : 5.) + blur * 2.; }`;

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
void main(){ vec3 c = texelFetch(tex, ivec2(gl_FragCoord.xy), 0).rgb * (1. - min(hush * 1.33, 1.) * (1. - open(gl_FragCoord.xy))); float m = max(c.r, max(c.g, c.b)), l = floor(m * 18. + .5) / 18.; if (m < .035 || l <= 0.) discard; o = vec4(c * l / m, 1.); }`;
const FLAT = `${HEAD}uniform vec4 colour; out vec4 o; void main(){ o = colour; }`;
// 望遠鏡的圓
const TUBE = `${HEAD}uniform float radius; uniform vec2 hole; out vec4 o;
void main(){ float r = length(gl_FragCoord.xy - hole), a = clamp((r - radius + 7.) / 7., 0., 1.); a = r > radius ? 1. : floor(a * a * 5. + bayer(gl_FragCoord.xy) * .98) / 5.; if (a <= 0.) discard; o = vec4(vec3(4., 4., 8.) / 255., a); }`;

const TEX = { tails: 0, milky: 1, figures: 2 }, MESH = 9;

/** @param {HTMLCanvasElement} canvas @param {number} stars 歌詞的星有幾顆 @param {{ milky: string, figures: string }} pictures */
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
  const P = {
    sky: program(FULL, SKY), figure: program(FIGURE_V, FIGURE_F), lyric: program(LYRIC_V, STAR_F), dust: program(DUST_V, STAR_F), line: program(LINE_V, LINE_F),
    tail: program(TAIL_V, LINE_F), dustTail: program(DUST_TAIL_V, LINE_F), tails: program(FULL, TAILS), flat: program(FULL, FLAT), tube: program(FULL, TUBE),
  };
  const put = {
    [g.FLOAT]: (l, v) => g.uniform1f(l, v), [g.FLOAT_VEC2]: (l, v) => g.uniform2fv(l, v), [g.FLOAT_VEC3]: (l, v) => g.uniform3fv(l, v),
    [g.FLOAT_VEC4]: (l, v) => g.uniform4fv(l, v), [g.FLOAT_MAT3]: (l, v) => g.uniformMatrix3fv(l, false, v), [g.SAMPLER_2D]: (l, v) => g.uniform1i(l, v),
  };
  const set = (prog, values) => { for (const k in values) { const u = prog.uniforms[k]; if (u) put[u[1]](u[0], values[k]); } };

  const picture = async (src, unit, smooth) => {
    const im = new Image(); im.src = src; await im.decode();
    g.activeTexture(g.TEXTURE0 + unit); g.bindTexture(g.TEXTURE_2D, g.createTexture());
    g.pixelStorei(g.UNPACK_COLORSPACE_CONVERSION_WEBGL, g.NONE);
    g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, im);
    const kind = smooth ? g.LINEAR : g.NEAREST;
    for (const [k, v] of [[g.TEXTURE_MIN_FILTER, kind], [g.TEXTURE_MAG_FILTER, kind], [g.TEXTURE_WRAP_S, smooth ? g.REPEAT : g.CLAMP_TO_EDGE], [g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE]]) g.texParameteri(g.TEXTURE_2D, k, v);
  };
  await Promise.all([picture(pictures.milky, TEX.milky, true), picture(pictures.figures, TEX.figures)]);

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
  const none = g.createVertexArray(), mesh = [];
  for (let y = 0; y < MESH; y++) for (let x = 0; x < MESH; x++) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [0, 1], [1, 0], [1, 1]]) mesh.push((x + i) / MESH, (y + j) / MESH);
  const sheet = layout([[buffer(new Float32Array(mesh)), 2, 8, 0]]), lyric = pair(stars), tail = pair(stars, true), line = pair(1600, true), dust = [];
  let tails = null, target = null, tw = 0, th = 0, tailing = false, idle = 0;

  function resize(w, h) {
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    if (tw === w && th === h) return;
    tw = w; th = h; tailing = false;
    if (tails) { g.deleteTexture(tails); g.deleteFramebuffer(target); }
    tails = g.createTexture(); target = g.createFramebuffer();
    g.activeTexture(g.TEXTURE0); g.bindTexture(g.TEXTURE_2D, tails);
    g.texImage2D(g.TEXTURE_2D, 0, half ? g.RGBA16F : g.RGBA8, w, h, 0, g.RGBA, half ? g.HALF_FLOAT : g.UNSIGNED_BYTE, null);
    g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.NEAREST); g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MAG_FILTER, g.NEAREST);
    g.bindFramebuffer(g.FRAMEBUFFER, target); g.framebufferTexture2D(g.FRAMEBUFFER, g.COLOR_ATTACHMENT0, g.TEXTURE_2D, tails, 0);
    g.clearColor(0, 0, 0, 1); g.clear(g.COLOR_BUFFER_BIT); g.bindFramebuffer(g.FRAMEBUFFER, null);
  }

  /** 背景的小星換一批。每顆六個數字: 方向、多暗、亮度、顏色; 亮的排前面, 尾巴只給前 most 顆 */
  function stardust(i, data, most = 1400) {
    if (dust[i]) { g.deleteBuffer(dust[i].b); g.deleteVertexArray(dust[i].points); g.deleteVertexArray(dust[i].tails); }
    const b = buffer(data), n = data.length / 6, spec = [[b, 4, 24, 0], [b, 2, 24, 16]];
    dust[i] = { b, n, most: Math.min(most, n), points: layout(spec), tails: layout(spec, true) };
  }

  /** 一格畫面 @param {any} s 見 sky.js 的 paint */
  function draw(s) {
    const { cam } = s, common = { view: cam.view, sky: s.sky, f: cam.f, mid: cam.mid, size: [canvas.width, canvas.height], focus: s.focus, blur: s.blur, box: s.box, hush: s.hush, edge: s.edge };
    const use = (prog, values) => { g.useProgram(prog.p); set(prog, common); set(prog, values); };
    const fill = (prog, values) => { use(prog, values); g.bindVertexArray(none); g.drawArrays(g.TRIANGLES, 0, 3); };
    // 望遠鏡裡的兩批 (1、2) 靠近了才畫
    const each = (prog, gain, job) => dust.forEach((d, i) => { if (!d.n || i && s.deep < .01) return; set(prog, { gain: i ? gain * s.deep : gain }); job(d); });
    g.disable(g.DEPTH_TEST); g.viewport(0, 0, canvas.width, canvas.height);
    const brightest = () => { g.enable(g.BLEND); g.blendEquation(g.MAX); g.blendFunc(g.ONE, g.ONE); };

    if (s.tail > .01) { tailing = true; idle = 0; }
    if (tailing) {
      g.bindFramebuffer(g.FRAMEBUFFER, target); g.enable(g.BLEND);
      if (half) { const k = Math.exp(-s.dt / s.fade); g.blendEquation(g.FUNC_ADD); g.blendFunc(g.ZERO, g.CONSTANT_COLOR); g.blendColor(k, k, k, 1); fill(P.flat, { colour: [0, 0, 0, 1] }); }
      else { const k = Math.max(1 / 255, s.dt / s.fade * .4); g.blendEquation(g.FUNC_REVERSE_SUBTRACT); g.blendFunc(g.ONE, g.ONE); fill(P.flat, { colour: [k, k, k, 0] }); }
      brightest();
      if (s.tail > .01) {
        if (s.dustTail) { use(P.dustTail, { limit: s.limit, view0: s.before.view, sky0: s.before.sky, f0: s.before.f, mid0: s.before.mid }); each(P.dustTail, s.tail * .55, d => { g.bindVertexArray(d.tails); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, d.most); }); }
        tail.fill(s.path, s.pathColour, stars); use(P.tail, { gain: s.tail }); g.bindVertexArray(tail.v); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, stars);
      } else if ((idle += s.dt) > s.fade * 7) tailing = false;
      g.bindFramebuffer(g.FRAMEBUFFER, null);
    }

    g.disable(g.BLEND); fill(P.sky, { tex: TEX.milky, galaxy: s.galaxy, milky: s.milky, ...s.cloud }); brightest();
    if (s.figures.length) {
      use(P.figure, { tex: TEX.figures, unit: s.unit, sky: s.figureSky }); g.bindVertexArray(sheet);
      for (const q of s.figures) { set(P.figure, { fc: q.c, fr: q.r, fu: q.u, wh: [q.w, q.h], from: q.at, lit: q.lit ? 1 : 0, level: q.level, show: q.show }); g.drawArrays(g.TRIANGLES, 0, mesh.length / 2); }
    }
    if (tailing) fill(P.tails, { tex: TEX.tails });
    if (s.lineCount) { line.fill(s.lines, s.lineColour, s.lineCount); use(P.line); g.bindVertexArray(line.v); g.drawArraysInstanced(g.TRIANGLE_STRIP, 0, 4, s.lineCount); }
    use(P.dust, { limit: s.limit, soft: s.soft }); each(P.dust, s.dust, d => { g.bindVertexArray(d.points); g.drawArrays(g.POINTS, 0, Math.ceil(d.n * s.share)); });
    lyric.fill(s.stars, s.starColour, stars); use(P.lyric, { soft: s.soft }); g.bindVertexArray(lyric.v); g.drawArrays(g.POINTS, 0, stars);
    g.blendEquation(g.FUNC_ADD); g.blendFunc(g.SRC_ALPHA, g.ONE_MINUS_SRC_ALPHA);
    if (s.radius) fill(P.tube, { radius: s.radius, hole: s.hole });
    g.bindVertexArray(null);
  }
  return { canvas, draw, resize, stardust };
}
