import { Geometry } from '../../../../lib/geometry';
import type { MaterialType } from '../../../../lib/render';
import { HIT_SECONDS, RAIN_HITS } from './rainSplashes';

/** 빗방울 하나가 부서져 튀는 방울의 수와, 물막 왕관을 두르는 조각의 수 */
const BEADS = 8;
const CROWN = 20;

/**
 * 튀는 빗물 하나의 모형: `position.x` 방울 번호 (왕관은 -1), `position.yz` 띠의 가로 -1~1과 세로 0~1 (왕관은 둘레 0~1과 높이 0~1).
 * 자리와 움직임은 모두 셰이더가 정한다.
 */
export function splashGeometry(): Geometry {
  const position: number[] = [];
  const quad = (kind: number, u0: number, u1: number) => {
    for (const [u, v] of [[u0, 0], [u1, 0], [u1, 1], [u0, 0], [u1, 1], [u0, 1]]) position.push(kind, u, v);
  };
  for (let i = 0; i < BEADS; i++) quad(i, -1, 1);
  for (let i = 0; i < CROWN; i++) quad(-1, i / CROWN, (i + 1) / CROWN);
  return new Geometry('rain bursts').setAttribute('position', new Float32Array(position), 3);
}

/**
 * 딱딱한 면에 부서지는 빗방울 (`pond.burst`, docs/content/ripplePond.md "튀는 빗물"). `RainSplashes`가 적은 자리와 때(`hits`)를 읽어,
 * 얇은 물막이 왕관처럼 벌어졌다 꺼지고 잔방울이 포물선으로 흩어진다. 상태는 닿은 때 하나뿐이고 나머지는 지난 시간으로 셈한다.
 */
export const BURST_MATERIAL: MaterialType = {
  name: 'pond.burst',
  params: [
    { name: 'clock', type: 'f32', default: 0 },
    { name: 'brightness', type: 'f32', default: 1 },
    { name: 'amount', type: 'f32', default: 1 },
    { name: 'tint', type: 'vec3f', default: [0.9, 0.95, 1] },
  ],
  buffers: ['hits'],
  vertex: ['position'],
  state: { bucket: 'transparent', blend: 'additive', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `
struct VertexOut {
  @builtin(position) clip: vec4f,
  /// 방울: 가로 -1~1과 세로 0~1. 왕관: 둘레 0~1과 높이 0~1
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) kind: f32,
  @location(2) shown: f32,
}

fn hash3(p: vec3f) -> vec3f {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yxx) * q.zyx);
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let hit = hitsBuffer[v.instanceIndex];
  let age = material.clock - hit.w;
  let kind = v.position.x;
  out.at = v.position.yz;
  out.kind = kind;
  // 빗줄기가 닿은 것은 크게, 눈에 보이지 않던 가는 비는 작게 튄다
  let own = hash3(vec3f(hit.xz * 91.0, fract(hit.w) * 513.0));
  let size = select(0.45 + 0.45 * own.x, 1.1 + 0.5 * own.x, v.instanceIndex < ${RAIN_HITS}u);
  let distance0 = length(frame.cameraPosition - hit.xyz);
  let pixel = 2.0 * distance0 / (frame.projection[1][1] * frame.resolution.y);
  var world = hit.xyz;
  var shown = material.amount;
  if (kind < -0.5) {
    // 물막 왕관: 빠르게 벌어지며 솟았다가 0.1초 안에 꺼진다
    let t = age / (0.13 + 0.05 * size);
    let turn = v.position.y * 6.2831853;
    let lip = 0.8 + 0.25 * sin(turn * 5.0 + own.y * 6.28) * v.position.z;
    let wide = (0.008 + 0.038 * sqrt(max(t, 0.0))) * size * (1.0 + 0.45 * v.position.z);
    let tall = 0.036 * size * sin(3.1415927 * clamp(t, 0.0, 1.0)) * lip;
    world += vec3f(cos(turn) * wide, v.position.z * tall, sin(turn) * wide);
    shown *= step(t, 1.0) * (1.0 - t) * smoothstep(0.014, 0.006, pixel);
  } else {
    let h = hash3(vec3f(kind * 17.0 + 3.0, own.yz * 911.0));
    let turn = (kind + h.x) * ${((Math.PI * 2) / BEADS).toFixed(5)};
    let flat_ = (0.25 + 0.75 * h.y) * mix(0.7, 1.0, size);
    let speed = vec3f(cos(turn) * flat_, (0.5 + 0.95 * h.z) * sqrt(size), sin(turn) * flat_);
    let land = speed.y / 4.9;
    world += speed * age - vec3f(0.0, 4.9 * age * age, 0.0);
    let along = normalize(speed - vec3f(0.0, 9.8 * age, 0.0));
    let thick = 0.0042 + 0.0045 * h.y * size;
    let eye = frame.cameraPosition - world;
    let wide = max(thick, pixel * 1.25);
    world += along * (v.position.z - 0.5) * max(0.012 * size + 0.006, wide) + normalize(cross(along, eye) + vec3f(1e-6, 0.0, 0.0)) * v.position.y * wide * 0.5;
    shown *= step(age, land) * min(thick / wide * 1.5, 1.0);
  }
  out.shown = shown * smoothstep(0.15, 0.6, distance0);
  // 끝난 것은 한 점으로 접어 그리지 않는다
  out.clip = select(vec4f(0.0, 0.0, 2.0, 1.0), frame.viewProjection * vec4f(world, 1.0), hit.w > 0.0 && age >= 0.0 && age < ${HIT_SECONDS.toFixed(2)} && shown > 0.004);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  var light = 0.0;
  if (input.kind < -0.5) {
    // 얇은 막은 거의 비치고 위 가장자리만 빛난다
    light = 0.05 + 0.24 * smoothstep(0.45, 1.0, input.at.y);
  } else {
    let q = vec2f(input.at.x, input.at.y * 2.0 - 1.0);
    light = 0.5 * smoothstep(1.0, 0.15, dot(q, q));
  }
  return vec4f(outputFromLinear(material.tint * light * input.shown * material.brightness), 0.0);
}
`,
};
