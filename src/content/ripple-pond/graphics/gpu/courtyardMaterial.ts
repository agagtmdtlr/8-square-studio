import type { MaterialType } from '../../../../lib/render';
import { KIND } from '../../objects/courtyard';
import { LAMP, TREES, WALL } from '../../objects/layout';

/**
 * 못을 두르는 안뜰의 재질 셋 (docs/content/ripplePond.md "안뜰"): 붙박이·줄기 `pond.solid`, 잎 카드 `pond.leaf`, 비 하늘 `pond.sky`.
 * 모두 `mirror`가 1이면 y를 뒤집어 물 밑에 한 벌 더 그린다. 물 재질(`pondMaterial.ts`)이 그 그림을 물결로 흔들어 읽는다.
 * 무늬와 명암은 뒤집기 전 자리로 셈해 실물과 비친 것이 같다. 흐린 날이라 빛은 하늘 반구와 석등뿐이다.
 */
const f = (v: number) => v.toFixed(3);

const COMMON = /* wgsl */ `
#import color, noise

fn mirrored(world: vec3f) -> vec4f {
  return frame.viewProjection * vec4f(world.x, select(world.y, -world.y, material.mirror > 0.5), world.z, 1.0);
}

/// 뒤집기 전 자리에서 본 눈 (비친 것은 물 밑에서 올려다본다)
fn eyeAt() -> vec3f {
  return frame.cameraPosition * vec3f(1.0, select(1.0, -1.0, material.mirror > 0.5), 1.0);
}

fn overcast(n: vec3f) -> vec3f {
  return mix(vec3f(0.2, 0.25, 0.2), vec3f(0.95, 1.0, 1.0), 0.5 + 0.5 * n.y) * material.sky;
}

/// 석등의 따뜻한 빛
fn lantern(p: vec3f, n: vec3f) -> vec3f {
  let to = vec3f(${LAMP.map(f).join(', ')}) - p;
  let d2 = dot(to, to);
  return vec3f(1.0, 0.5, 0.18) * material.lamp * (0.35 + 0.65 * max(dot(n, to) / sqrt(d2 + 1e-4), 0.0)) / (0.35 + d2 * 1.6);
}
`;

const SOLID = /* wgsl */ `${COMMON}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.world = v.position;
  out.normal = v.normal;
  out.color = v.color;
  out.clip = mirrored(v.position);
  return out;
}

fn cellHash(p: vec2f) -> f32 {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yzx + 33.33);
  return fract((q.x + q.y) * q.z);
}

/// 줄눈: 폭을 픽셀보다 가늘게 두지 않고 멀면 옅게 한다
fn joint(p: vec2f, w: vec2f, size: vec2f, width: f32) -> f32 {
  let edge = (vec2f(0.5) - abs(fract(p / size) - vec2f(0.5))) * size;
  let line = vec2f(1.0) - smoothstep(vec2f(width), vec2f(width) + max(w, vec2f(0.004)), edge);
  let thin = clamp(vec2f(width * 2.0) / max(w, vec2f(1e-5)), vec2f(0.0), vec2f(1.0));
  return max(line.x * thin.x, line.y * thin.y);
}

/// 나무 아래가 그늘진 몫 (1 = 트인 곳)
fn treeShade(p: vec3f) -> f32 {
  var trees = array<vec3f, ${TREES.length}>(${TREES.map((t) => `vec3f(${f(t.x)}, ${f(t.z)}, ${f(t.radius)})`).join(', ')});
  var open = 1.0;
  for (var i = 0; i < ${TREES.length}; i++) {
    let d = length(p.xz - trees[i].xy) / trees[i].z;
    open *= 1.0 - 0.5 * (1.0 - smoothstep(0.2, 1.3, d));
  }
  return mix(open, 1.0, smoothstep(2.6, 4.2, p.y));
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let w = fwidth(p);
  let n = normalize(input.normal);
  let kind = i32(input.color.w + 0.5);
  var base = input.color.rgb;
  let blotch = fbm3(p * 1.3);
  let grain = fbm3(p * 9.0);
  var wet = 0.0;
  // 담에 가까운 구석일수록 하늘이 덜 보인다
  let gap = min(min(p.x - ${f(WALL.minX)}, ${f(WALL.maxX)} - p.x), min(p.z - ${f(WALL.minZ)}, ${f(WALL.maxZ)} - p.z));
  var open = mix(0.62, 1.0, smoothstep(0.0, 2.2, gap + p.y * 0.55)) * treeShade(p);

  if (kind == ${KIND.wall}) {
    let q = select(vec2f(p.x, p.y), vec2f(p.z, p.y), abs(n.x) > 0.5);
    let size = vec2f(0.6, 0.6);
    let line = joint(q, select(w.xy, w.zy, abs(n.x) > 0.5), size, 0.012);
    let h = cellHash(floor(q / size) + n.xz * 17.0);
    base *= material.wall * (0.86 + 0.14 * h);
    // 갓돌에서 흘러내린 물때와 아래에서 올라온 이끼
    let streak = fbm3(vec3f(q.x * 5.0, q.y * 0.35, n.x * 7.0 + n.z * 3.0));
    let run = smoothstep(0.42, 0.72, streak) * (0.35 + 0.65 * smoothstep(0.8, 3.6, p.y));
    base = mix(base, base * vec3f(0.46, 0.53, 0.45), run * 0.55);
    let green = smoothstep(0.35, 0.85, blotch + 0.75 - p.y * 0.55);
    base = mix(base, vec3f(0.11, 0.2, 0.07) * (0.5 + grain), green * 0.72);
    base = mix(base, base * vec3f(0.4, 0.46, 0.4), line * 0.75);
    base *= 0.9 + 0.2 * grain;
    open *= 1.0 - 0.45 * smoothstep(3.1, 3.6, p.y);
    wet = 0.25;
  } else if (kind == ${KIND.paving}) {
    let size = vec2f(0.9, 0.6);
    let rowAt = floor(p.z / size.y);
    let q = vec2f(p.x + 0.45 * (rowAt - 2.0 * floor(rowAt * 0.5)), p.z);
    let line = joint(q, w.xz, size, 0.014);
    base *= 0.7 + 0.5 * cellHash(floor(q / size) + 3.0);
    base *= 0.75 + 0.5 * grain;
    base = mix(base, vec3f(0.07, 0.15, 0.04), max(line * 0.9, smoothstep(0.52, 0.75, blotch) * 0.6));
    wet = 0.8;
  } else if (kind == ${KIND.stone}) {
    base *= 0.65 + 0.7 * grain;
    base = mix(base, vec3f(0.1, 0.19, 0.06), smoothstep(0.46, 0.7, blotch * 0.7 + grain * 0.35) * 0.65);
    wet = 0.6;
  } else if (kind == ${KIND.soil}) {
    base = mix(base, vec3f(0.06, 0.13, 0.03), smoothstep(0.3, 0.6, grain)) * (0.6 + 0.8 * grain);
  } else if (kind == ${KIND.wood}) {
    base *= 0.55 + 0.9 * fbm3(vec3f(p.x * 22.0, p.y * 1.6, p.z * 22.0));
    wet = 0.3;
  } else if (kind == ${KIND.bark}) {
    base *= 0.5 + 1.0 * fbm3(vec3f(p.x * 16.0, p.y * 3.0, p.z * 16.0));
    base = mix(base, vec3f(0.08, 0.15, 0.04), smoothstep(0.4, 0.7, blotch + 0.25 - p.y * 0.1) * 0.6);
    open = mix(open, 0.45, smoothstep(2.4, 3.4, p.y));
  }

  var color = base * (overcast(n) * open + lantern(p, n));
  // 비에 젖은 윗면은 하늘을 비춘다
  let v = normalize(p - eyeAt());
  let gloss = 0.03 + 0.6 * pow(1.0 - clamp(dot(n, -v), 0.0, 1.0), 4.0);
  color = mix(color, vec3f(0.7, 0.76, 0.75) * material.sky * open, gloss * wet * max(n.y, 0.15) * (0.6 + 0.8 * blotch));
  if (kind == ${KIND.lamp}) { color = vec3f(1.0, 0.56, 0.2) * (0.5 + material.lamp * 1.1); }
  return vec4f(outputFromLinear(color), 1.0);
}
`;

const LEAF = /* wgsl */ `${COMMON}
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
  // 바람과 빗방울에 잎이 조금씩 흔들린다 (밑동보다 끝이 크게)
  let phase = dot(p, vec3f(0.9, 0.5, 0.7));
  let gust = sin(material.clock * 0.8 + phase) + 0.5 * sin(material.clock * 2.1 + phase * 2.3);
  p += vec3f(gust, 0.35 * sin(material.clock * 3.1 + phase * 9.0), gust * 0.6) * material.wind * (0.012 + 0.02 * v.uv.y);
  out.world = p;
  out.normal = v.normal;
  out.color = v.color;
  out.uv = v.uv;
  out.clip = mirrored(p);
  return out;
}

/// 밑동 a에서 b로 난 갸름한 잎: x 잎 안쪽 정도(0보다 크면 잎), y 가운데 맥에서 떨어진 정도
fn blade(p: vec2f, a: vec2f, b: vec2f, width: f32) -> vec2f {
  let d = b - a;
  let l = length(d);
  let t = dot(p - a, d) / (l * l);
  let off = abs(d.x * (p.y - a.y) - d.y * (p.x - a.x)) / l;
  let w = width * sqrt(max(t, 0.0)) * (1.0 - t) * 2.6;
  return vec2f(select(-1.0, (w - off) / width, t > 0.0 && t < 1.0), off / width);
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let shape = floor(input.uv.x / 4.0);
  let q = vec2f(input.uv.x - shape * 4.0 - 1.0, input.uv.y);
  var inside = -1.0;
  var rib = 1.0;
  if (shape < 0.5) {
    // 어긋난 잎 여덟 장과 끝의 한 장
    for (var i = 0; i < 9; i++) {
      let s = select(-1.0, 1.0, i % 2 == 0);
      let at = vec2f(0.0, 0.04 + 0.075 * f32(i));
      let tip = select(at + vec2f(s * (0.92 - 0.05 * f32(i)), 0.28), vec2f(0.0, 1.0), i == 8);
      let b = blade(q * vec2f(0.5, 1.0), at, tip * vec2f(0.5, 1.0), 0.085);
      if (b.x > inside) { inside = b.x; rib = b.y; }
    }
    if (abs(q.x) < 0.025 && q.y < 0.7) { inside = max(inside, 0.5); }
  } else if (shape < 1.5) {
    let b = blade(vec2f(q.x * 0.1, q.y), vec2f(0.0, -0.05), vec2f(0.0, 1.0), 0.07);
    inside = b.x;
    rib = b.y;
  } else {
    // 담쟁이: 세 갈래로 뾰족한 둥근 잎
    let c = vec2f(q.x, q.y * 2.0 - 0.85);
    let a = atan2(c.x, c.y);
    inside = 0.62 + 0.22 * cos(a * 3.0) + 0.1 * cos(a) - length(c);
    rib = abs(c.x);
  }
  if (inside <= 0.0) { discard; }
  let n = normalize(input.normal);
  let open = input.color.w;
  var base = material.leaf * input.color.rgb * (0.8 + 0.35 * smoothstep(0.05, 0.3, rib));
  // 겉잎은 빛이 비쳐 밝고 노란 초록, 속잎은 짙다
  base = mix(base * vec3f(0.75, 0.85, 0.9), base * vec3f(1.9, 1.45, 1.1), smoothstep(0.35, 1.0, open));
  var color = base * (overcast(n) * open * 1.7 + lantern(input.world, n));
  let v = normalize(input.world - eyeAt());
  color += vec3f(0.7, 0.78, 0.76) * material.sky * open * (0.015 + 0.1 * pow(1.0 - abs(dot(n, v)), 3.0));
  return vec4f(outputFromLinear(color), 1.0);
}
`;

const SKY = /* wgsl */ `${COMMON}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) dir: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.dir = v.position;
  out.clip = frame.viewProjection * vec4f(frame.cameraPosition + v.position * 90.0, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 수평선 아래는 위를 뒤집은 것이라, 물에 비칠 하늘을 따로 그리지 않는다
  let d = normalize(vec3f(input.dir.x, abs(input.dir.y), input.dir.z));
  let drift = vec2f(material.clock * 0.006, 0.0);
  let c = d.xz / (d.y + 0.35);
  let cloud = fbm3(vec3f(c * 1.5 + drift, 0.0)) * 0.65 + fbm3(vec3f(c * 4.0 + drift * 2.0, 4.0)) * 0.35;
  var color = mix(vec3f(0.8, 0.86, 0.85), vec3f(0.5, 0.58, 0.61), smoothstep(0.0, 0.9, d.y));
  color *= 0.72 + 0.62 * cloud;
  // 담 너머 안개에 잠긴 숲
  let flat = normalize(d.xz);
  for (var i = 0; i < 2; i++) {
    let k = f32(i);
    let ridge = 0.2 - 0.05 * k + 0.16 * fbm3(vec3f(flat * (2.6 + 1.5 * k), k * 5.0)) + 0.05 * fbm3(vec3f(flat * 22.0, d.y * 9.0 + k));
    let mist = mix(vec3f(0.5, 0.6, 0.55), vec3f(0.3, 0.41, 0.33), k) * (0.85 + 0.3 * fbm3(vec3f(flat * 14.0, d.y * 14.0)));
    color = mix(color, mist, (1.0 - smoothstep(ridge - 0.012, ridge + 0.012, d.y)) * 0.85);
  }
  return vec4f(outputFromLinear(color * material.sky), 1.0);
}
`;

const PARAMS: MaterialType['params'] = [
  /** 1이면 물 밑에 뒤집어 그린다 */
  { name: 'mirror', type: 'f32', default: 0 },
  { name: 'clock', type: 'f32', default: 0 },
  { name: 'sky', type: 'f32', default: 1 },
  { name: 'wind', type: 'f32', default: 1 },
  { name: 'lamp', type: 'f32', default: 1 },
  { name: 'wall', type: 'vec3f', default: [1, 1, 1] },
  { name: 'leaf', type: 'vec3f', default: [0.05, 0.16, 0.035] },
];

export const SOLID_MATERIAL: MaterialType = { name: 'pond.solid', params: PARAMS, vertex: ['position', 'normal', 'color'], shader: SOLID, state: { cull: 'none' } };
export const LEAF_MATERIAL: MaterialType = { name: 'pond.leaf', params: PARAMS, vertex: ['position', 'normal', 'uv', 'color'], shader: LEAF, state: { bucket: 'cutout', cull: 'none' } };
export const SKY_MATERIAL: MaterialType = { name: 'pond.sky', params: PARAMS, vertex: ['position'], shader: SKY, state: { cull: 'none', castShadow: false } };
export const COURTYARD_MATERIALS: readonly MaterialType[] = [SOLID_MATERIAL, LEAF_MATERIAL, SKY_MATERIAL];
