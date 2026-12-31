import type { MaterialType } from '../../../../lib/render';
import { SKY_TABLE_WGSL } from '../../../../lib/sky';

/**
 * Sponza gpu 길의 재질 타입 (docs/content/sponza.md "그리기 길"): 뚫린 지붕 위로 보이는 하늘 `sponza.sky`.
 * 맑은 하늘은 대기산란 표(`skyTable`, docs/lib/sky.md)를 읽고 해 원반을 더한다. 흐리면 비구름 색(높이^0.6 그러데이션)으로 넘어간다.
 * 하늘 구 안쪽(뒷면)을 깊이를 쓰지 않고 가장 먼저 그린다. 그림자·하늘 가림에는 들어가지 않는다.
 */
export const SKY_MATERIAL: MaterialType = {
  name: 'sponza.sky',
  params: [
    /** 비구름 꼭대기·지평선 빛 (선형, 밝기까지 곱한 값) */
    { name: 'cloudZenith', type: 'vec3f', default: [0.2, 0.25, 0.3] },
    { name: 'hdr', type: 'f32', default: 0 },
    { name: 'cloudHorizon', type: 'vec3f', default: [0.4, 0.45, 0.5] },
    /** 맑은 하늘 표에 곱하는 밝기 */
    { name: 'brightness', type: 'f32', default: 1 },
    { name: 'sunDirection', type: 'vec3f', default: [0, 1, 0] },
    /** 해 원반 반지름의 코사인 (안쪽 끝) */
    { name: 'sunInner', type: 'f32', default: 1 },
    { name: 'sunColor', type: 'vec3f', default: [1, 1, 1] },
    /** 해 원반 반지름의 코사인 (바깥 끝) */
    { name: 'sunOuter', type: 'f32', default: 1 },
    /** 1이면 지평선 아래에 위쪽 하늘의 거울상을 그린다 (젖은 바닥에 비치는 하늘) */
    { name: 'mirror', type: 'f32', default: 0 },
    /** 흐린 정도 0~1 */
    { name: 'cloudy', type: 'f32', default: 0 },
  ],
  buffers: ['skyTable'],
  vertex: ['position'],
  state: { cull: 'front', depthWrite: false, castShadow: false },
  shader: /* wgsl */ `#import color
${SKY_TABLE_WGSL}struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) local: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.clip = frame.viewProjection * modelMatrix(v) * vec4f(v.position, 1.0);
  out.local = v.position;
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  var dir = normalize(input.local);
  dir.y = select(dir.y, abs(dir.y), material.mirror > 0.5);
  let clear = skyRadiance(dir, material.sunDirection) * material.brightness;
  let cloud = mix(material.cloudHorizon, material.cloudZenith, pow(max(dir.y, 0.0), 0.6));
  let sun = smoothstep(material.sunOuter, material.sunInner, dot(dir, material.sunDirection));
  let sky = mix(clear, cloud, material.cloudy) + material.sunColor * sun * step(0.0, dir.y);
  // HDR 카메라가 없으면 화면 밝기로 부드럽게 누른다
  return vec4f(outputFromLinear(select(vec3f(1.0) - exp(-sky), sky, material.hdr > 0.5)), 1.0);
}
`,
};

export const SPONZA_TYPES: readonly MaterialType[] = [SKY_MATERIAL];
