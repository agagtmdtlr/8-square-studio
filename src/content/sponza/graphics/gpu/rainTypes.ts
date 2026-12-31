import type { MaterialType } from '../../../../lib/render';
import { GI_LOOKUP_WGSL } from '../../../../lib/gi';
import { pbrCoatMaterial } from '../../../../lib/shading/wgsl/materials';

/**
 * Sponza의 비 재질 타입 (docs/content/sponza.md "날씨"): 젖는 돌 `sponza.stone`, 물막에 비칠 거울상 `sponza.mirror`, 물막이 덮인 바닥 `sponza.floor`,
 * 빗줄기 `sponza.rain`, 바닥에 튀는 물 `sponza.splash`. 어디에 비가 닿는지는 모두 `rainOpen` 하나로 정해 서로 어긋나지 않는다.
 */

/** 간접광: 프로브에서 둘레 면이 튕긴 빛을 읽어 공용 PBR에 넘긴다 (docs/lib/gi.md) */
const BOUNCE = /* wgsl */ `
fn giProbe(i: u32) -> vec4f {
  return probesBuffer[i];
}
${GI_LOOKUP_WGSL}
fn bounceLight(world: vec3f, face: vec3f, n: vec3f) {
  if (material.giStrength > 0.0) {
    let grid = GiGrid(material.giMin, material.giSpacing, material.giSize);
    let front = giLight(world + face * 0.15, n, grid);
    var light = front.bounce;
    // 하늘 가림은 방향이 열여섯뿐이라 천 틈의 빛이 얼룩진다. 둘레 프로브가 본 하늘보다 훨씬 밝게는 두지 않는다
    coatSkyLimit = front.sky * 1.5 + 0.001;
    if (material.giThrough > 0.0) {
      // 천은 뒤쪽에서 받은 빛도 비쳐 보인다
      light += giLight(world - face * 0.15, -n, grid).bounce * material.giThrough;
    }
    coatBounce = vec4f(light * material.giStrength, 1.0);
  }
}
`;

const GI_PARAMS: NonNullable<Parameters<typeof pbrCoatMaterial>[0]['params']> = [
  { name: 'giMin', type: 'vec3f' },
  { name: 'giSpacing', type: 'f32', default: 1 },
  { name: 'giSize', type: 'vec3f', default: [1, 1, 1] },
  /** 0이면 프로브가 아직 없거나 껐다 (고른 땅 빛을 쓴다) */
  { name: 'giStrength', type: 'f32', default: 0 },
  /** 천: 뒤쪽 빛이 비치는 몫 */
  { name: 'giThrough', type: 'f32', default: 0 },
];

/**
 * 비가 닿는 자리: 하늘 가림 깊이 그림의 0번 방향이 곧장 위다 (`skyDirections`). 그 그림에서 이 자리 위에 아무것도 없으면 1, 지붕·처마·천이 있으면 0.
 * 깊이 그림이 아직 없으면 0이라 지붕 아래에 비가 새지 않는다.
 */
const RAIN_COVER = /* wgsl */ `
fn rainOpen(p: vec3f) -> f32 {
  if (occlusionData.params.x < 0.5) {
    return 0.0;
  }
  let clip = occlusionData.matrices[0] * vec4f(p, 1.0);
  let uv = clip.xy * vec2f(0.5, -0.5) + vec2f(0.5);
  if (any(uv < vec2f(0.0)) || any(uv > vec2f(1.0))) {
    return 1.0;
  }
  return textureSampleCompareLevel(skyOcclusionMap, shadowSampler, uv, 0, clip.z - 0.002);
}

/// 하늘에서 곧장 내려와 처음 닿는 면의 높이 (비가 부딪히는 자리). 아무것도 없으면 아주 낮은 값
fn rainGround(xz: vec2f) -> f32 {
  if (occlusionData.params.x < 0.5) {
    return -1000.0;
  }
  let base = occlusionData.matrices[0] * vec4f(xz.x, 0.0, xz.y, 1.0);
  let above = occlusionData.matrices[0] * vec4f(xz.x, 1.0, xz.y, 1.0);
  let uv = base.xy * vec2f(0.5, -0.5) + vec2f(0.5);
  if (any(uv < vec2f(0.0)) || any(uv >= vec2f(1.0))) {
    return -1000.0;
  }
  let size = vec2f(textureDimensions(skyOcclusionMap));
  let depth = textureLoad(skyOcclusionMap, vec2i(uv * size), 0, 0);
  if (depth >= 1.0) {
    return -1000.0;
  }
  return (depth - base.z) / (above.z - base.z);
}
`;

/** 젖은 돌: 어두워지고 매끈해지며, 낮은 자리에는 물이 고여 빗방울 물결이 인다 */
const WET = /* wgsl */ `#import noise
${RAIN_COVER}
/// 빗방울이 고인 물에 일으키는 물결의 기울기: 칸마다 제때 한 방울이 떨어져 고리가 퍼진다
fn rippleSlope(p: vec2f, time: f32, rain: f32) -> vec2f {
  var slope = vec2f(0.0);
  for (var layer = 0; layer < 2; layer++) {
    let q = p * (4.5 + 2.6 * f32(layer)) + vec2f(17.3, 5.1) * f32(layer);
    let cell = floor(q);
    let beat = time * 1.6 + hash(cell, 3.0 + f32(layer));
    let turn = floor(beat);
    let age = fract(beat);
    let seed = cell + turn * vec2f(7.0, 13.0);
    if (hash(seed, 9.0) > 0.25 + rain) {
      continue;
    }
    let center = vec2f(0.3) + 0.4 * vec2f(hash(seed, 5.0), hash(seed, 6.0));
    let away = q - cell - center;
    let dist = length(away);
    let behind = (dist - age * 0.3) * 38.0;
    let ring = sin(behind) * exp(-behind * behind * 0.09) * (1.0 - age) * (1.0 - age);
    slope += away / max(dist, 1e-3) * ring;
  }
  return slope;
}

struct Wetness {
  /// 물을 머금은 정도와 물이 고인 정도 0~1
  soak: f32,
  puddle: f32,
}

fn wetness(world: vec3f, normal: vec3f) -> Wetness {
  var w = Wetness(0.0, 0.0);
  if (material.wet <= 0.0 || normal.y < -0.1) {
    return w;
  }
  // 처마 끝 바로 아래는 튄 물이 조금 번지고, 그보다 안쪽은 마른 채다
  let p = world + normal * 0.12;
  let turn = hash(floor(world.xz * 60.0), 2.0) * 6.2831853;
  var open = 0.0;
  for (var i = 0; i < 12; i++) {
    let a = turn + f32(i) * 2.3999632;
    open += rainOpen(p + vec3f(cos(a), 0.0, sin(a)) * material.edge * sqrt((f32(i) + 0.5) / 12.0));
  }
  open = smoothstep(0.0, 0.7, open / 12.0);
  if (open <= 0.0) {
    return w;
  }
  let up = smoothstep(0.3, 0.85, normal.y);
  // 벽과 기둥은 빗물이 흘러내린 세로 줄로 조금만 젖는다
  let streaks = smoothstep(0.35, 0.8, valueNoise2(vec2f((world.x + world.z) * 5.0, world.y * 0.5)));
  // 처음에는 얼룩덜룩 젖고, 마를 때도 낮은 자리가 늦게 마른다
  let low = clamp(fbm2(world.xz * material.puddleScale + vec2f(3.1, 7.7)) / 0.9375, 0.0, 1.0);
  let patches = smoothstep(0.0, 0.45, material.wet * 1.5 - (1.0 - low) - 0.05);
  w.soak = open * patches * mix(0.5 * streaks, 1.0, up);
  let flatness = smoothstep(0.96, 0.995, normal.y);
  let level = material.puddle * smoothstep(0.5, 1.0, material.wet);
  w.puddle = open * flatness * smoothstep(1.0 - level, 1.18 - level, low + 0.12);
  return w;
}

/// 흐린 날에는 빛이 사방에서 고르게 와서, 젖지 않은 면에 비스듬히 비친 하늘이 하얀 테두리로 뜨지 않게 거칠게 본다
fn overcastSurface(surface: CoatSurface) -> CoatSurface {
  var s = surface;
  s.roughness = mix(s.roughness, max(s.roughness, 0.92), material.overcast);
  return s;
}

fn wetSurface(surface: CoatSurface, w: Wetness, world: vec3f, normal: vec3f) -> CoatSurface {
  var s = surface;
  s.base *= mix(1.0, material.darken, w.soak);
  s.roughness = mix(mix(s.roughness, min(s.roughness, material.wetRoughness), w.soak), 0.04, w.puddle);
  s.metallic *= 1.0 - w.puddle;
  var n = mix(surface.normal, normal, max(w.puddle, w.soak * 0.35));
  let dist = distance(world, frame.cameraPosition);
  let near = 1.0 - smoothstep(5.0, 14.0, dist);
  if (material.rain > 0.0 && normal.y > 0.95 && near > 0.0) {
    let slope = rippleSlope(world.xz, material.rainTime, material.rain) * material.ripple * near * (0.25 * w.soak + 0.75 * w.puddle);
    n += vec3f(slope.x, 0.0, slope.y);
  }
  s.normal = normalize(n);
  return s;
}
`;

const WET_PARAMS: NonNullable<Parameters<typeof pbrCoatMaterial>[0]['params']> = [
  /** 젖은 정도와 지금 내리는 비 0~1 (`Weather`), 물결 시각(초) */
  { name: 'wet', type: 'f32', default: 0 },
  { name: 'rain', type: 'f32', default: 0 },
  { name: 'rainTime', type: 'f32', default: 0 },
  /** 하늘이 흐린 정도 0~1 */
  { name: 'overcast', type: 'f32', default: 0 },
  { name: 'darken', type: 'f32', default: 0.55 },
  { name: 'wetRoughness', type: 'f32', default: 0.3 },
  { name: 'puddle', type: 'f32', default: 0.5 },
  { name: 'puddleScale', type: 'f32', default: 0.7 },
  { name: 'ripple', type: 'f32', default: 0.2 },
  { name: 'reflection', type: 'f32', default: 1 },
  { name: 'edge', type: 'f32', default: 0.15 },
];

/** 모델의 모든 재질: 공용 PBR에 젖는 막. 맑으면(`wet` 0) 공용 PBR과 같은 값이다 */
export const STONE_MATERIAL: MaterialType = pbrCoatMaterial({
  name: 'sponza.stone',
  params: [...WET_PARAMS, ...GI_PARAMS],
  buffers: ['probes'],
  coat: /* wgsl */ `${WET}${BOUNCE}
fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  bounceLight(world, normal, surface.normal);
  if (material.wet <= 0.0 && material.overcast <= 0.0) {
    return surface;
  }
  return wetSurface(overcastSurface(surface), wetness(world, normal), world, normal);
}`,
});

/** 물막에 비칠 건물: 바닥(y = 0) 아래로 뒤집어 그린다. 바닥보다 낮은 부분은 뒤집으면 바닥 위로 나오므로 버린다 */
export const MIRROR_MATERIAL: MaterialType = pbrCoatMaterial({
  name: 'sponza.mirror',
  mirror: true,
  params: GI_PARAMS,
  buffers: ['probes'],
  coat: /* wgsl */ `${BOUNCE}
fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  if (world.y < 0.01) {
    discard;
  }
  bounceLight(world, normal, surface.normal);
  return surface;
}`,
});

const floor = pbrCoatMaterial({
  name: 'sponza.floor',
  params: [...WET_PARAMS, ...GI_PARAMS],
  buffers: ['probes'],
  coat: /* wgsl */ `${WET}${BOUNCE}
fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  bounceLight(world, normal, surface.normal);
  let w = wetness(world, normal);
  let s = wetSurface(overcastSurface(surface), w, world, normal);
  let film = smoothstep(0.0, 0.3, max(w.soak, w.puddle));
  if (film > 0.0) {
    // 물결과 돌결이 기운 만큼 비친 그림을 흔든다. 가까운 곳일수록 화면에서 크게 흔들린다
    let tilt = s.normal - normal;
    let moved = frame.viewProjection * vec4f(world + vec3f(tilt.x, 0.0, tilt.z) * 0.8, 1.0);
    let uv = moved.xy / max(moved.w, 1e-3) * vec2f(0.5, -0.5) + vec2f(0.5);
    let blur = s.roughness * 9.0;
    // 물은 곧장 내려다보면 바닥이 비치고 비스듬히 볼수록 거울이 된다. 젖기만 한 돌은 웅덩이보다 흐리게 비춘다
    let slant = 1.0 - max(dot(normal, normalize(frame.cameraPosition - world)), 0.0);
    let strength = material.reflection * mix(0.15, 1.0, slant * slant) * mix(0.6, 1.0, w.puddle);
    coatMirror = vec4f(sceneColorAt(clamp(uv, vec2f(0.001), vec2f(0.999)), blur) / max(material.exposure, 1e-3) * strength, film);
  }
  return s;
}`,
});

/**
 * 물막이 덮인 1층 바닥: 그때까지 그린 화면(뒷배경)에서 바닥 아래의 거울상을 읽어 비춘다. 불투명하지만 뒷배경을 읽으려면 뒤에 그려야 해 반투명 통에 둔다.
 * 비가 올 때만 `sponza.stone` 바닥 대신 그린다.
 */
export const FLOOR_MATERIAL: MaterialType = {
  ...floor,
  state: (material) => ({
    bucket: 'transparent',
    blend: 'opaque',
    depthWrite: true,
    readsScene: true,
    // 마른 바닥 대신이라 깊이 그림(그림자, 비가 닿는 자리)에도 그린다
    castShadow: true,
    cull: material.defines().some(([name, value]) => name === 'DOUBLE_SIDED' && value !== false) ? 'none' : 'back',
  }),
};

/** 카메라 둘레 상자로 되감는 자리와 해시 (빗줄기·튀는 물이 함께 쓴다) */
const AROUND_CAMERA = /* wgsl */ `#import hash
${RAIN_COVER}
fn wrap(x: vec3f, y: vec3f) -> vec3f {
  return x - y * floor(x / y);
}

fn random3(id: u32, salt: u32) -> vec3f {
  return vec3f(pcg3d(vec3u(id, id * 7u + 3u, salt))) / 4294967296.0;
}
`;

const DROP_STATE: MaterialType['state'] = { bucket: 'transparent', blend: 'alpha', depthWrite: false, cull: 'none', castShadow: false };

/** 빗줄기: 인스턴스마다 카메라 둘레 상자 안 해시 자리에서 떨어지는 가는 사각형. 머리나 꼬리가 지붕 아래면 그리지 않는다 */
export const RAIN_MATERIAL: MaterialType = {
  name: 'sponza.rain',
  params: [
    { name: 'boxMin', type: 'vec3f' },
    { name: 'fall', type: 'f32' },
    { name: 'boxSize', type: 'vec3f' },
    { name: 'fallJitter', type: 'f32' },
    { name: 'color', type: 'vec3f' },
    { name: 'width', type: 'f32' },
    { name: 'slant', type: 'vec2f' },
    { name: 'length', type: 'f32' },
    { name: 'opacity', type: 'f32' },
  ],
  vertex: ['position'],
  state: DROP_STATE,
  shader: /* wgsl */ `${AROUND_CAMERA}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) alpha: f32,
  @location(1) across: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let corner = v.position.xy;
  let seed = random3(v.instanceIndex, 1898u);
  // 떨어지는 빠르기 몫은 1/60 단위로 끊어, 떨어진 거리를 상자 높이의 60배에서 되감아도 튀지 않는다
  let jitter = fract(seed.x * 37.0 + seed.z * 11.0) * 2.0 - 1.0;
  let speed = floor(jitter * material.fallJitter * 60.0 + 0.5) / 60.0 + 1.0;
  let origin = frame.cameraPosition + material.boxMin;
  let local = wrap(seed * material.boxSize - vec3f(0.0, material.fall * speed, 0.0) - origin, material.boxSize);
  let head = origin + local;
  let along = normalize(vec3f(material.slant.x, 1.0, material.slant.y));
  let tail = head + along * material.length * speed;

  let toCamera = frame.cameraPosition - head;
  let dist = length(toCamera);
  let sideRaw = cross(along, toCamera);
  let side = sideRaw / max(length(sideRaw), 1e-4);
  // 먼 줄기는 넓히고 그만큼 옅게 해 가는 선이 깜빡이지 않게 한다
  let widen = 1.0 + dist * 0.22;
  let world = mix(head, tail, corner.y) + side * corner.x * material.width * 0.5 * widen;

  let radius = material.boxSize.x * 0.5;
  let flatDist = length(head.xz - frame.cameraPosition.xz);
  var out: VertexOut;
  out.alpha = rainOpen(head) * rainOpen(tail) * smoothstep(0.25, 1.0, dist) * (1.0 - smoothstep(radius * 0.65, radius, flatDist))
    * smoothstep(0.0, 0.8, local.y) * (1.0 - smoothstep(material.boxSize.y - 0.8, material.boxSize.y, local.y)) / sqrt(widen);
  out.across = corner;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  if (out.alpha <= 0.0) {
    // 지붕 아래의 줄기는 화면 밖으로 접는다
    out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  }
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let edge = 1.0 - input.across.x * input.across.x;
  let ends = smoothstep(0.0, 0.15, input.across.y) * (1.0 - smoothstep(0.3, 1.0, input.across.y));
  return vec4f(outputFromLinear(material.color), clamp(material.opacity * input.alpha * edge * ends, 0.0, 1.0));
}
`,
};

/** 튀는 물: 하늘에서 처음 닿는 면(바닥, 난간, 처마 위)에 잠깐 튀어 오르는 물방울 다섯. 지붕 아래 바닥은 처음 닿는 면이 아니라 튀지 않는다 */
export const SPLASH_MATERIAL: MaterialType = {
  name: 'sponza.splash',
  params: [
    { name: 'color', type: 'vec3f' },
    { name: 'opacity', type: 'f32' },
    { name: 'radius', type: 'f32' },
    { name: 'size', type: 'f32' },
    { name: 'time', type: 'f32' },
    { name: 'rate', type: 'f32', default: 3.2 },
  ],
  vertex: ['position'],
  state: DROP_STATE,
  shader: /* wgsl */ `${AROUND_CAMERA}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec2f,
  @location(1) alpha: f32,
  @location(2) age: f32,
  @location(3) @interpolate(flat) id: u32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let corner = v.position.xy;
  let beat = material.time * material.rate + random3(v.instanceIndex, 77u).x;
  let age = fract(beat);
  let seed = random3(v.instanceIndex, 200u + u32(floor(beat)) % 4096u);
  let size = vec3f(material.radius * 2.0, 1.0, material.radius * 2.0);
  let origin = vec3f(frame.cameraPosition.x - material.radius, 0.0, frame.cameraPosition.z - material.radius);
  let spot = origin + wrap(vec3f(seed.x, 0.0, seed.z) * size - origin, size);
  let ground = vec3f(spot.x, rainGround(spot.xz), spot.z);
  let toCamera = frame.cameraPosition - ground;
  let flatDist = length(toCamera.xz);
  let side = vec3f(toCamera.z, 0.0, -toCamera.x) / max(flatDist, 1e-3);
  let scale = material.size * (0.6 + 0.8 * seed.y);
  let world = ground + side * corner.x * scale + vec3f(0.0, corner.y * scale + 0.004, 0.0);
  var out: VertexOut;
  out.at = corner;
  out.age = age;
  out.id = v.instanceIndex;
  out.alpha = (1.0 - smoothstep(material.radius * 0.6, material.radius, flatDist)) * smoothstep(0.2, 0.6, length(toCamera));
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  if (out.alpha <= 0.0 || ground.y < -100.0) {
    out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  }
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  var cover = 0.0;
  for (var i = 0u; i < 5u; i++) {
    let r = random3(input.id * 5u + i, 31u);
    let speed = vec2f((r.x * 2.0 - 1.0) * 0.9, 1.6 + 1.6 * r.y);
    let drop = vec2f(speed.x * input.age, speed.y * input.age - 3.2 * input.age * input.age);
    cover = max(cover, 1.0 - smoothstep(0.03, 0.09 + 0.05 * r.z, distance(input.at, drop)));
  }
  // 닿는 순간의 낮은 물관
  let crown = vec2f(input.at.x / (0.15 + 0.6 * input.age), input.at.y / 0.12);
  cover = max(cover, (1.0 - smoothstep(0.5, 1.0, length(crown))) * (1.0 - smoothstep(0.0, 0.5, input.age)) * 0.6);
  return vec4f(outputFromLinear(material.color), cover * input.alpha * material.opacity * (1.0 - smoothstep(0.6, 1.0, input.age)));
}
`,
};

export const RAIN_TYPES: readonly MaterialType[] = [STONE_MATERIAL, MIRROR_MATERIAL, FLOOR_MATERIAL, RAIN_MATERIAL, SPLASH_MATERIAL];
