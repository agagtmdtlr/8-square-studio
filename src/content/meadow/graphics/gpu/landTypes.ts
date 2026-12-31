import { GIANTS } from '../../objects/giants';
import type { MaterialType } from '../../../../lib/render';
import { AIR_PARAMS, MEADOW_SHADING } from './airShader';
import { f, ROAD_SHAPE, TERRAIN } from './terrainShader';

/** 땅과 풀을 비추는 텔레비전 수 (가까운 것부터) */
export const TV_LIGHTS = 6;

/** 땅과 풀이 같이 쓰는 값: 땅 색, 바람, 텔레비전 빛 */
const LAND_PARAMS = [
  ...AIR_PARAMS,
  { name: 'albedo', type: 'vec3f' },
  { name: 'saturation', type: 'f32', default: 1 },
  { name: 'windDir', type: 'vec2f', default: [1, 0] },
  { name: 'windStrength', type: 'f32' },
  { name: 'gustTravel', type: 'f32' },
  /** 자리(xyz)와 크기(w, 0이면 끝) */
  { name: 'tvPosition', type: 'vec4f', count: TV_LIGHTS },
  /** 화면이 향한 쪽(xyz) */
  { name: 'tvFacing', type: 'vec4f', count: TV_LIGHTS },
  { name: 'tvColor', type: 'vec4f', count: TV_LIGHTS },
] as const;

const LAND = /* wgsl */ `${ROAD_SHAPE}
const ROAD_COLOR = vec3f(0.24, 0.22, 0.185);
const DRY_TINT = vec3f(1.55, 1.22, 0.86);
const COOL_TINT = vec3f(0.62, 0.86, 0.95);

// 초원의 얼룩: 마른 곳, 축축한 곳
fn landTint(p: vec2f) -> vec3f {
  let a = valueNoise2(p * 0.021 + 7.3) * 0.65 + valueNoise2(p * 0.083) * 0.35;
  let b = valueNoise2(p * 0.034 - 11.0) * 0.7 + valueNoise2(p * 0.13 + 4.0) * 0.3;
  return mix(vec3f(1.0), DRY_TINT, smoothstep(0.48, 0.78, a)) * mix(vec3f(1.0), COOL_TINT, smoothstep(0.5, 0.8, b));
}

// 돌풍 띠 (바람 방향으로 나아가는 물결 두 겹). 0~1
fn landGust(p: vec2f, seed: f32) -> f32 {
  let perp = vec2f(-material.windDir.y, material.windDir.x);
  let along = dot(p, material.windDir) - material.gustTravel;
  let across = dot(p, perp);
  let wave = sin(along * 0.11 + sin(across * 0.045 + material.gustTravel * 0.02) * 1.6) + sin(along * 0.23 + across * 0.07 + seed * 0.8) * 0.5;
  return smoothstep(0.1, 1.3, wave) * material.windStrength;
}

// 단계 보기의 돌풍 색: 잔잔하면 짙은 남색, 세면 노랑
fn gustView(gust: f32) -> vec3f {
  return mix(vec3f(0.1, 0.12, 0.3), vec3f(1.0, 0.86, 0.3), clamp(gust, 0.0, 1.0));
}

// 가까운 텔레비전 화면이 비추는 빛 (선형)
fn landTvLight(p: vec3f, n: vec3f) -> vec3f {
  var sum = vec3f(0.0);
  for (var i = 0; i < ${TV_LIGHTS}; i++) {
    let tv = material.tvPosition[i];
    if (tv.w <= 0.0) { break; }
    let d = tv.xyz - p;
    let r2 = dot(d, d);
    let dir = d / sqrt(max(r2, 1e-4));
    let aim = max(dot(-dir, material.tvFacing[i].xyz), 0.0) * 0.8 + 0.2;
    let size2 = tv.w * tv.w;
    sum = sum + material.tvColor[i].rgb * (size2 / (r2 + size2) * aim * (max(dot(n, dir), 0.0) * 0.7 + 0.3));
  }
  return sum;
}

// 멀리서 본 풀밭의 색 (선형). 땅과 먼 잎이 같이 쓴다
fn landColor(p: vec2f, n: vec3f, tv: vec3f) -> vec3f {
  let gust = landGust(p, 0.5);
  let albedo = mix(material.albedo * landTint(p) * (1.0 + gust * 0.55), ROAD_COLOR, landRoad(p) * 0.85);
  let color = meadowLit(albedo, n) + albedo * tv;
  return adjustSaturation(color + frame.skyColor * gust * 0.022, material.saturation);
}
`;

/** 땅: CPU가 한 번 지은 휜 격자. 꼭짓점 `uv`는 펼친 땅의 수평 좌표다 */
export const GROUND_MATERIAL: MaterialType = {
  name: 'meadow.ground',
  params: [
    ...LAND_PARAMS,
    // 거인의 발: 자리, 붙은 정도. 넓이는 `footSize`
    { name: 'giantFeet', type: 'vec4f', count: GIANTS.count * 2 },
    { name: 'footSize', type: 'f32', default: 1 },
    { name: 'footShade', type: 'f32' },
  ],
  vertex: ['position', 'normal', 'uv'],
  state: { castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}${LAND}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) land: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.world = v.position;
  out.normal = vertexNormal(v);
  out.land = vertexUv(v);
  out.clip = frame.viewProjection * vec4f(v.position, 1.0);
  return out;
}

// 거인이 디딘 발밑의 그늘: 발 둘레는 짙게, 몸 아래는 넓고 옅게
fn giantShade(world: vec3f) -> f32 {
  var light = 1.0;
  for (var i = 0; i < ${GIANTS.count * 2}; i++) {
    let foot = material.giantFeet[i];
    let d = (world - foot.xyz) / material.footSize;
    let r2 = dot(d, d);
    light = light * (1.0 - material.footShade * (0.85 * foot.w * exp(-r2 * 1.1) + 0.3 * exp(-r2 * 0.07)));
  }
  return light;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.land;
  let n = normalize(input.normal);
  let dist = length(frame.cameraPosition - input.world);
  // 풀 포기의 얼룩: 가까이는 잘게, 멀리는 크게 (픽셀보다 잘면 지운다)
  let fine = (fbm2(p * 1.7) - 0.47) * (1.0 - smoothstep(30.0, 110.0, dist));
  let coarse = (fbm2(p * vec2f(0.16, 0.21)) - 0.47) * (1.0 - smoothstep(300.0, 900.0, dist));
  if (VIEW_NORMAL) {
    return vec4f(outputFromSrgb(n * 0.5 + 0.5), 1.0);
  }
  if (VIEW_GUST) {
    return vec4f(outputFromSrgb(gustView(landGust(p, 0.5))), 1.0);
  }
  if (VIEW_RING) {
    return vec4f(outputFromSrgb(vec3f(0.12)), 1.0);
  }
  let color = landColor(p, n, landTvLight(input.world, n)) * (1.0 + fine * 1.1 + coarse * 1.0) * giantShade(input.world);
  return meadowFinish(color, input.world, 1.0);
}
`,
};

/** 정수 칸에서 0~1 둘 (pcg2d, 소금 × 7919·104729) */
const grassRandom = (cell: string, salt: number): string => `vec2f(pcg2d(vec2u(${cell}) + vec2u(${salt * 7919}u, ${salt * 104729}u))) * (1.0 / 4294967296.0)`;

/**
 * 잔디 한 격자. 인스턴스 번호 → 격자 칸 → 해시로 잎을 만들고, 바람과 몸 쪽으로 곡률이 일정한 호로 휜다.
 * 키와 눕는 쪽은 포기(약 2m)와 넓은 얼룩마다 뭉쳐서 달라진다. 긴 잎은 끝에 이삭이 달린다.
 * 격자 값(`ringSize`·`spacing`·`band`·`widthScale`)은 격자마다 다른 재질 값이다.
 */
export const GRASS_MATERIAL: MaterialType = {
  name: 'meadow.grass',
  params: [
    ...LAND_PARAMS,
    { name: 'band', type: 'vec4f' },
    { name: 'height', type: 'vec4f' },
    { name: 'pusher', type: 'vec4f' },
    { name: 'rootColor', type: 'vec3f' },
    { name: 'ringSize', type: 'f32', default: 1 },
    { name: 'tipColor', type: 'vec3f' },
    { name: 'spacing', type: 'f32', default: 1 },
    { name: 'widthScale', type: 'f32', default: 1 },
    { name: 'cameraForward', type: 'vec2f', default: [0, -1] },
    { name: 'gridCenter', type: 'vec2f' },
    { name: 'width', type: 'vec2f' },
    { name: 'colorFade', type: 'vec2f' },
    { name: 'tallChance', type: 'f32' },
    { name: 'pushReach', type: 'f32' },
    { name: 'flowers', type: 'f32' },
    { name: 'time', type: 'f32' },
  ],
  vertex: ['position'],
  state: { cull: 'none', castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}${TERRAIN}${LAND}
const MAX_BEND = 1.35;
const SEED_HEAD = vec3f(0.34, 0.29, 0.2);
const FLOWER_PALE = vec3f(0.82, 0.84, 0.8);
const FLOWER_ASH = vec3f(0.5, 0.54, 0.66);

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) up: vec3f,
  @location(3) t: f32,
  @location(4) seed: f32,
  @location(5) gust: f32,
  @location(6) pressed: f32,
  @location(7) kind: f32,
  @location(8) tint: vec3f,
  @location(9) tv: vec3f,
  @location(10) far: vec4f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let size = i32(material.ringSize + 0.5);
  let index = i32(v.instanceIndex);
  let cell = vec2i(material.gridCenter) + vec2i(index % size, index / size) - (size / 2);
  let r0 = ${grassRandom('cell', 1)};
  let r1 = ${grassRandom('cell', 2)};
  let xz = (vec2f(cell) + r0) * material.spacing;

  // 카메라 뒤는 보이지 않고, 격자 몫 밖의 칸은 그리지 않는다
  let fromCamera = xz - frame.cameraPosition.xz;
  let dist = length(fromCamera);
  let band = material.band;
  let share = smoothstep(band.x, band.y, dist) * (1.0 - smoothstep(band.z, band.w, dist));
  if (dot(fromCamera, material.cameraForward) < -3.0 || r1.x >= share) {
    out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  // 화면 옆으로 벗어난 잎도 버린다 (잎 키보다 넉넉한 여유)
  let land = landPoint(xz, -0.05);
  let rootClip = frame.viewProjection * vec4f(land.position, 1.0);
  if (abs(rootClip.x) > rootClip.w + 4.0 || rootClip.y > rootClip.w + 1.0) {
    out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
    return out;
  }
  let r2 = ${grassRandom('cell', 3)};
  let r3 = ${grassRandom('cell', 4)};

  let seed = r1.y;
  // 포기: 키와 눕는 쪽이 이웃끼리 비슷하다
  let clump = valueNoise2(xz * 0.62);
  let stand = valueNoise2(xz * 0.055 + 3.0);
  let yaw = (r2.x * 0.55 + clump * 0.9) * ${f(2 * Math.PI)};
  let tall = r2.y < material.tallChance * smoothstep(0.3, 0.75, stand) * 2.0;
  let base = select(mix(material.height.x, material.height.y, seed), mix(material.height.z, material.height.w, seed), tall);
  let height = base * (clump * 0.7 + 0.62) * (stand * 0.6 + 0.7) * (1.0 - smoothstep(material.colorFade.x, material.colorFade.y + 10.0, dist) * 0.6) * (1.0 - landRoad(xz) * 0.82);
  let width = mix(material.width.x, material.width.y, r0.x) * material.widthScale * select(1.0, 0.7, tall);

  let root = land.position;
  let up = land.up;
  let e1 = normalize(cross(up, vec3f(0.0, 0.0, 1.0)));
  let e2 = cross(up, e1);
  let side = e1 * cos(yaw) + e2 * sin(yaw);
  let facing = cross(side, up);

  // 바람 방향 (접평면에 맞춘다)
  let wind3 = vec3f(material.windDir.x, 0.0, material.windDir.y);
  let windDir = normalize(wind3 - up * dot(wind3, up));
  let gust = landGust(xz, seed);
  let sway = sin(material.time * (seed * 1.6 + 2.3) + seed * 40.0 + dot(xz, vec2f(0.9, 0.75)) * 1.4);
  let lean = material.windStrength * 0.38 + gust * 0.85 + sway * (material.windStrength * 0.24 + gust * 0.25);
  var bend = windDir * lean + facing * ((seed - 0.5) * 0.9 + 0.22);

  // 몸이 지나가면 잎이 바깥으로 눕는다
  var pressed = 0.0;
  let pusher = material.pusher;
  if (pusher.w > 0.0) {
    let d = root - pusher.xyz;
    let vertical = dot(d, up);
    let flat = d - up * vertical;
    let r = length(flat);
    let s = (1.0 - smoothstep(pusher.w * 0.35, pusher.w * material.pushReach, r)) * (1.0 - smoothstep(pusher.w * 1.2, pusher.w * 2.2, abs(vertical)));
    if (s > 0.0) {
      bend = bend + select(side, flat / r, r > 1e-3) * s * 1.6;
      pressed = s;
    }
  }

  let m = min(length(bend), MAX_BEND);
  let bendDir = select(facing, normalize(bend), length(bend) > 1e-4);

  // 곡률이 일정한 호
  let t = v.position.y;
  let mt = m * t;
  let rise = select(t, sin(mt) / m, m > 1e-3);
  let outward = select(0.0, (1.0 - cos(mt)) / m, m > 1e-3);
  let spine = root + (up * rise + bendDir * outward) * height;
  let flower = r3.x < material.flowers * smoothstep(0.35, 0.8, stand) * 2.0;
  let head = select(0.0, 1.0, tall || flower) * smoothstep(0.65, 0.8, t);
  let taper = width * (1.0 - t * t * 0.85) * (1.0 + head * select(1.1, 1.6, flower));
  let world = spine + side * v.position.x * taper;

  let tangent = up * cos(mt) + bendDir * sin(mt);
  out.normal = normalize(cross(side, tangent));
  out.up = up;
  out.world = world;
  out.t = t;
  out.seed = seed;
  out.gust = gust;
  out.pressed = pressed;
  out.kind = select(select(0.0, 1.0, tall), 2.0 + r3.y, flower);
  // 얼룩과 먼 땅 색은 잎 하나 안에서 거의 같으므로 꼭짓점에서 구한다
  let tv = landTvLight(root, up);
  let far = smoothstep(material.colorFade.x, material.colorFade.y, dist);
  out.tint = landTint(xz);
  out.tv = tv;
  if (far > 0.0) {
    out.far = vec4f(landColor(xz, up, tv), far);
  }
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  if (VIEW_RING) {
    let ring = select(select(vec3f(0.35, 0.6, 1.0), vec3f(1.0, 0.8, 0.3), material.spacing < 0.5), vec3f(1.0, 0.45, 0.35), material.spacing < 0.1);
    return vec4f(outputFromSrgb(ring * (0.35 + 0.65 * input.t) * (0.6 + 0.4 * input.seed)), 1.0);
  }
  if (VIEW_GUST) {
    return vec4f(outputFromSrgb(gustView(input.gust) * (0.4 + 0.6 * input.t)), 1.0);
  }
  var green = mix(material.rootColor, material.tipColor, pow(smoothstep(0.0, 1.0, input.t), 1.5));
  green = green * (input.seed * 0.5 + 0.75) * input.tint;
  let flowerColor = select(FLOWER_PALE, FLOWER_ASH, input.kind > 2.75);
  let top = smoothstep(0.7, 0.84, input.t);
  var albedo = mix(green, SEED_HEAD * (input.seed * 0.5 + 0.6), top * select(0.0, 0.7, input.kind > 0.5 && input.kind < 1.5));
  albedo = mix(albedo, flowerColor, top * select(0.0, 1.0, input.kind > 1.5));
  // 밑동은 이웃 잎에 가려 어둡다
  albedo = albedo * mix(0.3, 1.0, smoothstep(0.0, 0.75, input.t)) * (1.0 - input.pressed * 0.3);

  // 잎은 얇으므로 면 법선과 위쪽을 섞어 둥근 덤불처럼 빛을 받게 한다
  let V = normalize(frame.cameraPosition - input.world);
  let n = normalize(input.normal);
  let faced = select(n, -n, dot(n, V) < 0.0);
  let N = normalize(mix(input.up, faced, 0.45));
  let L = frame.lightDirection;
  var color = meadowLit(albedo, N) + albedo * input.tv * (input.t * 0.8 + 0.2);

  // 역광에 잎 끝이 비치고, 젖은 잎이 하늘을 되비춘다
  let back = pow(max(dot(-V, L), 0.0), 4.0) * smoothstep(0.4, 1.0, input.t);
  color = color + material.tipColor * frame.lightColor * back * 0.14;
  let wet = pow(1.0 - abs(dot(n, V)), 3.0) * smoothstep(0.25, 0.9, input.t);
  color = color + (frame.skyColor * 0.04 + input.tv * 0.05) * wet;
  color = color + mix(material.tipColor, frame.skyColor, 0.5) * input.gust * smoothstep(0.3, 1.0, input.t) * 0.2;

  let own = adjustSaturation(color, material.saturation);
  return meadowFinish(mix(own, input.far.rgb, input.far.a), input.world, 1.0);
}
`,
};
