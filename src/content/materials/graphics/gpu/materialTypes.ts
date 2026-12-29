import type { MaterialType } from '../../../../lib/render';
import { CATHODE_PIXEL } from '../../shaders/constants';
import { TITANIUM } from '../../shaders/constants';
import { CUSHION_WGSL } from '../../shaders/cushionWgsl';

/**
 * 재질 격자의 gpu 길 재질 타입 (docs/content/materials.md, 포팅 단계 6).
 * 이름은 `materials.<이름>`. 공용 조각(`color`·`noise`·`pbr`)은 `installShading`이 넣는다.
 * 정점 단계는 모두 같은 꼴: 월드 자리·월드 법선(지오메트리 법선 그대로, three `normalWorldGeometry`)·보기 법선·물체 자리·물체 법선을 넘긴다.
 * 젤리 몸은 `JELLY` 변형으로 물체 자리·법선을 누른다 (`jelly.ts` `squashMatrix`와 같은 식).
 */

/** 정점 출력과 정점 단계 (젤리 누르기 포함) */
const VERTEX = /* wgsl */ `
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) local: vec3f,
  @location(3) localNormal: vec3f,
  @location(4) uv: vec2f,
}

// 축 방향 눌림: 축 방향 1 − s배, 옆 1 + s/2배 (jelly.ts squashMatrix)
fn squashPosition(p: vec3f, axis: vec3f, s: f32) -> vec3f {
  let along = 1.0 - s;
  let side = s * 0.5 + 1.0;
  return p * side + axis * dot(p, axis) * (along - side);
}

fn squashNormal(n: vec3f, axis: vec3f, s: f32) -> vec3f {
  let along = 1.0 - s;
  let side = s * 0.5 + 1.0;
  return n / side + axis * dot(n, axis) * (1.0 / along - 1.0 / side);
}

fn deformed(v: VertexIn) -> array<vec3f, 2> {
  var p = v.position * material.shellScale;
  var n = vertexNormal(v);
  if (JELLY) {
    let up = vec3f(0.0, 1.0, 0.0);
    n = normalize(squashNormal(squashNormal(n, up, material.jellyIdle), material.jellyAxis, material.jellyAmount));
    p = squashPosition(squashPosition(p, up, material.jellyIdle), material.jellyAxis, material.jellyAmount);
  }
  return array<vec3f, 2>(p, n);
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let d = deformed(v);
  let world = modelMatrix(v) * vec4f(d[0], 1.0);
  var out: VertexOut;
  out.clip = frame.viewProjection * world;
  out.world = world.xyz;
  out.normal = normalMatrix(v) * d[1];
  out.local = d[0];
  out.localNormal = d[1];
  out.uv = vertexUv(v);
  return out;
}

// 보는 쪽을 향하는 정도 (정면 1, 윤곽 0), 프레넬 림 (common.ts)
fn facing(input: VertexOut) -> f32 {
  return clamp(dot(normalize(input.normal), normalize(frame.cameraPosition - input.world)), 0.0, 1.0);
}

fn rim(input: VertexOut, power: f32) -> f32 {
  // 얇은 이음선 띠(uv.x = 0)는 정면을 보더라도 가장자리다
  return max(pow(1.0 - facing(input), power), smoothstep(0.1, 0.0, input.uv.x) * 0.8);
}

// three normalView: 월드 법선을 보기 좌표로
fn viewNormal(input: VertexOut) -> vec3f {
  return normalize((frame.view * vec4f(normalize(input.normal), 0.0)).xyz);
}
`;

/**
 * 반투명 몸(Jelly)의 뒷배경 읽기. 어긋남과 흐림을 월드 길이로 받아, 몸이 화면에서 크든 작든·창 비율이 어떻든 같은 모습이 된다.
 * 볼록한 몸은 뒤를 가운데 쪽으로 당겨 읽는다. 화면 좌표는 아래가 +라 보기 법선의 y를 뒤집는다.
 */
const BACKDROP = /* wgsl */ `
fn backdropThrough(input: VertexOut, bend: f32, blur: f32) -> vec3f {
  let depth = max(-(frame.view * vec4f(input.world, 1.0)).z, 1e-3);
  // 월드 길이 1이 화면에서 차지하는 몫 (가로, 세로)
  let unit = vec2f(frame.projection[0][0], frame.projection[1][1]) * 0.5 / depth;
  let n = viewNormal(input).xy;
  let uv = screenUv(input.clip) + vec2f(-n.x, n.y) * unit * bend;
  let level = max(log2(blur * unit.y * frame.resolution.y) - 0.5, 0.0);
  // 밉 한 칸 안에서 네 번 읽어 네모 칸 자국을 지운다
  let step = exp2(level) * 0.75 / frame.resolution;
  return (sceneColorAt(uv + step * vec2f(1.0, 0.35), level) + sceneColorAt(uv + step * vec2f(-0.35, 1.0), level)
    + sceneColorAt(uv + step * vec2f(-1.0, -0.35), level) + sceneColorAt(uv + step * vec2f(0.35, -1.0), level)) * 0.25;
}
`;

/** 정점 단계가 읽는 값 (모든 타입이 같이 갖는다) */
const VERTEX_PARAMS = [
  { name: 'jellyAxis', type: 'vec3f', default: [0, 1, 0] },
  { name: 'jellyIdle', type: 'f32', default: 0 },
  { name: 'jellyAmount', type: 'f32', default: 0 },
  /** 몸을 키워 그리는 배율 (Cathode 겉면) */
  { name: 'shellScale', type: 'f32', default: 1 },
] as const;

const body = (name: string, fragment: string, extra: Partial<MaterialType> = {}): MaterialType => ({
  ...extra,
  name: `materials.${name}`,
  params: [...VERTEX_PARAMS, ...(extra.params ?? [])],
  vertex: ['position', 'normal'],
  optionalVertex: ['uv'],
  defines: ['JELLY'],
  shader: `#import color, noise\n${VERTEX}\n${fragment}`,
});

/**
 * 몸 속의 빛과 두께. 뒷배경 없이 시선이 몸을 얼마나, 어디를 지나는지로 구해 어느 각도에서도 몸에 붙어 돈다.
 */
const INSIDE = /* wgsl */ `
// 시선이 몸 속 점 \`center\` 곁을 가까이 지날수록 1 (몸 좌표). \`spread\`는 빛이 퍼지는 반지름
fn innerGlow(input: VertexOut, center: vec3f, spread: f32) -> f32 {
  // 월드 역행렬 = 법선 행렬(역전치)의 전치
  let inverseLinear = transpose(mat3x3f(object.normalMatrix[0].xyz, object.normalMatrix[1].xyz, object.normalMatrix[2].xyz));
  let ray = normalize(inverseLinear * (input.world - frame.cameraPosition));
  let to = center - input.local;
  let miss = to - ray * max(dot(to, ray), 0.0);
  return exp(-dot(miss, miss) / (spread * spread));
}

// 시선이 지나는 두께 (얇은 가장자리 0, 도톰한 가운데 1). 비스듬히 보면 길어진다
fn pathThrough(input: VertexOut) -> f32 {
  return clamp(input.uv.y / max(facing(input), 0.35), 0.0, 1.4);
}

// 속에서 흩어져 그늘까지 도는 부드러운 명암 (빛 쪽 1, 반대쪽 0)
fn softLight(input: VertexOut) -> f32 {
  return dot(normalize(input.normal), normalize(frame.lightDirection)) * 0.5 + 0.5;
}

// 둥근 광택. \`power\`가 클수록 작고 또렷하다
fn highlight(input: VertexOut, power: f32) -> f32 {
  let toCamera = normalize(frame.cameraPosition - input.world);
  return pow(max(dot(normalize(input.normal), normalize(normalize(frame.lightDirection) + toCamera)), 0.0), power);
}

// 둘레를 따라 난 이음선 (가운데 1)
fn seam(input: VertexOut, width: f32) -> f32 {
  return exp(-abs(input.local.z) / width) * smoothstep(0.35, 0.0, input.uv.x);
}
`;

/** Frosted Membrane: 속 아래쪽의 청록 빛이 두께만큼 퍼지는 파란 막, 겉은 고운 서리 알갱이 */
export const FROSTED_MATERIAL = body(
  'frosted',
  /* wgsl */ `${INSIDE}
@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let deep = srgbToLinear(vec3f(0.17, 0.38, 0.86));
  let core = srgbToLinear(vec3f(0.36, 0.86, 1.0));
  let ice = srgbToLinear(vec3f(0.58, 0.82, 1.0));
  let light = softLight(input);
  let glow = innerGlow(input, vec3f(0.1, -0.26, 0.0), 0.56);
  var color = mix(deep, core, clamp(glow * 1.1, 0.0, 1.0)) * mix(0.6, 1.05, light);
  // 얇은 가장자리는 속빛 대신 뿌연 겉이 보인다
  color = mix(color, ice * mix(0.55, 1.05, light), smoothstep(0.7, 0.0, pathThrough(input)) * 0.6);
  color += pow(1.0 - facing(input), 3.0) * ice * 0.5 + highlight(input, 14.0) * 0.16;
  color *= 1.0 - 0.45 * seam(input, 0.014);
  // 서리 알갱이: 몸에 붙은 고운 밝기 흔들림. 픽셀보다 잘면 지운다
  let grain = input.local * 60.0;
  let fade = clamp(1.5 - length(fwidth(grain)), 0.0, 1.0);
  color *= 1.0 + (valueNoise3(grain) - 0.5) * 0.22 * fade;
  return vec4f(outputFromLinear(color), 1.0);
}`,
);

/**
 * Jelly Squish: 두께만큼 진해지는 분홍~자두색 몸에 속 물체가 흐릿하게 비친다. 정점은 `JELLY`로 누른다.
 * 깊이를 써서 뒤쪽 이음선이 앞면 위로 겹쳐 그려지지 않게 한다 (뒤는 복사해 둔 화면에서 읽으니 가려도 된다).
 */
export const JELLY_MATERIAL = body(
  'jelly',
  /* wgsl */ `${BACKDROP}
${INSIDE}
@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let pink = srgbToLinear(vec3f(0.95, 0.45, 0.82));
  let plum = srgbToLinear(vec3f(0.5, 0.24, 0.68));
  let depth = pathThrough(input);
  var color = mix(pink, plum, clamp(depth * 0.9, 0.0, 1.0)) * mix(0.6, 1.05, softLight(input));
  // 얇은 곳은 덜 꺾인다: 가장자리에서 속 물체가 늘어나 보이지 않는다
  let back = backdropThrough(input, 0.09 * input.uv.y, 0.13);
  color = color * 0.62 + back * vec3f(0.85, 0.62, 0.5) * mix(0.3, 0.75, smoothstep(0.1, 0.6, depth));
  // 속 덩어리의 빛이 둘레 젤리로 번진다
  color += srgbToLinear(vec3f(1.0, 0.6, 0.3)) * innerGlow(input, vec3f(0.0, -0.14, 0.0), 0.5) * 0.12;
  color += pow(1.0 - facing(input), 2.4) * srgbToLinear(vec3f(1.0, 0.68, 0.94)) * 0.7;
  color += highlight(input, 90.0) * 0.6 + highlight(input, 10.0) * 0.06;
  return vec4f(outputFromLinear(color), 1.0);
}`,
  { state: { bucket: 'transparent', blend: 'alpha', depthWrite: true, readsScene: true } },
);

/** Quicksand Glow: 남색 몸, 흐르는 노이즈가 흔드는 노랑~주황 가장자리 */
export const QUICKSAND_MATERIAL = body(
  'quicksand',
  /* wgsl */ `@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let f = rim(input, 1.5);
  let flow = fbm3(input.local * 1.8 + vec3f(0.0, frame.time * 0.25, frame.time * 0.12));
  let sand = mix(srgbToLinear(vec3f(1.0, 0.42, 0.05)), srgbToLinear(vec3f(1.0, 0.85, 0.25)), smoothstep(0.3, 0.75, flow));
  let edge = smoothstep(0.08, 0.75, f + (flow - 0.5) * 0.4);
  let base = srgbToLinear(vec3f(0.05, 0.04, 0.2));
  return vec4f(outputFromLinear(mix(base, sand * 1.25, edge)), 1.0);
}`,
);

/** Aurora Edge: 검은 몸의 가장자리가 파랑 → 보라 → 분홍 */
export const AURORA_MATERIAL = body(
  'aurora',
  /* wgsl */ `@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let f = rim(input, 1.8);
  let t = clamp(smoothstep(0.2, 1.0, f) + sin(frame.time * 0.15) * 0.12, 0.0, 1.0);
  let blue = vec3f(0.15, 0.45, 1.0);
  let violet = vec3f(0.55, 0.3, 1.0);
  let pink = vec3f(1.0, 0.4, 0.8);
  let palette = mix(mix(blue, violet, smoothstep(0.0, 0.5, t)), pink, smoothstep(0.5, 1.0, t));
  let glow = smoothstep(0.15, 1.0, f);
  return vec4f(outputFromLinear(mix(srgbToLinear(vec3f(0.01, 0.01, 0.04)), srgbToLinear(palette) * 1.15, glow)), 1.0);
}`,
);

/** Sunset Neon: 몸 높이로 나눈 하늘과 바다. 경계에서 가장 진하고, 가장자리 안쪽에 빛 테두리, 이음선은 노랗게 빛난다 */
export const SUNSET_MATERIAL = body(
  'sunset',
  /* wgsl */ `${INSIDE}
@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 경계는 몸을 비스듬히 가른다: 앞뒤와 옆에서 끊기지 않고 이어진다
  let height = input.local.y + 0.14 - input.local.x * 0.12;
  let sky = mix(srgbToLinear(vec3f(1.0, 0.74, 0.26)), srgbToLinear(vec3f(1.0, 0.94, 0.62)), smoothstep(0.0, 0.8, height));
  let sea = mix(srgbToLinear(vec3f(1.0, 0.38, 0.08)), srgbToLinear(vec3f(1.0, 0.66, 0.2)), smoothstep(0.0, -0.6, height));
  let soft = max(fwidth(height), 0.006);
  let above = smoothstep(-soft, soft, height);
  var color = mix(sea, sky, above) * mix(0.72, 1.06, softLight(input));
  // 물 속에 잠긴 해
  color += srgbToLinear(vec3f(1.0, 0.5, 0.12)) * innerGlow(input, vec3f(0.0, -0.36, 0.0), 0.5) * 0.25 * (1.0 - above);
  let inset = (input.uv.x - 0.14) / 0.055;
  color = mix(color, srgbToLinear(vec3f(1.0, 0.93, 0.66)), exp(-inset * inset) * 0.45);
  color = mix(color, srgbToLinear(vec3f(1.0, 0.78, 0.26)) * 1.2, smoothstep(0.1, 0.0, input.uv.x) * 0.8);
  color += highlight(input, 40.0) * 0.4 + srgbToLinear(vec3f(1.0, 0.9, 0.5)) * seam(input, 0.03) * 0.4;
  return vec4f(outputFromLinear(color * 0.95), 1.0);
}`,
);

/**
 * Cathode Tube: 겉면(`shellScale`)을 그려 화면 화소 칸마다 칸 가운데 광선을 쿠션 거리장으로 따라가고, 닿지 않은 칸은 버린다.
 * 닿은 점의 깊이를 쓴다 (docs/content/materials.md "Cathode 계단 윤곽").
 */
export const CATHODE_MATERIAL = body(
  'cathode',
  /* wgsl */ `const MARCH_STEPS = 40;
const HIT_DISTANCE = 0.016;
${CUSHION_WGSL}

fn cushionNormal(p: vec3f) -> vec3f {
  let e = vec2f(0.006, -0.006);
  return normalize(e.xyy * cushionDistance(p + e.xyy) + e.yyx * cushionDistance(p + e.yyx) + e.yxy * cushionDistance(p + e.yxy) + e.xxx * cushionDistance(p + e.xxx));
}

struct CathodeOut {
  @location(0) color: vec4f,
  @builtin(frag_depth) depth: f32,
}

@fragment
fn fs(input: VertexOut) -> CathodeOut {
  // 물체 좌표의 눈: 월드 역행렬 = 법선 행렬(역전치)의 전치와 옮김
  let inverseLinear = transpose(mat3x3f(object.normalMatrix[0].xyz, object.normalMatrix[1].xyz, object.normalMatrix[2].xyz));
  let eye = inverseLinear * (frame.cameraPosition - object.world[3].xyz);
  let pixel = max(round(material.devicePixelRatio * ${CATHODE_PIXEL}.0), 1.0);
  let coord = input.clip.xy;
  let shell = input.local;
  let dx = dpdx(shell);
  let dy = dpdy(shell);
  let offset = (floor(coord / pixel) + 0.5) * pixel - coord;
  var p = shell + dx * offset.x + dy * offset.y;
  let dir = normalize(p - eye);
  for (var i = 0; i < MARCH_STEPS; i++) {
    p += dir * cushionDistance(p) * CUSHION_MARCH;
  }
  if (cushionDistance(p) > HIT_DISTANCE) {
    discard;
  }
  let normal = cushionNormal(p);
  let face = clamp(dot(normal, normalize(eye - p)), 0.0, 1.0);
  let edge = pow(1.0 - face, 2.5);
  let cell = fract(coord / pixel);
  let scan = mix(0.35, 1.0, step(0.25, cell.y));
  let gap = mix(0.85, 1.0, step(0.25, cell.x));
  let flicker = sin(frame.time * 41.0) * 0.04 + 0.96;
  let lit = face * 0.45 + 0.55;
  let phosphor = mix(srgbToLinear(vec3f(0.3, 0.95, 0.1)), srgbToLinear(vec3f(0.75, 1.0, 0.45)), edge * 0.7);
  var out: CathodeOut;
  out.color = vec4f(outputFromLinear(phosphor * scan * gap * lit * flicker), 1.0);
  let clip = frame.viewProjection * object.world * vec4f(p, 1.0);
  out.depth = clip.z / clip.w;
  return out;
}`,
  {
    params: [
      { name: 'devicePixelRatio', type: 'f32', default: 1 },
    ],
  },
);

/**
 * Brushed Titanium: 결 방향으로 늘어나는 GGX 직사광과 방 환경 반사, 결 줄 (docs/content/materials.md "티타늄 결").
 * 환경은 큐브 자리 `env`(방 환경 이름표). 톤 매핑은 프레임 `tone`.
 */
export const TITANIUM_MATERIAL = body(
  'titanium',
  /* wgsl */ `#import pbr
const PI = 3.14159265;

fn brushedDirect(n: vec3f, v: vec3f, l: vec3f, t: vec3f, b: vec3f, base: vec3f, roughness: f32, grain: f32, lightColor: vec3f) -> vec3f {
  let h = normalize(l + v);
  let NoL = max(dot(n, l), 0.0);
  let NoV = max(dot(n, v), 1e-4);
  let NoH = max(dot(n, h), 0.0);
  let VoH = max(dot(v, h), 0.0);
  let rough = clamp(roughness, 0.04, 1.0);
  let a = rough * rough;
  let along = max(a * (1.0 - grain), 0.002);
  let across = max(a * (grain + 1.0), 0.002);
  let th = dot(t, h) / along;
  let bh = dot(b, h) / across;
  let s = th * th + bh * bh + NoH * NoH;
  let D = 1.0 / (along * across * s * s * PI);
  let k = (rough + 1.0) * (rough + 1.0) / 8.0;
  let G = NoV / (NoV * (1.0 - k) + k) * (NoL / (NoL * (1.0 - k) + k));
  let Fr = base + (1.0 - base) * pow(1.0 - VoH, 5.0);
  return Fr * (D * G) / (NoV * 4.0 * max(NoL, 1e-4)) * lightColor * NoL * PI;
}

fn lineHash(x: f32) -> f32 {
  return fract(sin(x * 12.9898) * 43758.5453);
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let n = normalize(input.normal);
  let v = normalize(frame.cameraPosition - input.world);
  let axis = normalize((object.world * vec4f(0.0, 1.0, 0.0, 0.0)).xyz);
  let ring = cross(axis, n);
  let t = normalize(select(ring, cross(vec3f(1.0, 0.0, 0.0), n), length(ring) < 1e-3));
  let b = cross(n, t);
  let y = input.localNormal.y * ${TITANIUM.lines}.0;
  let id = floor(y);
  let line = mix(lineHash(id), lineHash(id + 1.0), smoothstep(0.0, 1.0, fract(y)));
  let fade = clamp(1.0 - fwidth(y) * 0.8, 0.0, 1.0);
  let streak = (line - 0.5) * ${TITANIUM.lineContrast * 2} * fade + 1.0;
  let base = vec3f(${TITANIUM.baseColor.join(', ')});
  let roughness = ${TITANIUM.roughness} + (line - 0.5) * 0.08 * fade;
  let direct = brushedDirect(n, v, normalize(frame.lightDirection), t, b, base, roughness, ${TITANIUM.grain}, vec3f(${TITANIUM.lightColor.join(', ')}));
  let bentTangent = cross(t, v);
  let bentNormal = cross(bentTangent, t);
  let bent = normalize(mix(n, bentNormal, ${TITANIUM.envStretch} * (1.0 - roughness)));
  let rough = clamp(roughness, 0.04, 1.0);
  let r = reflect(-v, bent);
  let specularLight = textureSampleLevel(envTexture, envSampler, vec3f(-r.x, r.y, r.z), sqrt(rough) * material.envMaxLod).rgb * ${TITANIUM.envIntensity}.0;
  let ambient = pbrAmbientLit(n, v, base, 1.0, roughness, vec3f(0.0), specularLight);
  let color = (direct + ambient) * streak;
  var mapped = acesFilm(color);
  if (frame.tone.x > 0.5) {
    mapped = agxFilm(color * frame.tone.y, frame.tone.z, frame.tone.w);
  }
  return vec4f(outputFromLinear(mapped), 1.0);
}`,
  {
    params: [{ name: 'envMaxLod', type: 'f32', default: 0 }],
    textures: [{ name: 'env', dimension: 'cube', sampler: { filter: 'linear', mipmapFilter: 'linear' } }],
  },
);

/** 이름표: 캔버스 그림(sRGB)을 그대로, 알파 섞기 */
export const LABEL_MATERIAL: MaterialType = {
  name: 'materials.label',
  params: [],
  vertex: ['position', 'uv'],
  textures: [{ name: 'map' }],
  state: { bucket: 'transparent', blend: 'alpha', depthWrite: false },
  shader: /* wgsl */ `struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.clip = frame.viewProjection * modelMatrix(v) * vec4f(v.position, 1.0);
  out.uv = vertexUv(v);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let texel = textureSample(mapTexture, mapSampler, input.uv);
  return vec4f(outputFromLinear(texel.rgb), texel.a);
}`,
};

export const MATERIALS_TYPES: readonly MaterialType[] = [
  FROSTED_MATERIAL,
  JELLY_MATERIAL,
  QUICKSAND_MATERIAL,
  AURORA_MATERIAL,
  SUNSET_MATERIAL,
  CATHODE_MATERIAL,
  TITANIUM_MATERIAL,
  LABEL_MATERIAL,
];
