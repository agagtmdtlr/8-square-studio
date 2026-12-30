import type { MaterialType } from '../../../lib/render';

/**
 * 블록 밭의 재질 (한 가지로 통일, 2026-12-30 사용자 요청): 고운 점토 몸에, 틈 아래에서 올라온 빛이 이웃보다 솟은 옆면을 타고 번진다.
 * 인스턴스: `instanceData` = 이웃 블록 윗면 높이 (+x, −x, +z, −z), `instanceTag` = (제 윗면 높이, 틈 빛 세기).
 * 블록은 돌지 않으므로 법선이 곧 이웃의 방향이다.
 */
export const BLOCK_MATERIAL: MaterialType = {
  name: 'studio.block',
  params: [
    { name: 'base', type: 'vec3f', default: [0.6, 0.55, 0.48] },
    { name: 'glow', type: 'vec3f', default: [1, 0.55, 0.2] },
    { name: 'strength', type: 'f32', default: 1 },
    { name: 'reach', type: 'f32', default: 0.3 },
  ],
  vertex: ['position', 'normal'],
  shader: /* wgsl */ `#import color, noise

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) @interpolate(perspective, centroid) world: vec3f,
  @location(1) @interpolate(perspective, centroid) normal: vec3f,
  @location(2) @interpolate(perspective, centroid) local: vec3f,
  @location(3) @interpolate(flat) around: vec4f,
  @location(4) @interpolate(flat) own: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let world = modelMatrix(v) * vec4f(v.position, 1.0);
  var out: VertexOut;
  out.clip = frame.viewProjection * world;
  out.world = world.xyz;
  out.normal = normalMatrix(v) * vertexNormal(v);
  out.local = v.position;
  out.around = instanceData(v);
  out.own = instanceTag(v);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let n = normalize(input.normal);
  let toLight = normalize(frame.lightDirection);
  let toCamera = normalize(frame.cameraPosition - input.world);

  // 점토: 몸에 붙은 고운 알갱이와 넓은 얼룩. 픽셀보다 잘면 지운다
  let grainAt = vec3f(input.local.xz, input.local.y) * 46.0 + input.own.y * 17.0;
  let fade = clamp(1.4 - length(fwidth(grainAt)), 0.0, 1.0);
  let base = material.base * (1.0 + (valueNoise3(grainAt) - 0.5) * 0.12 * fade);

  // 네 옆: 그 방향을 보는 정도, 이웃 윗면보다 얼마나 위인지
  let facing4 = max(vec4f(n.x, -n.x, n.z, -n.z), vec4f(0.0));
  let above = vec4f(input.world.y) - input.around;
  let wall = exp(-max(above, vec4f(0.0)) / material.reach) + exp(-max(above, vec4f(0.0)) / (material.reach * 0.22)) * 1.3;
  // 윗면 가장자리: 틈에서 나와 이웃 벽에 부딪힌 빛이 낮은 블록 위로 조금 번진다
  let edge = max(vec4f(0.5 - input.local.x, 0.5 + input.local.x, 0.5 - input.local.z, 0.5 + input.local.z), vec4f(0.0));
  let sunk = smoothstep(vec4f(0.0), vec4f(0.45), input.around - vec4f(input.own.x));
  let bounce = exp(-edge / 0.16) * sunk * 0.55 + exp(-edge / 0.012) * 0.7;
  let lit = dot(wall, facing4) + dot(bounce, vec4f(1.0)) * max(n.y, 0.0);

  // 낮은 블록일수록, 벽 아래일수록 하늘이 덜 보인다
  let open = 1.0 - 0.5 * dot(exp(-max(above, vec4f(0.0)) / 0.5), facing4);
  let pit = 1.0 - 0.4 * dot(exp(-edge / 0.3) * sunk, vec4f(1.0)) * max(n.y, 0.0);
  let sun = max(dot(n, toLight), 0.0) * receivedShadow(input.world, n);
  let sky = mix(frame.groundColor, frame.skyColor, n.y * 0.5 + 0.5) * open * clamp(pit, 0.3, 1.0);
  let gloss = pow(max(dot(n, normalize(toLight + toCamera)), 0.0), 28.0) * sun * 0.12;
  let color = base * (frame.lightColor * sun + sky) + frame.lightColor * gloss + material.glow * lit * input.own.y * material.strength;
  return vec4f(outputFromLinear(color), 1.0);
}`,
};
