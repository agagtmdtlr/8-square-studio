import type { MaterialType } from '../../../../lib/render';
import { AROUND, COMMON, PARAMS } from './courtyardMaterial';
import { GRIT, GRIT_TEXTURE } from './grit';

/** 돌에 돋은 이끼의 잔 잎과 웅덩이의 풀 (`pond.moss`, 모형은 `objects/stoneMoss.ts`). 가까이에서 이끼의 가장자리가 보풀지게 한다 */
const SHADER = /* wgsl */ `${COMMON}${AROUND}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let root = v.position - normalize(v.normal) * 0.002 * v.color.w;
  // 멀어지면 화면의 한 점보다 가늘어 지글거리므로 눕혀 없앤다
  let near = smoothstep(4.6, 3.0, length(v.position - frame.cameraPosition));
  let p = mix(root - normalize(v.normal) * 0.01, v.position, near * smoothstep(0.0, 0.5, material.moss));
  out.world = p;
  out.normal = v.normal;
  out.color = v.color;
  out.clip = frame.viewProjection * vec4f(p, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let n = normalize(input.normal);
  let tip = input.color.w;
  let open = openness(p, n) * (0.25 + 0.75 * tip);
  // 물을 머금은 이끼는 짙고, 끝에 맺힌 물이 하늘을 조금 비춘다
  let base = input.color.rgb * mix(1.5, 1.0, material.wet);
  let sun = GLOW * material.sky * material.sun * sunAt(p, n, 4, 4.5) * (0.35 + max(dot(n, KEY), 0.0)) * 2.2;
  var color = base * (overcast(n) * open * 1.25 + sun + lantern(p, n));
  color += overcast(n) * open * 0.016 * material.wet * smoothstep(0.7, 1.0, tip);
  return vec4f(outputFromLinear(color), 1.0);
}
`;

export const MOSS_MATERIAL: MaterialType = {
  name: 'pond.moss',
  params: [...(PARAMS ?? []), { name: 'moss', type: 'f32', default: 1 }],
  vertex: ['position', 'normal', 'color'],
  shader: SHADER,
  state: { cull: 'none', castShadow: false },
};

/** 도톰한 이끼 방석 (`pond.cushion`, 모형은 `mossCushions`). 덩이 사이의 골은 그늘지고, 비스듬히 본 가장자리는 잔털이 빛을 머금어 밝다 */
const CUSHION = /* wgsl */ `${COMMON}${AROUND}${GRIT}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let p = v.position - normalize(v.normal) * 0.032 * (1.0 - smoothstep(0.0, 1.0, material.moss));
  out.world = p;
  out.normal = v.normal;
  out.color = v.color;
  out.clip = frame.viewProjection * vec4f(p, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let geo = normalize(input.normal);
  let crest = input.color.w;
  let v = normalize(p - frame.cameraPosition);
  let away = distance(p, frame.cameraPosition);
  let close = 1.0 - smoothstep(4.0, 8.0, away);
  // 잔 잎이 빽빽한 겉: 크기가 다른 오톨도톨한 결 둘
  let lumps = 0.6 * grit(p * 95.0) + 0.4 * grit(vec3f(p.x + p.z, p.y - p.x, p.z - p.y) * 61.0 + 5.0);
  let fuzz = mix(0.5, grit(p * 310.0), 1.0 - smoothstep(1.5, 4.0, away));
  var n = geo;
  if (close > 0.0) {
    let e = 0.003;
    let puff = vec3f(grit((p + vec3f(e, 0.0, 0.0)) * 95.0), grit((p + vec3f(0.0, e, 0.0)) * 95.0), grit((p + vec3f(0.0, 0.0, e)) * 95.0)) - grit(p * 95.0);
    n = normalize(geo - puff * 2.0 * close);
  }
  // 골에는 하늘빛이 덜 든다. 돌의 겉에 그린 이끼와 같은 빛깔에서 마루로 갈수록 밝다
  let hollow = smoothstep(0.0, 0.75, crest) * smoothstep(-0.05, 0.25, input.color.x + 0.1);
  let open = openness(p, geo) * mix(0.34, 1.0, hollow) * (0.55 + 0.6 * lumps);
  let deep = vec3f(0.042, 0.082, 0.014);
  let gold = vec3f(0.105, 0.125, 0.02);
  var base = mix(deep, gold, smoothstep(0.4, 0.68, gritFbm(p * 5.0 + 9.0))) * (0.15 + 0.85 * lumps + 0.8 * fuzz) * mix(0.68, 1.25, crest);
  base *= mix(1.35, 1.0, material.wet);
  let sun = GLOW * material.sky * material.sun * sunAt(p, geo, 5, 4.0) * max(dot(n, KEY) * 0.8 + 0.2, 0.0) * 2.5 * mix(0.35, 1.0, hollow);
  let bounce = vec3f(0.12, 0.16, 0.11) * material.sky * (0.75 - 0.25 * n.y);
  var color = base * (overcast(n) * open + bounce + sun + lantern(p, n));
  // 가장자리의 잔털
  let rim = pow(1.0 - clamp(dot(geo, -v), 0.0, 1.0), 3.0);
  color += base * overcast(geo) * open * rim * 0.9;
  // 잎 끝마다 맺힌 잔 물방울
  color += overcast(n) * open * 0.05 * material.wet * smoothstep(0.72, 0.9, fuzz) * smoothstep(0.3, 0.8, crest) * close;
  return vec4f(outputFromLinear(color), 1.0);
}
`;

export const CUSHION_MATERIAL: MaterialType = {
  name: 'pond.cushion',
  params: [...(PARAMS ?? []), { name: 'moss', type: 'f32', default: 1 }],
  textures: [GRIT_TEXTURE],
  vertex: ['position', 'normal', 'color'],
  shader: CUSHION,
  state: { cull: 'none', castShadow: false },
};
