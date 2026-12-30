import type { MaterialType } from '../../../../lib/render';

/**
 * 물가에 선 거대한 우림 (docs/content/rainforest.md). 재질 하나가 세 가지 면을 그린다 (재질 값 `mode`):
 *  0 = 그림 벽: 하늘·먼 안개 숲·우림 덩어리·덩굴·곧은 줄기·야자 잎을 월드 좌표 (x, y)의 식으로 그린다 (텍스처 없음)
 *  1 = 물: 잔잔한 거울. 반사 방향이 그림 벽과 만나는 자리의 색을 같은 식으로 구하고, 가까운 곳에만 잔물결을 일으킨다
 *  2 = 사람: 납작한 어두운 색 한 가지
 * 숲과 물의 비침이 같은 식(`rfScene`)이라 줄기·덩굴이 물에 그대로 거꾸로 서고, 물결이 일면 그 비침이 늘어진다.
 */
const SHADER = /* wgsl */ `
#import color, noise, hash

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let world = modelMatrix(v) * vec4f(v.position, 1.0);
  var out: VertexOut;
  out.clip = frame.viewProjection * world;
  out.world = world.xyz;
  return out;
}

const RF_WALL_Z = 50.0;
const RF_EDGE_X = -31.0;

fn rfH1(n: f32) -> f32 { return fract(sin(n * 127.1) * 43758.5453); }
fn rfH2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }

// 야자 잎 한 송이. 중심 c에서 퍼지는 잎 아홉 장이 아래로 휜다. (색, 덮는 정도)를 돌려준다
fn rfCrown(x: f32, y: f32, c: vec2f, L: f32, seed: f32) -> vec4f {
  let rel = vec2f(x, y) - c;
  if (length(rel) > L * 1.25) { return vec4f(0.0); }
  var res = vec4f(0.0);
  for (var k = 0; k < 9; k++) {
    let a = f32(k) * 0.698 + rfH1(seed + 0.31) * 6.28;
    let dir = normalize(vec2f(cos(a), 0.55 * sin(a) + 0.42));
    let t0 = dot(rel, dir) / L;
    if (t0 < 0.0 || t0 > 1.0) { continue; }
    let droop = 0.5 + 0.35 * rfH1(seed + f32(k));
    let r2 = rel + vec2f(0.0, droop * t0 * t0 * L);
    let t = clamp(dot(r2, dir) / L, 0.0, 1.0);
    let perp = dot(r2, vec2f(-dir.y, dir.x));
    let w = L * 0.17 * pow(max(sin(3.14159 * pow(t, 0.6)), 0.0), 0.9);
    if (abs(perp) > w) { continue; }
    let rib = 0.72 + 0.28 * abs(perp) / max(w, 1e-3);
    let pinna = 0.86 + 0.14 * sin(t * L * 13.0 + sign(perp) * 1.5);
    let lit = 0.55 + 0.6 * clamp(dir.y * 0.8 + 0.5, 0.0, 1.0);
    let base = mix(vec3f(0.10, 0.36, 0.12), vec3f(0.36, 0.68, 0.26), lit * rib * pinna * 0.9);
    res = vec4f(base * (0.62 + 0.4 * rfH1(seed + f32(k) * 2.3)), 1.0);
  }
  return res;
}

// 벽 위 한 점의 색 (월드 x, 물 위 높이 y). 하늘 → 먼 숲 → 우림 덩어리 → 덩굴 → 줄기 → 야자 잎 → 기슭 순으로 덮는다
fn rfScene(x: f32, y: f32) -> vec3f {
  let tall = material.tall;
  let H = 36.0 * tall;
  // 하늘: 위는 옅은 회청, 수평선 쪽은 더 희다. 구름결이 아주 약하게
  var col = mix(vec3f(0.82, 0.86, 0.88), vec3f(0.60, 0.66, 0.73), smoothstep(0.0, 55.0, y));
  col += (fbm2(vec2f(x, y) * 0.04) - 0.45) * 0.06;
  // 먼 안개 숲 (왼쪽 멀리)
  let farTop = 4.2 + 3.0 * (fbm2(vec2f(x * 0.11, 2.0)) - 0.4) + 0.8 * valueNoise2(vec2f(x * 0.9, 5.0));
  if (y < farTop && x < 10.0) {
    let far = mix(vec3f(0.64, 0.73, 0.75), vec3f(0.48, 0.59, 0.62), smoothstep(0.0, farTop, y));
    col = mix(col, far, clamp(0.9 * material.haze, 0.0, 1.0));
  }
  // 우림 덩어리의 가장자리: 왼쪽은 벽처럼 곧고, 위쪽은 둥글게 부푼 잎 덩이
  let leafy = fbm2(vec2f(x, y) * 1.3) * 1.6;
  let xl = RF_EDGE_X + 1.6 * (fbm2(vec2f(y * 0.12, 4.0)) - 0.45) + leafy * 0.35;
  let top = H + 5.0 * (fbm2(vec2f(x * 0.07, 3.0)) - 0.47) + 1.4 * valueNoise2(vec2f(x * 0.8, 1.0)) + (leafy - 0.8);
  let inMass = smoothstep(-0.25, 0.25, x - xl) * smoothstep(0.25, -0.25, y - top);
  if (inMass > 0.001) {
    let cl = fbm2(vec2f(x, y) * 0.42);
    let fine = fbm2(vec2f(x, y) * 2.4 + 7.0);
    let dark = vec3f(0.06, 0.18, 0.07);
    let mid = vec3f(0.14, 0.38, 0.12);
    let lite = vec3f(0.36, 0.60, 0.20);
    var m = mix(dark, mid, smoothstep(0.22, 0.65, cl));
    let up = smoothstep(0.1, 1.0, y / H);
    m = mix(m, lite, smoothstep(0.52, 0.95, cl * 0.65 + fine * 0.5) * (0.25 + 0.75 * up));
    m *= mix(0.45, 1.0, smoothstep(0.0, 0.55 * H, y));
    m *= 0.82 + 0.36 * fine;
    m *= material.leaf;
    col = mix(col, m, inMass);
    // 줄기 사이로 보이는 안쪽 어둠: 아래쪽 안은 더 깊다
    col *= mix(1.0, 0.8, smoothstep(14.0, 0.0, y) * inMass);
  }
  // 잎 없는 가지가 얽힌 나무 (왼쪽 위)
  let bareBox = smoothstep(-24.0, -20.0, x) * smoothstep(-2.0, -7.0, x) * smoothstep(0.62 * H, 0.75 * H, y) * smoothstep(1.2 * H, 1.05 * H, y);
  if (bareBox * inMass > 0.0) {
    let web = abs(fbm2(vec2f(x * 0.55, y * 0.55) + 3.0) - 0.5);
    let twig = smoothstep(0.035, 0.012, web);
    col = mix(col, vec3f(0.20, 0.19, 0.17), twig * bareBox * inMass * 0.75);
  }
  // 우산처럼 퍼진 큰 나무 두 그루
  for (var u = 0; u < 2; u++) {
    let cx = select(18.0, 62.0, u == 1);
    let cy = select(0.86, 0.78, u == 1) * H;
    let rx = select(20.0, 15.0, u == 1);
    let ry = select(7.5, 6.0, u == 1);
    let d = vec2f((x - cx) / rx, (y - cy) / ry);
    let e = dot(d, d) + (fbm2(vec2f(x, y) * 0.9 + f32(u) * 5.0) - 0.45) * 0.5;
    if (e < 1.0 && d.y > -0.9) {
      let n = fbm2(vec2f(x, y) * 0.7 + 2.0);
      let c = mix(vec3f(0.20, 0.42, 0.14), vec3f(0.46, 0.66, 0.24), smoothstep(0.3, 0.8, n) * smoothstep(-0.2, 0.9, d.y));
      col = mix(col, c * (0.55 + 0.4 * n) * material.leaf, smoothstep(1.0, 0.85, e));
    }
  }
  // 왼쪽 끝에서 커튼처럼 늘어지는 덩굴
  let vx = x - xl;
  if (vx > -0.6 && vx < 10.0) {
    let sid = floor(x * 4.5);
    let lowY = 3.5 + (1.0 - rfH1(sid * 2.7)) * 0.32 * H;
    let present = step(rfH1(sid * 3.1), smoothstep(11.0, 0.5, vx) * 1.7 * material.vines);
    let wob = 0.06 * sin(y * 0.7 + sid);
    let strand = smoothstep(0.34, 0.16, abs(fract(x * 4.5 + wob) - 0.5));
    let alive = step(lowY, y) * step(y, top - 0.3) * present;
    let glow = 0.55 + 0.6 * fbm2(vec2f(sid, y * 0.5));
    let vineCol = mix(vec3f(0.20, 0.46, 0.14), vec3f(0.50, 0.72, 0.30), glow * smoothstep(8.0, 0.0, vx));
    col = mix(col, vineCol * material.leaf, strand * alive * 0.9);
  }
  // 곧은 줄기와 야자 잎
  for (var i = 0; i < 15; i++) {
    let fi = f32(i);
    let xi = -25.0 + fi * 7.9 + (rfH1(fi * 1.7) - 0.5) * 5.5;
    let hi = (0.5 + 0.46 * rfH1(fi * 3.3)) * H;
    let wi = 0.5 + 0.34 * rfH1(fi * 5.1);
    let bend = sin(y * 0.11 + fi) * 0.5 + pow(clamp(y / hi, 0.0, 1.0), 2.0) * (rfH1(fi * 7.7) - 0.5) * 3.5;
    let dx = x - xi - bend;
    let w = wi * (1.0 - 0.38 * clamp(y / hi, 0.0, 1.0));
    if (y < hi && y > -0.01 && abs(dx) < w) {
      let s = clamp(dx / w * 0.5 + 0.5, 0.0, 1.0);
      let bark = mix(vec3f(0.09, 0.11, 0.10), vec3f(0.30, 0.34, 0.30), smoothstep(0.35, 1.0, s) * 0.9);
      col = bark * (0.88 + 0.2 * valueNoise2(vec2f(x * 9.0, y * 0.7)));
    }
    if (rfH1(fi * 9.9) > 0.32) {
      let topX = xi + sin(hi * 0.11 + fi) * 0.5 + (rfH1(fi * 7.7) - 0.5) * 3.5;
      let crown = rfCrown(x, y, vec2f(topX, hi + 0.5), (5.2 + 3.6 * rfH1(fi * 4.4)) * (0.7 + 0.3 * tall), fi * 13.0);
      col = mix(col, crown.rgb * material.leaf, crown.a);
    }
  }
  // 기슭 덤불과 풀밭 띠
  if (x > RF_EDGE_X - 1.0) {
    let bushTop = 1.4 + 2.6 * fbm2(vec2f(x * 0.45, 7.0)) + 0.5 * valueNoise2(vec2f(x * 2.0, 3.0));
    let bushMask = smoothstep(0.2, -0.2, y - bushTop) * smoothstep(-1.0, 1.5, x - RF_EDGE_X);
    let bush = mix(vec3f(0.06, 0.20, 0.07), vec3f(0.22, 0.46, 0.14), fbm2(vec2f(x, y) * 1.9));
    col = mix(col, bush * material.leaf, bushMask);
  }
  let strip = smoothstep(RF_EDGE_X - 5.0, RF_EDGE_X - 4.7, x) * smoothstep(0.5, 0.42, y) * step(0.0, y);
  col = mix(col, vec3f(0.30, 0.52, 0.16) * (0.8 + 0.4 * valueNoise2(vec2f(x * 3.0, 1.0))), strip);
  return srgbToLinear(clamp(col, vec3f(0.0), vec3f(1.0)));
}

// 가까운 곳의 잔물결: 가로로 긴 사인 물결 다섯 겹의 기울기 (x, z). 파장이 픽셀보다 촘촘한 겹은 \`foot\`(픽셀 발자국, 월드)로 줄인다
fn rfRippleSlope(q: vec2f, foot: f32) -> vec2f {
  let t = material.clock;
  var g = vec2f(0.0);
  for (var i = 0; i < 5; i++) {
    let fi = f32(i);
    let k = vec2f(sin(fi * 2.3) * (1.1 + fi * 0.5), 3.4 + fi * 3.3);
    let w = 0.8 + 0.35 * fi;
    let a = 1.0 / (1.0 + fi * 1.6);
    let fade = smoothstep(0.6, 0.12, foot * length(k) / 6.28);
    g += k * (a * fade * cos(dot(k, q) + t * w + fi * 1.9));
  }
  return g * 0.012;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let grain = 1.0 + 0.05 * (rfH2(floor(input.clip.xy * 0.5)) - 0.5);
  if (material.mode > 1.5) {
    return vec4f(outputFromLinear(srgbToLinear(material.solid) * grain), 1.0);
  }
  if (material.mode < 0.5) {
    var c = rfScene(p.x, p.y);
    return vec4f(outputFromLinear(c * grain), 1.0);
  }
  // 물
  let v = normalize(p - frame.cameraPosition);
  let dist = length(p - frame.cameraPosition);
  let near = smoothstep(45.0, 3.0, dist);
  let foot = length(fwidth(p.xz));
  let gs = rfRippleSlope(p.xz, foot) * (0.15 + 0.85 * near) * material.ripple;
  let n = normalize(vec3f(-gs.x, 1.0, -gs.y));
  let refl = reflect(v, n);
  var above = srgbToLinear(vec3f(0.62, 0.68, 0.72));
  if (refl.y > 0.002) {
    let t = (-RF_WALL_Z - p.z) / min(refl.z, -1e-4);
    let hit = p + refl * t;
    above = rfScene(hit.x, hit.y);
  }
  let c = clamp(dot(n, -v), 0.0, 1.0);
  let fresnel = clamp(mix(0.72, 1.0, pow(1.0 - c, 3.0)) * material.reflection, 0.0, 1.0);
  let deep = srgbToLinear(vec3f(0.03, 0.07, 0.07));
  var color = mix(deep, above * 0.93, fresnel);
  // 맨 앞 잔물결 마루에서 반짝이는 하늘빛
  let slope = length(gs);
  color += srgbToLinear(vec3f(0.80, 0.88, 0.92)) * smoothstep(0.004, 0.012, abs(gs.y)) * near * 0.12;
  return vec4f(outputFromLinear(color * grain), 1.0);
}
`;

/** 우림 재질 타입 (이름 `rainforest.paint`) */
export const FOREST_MATERIAL: MaterialType = {
  name: 'rainforest.paint',
  params: [
    /** 0 = 그림 벽, 1 = 물, 2 = 사람 */
    { name: 'mode', type: 'f32', default: 0 },
    { name: 'clock', type: 'f32', default: 0 },
    /** 숲 키 배율 */
    { name: 'tall', type: 'f32', default: 1 },
    { name: 'haze', type: 'f32', default: 1 },
    { name: 'vines', type: 'f32', default: 1 },
    { name: 'reflection', type: 'f32', default: 1 },
    { name: 'ripple', type: 'f32', default: 1 },
    /** 잎 색에 곱하는 색 */
    { name: 'leaf', type: 'vec3f', default: [1, 1, 1] },
    { name: 'solid', type: 'vec3f', default: [0.03, 0.05, 0.06] },
  ],
  vertex: ['position'],
  shader: SHADER,
};
