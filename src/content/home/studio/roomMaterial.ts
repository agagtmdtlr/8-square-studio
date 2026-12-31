import { SAMPLERS } from '../../../lib/gpu';
import type { MaterialType } from '../../../lib/render';

const map = (name: string) => ({ name, sampler: SAMPLERS.linearClamp });

/** 방 사진 첫 화면: 화면을 덮는 판 하나. 좌표 `p`는 원본 사진의 픽셀 */
export const ROOM_MATERIAL: MaterialType = {
  name: 'studio.room',
  params: [
    { name: 'view', type: 'vec4f' },
    { name: 'canvas', type: 'vec4f', default: [0, 0, 1, 1] },
    { name: 'eye0', type: 'vec4f', default: [0, 0, 1, 1] },
    { name: 'eye1', type: 'vec4f', default: [0, 0, 1, 1] },
    { name: 'cover0', type: 'vec4f', default: [1, 1, 1, 1] },
    { name: 'cover1', type: 'vec4f', default: [1, 1, 1, 1] },
    ...[0, 1].flatMap((s) => ['a', 'b', 'c'].map((r) => ({ name: `screen${s}${r}`, type: 'vec3f' as const }))),
    { name: 'pointer', type: 'vec2f' },
    { name: 'tap', type: 'vec2f' },
    { name: 'look', type: 'vec2f' },
    { name: 'near', type: 'f32' },
    { name: 'clock', type: 'f32' },
    { name: 'tapAge', type: 'f32', default: 99 },
    { name: 'lid', type: 'f32' },
    { name: 'fade0', type: 'f32' },
    { name: 'fade1', type: 'f32' },
  ],
  textures: ['plate', 'glow', 'vis', 'work0a', 'work0b', 'work1a', 'work1b'].map(map),
  vertex: ['position'],
  state: { depthWrite: false, depthCompare: 'always', cull: 'none', castShadow: false },
  shader: /* wgsl */ `
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.clip = vec4f(v.position.xy, 0.5, 1.0);
  out.at = vec2f(v.position.x, -v.position.y) * 0.5 + 0.5;
  return out;
}

fn monitorUv(p: vec2f, a: vec3f, b: vec3f, c: vec3f) -> vec2f {
  let q = vec3f(p, 1.0);
  return vec2f(dot(a, q), dot(b, q)) / dot(c, q);
}

/// 그림을 화면에 꽉 채우고 아주 천천히 흐르게 한다
fn drift(uv: vec2f, cover: vec2f, phase: f32) -> vec2f {
  let t = material.clock * 0.11 + phase;
  return (uv - 0.5) * cover * 0.92 + 0.5 + vec2f(sin(t), cos(t * 0.8)) * 0.028;
}

fn grainAt(p: vec2f) -> f32 {
  return fract(sin(dot(p, vec2f(12.9898, 78.233))) * 43758.5453) - 0.5;
}

/// 흰자·눈동자·반짝임. 색(rgb)과 덮는 정도(a)
fn eyeAt(p: vec2f, eye: vec4f, px: f32) -> vec4f {
  let d = (p - eye.xy) / eye.zw;
  let soft = px / eye.z;
  let r = length(d);
  let ball = 1.0 - smoothstep(1.0 - soft, 1.0 + soft * 0.5, r);
  // 눈꺼풀: 위에서 내려와 닫힌다
  let open = smoothstep(-soft, soft, d.y + 1.05 - 2.1 * material.lid);
  let shade = 0.62 - 0.3 * r * r - 0.16 * d.y;
  var c = vec3f(shade, shade * 0.97, shade * 0.92);
  let pupil = length((d - material.look * 0.44) * vec2f(1.0, 0.95));
  c = mix(c, vec3f(0.006), 1.0 - smoothstep(0.52 - soft, 0.52 + soft, pupil));
  let glint = length(d - material.look * 0.44 - vec2f(-0.17, -0.2));
  c = mix(c, vec3f(0.85), 1.0 - smoothstep(0.13 - soft, 0.13 + soft, glint));
  c = mix(vec3f(0.035, 0.032, 0.03), c, open);
  return vec4f(c, ball);
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = material.view.xy + input.at * material.view.zw;
  let px = material.view.z / frame.resolution.x;
  let uv = (p - material.canvas.xy) / material.canvas.zw;
  let plate = textureSample(plateTexture, plateSampler, uv).rgb;
  let glow = textureSample(glowTexture, glowSampler, uv).rgb * 4.0;
  let vis = textureSample(visTexture, visSampler, uv).r;

  let u0 = monitorUv(p, material.screen0a, material.screen0b, material.screen0c);
  let u1 = monitorUv(p, material.screen1a, material.screen1b, material.screen1c);
  let s0 = mix(
    textureSample(work0aTexture, work0aSampler, drift(u0, material.cover0.xy, 0.0)).rgb,
    textureSample(work0bTexture, work0bSampler, drift(u0, material.cover0.zw, 0.0)).rgb, smoothstep(0.0, 1.0, material.fade0));
  let s1 = mix(
    textureSample(work1aTexture, work1aSampler, drift(u1, material.cover1.xy, 2.0)).rgb,
    textureSample(work1bTexture, work1bSampler, drift(u1, material.cover1.zw, 2.0)).rgb, smoothstep(0.0, 1.0, material.fade1));
  let onLeft = p.x < 1660.0 && u0.x < 1.01;
  let picture = select(s1, s0, onLeft);
  let su = select(u1, u0, onLeft) - 0.5;
  var c = plate + picture * vis * (0.62 - 0.5 * dot(su, su));

  // 틈 빛: 글자를 따라 왼쪽에서 오른쪽으로 숨 쉬듯 지나가고, 마우스 곁과 누른 자리에서 밝아진다
  let t = material.clock;
  let wave = 0.5 + 0.5 * sin(p.x * 0.0028 + p.y * 0.0011 - t * 1.25);
  let breath = 0.5 + 0.5 * sin(p.x * 0.0011 - p.y * 0.002 - t * 0.47 + 1.7);
  let reach = material.canvas.z * 0.085;
  let hand = (p - material.pointer) / reach;
  let ring = (distance(p, material.tap) - material.tapAge * 1500.0) / 170.0;
  let lit = 0.34 + 0.85 * wave * wave * (0.55 + 0.45 * breath)
    + 1.25 * material.near * exp(-dot(hand, hand))
    + 1.8 * exp(-ring * ring) * exp(-material.tapAge * 1.6);
  c += glow * lit;

  let e0 = eyeAt(p, material.eye0, px);
  let e1 = eyeAt(p, material.eye1, px);
  c = mix(c, e0.rgb * 0.75, e0.a);
  c = mix(c, e1.rgb * 0.75, e1.a);

  // 밝은 곳만 눌러 하얗게 타지 않게 하고, 사진의 잡티를 얇게 움직인다
  c = select(c, 0.7 + 0.3 * (1.0 - exp(-(c - 0.7) / 0.3)), c > vec3f(0.7));
  let seed = floor(input.clip.xy) + floor(t * 12.0) * vec2f(17.0, 59.0) % vec2f(911.0);
  c *= 1.0 + grainAt(seed) * 0.09;
  return vec4f(outputFromLinear(max(c, vec3f(0.0))), 1.0);
}
`,
};
