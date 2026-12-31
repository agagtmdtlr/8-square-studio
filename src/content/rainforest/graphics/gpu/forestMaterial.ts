import type { MaterialType } from '../../../../lib/render';
import type { UniformField } from '../../../../lib/gpu';
import { CORE, SUN } from '../../objects/plants';

/**
 * 물가의 거대한 우림 (docs/content/rainforest.md). 식물의 자리·키·머리와 잎 카드는 CPU가 한 번 계산해(`objects/plants.ts`) 저장 버퍼에 담고,
 * 꼭짓점 셰이더가 인스턴스 번호로 읽어 줄기·가지·야자 잎·머리 안쪽 덩이·잎 카드·덩굴을 짓는다. 카드마다 해와 하늘이 보이는 몫이 들어 있어
 * 그림자 지도 없이도 층과 층 사이가 어둡게 갈라진다. 물에 비침은 같은 장면을 y로 뒤집어(`mirror`) 물 밑에 한 번 더 그리고,
 * 반투명한 물 판이 그 위를 덮는다. 시간은 재질 값 `clock`.
 */

/** 모든 타입이 같은 값 목록을 쓴다 (장면이 한 번에 값을 쓴다) */
const PARAMS: readonly UniformField[] = [
  /** 1이면 y를 뒤집어 물 밑 비침으로 그린다 */
  { name: 'mirror', type: 'f32', default: 0 },
  { name: 'clock', type: 'f32', default: 0 },
  /** 숲 키 배율 */
  { name: 'tall', type: 'f32', default: 1 },
  { name: 'wind', type: 'f32', default: 1 },
  { name: 'haze', type: 'f32', default: 1 },
  { name: 'ripple', type: 'f32', default: 1 },
  { name: 'reflection', type: 'f32', default: 1 },
  /** 식물 버퍼에서 읽기 시작하는 번호 (야자·큰 나무·층이 이어져 있다) */
  { name: 'first', type: 'f32', default: 0 },
  /** 잎 카드를 몇 장마다 하나씩 그리는가 (물 밑 비침은 2) */
  { name: 'stride', type: 'f32', default: 1 },
  /** 단색 면의 종류: 0 = 풀밭 띠, 1 = 사람 */
  { name: 'layer', type: 'f32', default: 0 },
  { name: 'vines', type: 'f32', default: 1 },
  { name: 'leaf', type: 'vec3f', default: [1, 1, 1] },
  { name: 'solid', type: 'vec3f', default: [0.04, 0.06, 0.07] },
];

/** 야자 한 그루의 잎 수, 큰 나무 한 그루의 가지 수 */
export const FRONDS = 17;
export const BRANCHES = 11;

const COMMON = /* wgsl */ `
#import color, noise, hash

const PI = 3.14159265;
const FRONDS = ${FRONDS}u;
const BRANCHES = ${BRANCHES}u;
const CORE = ${CORE};
const SUN = vec3f(${SUN.join(', ')});

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
  @location(2) n: vec3f,
  @location(3) data: vec4f,
  @location(4) light: vec4f,
}

fn emptyOut() -> VOut {
  var o: VOut;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  o.world = vec3f(0.0);
  o.uv = vec2f(0.0);
  o.n = vec3f(0.0, 1.0, 0.0);
  o.data = vec4f(0.0);
  o.light = vec4f(1.0);
  return o;
}

fn rn(i: u32, s: u32) -> vec3f {
  return vec3f(pcg3d(vec3u(i, s, 7919u))) / 4294967296.0;
}

// 물 밑 비침이면 y를 뒤집고, 물결로 가로를 일렁이게 한다
fn finishWorld(w: vec3f) -> vec3f {
  var p = w;
  if (material.mirror > 0.5) {
    let wob = sin(w.y * 1.3 + material.clock * 1.3 + w.x * 0.11) * 0.16 + sin(w.y * 3.7 - material.clock * 2.1) * 0.05;
    p.x += wob * material.ripple;
    p.y = -w.y;
  }
  return p;
}

fn clipOf(w: vec3f) -> vec4f {
  return frame.viewProjection * vec4f(finishWorld(w), 1.0);
}

// 빛: 하늘빛(위를 볼수록)과 해. light.x = 해가 보이는 몫, light.y = 하늘이 보이는 몫
fn lightOf(n: vec3f, light: vec2f) -> f32 {
  if (VIEW_FLAT) { return 0.6; }
  let nn = normalize(n);
  let sun = clamp(dot(nn, normalize(SUN)) * 0.75 + 0.25, 0.0, 1.0);
  let sky = (0.35 + 0.65 * clamp(nn.y * 0.5 + 0.5, 0.0, 1.0)) * (0.18 + 0.82 * light.y);
  return 0.36 * sky + 1.1 * sun * light.x;
}

// 잎 색: 어두운 곳은 차고 짙게, 밝은 곳은 따뜻하게. hue의 정수부가 종류, 소수부가 한 장 한 장의 차이
fn foliage(hue: f32, light: f32) -> vec3f {
  let kind = i32(floor(hue));
  var dark = vec3f(0.035, 0.12, 0.055);
  var bright = vec3f(0.27, 0.41, 0.19);
  if (kind == 1) { dark = vec3f(0.07, 0.14, 0.04); bright = vec3f(0.52, 0.55, 0.25); }
  else if (kind == 2) { dark = vec3f(0.02, 0.11, 0.085); bright = vec3f(0.23, 0.40, 0.28); }
  else if (kind == 3) { dark = vec3f(0.08, 0.115, 0.045); bright = vec3f(0.44, 0.44, 0.19); }
  else if (kind == 4) { dark = vec3f(0.04, 0.16, 0.045); bright = vec3f(0.40, 0.54, 0.23); }
  else if (kind == 5) { dark = vec3f(0.10, 0.10, 0.08); bright = vec3f(0.50, 0.46, 0.38); }
  let vary = 0.82 + 0.36 * fract(hue);
  return srgbToLinear(mix(dark, bright, clamp(light * 1.1, 0.0, 1.0)) * vary) * (0.45 + 0.85 * light);
}

// 숲 깊이만큼 옅은 공기를 섞고, 물 밑 비침은 물빛을 입힌다
fn finish(color: vec3f, world: vec3f, light: vec2f) -> vec4f {
  if (VIEW_SUN) { return vec4f(outputFromLinear(vec3f(light.x)), 1.0); }
  if (VIEW_SKY) { return vec4f(outputFromLinear(vec3f(light.y)), 1.0); }
  var c = color;
  let depth = clamp((-44.0 - world.z) / 20.0, 0.0, 1.0);
  let low = exp(-max(world.y, 0.0) / 9.0);
  c = mix(c, srgbToLinear(vec3f(0.60, 0.69, 0.70)), clamp((0.015 + 0.10 * depth * (0.45 + 0.55 * low)) * material.haze, 0.0, 1.0));
  if (material.mirror > 0.5) { c = mix(c, srgbToLinear(vec3f(0.05, 0.13, 0.12)), 0.16) * 0.82; }
  return vec4f(outputFromLinear(c), 1.0);
}
`;

/** 식물 버퍼 읽기 (`objects/plants.ts`의 `PLANT_FLOATS`와 같은 차례) */
const PLANT = /* wgsl */ `
struct Plant {
  base: vec3f,
  top: f32,
  trunk: f32,
  lean: vec2f,
  r: f32,
  ry: f32,
  palm: f32,
  hue: f32,
  seed: f32,
  sky: f32,
}

fn plantAt(i: u32) -> Plant {
  let a = plantsBuffer[i * 3u];
  let b = plantsBuffer[i * 3u + 1u];
  let c = plantsBuffer[i * 3u + 2u];
  var p: Plant;
  p.base = vec3f(a.x, 0.0, a.y);
  p.top = a.z * material.tall;
  p.trunk = a.w;
  p.lean = b.xy;
  p.r = b.z;
  p.ry = b.w;
  p.palm = c.x;
  p.hue = c.y;
  p.seed = c.z;
  p.sky = c.w;
  return p;
}

// 줄기 중심선 (s = 0 밑동, 1 머리 가운데)
fn trunkLine(p: Plant, s: f32) -> vec3f {
  let sway = sin(s * PI) * sin(s * 5.0 + p.seed * 20.0) * 0.018 * p.top;
  return p.base + vec3f(p.lean.x * s * s + sway, s * p.top, p.lean.y * s * s);
}
`;

// ───────────────────────── 줄기와 가지 ─────────────────────────
const BARK = /* wgsl */ `
fn bark(palm: f32, along: f32, arc: f32, seed: f32) -> vec3f {
  var col = vec3f(0.0);
  if (palm > 0.5) {
    // 야자: 매끈한 회색 줄기에 잎 떨어진 마디 고리
    let ring = fract(along * 2.1 + seed * 3.0 + valueNoise2(vec2f(arc * 2.0, along)) * 0.12);
    let scar = smoothstep(0.0, 0.07, ring) * smoothstep(0.24, 0.1, ring);
    let fibre = fbm2(vec2f(arc * 6.0, along * 0.7 + seed * 9.0));
    col = mix(vec3f(0.27, 0.27, 0.24), vec3f(0.54, 0.53, 0.47), fibre) * mix(1.0, 0.55, scar);
    col *= 0.84 + 0.26 * valueNoise2(vec2f(arc * 14.0, along * 3.0));
  } else {
    // 활엽수: 세로로 길게 갈라진 껍질 (마루는 밝고 골은 어둡다)
    let warp = fbm2(vec2f(arc * 1.4 + seed * 7.0, along * 0.16));
    let rid = 1.0 - abs(fract(arc * 2.6 + warp * 3.0) - 0.5) * 2.0;
    let fine = fbm2(vec2f(arc * 9.0, along * 1.1));
    col = mix(vec3f(0.36, 0.34, 0.29), vec3f(0.08, 0.08, 0.07), smoothstep(0.45, 0.08, rid));
    col = mix(col, vec3f(0.52, 0.50, 0.44), smoothstep(0.65, 1.0, rid) * 0.6);
    col *= 0.66 + 0.6 * fine;
    col *= 1.0 - 0.4 * smoothstep(0.8, 0.95, valueNoise2(vec2f(arc * 3.0 + seed * 11.0, along * 2.2)));
  }
  let moss = smoothstep(5.0, 0.0, along) * 0.65 + smoothstep(0.52, 0.72, fbm2(vec2f(arc * 0.9 + seed * 5.0, along * 0.2))) * 0.6;
  return mix(col, vec3f(0.15, 0.31, 0.10) * (0.6 + 0.7 * fbm2(vec2f(arc * 7.0, along * 1.8))), clamp(moss, 0.0, 0.8));
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let col = bark(in.data.x, in.data.y, in.data.z, in.data.w);
  return finish(srgbToLinear(col) * (0.12 + 1.35 * lightOf(in.n, in.light.xy)), in.world, in.light.xy);
}
`;

const TRUNK = /* wgsl */ `
${COMMON}
${PLANT}
@vertex
fn vs(v: VertexIn) -> VOut {
  let p = plantAt(v.instanceIndex + u32(material.first));
  if (p.trunk <= 0.0) { return emptyOut(); }
  let s = v.position.y + 0.5;
  let ang = atan2(v.position.z, v.position.x);
  let radial = vec3f(cos(ang), 0.0, sin(ang));
  let along = s * p.top;
  var prof = 1.0;
  if (p.palm > 0.5) {
    prof = 1.0 - 0.3 * s + 0.7 * exp(-along / 0.9);
  } else {
    // 밑동은 판자처럼 뻗은 뿌리로 퍼진다
    prof = 1.0 - 0.5 * s + (0.25 + 1.3 * pow(0.5 + 0.5 * sin(ang * 5.0 + p.seed * 40.0), 2.0)) * exp(-along / 1.5);
  }
  let world = trunkLine(p, s) + radial * p.trunk * prof;
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(0.0);
  out.n = radial + vec3f(0.0, 0.15, 0.0);
  out.data = vec4f(p.palm, along, ang * p.trunk + 9.0, p.seed);
  // 머리 바로 밑은 제 머리 그늘에 든다
  out.light = vec4f(mix(0.75, 0.2, smoothstep(0.6, 0.95, s) * (1.0 - p.palm)), 0.75, 0.0, 0.0);
  return out;
}
${BARK}`;

const BRANCH = /* wgsl */ `
${COMMON}
${PLANT}
@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  let p = plantAt(i / BRANCHES + u32(material.first));
  let k = f32(i % BRANCHES);
  let r = rn(i, 21u);
  let u = v.position.y + 0.5;
  let turn = k * 2.39996 + p.seed * 6.28;
  let s0 = 0.62 + 0.34 * r.x;
  let a = trunkLine(p, s0);
  let reach = p.r * (0.55 + 0.4 * r.y);
  let c = p.base + vec3f(p.lean.x + cos(turn) * reach, p.top + p.ry * (0.1 + 0.6 * r.z), p.lean.y + sin(turn) * reach);
  // 먼저 위로 솟았다가 옆으로 퍼진다
  let b = mix(a, c, 0.45) + vec3f(0.0, p.ry * 0.25, 0.0) - vec3f(cos(turn), 0.0, sin(turn)) * reach * 0.12;
  let kink = vec3f(sin(u * 9.0 + r.x * 20.0), cos(u * 7.0 + r.y * 20.0), sin(u * 8.0 + r.z * 20.0)) * 0.22 * u;
  let centre = a * (1.0 - u) * (1.0 - u) + b * 2.0 * u * (1.0 - u) + c * u * u + kink;
  let tangent = normalize((b - a) * (1.0 - u) + (c - b) * u + vec3f(1e-4));
  let side = normalize(cross(tangent, vec3f(0.31, 0.2, 0.93)));
  let ang = atan2(v.position.z, v.position.x);
  let n = side * cos(ang) + cross(tangent, side) * sin(ang);
  let thick = p.trunk * 0.44 * (1.0 - 0.82 * u);
  let world = centre + n * thick;
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(0.0);
  out.n = n;
  out.data = vec4f(0.0, u * reach + 8.0, ang * p.trunk * 0.4 + 9.0, r.x);
  let bare = step(5.0, p.hue);
  out.light = vec4f(mix(0.25, 0.9, bare), mix(0.5, 1.0, bare), 0.0, 0.0);
  return out;
}
${BARK}`;

// ───────────────────────── 야자 잎 ─────────────────────────
const FROND = /* wgsl */ `
${COMMON}
${PLANT}
@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  let k = f32(i % FRONDS);
  let p = plantAt(i / FRONDS);
  let r1 = rn(i, 21u);
  let base = trunkLine(p, 1.0);
  let fk = k / f32(FRONDS);
  let yaw = k * 2.39996 + p.seed * 6.2832;
  let elev = mix(1.35, -0.15, pow(fk, 0.85)) + (r1.x - 0.5) * 0.25;
  let L = p.r * (0.82 + 0.36 * r1.y);
  let droop = 0.38 + 0.28 * r1.z + 0.3 * fk;
  let u = v.position.y + 0.5;
  let a = v.position.x * 2.0;
  let dirH = vec3f(cos(yaw), 0.0, sin(yaw));
  let sway = sin(material.clock * 1.1 + p.seed * 30.0 + k) * 0.05 * material.wind;
  let up = vec3f(0.0, 1.0, 0.0);
  let along = dirH * (cos(elev) * L * u) + up * (sin(elev) * L * u - (droop - sway) * L * u * u);
  let tangent = normalize(dirH * (cos(elev) * L) + up * (sin(elev) * L - 2.0 * (droop - sway) * L * u));
  var side = vec3f(-dirH.z, 0.0, dirH.x);
  let roll = (r1.z - 0.5) * 0.9;
  side = normalize(side * cos(roll) + cross(tangent, side) * sin(roll));
  var nrm = normalize(cross(side, tangent));
  if (nrm.y < 0.0) { nrm = -nrm; }
  let w = L * 0.17 * pow(max(sin(PI * pow(u, 0.6)), 0.0), 0.7);
  // 작은잎이 맥 양쪽으로 처진다
  let world = base + along + side * (a * w) - nrm * (a * a * w * 0.55);
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(u, a);
  out.n = normalize(nrm + side * a * 0.7);
  out.data = vec4f(L, r1.y, 0.0, 0.0);
  out.light = vec4f(mix(1.0, 0.45, fk) * mix(0.55, 1.0, p.sky), mix(0.4, 1.0, p.sky) * mix(1.0, 0.6, fk), 0.0, 0.0);
  return out;
}

@fragment
fn fs(in: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let u = in.uv.x;
  let aa = abs(in.uv.y);
  // 작은잎: 맥에서 비스듬히 앞으로 뻗고, 가장자리로 갈수록 서로 갈라진다
  let count = 9.0 + in.data.x * 6.0;
  let tt = fract(u * count - aa * 2.0);
  let finger = 1.0 - abs(tt - 0.5) * 2.0;
  if (finger < smoothstep(0.25, 1.0, aa) * 0.75 || u < 0.01) { discard; }
  let rib = smoothstep(0.07, 0.02, aa);
  var light = lightOf(in.n, in.light.xy) * (0.62 + 0.5 * finger);
  // 뒤에서 빛이 비치면 잎이 환하게 비친다
  light += 0.12 * in.light.x * (1.0 - aa);
  var col = foliage(4.0 + 0.8 * in.data.y, light);
  col = mix(col, srgbToLinear(vec3f(0.50, 0.56, 0.28)) * light, rib * 0.7);
  return finish(col * material.leaf, in.world, in.light.xy);
}
`;

// ───────────────────────── 머리 안쪽 덩이 ─────────────────────────
const CORE_SHADER = /* wgsl */ `
${COMMON}
${PLANT}
@vertex
fn vs(v: VertexIn) -> VOut {
  let p = plantAt(v.instanceIndex + u32(material.first));
  if (p.hue >= 5.0) { return emptyOut(); }
  let d = normalize(v.position);
  let turn = atan2(d.z, d.x);
  let bump = 1.0 + 0.13 * sin(turn * 3.0 + p.seed * 40.0) * sin(d.y * 5.0 + p.seed * 17.0);
  let world = trunkLine(p, 1.0) + d * vec3f(p.r, p.ry * material.tall, p.r) * CORE * bump;
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(0.0);
  out.n = d / vec3f(p.r, p.ry, p.r);
  out.data = vec4f(p.hue, 0.0, 0.0, 0.0);
  out.light = vec4f(0.35, p.sky * 0.5, 0.0, 0.0);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  if (in.world.y < 0.0) { discard; }
  // 잎 틈으로 보이는 그늘진 속 잎
  let speck = valueNoise2(in.world.xy * 3.1 + in.world.z) * valueNoise2(in.world.xy * vec2f(7.3, 6.1) - in.world.z);
  let light = lightOf(in.n, in.light.xy) * (0.25 + 1.5 * speck);
  return finish(foliage(floor(in.data.x) + 0.4, light) * material.leaf, in.world, in.light.xy);
}
`;

// ───────────────────────── 잎 카드 ─────────────────────────
const LEAF_SHADER = /* wgsl */ `
${COMMON}
@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex * u32(material.stride);
  let c0 = cardsBuffer[i * 3u];
  let c1 = cardsBuffer[i * 3u + 1u];
  let c2 = cardsBuffer[i * 3u + 2u];
  let pos = vec3f(c0.x, c0.y * material.tall, c0.z);
  let r = rn(i, 31u);
  let toCam = normalize(frame.cameraPosition - pos);
  let grass = c1.w > 4.5;
  // 카드는 머리의 바깥쪽과 보는 쪽 사이를 향하고 제각각 기운다
  var nrm = normalize(toCam * 0.75 + c1.xyz * 0.55 + (r * 2.0 - 1.0) * 0.75);
  if (grass) { nrm = normalize(vec3f(toCam.x + r.x - 0.5, 0.0, toCam.z)); }
  let right0 = normalize(cross(vec3f(0.0, 1.0, 0.0), nrm));
  let up0 = cross(nrm, right0);
  // 잎 끝은 바깥 아래로 늘어진다. 잔가지는 위로, 풀은 곧게 선다
  var roll = PI + (c2.w - 0.5) * 3.6;
  if (c1.w > 3.5) { roll = (c2.w - 0.5) * 2.2; }
  if (grass) { roll = 0.0; }
  let ax = right0 * cos(roll) + up0 * sin(roll);
  let ay = up0 * cos(roll) - right0 * sin(roll);
  let corner = v.position.xy;
  let size = c0.w * mix(1.0, 1.25, step(1.5, material.stride));
  let sway = sin(material.clock * 1.25 + pos.x * 0.3 + pos.y * 0.2 + r.x * 6.0) * 0.07 * material.wind * size;
  let world = pos + (ax * corner.x + ay * corner.y) * size + vec3f(sway, 0.0, sway * 0.5) * (corner.y + 0.5);
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = corner * 2.0;
  out.n = normalize(c1.xyz + nrm * 0.45);
  out.data = vec4f(c1.w, r.z, c2.x, r.y);
  out.light = vec4f(c2.y, c2.z, 0.0, 0.0);
  return out;
}

fn ellipse(q: vec2f, h: vec2f) -> f32 {
  let e = q / h;
  return dot(e, e);
}

// 잎 모양 여섯 가지. 겹치는 작은잎을 하나씩 돌지 않고, 자리를 접어 가장 가까운 한 장만 본다. (안이면 1, 잎맥, 가장자리 0~1)
fn leafShape(p: vec2f, kind: i32, seed: f32) -> vec3f {
  let ax = abs(p.x);
  if (kind == 0) {
    // 겹잎: 가운데 줄기 양쪽에 작은잎이 짝지어 붙는다
    let pitch = 0.3;
    let id = floor((p.y - ax * 0.7 + 1.0) / pitch);
    let yc = -1.0 + (id + 0.5) * pitch;
    let q = vec2f(ax, p.y - yc);
    let dir = vec2f(0.819, 0.573);
    let len = 0.95 * sqrt(max(1.0 - yc * yc, 0.0)) * (0.8 + 0.2 * seed);
    let e = ellipse(vec2f(dot(q, dir) - len * 0.5, dot(q, vec2f(-dir.y, dir.x))), vec2f(max(len * 0.5, 0.01), 0.125));
    let stem = step(ax, 0.03) * step(abs(p.y), 0.95);
    return vec3f(max(step(e, 1.0) * step(abs(yc), 0.9), stem), max(stem, smoothstep(0.045, 0.0, abs(dot(q, vec2f(-dir.y, dir.x))))), min(e, 1.0));
  }
  if (kind == 1) {
    // 가지 끝에 모여 난 넓은 잎
    let n = 6.0 + floor(seed * 3.0);
    let a = atan2(p.y, p.x) + seed * 6.0;
    let sector = round(a * n / (2.0 * PI));
    let da = a - sector * 2.0 * PI / n;
    let len = 0.72 + 0.28 * fract(sector * 0.618 + seed * 7.0);
    let q = length(p) * vec2f(cos(da), sin(da));
    let e = ellipse(q - vec2f(len * 0.54, 0.0), vec2f(len * 0.46, 0.2));
    return vec3f(step(e, 1.0), smoothstep(0.045, 0.0, abs(q.y)), min(e, 1.0));
  }
  if (kind == 2) {
    // 자잘한 잎이 흩어진 가지 끝
    let g = p * 3.2 + seed * 13.0;
    let id = floor(g);
    let h = vec3f(sinHash2(id + 1.3), sinHash2(id + 7.7), sinHash2(id + 21.1));
    let q0 = fract(g) - 0.5 - (h.xy - 0.5) * 0.25;
    let t = h.z * 6.28;
    let q = vec2f(q0.x * cos(t) + q0.y * sin(t), q0.y * cos(t) - q0.x * sin(t));
    let e = ellipse(q, vec2f(0.48, 0.25));
    return vec3f(step(e, 1.0) * step(length(p) + (h.x - 0.5) * 0.35, 0.92), smoothstep(0.07, 0.0, abs(q.y)), min(e, 1.0));
  }
  if (kind == 3) {
    // 크게 갈라진 넓은 잎 한 장
    let w = 0.52 * pow(max(1.0 - p.y * p.y, 0.0), 0.6);
    let cut = step(fract((p.y - ax * 0.9) * 3.4 + seed), 0.16) * step(0.14 + 0.2 * seed, ax);
    let vein = max(smoothstep(0.04, 0.0, ax), 0.5 * smoothstep(0.1, 0.0, abs(fract((p.y - ax * 0.9) * 6.8 + seed * 2.0) - 0.5)));
    return vec3f(step(ax, w) * (1.0 - cut), vein, clamp(ax / max(w, 0.01), 0.0, 1.0));
  }
  if (kind == 4) {
    // 잎 없는 잔가지
    let pitch = 0.42;
    let s = p.y - ax * 1.1 + sin(p.x * 6.0 + seed * 9.0) * 0.06 + 1.0;
    let f = abs(fract(s / pitch) - 0.5) * pitch;
    let s2 = p.y + ax * 0.55 + sin(p.y * 7.0 + seed * 5.0) * 0.05 + 1.0;
    let f2 = abs(fract(s2 / 0.31) - 0.5) * 0.31;
    let edge = step(length(p), 0.95);
    let line = max(step(ax, 0.028), max(step(f, 0.021), step(f2, 0.012) * step(0.3, ax)));
    return vec3f(line * edge, 0.0, 0.0);
  }
  // 풀: 휘며 가늘어지는 날
  let y = p.y * 0.5 + 0.5;
  let gx = (p.x - (seed - 0.5) * y * y * 0.9) * 5.0;
  let id = floor(gx);
  let tall = 0.45 + 0.55 * sinHash2(vec2f(id, seed * 40.0));
  return vec3f(step(abs(fract(gx) - 0.5), 0.42 * (1.0 - y / tall)) * step(y, tall) * step(abs(p.x), 0.95), 0.0, 0.0);
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let s = leafShape(in.uv, i32(in.data.x + 0.5), in.data.y);
  if (VIEW_CARD) { return vec4f(outputFromLinear(foliage(in.data.z, 0.25 + 0.7 * in.data.w)), 1.0); }
  if (s.x < 0.5) { discard; }
  // 잎마다 조금씩 다른 각도로 빛을 받는다. 가장자리는 말려 어둡고, 끝 쪽이 밝다
  var light = lightOf(in.n, in.light.xy) * (0.78 + 0.4 * in.data.w);
  light *= 1.0 - 0.3 * s.z * s.z + 0.12 * in.uv.y * -1.0;
  var col = foliage(in.data.z, light);
  col *= 1.0 + 0.35 * s.y;
  return finish(col * material.leaf, in.world, in.light.xy);
}
`;

// ───────────────────────── 덩굴 ─────────────────────────
const VINE = /* wgsl */ `
${COMMON}
@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  let a = vinesBuffer[i * 2u];
  let b = vinesBuffer[i * 2u + 1u];
  if (rn(i, 82u).z > material.vines) { return emptyOut(); }
  let u = v.position.y + 0.5;
  let len = a.w * material.tall;
  let sway = sin(material.clock * 0.8 + b.y * 20.0 + u * 2.0) * 0.14 * material.wind * u + sin(u * 4.0 + b.y * 30.0) * 0.12 * u;
  let world = vec3f(a.x + sway + v.position.x * b.x * (1.0 - 0.5 * u), a.y * material.tall - u * len, a.z);
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(v.position.x * 2.0, u * len);
  out.n = vec3f(-0.35, 0.45, 0.8);
  out.data = vec4f(b.y, u, b.w, 0.0);
  out.light = vec4f(max(b.z, b.w * 0.8), 0.45 + 0.5 * b.w, 0.0, 0.0);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // 줄기 한 줄에 작은 잎이 어긋나게 달린다
  let cell = in.uv.y * 3.6 + in.data.x * 10.0;
  let id = floor(cell);
  let sd = select(-1.0, 1.0, fract(id * 0.5) > 0.25);
  let h = sinHash2(vec2f(id, in.data.x * 91.0));
  let lp = vec2f((in.uv.x - sd * 0.42) * 1.9, (fract(cell) - 0.5 + in.uv.x * sd * 0.3) * 2.1);
  let stem = step(abs(in.uv.x), 0.09);
  if (length(lp) > 0.7 + 0.4 * h && stem < 0.5) { discard; }
  var light = lightOf(in.n, in.light.xy) * (0.55 + 0.75 * h);
  let hue = select(0.0, 4.0, in.data.z > 0.5);
  return finish(foliage(hue + h * 0.9, light) * mix(1.0, 0.6, stem) * material.leaf, in.world, in.light.xy);
}
`;

// ───────────────────────── 하늘 ─────────────────────────
const SKY = /* wgsl */ `
${COMMON}

// 카메라를 따라다니는 둥근 지붕. 어느 쪽으로 돌려도 가장자리가 없다 (물 높이에서 끊어 물 밑 비침과 맞닿는다)
@vertex
fn vs(v: VertexIn) -> VOut {
  let world = vec3f(frame.cameraPosition.x, 0.0, frame.cameraPosition.z) + v.position;
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  if (in.world.y < 0.0) { discard; }
  let d = in.world - vec3f(frame.cameraPosition.x, 0.0, frame.cameraPosition.z);
  // 방향을 260m 앞에 펼친 자리로 바꾼다
  let x = atan2(d.x, -d.z) * 260.0 - 4.0;
  let y = d.y / max(length(d.xz), 1.0) * 260.0;
  // 높이 (260m 앞에서 잰 미터): 위는 옅은 회청색, 수평선 쪽은 더 희다
  let ang = y / 250.0;
  var col = mix(vec3f(0.82, 0.86, 0.88), vec3f(0.58, 0.65, 0.73), smoothstep(0.0, 0.65, ang));
  col += (fbm2(vec2f(x, y) * 0.012) - 0.45) * 0.05;
  // 왼쪽 멀리 안개 낀 푸른 숲
  let farTop = 15.0 + 12.0 * (fbm2(vec2f(x * 0.025, 2.0)) - 0.4) + 3.0 * valueNoise2(vec2f(x * 0.25, 5.0));
  if (y < farTop && x < 30.0) {
    let far = mix(vec3f(0.64, 0.73, 0.75), vec3f(0.48, 0.59, 0.62), smoothstep(0.0, farTop, y));
    col = mix(col, far, clamp(0.9 * material.haze, 0.0, 1.0));
  }
  var c = srgbToLinear(col);
  if (material.mirror > 0.5) { c = mix(c, srgbToLinear(vec3f(0.10, 0.18, 0.17)), 0.10) * 0.94; }
  return vec4f(outputFromLinear(c), 1.0);
}
`;

// ───────────────────────── 물 ─────────────────────────
const WATER = /* wgsl */ `
${COMMON}

@vertex
fn vs(v: VertexIn) -> VOut {
  let world = (modelMatrix(v) * vec4f(v.position, 1.0)).xyz;
  var out = emptyOut();
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  out.world = world;
  out.uv = vec2f(0.0);
  out.n = vec3f(0.0, 1.0, 0.0);
  out.data = vec4f(0.0);
  return out;
}

// 가로로 긴 사인 물결 다섯 겹의 기울기 (x, z). 파장이 픽셀보다 촘촘한 겹은 foot(픽셀 발자국, 월드)로 줄인다
fn rippleSlope(q: vec2f, foot: f32) -> vec2f {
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
fn fs(in: VOut) -> @location(0) vec4f {
  let p = in.world;
  let v = normalize(p - frame.cameraPosition);
  let dist = length(p - frame.cameraPosition);
  let near = smoothstep(45.0, 3.0, dist);
  let gs = rippleSlope(p.xz, length(fwidth(p.xz))) * (0.15 + 0.85 * near) * material.ripple;
  let c = clamp(-v.y + gs.y * 6.0, 0.0, 1.0);
  // 비스듬히 볼수록 비침이 많다 (물 판이 덜 덮는다)
  var alpha = mix(0.3, 0.04, pow(1.0 - c, 2.0));
  alpha = clamp(1.0 - (1.0 - alpha) * material.reflection, 0.0, 1.0);
  var color = srgbToLinear(vec3f(0.04, 0.10, 0.09));
  let glint = smoothstep(0.05, 0.1, gs.y) * near;
  color = mix(color, srgbToLinear(vec3f(0.80, 0.88, 0.92)), glint * 0.4);
  alpha = max(alpha, glint * 0.3);
  return vec4f(outputFromLinear(color), alpha);
}
`;

// ───────────────────────── 단색 면 (풀밭 띠, 사람) ─────────────────────────
const SOLID = /* wgsl */ `
${COMMON}

@vertex
fn vs(v: VertexIn) -> VOut {
  let world = (modelMatrix(v) * vec4f(v.position, 1.0)).xyz;
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  out.n = normalize(normalMatrix(v) * vertexNormal(v));
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let light = lightOf(in.n, vec2f(0.8, 0.9));
  if (material.layer < 0.5) {
    let tuft = valueNoise2(in.world.xz * vec2f(3.0, 6.0));
    var col = foliage(4.0 + 0.7 * tuft, light * 0.75);
    col = mix(col, srgbToLinear(vec3f(0.17, 0.20, 0.11)), 0.7 * smoothstep(0.6, 0.1, in.n.y));
    return finish(col * material.leaf, in.world, in.light.xy);
  }
  return finish(srgbToLinear(material.solid) * (0.7 + 0.9 * light), in.world, in.light.xy);
}
`;

/** 기술 페이지의 단계 보기 (`stages.ts`): 고른 밝기, 자르지 않은 카드, 해와 하늘이 보이는 몫 */
const VIEWS = ['VIEW_FLAT', 'VIEW_CARD', 'VIEW_SUN', 'VIEW_SKY'];

const type = (name: string, shader: string, vertex: MaterialType['vertex'], state: MaterialType['state'], buffers?: MaterialType['buffers']): MaterialType => ({ name, params: PARAMS, vertex, shader, state, buffers, defines: VIEWS });

const OPAQUE = { cull: 'none', castShadow: false } as const;
const CUTOUT = { bucket: 'cutout', cull: 'none', castShadow: false } as const;

export const TRUNK_MATERIAL = type('rainforest.trunk', TRUNK, ['position'], OPAQUE, ['plants']);
export const BRANCH_MATERIAL = type('rainforest.branch', BRANCH, ['position'], OPAQUE, ['plants']);
export const FROND_MATERIAL = type('rainforest.frond', FROND, ['position'], CUTOUT, ['plants']);
export const CORE_MATERIAL = type('rainforest.core', CORE_SHADER, ['position'], OPAQUE, ['plants']);
export const LEAF_MATERIAL = type('rainforest.leaf', LEAF_SHADER, ['position'], CUTOUT, ['cards']);
export const VINE_MATERIAL = type('rainforest.vine', VINE, ['position'], CUTOUT, ['vines']);
export const SKY_MATERIAL = type('rainforest.sky', SKY, ['position'], OPAQUE);
export const WATER_MATERIAL = type('rainforest.water', WATER, ['position'], { bucket: 'transparent', blend: 'alpha', depthWrite: false, cull: 'none', castShadow: false });
export const SOLID_MATERIAL = type('rainforest.solid', SOLID, ['position', 'normal'], OPAQUE);

export const FOREST_MATERIALS: readonly MaterialType[] = [TRUNK_MATERIAL, BRANCH_MATERIAL, FROND_MATERIAL, CORE_MATERIAL, LEAF_MATERIAL, VINE_MATERIAL, SKY_MATERIAL, WATER_MATERIAL, SOLID_MATERIAL];
