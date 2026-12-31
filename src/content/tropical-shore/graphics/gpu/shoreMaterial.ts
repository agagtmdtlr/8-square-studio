import type { MaterialType } from '../../../../lib/render';
import { TERRAIN_WGSL } from './terrain';

/**
 * 열대 해변 땅 재질 (docs/content/tropicalShore.md). 판 하나를 꼭짓점 셰이더가 언덕으로 들어 올리고(`rsHeight`),
 * 조각 셰이더가 바다·파도·거품·젖은 모래·마른 모래·둥근 숲 언덕을 월드 자리로 그린다. 야자는 `palmMaterial.ts`의 입체 모형이다.
 * 색은 화면 값(sRGB)으로 짜고 `outputFromSrgb`로 낸다. 시간은 재질 값 `clock`. 마지막에 캔버스 결을 화면 자리로 입혀 유화처럼 보이게 한다.
 */
const SHADER = /* wgsl */ `
#import color, noise
${TERRAIN_WGSL}

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var world = modelMatrix(v) * vec4f(v.position, 1.0);
  world.y += rsHeight(world.xz);
  var out: VertexOut;
  out.clip = frame.viewProjection * world;
  out.world = world.xyz;
  out.normal = rsNormal(world.xz);
  return out;
}

// 밀려드는 얕은 물이 닿는 선: 시간에 따라 앞뒤로 흔들린다
fn rsSwash(u: f32, t: f32) -> f32 {
  return 2.4 + 1.5 * sin(t * 0.5 + u * 0.12) + 0.8 * sin(t * 0.93 + u * 0.31 + 1.3) + (fbm3(vec3f(u * 0.2, t * 0.12, 5.0)) - 0.5) * 2.0;
}

const SUN = vec3f(0.5, 0.78, -0.37);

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
  let aqua = vec3f(0.42, 0.64, 0.78);

  var col = vec3f(0.0);
  if (v < front) {
    // ---- 바다 ----
    let d = front - v;
    // 먼 바다는 고르게 깊은 남색, 가까워질수록 푸른빛이 오른다
    var water = material.deep * (0.88 + 0.3 * mid);
    water = mix(water, material.shallow * (0.9 + 0.3 * mid), smoothstep(95.0, 28.0, d) * 0.7);
    let size = material.waveSize;
    var foam = 0.0;
    var wash = 0.0;
    var face = 0.0;
    var ridge = 0.0;
    // 큰 파도 둘이 엇갈려 해변으로 비스듬히 밀려와 부서진다
    for (var k = 0; k < 2; k++) {
      let s = fract(t * 0.045 * material.waveSpeed + f32(k) * 0.5);
      let crestD = mix(size * 4.8, size * 0.35, s);
      let slant = u * 0.24 + 7.0 * sin(u * 0.04 + f32(k) * 2.1) + (coarse - 0.5) * 9.0;
      let x = d - (crestD + slant);
      let amp = smoothstep(0.0, 0.14, s) * smoothstep(1.0, 0.72, s);
      let jag = (fbm3(vec3f(u * 0.3, f32(k) * 7.0, t * 0.1)) - 0.5) * 1.8;
      face += smoothstep(9.0, 0.5, x) * smoothstep(-0.4, 0.6, x) * amp;
      ridge += smoothstep(1.2, 0.0, abs(x - 2.1 + jag)) * amp;
      let pieces = smoothstep(0.28, 0.6, fbm3(vec3f(u * 0.25 + f32(k) * 4.0, x * 0.35, t * 0.12)));
      foam += smoothstep(2.6, 0.0, abs(x + 0.4 + jag)) * mix(0.55, 1.0, pieces) * amp * material.foamAmount;
      // 부서진 뒤 해변 쪽으로 밀려가는 거품 물: 푸르스름한 물 위에 크림색 결이 퍼진다
      let y = -x;
      let washLen = mix(size * 2.2, size * 0.8, s);
      let band = smoothstep(0.0, 1.2, y) * smoothstep(washLen, washLen * 0.15, y) * amp;
      let lace = smoothstep(0.34, 0.66, fbm3(vec3f(u * 0.2 + f32(k) * 9.0, y * 1.3 + t * 0.15, 3.0)));
      let lines = smoothstep(0.52, 0.62, fbm3(vec3f(u * 0.09, y * 0.6 - t * 0.12, f32(k) * 5.0)));
      wash += band;
      foam += band * (0.5 * lace + 0.2 * lines) * material.foamAmount;
    }
    wash = clamp(wash, 0.0, 1.0);
    // 물가 가까운 얕은 물: 옅은 청록 위로 결 무늬
    let inner = smoothstep(size * 1.6, 1.0, d);
    water = mix(water, aqua, wash * 0.75);
    water = mix(water, aqua * 1.1, inner * 0.55);
    water = mix(water, material.deep * 0.75, clamp(face, 0.0, 1.0) * 0.8);
    water += vec3f(0.22, 0.34, 0.46) * clamp(ridge, 0.0, 1.0) * 0.55;
    let innerLines = smoothstep(0.5, 0.64, fbm3(vec3f(u * 0.14, d * 0.7 + t * 0.12, 11.0)));
    foam += inner * innerLines * 0.55 * material.foamAmount;
    // 물가에서 앞서 밀려오는 얇은 물막과 그 거품 줄
    let rim = smoothstep(0.7, 0.0, d + (mid - 0.5) * 0.9);
    for (var j = 1; j <= 3; j++) {
      let off = f32(j) * 2.7 + (fbm3(vec3f(u * 0.35, f32(j) * 2.0, t * 0.18)) - 0.5) * 1.3;
      foam += smoothstep(0.42, 0.0, abs(d - off)) * (0.85 - 0.2 * f32(j)) * smoothstep(0.35, 0.65, mid + 0.15 * fine) * material.foamAmount;
    }
    foam = clamp(foam + rim * 0.95, 0.0, 1.0);
    water = mix(water, material.wetSand * vec3f(0.9, 1.0, 0.95), smoothstep(4.5, 0.0, d) * 0.4);
    col = mix(water, material.foam * (0.9 + 0.12 * fine), foam);
  } else {
    // ---- 뭍 ----
    let h = input.world.y;
    var sand = material.sand * (1.02 + 0.14 * (mid - 0.5) + 0.06 * (fine - 0.5));
    sand = mix(sand, material.sand * vec3f(1.04, 1.0, 0.9), smoothstep(0.55, 0.8, coarse) * 0.5);
    // 물이 막 빠진 자리의 주황빛 젖은 띠: 안쪽은 크림 모래로 번지고 바깥은 물에 닿는다
    let band = smoothstep(front + 0.1, front + 1.3, v) * smoothstep(front + 7.5, front + 4.0, v);
    let wetCol = material.wetSand * (0.85 + 0.3 * fine);
    col = mix(sand, wetCol, band * 0.95);
    col += vec3f(0.1, 0.07, 0.03) * smoothstep(0.6, 0.0, abs(v - front - 0.9)) * 0.5;
    // 숲 언덕
    let cover = smoothstep(0.3, 2.2, h);
    let edge = rsForestEdge(u);
    col *= 1.0 - 0.3 * smoothstep(edge - 7.0, edge, v);
    if (cover > 0.001 || h > 0.05) {
      var n = normalize(input.normal + (vec3f(fine, 0.0, mid) - 0.5) * 0.5);
      let lit = clamp(dot(n, normalize(SUN)), 0.0, 1.0);
      let clump = fbm3(vec3f(p * 0.9, 5.0));
      let leaf = fbm3(vec3f(p * 3.4, 8.0));
      let leafy = smoothstep(0.32, 0.72, clump * 0.55 + leaf * 0.55);
      var canopy = material.forest * (0.45 + 0.9 * leafy);
      canopy = mix(canopy, material.frond * (0.6 + 0.8 * lit), clamp(lit * (0.35 + 0.65 * leafy), 0.0, 1.0));
      // 해 쪽 언덕 마루는 금빛이 얹힌다
      canopy += material.gold * pow(lit, 3.5) * smoothstep(0.5, 0.78, leaf) * 0.32;
      canopy *= mix(0.55, 1.0, smoothstep(0.0, 8.0, h));
      // 길과 골짜기 바닥은 그늘진 모래
      let shade = sand * 0.8 * (1.0 - 0.28 * smoothstep(edge, edge + 20.0, v));
      col = mix(shade, canopy, cover);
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

/** 해변 땅 재질의 값 (야자 재질과 `hill`·`forest` 따위를 함께 쓴다) */
const GROUND_PARAMS: MaterialType['params'] = [
  /** 파도가 흐르는 시계 (초) */
  { name: 'clock', type: 'f32', default: 0 },
  { name: 'waveSpeed', type: 'f32', default: 1 },
  { name: 'waveSize', type: 'f32', default: 13 },
  { name: 'foamAmount', type: 'f32', default: 1 },
  { name: 'canvas', type: 'f32', default: 1 },
  /** 숲 언덕 높이 배율 */
  { name: 'hill', type: 'f32', default: 1 },
  { name: 'deep', type: 'vec3f', default: [0.06, 0.17, 0.33] },
  { name: 'shallow', type: 'vec3f', default: [0.2, 0.42, 0.58] },
  { name: 'foam', type: 'vec3f', default: [0.95, 0.9, 0.75] },
  { name: 'sand', type: 'vec3f', default: [0.96, 0.88, 0.66] },
  { name: 'wetSand', type: 'vec3f', default: [0.84, 0.6, 0.32] },
  { name: 'forest', type: 'vec3f', default: [0.03, 0.1, 0.05] },
  { name: 'frond', type: 'vec3f', default: [0.07, 0.22, 0.1] },
  { name: 'gold', type: 'vec3f', default: [0.98, 0.8, 0.3] },
];

/** 해변 땅 재질 타입 (이름 `shore.ground`) */
export const SHORE_MATERIAL: MaterialType = {
  name: 'shore.ground',
  params: GROUND_PARAMS,
  vertex: ['position'],
  shader: SHADER,
};
