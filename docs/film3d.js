/* Elysium hero, drawn live. Switzerland as scan lines from real elevation data (Mapzen Terrain Tiles), Geneva in 3D
   from OpenStreetMap, the Jet d'eau as moving spray. One WebGL2 canvas: the camera follows the scroll, so the flight is
   as smooth and as sharp as the screen. Same route, timing and look as the offline film in tools/hero-film/render.py.
   createFilm(canvas, base, portrait) -> { draw(t, time), project(key, t), state(t), resize(cssW, cssH, gridXs), lost } */

const sm = (a, b, x) => { x = Math.min(Math.max((x - a) / (b - a), 0), 1); return x * x * (3 - 2 * x); };
const lerp = (a, b, x) => a + (b - a) * x;
const TAU = Math.PI * 2;
const angl = (a, b, x) => a + ((((b - a + Math.PI) % TAU) + TAU) % TAU - Math.PI) * x;
const rad = d => d * Math.PI / 180;

// monotone cubic through the points, as scipy's PchipInterpolator
function pchip(xs, ys) {
  const n = xs.length, h = [], m = [], d = new Array(n).fill(0);
  for (let i = 0; i < n - 1; i++) { h[i] = xs[i + 1] - xs[i]; m[i] = (ys[i + 1] - ys[i]) / h[i]; }
  for (let k = 1; k < n - 1; k++) {
    if (m[k - 1] * m[k] <= 0) continue;
    const w1 = 2 * h[k] + h[k - 1], w2 = h[k] + 2 * h[k - 1];
    d[k] = (w1 + w2) / (w1 / m[k - 1] + w2 / m[k]);
  }
  const edge = (h0, h1, m0, m1) => {
    let e = ((2 * h0 + h1) * m0 - h0 * m1) / (h0 + h1);
    if (Math.sign(e) !== Math.sign(m0)) e = 0;
    else if (Math.sign(m0) !== Math.sign(m1) && Math.abs(e) > 3 * Math.abs(m0)) e = 3 * m0;
    return e;
  };
  d[0] = edge(h[0], h[1], m[0], m[1]); d[n - 1] = edge(h[n - 2], h[n - 3], m[n - 2], m[n - 3]);
  return x => {
    let k = 0;
    if (x >= xs[n - 1]) k = n - 2; else while (k < n - 2 && x > xs[k + 1]) k++;
    const t = (x - xs[k]) / h[k], t2 = t * t, t3 = t2 * t;
    return (2 * t3 - 3 * t2 + 1) * ys[k] + (t3 - 2 * t2 + t) * h[k] * d[k] + (-2 * t3 + 3 * t2) * ys[k + 1] + (t3 - t2) * h[k] * d[k + 1];
  };
}

// timing: scroll -> leg of the route (fast over the Alps, slow past the jet and in the city); height and pitch by leg
// the flight ends over the Old Town at .66; then a slow spiral in to Elysium's HQ, looking at it, and the rise above it
const ROUTE = pchip([0, .06, .36, .45, .54, .61, .66], [0, .2, 6, 7, 8, 9, 10]);
const ALT = pchip([0, 4, 6, 7, 8, 8.9, 9.6, 10], [12500, 9000, 4200, 1500, 850, 600, 650, 650]);
const PIT = pchip([0, 4.4, 6, 7, 8, 8.9, 9.7, 10], [-22, -29, -24, -12, -11, -15, -24, -22]);
const END = .66, ORBIT = .84, PSI_M = rad(235), DV = 350, DU = 200, HALF_U = 75000, VS_MIN = -220000, VS_N = 1257;
const HV = [Math.sin(PSI_M), Math.cos(PSI_M)], AV = [Math.cos(PSI_M), -Math.sin(PSI_M)];   // along / across the scan lines

// The Christmas flight (Geneva -> Zürich -> Bethlehem) adds to this: line spacing that doubles with altitude (the lines
// that go fade out first, so nothing pops), heights from a mip atlas for the coarse layers, the Earth's curvature, and
// holes where a finer layer takes over. Over Bethlehem the town's own fine map takes over in a disc (u_town: middle,
// radii where it fades out; u_tsel 1: the coarse map, which leaves it and sinks its ground under it by u_sink; 2: the town's
// map), and its lines come close to the camera (u_near). With the defaults the Swiss film sets (u_dv 350, u_du 200,
// u_odd 1, u_lvls 1, u_curve 0, u_edge 0, no holes, u_tsel 0, u_near 0) every line is exactly as before.
const LINE_VS = `#version 300 es
precision highp float; precision highp int;
uniform highp sampler2D u_hm; uniform vec3 u_grid; uniform ivec2 u_size;
uniform vec2 u_hv, u_av; uniform float u_vs0, u_u0, u_mode, u_dv, u_du, u_odd, u_hoff, u_lvl, u_curve, u_edge; uniform int u_line0, u_lvls;
uniform vec4 u_ha, u_hb; uniform float u_haw, u_hbw; uniform vec4 u_town; uniform float u_tsel, u_sink, u_near;
uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj; uniform vec2 u_px;
uniform float u_exag, u_fog, u_sweepV, u_sweepA, u_morph, u_spacing; uniform float u_gx[13]; uniform int u_ng;
out float v_i;
float hOf(ivec2 c) { vec3 t = texelFetch(u_hm, c, 0).rgb; return t.r * 6528.0 + t.g * 25.5; }
// level k of the atlas: level 0 on the left, then 1, 2, 3 stacked on its right; image row 0 is the north edge
ivec2 at(ivec2 c, int k) {
  ivec2 sz = u_size >> k; int ox = k > 0 ? u_size.x : 0, oy = 0;
  for (int j = 1; j < 4; j++) if (j < k) oy += u_size.y >> j;
  return ivec2(ox + c.x, oy + sz.y - 1 - c.y);
}
float hLvl(vec2 g, int k) {
  float s = exp2(float(k)); vec2 q = clamp((g + .5) / s - .5, vec2(0.0), vec2((u_size >> k) - 2));
  ivec2 c = ivec2(floor(q)); vec2 fr = q - floor(q);
  return mix(mix(hOf(at(c, k)), hOf(at(c + ivec2(1, 0), k)), fr.x), mix(hOf(at(c + ivec2(0, 1), k)), hOf(at(c + ivec2(1, 1), k)), fr.x), fr.y);
}
float hole(vec4 R, float w, vec2 P) {
  if (w <= 0.0) return 0.0;
  vec2 a = P - R.xy, b = R.zw - P;
  return w * smoothstep(0.0, 6000.0, min(min(a.x, a.y), min(b.x, b.y)));
}
void main() {
  int line = gl_InstanceID, i = gl_VertexID;
  if (u_mode > .5) { line += i & 1; i >>= 1; }                       // occluder strip: this line and the next
  float VS = u_vs0 + float(line) * u_dv, US = u_u0 + float(i) * u_du;
  vec2 P = VS * u_hv + US * u_av;
  vec2 g = (P - u_grid.xy) / u_grid.z;
  float inside = step(0.0, g.x) * step(0.0, g.y) * step(g.x, float(u_size.x - 2)) * step(g.y, float(u_size.y - 2));
  if (u_edge > 0.0) inside *= smoothstep(0.0, u_edge, min(min(g.x, g.y), min(float(u_size.x - 2) - g.x, float(u_size.y - 2) - g.y)) * u_grid.z);
  g = clamp(g, vec2(0.0), vec2(u_size - 2));
  float lv = clamp(u_lvl, 0.0, float(u_lvls - 1)); int k0 = int(floor(lv));
  float h = hLvl(g, k0);
  if (lv > float(k0)) h = mix(h, hLvl(g, min(k0 + 1, u_lvls - 1)), lv - float(k0));
  h -= u_hoff;
  float wk = exp2(float(k0));
  float water = texelFetch(u_hm, at(ivec2(round((g + .5) / wk - .5)), k0), 0).b;
  vec3 d = vec3(P, h * u_exag) - u_cam;
  vec2 dxy = P - u_cam.xy; d.z -= u_curve * dot(dxy, dxy) / 12742000.0;   // the ground falls away over the horizon
  float cut = max(hole(u_ha, u_haw, P), hole(u_hb, u_hbw, P));       // a finer layer draws here
  float zc = dot(d, u_f);
  if (u_mode > .5) { d.z -= 2.0 + max(zc, 0.0) * 0.0018; zc = dot(d, u_f); }   // the occluder sits a hair under the lines
  float td = length(P - u_town.xy);
  if (u_mode > .5 && u_sink > 0.0) { d.z -= u_sink * (1.0 - smoothstep(u_town.w, u_town.w + 150.0, td)); zc = dot(d, u_f); }   // and under the town's finer ground
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  float I = exp(-zc / u_fog) * (u_near > 0.0 ? min(1.0, zc / u_near) * step(u_near * .12, zc) : min(1.0, zc / 2500.0) * step(300.0, zc)) * inside * (1.0 - cut);
  if (u_tsel > .5) { float tk = smoothstep(u_town.z, u_town.w, td); I *= u_tsel > 1.5 ? 1.0 - tk : tk; }   // the town's lines in it, the coarse ones round it
  if (((u_line0 + line) & 1) == 1) I *= u_odd;                       // the lines the next spacing drops, fading out
  I *= 1.0 + 1.8 * exp(-pow((VS - u_sweepV) / 1400.0, 2.0)) * u_sweepA;
  I *= (water > .5 ? .32 : 1.0) * .85;
  if (u_morph > 0.0 && u_mode < .5) {                               // top-down: each grid column claims its nearest line
    float x = (gl_Position.x / gl_Position.w * .5 + .5) * u_px.x, best = 1e9;
    for (int k = 0; k < 13; k++) { if (k >= u_ng) break; float dd = u_gx[k] - x; if (abs(dd) < abs(best)) best = dd; }
    if (abs(best) < u_spacing * .5) { x += best * u_morph; gl_Position.x = (x / u_px.x * 2.0 - 1.0) * gl_Position.w; I = mix(I, .08, u_morph); }
    else I *= pow(1.0 - u_morph, 1.6);
  }
  v_i = I;
}`;
const CITY_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_xy; layout(location = 1) in vec2 a_hg; layout(location = 2) in vec4 a_f;
uniform vec2 u_g; uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj;
uniform float u_exag, u_city, u_cfog, u_top, u_faces;
out float v_i;
void main() {
  float h = a_hg.x * .1, g = a_hg.y * .1, fade = a_f.z / 255.0;
  vec3 d = vec3(a_xy + u_g, g * u_exag + a_f.x * h * max(u_exag, .02)) - u_cam;
  float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  if (u_faces > .5 && fade < .35) gl_Position = vec4(2.0, 2.0, 2.0, 1.0);   // faint edge buildings do not hide anything
  v_i = u_city * fade * exp(-zc / u_cfog) * min(1.0, zc / 180.0) * (a_f.y > .5 ? 2.4 : 1.0) * u_top * mix(.6, 1.0, a_f.x);
}`;
const JET_SCALE = 1.6;                                   // drawn larger than life so it reads from the approach
const JET_VS = `#version 300 es
precision highp float;
uniform vec3 u_jet; uniform vec2 u_wind; uniform float u_time, u_exag, u_amp, u_dpr, u_halo, u_fpx;
uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj;
out float v_i;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  // the real thing: 500 l/s leave the nozzle at about 200 km/h and climb 140 m as one thin white column, leaning a
  // little with the wind; there is no crown: from the top down the spray hangs downwind as a veil that widens all the
  // way to the lake, lands about a third of the height away from the jetty and boils up there as foam
  float id = float(gl_VertexID), r0 = hash(id + 1.0), r1 = hash(id + 7.3), r2 = hash(id + 19.1), r3 = hash(id + 41.7);
  vec2 w = u_wind, n = vec2(-w.y, w.x);                  // downwind, crosswind
  const float H = 140.0, D = 58.0;
  vec3 P; float I, soft = 1.0;                           // spray and foam glow wide and soft, the column stays a crisp line
  if (id < 2600.0) {
    if (id < 500.0) {                                    // the boil at the nozzle
      float a = r1 * 6.2832, rr = 3.5 * sqrt(r2);
      P = vec3(vec2(cos(a), sin(a)) * rr, 7.0 * r3 * r3); I = .3;
    } else {                                             // foam and mist where the veil lands
      float al = D * (.05 + 1.0 * pow(r1, .8)) + 3.0 * fract(r0 + u_time / 12.0);
      P = vec3(w * al + n * (r2 - .5) * (5.0 + 16.0 * al / D), 1.0 + 9.0 * r3 * r3); I = .08;
    }
  } else if (id < 6600.0) {                              // the column: ballistic, slowing towards the top
    float v = 52.4 * mix(.93, 1.0, r1), tA = v / 9.81, tau = fract(r0 + u_time / tA) * tA;
    float z = v * tau - 4.905 * tau * tau, h = z / H, a = r2 * 6.2832;
    P = vec3(vec2(cos(a), sin(a)) * (.3 + .8 * pow(h, 3.0)) * mix(.5, 1.0, r3) + w * 4.0 * h * h, z); I = .85; soft = 0.0;
  } else {                                               // the veil: drops leave the column, mostly at the top, and drift as they fall
    float z0 = H * mix(.5, 1.0, pow(r1, .3)), s = fract(r0 + u_time / 10.0), fell = s * z0 / H, k = pow(r2, 1.4);    // dense against the column, thinning out downwind
    float dn = D * k * pow(fell, .8) + 1.5 * sin(u_time * .8 + r3 * 40.0) * s;
    P = vec3(w * (4.0 * pow(z0 / H, 2.0) + dn) + n * (r3 - .5) * (2.0 + 9.0 * s), z0 * (1.0 - s));
    I = .18 * mix(.6, 1.0, s) * (1.0 - .5 * k);
  }
  P *= ${JET_SCALE.toFixed(2)};
  vec3 d = vec3(u_jet.xy + P.xy, u_jet.z * u_exag + P.z * max(u_exag, .02)) - u_cam;
  float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  float px = clamp(3000.0 / max(zc, 1.0), 1.0, 3.5), ppm = u_fpx / max(zc, 1.0);   // css px per point, per metre
  // the spray keeps the same density on screen however small the jet is drawn (far away, or on a phone)
  float dens = mix(1.0, clamp(ppm * ppm / (px * px) / .21, .06, 1.0), soft);
  gl_PointSize = px * u_dpr * (u_halo > .5 ? mix(3.5, 5.0, soft) : 1.0);
  v_i = I * dens * u_amp * exp(-zc / 26000.0) * min(1.0, zc / 300.0) * (u_halo > .5 ? mix(.06, .1, soft) : 1.0);
}`;
const FS = `#version 300 es
precision mediump float; in float v_i; uniform float u_gain, u_round; out vec4 o;
void main() {
  float a = u_round > .5 ? 1.0 - smoothstep(.15, .5, length(gl_PointCoord - .5)) : 1.0;
  o = vec4(vec3(v_i * u_gain * a), 1.0);
}`;
// ---- Christmas in Bethlehem. The Nativity (tools/hero-film/nativity.py): stable space in mm, turned to face the camera's
// way in, scaled and stood on the ground. Faces fill the depth buffer; an edge shows if it is a crease, or where one of
// its faces turns from the camera; edges near the manger take its warm light
const NAT_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_p; in vec3 a_m, a_n1, a_n2; in vec2 a_k;
uniform vec3 u_o, u_kid; uniform vec2 u_rx, u_fw; uniform float u_s, u_amp, u_fog;
uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj;
out float v_i, v_w;
vec3 W(vec3 p) { p *= .001; return vec3(u_o.xy + u_s * (p.x * u_rx + p.y * u_fw), u_o.z + u_s * p.z); }
vec3 R(vec3 n) { return vec3(n.x * u_rx + n.y * u_fw, n.z); }
void main() {
  vec3 P = W(a_p), d = P - u_cam, q = P - u_kid; float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  vec3 e = u_cam - W(a_m);
  float sil = step(dot(R(a_n1), e) * dot(R(a_n2), e), 0.0);
  v_w = exp(-dot(q, q) / (5.0 * u_s * u_s));
  v_i = u_amp * a_k.x * max(a_k.y, sil) * exp(-zc / u_fog) * (1.0 + .5 * v_w);
}`;
const NAT_FS = `#version 300 es
precision mediump float; in float v_i, v_w; uniform float u_gain; out vec4 o;
void main() { o = vec4(mix(vec3(1.0), vec3(1.0, .76, .48), .75 * v_w) * v_i * u_gain, 1.0); }`;
// Bethlehem's domes: one dome (dome.bin, radius 1, mm) drawn at each roof's place and size (a_i: x, y from the Church, base
// height over the stable's ground as drawn, radius), its outline where it turns from the camera, as NAT_VS draws
const DOME_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_p; in vec3 a_m, a_n1, a_n2; in vec2 a_k; in vec4 a_i;
uniform vec3 u_o; uniform float u_amp, u_fog;
uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj;
out float v_i, v_w;
vec3 W(vec3 p) { return vec3(u_o.xy + a_i.xy + a_i.w * p.xy * .001, u_o.z + a_i.z + a_i.w * p.z * .001); }
void main() {
  vec3 P = W(a_p), d = P - u_cam; float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  vec3 e = u_cam - W(a_m);
  float sil = step(dot(a_n1, e) * dot(a_n2, e), 0.0);
  v_w = 0.0; v_i = u_amp * a_k.x * max(a_k.y, sil) * exp(-zc / u_fog) * min(1.0, zc / 4.0);
}`;
// Bethlehem's stone: the walls' faces drawn again for their courses (every .62 m up) and joints (every 1.2 m along, staggered
// course by course), faint, on walls only (a face turned up shows none), and gone where they would crowd under a few pixels.
// MASONC_VS: the town's houses (city.bin's, as CITY_VS); MASONN_VS: the modelled houses and the churches (as NAT_VS)
const MASON_FS = `#version 300 es
precision highp float; in vec3 v_p; in float v_f; uniform float u_amp; out vec4 o;
void main() {
  vec3 n = normalize(cross(dFdx(v_p), dFdy(v_p)));
  if (abs(n.z) > .55 || v_f < .004) discard;
  float cz = v_p.z / .62, wz = fwidth(cz);
  vec2 t = normalize(vec2(-n.y, n.x) + 1e-6);
  float cx = dot(v_p.xy, t) / 1.2 + .5 * mod(floor(cz), 2.0), wx = fwidth(cx);
  float lz = 1.0 - smoothstep(0.0, 1.5 * wz, abs(fract(cz + .5) - .5));
  float lx = 1.0 - smoothstep(0.0, 1.5 * wx, abs(fract(cx + .5) - .5));
  float k = 1.0 - smoothstep(.12, .3, max(wz, wx * .6));
  o = vec4(vec3(1.0, .96, .9) * u_amp * v_f * k * max(lz, .7 * lx), 1.0);
}`;
const MASONC_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec2 a_xy; layout(location = 1) in vec2 a_hg; layout(location = 2) in vec4 a_f;
uniform vec2 u_g; uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj; uniform float u_exag, u_fog;
out vec3 v_p; out float v_f;
void main() {
  float h = a_hg.x * .1, g = a_hg.y * .1, fade = a_f.z / 255.0;
  vec3 d = vec3(a_xy + u_g, g * u_exag + a_f.x * h * max(u_exag, .02)) - u_cam; float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  v_p = vec3(a_xy, d.z + u_cam.z); v_f = fade < .35 ? 0.0 : exp(-zc / u_fog);
}`;
const MASONN_VS = `#version 300 es
precision highp float;
layout(location = 0) in vec3 a_p;
uniform vec3 u_o; uniform vec2 u_rx, u_fw; uniform float u_s, u_fog;
uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj;
out vec3 v_p; out float v_f;
void main() {
  vec3 p = a_p * .001, l = vec3(u_s * (p.x * u_rx + p.y * u_fw), u_o.z + u_s * p.z), d = vec3(u_o.xy, 0.0) + l - u_cam; float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  v_p = l; v_f = exp(-zc / u_fog);
}`;
// soft light: a disc facing the camera (the manger's glow, never smaller than u_min device px), the star's light standing
// over the stable as a shaft turned to the camera, and its pool on the ground
const GLOW_VS = `#version 300 es
precision highp float;
uniform vec3 u_c; uniform vec2 u_size; uniform float u_min, u_a, u_kind;
uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj; uniform vec2 u_px;
out vec2 v_q; out float v_a;
void main() {
  int c = gl_VertexID;
  v_q = vec2(c == 1 || c >= 4 ? 1.0 : -1.0, c == 2 || c == 3 || c == 5 ? 1.0 : -1.0);
  vec3 P = u_c; float ppm = u_px.y * .5 * u_proj.y;
  if (u_kind > 1.5) P.xy += v_q * u_size.x;
  else if (u_kind > .5) {
    vec2 s = normalize(vec2(u_cam.y - u_c.y, u_c.x - u_cam.x));
    P.z += (v_q.y * .5 + .5) * u_size.y;
    P.xy += s * v_q.x * max(u_size.x, u_min * dot(P - u_cam, u_f) / ppm);
  }
  vec3 d = P - u_cam; float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  if (u_kind < .5) gl_Position.xy += v_q * max(u_size.x * ppm / max(zc, 1.0), u_min) / (u_px * .5) * zc;
  v_a = u_a;
}`;
const GLOW_FS = `#version 300 es
precision mediump float; in vec2 v_q; in float v_a; uniform highp float u_kind; uniform vec3 u_tint; out vec4 o;
void main() {
  float r2 = dot(v_q, v_q), y = v_q.y * .5 + .5;
  float k = u_kind > .5 && u_kind < 1.5 ? exp(-5.0 * v_q.x * v_q.x) * smoothstep(0.0, .025, y) * (.35 + .65 * y)
                                        : exp(-4.0 * r2) * (1.0 - smoothstep(.55, 1.0, r2));
  o = vec4(u_tint * v_a * k, 1.0);
}`;
// the town's streets and lights (town.bin): each vertex stands on its ground plus its height (raised like the town's
// houses, u_hk); the lights come on in order down the way to the stable (u_on against a_k.x) and the bulbs breathe (u_tw);
// u_pt: point size in px at 1 m, and its smallest and largest; u_air: the glow over the roofs, seen beyond u_air metres;
// u_lift: metres it is raised by
const LIT_VS = `#version 300 es
precision highp float;
in vec2 a_xy, a_z, a_k;
uniform vec2 u_g; uniform vec3 u_pt; uniform float u_exag, u_hk, u_time, u_amp, u_on, u_tw, u_fog, u_dpr, u_air, u_lift;
uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj;
out float v_i;
void main() {
  vec3 d = vec3(u_g + a_xy * .1, (a_z.x + a_z.y * u_hk) * .1 * u_exag + u_lift) - u_cam; float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  gl_PointSize = clamp(u_pt.x / max(zc, 1.0), u_pt.y, u_pt.z) * u_dpr;
  float r = fract(sin(float(gl_VertexID) * 12.9898) * 43758.5453), tw = 1.0 - u_tw * (.5 + .5 * sin(u_time * (.5 + 1.5 * r) + r * 60.0));
  v_i = u_amp * a_k.y * tw * smoothstep(a_k.x, a_k.x + .06, u_on * 1.06) * exp(-zc / u_fog) * min(1.0, zc / 3.0);
  if (u_air > 0.0) v_i *= smoothstep(u_air * .3, u_air, zc);   // seen from afar, the light in the air over the street
}`;
// starlight: motes drifting down round the shaft of light, turning slowly, each glinting now and then. u_col: the column's
// radius and height, the haze and the size scale (44, 260, 1500, 260 round the stable; the whole shaft in the hand-over)
const SPARK_VS = `#version 300 es
precision highp float;
uniform vec3 u_c; uniform float u_time, u_amp, u_dpr; uniform vec4 u_col;
uniform vec3 u_cam, u_f, u_r, u_u; uniform vec4 u_proj;
out float v_i;
float hash(float n) { return fract(sin(n * 12.9898) * 43758.5453); }
void main() {
  float id = float(gl_VertexID), r0 = hash(id + 1.0), r1 = hash(id + 7.3), r2 = hash(id + 19.1), r3 = hash(id + 41.7);
  float s = fract(r0 + u_time / (50.0 + 40.0 * r3)), a = r1 * 6.2832 + u_time * .03 * (r3 - .5), rr = 6.0 + u_col.x * sqrt(r2);
  vec3 d = u_c + vec3(cos(a) * rr, sin(a) * rr, u_col.y * (1.0 - s) * (.3 + .7 * r3)) - u_cam; float zc = dot(d, u_f);
  gl_Position = vec4(dot(d, u_r) * u_proj.x, dot(d, u_u) * u_proj.y, zc * u_proj.z + u_proj.w, zc);
  gl_PointSize = clamp(u_col.w / max(zc, 1.0), 1.0, 2.6) * u_dpr;
  float glint = pow(.5 + .5 * sin(u_time * (.8 + 1.6 * r1) + r2 * 50.0), 6.0);
  v_i = u_amp * (.25 + .75 * glint) * sin(3.1416 * s) * exp(-zc / u_col.z) * min(1.0, zc / 8.0);
}`;
// points: a round dot (u_flat 0) or a soft halo (2); lines and faces (1) take the light flat
const PT_FS = `#version 300 es
precision mediump float; in float v_i; uniform vec3 u_tint; uniform float u_flat; out vec4 o;
void main() {
  float r = length(gl_PointCoord - .5) * 2.0;
  o = vec4(u_tint * v_i * (u_flat > 1.5 ? exp(-5.0 * r * r) * (1.0 - smoothstep(.75, 1.0, r)) : u_flat > .5 ? 1.0 : 1.0 - smoothstep(.15, 1.0, r)), 1.0);
}`;

export async function createFilm(canvas, base, portrait, v = '', xmas = false) {
  const gl = canvas.getContext('webgl2', { antialias: true, alpha: false, depth: true, powerPreference: 'high-performance', preserveDrawingBuffer: false });
  if (!gl) throw new Error('no webgl2');
  const bitmap = url => fetch(url + v).then(r => r.blob()).then(b => createImageBitmap(b, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' }));
  const [meta, img, cityBuf, xm] = await Promise.all([
    fetch(base + 'meta.json' + v).then(r => r.json()),
    bitmap(base + 'terrain.png'),
    fetch(base + 'city.bin' + v).then(r => r.arrayBuffer()),
    xmas ? fetch(base + 'xmas/xmeta.json' + v).then(r => r.json()) : null,
  ]);
  if (xm) Object.assign(meta.pins, xm.pins);
  const WP = meta.wp.slice(0, 11), NL = WP.length - 1, G = meta.geneva, HQ = meta.pins.hq;   // route: Zürich to the Old Town
  const spline = PTS => {
    const n = PTS.length - 1;
    return t => {
      const s = Math.min(t * n, n - 1e-6), i = Math.floor(s), u = s - i;
      const p0 = PTS[Math.max(i - 1, 0)], p1 = PTS[i], p2 = PTS[i + 1], p3 = PTS[Math.min(i + 2, n)];
      return [0, 1].map(c => .5 * (2 * p1[c] + (-p0[c] + p2[c]) * u + (2 * p0[c] - 5 * p1[c] + 4 * p2[c] - p3[c]) * u * u + (-p0[c] + 3 * p1[c] - 3 * p2[c] + p3[c]) * u * u * u));
    };
  };
  // heading over a wide window, so turns are taken in long curves, never as a snap
  const headingOf = cat => t => { const a = cat(Math.max(t - .055, 0)), b = cat(Math.min(t + .055, 1)); return Math.atan2(b[0] - a[0], b[1] - a[1]); };
  const catmull = spline(WP), heading = headingOf(catmull);
  const pitchOff = portrait ? -8 : 0;

  // camera at scroll position t: position (E, N, alt), heading, pitch, and the scene parameters that go with it
  const routeEnd = (() => { const p = catmull(.999); return { p, psi: heading(.97), alt: ALT(NL), pit: rad(PIT(NL)) }; })();
  const lookAt = (p, alt) => {                            // heading and pitch that put the HQ in the middle of the frame
    const dx = HQ[0] - p[0], dy = HQ[1] - p[1], dz = HQ[2] + 25 - alt;
    return [Math.atan2(dx, dy), Math.atan2(dz, Math.hypot(dx, dy))];
  };
  function state(t) {
    let p, psi, alt, pit;
    if (t <= END) {
      const leg = ROUTE(t), sf = Math.min(leg / NL, 1);
      p = catmull(sf * .999); psi = heading(sf * .97); alt = ALT(leg);
      pit = rad(PIT(leg) + pitchOff * (1 - .5 * sm(7, 8, leg)));
      if (portrait) psi += rad(12) * (1 - sm(.04, .14, t));      // a phone's narrow frame turns toward Zürich to open on it
    } else {
      // spiral in to the HQ: closing from the Old Town to 650 m while circling 110 degrees, the office held in view
      // it keeps going straight in at the speed it arrived with, then bends into the circle; nothing turns at once
      const x = Math.min(Math.max((t - END) / (ORBIT - END), 0), 1), E = routeEnd;
      const v0 = [E.p[0] - HQ[0], E.p[1] - HQ[1]], r0 = Math.hypot(v0[0], v0[1]), th0 = Math.atan2(v0[0], v0[1]);
      const r = lerp(r0, 650, 1 - (1 - x) ** 2), th = th0 + rad(110) * sm(0, 1, x);
      p = [HQ[0] + r * Math.sin(th), HQ[1] + r * Math.cos(th)];
      alt = lerp(E.alt, 600, sm(0, 1, x));
      const [lpsi, lpit] = lookAt(p, alt), k = sm(END, END + .06, t);
      psi = angl(E.psi, lpsi, k); pit = lerp(E.pit + rad(pitchOff * .5), lpit, k);
      // then rise straight up over the office, looking down; the map turns slowly to the grid's direction
      const d = sm(ORBIT, .93, t);
      p = [lerp(p[0], HQ[0], d), lerp(p[1], HQ[1], d)];
      alt = lerp(alt, 15000, d ** 1.4);
      pit = lerp(pit, -Math.PI / 2 + 1e-4, sm(ORBIT + .005, .93, t));
      psi = angl(psi, PSI_M + Math.PI / 2, sm(.87, .955, t));
    }
    const f = [Math.sin(psi) * Math.cos(pit), Math.cos(psi) * Math.cos(pit), Math.sin(pit)], r = [Math.cos(psi), -Math.sin(psi), 0];
    const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
    const morph = sm(.935, .99, t);
    return { C: [p[0], p[1], alt], psi, pit, f, r, u, morph, exag: lerp(1.75, 1, sm(.36, .50, t)) * (1 - sm(.85, .93, t)),
      lat: meta.lat0 + p[1] / meta.ky, lon: meta.lon0 + p[0] / meta.kx, t };
  }

  // ---- the Christmas flight: from Elysium's HQ over the Old Town, the lake and the Alps to Zürich (the Swiss film the
  // other way), then up over the curve of the Earth and across the Mediterranean to Bethlehem, where it ends rising into
  // the star over the stable (its light, and the page it gives way to, are main.js's)
  const R_E = 6371000, curve = d => d * d / (2 * R_E);
  let xstate = null, nat = null;
  if (xm) {
    const Z = meta.pins.zurich, B = xm.bethlehem, PSI_W = xm.psi, gB = meta.pins.bethlehem[2];
    const D0 = Math.hypot(B[0] - Z[0], B[1] - Z[1]), dir = [(B[0] - Z[0]) / D0, (B[1] - Z[1]) / D0];
    const en = (lon, lat) => [(lon - meta.lon0) * meta.kx, (lat - meta.lat0) * meta.ky];
    // the Swiss route backwards, from just south of the HQ, to Pilatus; then down over the Albis to the end of the lake,
    // round the west of the Old Town (Enge, Selnau, Langstrasse, Platzspitz: a 1 km circle about the Münsterbrücke),
    // straight over the minsters and the Quaibrücke, and up over the lake onto the line to Bethlehem. Legs shrink by about
    // half each step in, so the descent slows evenly; the last point, past where this part hands over, only shapes the curve
    const ZR = [[8.312, 47.042], [8.4271, 47.2042], [8.4886, 47.284], [8.5194, 47.3242], [8.5333, 47.3449], [8.5345, 47.355],
      [8.5349, 47.36279], [8.53011, 47.36711], [8.52977, 47.37254], [8.534, 47.37713], [8.54013, 47.37911], [8.5424, 47.3702],
      [8.5435, 47.3655], [8.5475, 47.358], [8.5558, 47.3488], [8.5767, 47.3338], [8.6179, 47.3115], [8.66873, 47.29242], [8.70867, 47.27607]];
    const XP = [[HQ[0] - 150, HQ[1] - 1100], ...meta.wp.slice(2).reverse(), ...ZR.map(q => en(...q)), ...[20e3, 26e3].map(k => [Z[0] + dir[0] * k, Z[1] + dir[1] * k])];
    const xcat = spline(XP), XN = XP.length - 1, ZT = en(8.5424, 47.3702), GT = meta.wp[8];
    // heading over +-.715 legs: out of Geneva it looks a little back along the route, as the Swiss film; from the Alps on,
    // straight along it
    const xhead = leg => {
      const c = leg * lerp(.97, 1, sm(9, 11, leg)), a = xcat(Math.max(c - .715, 0) / XN), b = xcat(Math.min(c + .715, XN) / XN);
      return Math.atan2(b[0] - a[0], b[1] - a[1]);
    };
    // Zürich: down from 9 km over Pilatus (.23) to Enge (.281), round the Old Town looking at it (to Platzspitz, .325),
    // over the minsters (.336) and up to 5.5 km on the line to Bethlehem (.381). Leg 9 keeps its time and pace (.21), so
    // Geneva and the lake fly as before
    const XROUTE = pchip([0, .015, .05, .09, .15, .21, .23, .238, .245, .252, .259, .266, .273, .281, .292, .303, .314, .325, .336, .341, .347, .352, .3595, .3675, .3735, .3775, .381],
      [0, .15, 2, 3.2, 6, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30]);
    const XALT = pchip([0, 2, 3, 4, 5, 6, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
      [620, 650, 720, 950, 1500, 2600, 7000, 9000, 7000, 4500, 2700, 1600, 1050, 850, 730, 680, 660, 660, 660, 680, 770, 890, 1090, 1580, 2450, 3510, 4460, 5500]);
    const XPIT = pchip([0, 2, 3, 4, 6, 8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 20, 21, 22, 23, 24, 25, 26, 27, 28, 29, 30],
      [-15, -13, -11, -11, -14, -24, -28, -27, -25, -22, -19, -17, -16, -15, -15, -15, -15, -15, -15, -13, -11, -10, -9, -10, -12, -14, -15]);
    // from Zürich: distance still to fly to Bethlehem, and the height (eased in its logarithm, so the climb and the dive
    // read evenly from 5 km to 230 km and back down to 2 km)
    // .405 picks up the speed and climb Zürich hands over; from .50 the cruise and the dive come down on Bethlehem; from
    // .753 VD and VH below take over (the later knots here only shape the curves up to there)
    const X0 = .381, XT = [X0, .405, .44, .50, .608, .663, .717, .753, .78, .86];
    const XD = pchip(XT, [D0 - 20e3, D0 - 127.6e3, D0 - 575.504e3, 1550e3, 560e3, 210e3, 55e3, 16e3, 9.5e3, 7.5e3]);
    const XH = pchip(XT, [5.5e3, 23.4e3, 200e3, 230e3, 200e3, 90e3, 20e3, 5e3, 2.2e3, 1.9e3].map(Math.log));
    // Bethlehem, a station as Geneva and Zürich are: after the dive (.78) the camera comes down over the town onto the lit
    // way (xmeta's 'way': Star Street, the pilgrims' route, from its north end to Manger Square), follows it over the roofs
    // with the star's light ahead (.80-.846), comes down into the square and round to the stable (which stands still, life
    // size times NK), and rests on the Holy Family and the kings at V_END. Its path: the route's line, a curve onto the way,
    // the way (smoothed over 70 m), the square; the distance still to go along it and the height over the ground are eased
    // in their logarithms from .753 (the dive's values there)
    const V_END = .86, MG = meta.pins.manger, NK = 2, PSI_E = rad(10), FW = [Math.sin(PSI_E), Math.cos(PSI_E)], RT = [Math.cos(PSI_E), -Math.sin(PSI_E)];
    const NP = (x, y) => [MG[0] + NK * (x * RT[0] + y * FW[0]), MG[1] + NK * (x * RT[1] + y * FW[1])];   // stable space -> map
    nat = { o: MG, rx: RT, fw: FW, k: NK, kid: [...NP(0, 1.95), .83 * NK] };
    const AIM = NP(.9, .8), AZ = 1.25 * NK, DE = portrait ? 24 : 20, HE = 4.6, REST = [AIM[0] - FW[0] * DE, AIM[1] - FW[1] * DE];   // the group's middle; the closest view; where it rests
    const xex = t => lerp(lerp(1.75, 4, sm(X0, .44, t)), 1.6, sm(.626, .753, t));
    // the camera takes the way up where Star Street leaves the roundabout (300 m in; the first stretch it sees from above)
    const WY = xm.way.slice(30).map(q => [B[0] + q[0], B[1] + q[1], q[2]]), nW = WY.length;
    const WS = WY.map((q, i) => { const a = WY.slice(i - Math.min(i, nW - 1 - i, 3), i + Math.min(i, nW - 1 - i, 3) + 1); return [0, 1].map(c => a.reduce((s, w) => s + w[c], 0) / a.length).concat(q[2]); });
    const herm = (a, ta, b, tb, n) => Array.from({ length: n }, (_, i) => { const s = i / n, s2 = s * s, s3 = s2 * s; return [0, 1].map(c => (2 * s3 - 3 * s2 + 1) * a[c] + (s3 - 2 * s2 + s) * ta[c] + (3 * s2 - 2 * s3) * b[c] + (s3 - s2) * tb[c]); });
    const toward = (a, b, k) => { const d = Math.hypot(b[0] - a[0], b[1] - a[1]); return [(b[0] - a[0]) / d * k, (b[1] - a[1]) / d * k]; };
    // onto it: from the route's line 7 km out a slow sidestep, then one long turn to the right (1.2 km radius) into the street
    const hE = Math.atan2(WS[2][0] - WS[0][0], WS[2][1] - WS[0][1]), RA = 1200, CA = [WS[0][0] + RA * Math.cos(hE), WS[0][1] - RA * Math.sin(hE)];
    const arc = Array.from({ length: 30 }, (_, i) => { const f = angl(PSI_W, hE, i / 30); return [CA[0] - RA * Math.cos(f), CA[1] + RA * Math.sin(f)]; });
    const P7 = [B[0] - dir[0] * 7000, B[1] - dir[1] * 7000], LA = Math.hypot(arc[0][0] - P7[0], arc[0][1] - P7[1]);
    const WE = WS[nW - 1], wsp = spline(WS), NS = (nW - 1) * 4;
    // in the square it swings out over its open west side and comes to the stable from the south-west, its eyes on it
    const Q1 = [B[0] - 130, B[1] - 14], Q2 = [B[0] - 104, B[1] - 36];
    const sq = [[WE, toward(WS[nW - 2], WE, 34)], [Q1, toward(WE, Q2, 30)], [Q2, toward(Q1, REST, 34)], [REST, toward(Q2, REST, 30)]];
    const PATH = [[B[0] - dir[0] * 60e3, B[1] - dir[1] * 60e3, gB],
      ...herm(P7, [dir[0] * LA, dir[1] * LA], arc[0], [dir[0] * LA, dir[1] * LA], 60).map(q => [...q, gB]),
      ...arc.map((q, i) => [...q, lerp(gB, WS[0][2], sm(0, 30, i))]),
      ...Array.from({ length: NS }, (_, i) => { const k = i / NS * (nW - 1), j = Math.floor(k); return [...wsp(i / NS), lerp(WS[j][2], WS[j + 1][2], k - j)]; }),
      ...[0, 1, 2].flatMap(k => herm(sq[k][0], sq[k][1], sq[k + 1][0], sq[k + 1][1], 20)).map((q, i) => [...q, lerp(WE[2], MG[2], sm(0, 30, i))]),
      [...REST, MG[2]]];
    const PSA = [0]; for (let i = 1; i < PATH.length; i++) PSA.push(PSA[i - 1] + Math.hypot(PATH[i][0] - PATH[i - 1][0], PATH[i][1] - PATH[i - 1][1]));
    const LP = PSA.at(-1), K0 = LP - 60e3, rW = LP - PSA[91], rE = LP - PSA[91 + NS];   // to go: on the route's line D + K0; at the way's start and end
    const along = r => {                                   // the path's point with r metres still to go: [x, y, ground]
      const s = Math.min(Math.max(LP - r, 0), LP); let i = 1; while (i < PSA.length - 1 && PSA[i] < s) i++;
      const u = (s - PSA[i - 1]) / (PSA[i] - PSA[i - 1] || 1); return [0, 1, 2].map(c => lerp(PATH[i - 1][c], PATH[i][c], u));
    };
    // the way ahead's mean direction over the next 30-330 m (a phone's narrower frame: 30-200 m), from the last 4 km every
    // 5 m (so it turns smoothly through bends)
    const HS = Array.from({ length: 801 }, (_, i) => along(4000 - 5 * i)), HC = [[0, 0]];
    for (let i = 0; i < 800; i++) { const a = HS[i], b = HS[i + 1], d = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1; HC.push([HC[i][0] + (b[0] - a[0]) / d, HC[i][1] + (b[1] - a[1]) / d]); }
    const iE = Math.round((4000 - rE) / 5), ahead = r => { const i = Math.min(Math.max(Math.round((4000 - r) / 5), 0), iE - 7), a = HC[i + 6], b = HC[Math.min(i + (portrait ? 40 : 66), iE)]; return Math.atan2(b[0] - a[0], b[1] - a[1]); };   // (the street's, up to the square)
    const VT = [.717, .753, .78, .79, .80, .812, .824, .836, .846, .853, .858, V_END];
    // from .853 (the distance from .841, as it reaches the square) each eases into V_END with no speed left, so the
    // hand-over starts from rest
    const settle = (f, a = .853) => { const d = V_END - a, fa = f(a), m = (fa - f(a - 1e-4)) / 1e-4 * d, fb = f(V_END);
      return v => { if (v <= a) return f(v); const s = (v - a) / d; return (2 * s ** 3 - 3 * s * s + 1) * fa + (s ** 3 - 2 * s * s + s) * m + (3 * s * s - 2 * s ** 3) * fb; }; };
    // (the distance has its own knots, at even steps of scroll from the dive's end: about a tenth of its height per vh of
    // scroll as it comes down, then 3 to 4 m per vh along the way)
    const VR0 = pchip([.717, .753, .78, .7838, .791, .7961, .80, .812, .824, .836, .841, .853, V_END],
      [55e3 + K0, 16e3 + K0, rW + 3530, rW + 2140, rW + 860, rW + 280, rW + 110, rW - 100, rE + 300, rE + 100, rE + 30, 40, 0].map(r => Math.log(r + 2)));
    const VR = settle(v => Math.exp(VR0(v)) - 2, .841);   // (from the square on, eased in metres, so it only slows)
    const VH = settle(pchip(VT, [20e3 - gB * xex(.717), 5e3 - gB * 1.6, 2.2e3 - gB * 1.6, 430, 150, 95, 82, 72, 46, 12, 6, HE].map(Math.log)));
    xstate = t => {
      let p, psi, alt, pit, exag, altD, gone = 0, shaft = 0, rise = 0, lift = 0;   // lift: how far the drawn ground is raised under it
      if (t <= X0) {
        const leg = XROUTE(t), sf = Math.min(leg / XN, 1);
        p = xcat(sf * .999); psi = xhead(leg); altD = alt = XALT(leg); pit = rad(XPIT(leg) + pitchOff * .6);
        exag = lerp(1, 1.75, sm(.09, .16, t) * (1 - sm(.238, .258, t)) + sm(.355, X0, t));   // true heights over Zürich
        const zl = sm(.258, .27, t) * (1 - sm(.328, .334, t));   // eyes on the Old Town from the lake to Platzspitz
        if (zl > 0) psi = angl(psi, Math.atan2(ZT[0] - p[0], ZT[1] - p[1]), zl);
        const ge = sm(.005, .045, t) * (1 - sm(.085, .11, t));   // over Geneva, eyes on the Jet d'eau and the lake beyond it
        if (ge > 0) psi = angl(psi, Math.atan2(GT[0] - p[0], GT[1] - p[1]), ge);
      } else {
        const D = XD(Math.min(t, .86)); altD = alt = Math.exp(XH(Math.min(t, .86))); lift = gB * (xex(t) - 1) * sm(.70, .753, t);
        p = [B[0] - dir[0] * D, B[1] - dir[1] * D]; psi = PSI_W;
        exag = xex(t);
        // cruise looking ahead to the horizon, then down at Bethlehem: the town a little under the middle, the star above
        const look = -Math.atan2(alt + curve(D) - gB * exag, D) + rad(4);
        pit = lerp(rad(lerp(XPIT(XN - 1) + pitchOff * .6, -30, sm(X0, .44, t))), look, sm(.572, .698, t));
        if (t > .753) {                                   // the station (exag is 1.6 from here on), at rest from V_END
          const v = Math.min(t, V_END), r = Math.max(VR(v), 0), h = Math.exp(VH(v)), q = along(r), w1 = sm(.78, .80, v), w2 = sm(.834, .849, v);
          p = [q[0], q[1]]; altD = alt = q[2] * exag + h; lift = q[2] * (exag - 1);
          // its eyes: on the town (the dive), then down the way (ahead, turned a sixth of the way to the star's light; the
          // ground 2.3 heights ahead), then on the stable; each a few degrees over its mark
          const dh = P => Math.hypot(P[0] - p[0], P[1] - p[1]), hd = P => Math.atan2(P[0] - p[0], P[1] - p[1]);
          const lk = (P, z, up) => Math.atan2(z - alt - curve(dh(P)), dh(P)) + rad(up);
          const ah = along(Math.max(r - Math.max(50, 2.3 * h), 0));
          psi = angl(angl(hd(B), angl(ahead(r), hd(MG), portrait ? .06 : .16), w1), hd(AIM), w2);
          pit = lerp(lerp(lk(B, gB * exag, 4), lk(ah, ah[2] * exag, 3), w1), lk(AIM, MG[2] * exag + AZ, 1.5), w2);
        }
        if (t > V_END) {
          // the hand-over (u, 0 to 1 from V_END): the camera cranes up and back off the square as it tilts up the star's shaft
          // of light (brighter now, shaft) to the star, which comes to rest in the frame's upper part (u 0-.27); then it rises
          // on the line to it, faster and faster, turning to face it, till its light fills the frame (rise, .25-.56); the
          // town, the stable and their lights fade under that light (.5-.58)
          const u = (t - V_END) / (1 - V_END), c = sm(0, 1, sm(0, .27, u)), P = meta.pins.star, SZ = P[2] * exag + P[3];
          p = [p[0] - FW[0] * 40 * c, p[1] - FW[1] * 40 * c]; alt += 60 * c;
          const dx = P[0] - p[0], dy = P[1] - p[1], Dh = Math.hypot(dx, dy), dz = SZ - curve(Dh) - alt;
          const up = rad(lerp(portrait ? 16 : 10, portrait ? 7 : 4, sm(.2, .55, u)));   // the star's height over the frame's middle
          rise = .92 * sm(.25, .56, u) ** 1.6;
          psi = angl(psi, Math.atan2(dx, dy), c); pit = lerp(pit, Math.atan2(dz, Dh) - up, c);
          p = [p[0] + dx * rise, p[1] + dy * rise]; alt += dz * rise; gone = sm(.5, .58, u); shaft = sm(0, .2, u);
        }
      }
      const f = [Math.sin(psi) * Math.cos(pit), Math.cos(psi) * Math.cos(pit), Math.sin(pit)], r = [Math.cos(psi), -Math.sin(psi), 0];
      const u = [r[1] * f[2] - r[2] * f[1], r[2] * f[0] - r[0] * f[2], r[0] * f[1] - r[1] * f[0]];
      // which maps draw: the Swiss scan (and the plain map round it, in the same line direction) up to Zürich; the long
      // flight's map, lines square to the route, from the climb; the fine map of Bethlehem below 48 km, with the town and
      // the stable (cb); the lights of its way to the stable come on as the camera comes down (lit)
      return { C: [p[0], p[1], alt], altR: alt - lift, psi, pit, f, r, u, morph: 0, exag, gone, shaft, rise,
        sw: t < .5 ? 1 - sm(16e3, 34e3, alt) : 0, pt: t > .5 ? 1 - sm(24e3, 48e3, alt) : 0,
        cg: 1 - sm(.10, .15, t), cz: sm(.248, .266, t) * (1 - sm(.352, .367, t)), cb: t > .5 ? (1 - sm(4e3, 9e3, altD)) * (1 - gone) : 0,
        lit: sm(.772, .80, t), lat: meta.lat0 + p[1] / meta.ky, lon: meta.lon0 + p[0] / meta.kx, t };
    };
  }
  const st = xstate || state;

  // ---- GL setup
  const compile = (vs, fs) => {
    const p = gl.createProgram();
    for (const [type, src] of [[gl.VERTEX_SHADER, vs], [gl.FRAGMENT_SHADER, fs]]) {
      const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s));
      gl.attachShader(p, s);
    }
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p));
    const U = {}; const n = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
    for (let i = 0; i < n; i++) { const a = gl.getActiveUniform(p, i), k = a.name.replace('[0]', ''); U[k] = gl.getUniformLocation(p, a.name); }
    return { p, U };
  };
  const PL = compile(LINE_VS, FS), PC = compile(CITY_VS, FS), PJ = compile(JET_VS, FS);
  const PD = xm && compile(DOME_VS, NAT_FS), PCM = xm && compile(MASONC_VS, MASON_FS), PNM = xm && compile(MASONN_VS, MASON_FS);
  const PN = xm && compile(NAT_VS, NAT_FS), PG = xm && compile(GLOW_VS, GLOW_FS), PW = xm && compile(LIT_VS, PT_FS), PS = xm && compile(SPARK_VS, PT_FS);
  const texture = im => {
    const tx = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.pixelStorei(gl.UNPACK_COLORSPACE_CONVERSION_WEBGL, gl.NONE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB8, gl.RGB, gl.UNSIGNED_BYTE, im);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    return tx;
  };
  const tex = texture(img);
  const emptyVAO = gl.createVertexArray();

  // ---- city: each building is a bottom and a top ring; walls and roof fill the depth buffer, edges are drawn on top
  function makeCity(buf, hk = 1) {                        // hk: heights drawn at hk times the exaggeration
    const dv = new DataView(buf), nB = dv.getUint32(0, true);
    let V = 0, IF = 0, IE = 0;
    for (let b = 0, o = 4; b < nB; b++) { const k = dv.getUint8(o); V += 2 * k; IF += 6 * k + 3 * (k - 2); IE += 4 * k; o += 7 + 4 * k; }
    const xy = new Int16Array(2 * V), hg = new Uint16Array(2 * V), fl = new Uint8Array(4 * V), fi = new Uint32Array(IF), ei = new Uint32Array(IE);
    for (let b = 0, o = 4, v = 0, a = 0, e = 0; b < nB; b++) {
      const k = dv.getUint8(o), h = dv.getUint16(o + 1, true), g = dv.getUint16(o + 3, true), hot = dv.getUint8(o + 5), fade = dv.getUint8(o + 6);
      o += 7;
      for (let i = 0; i < k; i++, o += 4) {
        const x = dv.getInt16(o, true), y = dv.getInt16(o + 2, true);
        for (const top of [0, 1]) { const w = v + i + top * k; xy[2 * w] = x; xy[2 * w + 1] = y; hg[2 * w] = Math.round(h * hk); hg[2 * w + 1] = g; fl.set([top, hot, fade, 0], 4 * w); }
      }
      for (let i = 0; i < k; i++) {
        const j = (i + 1) % k, b0 = v + i, b1 = v + j, t0 = v + k + i, t1 = v + k + j;
        fi.set([b0, b1, t1, b0, t1, t0], a); a += 6;
        ei.set([t0, t1, b0, t0], e); e += 4;
      }
      for (let i = 1; i < k - 1; i++) { fi.set([v + k, v + k + i, v + k + i + 1], a); a += 3; }
      v += 2 * k;
    }
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    const attr = (name, data, size, type) => {
      const loc = gl.getAttribLocation(PC.p, name), b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, false, 0, 0);
    };
    attr('a_xy', xy, 2, gl.SHORT); attr('a_hg', hg, 2, gl.UNSIGNED_SHORT); attr('a_f', fl, 4, gl.UNSIGNED_BYTE);
    const fBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, fi, gl.STATIC_DRAW);
    const eBuf = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eBuf); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ei, gl.STATIC_DRAW);
    gl.bindVertexArray(null);
    return { vao, fBuf, eBuf, IF, IE };
  }
  const geneva = makeCity(cityBuf), { vao: cityVAO, fBuf, eBuf, IF, IE } = geneva;

  // ---- Bethlehem at Christmas: the Nativity's faces (indexed) and edges (each end with its edge's middle, both faces'
  // normals and [intensity, crease]); and the town's streets and lights, town.bin's batches in one buffer
  function attrs(P, list) {
    const vao = gl.createVertexArray(); gl.bindVertexArray(vao);
    for (const [name, data, size, type, norm] of list) {
      const loc = gl.getAttribLocation(P.p, name), b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 0, 0);
    }
    return vao;
  }
  function makeNat(buf, PP = PN, inst = null) {
    const [nV, nT, nE] = new Uint32Array(buf, 0, 3);
    let o = 12; const take = (Ty, n) => { const a = new Ty(buf, o, n); o += n * Ty.BYTES_PER_ELEMENT; return a; };
    const V = take(Int16Array, 3 * nV), T = take(Uint16Array, 3 * nT), E = take(Uint16Array, 2 * nE), N = take(Int8Array, 6 * nE), K = take(Uint8Array, 3 * nE);
    const fv = attrs(PP, [['a_p', V, 3, gl.SHORT, false]]);
    const fb = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fb); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, T, gl.STATIC_DRAW);
    const ep = new Int16Array(6 * nE), em = new Int16Array(6 * nE), n1 = new Int8Array(6 * nE), n2 = new Int8Array(6 * nE), kk = new Uint8Array(4 * nE);
    for (let e = 0; e < nE; e++) for (let c = 0; c < 3; c++) {
      const a = V[3 * E[2 * e] + c], b = V[3 * E[2 * e + 1] + c];
      ep[6 * e + c] = a; ep[6 * e + 3 + c] = b; em[6 * e + c] = em[6 * e + 3 + c] = Math.round((a + b) / 2);
      n1[6 * e + c] = n1[6 * e + 3 + c] = N[6 * e + c]; n2[6 * e + c] = n2[6 * e + 3 + c] = N[6 * e + 3 + c];
      kk.set([K[3 * e], K[3 * e + 2], K[3 * e + 1], K[3 * e + 2]], 4 * e);
    }
    const ev = attrs(PP, [['a_p', ep, 3, gl.SHORT, false], ['a_m', em, 3, gl.SHORT, false], ['a_n1', n1, 3, gl.BYTE, true], ['a_n2', n2, 3, gl.BYTE, true], ['a_k', kk, 2, gl.UNSIGNED_BYTE, true]]);
    if (inst) for (const vao of [fv, ev]) {
      gl.bindVertexArray(vao); const loc = gl.getAttribLocation(PP.p, 'a_i'), b = gl.createBuffer();
      gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, inst, gl.STATIC_DRAW);
      gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 4, gl.FLOAT, false, 0, 0); gl.vertexAttribDivisor(loc, 1);
    }
    gl.bindVertexArray(null);
    return { fv, fb, ev, nT, nE, nI: inst ? inst.length / 4 : 0 };
  }
  function makeTown(buf) {
    const n = new Uint32Array(buf, 0, 1)[0], hd = new Uint32Array(buf, 4, 2 * n), o = 4 + 8 * n, vao = gl.createVertexArray(), b = gl.createBuffer();
    gl.bindVertexArray(vao); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, new Uint8Array(buf, o), gl.STATIC_DRAW);
    for (const [name, size, type, norm, at] of [['a_xy', 2, gl.SHORT, false, 0], ['a_z', 2, gl.UNSIGNED_SHORT, false, 4], ['a_k', 2, gl.UNSIGNED_BYTE, true, 8]]) {
      const loc = gl.getAttribLocation(PW.p, name); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, size, type, norm, 10, at);
    }
    gl.bindVertexArray(null);
    let first = 0; const batch = Array.from({ length: n }, (_, i) => { const c = [[0, gl.POINTS, gl.TRIANGLES, gl.LINE_STRIP][hd[2 * i]], first, hd[2 * i + 1]]; first += c[2]; return c; });
    return { vao, batch };   // streets' edges, paving, wires, light on the street, lanterns, bulbs, windows
  }

  // ---- the Christmas maps: fetched after the Swiss data, so the film starts as soon as Geneva is ready
  // (Bethlehem's houses and lights stand at their own height on its raised ground: the old town's streets stay open to the sky)
  const HK = 1 / 1.6;
  const XL = {};
  // the shepherds coming down from the hamlets (xmeta 'paths': [x, y, ground] every 5 m, from each hamlet to the way or the
  // square) and the kings on their road from the east ('kings'): a point and heading by distance along each
  const track = P => {
    const Q = P.map(q => [xm.bethlehem[0] + q[0], xm.bethlehem[1] + q[1], q[2]]), L = [0];
    for (let i = 1; i < Q.length; i++) L.push(L[i - 1] + Math.hypot(Q[i][0] - Q[i - 1][0], Q[i][1] - Q[i - 1][1]));
    const len = L.at(-1);
    return { len, at(s) {
      s = Math.min(Math.max(s, 0), len); let i = 1; while (i < Q.length - 1 && L[i] < s) i++;
      const a = Q[i - 1], b = Q[i], u = (s - L[i - 1]) / (L[i] - L[i - 1] || 1);
      return [a[0] + (b[0] - a[0]) * u, a[1] + (b[1] - a[1]) * u, a[2] + (b[2] - a[2]) * u, Math.atan2(b[0] - a[0], b[1] - a[1])];
    } };
  };
  const TRACKS = xm ? xm.paths.map(track) : [], KTRACK = xm && track(xm.kings);
  // who is on the paths now (time in s): a shepherd and his sheep every 140 m on each, walking at 2.6 m/s (twice life size,
  // as the stable), fading in at the hamlet and out where the path meets the town; [x, y, ground, heading, presence]
  const walkers = T => {
    const out = [];
    TRACKS.forEach((tr, j) => {
      for (let s0 = 0; s0 < tr.len + 60; s0 += 140) {
        const s = (s0 + 37 * j + 2.6 * T) % (tr.len + 60) - 30, f = sm(0, 25, s) * (1 - sm(tr.len - 25, tr.len, s));
        if (f > .01) out.push([...tr.at(s), f]);
      }
    });
    return out;
  };
  if (xm) Promise.all([...['wide', 'patch', 'town'].map(k => bitmap(base + `xmas/${k}.png`)), ...['bethlehem', 'zurich', 'nativity', 'town', 'flock', 'kings', 'old', 'houses', 'dome', 'domes'].map(k => fetch(base + `xmas/${k}.bin` + v).then(r => r.arrayBuffer()))])
    .then(([wi, pi, ti, bb, zb, nb, tb, fb, kb, ob, hb, db, ib]) => {
      XL.wide = texture(wi); XL.patch = texture(pi); XL.ground = texture(ti); XL.town = makeCity(bb, HK); XL.zurich = makeCity(zb); XL.nat = makeNat(nb); XL.lights = makeTown(tb);
      XL.flock = makeNat(fb); XL.kings = makeNat(kb); XL.old = makeNat(ob);
      XL.houses = []; for (let i = 0, o = 4, n = new Uint32Array(hb, 0, 1)[0]; i < n; i++) { const L = new Uint32Array(hb, o, 1)[0]; XL.houses.push(makeNat(hb.slice(o + 4, o + 4 + L))); o += 4 + L; }
      XL.domes = makeNat(db, PD, new Float32Array(ib, 4, 4 * new Uint32Array(ib, 0, 1)[0])); XL.onload?.();
    }).catch(() => {});

  let W = 1, H = 1, cssW = 1, cssH = 1, scale = 1, grid = [], proj = [1, 1, 1, 0], tanH = 1, tanV = 1;
  const N = 30, F = 170000;
  function resize(w, h, gridXs) {
    cssW = w; cssH = h;
    // the screen's own pixels, capped so a large display stays fluid
    scale = Math.min(devicePixelRatio || 1, Math.sqrt(5.2e6 / (w * h)), 3);
    W = canvas.width = Math.round(w * scale); H = canvas.height = Math.round(h * scale);
    grid = gridXs.map(x => x * scale);
    const a = w / h, ref = portrait ? { th: Math.tan(rad(21)), a: 1170 / 2532 } : { th: Math.tan(rad(27.5)), a: 1.6 };   // the offline film's framing
    if (a >= ref.a) { tanH = ref.th; tanV = ref.th / a; } else { tanV = ref.th / ref.a; tanH = tanV * a; }
    proj = [1 / tanH, 1 / tanV, (F + N) / (F - N), -2 * F * N / (F - N)];
  }
  function project(key, t) {
    const S = st(t), P = meta.pins[key]; if (!P) return null;
    const top = key === 'jet' ? P[3] * JET_SCALE : P[3];
    // the star hangs at its own height; everything else stands on the (exaggerated) ground
    const d = [P[0] - S.C[0], P[1] - S.C[1], P[2] * S.exag + (key === 'star' ? top : top * Math.max(S.exag, .02)) - S.C[2]];
    if (xm) {                                              // on the long flight the Earth curves: far pins sink, then set
      const D = Math.hypot(d[0], d[1]); d[2] -= curve(D);
      if (D > Math.sqrt(2 * R_E * S.C[2]) + Math.sqrt(2 * R_E * Math.max(P[2] + (key === 'star' ? top : 0), 1))) return null;
    }
    const zc = d[0] * S.f[0] + d[1] * S.f[1] + d[2] * S.f[2];
    if (zc < (key === 'star' ? 1 : 300)) return null;   // the star is followed right up to it
    const xc = d[0] * S.r[0] + d[1] * S.r[1], yc = d[0] * S.u[0] + d[1] * S.u[1] + d[2] * S.u[2];
    return [(xc / zc / tanH * .5 + .5) * cssW, (.5 - yc / zc / tanV * .5) * cssH];
  }
  const camU = (P, S) => { gl.uniform3fv(P.U.u_cam, S.C); gl.uniform3fv(P.U.u_f, S.f); gl.uniform3fv(P.U.u_r, S.r); gl.uniform3fv(P.U.u_u, S.u); gl.uniform4fv(P.U.u_proj, proj); };

  function draw(t, time) {
    if (xm) return drawX(t, time);
    const S = state(t), alt = S.C[2];
    gl.viewport(0, 0, W, H);
    gl.clearColor(5 / 255, 6 / 255, 7 / 255, 1); gl.clearDepth(1);
    gl.depthMask(true); gl.colorMask(true, true, true, true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    // which scan lines: from 30 km behind to the haze ahead
    const vc = S.C[0] * HV[0] + S.C[1] * HV[1], far = 95000 * Math.min(Math.max(alt / 9000, .36), 1);
    const first = Math.max(0, Math.ceil((vc - 30000 - VS_MIN) / DV)), last = Math.min(VS_N - 1, Math.floor((vc + far - VS_MIN) / DV));
    const nLines = last - first + 1, uc = S.C[0] * AV[0] + S.C[1] * AV[1], u0 = Math.floor((uc - HALF_U) / DU) * DU, NU = 2 * HALF_U / DU;
    const city = sm(.34, .44, t) * (1 - S.morph);
    gl.useProgram(PL.p); camU(PL, S);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, tex); gl.uniform1i(PL.U.u_hm, 0);
    gl.uniform3f(PL.U.u_grid, meta.e0, meta.n0, meta.step); gl.uniform2i(PL.U.u_size, meta.cols, meta.rows);
    gl.uniform2fv(PL.U.u_hv, HV); gl.uniform2fv(PL.U.u_av, AV);
    gl.uniform1f(PL.U.u_vs0, VS_MIN + first * DV); gl.uniform1f(PL.U.u_u0, u0);
    gl.uniform1f(PL.U.u_dv, DV); gl.uniform1f(PL.U.u_du, DU); gl.uniform1f(PL.U.u_odd, 1); gl.uniform1i(PL.U.u_line0, 0);
    gl.uniform1f(PL.U.u_hoff, 0); gl.uniform1f(PL.U.u_lvl, 0); gl.uniform1i(PL.U.u_lvls, 1); gl.uniform1f(PL.U.u_curve, 0);
    gl.uniform1f(PL.U.u_edge, 0); gl.uniform1f(PL.U.u_haw, 0); gl.uniform1f(PL.U.u_hbw, 0);
    gl.uniform1f(PL.U.u_exag, S.exag); gl.uniform1f(PL.U.u_fog, 52000 * Math.min(Math.max(alt / 9000, .2), 1));
    gl.uniform1f(PL.U.u_sweepV, vc + 3000 + ((t * 2.4) % 1) * 70000); gl.uniform1f(PL.U.u_sweepA, 1 - sm(.42, .52, t));
    gl.uniform1f(PL.U.u_morph, S.morph); gl.uniform2f(PL.U.u_px, W, H);
    gl.uniform1fv(PL.U.u_gx, new Float32Array(13).map((_, i) => grid[i] ?? -1e6)); gl.uniform1i(PL.U.u_ng, grid.length);
    gl.uniform1f(PL.U.u_spacing, DV * (H / 2) / (Math.max(alt, 1) * tanV));
    gl.uniform1f(PL.U.u_gain, 1.05); gl.uniform1f(PL.U.u_round, 0);
    gl.bindVertexArray(emptyVAO);
    // 1. the ground fills the depth buffer (nothing on screen), so ridges hide the lines behind them
    gl.colorMask(false, false, false, false);
    if (S.morph < 1) { gl.uniform1f(PL.U.u_mode, 1); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * NU, nLines - 1); }
    // 2. so do the buildings' walls and roofs, pushed back a little so their own edges stay in front
    if (city > 0) {
      gl.useProgram(PC.p); camU(PC, S); gl.bindVertexArray(cityVAO);
      gl.uniform2fv(PC.U.u_g, G); gl.uniform1f(PC.U.u_exag, S.exag); gl.uniform1f(PC.U.u_faces, 1);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 2);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, fBuf); gl.drawElements(gl.TRIANGLES, IF, gl.UNSIGNED_INT, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    }
    // 3. lines, light added to light
    gl.colorMask(true, true, true, true); gl.depthMask(false);
    gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
    gl.useProgram(PL.p); gl.bindVertexArray(emptyVAO); gl.uniform1f(PL.U.u_mode, 0);
    gl.drawArraysInstanced(gl.LINE_STRIP, 0, NU, nLines);
    if (city > 0) {
      gl.useProgram(PC.p); gl.bindVertexArray(cityVAO); gl.uniform1f(PC.U.u_faces, 0);
      gl.uniform1f(PC.U.u_city, city); gl.uniform1f(PC.U.u_cfog, 3200 * Math.max(1, alt / 650)); gl.uniform1f(PC.U.u_top, 1 + .8 * sm(.85, .93, t));
      gl.uniform1f(PC.U.u_gain, 1.15); gl.uniform1f(PC.U.u_round, 0);
      gl.blendEquation(gl.MAX);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, eBuf); gl.drawElements(gl.LINES, IE, gl.UNSIGNED_INT, 0);
      gl.blendEquation(gl.FUNC_ADD);
      // 4. the Jet d'eau: a glow, then the spray
      gl.useProgram(PJ.p); camU(PJ, S); gl.bindVertexArray(emptyVAO);
      const J = meta.pins.jet;
      gl.uniform3f(PJ.U.u_jet, J[0], J[1], J[2]); gl.uniform2f(PJ.U.u_wind, .6, -.8);
      gl.uniform1f(PJ.U.u_time, time / 1000); gl.uniform1f(PJ.U.u_exag, S.exag); gl.uniform1f(PJ.U.u_amp, city);
      gl.uniform1f(PJ.U.u_dpr, scale); gl.uniform1f(PJ.U.u_fpx, cssW / (2 * tanH)); gl.uniform1f(PJ.U.u_gain, 1.2); gl.uniform1f(PJ.U.u_round, 1);
      gl.uniform1f(PJ.U.u_halo, 1); gl.drawArrays(gl.POINTS, 0, 20000);
      gl.uniform1f(PJ.U.u_halo, 0); gl.drawArrays(gl.POINTS, 0, 20000);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    return S;
  }
  // ---- the Christmas flight's frame: up to four maps, each drawn where it is the finest one available
  const RATIO = 26;                                       // line spacing ~ height / 26, as the Swiss film at cruise
  const SWG = { e0: meta.e0, n0: meta.n0, step: meta.step, cols: meta.cols, rows: meta.rows, hoff: 0 };
  const rectOf = g => [g.e0, g.n0, g.e0 + (g.cols - 2) * g.step, g.n0 + (g.rows - 2) * g.step];
  const dirs = psi => [[Math.sin(psi), Math.cos(psi)], [Math.cos(psi), -Math.sin(psi)]];
  const X = xm && {
    sw: { g: SWG, tx: () => tex, lv: 1, edge: 6000, d: dirs(PSI_M) },
    wm: { g: xm.wide, tx: () => XL.wide, lv: 4, edge: 60000, d: dirs(PSI_M) },
    ww: { g: xm.wide, tx: () => XL.wide, lv: 4, edge: 60000, d: dirs(xm.psi) },
    pt: { g: xm.patch, tx: () => XL.patch, lv: 4, edge: 6000, d: dirs(xm.psi), tsel: 1 },
    tn: { g: xm.town, tx: () => XL.ground, lv: 1, edge: 100, d: dirs(xm.psi), tsel: 2 },   // Bethlehem's own ground, under the town
  };
  // where the screen meets the ground (a 5 x 5 fan of rays), out to R
  function footprint(S, R) {
    const pts = [[S.C[0], S.C[1]]];
    for (let i = 0; i < 5; i++) for (let j = 0; j < 5; j++) {
      const x = (i / 2 - 1) * tanH, y = (j / 2 - 1) * tanV, d = [0, 1, 2].map(c => S.f[c] + x * S.r[c] + y * S.u[c]);
      const hz = Math.hypot(d[0], d[1]) || 1e-9, dist = Math.min(d[2] < -1e-6 ? S.C[2] / -d[2] * hz : R, R);
      pts.push([S.C[0] + d[0] / hz * dist, S.C[1] + d[1] / hz * dist]);
    }
    return pts;
  }
  function layer(L, S, amp, occl, holes, sweep) {
    if (amp < .004 || !L.tx()) return;
    const alt = S.C[2], [hv, av] = L.d, g = L.g, ts = L.tsel && XL.ground ? L.tsel : 0, hg = alt - meta.pins.bethlehem[2] * S.exag;
    // the town's ground: lines every seventh of the height over it, down to 11 m (as the coarse ones from 2.4 km up)
    let lod = Math.max(0, Math.log2(alt / RATIO / DV)); if (ts === 2) lod = Math.min(Math.max(Math.log2(Math.max(hg, 1) / 7 / DV), -5), lod);
    const k = Math.floor(lod), dv = DV * 2 ** k, du = dv * DU / DV;
    const haze = 52000 * Math.max(alt / 9000, .2);        // the Swiss film's haze, growing with height
    const R = Math.min(330 * dv, 4.6 * haze, Math.sqrt(2 * R_E * alt + alt * alt) * 1.08 + 20000), fog = Math.min(haze, R / 2.3);
    const box = (pts, a) => pts.reduce(([lo, hi], p) => { const s = p[0] * a[0] + p[1] * a[1]; return [Math.min(lo, s), Math.max(hi, s)]; }, [Infinity, -Infinity]);
    const fp = footprint(S, R), rc = rectOf(g), corners = [[rc[0], rc[1]], [rc[2], rc[1]], [rc[0], rc[3]], [rc[2], rc[3]]];
    if (holes[1] >= 1) {                                   // all of it inside the finer map: nothing to draw
      const [x0, y0, x1, y1] = holes[0];
      if (fp.every(p => p[0] > x0 + 6000 && p[0] < x1 - 6000 && p[1] > y0 + 6000 && p[1] < y1 - 6000)) return;
    }
    const [a0, a1] = box(fp, hv), [b0, b1] = box(fp, av), [c0, c1] = box(corners, hv), [e0, e1] = box(corners, av);
    const v0 = Math.max(a0, c0), v1 = Math.min(a1, c1), w0 = Math.max(b0, e0), w1 = Math.min(b1, e1);
    if (v0 >= v1 || w0 >= w1) return;
    const n0 = Math.floor(v0 / dv) - 1, nL = Math.min(Math.ceil(v1 / dv) + 2 - n0, 1400);
    const u0 = (Math.floor(w0 / du) - 1) * du, NU = Math.min(Math.ceil((w1 - u0) / du) + 2, 2600);
    gl.bindTexture(gl.TEXTURE_2D, L.tx());
    gl.uniform3f(PL.U.u_grid, g.e0, g.n0, g.step); gl.uniform2i(PL.U.u_size, g.cols, g.rows);
    gl.uniform2fv(PL.U.u_hv, hv); gl.uniform2fv(PL.U.u_av, av);
    gl.uniform1f(PL.U.u_vs0, n0 * dv); gl.uniform1i(PL.U.u_line0, n0); gl.uniform1f(PL.U.u_u0, u0);
    gl.uniform1f(PL.U.u_dv, dv); gl.uniform1f(PL.U.u_du, du); gl.uniform1f(PL.U.u_odd, 1 - (lod - k));
    gl.uniform1f(PL.U.u_hoff, g.hoff); gl.uniform1i(PL.U.u_lvls, L.lv); gl.uniform1f(PL.U.u_lvl, Math.log2(alt / RATIO * DU / DV / g.step));
    gl.uniform1f(PL.U.u_edge, L.edge); gl.uniform1f(PL.U.u_fog, fog);
    gl.uniform1f(PL.U.u_tsel, ts); gl.uniform1f(PL.U.u_sink, ts === 1 ? 60 : 0); gl.uniform1f(PL.U.u_near, ts === 2 ? Math.min(Math.max(hg * 1.5, 12), 2500) : 0);
    gl.uniform4fv(PL.U.u_ha, holes[0] || [0, 0, 0, 0]); gl.uniform1f(PL.U.u_haw, holes[1] || 0);
    gl.uniform4fv(PL.U.u_hb, holes[2] || [0, 0, 0, 0]); gl.uniform1f(PL.U.u_hbw, holes[3] || 0);
    const vc = S.C[0] * hv[0] + S.C[1] * hv[1];
    gl.uniform1f(PL.U.u_sweepV, vc - 3000 - ((S.t * 2.4) % 1) * 70000); gl.uniform1f(PL.U.u_sweepA, sweep);
    gl.uniform1f(PL.U.u_spacing, dv * (H / 2) / (Math.max(alt, 1) * tanV));
    if (occl) { gl.uniform1f(PL.U.u_mode, 1); gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 2 * NU, nL - 1); }
    else { gl.uniform1f(PL.U.u_mode, 0); gl.uniform1f(PL.U.u_gain, 1.05 * amp); gl.drawArraysInstanced(gl.LINE_STRIP, 0, NU, nL); }
  }
  function town(c, at, S, amp, faces) {
    gl.useProgram(PC.p); camU(PC, S); gl.bindVertexArray(c.vao);
    gl.uniform2fv(PC.U.u_g, at); gl.uniform1f(PC.U.u_exag, S.exag); gl.uniform1f(PC.U.u_faces, faces);
    if (faces) {
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 2);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, c.fBuf); gl.drawElements(gl.TRIANGLES, c.IF, gl.UNSIGNED_INT, 0);
      gl.disable(gl.POLYGON_OFFSET_FILL);
    } else {
      gl.uniform1f(PC.U.u_city, amp); gl.uniform1f(PC.U.u_cfog, 3200 * Math.max(1, S.C[2] / 650) * (c === XL.town ? 1.6 : 1));
      gl.uniform1f(PC.U.u_top, 1); gl.uniform1f(PC.U.u_gain, 1.15); gl.uniform1f(PC.U.u_round, 0);
      gl.blendEquation(gl.MAX);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, c.eBuf); gl.drawElements(gl.LINES, c.IE, gl.UNSIGNED_INT, 0);
      gl.blendEquation(gl.FUNC_ADD);
    }
  }
  function drawX(t, time) {
    const S = xstate(t), alt = S.C[2];
    // the near plane follows the height above the ground: at the stable the camera stands a few metres up; rising up the
    // star's shaft of light it stays there, so the shaft is never cut short
    const hg = t > .74 ? alt - nat.o[2] * S.exag : alt, Nn = S.shaft ? 3 : Math.min(Math.max(hg * .25, t > .74 ? 3 : 30), 60000);
    const R = Math.sqrt(2 * R_E * alt + alt * alt) * 1.08 + 20000, Ff = Math.max(F, R * 1.2 + alt);
    proj[2] = (Ff + Nn) / (Ff - Nn); proj[3] = -2 * Ff * Nn / (Ff - Nn);
    gl.viewport(0, 0, W, H);
    gl.clearColor(5 / 255, 6 / 255, 7 / 255, 1); gl.clearDepth(1);
    gl.depthMask(true); gl.colorMask(true, true, true, true);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
    const swR = rectOf(SWG), ptR = rectOf(xm.patch), sweep = sm(.12, .16, t) * (1 - sm(.22, .25, t));
    // the Swiss scan (with Geneva and Zürich), the plain map round it in the same line direction, the long flight's map, and
    // Bethlehem's fine map (with the town). Each map hides only its own lines: while one fades into the next, a ridge
    // of the finer map never cuts holes into the coarser one. Rising into the star at the end, the land fades under its light
    const plan = [[X.sw, S.sw, [], sweep, [[geneva, G, S.cg], [XL.zurich, xm.zurich, S.cz]]], [X.wm, S.sw, [swR, 1], sweep],
      [X.ww, (1 - S.sw) * (1 - S.gone), [ptR, S.pt], 0], [X.pt, S.pt * (1 - S.gone), [], 0, [[XL.town, xm.bethlehem, S.cb]]]];
    gl.useProgram(PL.p); camU(PL, S);
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(PL.U.u_hm, 0);
    gl.uniform1f(PL.U.u_exag, S.exag); gl.uniform1f(PL.U.u_curve, 1);
    gl.uniform1f(PL.U.u_morph, 0); gl.uniform2f(PL.U.u_px, W, H);
    gl.uniform1f(PL.U.u_round, 0);
    gl.uniform4f(PL.U.u_town, xm.bethlehem[0], xm.bethlehem[1], 1100, 1600);   // the disc where Bethlehem's ground is its own
    for (const [L, a, h, sw, tw] of plan) {
      if (a < .004 || !L.tx()) continue;
      const tn = (tw || []).filter(w => w[0] && w[2] > 0);
      // 1. the ground and the buildings fill the depth buffer, so ridges and walls hide what is behind them
      gl.depthMask(true); gl.clear(gl.DEPTH_BUFFER_BIT);
      gl.colorMask(false, false, false, false); gl.disable(gl.BLEND);
      gl.useProgram(PL.p); gl.bindVertexArray(emptyVAO);
      layer(L, S, a, true, h, 0);
      if (L === X.pt) layer(X.tn, S, a, true, [], 0);
      for (const w of tn) town(w[0], w[1], S, w[2], 1);
      if (L === X.pt) bethlehem(S, time, true);
      // 2. lines, light added to light
      gl.colorMask(true, true, true, true); gl.depthMask(false);
      gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE);
      gl.useProgram(PL.p); gl.bindVertexArray(emptyVAO);
      layer(L, S, a, false, h, sw);
      if (L === X.pt) layer(X.tn, S, a, false, [], 0);
      for (const w of tn) town(w[0], w[1], S, w[2], 0);
      if (L === X.pt) bethlehem(S, time, false);
      if (L === X.sw) jet(S, time);
    }
    gl.disable(gl.BLEND);
    gl.bindVertexArray(null);
    return S;
  }
  // the Jet d'eau while Geneva is in view
  function jet(S, time) {
    if (S.cg > 0) {
      gl.useProgram(PJ.p); camU(PJ, S); gl.bindVertexArray(emptyVAO);
      const J = meta.pins.jet;
      gl.uniform3f(PJ.U.u_jet, J[0], J[1], J[2]); gl.uniform2f(PJ.U.u_wind, .6, -.8);
      gl.uniform1f(PJ.U.u_time, time / 1000); gl.uniform1f(PJ.U.u_exag, S.exag); gl.uniform1f(PJ.U.u_amp, S.cg);
      gl.uniform1f(PJ.U.u_dpr, scale); gl.uniform1f(PJ.U.u_fpx, cssW / (2 * tanH)); gl.uniform1f(PJ.U.u_gain, 1.2); gl.uniform1f(PJ.U.u_round, 1);
      gl.uniform1f(PJ.U.u_halo, 1); gl.drawArrays(gl.POINTS, 0, 20000);
      gl.uniform1f(PJ.U.u_halo, 0); gl.drawArrays(gl.POINTS, 0, 20000);
    }
  }
  // Christmas in Bethlehem, drawn in its fine map's pass: the Nativity's faces with the town's (faces), then its edges, the
  // streets and the lit way, the manger's glow, the star's light on the square and the starlight drifting in it
  function bethlehem(S, time, faces) {
    const n = XL.nat, a = S.cb; if (!n || a < .004) return;
    const N = nat, z0 = N.o[2] * S.exag, kid = [N.kid[0], N.kid[1], z0 + N.kid[2]];
    gl.useProgram(PN.p); camU(PN, S);
    gl.uniform3f(PN.U.u_o, N.o[0], N.o[1], z0); gl.uniform2fv(PN.U.u_rx, N.rx); gl.uniform2fv(PN.U.u_fw, N.fw); gl.uniform1f(PN.U.u_s, N.k);
    // the shepherds walking (flock.bin) and the kings riding (kings.bin), each stood on its path, twice life size: the kings
    // keep to their road from the east as the camera comes down (.70-.86) and stop 70 m short of the way (seen ahead on the
    // left as the camera flies the street, .80-.82); the kings a little larger, so they read from there
    const T = time / 1000, WK = XL.flock ? walkers(T) : [], kg = KTRACK && KTRACK.at(KTRACK.len - 300 + 230 * sm(.70, .86, S.t)), KK = 1.5 * N.k;
    const inst = (m, w, k, amp) => {
      gl.uniform3f(PN.U.u_o, w[0], w[1], w[2] * S.exag); gl.uniform2f(PN.U.u_rx, Math.cos(w[3]), -Math.sin(w[3])); gl.uniform2f(PN.U.u_fw, Math.sin(w[3]), Math.cos(w[3])); gl.uniform1f(PN.U.u_s, k);
      if (amp == null) { gl.bindVertexArray(m.fv); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.fb); gl.drawElements(gl.TRIANGLES, 3 * m.nT, gl.UNSIGNED_SHORT, 0); }
      else { gl.uniform1f(PN.U.u_amp, amp); gl.bindVertexArray(m.ev); gl.drawArrays(gl.LINES, 0, 2 * m.nE); }
    };
    const close = w => Math.hypot(w[0] - S.C[0], w[1] - S.C[1]) < 900;   // farther, a figure is a few pixels: its lantern says it
    const domes = amp => {                                // every roof's dome at once (its faces, or its outline at amp)
      const m = XL.domes; gl.useProgram(PD.p); camU(PD, S); gl.uniform3f(PD.U.u_o, xm.bethlehem[0], xm.bethlehem[1], z0);
      if (amp == null) { gl.bindVertexArray(m.fv); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.fb); gl.drawElementsInstanced(gl.TRIANGLES, 3 * m.nT, gl.UNSIGNED_SHORT, 0, m.nI); }
      else { gl.uniform1f(PD.U.u_amp, amp); gl.uniform1f(PD.U.u_fog, 3000); gl.uniform1f(PD.U.u_gain, 1.1); gl.bindVertexArray(m.ev); gl.drawArraysInstanced(gl.LINES, 0, 2 * m.nE, m.nI); }
    };
    // the old town's churches (old.bin: decimetres from the Church, on the map's axes, heights over the stable's ground)
    const OLD = [xm.bethlehem[0], xm.bethlehem[1], z0 / S.exag, 0];
    if (faces) {
      gl.bindVertexArray(n.fv); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, n.fb);
      gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 2);
      gl.drawElements(gl.TRIANGLES, 3 * n.nT, gl.UNSIGNED_SHORT, 0);
      WK.forEach(w => close(w) && inst(XL.flock, w, N.k));
      if (kg && close(kg)) inst(XL.kings, kg, KK);
      if (XL.old) { inst(XL.old, OLD, 100); XL.houses.forEach(m => inst(m, OLD, 100)); domes(); }
      gl.disable(gl.POLYGON_OFFSET_FILL);
      return;
    }
    gl.bindVertexArray(n.ev); gl.uniform3fv(PN.U.u_kid, kid);
    gl.uniform1f(PN.U.u_amp, a); gl.uniform1f(PN.U.u_fog, 3000); gl.uniform1f(PN.U.u_gain, 1.1);
    gl.blendEquation(gl.MAX); gl.drawArrays(gl.LINES, 0, 2 * n.nE);
    WK.forEach(w => close(w) && inst(XL.flock, w, N.k, a * w[4]));
    if (kg && close(kg)) inst(XL.kings, kg, KK, a);
    if (XL.old) {                                       // (no manger's light on them)
      gl.uniform3f(PN.U.u_kid, 0, 0, -1e6); inst(XL.old, OLD, 100, a); XL.houses.forEach(m => inst(m, OLD, 100, a)); gl.uniform3fv(PN.U.u_kid, kid);
      domes(a); gl.useProgram(PN.p);
    }
    gl.blendEquation(gl.FUNC_ADD);
    gl.uniform3f(PN.U.u_o, N.o[0], N.o[1], z0); gl.uniform2fv(PN.U.u_rx, N.rx); gl.uniform2fv(PN.U.u_fw, N.fw); gl.uniform1f(PN.U.u_s, N.k);
    const dist = Math.hypot(kid[0] - S.C[0], kid[1] - S.C[1], kid[2] - S.C[2]);
    if (XL.old) {                                         // the stone of Bethlehem's walls, over the faces already in depth
      gl.useProgram(PCM.p); camU(PCM, S); gl.bindVertexArray(XL.town.vao); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, XL.town.fBuf);
      gl.uniform2fv(PCM.U.u_g, xm.bethlehem); gl.uniform1f(PCM.U.u_exag, S.exag); gl.uniform1f(PCM.U.u_amp, .22 * a); gl.uniform1f(PCM.U.u_fog, 650);
      gl.drawElements(gl.TRIANGLES, XL.town.IF, gl.UNSIGNED_INT, 0);
      gl.useProgram(PNM.p); camU(PNM, S); gl.uniform3f(PNM.U.u_o, xm.bethlehem[0], xm.bethlehem[1], z0); gl.uniform2f(PNM.U.u_rx, 1, 0); gl.uniform2f(PNM.U.u_fw, 0, 1);
      gl.uniform1f(PNM.U.u_s, 100); gl.uniform1f(PNM.U.u_amp, .22 * a); gl.uniform1f(PNM.U.u_fog, 650);
      for (const m of [XL.old, ...XL.houses]) { gl.bindVertexArray(m.fv); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, m.fb); gl.drawElements(gl.TRIANGLES, 3 * m.nT, gl.UNSIGNED_SHORT, 0); }
      gl.useProgram(PN.p);
    }
    if (XL.lights) {                                      // the streets and the square, and the way to the stable lit
      const bt = XL.lights.batch;
      gl.useProgram(PW.p); camU(PW, S); gl.bindVertexArray(XL.lights.vao);
      gl.uniform2fv(PW.U.u_g, xm.bethlehem); gl.uniform1f(PW.U.u_exag, S.exag); gl.uniform1f(PW.U.u_hk, HK); gl.uniform1f(PW.U.u_time, T); gl.uniform1f(PW.U.u_dpr, scale);
      const pk = cssW / (2 * tanH) / 1230;                 // point sizes keep to the lights' size in the frame (a phone's is narrower)
      const pass = (i, amp, tint, on, flat, pt = [1, 1, 1], tw = 0, fog = 2500) => {
        if (amp < .004) return;
        gl.uniform1f(PW.U.u_amp, amp); gl.uniform3fv(PW.U.u_tint, tint); gl.uniform1f(PW.U.u_on, on); gl.uniform1f(PW.U.u_flat, flat);
        gl.uniform3f(PW.U.u_pt, pt[0] * pk, Math.max(pt[1] * pk, Math.min(pt[1], 1.2)), Math.max(pt[2] * pk, 1.2)); gl.uniform1f(PW.U.u_tw, tw); gl.uniform1f(PW.U.u_fog, fog); gl.drawArrays(bt[i][0], bt[i][1], bt[i][2]);
      };
      pass(0, .42 * a, [1, 1, 1], 1, 1);                          // the streets' edges
      pass(1, .55 * a, [1, .92, .8], 1, 1);                       // the square's paving, warmer round the stable
      pass(2, .45 * a * S.lit, [1, .86, .66], 1, 1, [1, 1, 1], 0, 700);   // the light strings' wires
      pass(3, 1.8 * a, [1, .82, .58], S.lit, 1);                  // the lanterns' pools of light on the street
      pass(4, 1.0 * a, [1, .72, .42], S.lit, 2, [1100, 6, 40]);   // the lanterns: a halo,
      pass(4, 2.6 * a, [1, .86, .62], S.lit, 0, [260, 2.4, 7]);   // and the flame
      // the light hangs in the street: its glow on the paving again, 4, 8 and 12 m up (the houses stand 6-13 m), so from
      // over the roofs the way shows as one warm band, round every bend
      [[4, 1], [8, .75], [12, .5]].forEach(([z, k]) => { gl.uniform1f(PW.U.u_lift, z); pass(3, k * a, [1, .76, .5], S.lit, 1, [1, 1, 1], 0, 1800); });
      gl.disable(gl.DEPTH_TEST); gl.uniform1f(PW.U.u_air, 520); gl.uniform1f(PW.U.u_lift, 4);   // from afar, the street's light glows over the houses
      pass(4, 2 * a, [1, .72, .44], S.lit, 2, [7000, 12, 52], 0, 3000);
      gl.enable(gl.DEPTH_TEST); gl.uniform1f(PW.U.u_air, 0); gl.uniform1f(PW.U.u_lift, 0);
      pass(5, 3.2 * a, [1, .9, .7], S.lit, 0, [170, 1.8, 5], .4);    // the bulbs, breathing
      pass(6, .9 * a, [1, .74, .44], S.lit, 0, [90, 1.2, 2.6]);  // a few windows over the way
      pass(7, 1.1 * a, [1, .8, .55], 1, 1, [1, 1, 1], 0, 3000);   // the hamlets' paths down to the town, trodden,
      pass(8, 2 * a, [1, .72, .44], 1, 2, [800, 6, 30]);          // and their torches: a halo
      pass(8, 2.8 * a, [1, .86, .62], 1, 0, [240, 1.8, 5.5]);     // and the flame
      pass(9, .5 * a, [1, 1, 1], 1, 1, [1, 1, 1], 0, 900);        // the old town's roof rims, arched doors and windows
      gl.uniform1f(PW.U.u_air, 400); gl.uniform1f(PW.U.u_lift, 2);   // from afar, lines of light coming down from the hills
      pass(8, 1.3 * a, [1, .72, .44], 1, 2, [5000, 8, 34], 0, 3000);   // (hidden behind what stands in front, so no stray light)
      gl.uniform1f(PW.U.u_air, 0); gl.uniform1f(PW.U.u_lift, 0);
    }
    const top = meta.pins.star[2] * S.exag + meta.pins.star[3] - z0;
    gl.useProgram(PS.p); camU(PS, S); gl.bindVertexArray(emptyVAO);   // starlight round the shaft
    gl.uniform3f(PS.U.u_c, N.o[0], N.o[1], z0); gl.uniform1f(PS.U.u_time, T); gl.uniform1f(PS.U.u_amp, .55 * a * S.lit * (1 + S.shaft));
    gl.uniform1f(PS.U.u_dpr, scale); gl.uniform3f(PS.U.u_tint, 1, .93, .78); gl.uniform4f(PS.U.u_col, 44, 260, 1500, 260);
    gl.drawArrays(gl.POINTS, 0, 500);
    if (S.shaft) {   // the hand-over: starlight all the way up the shaft, streaming past as the camera rises to the star
      gl.uniform1f(PS.U.u_time, T * .1); gl.uniform1f(PS.U.u_amp, 1.2 * a * S.shaft); gl.uniform4f(PS.U.u_col, 150, top, 5000, 1400);
      gl.drawArrays(gl.POINTS, 0, 6000);
    }
    gl.useProgram(PG.p); camU(PG, S); gl.uniform2f(PG.U.u_px, W, H);
    const glow = (c, size, min, amp, kind, tint) => {
      gl.uniform3fv(PG.U.u_c, c); gl.uniform2fv(PG.U.u_size, size); gl.uniform1f(PG.U.u_min, min * scale);
      gl.uniform1f(PG.U.u_a, amp); gl.uniform1f(PG.U.u_kind, kind); gl.uniform3fv(PG.U.u_tint, tint); gl.drawArrays(gl.TRIANGLES, 0, 6);
    };
    glow([N.o[0], N.o[1], z0], [4.5, top], .7, .16 * a * (1 + 2 * S.shaft), 1, [1, .94, .82]);   // the star's light standing on the square
    if (S.shaft) glow([N.o[0], N.o[1], z0], [.35, top], 1.1, .55 * a * S.shaft, 1, [1, .97, .9]);   // and its bright core, to follow up to the star
    glow([N.o[0], N.o[1], z0 + .05], [26, 0], 0, .1 * a * S.lit, 2, [1, .9, .72]);   // and its pool round the stable
    // the manger's light: through the town from afar (a light in the air over the square), behind the figures close by
    const near = 1 - sm(120, 500, dist);
    glow(kid, [1.8 * N.k, 0], 9, .3 * a * near, 0, [1, .8, .56]);
    gl.disable(gl.DEPTH_TEST); glow(kid, [1.8 * N.k, 0], 9, .3 * a * (1 - near) * S.lit, 0, [1, .8, .56]); gl.enable(gl.DEPTH_TEST);
    glow(kid, [.35 * N.k, 0], 2.5, .7 * a, 0, [1, .85, .62]);
    // the shepherds' lanterns (in the left hand) and the kings' lights, seen from afar as lights walking down to the town
    const lamp = (w, x, y, z, amp, k = N.k) => { const c = Math.cos(w[3]), s = Math.sin(w[3]);
      glow([w[0] + k * (x * c + y * s), w[1] + k * (-x * s + y * c), w[2] * S.exag + k * z], [.9 * k, 0], 3, amp, 0, [1, .8, .52]); };
    WK.forEach(w => lamp(w, -.32, .28, .9, a * w[4]));
    if (kg) [[0, .66, 2.5], [.7, -3.74, 2.5], [-.5, -8.14, 2.5]].forEach(([x, y, z]) => lamp(kg, x, y, z, .8 * a, KK));
  }
  return { draw, project, state: st, resize, gl, xl: XL };
}
