import { GRIT, GRIT_TEXTURE } from './grit';
import type { MaterialType } from '../../../../lib/render';
import { WALL } from '../../objects/layout';
import { COMMON, PARAMS, SKIN_PARAMS, SKIN_TEXTURES, WET_SURFACE } from './courtyardMaterial';
import { RIPPLES } from './pondMaterial';

const f = (v: number) => v.toFixed(3);

/** 바닥돌의 높낮이 (m): 스캔 높이 0과 1의 차이 */
const STONE_RISE = 0.046;

/** 바닥돌과 그 위의 물이 함께 쓰는 것: 바닥의 높이, 거울상 읽기, 바닥돌의 빛 */
const FLOOR = /* wgsl */ `
/// 튜닝 "바닥에 고인 물"이 바닥 전체를 올리고 내린 높이
fn floorLift() -> f32 {
  return (0.5 - material.puddles * smoothstep(0.0, 0.3, material.wet)) * 0.16;
}

/// 바닥에 비친 안뜰: 기운 만큼 밀린 자리를, 거친 만큼 흐린 밉으로 읽는다
fn mirrorAt(p: vec3f, d: vec3f, rough: f32) -> vec3f {
  let q = p + vec3f(d.x, -max(d.y, 0.02), d.z) * 4.0;
  let ray = q - frame.cameraPosition;
  let at = frame.cameraPosition.xz + ray.xz * (frame.cameraPosition.y / max(-ray.y, 1e-3));
  let kept = clamp(at, vec2f(${f(WALL.minX + 0.05)}, ${f(WALL.minZ + 0.05)}), vec2f(${f(WALL.maxX - 0.05)}, ${f(WALL.maxZ - 0.05)}));
  let clip = frame.viewProjection * vec4f(kept.x, 0.0, kept.y, 1.0);
  let uv = clip.xy / max(clip.w, 1e-3) * vec2f(0.5, -0.5) + 0.5;
  return sceneColorAt(clamp(uv, vec2f(0.002), vec2f(0.998)), rough * 8.0);
}

/// 바닥돌의 색: 돌마다 낀 이끼까지
${GRIT}
fn floorBase(p: vec3f, scan: Scan, blotch: f32) -> vec3f {
  let stone = mix(scan.color * material.tint, vec3f(0.07, 0.12, 0.035) * (0.5 + scan.height), smoothstep(0.5, 0.75, blotch) * 0.55);
  // 이음매와 파인 데에는 이끼가 차 있고, 물에 잠긴 데일수록 넓게 번진다
  let fuzz = grit(p * 120.0);
  let sunk = smoothstep(0.004, -0.02, p.y);
  let moss = smoothstep(0.5, 0.68, 0.62 * blotch + 0.3 * gritFbm(p * 9.0) + 0.55 * (0.5 - scan.height) + 0.13 * sunk + 0.05 * fuzz + 0.3 * (material.moss - 1.0)) * smoothstep(0.0, 0.3, material.moss);
  return mix(stone, vec3f(0.06, 0.115, 0.022) * (0.4 + 0.9 * fuzz), moss * 0.88);
}
`;

/**
 * 비에 젖은 바닥돌 (`pond.ground`, docs/content/ripplePond.md "젖은 바닥"): 넓은 기복을 가진 그물을 스캔 높이만큼 더 밀어, 돌은 솟고 이음매는 꺼진 실제 모형이다.
 * 물은 이 위에 따로 얹은 판(`pond.puddle`)이다. 젖은 돌은 뒤집어 그려 둔 안뜰을 읽어 (`readsScene`) 흐리게 비춘다.
 */
const SHADER = /* wgsl */ `${COMMON}${WET_SURFACE}${FLOOR}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let high = textureSampleLevel(surfaceTexture, surfaceSampler, v.position.xz * material.scale, 3.5).z;
  out.world = v.position + vec3f(0.0, floorLift() + (high - 0.5) * ${f(STONE_RISE)}, 0.0);
  out.normal = v.normal;
  out.clip = frame.viewProjection * vec4f(out.world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let dx = dpdx(p);
  let dy = dpdy(p);
  let up = vec3f(0.0, 1.0, 0.0);
  let scan = scanAt(p, up, dx, dy);
  let blotch = fbm3(p * 1.3);
  let open = openness(p, up) * (0.5 + 0.6 * scan.height);
  let wet = clamp(material.wet * (1.0 - 0.75 * sheltered(p)), 0.0, 1.0);
  // 물가의 돌은 물을 빨아올려 더 젖어 있다
  let shore = smoothstep(0.016, 0.0, p.y);
  let film = wet * max(0.3 * smoothstep(0.7, 0.25, scan.height + 0.6 * (blotch - 0.5)), 0.3 * shore);

  var slope = vec2f(0.0);
  if (film > 0.02) { slope += drizzle(p.xz, 0.13) * film * 0.25 * smoothstep(0.014, 0.005, length(dx) + length(dy)); }
  let tilt = normalize(input.normal);
  let bumpy = normalize(scan.normal + vec3f(tilt.x, 0.0, tilt.z));
  let n = normalize(mix(bumpy, tilt, film * 0.4) + vec3f(-slope.x, 0.0, -slope.y));

  let v = normalize(p - frame.cameraPosition);
  let r = reflect(v, n);
  // 잔 요철마다 하늘을 조금씩 되비추는 젖은 돌의 윤기
  let sheen = vec3f(0.5, 0.6, 0.63) * material.sky * smoothstep(0.35, 0.95, r.y) * 0.5;
  let reflected = mirrorAt(p, r, mix(0.6, 0.25, film)) * 1.15 + sheen;
  let base = floorBase(p, scan, blotch) * mix(1.3, 0.72, shore * wet);
  return vec4f(outputFromLinear(wetLight(p, base, n, bumpy, keyFor(up), scan.lit * sunAt(p, up, 8, 4.5), wet, film, open, reflected)), 1.0);
}
`;

/**
 * 웅덩이의 물 (`pond.puddle`): 못과 같은 높이(y = 0)의 판이다. 바닥이 물 위로 솟은 데는 그리지 않아 돌의 생김새가 그대로 물가가 된다.
 * 시선이 수면에서 꺾여 바닥에 닿는 자리를 찾아 그 돌을 칠하고 (깊을수록 흐리다), 그 위에 뒤집어 그린 안뜰을 또렷하게 비춘다.
 * 물결은 못과 같은 버퍼에서 오고, 비친 것과 물속 바닥을 함께 흔든다.
 */
const PUDDLE = /* wgsl */ `${COMMON}${WET_SURFACE}${FLOOR}${RIPPLES}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) rise: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.world = v.position;
  out.rise = v.uv.x;
  out.clip = frame.viewProjection * vec4f(v.position, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let dx = dpdx(p);
  let dy = dpdy(p);
  let broad = input.rise + floorLift();
  let gx = dx.xz * material.scale;
  let gy = dy.xz * material.scale;
  let here = broad + (textureSampleGrad(surfaceTexture, surfaceSampler, p.xz * material.scale, gx, gy).z - 0.5) * ${f(STONE_RISE)};
  if (here > 0.0) { discard; }

  let fine = length(dx) + length(dy);
  let near = smoothstep(0.03, 0.008, fine);
  let ring = rwSplashes(p.xz, near);
  // 물가는 얕아 물결이 잦아든다
  let calm = smoothstep(0.0, 0.012, -here);
  let slope = (ring.yz * 1.25 + rwChop(p.xz, ring.w, near) * 0.9) * mix(0.25, 1.0, calm) + drizzle(p.xz, 0.13) * 0.2 * smoothstep(0.014, 0.005, fine);
  // 물은 돌에 닿은 끝에서 표면장력으로 말려 올라가, 물가를 따라 가는 빛줄기가 생긴다
  let bank = (textureSampleGrad(surfaceTexture, surfaceSampler, p.xz * material.scale, gx * 2.0, gy * 2.0).xy * 2.0 - 1.0) * smoothstep(0.006, 0.0005, -here) * smoothstep(0.012, 0.004, fine);
  let n = normalize(vec3f(-slope.x + bank.x * 1.6, 1.0, -slope.y + bank.y * 1.6));
  let v = normalize(p - frame.cameraPosition);

  // 수면에서 꺾인 시선이 바닥에 닿는 자리
  let down = refract(v, n, 0.75);
  let lean = down.xz / max(-down.y, 0.2);
  var deep = -here;
  for (var i = 0; i < 2; i++) {
    let q = (p.xz + lean * deep) * material.scale;
    deep = clamp(-(broad + (textureSampleGrad(surfaceTexture, surfaceSampler, q, gx, gy).z - 0.5) * ${f(STONE_RISE)}), 0.0, 0.2);
  }
  let bed = vec3f(p.x + lean.x * deep, -deep, p.z + lean.y * deep);
  let up = vec3f(0.0, 1.0, 0.0);
  let scan = scanAt(bed, up, dx, dy);
  // 물결의 마루가 빛을 모아 바닥에 밝은 줄을 드리운다
  let gather = 1.0 + clamp(ring.x * 14.0, -0.35, 0.8) * calm;
  let floorLight = wetLight(bed, floorBase(bed, scan, fbm3(bed * 1.3)), up, scan.normal, keyFor(up), scan.lit * sunAt(p, up, 8, 4.5) * gather, 1.0, 0.0, openness(p, up) * (0.5 + 0.6 * scan.height), vec3f(0.0));
  // 빗물에 풀린 흙빛: 시선이 물속을 지난 길이만큼 짙다
  let path = deep / max(-down.y, 0.3);
  let murk = vec3f(0.05, 0.058, 0.036) * material.sky * (0.4 + 0.6 * openness(p, up));
  let below = mix(murk, floorLight, exp(-path * vec3f(20.0, 17.0, 24.0)));

  let r = reflect(v, n);
  let fresnel = (0.1 + 0.9 * pow(1.0 - clamp(dot(n, -v), 0.0, 1.0), 1.7)) * mix(0.75, 1.0, calm);
  var color = mix(below, mirrorAt(p, r, 0.0) * 1.15, fresnel);
  // 물결 마루에 비치는 밝은 하늘빛 (못과 같다)
  color += vec3f(0.95, 1.0, 0.95) * material.sky * pow(max(dot(r, normalize(vec3f(0.15, 0.8, -0.55))), 0.0), 24.0) * smoothstep(0.05, 0.3, length(slope)) * 0.9 * openness(p, up);
  let to = normalize(LAMP_AT - p);
  color += vec3f(1.0, 0.5, 0.18) * pow(max(dot(normalize(to - v), n), 0.0), 220.0) * material.lamp / (0.4 + dot(LAMP_AT - p, LAMP_AT - p)) * 3.0;
  return vec4f(outputFromLinear(color), 1.0);
}
`;

const FLOOR_PARAMS: MaterialType['params'] = [
  ...PARAMS,
  ...SKIN_PARAMS,
  /** 고인 물의 양 (0이면 웅덩이가 없다) */
  { name: 'puddles', type: 'f32', default: 0.5 },
  { name: 'moss', type: 'f32', default: 1 },
];
const FLOOR_STATE: MaterialType['state'] = { bucket: 'transparent', blend: 'opaque', depthWrite: true, castShadow: false, readsScene: true };

/** 바닥돌 재질 타입 (이름 `pond.ground`) */
export const GROUND_MATERIAL: MaterialType = { name: 'pond.ground', params: FLOOR_PARAMS, textures: [...(SKIN_TEXTURES ?? []), GRIT_TEXTURE], vertex: ['position', 'normal'], state: { ...FLOOR_STATE, cull: 'none' }, shader: SHADER };

/** 웅덩이 재질 타입 (이름 `pond.puddle`) */
export const PUDDLE_MATERIAL: MaterialType = {
  name: 'pond.puddle',
  params: [...FLOOR_PARAMS, { name: 'reach', type: 'f32', default: 1 }, { name: 'chop', type: 'f32', default: 1 }],
  textures: [...(SKIN_TEXTURES ?? []), GRIT_TEXTURE],
  buffers: ['splashes'],
  vertex: ['position', 'uv'],
  state: { ...FLOOR_STATE, cull: 'none' },
  shader: PUDDLE,
};
