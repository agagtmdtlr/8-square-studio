import type { MaterialType } from '../../../../lib/render';
import { AROUND, COMMON, PARAMS, SKIN_TEXTURES } from './courtyardMaterial';
import { WET_LEAF } from './wetLeaf';

/**
 * 스캔한 포기의 재질 `pond.plant` (docs/content/ripplePond.md "젖은 잎"). 모양은 모형과 그림의 A가 정하고, 빛은 잎 카드와 같은 식
 * (반대쪽에서 비친 빛 `leafThrough`, 물막과 방울 `wetLeaf`)에 실제로 가려진 하늘의 몫(`openness`)을 곱한다.
 * 꼭짓점 색: R 밝기, G 흔들리는 몫, B 그림 한 칸의 크기(m), A 포기 안에서 하늘이 보이는 몫 (`objects/scanPlants.ts`).
 */
const PLANT = /* wgsl */ `${COMMON}${AROUND}${WET_LEAF}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
  @location(3) uv: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  var p = v.position;
  let phase = dot(p, vec3f(0.9, 0.5, 0.7));
  let gust = sin(material.clock * 0.8 + phase) + 0.5 * sin(material.clock * 2.1 + phase * 2.3);
  // 빗방울에 맞은 잎은 잘게 까딱인다
  let nod = sin(material.clock * 5.3 + dot(p, vec3f(7.0, 3.0, 9.0))) * 0.25;
  p += vec3f(gust, 0.3 * gust + nod, gust * 0.6) * material.wind * 0.011 * v.color.g * v.color.g;
  out.world = p;
  out.normal = v.normal;
  out.color = v.color;
  out.uv = v.uv;
  out.clip = mirrored(p);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let photo = textureSample(mapTexture, mapSampler, input.uv);
  let relief = textureSample(surfaceTexture, surfaceSampler, input.uv).xyz;
  let cell = input.uv * vec2f(3.0, 2.0);
  let texel = length(fwidth(cell)) * 1024.0;
  let px = dpdx(p);
  let py = dpdy(p);
  let qx = dpdx(input.uv);
  let qy = dpdy(input.uv);
  // 멀어지면 밉에서 잎이 여위므로 자르는 문턱을 낮춘다
  if (photo.a < mix(0.5, 0.22, clamp(log2(max(texel, 1.0)) * 0.3, 0.0, 1.0))) { discard; }
  let v = normalize(p - eyeAt());
  let up = normalize(input.normal);
  let soft = select(up, -up, dot(up, v) > 0.0);
  // 그림의 두 축 (노멀 그림의 초록은 그림의 위쪽이다)
  let turn = sign(qx.x * qy.y - qy.x * qx.y);
  var across = (px * qy.y - py * qx.y) * turn;
  var along = (py * qx.x - px * qy.x) * turn;
  across = normalize(across - soft * dot(across, soft) + vec3f(1e-6));
  along = normalize(along - soft * dot(along, soft) + vec3f(1e-6));
  // 뒤집어 본 면에서는 요철도 뒤집힌다
  let slope = (relief.xy * 2.0 - 1.0) * material.leafBump * 1.35 * select(1.0, -1.0, dot(up, v) > 0.0);
  let n = normalize(soft + across * slope.x + along * slope.y);
  let open = input.color.a * relief.z * mix(0.3, 1.0, openness(p, soft));
  // 사진의 색을 살리되 비 오는 날의 짙은 초록으로 조금 옮긴다. 젖으면 살빛이 깊어진다
  var base = photo.rgb * vec3f(0.95, 1.35, 0.8) * input.color.r * 1.9;
  base = mix(base, base * (0.62 + 1.4 * base), material.wet);
  let facing = dot(n, KEY);
  let sun = vec3f(1.0, 0.93, 0.78) * material.sky * material.sun * sunAt(p, select(-n, n, facing > 0.0), 5, 3.0) * mix(0.5, 1.0, input.color.a) * relief.z;
  let thick = 0.55 + 0.9 * (1.0 - relief.z) + 0.5 * length(slope);
  let toward = pow(clamp(dot(v, normalize(KEY + n * 0.25)), 0.0, 1.0), 3.0);
  let passed = sun * (max(-facing, 0.0) * 1.1 + 0.12 + toward) + overcast(-n) * 0.3 * open;
  var color = base * (overcast(n) * (0.1 + 0.9 * open) * 1.15 + sun * max(facing, 0.0) * 2.3 + lantern(p, n));
  color += (base * 1.3 + vec3f(0.01, 0.03, 0.004)) * leafThrough(thick) * 1.7 * material.glow * passed;
  color = wetLeaf(color, base, p, v, n, soft, across, along, cell * input.color.b, texel / 1024.0 * input.color.b, mix(0.45, 1.0, open) * relief.z, sun);
  return vec4f(outputFromLinear(haze(color, p)), 1.0);
}

@fragment
fn fsDepth(input: VertexOut) {
  if (textureSample(mapTexture, mapSampler, input.uv).a < 0.4) { discard; }
}
`;

export const PLANT_MATERIAL: MaterialType = {
  name: 'pond.plant',
  params: [...(PARAMS ?? []), { name: 'leafBump', type: 'f32', default: 1 }, { name: 'glow', type: 'f32', default: 1 }, { name: 'drops', type: 'f32', default: 1 }],
  textures: SKIN_TEXTURES,
  vertex: ['position', 'normal', 'uv', 'color'],
  shader: PLANT,
  defines: ['CUTOUT'],
  depthFragment: { entry: 'fsDepth', when: 'CUTOUT' },
  state: { bucket: 'cutout', cull: 'none' },
};
