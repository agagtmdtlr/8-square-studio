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
  /** 한 재질이 나눠 그리는 것: 땅은 0 = 숲 앞, 1 = 물로 뻗은 땅. 비는 0 = 빗줄기, 1 = 튀는 물방울 */
  { name: 'layer', type: 'f32', default: 0 },
  /** 1이면 같은 숲을 물 건너 먼 자리(`FAR_AT`)에 한 번 더 그린다 */
  { name: 'far', type: 'f32', default: 0 },
  { name: 'vines', type: 'f32', default: 1 },
  /** 날씨: 비의 양, 물에 퍼지는 물결의 세기, 물안개의 짙기와 흐르는 빠르기 */
  { name: 'rain', type: 'f32', default: 1 },
  { name: 'rings', type: 'f32', default: 1 },
  { name: 'mist', type: 'f32', default: 1 },
  { name: 'mistSpeed', type: 'f32', default: 1 },
  { name: 'leaf', type: 'vec3f', default: [1, 1, 1] },
  { name: 'solid', type: 'vec3f', default: [0.04, 0.06, 0.07] },
];

/** 사람이 앉은 자리 (풀밭 띠 왼쪽 끝). 앉은키 1.2m */
export const PERSON_AT = [-36.6, 0.33, -44.6] as const;
/** 사람이 받쳐 든 큰 잎의 가운데와 반지름. 이 아래로는 비가 떨어지지 않는다 */
export const CANOPY_AT = [PERSON_AT[0] + 0.1, PERSON_AT[1] + 1.5, PERSON_AT[2] + 0.1] as const;
export const CANOPY_RADIUS = 1.05;

/**
 * 뒤쪽 우림을 옮겨 놓는 거리. 앞 숲의 배치를 그대로 쓰되 크게 옆으로 밀어, 처음 구도에서는 앞 숲의 오른쪽 부분이 보인다.
 * 왼쪽 끝은 물로 낮아지고 오른쪽 끝은 앞 숲 뒤에 가린다
 */
export const FAR_AT = [-219, 0, -100] as const;

/** 야자 한 그루의 잎 수 */
export const FRONDS = 17;

const COMMON = /* wgsl */ `
#import color, noise, hash

const PI = 3.14159265;
const FRONDS = ${FRONDS}u;
const CORE = ${CORE};
const SUN = vec3f(${SUN.join(', ')});
const CANOPY = vec3f(${CANOPY_AT.join(', ')});
const CANOPY_R = ${CANOPY_RADIUS};
const FAR_AT = vec3f(${FAR_AT.join(', ')});
const SEAT = vec2f(${PERSON_AT[0]}, ${PERSON_AT[2]});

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
  var p = w + FAR_AT * material.far;
  if (material.mirror > 0.5) {
    let wob = sin(w.y * 1.3 + material.clock * 1.3 + w.x * 0.11) * 0.16 + sin(w.y * 3.7 - material.clock * 2.1) * 0.05;
    // 물가에서는 흔들리지 않고 높이 비칠수록 크게 흔들린다. 그래야 땅과 비친 땅이 물 높이에서 벌어지지 않는다
    p.x += wob * material.ripple * smoothstep(0.1, 5.0, w.y);
    p.y = -w.y;
  }
  return p;
}

// 숲의 좌표에서 본 카메라 자리 (먼 숲은 옮겨 그리므로 그만큼 되민다)
fn eyeAt() -> vec3f { return frame.cameraPosition - FAR_AT * material.far; }

// 이 자리에서 픽셀 하나의 크기 (미터, 세로 800픽셀 기준). 확대하면 작아진다
fn pixelAt(w: vec3f) -> f32 {
  let m = frame.viewProjection;
  return distance(w, eyeAt()) / (400.0 * length(vec3f(m[0].y, m[1].y, m[2].y)));
}

fn clipOf(w: vec3f) -> vec4f {
  return frame.viewProjection * vec4f(finishWorld(w), 1.0);
}

// 빛: 하늘빛(위를 볼수록)과 해. light.x = 해가 보이는 몫, light.y = 하늘이 보이는 몫
fn lightOf(n: vec3f, light: vec2f) -> f32 {
  if (VIEW_FLAT) { return 0.6; }
  let nn = normalize(n);
  let sun = clamp(dot(nn, normalize(SUN)) * 0.75 + 0.25, 0.0, 1.0);
  let sky = (0.45 + 0.55 * clamp(nn.y * 0.5 + 0.5, 0.0, 1.0)) * (0.28 + 0.72 * light.y);
  return 0.42 * sky + 1.1 * sun * light.x;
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
  // 물 밑으로 늘어진 부분은 그리지 않는다 (뒤집으면 물 위로 솟는다)
  if (world.y < 0.0) { discard; }
  if (VIEW_SUN) { return vec4f(outputFromLinear(vec3f(light.x)), 1.0); }
  if (VIEW_SKY) { return vec4f(outputFromLinear(vec3f(light.y)), 1.0); }
  var c = color;
  let depth = clamp((-44.0 - world.z) / 20.0, 0.0, 1.0);
  let low = exp(-max(world.y, 0.0) / 9.0);
  c = mix(c, srgbToLinear(vec3f(0.60, 0.69, 0.70)), clamp((0.015 + 0.04 * material.mist + 0.10 * depth * (0.45 + 0.55 * low)) * material.haze, 0.0, 1.0));
  // 물 건너 먼 숲은 공기를 두껍게 지나 옅고, 물가로 갈수록 안개에 잠긴다
  c = mix(c, srgbToLinear(vec3f(0.58, 0.68, 0.70)), clamp(material.far * (0.34 + 0.34 * low) * material.haze, 0.0, 1.0));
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

/** 잎 뭉치 버퍼 읽기 (`objects/plants.ts`의 `LOBE_FLOATS`와 같은 차례) */
const LOBE = /* wgsl */ `
struct Lobe {
  centre: vec3f,
  r: f32,
  ry: f32,
  hue: f32,
  sky: f32,
  plant: u32,
  seed: f32,
  start: f32,
  branch: f32,
}

fn lobeAt(i: u32) -> Lobe {
  let a = lobesBuffer[i * 3u];
  let b = lobesBuffer[i * 3u + 1u];
  let c = lobesBuffer[i * 3u + 2u];
  var l: Lobe;
  l.centre = vec3f(a.x, a.y * material.tall, a.z);
  l.r = a.w;
  l.ry = b.x;
  l.hue = b.y;
  l.sky = b.z;
  l.plant = u32(b.w);
  l.seed = c.x;
  l.start = c.y;
  l.branch = c.z;
  return l;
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
${LOBE}
@vertex
fn vs(v: VertexIn) -> VOut {
  let l = lobeAt(v.instanceIndex);
  if (l.branch < 0.5) { return emptyOut(); }
  let p = plantAt(l.plant);
  let r = rn(v.instanceIndex, 21u);
  let u = v.position.y + 0.5;
  let a = trunkLine(p, l.start);
  let c = l.centre;
  // 먼저 위로 솟았다가 잎 뭉치 쪽으로 휜다
  let b = mix(a, c, 0.4) + vec3f(0.0, p.ry * 0.22, 0.0);
  let kink = vec3f(sin(u * 9.0 + r.x * 20.0), cos(u * 7.0 + r.y * 20.0), sin(u * 8.0 + r.z * 20.0)) * 0.03 * p.r * u * (1.0 - u);
  let centre = a * (1.0 - u) * (1.0 - u) + b * 2.0 * u * (1.0 - u) + c * u * u + kink;
  let tangent = normalize((b - a) * (1.0 - u) + (c - b) * u + vec3f(1e-4));
  let side = normalize(cross(tangent, vec3f(0.31, 0.2, 0.93)));
  let ang = atan2(v.position.z, v.position.x);
  let n = side * cos(ang) + cross(tangent, side) * sin(ang);
  let thick = p.trunk * 0.5 * (1.0 - 0.8 * u);
  let world = centre + n * thick;
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  out.n = n;
  out.data = vec4f(0.0, u * p.r + 8.0, ang * p.trunk * 0.4 + 9.0, r.x);
  let bare = step(5.0, p.hue);
  out.light = vec4f(mix(0.35, 0.9, bare), mix(0.6, 1.0, bare), 0.0, 0.0);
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
${LOBE}
@vertex
fn vs(v: VertexIn) -> VOut {
  let l = lobeAt(v.instanceIndex);
  if (l.hue >= 5.0) { return emptyOut(); }
  let d = normalize(v.position);
  let turn = atan2(d.z, d.x);
  let bump = 1.0 + 0.13 * sin(turn * 3.0 + l.seed * 40.0) * sin(d.y * 5.0 + l.seed * 17.0);
  let world = l.centre + d * vec3f(l.r, l.ry * material.tall, l.r) * CORE * bump;
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  out.n = d / vec3f(l.r, l.ry, l.r);
  out.data = vec4f(l.hue, l.seed, 0.0, 0.0);
  out.light = vec4f(0.3, l.sky * 0.6, 0.0, 0.0);
  return out;
}

// 그늘진 속 잎 한 겹: 칸마다 제각각 기운 잎 하나. (안이면 밝기, 밖이면 0)
fn innerLeaf(q: vec2f) -> f32 {
  let id = floor(q);
  let t = sinHash2(id + 3.7) * 6.28;
  let o = fract(q) - 0.5;
  let e = vec2f(o.x * cos(t) + o.y * sin(t), o.y * cos(t) - o.x * sin(t)) / vec2f(0.62, 0.3);
  return step(dot(e, e), 1.0) * (0.45 + 0.75 * sinHash2(id + 19.1)) * (1.0 - 0.45 * abs(e.y));
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // 잎 틈으로 보이는 그늘진 속 잎 세 겹
  let q = vec2f(in.world.x + in.world.z * 0.7, in.world.y) * 2.3;
  let speck = max(innerLeaf(q), max(0.72 * innerLeaf(q * 1.13 + 7.4), 0.45 * innerLeaf(q * 0.91 + 3.1)));
  let light = lightOf(in.n, in.light.xy) * (0.3 + 1.1 * speck);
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
  let toCam = normalize(eyeAt() - pos);
  // 카드는 머리의 바깥쪽과 보는 쪽 사이를 향하고 제각각 기운다
  let nrm = normalize(toCam * 0.75 + c1.xyz * 0.55 + (r * 2.0 - 1.0) * 0.75);
  let right0 = normalize(cross(vec3f(0.0, 1.0, 0.0), nrm));
  let up0 = cross(nrm, right0);
  // 잎 끝은 바깥 아래로 늘어진다. 잔가지는 위로 선다
  var roll = PI + (c2.w - 0.5) * 3.6;
  if (c1.w > 3.5) { roll = (c2.w - 0.5) * 2.2; }
  let ax = right0 * cos(roll) + up0 * sin(roll);
  let ay = up0 * cos(roll) - right0 * sin(roll);
  let corner = v.position.xy;
  let size = c0.w * (1.0 + 0.25 * min(material.stride - 1.0, 3.0));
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

// 겹친 잎 한 장 한 장의 밝기 차이 (leafShape가 채운다)
var<private> leafTone: f32 = 1.0;

// 잎 모양 다섯 가지. 겹치는 작은잎을 하나씩 돌지 않고, 자리를 접어 가장 가까운 한 장만 본다. (안이면 1, 잎맥, 가장자리 0~1)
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
    leafTone = 0.8 + 0.35 * fract(id * 0.618 + step(0.0, p.x) * 0.5);
    let stem = step(ax, 0.03) * step(abs(p.y), 0.95);
    return vec3f(max(step(e, 1.0) * step(abs(yc), 0.9), stem), max(stem, smoothstep(0.045, 0.0, abs(dot(q, vec2f(-dir.y, dir.x))))), min(e, 1.0));
  }
  if (kind == 1) {
    // 가지 끝에 모여 난 넓은 잎
    let n = 6.0 + floor(seed * 3.0);
    let a = atan2(p.y, p.x) + seed * 6.0;
    // 안쪽에 어긋나게 난 짧은 잎이 먼저 가리고, 그 밖으로 긴 잎이 보인다
    let inner = round(a * n / (2.0 * PI) - 0.5) + 0.5;
    let di = a - inner * 2.0 * PI / n;
    let qi = length(p) * vec2f(cos(di), sin(di));
    let ei = ellipse(qi - vec2f(0.3, 0.0), vec2f(0.3, 0.15));
    if (ei < 1.0) { leafTone = 1.22; return vec3f(1.0, smoothstep(0.04, 0.0, abs(qi.y)), ei); }
    let sector = round(a * n / (2.0 * PI));
    let da = a - sector * 2.0 * PI / n;
    let len = 0.72 + 0.28 * fract(sector * 0.618 + seed * 7.0);
    let q = length(p) * vec2f(cos(da), sin(da));
    let e = ellipse(q - vec2f(len * 0.54, 0.0), vec2f(len * 0.46, 0.17));
    leafTone = 0.7 + 0.45 * fract(sector * 0.37 + seed * 3.0);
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
    let e = ellipse(q, vec2f(0.5, 0.27));
    leafTone = 0.68 + 0.6 * h.z;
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
  return vec3f(0.0);
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let s = leafShape(in.uv, i32(in.data.x + 0.5), in.data.y);
  if (VIEW_CARD) { return vec4f(outputFromLinear(foliage(in.data.z, 0.25 + 0.7 * in.data.w)), 1.0); }
  if (s.x < 0.5) { discard; }
  // 잎마다 조금씩 다른 각도로 빛을 받는다. 가장자리는 말려 어둡고, 끝 쪽이 밝다
  var light = lightOf(in.n, in.light.xy) * (0.78 + 0.4 * in.data.w) * leafTone;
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
  // 비를 품은 구름의 결
  col -= smoothstep(0.42, 0.75, fbm2(vec2f(x * 0.006 - material.clock * 0.004, y * 0.016))) * 0.07 * material.rain * smoothstep(0.95, 0.3, ang);
  // 왼쪽 멀리 겹겹이 선 산. 먼 것부터 덮고, 골짜기마다 안개가 고인다
  if (x < 30.0) {
    for (var k = 0; k < 3; k++) {
      let fk = f32(k);
      let sx = x + fk * 137.0;
      let trees = (valueNoise2(vec2f(sx * (0.7 + 0.5 * fk), fk)) + 0.6 * valueNoise2(vec2f(sx * (1.9 + fk), fk + 4.0))) * (0.5 + 0.55 * fk);
      let top = 29.0 - 10.5 * fk + (34.0 - 9.0 * fk) * (fbm2(vec2f(sx * (0.012 + 0.007 * fk), 2.0 + fk * 5.0)) - 0.45) + trees;
      let cover = smoothstep(top + 0.35, top - 0.35, y);
      if (cover <= 0.0) { continue; }
      // 능선에서 흘러내리는 골: 접힌 noise의 마루가 밝고 골이 어둡다
      let slope = vec2f(sx * 0.055 + (top - y) * 0.035, (top - y) * 0.03 + fk * 9.0);
      let fold = abs(fbm2(slope) - 0.46) * 4.0;
      let canopy = valueNoise2(vec2f(sx, y * 1.5) * (0.6 + 0.45 * fk));
      var hill = mix(vec3f(0.62, 0.71, 0.745), vec3f(0.27, 0.385, 0.375), fk * 0.5);
      hill *= 1.0 + (0.05 + 0.13 * fk) * (fold - 0.55) + (0.03 + 0.14 * fk) * (canopy - 0.5);
      let pool = smoothstep(top * 0.95, 0.0, y + 7.0 * (fbm2(vec2f(sx * 0.03 - material.clock * 0.012 * material.mistSpeed, y * 0.07 + fk)) - 0.45));
      hill = mix(hill, vec3f(0.74, 0.805, 0.83), pool * (0.85 - 0.16 * fk));
      col = mix(col, hill, cover * clamp(0.97 * material.haze, 0.0, 1.0));
    }
  }
  var c = srgbToLinear(col);
  if (material.mirror > 0.5) { c = mix(c, srgbToLinear(vec3f(0.10, 0.18, 0.17)), 0.10) * 0.94; }
  return vec4f(outputFromLinear(c), 1.0);
}
`;

// ───────────────────────── 물 ─────────────────────────
const MIST_LIB = /* wgsl */ `
const MIST = vec3f(0.56, 0.66, 0.69);

// 옆으로 흐르며 모양이 바뀌는 안개의 짙기 (0~1). 느린 큰 덩이를 빠른 잔 덩이가 흐트러뜨린다
fn mistAt(q: vec2f, seed: f32) -> f32 {
  let t = material.clock * material.mistSpeed;
  let warp = fbm2(q * 0.06 + vec2f(-t * 0.05 + seed, seed * 3.0)) - 0.45;
  let n = fbm2(vec2f(q.x * 0.028 - t * 0.032 + seed * 7.0, q.y * 0.085 + seed) + warp * 0.9);
  return smoothstep(0.34, 0.72, n);
}
`;

const WATER = /* wgsl */ `
${COMMON}
${MIST_LIB}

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

// 빗방울이 만든 둥근 물결의 기울기. 칸(size)마다 제 박자로 한 방울씩 떨어지고, 고리가 퍼지며 잦아든다.
// 고리가 픽셀보다 가늘어지는 먼 곳에서는 foot으로 줄여 없앤다
fn rainRings(q: vec2f, size: f32, foot: f32) -> vec2f {
  let fade = smoothstep(0.2, 0.05, foot / size);
  if (fade <= 0.0 || material.rain <= 0.0) { return vec2f(0.0); }
  let base = floor(q / size);
  var g = vec2f(0.0);
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let id = base + vec2f(f32(i), f32(j));
      let beat = material.clock / (1.5 + 0.9 * sinHash2(id + 3.1)) + sinHash2(id + 11.7);
      let drop = id + floor(beat) * 17.0;
      if (sinHash2(drop + 29.3) > 0.72 * material.rain) { continue; }
      let age = fract(beat);
      let d = q - (id + vec2f(sinHash2(drop + 5.9), sinHash2(drop + 41.3))) * size;
      let dist = max(length(d), 0.001);
      let off = (dist - age * size * 0.95) / size;
      g += d / dist * sin(off * 52.0) * exp(-off * off * 190.0) * (1.0 - age) * (1.0 - age) * smoothstep(0.0, 0.05, age);
    }
  }
  return g * fade;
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
  // 빗방울의 고리: 하늘 쪽으로 기운 면은 밝고, 반대쪽은 어둡다
  let foot = length(fwidth(p.xz));
  let ring = dot(rainRings(p.xz, 1.25, foot) + rainRings(p.xz + 31.7, 2.9, foot), vec2f(-0.45, 0.9)) * material.rings;
  let lit = clamp(abs(ring) * 1.5, 0.0, 0.75);
  color = mix(color, select(srgbToLinear(vec3f(0.05, 0.10, 0.11)), srgbToLinear(vec3f(0.84, 0.91, 0.94)), ring > 0.0), lit);
  alpha = max(alpha, lit * select(0.55, 0.8, ring > 0.0));
  // 물 위에 낮게 깔린 안개
  let low = mistAt(vec2f(p.x, p.z * 2.2), 0.0) * smoothstep(8.0, 34.0, dist) * 0.5 * material.mist;
  color = mix(color, MIST, low);
  alpha = mix(alpha, 1.0, low);
  return vec4f(outputFromLinear(color), alpha);
}
`;

// ───────────────────────── 단색 면 (사람, 잎자루) ─────────────────────────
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
  // 천의 주름과 가장자리에 걸리는 하늘빛
  let weave = 0.86 + 0.3 * valueNoise2(vec2f(in.world.x * 17.0 + in.world.z * 11.0, in.world.y * 9.0));
  let n = normalize(in.n);
  let rim = pow(1.0 - clamp(dot(n, normalize(frame.cameraPosition - in.world)), 0.0, 1.0), 3.0) * clamp(0.5 + 0.5 * n.y, 0.0, 1.0);
  let col = srgbToLinear(material.solid) * (0.35 + 1.25 * light) * weave + vec3f(0.10, 0.13, 0.15) * rim;
  return finish(col, in.world, vec2f(0.8, 0.9));
}
`;

/** 기술 페이지의 단계 보기 (`stages.ts`): 고른 밝기, 자르지 않은 카드, 해와 하늘이 보이는 몫 */
const VIEWS = ['VIEW_FLAT', 'VIEW_CARD', 'VIEW_SUN', 'VIEW_SKY'];

// ───────────────────────── 땅과 풀 ─────────────────────────
const GROUND_LIB = /* wgsl */ `
// 물가 땅의 높이 (q = 월드 x, z). 숲 앞의 둔덕과 물로 뻗은 가는 땅을 이어, 물 높이(0)와 만나는 선이 들쭉날쭉하다
fn groundAt(q: vec2f) -> f32 {
  let n = valueNoise2(q * vec2f(0.55, 1.1));
  let edge = -43.45 + (valueNoise2(vec2f(q.x * 0.4, 3.0)) - 0.5) * 1.3 + (valueNoise2(vec2f(q.x * 1.7, 8.0)) - 0.5) * 0.35;
  let bank = smoothstep(0.0, 1.5, edge - q.y) * smoothstep(-33.5, -28.0, q.x);
  let wide = 1.3 * sqrt(clamp((q.x + 42.0) / 9.0, 0.0, 1.0)) * (0.72 + 0.5 * valueNoise2(vec2f(q.x * 0.75, 9.0)));
  let off = abs(q.y + 44.65 + 0.22 * sin(q.x * 0.8)) / max(wide, 0.01);
  let spit = smoothstep(1.0, 0.15, off);
  let h = -0.1 + max(bank * 0.56, spit * 0.46) + (n - 0.5) * 0.2 * max(bank, spit) + (valueNoise2(q * 2.7 + 5.0) - 0.5) * 0.07;
  // 사람이 앉은 자리는 고르다
  return mix(0.33, h, smoothstep(0.35, 1.1, distance(q, SEAT)));
}
`;

const GROUND = /* wgsl */ `
${COMMON}
${GROUND_LIB}
@vertex
fn vs(v: VertexIn) -> VOut {
  let s = v.position.xy + 0.5;
  // layer 0 = 숲 앞, 1 = 물로 뻗은 땅 (더 촘촘하다)
  let x = select(mix(-42.5, -30.0, s.x), mix(-30.0, 190.0, s.x), material.layer < 0.5);
  let z = mix(-42.6, -48.5, s.y);
  let world = vec3f(x, groundAt(vec2f(x, z)), z);
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let q = in.world.xz;
  let h = groundAt(q);
  let n = normalize(vec3f(h - groundAt(q + vec2f(0.07, 0.0)), 0.07, h - groundAt(q + vec2f(0.0, 0.07))));
  let light = lightOf(n, vec2f(0.75, 0.9));
  let turf = fbm2(q * vec2f(2.2, 3.1));
  let crumb = valueNoise2(q * 13.0);
  // 물에 젖은 흙 → 이끼 → 풀밭
  let soil = srgbToLinear(mix(vec3f(0.13, 0.105, 0.075), vec3f(0.33, 0.27, 0.19), crumb)) * (0.35 + light);
  let green = foliage(0.0 + 0.95 * turf, light * (0.55 + 0.6 * crumb));
  var col = mix(soil, green, smoothstep(0.07, 0.2, in.world.y + (turf - 0.5) * 0.22));
  col *= mix(0.45, 1.0, smoothstep(0.0, 0.07, in.world.y));
  return finish(col * material.leaf, in.world, vec2f(0.75, 0.9));
}
`;

const GRASS = /* wgsl */ `
${COMMON}
${GROUND_LIB}
@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  let r = rn(i, 301u);
  let s = rn(i, 302u);
  // 아홉 잎이 한 포기. 포기의 셋 중 하나는 물로 뻗은 땅에 난다
  let tuft = rn(i / 9u, 303u);
  let kind = rn(i / 9u, 304u);
  let onSpit = kind.x < 0.34;
  var q = vec2f(mix(-30.5, 120.0, tuft.x * sqrt(tuft.x)), -42.9 - 2.6 * tuft.y);
  if (onSpit) { q = vec2f(mix(-42.0, -29.0, tuft.x), -44.65 + (tuft.y * 2.0 - 1.0) * 1.5); }
  q += (r.xy - 0.5) * 0.34;
  let ground = groundAt(q);
  let near = distance(q, SEAT);
  if (ground < 0.03 || near < 0.3) { return emptyOut(); }
  let reed = step(0.93, kind.y);
  // 사람 앞은 낮게 자라 가리지 않는다
  let tall = (0.16 + 0.34 * kind.z * kind.z + 0.16 * r.z + reed * 0.65) * mix(0.35, 1.0, smoothstep(0.4, 1.5, near));
  let u = v.position.y + 0.5;
  let turn = s.x * 6.2832;
  let wave = sin(material.clock * 1.7 + q.x * 0.9 + q.y * 1.3 + s.z * 1.5) * 0.10 * material.wind;
  let bend = vec3f(cos(turn), 0.0, sin(turn)) * (0.25 + 0.55 * s.y) + vec3f(wave + 0.08, 0.0, 0.0);
  let base = vec3f(q.x, ground - 0.02, q.y);
  let spine = base + (vec3f(0.0, u * (1.0 - 0.28 * u * s.y), 0.0) + bend * u * u) * tall;
  let width = max(0.016 + 0.01 * reed, pixelAt(base) * 1.1) * (1.0 - 0.85 * u * u);
  let world = spine + vec3f(1.0, 0.0, 0.0) * v.position.x * width;
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(v.position.x, u);
  out.n = normalize(vec3f(cos(turn) * 0.5, 0.9, 0.5 + sin(turn) * 0.4));
  var hue = select(select(0.0, 4.0, kind.z > 0.35), 1.0, kind.z > 0.86);
  out.data = vec4f(mix(hue, 3.0, reed) + 0.95 * s.z, 0.0, 0.0, 0.0);
  out.light = vec4f(0.8, 0.9, 0.0, 0.0);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  // 밑동은 서로 가려 어둡고 끝은 빛이 비친다
  let light = lightOf(in.n, in.light.xy) * mix(0.28, 1.12, smoothstep(0.0, 0.85, in.uv.y));
  return finish(foliage(in.data.x, light) * material.leaf, in.world, in.light.xy);
}
`;

const ROCK = /* wgsl */ `
${COMMON}
${GROUND_LIB}
@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  let r = rn(i, 401u);
  let s = rn(i, 402u);
  // 물과 땅이 만나는 선에 걸친 돌
  var q = vec2f(mix(-31.0, 90.0, r.x), -43.4 - 0.5 * r.y);
  if (i % 3u == 0u) { q = vec2f(mix(-41.5, -30.0, r.x), -44.65 + 0.95 * (r.y * 0.5 + 0.5)); }
  if (distance(q, SEAT) < 0.75) { return emptyOut(); }
  let size = mix(0.09, 0.36, s.x * s.x);
  let ball = normalize(v.position);
  let lump = 0.75 + 0.5 * valueNoise2(ball.xy * 2.1 + ball.z * 1.7 + s.yz * 30.0);
  let world = vec3f(q.x, max(groundAt(q), 0.0) - size * 0.12, q.y) + ball * vec3f(1.0 + 0.6 * s.y, 0.62, 0.9) * size * lump;
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  out.n = ball / vec3f(1.0 + 0.6 * s.y, 0.62, 0.9);
  out.data = vec4f(s.z, 0.0, 0.0, 0.0);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let n = normalize(in.n);
  let grain = fbm2(in.world.xy * 9.0 + in.world.z * 5.0);
  let light = lightOf(n, vec2f(0.7, 0.9));
  var col = srgbToLinear(mix(vec3f(0.17, 0.18, 0.17), vec3f(0.50, 0.50, 0.46), grain * (0.7 + 0.5 * in.data.x))) * (0.25 + 1.2 * light);
  col = mix(col, foliage(4.3, light * (0.5 + grain)), smoothstep(0.35, 0.8, n.y + grain - 0.45) * 0.8);
  col *= mix(0.4, 1.0, smoothstep(0.02, 0.12, in.world.y));
  return finish(col, in.world, vec2f(0.7, 0.9));
}
`;

// ───────────────────────── 비 ─────────────────────────
// layer 0 = 떨어지는 빗줄기, 1 = 물에 닿아 튀는 물방울. 자리는 번호의 해시와 시계로 정해 CPU가 할 일이 없다
const RAIN = /* wgsl */ `
${COMMON}
@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  let r = rn(i, 101u);
  let s = rn(i, 102u);
  if (s.z * 1.5 > material.rain) { return emptyOut(); }
  let corner = v.position.xy;
  var world = vec3f(0.0);
  var alpha = 0.0;
  var phase = 0.0;
  if (material.layer < 0.5) {
    // 시작 자리에서 숲 앞까지, 멀수록 넓고 높게 흩는다
    let d = mix(2.0, 53.5, pow(r.y, 0.75));
    let height = 6.0 + d * 1.15;
    let fall = fract(material.clock * (8.5 + 3.0 * s.x) / height + s.y);
    let dir = normalize(vec3f(0.07 + 0.03 * material.wind, 1.0, 0.0));
    let foot = vec3f(-4.0 + (r.x * 2.0 - 1.0) * (d * 1.6 + 8.0), 0.0, 10.0 - d);
    let at = foot + dir * (height * (1.0 - fall) + (corner.y + 0.5) * (0.5 + 0.45 * r.z));
    // 받쳐 든 잎 아래에는 떨어지지 않는다
    if (distance(foot.xz, CANOPY.xz) < CANOPY_R && at.y < CANOPY.y) { return emptyOut(); }
    let toCam = frame.cameraPosition - at;
    let far = length(toCam);
    // 먼 줄기도 한 픽셀보다 가늘어지지 않게 넓히고, 그만큼 옅게 한다
    world = at + normalize(cross(dir, toCam)) * corner.x * max(0.009, pixelAt(at) * 1.3);
    alpha = smoothstep(1.2, 5.0, far) * mix(0.42, 0.26, smoothstep(5.0, 45.0, far));
  } else {
    let beat = material.clock / (0.55 + 0.5 * s.x) + s.y;
    let age = fract(beat) / 0.4;
    if (age > 1.0) { return emptyOut(); }
    let h = rn(i, 200u + u32(floor(beat)));
    let d = mix(3.5, 51.0, pow(h.y, 0.85));
    let size = (0.028 + 0.035 * h.z + d * 0.0018) * (0.6 + 0.7 * age);
    world = vec3f(-4.0 + (h.x * 2.0 - 1.0) * (d * 1.6 + 6.0) + corner.x * size * 1.6, (corner.y + 0.5) * size * 1.5, 10.0 - d);
    alpha = 0.6 * (1.0 - age);
    phase = age;
  }
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  out.uv = corner * 2.0;
  out.data = vec4f(alpha, phase, 0.0, 0.0);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let p = in.uv;
  var a = in.data.x;
  if (material.layer < 0.5) {
    a *= (1.0 - p.x * p.x) * smoothstep(1.0, -0.4, p.y);
  } else {
    // 가운데로 솟는 가는 물줄기와 양옆으로 튀는 작은 방울 (튈수록 벌어지고 높아진다)
    let age = in.data.y;
    let jet = smoothstep(0.16, 0.0, abs(p.x)) * smoothstep(0.2 - age, -0.9, p.y);
    let bead = vec2f(abs(p.x) - 0.25 - 0.55 * age, p.y + 0.55 - 2.6 * age * (1.0 - age) * (0.75 + 0.25 * sign(p.x)));
    a *= max(jet, smoothstep(0.17, 0.06, length(bead)));
  }
  return vec4f(outputFromLinear(srgbToLinear(vec3f(0.82, 0.89, 0.93))), a);
}
`;

// ───────────────────────── 물안개 ─────────────────────────
const MIST_SHEET = /* wgsl */ `
${COMMON}
${MIST_LIB}
@vertex
fn vs(v: VertexIn) -> VOut {
  let world = (modelMatrix(v) * vec4f(v.position, 1.0)).xyz;
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(0.0, v.position.y + 0.5);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let h = in.uv.y;
  // 판의 위아래 가장자리가 드러나지 않게 부드럽게 없앤다
  let body = smoothstep(0.0, 0.16, h) * pow(1.0 - h, 1.6);
  // 숲 안쪽의 판은 옅게 깔아 나무 사이의 그늘이 비어 보이지 않게 한다. 숲 왼쪽 밖은 그대로 둔다
  let inside = smoothstep(-43.0, -46.0, in.world.z) * smoothstep(-34.0, -26.0, in.world.x);
  let a = mistAt(vec2f(in.world.x, in.world.y * 1.6), in.world.z * 0.37) * body * material.mist * mix(0.38, 0.12, inside);
  return vec4f(outputFromLinear(MIST), clamp(a, 0.0, 0.9));
}
`;

// ───────────────────────── 받쳐 든 큰 잎 ─────────────────────────
const CANOPY = /* wgsl */ `
${COMMON}
@vertex
fn vs(v: VertexIn) -> VOut {
  let p = v.position.xy * 2.0;
  let sway = sin(material.clock * 1.3) * 0.03 * material.wind;
  // 가운데가 솟고 가장자리가 처지며, 보는 쪽으로 조금 기운다
  let y = -0.4 * dot(p, p) - p.y * 0.26 - 0.12 * max(p.x, 0.0) * p.x + sway * p.x;
  let world = CANOPY + vec3f(p.x, y, p.y * 0.9) * CANOPY_R;
  var out = emptyOut();
  out.clip = clipOf(world);
  out.world = world;
  out.uv = p;
  out.n = normalize(vec3f(0.8 * p.x, 1.0, 0.8 * p.y + 0.26));
  return out;
}

@fragment
fn fs(in: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let p = in.uv;
  let turn = atan2(p.y, p.x);
  // 토란잎: 끝이 뾰족하고 잎자루 쪽이 갈라진 둥근 잎
  let edge = 0.78 + 0.22 * pow(0.5 + 0.5 * cos(turn), 5.0) + 0.02 * sin(turn * 11.0);
  let r = length(p);
  if (r > edge || (p.x < -0.12 && abs(p.y) < (-p.x - 0.12) * 0.3)) { discard; }
  let fold = abs(fract(turn * 1.75 + 0.5) - 0.5);
  let vein = max(smoothstep(0.05, 0.0, fold * r), smoothstep(0.03, 0.0, abs(p.y)) * step(0.0, p.x));
  let light = lightOf(in.n, vec2f(0.85, 1.0)) * (0.8 + 0.5 * fold) * (1.0 - 0.25 * smoothstep(0.7, 1.0, r / edge));
  var col = foliage(4.6, light);
  col = mix(col, srgbToLinear(vec3f(0.66, 0.74, 0.42)) * light, vein * 0.6);
  return finish(col, in.world, vec2f(0.85, 1.0));
}
`;

const type = (name: string, shader: string, vertex: MaterialType['vertex'], state: MaterialType['state'], buffers?: MaterialType['buffers']): MaterialType => ({ name, params: PARAMS, vertex, shader, state, buffers, defines: VIEWS });

const OPAQUE = { cull: 'none', castShadow: false } as const;
const CUTOUT = { bucket: 'cutout', cull: 'none', castShadow: false } as const;

export const TRUNK_MATERIAL = type('rainforest.trunk', TRUNK, ['position'], OPAQUE, ['plants']);
export const BRANCH_MATERIAL = type('rainforest.branch', BRANCH, ['position'], OPAQUE, ['plants', 'lobes']);
export const FROND_MATERIAL = type('rainforest.frond', FROND, ['position'], CUTOUT, ['plants']);
export const CORE_MATERIAL = type('rainforest.core', CORE_SHADER, ['position'], OPAQUE, ['lobes']);
export const LEAF_MATERIAL = type('rainforest.leaf', LEAF_SHADER, ['position'], CUTOUT, ['cards']);
export const VINE_MATERIAL = type('rainforest.vine', VINE, ['position'], CUTOUT, ['vines']);
export const SKY_MATERIAL = type('rainforest.sky', SKY, ['position'], OPAQUE);
export const WATER_MATERIAL = type('rainforest.water', WATER, ['position'], { bucket: 'transparent', blend: 'alpha', depthWrite: false, cull: 'none', castShadow: false });
export const SOLID_MATERIAL = type('rainforest.solid', SOLID, ['position', 'normal'], OPAQUE);

const VEIL = { bucket: 'transparent', blend: 'alpha', depthWrite: false, cull: 'none', castShadow: false } as const;
export const RAIN_MATERIAL = type('rainforest.rain', RAIN, ['position'], VEIL);
export const MIST_MATERIAL = type('rainforest.mist', MIST_SHEET, ['position'], VEIL);
export const CANOPY_MATERIAL = type('rainforest.canopy', CANOPY, ['position'], CUTOUT);

export const GROUND_MATERIAL = type('rainforest.ground', GROUND, ['position'], OPAQUE);
export const GRASS_MATERIAL = type('rainforest.grass', GRASS, ['position'], OPAQUE);
export const ROCK_MATERIAL = type('rainforest.rock', ROCK, ['position'], OPAQUE);

export const FOREST_MATERIALS: readonly MaterialType[] = [GROUND_MATERIAL, GRASS_MATERIAL, ROCK_MATERIAL, RAIN_MATERIAL, MIST_MATERIAL, CANOPY_MATERIAL, TRUNK_MATERIAL, BRANCH_MATERIAL, FROND_MATERIAL, CORE_MATERIAL, LEAF_MATERIAL, VINE_MATERIAL, SKY_MATERIAL, WATER_MATERIAL, SOLID_MATERIAL];
