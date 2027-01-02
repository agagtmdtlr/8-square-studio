import type { MaterialType } from '../../../../lib/render';
import { PLANT_KIND } from '../../objects/plantHeap';
import { AROUND, COMMON, PARAMS } from './courtyardMaterial';
import { GRIT, GRIT_TEXTURE } from './grit';
import { WET_LEAF } from './wetLeaf';

/**
 * 물 위로 자란 풀과 연잎 `pond.marsh` (모형은 `objects/marsh.ts`, docs/content/ripplePond.md "물 위로 자란 풀과 연잎").
 * 물 밑의 몫은 물속 그림(`underwater.ts`)이 그린다. 흔들림의 식이 그쪽과 같아야 물낯에서 줄기가 끊기지 않는다.
 */
const MARSH = /* wgsl */ `${COMMON}${AROUND}${WET_LEAF}${GRIT}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
  @location(3) uv: vec2f,
}

fn isPad(uvY: f32) -> bool {
  return uvY >= ${(PLANT_KIND.pad * 2).toFixed(1)};
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  var p = v.position;
  let t = material.clock;
  let bend = v.color.w * v.color.w;
  if (isPad(v.uv.y) && v.color.w < 0.5) {
    // 뜬 잎은 물결을 따라 부드럽게 오르내린다
    p.y += 0.0035 * sin(t * 1.7 + dot(p.xz, vec2f(5.1, 3.7))) + 0.0015 * sin(t * 3.9 + dot(p.xz, vec2f(-9.0, 12.0)));
  } else {
    let phase = dot(p.xz, vec2f(2.3, 1.7));
    p += vec3f(sin(t * 0.7 + phase) + 0.4 * sin(t * 1.9 + phase * 2.7), 0.0, cos(t * 0.6 + phase * 1.3) + 0.4 * sin(t * 1.6 + phase * 3.1)) * 0.011 * bend;
    // 물 위의 몫은 바람을 타고, 빗방울에 맞아 까딱인다
    let high = max(p.y, 0.0);
    let gust = sin(t * 0.8 + phase) + 0.5 * sin(t * 2.1 + phase * 2.3);
    p += vec3f(gust, -0.3 * abs(gust), gust * 0.6) * material.wind * 0.03 * high * smoothstep(0.0, 0.3, high);
    p.y += 0.02 * high * sin(t * 6.3 + phase * 9.0);
  }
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
  if (p.y < -0.004) { discard; }
  let v = normalize(p - eyeAt());
  let up = normalize(input.normal);
  let under = dot(up, v) > 0.0;
  let soft = select(up, -up, under);
  var across = normalize(vec3f(1.0, 0.0, 0.0) - soft * soft.x + vec3f(1e-5));
  let along = cross(soft, across);
  var base = input.color.rgb;
  var n = soft;
  var at = vec2f(input.uv.x * 0.01, input.uv.y * 0.3);
  var thick = 0.7;
  var pool = 0.0;
  let speck = grit(vec3f(p.xz * 60.0, 3.0));
  if (isPad(input.uv.y)) {
    let d = vec2f(input.uv.x, (input.uv.y - ${(PLANT_KIND.pad * 2).toFixed(1)}) / 0.998 - 1.0) * vec2f(1.0, 1.0);
    let r = length(d);
    let a = atan2(d.y, d.x);
    at = p.xz;
    // 가운데에서 뻗어 나간 잎맥. 가장자리로 갈수록 둘로 갈라진다
    let spoke = abs(fract(a * 21.0 / 6.2832 + 0.5) - 0.5) * 6.2832 / 21.0 * r;
    let fork = abs(fract(a * 42.0 / 6.2832 + 0.25) - 0.5) * 6.2832 / 42.0 * r;
    let vein = max(smoothstep(0.022, 0.0, spoke), 0.6 * smoothstep(0.016, 0.0, fork) * smoothstep(0.5, 0.75, r)) * smoothstep(0.04, 0.12, r);
    let blotch = gritFbm(vec3f(p.xz * 11.0, input.color.r * 90.0));
    base *= 0.8 + 0.5 * blotch;
    base = mix(base, base * vec3f(1.9, 1.55, 1.5), vein * 0.7);
    // 묵은 가장자리는 누렇게 마르고 점이 번진다
    let worn = smoothstep(0.8, 1.02, r + 0.5 * (blotch - 0.5)) * 0.75 + smoothstep(0.68, 0.76, grit(vec3f(p.xz * 26.0, 7.0))) * 0.35;
    base = mix(base, vec3f(0.15, 0.11, 0.035) * (0.5 + 0.8 * blotch), worn * 0.6);
    if (under) { base = mix(base, vec3f(0.13, 0.17, 0.085), 0.55); }
    let radial = normalize(vec3f(d.x, 0.0, d.y) + vec3f(1e-4));
    n = normalize(soft + radial * 0.10 * sin(r * 40.0 + blotch * 9.0) * 0.5 + (vec3f(speck, 0.5, grit(vec3f(p.xz * 60.0, 9.0))) - 0.5) * 0.35);
    thick = 0.8 + 0.8 * vein;
    // 깔때기의 가운데에 빗물이 고인다
    pool = select(0.0, smoothstep(0.235, 0.2, r + 0.14 * (blotch - 0.5)), input.color.w > 0.5 && !under);
  } else {
    let rib = 1.0 - smoothstep(0.0, 0.16, abs(input.uv.x));
    base *= (0.88 + 0.1 * sin(input.uv.x * 23.0)) * (0.7 + 0.5 * speck) * (1.0 + 0.3 * rib);
    // 물가의 밑동은 짙고 물때가 끼었다
    base *= mix(vec3f(0.45, 0.42, 0.4), vec3f(1.0), smoothstep(0.0, 0.09, p.y));
  }
  let open = mix(0.3, 1.0, openness(p, soft)) * mix(0.55, 1.0, smoothstep(0.0, 0.12, p.y + select(0.0, 0.12, isPad(input.uv.y))));
  base = mix(base, base * (0.62 + 1.4 * base), material.wet);
  let facing = dot(n, KEY);
  let sun = GLOW * material.sky * material.sun * sunAt(p, select(-n, n, facing > 0.0), 5, 3.0);
  let passed = sun * (max(-facing, 0.0) * 1.1 + 0.12) + overcast(-n) * 0.3 * open;
  var color = base * (overcast(n) * (0.1 + 0.9 * open) * 1.15 + sun * max(facing, 0.0) * 2.3 + lantern(p, n));
  color += (base * 1.3 + vec3f(0.01, 0.03, 0.004)) * leafThrough(thick) * 1.5 * material.glow * passed;
  let grain = length(fwidth(at));
  // 연잎의 겉은 물을 튕겨 막이 얇고 방울만 구른다
  let wetted = wetLeaf(color, base, p, v, n, soft, across, along, at, grain, open, sun);
  color = mix(color, wetted, select(0.75, 0.55, isPad(input.uv.y)));
  if (pool > 0.0) {
    // 고인 물은 은빛으로 하늘을 비추고 테두리가 짙다
    let wave = vec2f(grit(vec3f(p.xz * 45.0, material.clock * 2.0)), grit(vec3f(p.xz * 45.0 + 9.0, material.clock * 2.0))) - 0.5;
    let face = normalize(vec3f(wave.x * 0.25, 1.0, wave.y * 0.25));
    let f = 0.12 + 0.88 * pow(1.0 - clamp(dot(face, -v), 0.0, 1.0), 3.0);
    let water = mix(color * 0.7, surroundings(p, reflect(v, face), 0.05), f);
    color = mix(color, water * mix(0.5, 1.0, smoothstep(0.0, 0.5, pool * (2.0 - pool) - 0.3)), pool * material.wet);
  }
  return vec4f(outputFromLinear(color), 1.0);
}
`;

export const MARSH_MATERIAL: MaterialType = {
  name: 'pond.marsh',
  params: [...(PARAMS ?? []), { name: 'glow', type: 'f32', default: 1 }, { name: 'drops', type: 'f32', default: 1 }],
  textures: [GRIT_TEXTURE],
  vertex: ['position', 'normal', 'uv', 'color'],
  shader: MARSH,
  state: { cull: 'none' },
};
