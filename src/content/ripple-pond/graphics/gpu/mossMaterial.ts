import type { MaterialType } from '../../../../lib/render';
import { AROUND, COMMON, PARAMS } from './courtyardMaterial';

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
