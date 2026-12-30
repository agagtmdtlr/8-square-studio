import type { MaterialType } from '../../../../lib/render';
import { SHORE_ANGLE, SHORE_OFFSET } from '../../world';

/**
 * 열대 해변 땅 재질 (docs/content/tropicalShore.md). 판 하나에 바다·파도·거품·젖은 모래·마른 모래·숲과 야자잎을 월드 자리로 그린다.
 * 해안선은 비스듬한 좌표 (u, v)로 푼다 (v = 0이 평균 물가, 음수가 바다, 양수가 뭍). 색은 화면 값(sRGB)으로 짜고 `outputFromSrgb`로 낸다.
 * 시간은 재질 값 `clock`. 마지막에 캔버스 결을 화면 자리로 입혀 유화처럼 보이게 한다.
 */
const SHADER = /* wgsl */ `
#import color, noise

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

const SH_COS = ${Math.cos(SHORE_ANGLE).toFixed(6)};
const SH_SIN = ${Math.sin(SHORE_ANGLE).toFixed(6)};

// 월드 x, z → (해안선을 따른 길이 u, 바다에서 뭍으로 가는 거리 v). world.ts의 worldToShore와 같다
fn rsCoords(p: vec2f) -> vec2f {
  return vec2f(p.x * SH_COS - p.y * SH_SIN, p.y * SH_COS + p.x * SH_SIN + ${SHORE_OFFSET.toFixed(1)});
}

fn rsHash(p: vec2f) -> vec3f {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

// 숲이 시작하는 v: 가운데(u = 0)는 멀리, 양옆 언덕은 물가 가까이 와서 V자로 열린다
fn rsForestEdge(u: f32) -> f32 {
  return 11.0 + 13.0 * smoothstep(17.0, 0.0, abs(u));
}

// 숲이 얼마나 덮는가 (0 빈터·모래, 1 숲). 가운데에 밝은 모래 빈터가 있다
fn rsForest(u: f32, v: f32, wob: f32) -> f32 {
  var f = smoothstep(rsForestEdge(u) + wob - 1.0, rsForestEdge(u) + wob + 1.2, v);
  let clearing = length(vec2f(u * 0.8, v - 33.0));
  f *= smoothstep(3.0, 4.6, clearing + wob * 0.4);
  return f;
}

// 밀려드는 얕은 물이 닿는 선: 시간에 따라 앞뒤로 흔들린다
fn rsSwash(u: f32, t: f32) -> f32 {
  return 2.4 + 1.5 * sin(t * 0.5 + u * 0.12) + 0.8 * sin(t * 0.93 + u * 0.31 + 1.3) + (fbm3(vec3f(u * 0.2, t * 0.12, 5.0)) - 0.5) * 2.0;
}

// 위에서 내려다본 야자나무 하나: 여럿의 잎이 방사형으로 퍼지고 끝이 금빛으로 빛난다. (색, 덮는 정도, 높이)를 돌려준다
fn rsPalms(p: vec2f) -> vec4f {
  let size = 6.0;
  let base = floor(p / size);
  var best = vec4f(0.0);
  var bestHeight = -1.0;
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let cell = base + vec2f(f32(i), f32(j));
      let h = rsHash(cell + 17.0);
      let center = (cell + 0.5 + (h.xy - 0.5) * 0.75) * size;
      let cuv = rsCoords(center);
      let cover = rsForest(cuv.x, cuv.y, 0.0);
      if (cover < 0.5) { continue; }
      let d = p - center;
      let r = length(d);
      let reach = size * (0.75 + 0.5 * h.z);
      if (r > reach) { continue; }
      let ang = atan2(d.y, d.x);
      let fronds = 12.0 + floor(h.x * 6.0);
      let wave = abs(cos(ang * fronds * 0.5 + h.y * 6.283 + r * 0.25));
      let len = reach * (0.28 + 0.72 * pow(wave, 2.6));
      if (r > len) { continue; }
      let height = h.z + 0.3 * (1.0 - r / len);
      if (height < bestHeight) { continue; }
      bestHeight = height;
      let along = r / len;
      // 잎맥: 잎 한가운데 줄이 밝다
      let vein = pow(wave, 8.0);
      var col = mix(material.frond * 0.55, material.frond * (1.0 + 0.5 * h.x), 1.0 - along);
      col *= 0.8 + 0.4 * vein;
      // 해가 오른쪽 위에서 비친다: 그쪽 잎 끝이 금빛이다
      let lit = 0.5 + 0.5 * cos(ang - 0.9);
      col = mix(col, material.gold, smoothstep(0.6, 1.0, along) * (0.25 + 0.75 * lit));
      best = vec4f(col, 1.0);
    }
  }
  return best;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world.xz;
  let t = material.clock;
  let uv = rsCoords(p);
  let u = uv.x;
  let v = uv.y;
  let coarse = fbm3(vec3f(p * 0.07, 1.0));
  let mid = fbm3(vec3f(p * 0.45, 3.0));
  let fine = fbm3(vec3f(p * 2.4, 7.0));
  let front = rsSwash(u, t);

  var col = vec3f(0.0);
  if (v < front) {
    // ---- 바다 ----
    let d = front - v;
    let nearShore = smoothstep(26.0, 1.0, d);
    var water = mix(material.deep, material.shallow, nearShore);
    water *= 0.82 + 0.4 * mid;
    // 파도 마루: 물가로 밀려오며 다가올수록 부서진다
    let size = material.waveSize;
    let ph = d / size + t * 0.075 * material.waveSpeed + u * 0.028 + (coarse - 0.5) * 0.35;
    let r = fract(ph);
    let band = floor(ph);
    let broke = smoothstep(55.0, 12.0, d);
    let body = smoothstep(0.7, 0.1, r) * (0.25 + 0.75 * broke);
    water = mix(water, material.shallow * 1.35, body * 0.55);
    let pieces = smoothstep(0.32, 0.62, fbm3(vec3f(u * 0.22 + band * 3.1, d * 0.07, t * 0.1)));
    let crest = smoothstep(0.16, 0.0, r) * mix(0.5, 1.0, pieces) * broke;
    let trail = smoothstep(0.36, 0.05, r) * smoothstep(0.38, 0.62, fbm3(vec3f(u * 0.5, d * 0.22 + t * 0.2, band))) * broke * 0.65;
    var foam = clamp((crest * 1.3 + trail * 1.2) * material.foamAmount, 0.0, 1.0);
    // 물가에서 앞서 밀려오는 얇은 물막과 그 거품 줄
    let rim = smoothstep(0.65, 0.0, d + (mid - 0.5) * 0.9);
    for (var k = 1; k <= 3; k++) {
      let off = f32(k) * 2.9 + (fbm3(vec3f(u * 0.35, f32(k) * 2.0, t * 0.18)) - 0.5) * 1.3;
      let lineD = abs(d - off);
      foam += smoothstep(0.38, 0.0, lineD) * (0.8 - 0.2 * f32(k)) * smoothstep(0.35, 0.65, mid + 0.15 * fine) * material.foamAmount;
    }
    foam = clamp(foam + rim * 0.95, 0.0, 1.0);
    // 물가 가까운 얕은 물은 바닥 모래가 비친다
    water = mix(water, material.wetSand * vec3f(0.9, 1.0, 0.95), smoothstep(5.5, 0.0, d) * 0.5);
    col = mix(water, material.foam * (0.9 + 0.12 * fine), foam);
  } else {
    // ---- 뭍 ----
    let wetness = smoothstep(front + 4.5, front + 0.3, v);
    var sand = material.sand * (1.02 + 0.14 * (mid - 0.5) + 0.06 * (fine - 0.5));
    sand = mix(sand, material.sand * vec3f(1.04, 1.0, 0.9), smoothstep(0.55, 0.8, coarse) * 0.5);
    let edge = rsForestEdge(u);
    // 숲 그늘이 모래로 번진다 (빈터 모래도 그늘져 가라앉는다)
    sand *= 1.0 - 0.3 * smoothstep(edge - 7.0, edge, v);
    sand *= 1.0 - 0.28 * smoothstep(edge, edge + 18.0, v);
    col = mix(sand, material.wetSand * (0.85 + 0.3 * fine), clamp(wetness, 0.0, 1.0));
    // 물이 막 빠진 자리의 젖은 번들거림
    col += vec3f(0.12, 0.09, 0.05) * smoothstep(0.5, 0.0, abs(v - front - 0.9)) * 0.6;
    // 숲
    let wob = (fbm3(vec3f(u * 0.12, v * 0.12, 2.0)) - 0.5) * 5.0;
    let cover = rsForest(u, v, wob);
    if (cover > 0.001) {
      var canopy = material.forest * (0.55 + 0.9 * mid);
      canopy = mix(canopy, material.frond * 0.55, smoothstep(0.55, 0.85, fbm3(vec3f(p * 0.3, 11.0))) * 0.6);
      let palm = rsPalms(p);
      canopy = mix(canopy, palm.rgb, palm.a);
      // 먼 숲은 안개처럼 살짝 푸르게 가라앉는다
      col = mix(col, canopy, cover);
    }
  }

  // 캔버스 결: 화면 자리의 날실·씨실과 거친 알갱이
  let px = input.clip.xy;
  let weave = sin(px.x * 1.9) * sin(px.y * 1.9);
  let tooth = fract(sin(dot(floor(px * 0.5), vec2f(12.9898, 78.233))) * 43758.5453);
  let canvas = 1.0 + material.canvas * (0.035 * weave + 0.05 * (tooth - 0.5));
  col *= canvas;
  return vec4f(outputFromSrgb(clamp(col, vec3f(0.0), vec3f(1.0))), 1.0);
}
`;

/** 해변 땅 재질 타입 (이름 `shore.ground`) */
export const SHORE_MATERIAL: MaterialType = {
  name: 'shore.ground',
  params: [
    /** 파도가 흐르는 시계 (초) */
    { name: 'clock', type: 'f32', default: 0 },
    { name: 'waveSpeed', type: 'f32', default: 1 },
    { name: 'waveSize', type: 'f32', default: 9 },
    { name: 'foamAmount', type: 'f32', default: 1 },
    { name: 'canvas', type: 'f32', default: 1 },
    { name: 'deep', type: 'vec3f', default: [0.02, 0.06, 0.16] },
    { name: 'shallow', type: 'vec3f', default: [0.09, 0.25, 0.36] },
    { name: 'foam', type: 'vec3f', default: [0.95, 0.9, 0.75] },
    { name: 'sand', type: 'vec3f', default: [0.96, 0.88, 0.66] },
    { name: 'wetSand', type: 'vec3f', default: [0.62, 0.44, 0.2] },
    { name: 'forest', type: 'vec3f', default: [0.04, 0.14, 0.07] },
    { name: 'frond', type: 'vec3f', default: [0.1, 0.3, 0.12] },
    { name: 'gold', type: 'vec3f', default: [0.98, 0.8, 0.3] },
  ],
  vertex: ['position'],
  shader: SHADER,
};
