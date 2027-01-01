import type { MaterialType } from '../../../../lib/render';

/**
 * 두 손 씬의 바닥 `hands.floor`: 둘레가 배경색으로 스며 수평선이 없는 스튜디오 바닥. 발밑에 빛 웅덩이가 있고 잔 얼룩이 거리를 느끼게 한다.
 */
export const FLOOR_MATERIAL: MaterialType = {
  name: 'hands.floor',
  params: [
    /** 바닥 색 (sRGB) */
    { name: 'color', type: 'vec3f', default: [0.4, 0.4, 0.4] },
    /** 빛 웅덩이의 반지름 (미터) */
    { name: 'pool', type: 'f32', default: 5 },
  ],
  vertex: ['position'],
  state: { castShadow: false },
  shader: /* wgsl */ `#import noise
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let world = modelMatrix(v) * vec4f(v.position, 1.0);
  return VertexOut(frame.viewProjection * world, world.xyz);
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world.xz;
  let away = length(p) / material.pool;
  let grain = (fbm2(p * 2.3) - 0.5) * 0.05 + (fbm2(p * 19.0) - 0.5) * 0.05 * exp(-away * 1.5);
  let lit = mix(0.72, 1.0, receivedShadow(input.world, vec3f(0.0, 1.0, 0.0)));
  let floorColor = material.color * (1.0 + grain) * lit;
  return vec4f(outputFromSrgb(mix(frame.background, floorColor, exp(-away * away))), 1.0);
}`,
};
