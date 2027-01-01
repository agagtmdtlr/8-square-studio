import type { MaterialType } from '../../../../lib/render';
import { DRIP_RATE } from '../../objects/eaves';

/**
 * 처마의 낙숫물 (`pond.drip`, docs/content/ripplePond.md "낙숫물"). 상태를 두지 않고 시계만으로 그린다: 띠의 한 점은 처마를 떠난 지 `tau`초 된 물이고,
 * 그 물이 떠난 때(`clock - tau`)로 방울을 가르므로 무늬가 저절로 중력만큼 빨라진다. 처마 가까이에서는 실처럼 이어지다 아래로 가며 방울로 끊긴다.
 * 바닥에 닿으면 작은 방울이 튄다. 물결은 `RainSplashes`가 같은 박자로 웅덩이에 더한다.
 */
export const DRIP_MATERIAL: MaterialType = {
  name: 'pond.drip',
  params: [
    { name: 'clock', type: 'f32', default: 0 },
    { name: 'brightness', type: 'f32', default: 1 },
    { name: 'amount', type: 'f32', default: 1 },
    { name: 'haze', type: 'f32', default: 1 },
    { name: 'tint', type: 'vec3f', default: [0.9, 0.95, 1] },
  ],
  vertex: ['position', 'normal', 'uv', 'color'],
  state: { bucket: 'transparent', blend: 'additive', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `
struct VertexOut {
  @builtin(position) clip: vec4f,
  /// x 가로 -1~1, y 처마를 떠난 지 지난 시간(초)
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) spout: vec4f,
  @location(2) @interpolate(flat) kind: f32,
  @location(3) shown: f32,
}

fn hash3(p: vec3f) -> vec3f {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yxx) * q.zyx);
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let fall = v.color.x;
  let push = vec3f(v.normal.x, 0.0, v.normal.z);
  var world = v.position;
  var along = vec3f(0.0, -1.0, 0.0);
  var size = 0.007;
  var shown = 1.0;
  if (v.normal.y < -0.5) {
    let tau = v.uv.y * fall;
    world += push * tau - vec3f(0.0, 4.9 * tau * tau, 0.0);
    // 바람에 흔들려 아래로 갈수록 조금 휜다
    world += vec3f(1.0, 0.0, 0.4) * sin(material.clock * 1.3 + v.color.z * 6.28 - tau * 3.0) * 0.02 * tau * tau;
    size = mix(0.007, 0.011, v.color.y);
    out.at = vec2f(v.uv.x, tau);
  } else {
    // 닿은 자리에서 튀어 오른 방울: 큰 방울 하나마다 새로 튄다
    let beat = (material.clock - fall) * ${(DRIP_RATE * 5).toFixed(2)} + v.color.z * 5.0;
    let h = hash3(vec3f(floor(beat) % 977.0, v.normal.y * 17.0 + 3.0, v.color.z * 911.0));
    let age = fract(beat) / ${(DRIP_RATE * 5).toFixed(2)};
    let turn = h.x * 6.2832;
    let speed = vec3f(cos(turn) * (0.15 + 0.5 * h.y), 0.7 + 0.9 * h.z, sin(turn) * (0.15 + 0.5 * h.y));
    world = vec3f(v.position.x, v.position.y - 4.9 * fall * fall, v.position.z) + push * fall + speed * age - vec3f(0.0, 4.9 * age * age, 0.0);
    along = normalize(speed - vec3f(0.0, 9.8 * age, 0.0));
    world += along * (v.uv.y - 0.5) * 0.022;
    shown = step(0.0, speed.y - 4.9 * age) * step(h.y * 0.7, v.color.y + 0.15) * step(0.0, beat);
    size = 0.006;
    out.at = vec2f(v.uv.x, v.uv.y);
  }
  let eye = frame.cameraPosition - world;
  let distance = length(eye);
  // 한 픽셀보다 가늘어지면 폭을 두고 그만큼 흐리게 한다
  let pixel = 2.0 * distance / (frame.projection[1][1] * frame.resolution.y);
  let width = max(size, pixel * 1.3);
  world += normalize(cross(along, eye) + vec3f(1e-6, 0.0, 0.0)) * v.uv.x * width * 0.5;
  out.shown = shown * size / width * smoothstep(0.15, 0.6, distance) * mix(1.0, exp(-max(distance - 14.0, 0.0) * 0.03 * material.haze) * 2.6, v.color.w);
  out.spout = v.color;
  out.kind = v.normal.y;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let edge = 1.0 - input.at.x * input.at.x;
  var light = 0.0;
  if (input.kind > -0.5) {
    light = edge * smoothstep(0.0, 0.3, input.at.y) * smoothstep(1.0, 0.7, input.at.y) * 0.6;
  } else {
    let tau = input.at.y;
    let phase = input.spout.z;
    // 이 물이 처마를 떠난 때. 지붕에 고인 만큼 물줄기가 굵어졌다 가늘어진다
    let left = material.clock - tau + phase * 40.0;
    let swell = 0.5 + 0.35 * sin(left * (0.5 + phase) + phase * 6.28) + 0.15 * sin(left * 2.7 + phase * 20.0);
    let flow = clamp(input.spout.y * (0.45 + 0.9 * swell) * material.amount, 0.0, 1.3);
    // 이어진 물줄기는 어느 만큼 떨어지면 끊긴다 (물이 많을수록 늦게)
    let whole = smoothstep(0.14 + 0.38 * flow, 0.04 + 0.2 * flow, tau) * smoothstep(0.12, 0.35, flow);
    let wobble = 0.75 + 0.25 * sin(left * 90.0 + phase * 50.0);
    let rate = 7.0 + 7.0 * phase;
    let beat = left * rate;
    let h = hash3(vec3f(floor(beat) % 977.0, phase * 613.0, 5.0));
    // 노출 시간만큼 늘어난 방울
    let gone = abs(fract(beat) - 0.35 - 0.3 * h.x) / (rate * 0.011 * (0.7 + 0.6 * h.y));
    let drop = smoothstep(1.0, 0.2, gone) * step(h.z, 0.12 + flow);
    light = edge * max(whole * wobble * 0.42, drop * (0.3 + 0.45 * h.y));
  }
  return vec4f(outputFromLinear(material.tint * light * input.shown * material.brightness), 0.0);
}
`,
};
