import type { MaterialType } from '../../../../lib/render';
import { KIND } from '../../objects/courtyard';
import { WET_LEAF } from './wetLeaf';
import { CLOUD_LOOKUP } from './rainClouds';
import { GRIT, GRIT_TEXTURE } from './grit';
import { MOSS_SHARE } from '../../objects/stoneMoss';
import { KEY, LAMP, TREES, WALL } from '../../objects/layout';
import { SEEP_CELL, SEEP_ROWS, SEEP_WIDTH } from '../../objects/wallWater';

/**
 * 못을 두르는 안뜰의 재질 셋 (docs/content/ripplePond.md "안뜰"): 붙박이·줄기 `pond.solid`, 잎 카드 `pond.leaf`, 비 하늘 `pond.sky`.
 * 모두 `mirror`가 1이면 y를 뒤집어 물 밑에 한 벌 더 그린다. 물 재질(`pondMaterial.ts`)이 그 그림을 물결로 흔들어 읽는다.
 * 무늬와 명암은 뒤집기 전 자리로 셈해 실물과 비친 것이 같다. 흐린 날이라 빛은 하늘 반구와 석등뿐이다.
 */
const f = (v: number) => v.toFixed(3);

export const COMMON = /* wgsl */ `
#import color, noise

fn mirrored(world: vec3f) -> vec4f {
  // 물 밑에 잠긴 부분은 뒤집으면 물 위로 올라와 실물과 겹치므로 물 바로 밑에 눌러 둔다
  return frame.viewProjection * vec4f(world.x, select(world.y, -max(world.y, 0.002), material.mirror > 0.5), world.z, 1.0);
}

/// 뒤집기 전 자리에서 본 눈 (비친 것은 물 밑에서 올려다본다)
fn eyeAt() -> vec3f {
  return frame.cameraPosition * vec3f(1.0, select(1.0, -1.0, material.mirror > 0.5), 1.0);
}

/// 비구름을 지나온 해의 빛. 해가 두꺼운 구름에 가려 따뜻한 기운이 없고, 구름과 거의 같은 빛깔이다
const GLOW = vec3f(0.84, 0.95, 1.0);

fn overcast(n: vec3f) -> vec3f {
  return mix(vec3f(0.19, 0.24, 0.24), vec3f(0.96, 1.12, 1.2), 0.5 + 0.5 * n.y) * material.sky;
}

/// 담 너머에 고인 안개의 빛깔 (지평선의 하늘과 같다)
const MIST = vec3f(0.43, 0.52, 0.55);
/// 담 너머의 것은 멀수록 안개에 묻힌다. 안개는 자리마다 짙기가 다르고 천천히 흐른다
fn haze(color: vec3f, p: vec3f) -> vec3f {
  if (material.outland < 0.5) { return color; }
  let away = length(p.xz - frame.cameraPosition.xz);
  let q = vec3f(p.x * 0.05 + material.clock * 0.03, p.y * 0.11, p.z * 0.05);
  let bank = 0.65 * valueNoise3(q) + 0.35 * valueNoise3(q * 2.7);
  let thick = max(away - 14.0, 0.0) * 0.016 * material.haze * (0.45 + 1.1 * bank) * mix(1.35, 0.75, smoothstep(3.0, 14.0, p.y));
  return mix(MIST * material.sky, color, exp(-thick));
}

/// 구름 뒤의 해가 있는 쪽. 하늘이 고르게 희기만 하면 요철에 그늘이 지지 않아, 이쪽이 조금 더 밝다
const KEY = vec3f(${KEY.map(f).join(', ')});
/// 면이 받는 밝은 쪽: 해를 등진 담은 마주 본 담이 되비춘 빛을 비스듬히 받는다
fn keyFor(geo: vec3f) -> vec3f {
  let flat = vec3f(geo.x, 0.0, geo.z);
  return normalize(KEY - 2.0 * min(dot(KEY, flat), 0.0) * flat);
}

/// 구름 사이로 드는 빛이 나무·담·잎에 가려지지 않은 몫. 해가 구름에 번져 있어 그림자의 가장자리가 무르다.
/// 해를 등진 면은 마주 본 담이 되비춘 빛을 조금 받는다 (keyFor)
fn sunAt(p: vec3f, geo: vec3f, most: i32, wide: f32) -> f32 {
  // 담 너머는 그림자 지도에 들지 않는다
  if (material.outland > 0.5) { return 0.75 * smoothstep(-0.2, 0.6, dot(KEY, geo)); }
  let params = passData.shadowParams;
  // 물에 비친 것은 물결에 흔들려 번지므로 세 점이면 된다
  let taps = select(most, 3, material.mirror > 0.5);
  if (params.x < 0.5) { return 1.0; }
  let clip = passData.shadowMatrix * vec4f(p + geo * params.z, 1.0);
  let uv = clip.xy * vec2f(0.5, -0.5) + 0.5;
  var lit = 0.0;
  for (var i = 0; i < taps; i++) {
    let a = f32(i) * 2.39996323;
    let r = sqrt((f32(i) + 0.5) / f32(taps)) * wide * params.w;
    lit += textureSampleCompareLevel(shadowMap, shadowSampler, uv + vec2f(cos(a), sin(a)) * r, clip.z - params.y);
  }
  return mix(0.32, lit / f32(taps), smoothstep(-0.05, 0.12, dot(KEY, geo)));
}

/// 석등의 따뜻한 빛
fn lantern(p: vec3f, n: vec3f) -> vec3f {
  let to = vec3f(${LAMP.map(f).join(', ')}) - p;
  let d2 = dot(to, to);
  return vec3f(1.0, 0.5, 0.18) * material.lamp * (0.35 + 0.65 * max(dot(n, to) / sqrt(d2 + 1e-4), 0.0)) / (0.35 + d2 * 1.6);
}
`;

/** 면을 둘러싼 것: 하늘이 보이는 몫과, 젖은 면이 비추는 안뜰 */
export const AROUND = /* wgsl */ `
/// 하늘이 보이는 몫: 담·나무·덤불·처마에 실제로 가려진 만큼 (하늘 아홉 쪽의 깊이 그림, SkyOcclusionFeature)
fn openness(p: vec3f, geo: vec3f) -> f32 {
  // 물에 비친 것은 흔들려 번지므로 높이로 어림한다. 담 너머는 탁 트였다
  if (material.outland > 0.5) { return mix(0.5, 1.0, smoothstep(-0.6, 0.7, geo.y)); }
  if (material.mirror > 0.5) { return mix(0.45, 0.85, smoothstep(0.1, 3.2, p.y)) * mix(0.75, 1.0, smoothstep(-0.2, 0.8, geo.y)); }
  return mix(0.22, 1.0, skyVisibility(p, geo));
}

/// 문의 처마 밑은 덜 젖는다
fn sheltered(p: vec3f) -> f32 {
  return smoothstep(1.75, 1.45, abs(p.x)) * smoothstep(6.0, 6.35, p.z) * step(p.y, 2.94);
}

const CROWNS = array<vec4f, ${TREES.length}>(${TREES.map((t) => `vec4f(${f(t.x + (t.lean?.[0] ?? 0))}, ${f(t.crown)}, ${f(t.z + (t.lean?.[1] ?? 0))}, ${f(t.radius)})`).join(', ')});

/// 튕긴 시선이 만나는 안뜰: 담, 나무, 흐린 하늘. 거칠수록 경계가 흐리다
fn surroundings(p: vec3f, d: vec3f, rough: f32) -> vec3f {
  let far = (select(vec2f(${f(WALL.minX)}, ${f(WALL.minZ)}), vec2f(${f(WALL.maxX)}, ${f(WALL.maxZ)}), d.xz > vec2f(0.0)) - p.xz) / select(d.xz, vec2f(1e-4), abs(d.xz) < vec2f(1e-4));
  let t = max(min(far.x, far.y), 0.0);
  let y = p.y + d.y * t;
  let soft = 0.15 + rough * (1.0 + t * 0.35);
  let sky = mix(vec3f(0.5, 0.59, 0.62), vec3f(0.4, 0.48, 0.52), clamp(d.y, 0.0, 1.0)) * material.sky;
  var out = mix(vec3f(0.09, 0.115, 0.11) * material.sky, sky, smoothstep(${f(WALL.height)} - soft, ${f(WALL.height)} + soft, y));
  for (var i = 0; i < ${TREES.length}; i++) {
    let to = CROWNS[i].xyz - p;
    let along = dot(to, d);
    if (along < 0.0) { continue; }
    let miss = length(to - d * along) / CROWNS[i].w;
    out = mix(out, vec3f(0.07, 0.12, 0.05) * material.sky, 0.8 * (1.0 - smoothstep(1.0 - 0.4 * soft, 1.0 + 0.4 * soft, miss)));
  }
  return out;
}
`;

/**
 * 스캔 재질과 젖은 표면 (붙박이 `pond.solid`와 바닥 `pond.ground`가 함께 쓴다).
 * 젖은 돌은 물이 스며 어두워지고, 물막이 낀 곳은 매끈해져 하늘과 담을 비춘다.
 */
export const WET_SURFACE = /* wgsl */ `
struct Scan {
  color: vec3f,
  normal: vec3f,
  height: f32,
  /// 요철에 가려지지 않고 밝은 쪽 빛을 받는 몫
  lit: f32,
}

/// 나뭇결이 누운 축 (0 x, 1 y, 2 z)과 그림을 잘게 펴는 몫. 부르기 전에 고친다
var<private> grainAxis: i32 = 1;
var<private> finer: f32 = 1.0;
/// 줄기가 누운 각과 눕는 축 (0 x, 2 z). 껍질의 결을 그만큼 돌려 붙인다
var<private> tilt: f32 = 0.0;
var<private> tiltAxis: i32 = 0;

/// 면이 보는 축에서 그림을 바로 펴 붙인다 (비스듬한 면은 세 축을 섞는다)
/// 그림의 높이만큼 안으로 파인 면을 시선이 뚫고 들어가 만나는 자리를 읽고 (Parallax Occlusion Mapping), 거기서 빛 쪽으로 가려졌는지 본다
fn scanAt(p: vec3f, n: vec3f, dx: vec3f, dy: vec3f) -> Scan {
  var w = pow(abs(n), vec3f(8.0));
  w /= w.x + w.y + w.z;
  var out = Scan(vec3f(0.0), vec3f(0.0), 0.0, 0.0);
  let eye = eyeAt() - p;
  let away = length(eye);
  let v = eye / away;
  let key = keyFor(n);
  // 멀거나 물에 비친 것은 파인 티가 나지 않으니 셈하지 않는다
  let carve = material.relief / finer * (1.0 - smoothstep(6.0, 10.0, away)) * step(material.mirror, 0.5);
  let s = material.scale * finer;
  for (var i = 0; i < 3; i++) {
    if (w[i] < 0.02) { continue; }
    var t = vec3f(1.0, 0.0, 0.0);
    var b = vec3f(0.0, 1.0, 0.0);
    if (i == 0) { t = vec3f(0.0, 0.0, 1.0); }
    if (i == 1) { b = vec3f(0.0, 0.0, 1.0); }
    if (grainAxis == 0 && i != 0) { t = b; b = vec3f(1.0, 0.0, 0.0); }
    if (grainAxis == 2 && i == 0) { t = vec3f(0.0, 1.0, 0.0); b = vec3f(0.0, 0.0, 1.0); }
    if (tilt != 0.0) {
      let lying = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), tiltAxis == 0);
      if (i == 1) {
        t = lying.zyx;
        b = lying;
      } else if (i != tiltAxis) {
        t = lying * cos(tilt) - vec3f(0.0, sin(tilt), 0.0);
        b = lying * sin(tilt) + vec3f(0.0, cos(tilt), 0.0);
      }
    }
    var uv = vec2f(dot(p, t), dot(p, b)) * s;
    let gx = vec2f(dot(dx, t), dot(dx, b)) * s;
    let gy = vec2f(dot(dy, t), dot(dy, b)) * s;
    var lit = 1.0;
    if (carve > 0.0005 && w[i] > 0.5) {
      let lod = log2(max(max(length(gx), length(gy)) * 1024.0, 1.0));
      let facing = max(abs(dot(v, n)), 0.22);
      let slide = -vec2f(dot(v, t), dot(v, b)) / facing * carve * s;
      let steps = mix(22.0, 9.0, facing);
      var depth = 0.0;
      var floorAt = 1.0 - textureSampleLevel(surfaceTexture, surfaceSampler, uv, lod).z;
      var before = floorAt;
      for (var k = 0; k < 22 && depth < floorAt; k++) {
        depth += 1.0 / steps;
        before = floorAt;
        floorAt = 1.0 - textureSampleLevel(surfaceTexture, surfaceSampler, uv + slide * depth, lod).z;
      }
      let over = depth - floorAt;
      let under = before - (depth - 1.0 / steps);
      depth = clamp(depth - over / max(over + under, 1e-4) / steps, 0.0, 1.0);
      uv += slide * depth;
      // 파인 자리에서 밝은 쪽으로 나가며 솟은 데에 걸리는지 본다
      let rise = vec2f(dot(key, t), dot(key, b)) / max(dot(key, n), 0.25) * carve * s;
      var block = 0.0;
      for (var k = 1; k <= 6; k++) {
        let out = f32(k) / 6.0 * depth;
        block = max(block, (depth - out) - (1.0 - textureSampleLevel(surfaceTexture, surfaceSampler, uv + rise * out, lod).z) - 0.03);
      }
      lit = 1.0 - 0.85 * smoothstep(0.0, 0.16, block);
    }
    let c = textureSampleGrad(mapTexture, mapSampler, uv, gx, gy).rgb;
    let m = textureSampleGrad(surfaceTexture, surfaceSampler, uv, gx, gy).xyz;
    let slope = (m.xy * 2.0 - 1.0) * material.bump;
    out.color += c * w[i];
    out.normal += (n + t * slope.x + b * slope.y) * w[i];
    out.height += m.z * w[i];
    out.lit += lit * w[i];
  }
  out.normal = normalize(out.normal);
  return out;
}

${AROUND}
/// 젖은 면에 떨어지는 잔방울: 작은 칸마다 제 박자로 퍼지는 고리의 기울기
fn drizzle(p: vec2f, size: f32) -> vec2f {
  let cell = floor(p / size);
  let h = fract(sin(vec3f(dot(cell, vec2f(127.1, 311.7)), dot(cell, vec2f(269.5, 183.3)), dot(cell, vec2f(419.2, 371.9)))) * 43758.5453);
  let beat = material.clock * (0.55 + 0.5 * h.z) + h.x * 7.0;
  let turn = fract(sin((floor(beat) + h.y * 31.0) * vec2f(12.9898, 78.233)) * 43758.5453);
  let age = fract(beat) * 2.5;
  if (age > 1.0) { return vec2f(0.0); }
  let d = p / size - cell - (0.3 + 0.4 * turn);
  let r = length(d);
  let x = (r - age * 0.3) / 0.05;
  return d / max(r, 1e-3) * sin(x * 2.2) * exp(-x * x) * (1.0 - age);
}

/// 젖은 면의 빛: 스민 물에 어두워진 바탕 위에 물막의 프레넬 반사를 얹는다. film 1이면 물이 덮은 것이다.
/// rough는 물막 아래 바탕의 요철 법선, lit은 요철에 가려지지 않은 몫
fn wetLight(p: vec3f, base: vec3f, n: vec3f, rough: vec3f, key: vec3f, lit: f32, wet: f32, film: f32, open: f32, reflected: vec3f) -> vec3f {
  let dark = mix(base, base * (0.26 + 0.6 * base), wet);
  let sun = GLOW * material.sky * material.sun * max(dot(rough, key), 0.0) * lit * 2.5;
  // 잎과 흙에 튕겨 그늘로 드는 푸르스름한 빛
  let bounce = vec3f(0.16, 0.2, 0.18) * material.sky * (0.75 - 0.25 * rough.y);
  let body = dark * (overcast(rough) * open * 0.95 + bounce + sun + lantern(p, rough));
  let v = normalize(p - eyeAt());
  let gloss = mix(0.45, 1.0, film) * wet;
  let fresnel = 0.04 + 0.94 * pow(1.0 - clamp(dot(n, -v), 0.0, 1.0), mix(3.0, 2.1, film));
  // 석등이 젖은 면에 길게 비친다
  let to = normalize(LAMP_AT - p);
  let hot = pow(max(dot(normalize(to - v), n), 0.0), mix(24.0, 220.0, film)) * material.lamp / (0.4 + dot(LAMP_AT - p, LAMP_AT - p));
  return mix(body, reflected, fresnel * gloss) + vec3f(1.0, 0.5, 0.18) * hot * gloss * mix(0.8, 3.0, film);
}
const LAMP_AT = vec3f(${LAMP.map(f).join(', ')});
`;

/** 담을 타고 흐르는 물 (`objects/wallWater.ts`가 칠한 길). 담의 겉(`KIND.wall`)만 부른다 */
const SEEP = /* wgsl */ `
struct Seep {
  /// 물이 덮은 몫과 둘레가 스며 젖은 몫
  cover: f32,
  damp: f32,
  /// 물의 겉이 기운 쪽 (담을 따라, 위로)
  slope: vec2f,
  /// 물결이 하늘을 되비춘 밝은 줄 0~1
  shine: f32,
}

fn seepMap(at: vec2f, side: f32, lod: f32) -> vec4f {
  let size = vec2f(${SEEP_WIDTH}.0, ${SEEP_ROWS * 4}.0);
  let row = clamp(at.y / ${SEEP_CELL}, 1.0, ${SEEP_ROWS - 1}.0) + side * ${SEEP_ROWS}.0;
  return textureSampleLevel(seepTexture, seepSampler, vec2f(at.x / ${SEEP_CELL}, row) / size, lod);
}

fn seepAt(p: vec3f, height: f32, texel: f32) -> Seep {
  // 가장 가까운 담: 뒤, 앞, 왼쪽, 오른쪽 (WALL_SIDES 차례)
  let gap = vec4f(p.z - (${f(WALL.minZ)}), ${f(WALL.maxZ)} - p.z, p.x - (${f(WALL.minX)}), ${f(WALL.maxX)} - p.x);
  let near = min(min(gap.x, gap.y), min(gap.z, gap.w));
  let side = select(select(select(3.0, 2.0, gap.z == near), 1.0, gap.y == near), 0.0, gap.x == near);
  let at = vec2f(select(p.x - (${f(WALL.minX)}), p.z - (${f(WALL.minZ)}), side > 1.5), p.y);
  let lod = clamp(log2(texel / ${SEEP_CELL}), 0.0, 3.0);
  let here = seepMap(at, side, lod);
  if (here.z < 0.01) { return Seep(0.0, 0.0, vec2f(0.0), 0.0); }
  // 물에 비친 것은 물결에 흔들려 번지므로 자리와 밝기만 둔다
  if (material.mirror > 0.5) { return Seep(smoothstep(0.25, 0.5, here.x * material.seep), here.z * min(material.seep, 1.0), vec2f(0.0), 0.35); }
  let id = here.y * 37.0;
  // 물은 굵어졌다 가늘어지며 내려간다. 무늬가 통째로 아래로 흐른다
  let pulse = smoothstep(0.25, 0.75, valueNoise3(vec3f(at.x * 6.0, at.y * 3.1 + material.clock * 1.5, id)));
  let q = vec3f(at.x * 70.0, at.y * 16.0 + material.clock * 6.5, id);
  let wave = valueNoise3(q);
  let e = ${SEEP_CELL};
  let side0 = seepMap(at + vec2f(e, 0.0), side, lod).x - seepMap(at - vec2f(e, 0.0), side, lod).x;
  let up0 = seepMap(at + vec2f(0.0, e), side, lod).x - seepMap(at - vec2f(0.0, e), side, lod).x;
  // 얇은 물은 솟은 돌기를 비켜 파인 데로 몰려 가장자리가 들쭉날쭉하다
  let thick = here.x * (0.62 + 0.5 * pulse) * material.seep + 0.4 * (0.5 - height) * smoothstep(0.0, 0.3, here.x);
  let slope = -vec2f(side0, up0) * 0.4 - vec2f(valueNoise3(q + vec3f(0.6, 0.0, 0.0)) - wave, 1.3 * (valueNoise3(q + vec3f(0.0, 0.6, 0.0)) - wave)) * 0.9;
  // 세로로 길게 늘어진 물결의 마루와, 두꺼운 가장자리의 테
  let streak = smoothstep(0.52, 0.86, 0.6 * wave + 0.4 * valueNoise3(vec3f(at.x * 150.0, at.y * 26.0 + material.clock * 9.0, id)));
  let rim = smoothstep(0.12, 0.5, length(vec2f(side0, up0))) * smoothstep(0.35, 0.7, valueNoise3(vec3f(at.x * 30.0, at.y * 9.0 + material.clock * 3.0, id + 9.0)));
  return Seep(smoothstep(0.2, 0.42, thick), here.z * min(material.seep, 1.0), slope, (streak + 0.35 * rim) * (0.35 + 0.65 * pulse));
}
`;

/** 돌의 금 (붙박이의 `KIND.stone`과 못의 물속 벽) */
export const CRACKS = /* wgsl */ `${GRIT}
/// 돌의 금: 돌을 여러 조각으로 나눈 경계 가운데 몇 줄만 벌어져 있다. (경계 쪽으로 기운 몫 xyz, 벌어진 몫 w)
fn crackAt(p: vec3f, size: f32, wide: f32, often: f32, texel: f32) -> vec4f {
  // 금이 끊긴 데는 더 셈하지 않는다
  let run = smoothstep(0.26, 0.56, grit(p * 4.3 + 11.0));
  if (run <= 0.0) { return vec4f(0.0); }
  // 경계가 자로 그은 듯하지 않게 크고 잘게 비튼다
  let bent = p + (vec3f(grit(p * 5.0), grit(p * 5.0 + 31.0), grit(p * 5.0 + 67.0)) - 0.5) * 0.16
    + (vec3f(grit(p * 34.0), grit(p * 34.0 + 31.0), grit(p * 34.0 + 67.0)) - 0.5) * 0.02;
  let q = bent / size;
  // 조각의 씨는 칸 가운데에서 많이 벗어나지 않아, 금이 날 만큼 가까운 둘은 늘 둘레 여덟 칸 안에 있다
  let home = floor(q - 0.5);
  var near = vec3f(9.0);
  var next = vec3f(9.0);
  var a = 0.0;
  var b = 0.0;
  var one = 81.0;
  var two = 81.0;
  for (var k = 0; k < 8; k++) {
    let o = vec3f(f32(k & 1), f32((k >> 1) & 1), f32(k >> 2));
    let id = home + o;
    let h = fract(sin(vec3f(dot(id, vec3f(127.1, 311.7, 74.7)), dot(id, vec3f(269.5, 183.3, 246.1)), dot(id, vec3f(113.5, 271.9, 124.6)))) * 43758.5453);
    let d = id + 0.25 + 0.5 * h - q;
    let m = dot(d, d);
    if (m < one) { two = one; next = near; b = a; one = m; near = d; a = h.x; }
    else if (m < two) { two = m; next = d; b = h.x; }
  }
  // 같은 두 조각 사이는 어디서나 같은 수라, 금이 처음부터 끝까지 이어진다
  if (fract((a + b) * 17.0) > often) { return vec4f(0.0); }
  let way = next - near;
  let far = (two - one) * 0.5 / max(length(way), 1e-3) * size;
  // 금은 가다가 가늘어지고 끊긴다
  // 조각의 끝만 스친 데는 동그란 고리로 보이므로 금을 내지 않는다
  let width = wide * smoothstep(0.46, 0.28, one) * run * (0.55 + 0.9 * grit(p * 23.0));
  let open = smoothstep(width + texel, width * 0.3, far) * min(width / (texel * 0.7 + 1e-5), 1.0);
  return vec4f(normalize(way) * smoothstep(width * 3.5 + texel, width * 0.5, far) * min(width / (texel + 1e-5), 1.0), open);
}
`;

const SOLID = /* wgsl */ `${COMMON}${WET_SURFACE}${SEEP}${CRACKS}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  var p = v.position;
  // 눈앞을 지나는 잔가지는 실처럼 가늘어져 시야를 막지 않는다
  if (abs(v.color.w - ${KIND.bark}.0) < 0.02 && material.outland < 0.5) { p -= normalize(v.normal) * 0.0042 * smoothstep(1.3, 0.5, length(p - eyeAt())); }
  out.world = p;
  out.normal = v.normal;
  out.color = v.color;
  out.clip = mirrored(p);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let dx = dpdx(p);
  let dy = dpdy(p);
  let geo = normalize(input.normal);
  let kind = i32(input.color.w + 0.5);
  if (kind == ${KIND.lamp}) { return vec4f(outputFromLinear(haze(vec3f(1.0, 0.5, 0.16) * select(1.0, 0.55, material.outland > 0.5) * (0.3 + material.lamp * mix(0.45, 1.3, exp(-40.0 * (p.y - LAMP_AT.y) * (p.y - LAMP_AT.y)))), p)), 1.0); }
  grainAxis = select(select(1, 2, kind == ${KIND.woodZ}), 0, kind == ${KIND.woodX});
  if (kind == ${KIND.bark} && input.color.w - f32(kind) < 0.02 && material.outland < 0.5) {
    // 손가락보다 가는 잔가지는 몇 픽셀이라 껍질의 무늬와 물막을 셈하지 않는다
    let bare = input.color.rgb * material.tint * 0.75;
    let lit = GLOW * material.sky * material.sun * max(dot(geo, KEY), 0.0) * sunAt(p, geo, 1, 1.0) * 2.0;
    return vec4f(outputFromLinear(haze(bare * (overcast(geo) * 0.7 + lit) + vec3f(0.48, 0.57, 0.6) * material.sky * 0.05 * max(geo.y, 0.0) * material.wet, p)), 1.0);
  }
  // 누운 줄기는 껍질의 결도 눕는다 (23도씩 끊어 돌리고, 바뀌는 자리는 얼룩으로 흩어 이음매를 숨긴다)
  let bark = kind == ${KIND.bark} || kind == ${KIND.barkZ};
  let lie = input.color.w - f32(kind);
  if (bark && lie > 0.02) {
    tiltAxis = select(0, 2, kind == ${KIND.barkZ});
    tilt = (floor((lie - 0.25) * 9.0 / 0.4 + grit(p * 23.0)) + 0.01) * 0.4;
  }
  // 구운 기와는 돌보다 결이 곱다
  if (kind == ${KIND.tile} && material.scale < 2.0) { finer = 2.6; }
  let scan = scanAt(p, geo, dx, dy);
  var base = scan.color * material.tint * mix(vec3f(1.0), input.color.rgb * 3.0, material.vary);
  var n = scan.normal;
  let blotch = gritFbm(p * 1.3);
  var open = openness(p, geo);
  let up = smoothstep(0.35, 0.85, geo.y);

  // 비를 바로 맞는 윗면은 흠뻑, 옆면은 흘러내린 자국만큼 젖는다
  let side = select(vec2f(p.x, p.y), vec2f(p.z, p.y), abs(geo.x) > 0.5);
  var dull = 0.0;
  // 물은 솟은 데를 비켜 파인 데로 흐르므로 자국의 가장자리가 요철을 따라 갈라진다
  let run = smoothstep(0.4, 0.68, 0.6 * gritFbm(vec3f(side.x * 3.2, side.y * 0.28, geo.x * 7.0 + geo.z * 3.0)) + 0.4 * gritFbm(vec3f(side.x * 11.0, side.y * 0.7, geo.x * 5.0 + geo.z * 9.0)) + 0.5 * (0.5 - scan.height));
  let splash = smoothstep(0.7, 0.05, p.y + 0.25 * blotch);
  var wet = max(up, max(run * 0.95, splash)) * (1.0 - 0.8 * sheltered(p));
  wet = clamp(wet * material.wet, 0.0, 1.0);
  // 물막: 윗면은 낮은 곳부터 고이고, 옆면은 젖은 자국을 따라 얇게 흐른다
  let trickle = smoothstep(0.45, 0.7, grit(vec3f(side.x * 24.0, side.y * 2.2 + material.clock * 1.1, geo.x * 5.0)));
  var film = wet * mix(run * (0.25 + 0.5 * trickle), smoothstep(0.8, 0.45, 0.45 * scan.height + 1.6 * (blotch - 0.5) + 0.3), up);

  if (kind == ${KIND.soil}) {
    // 흙은 물을 머금어 검고, 골에만 물이 고여 반짝인다. 둔덕은 부슬부슬해 물막이 없다
    let hollow = smoothstep(0.36, 0.27, p.y + 0.05 * (scan.height - 0.5));
    film = wet * 0.75 * hollow * smoothstep(0.62, 0.35, scan.height);
    wet *= mix(0.55, 1.0, hollow);
    base = mix(base * vec3f(1.3, 1.22, 1.12), base * vec3f(0.8, 0.72, 0.66), hollow);
    base = mix(base, vec3f(0.07, 0.115, 0.025) * (0.4 + scan.height), smoothstep(0.54, 0.7, gritFbm(p * 2.1 + 7.0) + 0.12 * (scan.height - 0.5)) * 0.65);
  } else if (kind == ${KIND.pebble}) {
    film *= 0.7;
  } else if (kind == ${KIND.wall}) {
    // 갓돌에서 흘러내린 물때와 밑에서 올라온 이끼
    base = mix(base, base * vec3f(0.5, 0.56, 0.47), run * smoothstep(0.4, 3.6, p.y) * 0.5);
    let green = smoothstep(0.45, 0.95, blotch + 0.7 - p.y * 0.5 + 0.3 * (0.5 - scan.height));
    base = mix(base, vec3f(0.1, 0.16, 0.045) * (0.45 + scan.height), green * 0.75);
  } else if (kind == ${KIND.tile}) {
    let moss = smoothstep(0.52, 0.74, blotch * 0.8 + gritFbm(p * 9.0) * 0.3 - 0.16 * (1.0 - up) + 0.1 * (0.5 - scan.height));
    base = mix(base, vec3f(0.08, 0.13, 0.035) * (0.4 + scan.height), moss * 0.6);
  } else if (kind == ${KIND.stone}) {
    let texel = max(length(dx), length(dy));
    let close = (1.0 - smoothstep(5.0, 9.0, length(p - eyeAt()))) * step(material.mirror, 0.5) * step(material.outland, 0.5);
    // 비바람에 바랜 얼룩과 잿빛 지의류
    base *= 0.72 + 0.6 * smoothstep(0.3, 0.7, gritFbm(p * 3.1 + 40.0));
    let crust = smoothstep(0.6, 0.66, grit(p * 13.0 + 5.0) * 0.7 + grit(p * 41.0) * 0.3 + 0.18 * (blotch - 0.5)) * (1.0 - 0.5 * scan.height);
    base = mix(base, vec3f(0.2, 0.23, 0.18) * (0.55 + 0.6 * scan.height), crust * 0.55);
    // 이끼: 꼭짓점에 적어 둔 몫(stoneMoss.ts)의 가장자리를 돌의 요철과 잔 무늬로 흩는다
    let share = clamp(fract(input.color.w + 0.25) - 0.25, 0.0, ${f(MOSS_SHARE)}) / ${f(MOSS_SHARE)};
    let lumps = grit(p * 62.0);
    let fuzz = grit(p * 190.0);
    let ragged = 0.75 * (gritFbm(p * 16.0) - 0.5) + 0.34 * (lumps - 0.5) + 0.2 * (fuzz - 0.5) + 0.5 * (0.5 - scan.height);
    let moss = smoothstep(0.46, 0.7, share + ragged + 0.6 * (material.moss - 1.0)) * smoothstep(0.0, 0.3, material.moss);
    if (close > 0.0 && material.cracks > 0.0 && moss < 0.95) {
      let big = crackAt(p, 0.38, 0.0036 * material.cracks, 0.26, texel);
      let hair = crackAt(p + 7.7, 0.16, 0.0013 * material.cracks, 0.12, texel);
      let gash = max(big.w, 0.75 * hair.w) * close * (1.0 - 0.8 * moss);
      n = normalize(n + (big.xyz * 0.9 + hair.xyz * 0.5) * close * (1.0 - 0.8 * moss));
      // 금 속은 그늘지고 흙때가 끼었다
      base = mix(base, base * vec3f(0.1, 0.1, 0.09), gash);
      open *= 1.0 - 0.75 * gash;
      dull = gash;
    }
    let deep = vec3f(0.05, 0.092, 0.015) * (0.15 + 1.0 * lumps + 0.75 * fuzz);
    let gold = vec3f(0.125, 0.14, 0.021) * (0.2 + 0.6 * lumps + 0.7 * fuzz);
    base = mix(base, mix(deep, gold, smoothstep(0.4, 0.68, gritFbm(p * 5.0 + 9.0))), moss * 0.93);
    if (close > 0.0 && moss > 0.0) {
      // 방석처럼 부푼 겉: 가까이에서만 기울기를 셈한다
      let e = 0.004;
      let puff = vec3f(grit((p + vec3f(e, 0.0, 0.0)) * 62.0), grit((p + vec3f(0.0, e, 0.0)) * 62.0), grit((p + vec3f(0.0, 0.0, e)) * 62.0)) - lumps;
      n = normalize(mix(n, geo, moss * 0.6) - puff * 4.2 * moss * close);
    }
    dull = max(dull, moss * 0.82);
  } else if (bark) {
    // 이끼는 밑동과, 누운 줄기의 비를 맞는 등에 앉는다
    let moss = smoothstep(0.4, 0.75, blotch + 0.25 - min(p.y, 2.5) * 0.1 + 0.4 * smoothstep(0.1, 0.8, geo.y) * step(0.02, lie) + 0.25 * (scan.height - 0.5));
    base = mix(base, vec3f(0.07, 0.125, 0.026) * (0.3 + 0.7 * scan.height + 0.5 * grit(p * 95.0)), moss * 0.75);
    dull = moss * 0.6;
  }

  var stream = Seep(0.0, 0.0, vec2f(0.0), 0.0);
  if (kind == ${KIND.wall} && material.seep > 0.0 && material.outland < 0.5) {
    stream = seepAt(p, scan.height, max(length(dx), length(dy)));
    wet = max(wet, max(min(stream.damp * 1.6, 1.0), stream.cover));
    film = max(film, stream.cover);
  }
  // 이끼와 금은 물막을 머금어 번들거리지 않는다
  film *= 1.0 - dull;
  let bumpy = n;
  n = normalize(mix(n, geo, film * 0.45));
  if (stream.cover > 0.0) {
    let along = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 0.0, 1.0), abs(geo.x) > abs(geo.z));
    n = normalize(n + (along * stream.slope.x + vec3f(0.0, stream.slope.y, 0.0)) * stream.cover);
  }
  if (up > 0.5 && film > 0.05) {
    let ring = drizzle(p.xz, 0.11) * film * 0.35 * smoothstep(0.012, 0.004, length(dx) + length(dy));
    n = normalize(n - vec3f(ring.x, 0.0, ring.y));
  }
  let v = normalize(p - eyeAt());
  let rough = mix(0.5, 0.06, film);
  let reflected = surroundings(p, reflect(v, n), rough) * mix(0.7, 1.0, open);
  var color = wetLight(p, base, n, bumpy, keyFor(geo), scan.lit * sunAt(p, geo, 8, 4.5), wet, film, open * (0.5 + 0.6 * scan.height), reflected);
  // 물줄기의 볼록한 겉이 위쪽 하늘을 되비춘 흰 줄
  color += overcast(n) * open * stream.cover * (0.06 + 0.75 * stream.shine);
  return vec4f(outputFromLinear(haze(color, p)), 1.0);
}
`;

const LEAF = /* wgsl */ `${COMMON}${AROUND}${WET_LEAF}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
  @location(3) uv: vec2f,
  @location(4) @interpolate(flat) pick: f32,
  @location(5) key: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  var p = v.position;
  // 바람과 빗방울에 잎이 조금씩 흔들린다 (밑동보다 끝이 크게)
  let phase = dot(p, vec3f(0.9, 0.5, 0.7));
  let gust = sin(material.clock * 0.8 + phase) + 0.5 * sin(material.clock * 2.1 + phase * 2.3);
  p += vec3f(gust, 0.35 * sin(material.clock * 3.1 + phase * 9.0), gust * 0.6) * material.wind * (0.012 + 0.02 * (v.uv.y - floor(v.uv.y * 0.5) * 2.0));
  out.world = p;
  out.normal = v.normal;
  out.color = v.color;
  // uv.y의 2로 나눈 몫은 해 쪽에서 오는 빛이 잎 사이로 들어오는 몫 (0~31)
  let step = floor(v.uv.y * 0.5);
  out.uv = vec2f(v.uv.x, v.uv.y - step * 2.0);
  out.key = step / 31.0;
  out.pick = v.color.r + v.color.w;
  out.clip = mirrored(p);
  // 좁은 버들잎은 아주 많다. 물에 비친 그림은 물결에 흔들려 번지므로 절반을 접어 둔다 (한 장의 꼭짓점은 색이 모두 같아 함께 접힌다)
  if (material.mirror > 0.5 && v.uv.x > 3.5 && v.uv.x < 6.5 && fract(v.color.r * 173.3) > 0.5) { out.clip = vec4f(0.0, 0.0, -1.0, 1.0); }
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 카드의 왼쪽 가장자리(4의 배수)에서 반올림으로 앞 칸을 읽으면 둘레에 검은 점선이 생기므로 1을 더해 나눈다
  let shape = floor((input.uv.x + 1.0) / 4.0);
  let q = vec2f(input.uv.x - shape * 4.0 - 1.0, input.uv.y);
  // 그림 한 장의 네 칸: 가지 셋과 담쟁이 잎 하나. 카드마다 다른 가지를 고른다
  let pick = floor(fract(input.pick * 91.7) * 3.0);
  let cell = select(vec2f(pick - 2.0 * floor(pick * 0.5), select(1.0, 0.0, pick > 1.5)), vec2f(1.0, 0.0), shape > 1.5);
  let at = clamp(vec2f(q.x * 0.5 + 0.5, q.y), vec2f(0.006), vec2f(0.994));
  let uv = (at + cell) * 0.5;
  let texel = fwidth(vec2f(q.x * 0.5, q.y)) * 512.0;
  let photo = textureSample(mapTexture, mapSampler, uv);
  // 멀어지면 밉에서 잎이 여위므로 자르는 문턱을 낮춘다
  var inside = photo.a - mix(0.5, 0.25, clamp(log2(max(texel.x, texel.y)) * 0.3, 0.0, 1.0));
  // 사진의 평균색으로 나눠, 잎 색은 튜닝이 정하고 사진은 잎맥과 얼룩만 준다
  var detail = photo.rgb / select(vec3f(0.176, 0.308, 0.054), vec3f(0.116, 0.186, 0.081), shape > 1.5);
  if (shape > 0.5 && shape < 1.5) {
    // 좁고 긴 풀잎은 식으로 그린다
    let t = q.y * 0.95 + 0.05;
    let wide = sqrt(t) * (1.0 - t) * 2.4;
    inside = wide - abs(q.x) * 1.3;
    detail = vec3f(0.75 + 0.35 * smoothstep(0.0, 0.25, abs(q.x))) * (0.94 + 0.1 * sin(q.x * 31.0)) * (0.72 + 0.4 * q.y);
  }
  // 늘어진 잎 속을 지날 때 눈앞을 가리는 잎은 얼룩으로 흩어 비킨다
  inside -= smoothstep(0.75, 0.3, length(input.world - eyeAt()) + 0.25 * fract(input.pick * 57.3)) * step(material.mirror, 0.5) * 2.0;
  if (inside <= 0.0) { discard; }
  // 카드의 두 축을 화면 미분에서 구해, 잎 하나하나의 기울기와 접힌 골·잎맥을 얹는다
  let v = normalize(input.world - eyeAt());
  let soft = normalize(input.normal);
  var n = select(soft, -soft, dot(soft, v) > 0.0);
  let px = dpdx(input.world);
  let py = dpdy(input.world);
  let qx = dpdx(q);
  let qy = dpdy(q);
  let turn = sign(qx.x * qy.y - qy.x * qx.y);
  var across = (px * qy.y - py * qx.y) * turn;
  var along = (py * qx.x - px * qy.x) * turn;
  across = normalize(across - n * dot(across, n) + vec3f(1e-6));
  along = normalize(along - n * dot(along, n) + vec3f(1e-6));
  var relief = textureSample(surfaceTexture, surfaceSampler, uv).xyz;
  if (shape > 0.5 && shape < 1.5) { relief = vec3f(0.5 - 0.3 * sign(q.x) * smoothstep(0.0, 0.12, abs(q.x)), 0.5, 1.0); }
  let slope = (relief.xy * 2.0 - 1.0) * material.leafBump;
  n = normalize(n + across * slope.x + along * slope.y);
  let open = input.color.w * mix(1.0, relief.z, min(material.leafBump, 1.0));
  var base = material.leaf * input.color.rgb * detail;
  // 겉잎은 빛이 비쳐 밝고 노란 초록, 속잎은 짙다
  base = mix(base * vec3f(0.6, 0.72, 0.8), base * vec3f(1.6, 1.35, 1.1), smoothstep(0.35, 1.0, open));
  base *= mix(1.0, 0.8, material.wet);
  // 몇 픽셀로 보이는 잎과 물에 비친 잎은 그늘과 물막을 거칠게 셈한다
  let far = material.mirror > 0.5 || distance(input.world, eyeAt()) > 5.5;
  // 밝은 쪽 빛. 등진 잎도 빛은 반대쪽 면에 닿으므로 그림자는 빛을 보는 면에서 읽는다
  let facing = dot(n, KEY);
  let sun = GLOW * material.sky * material.sun * sunAt(input.world, select(-n, n, facing > 0.0), select(5, 2, far), 3.0) * mix(0.4, 1.0, input.key) * relief.z;
  let front = max(facing, 0.0);
  // 잎을 지나온 빛: 반대쪽 면이 받은 햇빛과 하늘빛. 빛을 마주 보면 앞으로 흩어진 몫이 더해져 환해진다
  let body = select(select(0.5, 0.75, shape > 1.5), 0.4, shape > 0.5 && shape < 1.5);
  let thick = body + 0.9 * (1.0 - relief.z) + 0.6 * length(slope);
  let toward = pow(clamp(dot(v, normalize(KEY + n * 0.25)), 0.0, 1.0), 3.0);
  // 그림자 진 잎에도 겹친 잎을 여러 장 지나온 빛이 조금 스민다
  let seep = GLOW * material.sky * material.sun * (0.05 + 0.2 * input.key) * (0.3 + 0.7 * open) * relief.z;
  let passed = max(sun, seep) * (max(-facing, 0.0) * 1.1 + 0.15 + toward * 1.25) + overcast(-n) * (0.1 + 0.25 * open + 0.25 * open * open);
  // 땅에 떨어져 마른 잎은 빛을 비치지 않는다
  let dry = step(input.color.g, input.color.r);
  var color = base * (overcast(n) * open * (0.15 + 0.85 * open) * 1.15 + sun * front * 2.3 + lantern(input.world, n));
  color += (base + material.leaf * 0.35) * leafThrough(thick) * 1.9 * material.glow * passed * (1.0 - 0.85 * dry);
  // 젖은 잎: 물막이 하늘을 비추고 방울이 맺힌다. 마른 잎과 먼 잎은 방울을 셈하지 않는다
  if (far) {
    let r = reflect(v, n);
    let sky = mix(vec3f(0.09, 0.12, 0.07), vec3f(0.48, 0.57, 0.6), smoothstep(-0.05, 0.6, r.y)) * material.sky;
    let film = 0.78 * material.wet * mix(0.3, 1.0, smoothstep(-0.15, 0.35, soft.y));
    let fresnel = 0.1 + 0.9 * pow(1.0 - clamp(dot(n, -v), 0.0, 1.0), 4.0);
    color = mix(color, sky * mix(open, open * open, 0.5) * 0.75, min(fresnel * mix(0.35, 1.0, film) * 1.25, 0.9));
    return vec4f(outputFromLinear(haze(color, input.world)), 1.0);
  }
  color = wetLeaf(color, base, input.world, v, n, soft, across, along, q * 0.13 + input.pick, length(vec2f(length(qx), length(qy))) * 0.13, mix(open, open * open, 0.5) * 0.75, sun);
  return vec4f(outputFromLinear(haze(color, input.world)), 1.0);
}
`;

/** 그림자 지도에서 잎 모양대로 구멍을 낸다 */
const LEAF_DEPTH = /* wgsl */ `
@fragment
fn fsDepth(input: VertexOut) {
  let shape = floor((input.uv.x + 1.0) / 4.0);
  let q = vec2f(input.uv.x - shape * 4.0 - 1.0, input.uv.y);
  let pick = floor(fract(input.pick * 91.7) * 3.0);
  let cell = select(vec2f(pick - 2.0 * floor(pick * 0.5), select(1.0, 0.0, pick > 1.5)), vec2f(1.0, 0.0), shape > 1.5);
  let at = clamp(vec2f(q.x * 0.5 + 0.5, q.y), vec2f(0.006), vec2f(0.994));
  var inside = textureSample(mapTexture, mapSampler, (at + cell) * 0.5).a - 0.35;
  let t = q.y * 0.95 + 0.05;
  if (shape > 0.5 && shape < 1.5) { inside = sqrt(t) * (1.0 - t) * 2.4 - abs(q.x) * 1.3; }
  if (inside <= 0.0) { discard; }
}
`;

const SKY = /* wgsl */ `${COMMON}${CLOUD_LOOKUP}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) dir: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.dir = v.position;
  out.clip = frame.viewProjection * vec4f(frame.cameraPosition + v.position * 185.0, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 수평선 아래는 위를 뒤집은 것이라, 물에 비칠 하늘을 따로 그리지 않는다
  let d = normalize(vec3f(input.dir.x, abs(input.dir.y), input.dir.z));
  let cloud = cloudAt(d);
  var color = cloud.rgb + vec3f(0.66, 0.75, 0.79) * cloud.a;
  color = mix(color, MIST, exp(-d.y * 9.0));
  // 먼 산 세 겹: 골짜기에 안개가 고여 밑동이 묻히고, 가까운 산일수록 짙다
  let flat = normalize(d.xz);
  for (var i = 0; i < 3 && d.y < 0.36; i++) {
    let k = f32(i);
    let ridge = 0.235 - 0.055 * k + 0.2 * (fbm3(vec3f(flat * (2.3 + 1.3 * k), k * 5.0)) - 0.5) + 0.012 * fbm3(vec3f(flat * 46.0, k * 3.0));
    let bank = fbm3(vec3f(flat * 5.0 + vec2f(material.clock * 0.012, 0.0), d.y * 11.0 - material.clock * 0.006 + k * 4.0));
    let depth = ridge - d.y;
    let slope = mix(vec3f(0.5, 0.59, 0.59), vec3f(0.25, 0.34, 0.31), k * 0.5) * (0.86 + 0.28 * fbm3(vec3f(flat * 30.0, d.y * 42.0)));
    let buried = clamp(smoothstep(0.0, 0.2, depth) * 0.75 + 1.5 * (bank - 0.5), 0.0, 0.92);
    color = mix(color, mix(slope, MIST, buried), smoothstep(-0.003, 0.004, depth));
  }
  return vec4f(outputFromLinear(color * material.sky), 1.0);
}
`;

const SMOOTH = { wrap: 'repeat', filter: 'linear', mipmapFilter: 'linear', maxAnisotropy: 8 } as const;
/** 잎 그림 자리: 색과, 잎마다의 기울기·잎맥·서로의 그늘 */
export const LEAF_TEXTURES: MaterialType['textures'] = ['map', 'surface'].map((name) => ({ name, sampler: SMOOTH }));

export const PARAMS: MaterialType['params'] = [
  /** 1이면 물 밑에 뒤집어 그린다 */
  { name: 'mirror', type: 'f32', default: 0 },
  { name: 'clock', type: 'f32', default: 0 },
  { name: 'sky', type: 'f32', default: 1 },
  /** 구름 사이로 드는 빛의 세기 */
  { name: 'sun', type: 'f32', default: 1 },
  { name: 'wind', type: 'f32', default: 1 },
  { name: 'lamp', type: 'f32', default: 1 },
  { name: 'wall', type: 'vec3f', default: [1, 1, 1] },
  { name: 'leaf', type: 'vec3f', default: [0.05, 0.16, 0.035] },
  /** 비에 젖은 정도 (0이면 마른 안뜰) */
  { name: 'wet', type: 'f32', default: 1 },
  /** 1이면 담 너머의 것: 그림자 대신 어림한 빛을 받고 안개에 묻힌다 */
  { name: 'outland', type: 'f32', default: 0 },
  { name: 'haze', type: 'f32', default: 1 },
];
/** 스캔 그림을 붙이는 값: 1m에 그림 몇 장, 노멀의 세기, 색조, 꼭짓점 색을 얼마나 섞는가 */
export const SKIN_PARAMS: MaterialType['params'] = [
  { name: 'scale', type: 'f32', default: 1 },
  { name: 'bump', type: 'f32', default: 1 },
  /** 그림의 높이 0에서 1까지의 깊이 (m). 0이면 파지 않는다 */
  { name: 'relief', type: 'f32', default: 0 },
  { name: 'tint', type: 'vec3f', default: [1, 1, 1] },
  { name: 'vary', type: 'f32', default: 0 },
];
/** 스캔 그림 자리 (`skins.ts`) */
export const SKIN_TEXTURES: MaterialType['textures'] = ['map', 'surface'].map((name) => ({ name, sampler: SMOOTH }));

export const SOLID_MATERIAL: MaterialType = { name: 'pond.solid', params: [...PARAMS, ...SKIN_PARAMS, { name: 'seep', type: 'f32', default: 0 }, /* 돌의 이끼와 금 */ { name: 'moss', type: 'f32', default: 1 }, { name: 'cracks', type: 'f32', default: 1 }], textures: [...(SKIN_TEXTURES ?? []), GRIT_TEXTURE, { name: 'seep', sampler: { wrap: 'clamp-to-edge', filter: 'linear', mipmapFilter: 'linear' } }], vertex: ['position', 'normal', 'color'], shader: SOLID, state: { cull: 'none' } };
export const LEAF_MATERIAL: MaterialType = { name: 'pond.leaf', params: [...PARAMS, { name: 'leafBump', type: 'f32', default: 1 }, { name: 'glow', type: 'f32', default: 1 }, { name: 'drops', type: 'f32', default: 1 }], textures: LEAF_TEXTURES, vertex: ['position', 'normal', 'uv', 'color'], shader: LEAF + LEAF_DEPTH, defines: ['CUTOUT'], depthFragment: { entry: 'fsDepth', when: 'CUTOUT' }, state: { bucket: 'cutout', cull: 'none' } };
export const SKY_MATERIAL: MaterialType = { name: 'pond.sky', params: PARAMS, buffers: ['clouds'], vertex: ['position'], shader: SKY, state: { cull: 'none', castShadow: false } };
export const COURTYARD_MATERIALS: readonly MaterialType[] = [SOLID_MATERIAL, LEAF_MATERIAL, SKY_MATERIAL];
