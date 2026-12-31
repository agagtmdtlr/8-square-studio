import { SHORE_ANGLE, SHORE_OFFSET } from '../../world';

/**
 * 땅 모양을 정하는 WGSL 조각 (땅 재질과 야자 재질이 함께 쓴다): 해안선 좌표, 숲 가장자리, 언덕 높이, 숲 속 모래길.
 * 바다·해변은 높이 0이고, 숲은 해안선에서 물러난 V자 가장자리 뒤로 둥근 언덕이 솟는다. 재질에 `hill`(언덕 높이 배율) 값이 있어야 한다.
 * 이 조각 앞에 `#import noise`(fbm3)가 있어야 한다. `world.ts`의 `worldToShore`와 `rsCoords`가 같은 식이다.
 */
export const TERRAIN_WGSL = /* wgsl */ `
const SH_COS = ${Math.cos(SHORE_ANGLE).toFixed(6)};
const SH_SIN = ${Math.sin(SHORE_ANGLE).toFixed(6)};

// 월드 x, z → (해안선을 따른 길이 u, 바다에서 뭍으로 가는 거리 v)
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
  return 17.0 + 16.0 * smoothstep(20.0, 0.0, abs(u));
}

// 숲 속으로 구불구불 이어지는 모래길의 가운데 u
fn rsLane(v: f32) -> f32 {
  return 2.5 * sin(v * 0.12 + 1.0) + 1.5 * sin(v * 0.31);
}

// 언덕 높이(m). 해변은 0
fn rsHeight(p: vec2f) -> f32 {
  let uv = rsCoords(p);
  let u = uv.x;
  let v = uv.y;
  let edge = rsForestEdge(u) + (fbm3(vec3f(u * 0.08, v * 0.08, 2.0)) - 0.5) * 7.0;
  let rise = smoothstep(edge - 1.0, edge + 30.0, v);
  if (rise <= 0.0) { return 0.0; }
  let mound = fbm3(vec3f(u * 0.045, v * 0.05, 9.0));
  let knoll = fbm3(vec3f(u * 0.16, v * 0.16, 4.0));
  // 둥글게 뭉친 덤불 덩어리: 큰 언덕 위에 5~8m 폭의 혹이 겹친다
  let lump = fbm3(vec3f(u * 0.2, v * 0.2, 13.0));
  let lump2 = fbm3(vec3f(u * 0.45, v * 0.45, 17.0));
  // 완만한 큰 둔덕 몇 개(가우스)가 바탕 굴곡을 만든다: 가운데 골짜기 양쪽의 두 둔덕과 먼 뒤쪽 둔덕
  let domes = 0.9 * exp(-(pow((u + 36.0) / 17.0, 2.0) + pow((v - 40.0) / 20.0, 2.0)))
    + 1.0 * exp(-(pow((u - 34.0) / 19.0, 2.0) + pow((v - 38.0) / 18.0, 2.0)))
    + 0.8 * exp(-(pow((u + 8.0) / 22.0, 2.0) + pow((v - 88.0) / 22.0, 2.0)))
    + 0.7 * exp(-(pow((u - 66.0) / 18.0, 2.0) + pow((v - 62.0) / 22.0, 2.0)))
    + 0.7 * exp(-(pow((u + 72.0) / 18.0, 2.0) + pow((v - 62.0) / 22.0, 2.0)));
  var h = rise * (2.0 + 4.0 * mound + 1.5 * knoll + 0.05 * max(v - 20.0, 0.0) + 14.0 * domes + 5.5 * pow(lump, 1.4) + 2.2 * lump2) * material.hill;
  // 가운데 골짜기를 따라 숲 속으로 이어지는 모래길: 길 위는 낮게 파인다
  let lane = smoothstep(1.8, 14.0, abs(u - rsLane(v)));
  let laneReach = smoothstep(82.0, 58.0, v);
  h = mix(h, h * lane, laneReach);
  return h;
}

// 높이의 기울기에서 구한 법선
fn rsNormal(p: vec2f) -> vec3f {
  let e = 0.7;
  let hx = rsHeight(p + vec2f(e, 0.0)) - rsHeight(p - vec2f(e, 0.0));
  let hz = rsHeight(p + vec2f(0.0, e)) - rsHeight(p - vec2f(0.0, e));
  return normalize(vec3f(-hx, 2.0 * e, -hz));
}
`;
