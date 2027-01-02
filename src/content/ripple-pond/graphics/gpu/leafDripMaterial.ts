import type { MaterialType } from '../../../../lib/render';

/**
 * 잎 끝의 물방울 (`pond.leaf-drip`, docs/content/ripplePond.md "잎 끝의 물방울"). 상태를 두지 않고 시계만으로 그린다:
 * 잎 끝에서 방울이 부풀다 무거워지면 떨어지고, 같은 자리에서 다음 방울이 다시 맺힌다.
 */
export const LEAF_DRIP_MATERIAL: MaterialType = {
  name: 'pond.leaf-drip',
  params: [
    { name: 'clock', type: 'f32', default: 0 },
    { name: 'brightness', type: 'f32', default: 1 },
    { name: 'amount', type: 'f32', default: 1 },
    { name: 'wind', type: 'f32', default: 1 },
    { name: 'tint', type: 'vec3f', default: [0.9, 0.95, 1] },
  ],
  vertex: ['position', 'normal', 'uv', 'color'],
  state: { bucket: 'transparent', blend: 'additive', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) kind: f32,
  @location(2) shown: f32,
}

fn hash3(p: vec3f) -> vec3f {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yxx) * q.zyx);
}

/// 잎 끝이 그때 있던 자리 (courtyardMaterial.ts LEAF의 흔들림과 같은 식)
fn swayed(p: vec3f, clock: f32) -> vec3f {
  let phase = dot(p, vec3f(0.9, 0.5, 0.7));
  let gust = sin(clock * 0.8 + phase) + 0.5 * sin(clock * 2.1 + phase * 2.3);
  return p + vec3f(gust, 0.35 * sin(clock * 3.1 + phase * 9.0), gust * 0.6) * material.wind * 0.032;
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let fall = v.normal.x;
  let kind = v.normal.y;
  let rate = v.normal.z;
  let beat = material.clock * rate + v.color.x;
  /// 마지막 방울이 떨어진 뒤 지난 시간
  let since = fract(beat) / rate;
  let h = hash3(vec3f(floor(beat) % 977.0, v.color.x * 613.0, 5.0));
  var world: vec3f;
  var along = vec3f(0.0, 1.0, 0.0);
  var half = vec2f(0.0055);
  var shown = step(v.color.y, material.amount * 0.5) * step(0.001, material.amount);
  if (kind < -1.5) {
    // 맺힌 방울: 부풀수록 아래로 처지고, 떨어지기 바로 앞에서 길게 늘어난다
    let full = fract(beat);
    let heavy = smoothstep(0.86, 1.0, full);
    half = vec2f(1.0 - 0.18 * heavy, 1.15 + 0.6 * heavy) * 0.0115 * (0.2 + 0.8 * pow(full, 0.55));
    world = swayed(v.position, material.clock) - vec3f(0.0, half.y * 0.85, 0.0);
  } else if (kind < -0.5) {
    // 떨어지는 방울: 제 무게로 빨라지고, 노출 시간만큼 늘어나 보인다
    world = swayed(v.position, material.clock - since) - vec3f(0.0, 0.008 + 4.9 * since * since, 0.0);
    half = vec2f(0.0042, 0.006 + 9.8 * since * 0.0055);
    shown *= step(since, fall);
  } else {
    let age = since - fall;
    let j = hash3(vec3f(kind * 17.0 + 3.0, h.x * 311.0, v.color.x * 911.0));
    let turn = j.x * 6.2832;
    let speed = vec3f(cos(turn) * (0.12 + 0.35 * j.y), 0.5 + 0.7 * j.z, sin(turn) * (0.12 + 0.35 * j.y));
    world = swayed(v.position, material.clock - since) - vec3f(0.0, 4.9 * fall * fall, 0.0) + speed * age - vec3f(0.0, 4.9 * age * age, 0.0);
    along = normalize(speed - vec3f(0.0, 9.8 * age, 0.0));
    half = vec2f(0.0028, 0.007);
    shown *= step(0.0, age) * step(0.0, speed.y - 4.9 * age) * 0.6;
  }
  let eye = frame.cameraPosition - world;
  let distance = length(eye);
  // 한 픽셀보다 작아지면 크기를 두고 그만큼 흐리게 한다
  let pixel = distance / (frame.projection[1][1] * frame.resolution.y);
  let drawn = max(half, vec2f(pixel * 1.9));
  // 매달린 방울은 멀리서도 반짝이는 점으로 남는다
  let thin = half.x / drawn.x;
  shown *= select(thin, sqrt(thin), kind < -1.5) * smoothstep(0.15, 0.5, distance);
  world += normalize(cross(along, eye) + vec3f(1e-6, 0.0, 0.0)) * v.uv.x * drawn.x + along * v.uv.y * drawn.y;
  out.at = v.uv;
  out.kind = kind;
  out.shown = shown;
  out.clip = select(vec4f(0.0, 0.0, 2.0, 1.0), frame.viewProjection * vec4f(world, 1.0), shown > 0.001);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  var q = input.at;
  var light = 0.0;
  if (input.kind < -1.5) {
    // 잎에 매달린 위쪽이 갸름하다
    q.x /= mix(1.0, 0.45, smoothstep(0.0, 1.0, q.y));
    let r = length(q);
    let body = smoothstep(1.0, 0.8, r);
    // 볼록 렌즈라 위의 하늘이 방울의 아래쪽에 뒤집혀 맺힌다
    let sky = smoothstep(0.35, -0.75, q.y) * (0.35 + 0.65 * smoothstep(0.2, 0.85, r));
    let spark = smoothstep(0.32, 0.05, length(q - vec2f(-0.3, 0.25)));
    light = body * (0.06 + 0.6 * sky + 0.9 * spark);
  } else {
    // 양 끝이 둥근 방울
    light = smoothstep(0.0, 0.7, 1.0 - q.x * q.x - q.y * q.y * q.y * q.y) * 0.55;
  }
  return vec4f(outputFromLinear(material.tint * light * input.shown * material.brightness), 0.0);
}
`,
};
