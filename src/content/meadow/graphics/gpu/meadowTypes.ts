import type { MaterialType } from '../../../../lib/render';
import { SKY_TVS } from '../../objects/skyTvs';
import { SCREEN_CENTER, SCREEN_HALF, STRING_ATTACH } from '../look';
import { AIR_PARAMS, MEADOW_SHADING } from './airShader';
import { GRASS_MATERIAL, GROUND_MATERIAL } from './landTypes';
import { f } from './terrainShader';

/**
 * 초원의 재질 타입 (docs/content/meadow.md "그리기 길"). 땅과 풀은 `landTypes.ts`, 음영과 공기는 `airShader.ts`에 있다.
 * 카메라·빛·하늘·땅·안개·배경은 프레임 uniform(`frame.cameraPosition`·`lightDirection`·`fog`·`background` …)에서,
 * 그 밖의 값은 재질 값에서 읽는다. 잔디·비는 인스턴스 버퍼 없이 `v.instanceIndex`로 갈라 그리고(`Mesh.instanceCount`),
 * 하늘 텔레비전·거인은 `InstanceSet`의 `instanceData`·`instanceData1`·`instanceTag`를 쓴다. 번개 마디는 꼭짓점 속성 자리를 빌린다
 * (`normal` 마디 끝, `uv` 모서리, `uv1` 줄기 무게·번짐).
 */

/**
 * 하늘: 카메라를 감싼 큰 구. 지평선의 창백한 빛, 말려 올라간 쪽으로 어두워지는 하늘, 결이 흐르는 구름.
 */
export const SKY_MATERIAL: MaterialType = {
  name: 'meadow.sky',
  params: [...AIR_PARAMS],
  vertex: ['position'],
  state: { cull: 'none', castShadow: false, depthWrite: false },
  shader: /* wgsl */ `${MEADOW_SHADING}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) dir: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.dir = v.position;
  out.clip = frame.viewProjection * vec4f(frame.cameraPosition + v.position * (frame.far * 0.9), 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let dir = normalize(input.dir);
  return meadowEmit(airSky(dir) * airCloud(dir), 1.0);
}
`,
};

/** 전봇대: CPU가 한 번 세운 메시 */
export const POLE_MATERIAL: MaterialType = {
  name: 'meadow.pole',
  params: [...AIR_PARAMS, { name: 'albedo', type: 'vec3f' }],
  vertex: ['position', 'normal'],
  state: { castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.world = v.position;
  out.normal = vertexNormal(v);
  out.clip = frame.viewProjection * vec4f(v.position, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  return meadowFinish(meadowLit(material.albedo, normalize(input.normal)), input.world, 0.65);
}
`,
};

/** 전선: 마디마다 카메라를 향한 띠, 멀면 최소 픽셀 폭으로 넓히고 옅게. 꼭짓점: `position` 마디 시작, `normal` 끝, `uv` 모서리 */
export const WIRE_MATERIAL: MaterialType = {
  name: 'meadow.wire',
  params: [...AIR_PARAMS, { name: 'albedo', type: 'vec3f' }, { name: 'width', type: 'f32' }, { name: 'pixelSize', type: 'f32', default: 0.001 }],
  vertex: ['position', 'normal', 'uv'],
  state: { bucket: 'transparent', blend: 'alpha', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) across: f32,
  @location(2) coverage: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let start = v.position;
  let end = vertexNormal(v);
  let corner = vertexUv(v);
  let at = mix(start, end, corner.y);
  let toCamera = frame.cameraPosition - at;
  let sideRaw = cross(end - start, toCamera);
  let width = max(material.width, material.pixelSize * 1.4 * length(toCamera));
  var out: VertexOut;
  out.world = at + sideRaw / max(length(sideRaw), 1e-4) * corner.x * width * 0.5;
  out.across = corner.x;
  out.coverage = material.width / width;
  out.clip = frame.viewProjection * vec4f(out.world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let edge = 1.0 - smoothstep(0.4, 1.0, abs(input.across));
  return meadowEmit(linearToSrgb(material.albedo * frame.skyColor), edge * sqrt(input.coverage) * (1.0 - airFog(input.world)));
}
`,
};

/**
 * 거인의 마디. 한 변 1인 캡슐을 마디의 두 끝점 사이로 늘이고 끝점마다 다른 반지름으로 굵힌다.
 * 인스턴스: `instanceData` (끝점 a, 반지름), `instanceData1` (끝점 b, 반지름). 공기를 `clarity`만큼 덜 받아 실루엣으로 남는다.
 */
export const GIANT_MATERIAL: MaterialType = {
  name: 'meadow.giant',
  params: [...AIR_PARAMS, { name: 'albedo', type: 'vec3f' }, { name: 'clarity', type: 'f32' }],
  vertex: ['position', 'normal'],
  state: { castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let a = instanceData(v);
  let b = instanceData1(v);
  let axis = b.xyz - a.xyz;
  let len = length(axis);
  let Y = select(vec3f(0.0, 1.0, 0.0), axis / len, len > 1e-5);
  let helper = select(vec3f(1.0, 0.0, 0.0), vec3f(0.0, 1.0, 0.0), abs(Y.y) < 0.95);
  let X = normalize(cross(helper, Y));
  let Z = cross(X, Y);
  let p = v.position;
  let radius = mix(a.w, b.w, clamp(p.y + 0.5, 0.0, 1.0));
  // 반구는 늘이지 않는다: 위 반구는 끝점 b 위로, 아래 반구는 a 아래로, 가운데 원기둥만 마디 길이로
  let along = select(select((p.y + 0.5) * len, (p.y + 0.5) * radius, p.y < -0.5), len + (p.y - 0.5) * radius, p.y > 0.5);
  let world = a.xyz + (X * p.x + Z * p.z) * radius + Y * along;
  let n = vertexNormal(v);
  var out: VertexOut;
  out.normal = X * n.x + Y * n.y + Z * n.z;
  out.world = world;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 비에 젖어 세로로 흘러내린 얼룩
  let w = input.world;
  let streak = valueNoise3(vec3f(w.x * 0.5, w.y * 0.09, w.z * 0.5)) * 0.7 + valueNoise3(w * 0.9) * 0.3;
  let color = meadowLit(material.albedo * (streak * 1.1 + 0.45), normalize(input.normal));
  return meadowFinish(color, w, 1.0 - material.clarity);
}
`,
};

/** 하늘 텔레비전 셋(본체·빛 번짐·줄)이 같이 쓰는 인스턴스 읽기 */
const SKY_TV_COMMON = /* wgsl */ `
const SCREEN_CENTER = vec3f(${SCREEN_CENTER.map(f).join(', ')});
const SCREEN_HALF = vec2f(${SCREEN_HALF.map(f).join(', ')});
const STRING_ATTACH = vec3f(${STRING_ATTACH.map(f).join(', ')});

struct SkyTvInstance {
  position: vec3f,
  scale: f32,
  rotation: vec4f,
  tint: f32,
  phase: f32,
  signal: vec3f,
}

// 인스턴스: instanceData (자리 xyz, 크기), instanceData1 (사원수), instanceTag (몸통 색 몫, 위상), instanceColor (지금 내는 빛, 선형)
fn skyTvInstance(v: VertexIn) -> SkyTvInstance {
  let d = instanceData(v);
  let tag = instanceTag(v);
  return SkyTvInstance(d.xyz, d.w, instanceData1(v), tag.x, tag.y, instanceColor(v));
}

// 스폰 반경 끝에서 공기로 녹는 몫 (0 보임 ~ 1 사라짐)
fn tvFade(position: vec3f) -> f32 {
  return smoothstep(${f(SKY_TVS.fadeRadius[0])}, ${f(SKY_TVS.fadeRadius[1])}, length(position.xz - frame.cameraPosition.xz));
}


`;

/**
 * 하늘 텔레비전 본체. 부품 번호는 `uv1.x`(0 몸통, 1 테·손잡이, 2 조작판, 3 화면)이고 색은 재질 값이다.
 * 검은 플라스틱의 툰 음영·광택, 방송 화면과 앞면에 번지는 빛, 거리 안개.
 */
export const SKY_TV_MATERIAL: MaterialType = {
  name: 'meadow.skyTv',
  params: [
    ...AIR_PARAMS,
    { name: 'hush', type: 'f32' },
    { name: 'bodyColor', type: 'vec3f' },
    { name: 'time', type: 'f32' },
    { name: 'trimColor', type: 'vec3f' },
    { name: 'saturation', type: 'f32', default: 1 },
    { name: 'darkColor', type: 'vec3f' },
    { name: 'screenGlow', type: 'f32' },
    { name: 'screenColor', type: 'vec3f' },
    { name: 'spill', type: 'f32' },
  ],
  vertex: ['position', 'normal', 'uv1'],
  state: { castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}${SKY_TV_COMMON}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec3f,
  @location(3) screen: f32,
  @location(4) local: vec3f,
  @location(5) localNormal: vec3f,
  @location(6) phase: f32,
  @location(7) signal: vec3f,
  @location(8) fade: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let tv = skyTvInstance(v);
  let part = vertexUv1(v).x;
  let normal = vertexNormal(v);
  let world = tv.position + rotateByQuat(tv.rotation, v.position * tv.scale);
  let partColor = select(select(select(material.screenColor, material.darkColor, part < 2.5), material.trimColor, part < 1.5), material.bodyColor, part < 0.5);
  var out: VertexOut;
  out.world = world;
  out.normal = rotateByQuat(tv.rotation, normal);
  // 몸통 색만 텔레비전마다 조금씩 다르다
  out.color = partColor * select(1.0, tv.tint, part < 0.5);
  out.screen = step(2.5, part);
  out.local = v.position;
  out.localNormal = normal;
  out.phase = tv.phase;
  out.fade = tvFade(tv.position);
  out.signal = tv.signal;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let isScreen = input.screen > 0.5;
  let V = normalize(frame.cameraPosition - input.world);
  let n0 = normalize(input.normal);
  let N = select(n0, -n0, dot(n0, V) < 0.0);
  let L = frame.lightDirection;

  let albedo = input.color;
  var color = meadowLit(albedo, N);
  // 검은 플라스틱의 광택: 흐린 하늘 반사와 빛 쪽의 또렷한 하이라이트
  let NoV = max(dot(N, V), 0.0);
  let fresnel = pow(1.0 - NoV, 5.0) * 0.96 + 0.04;
  let gloss = select(1.0, 0.6, isScreen);
  color = color + frame.skyColor * fresnel * 0.55 * gloss;
  let H = normalize(L + V);
  let hx = pow(max(dot(N, H), 0.0), 48.0);
  let highlight = smoothstep(0.15, 0.9, hx);
  color = color + frame.lightColor * highlight * 0.05 * gloss;

  let base = adjustSaturation(color, material.saturation);

  // 방송 화면: 장면 빛에 그림 얼룩, 주사선, 잡음, 흘러내리는 띠, 가장자리 어둡게
  let local = input.local;
  let uv = (local.xy - SCREEN_CENTER.xy) / SCREEN_HALF;
  let cell = floor(local.xy * 90.0);
  let frameNo = floor(material.time * 14.0 + input.phase * 10.0);
  let noise = sinHash2(cell + frameNo);
  let band = smoothstep(0.85, 1.0, sin(local.y * 9.0 + material.time * 1.3 + input.phase));
  let picture = sin(uv.x * 2.6 + input.phase * 4.0 + material.time * 0.4) * sin(uv.y * 2.1 - input.phase * 2.0 - material.time * 0.25) * 0.25 + 0.75;
  let scan = sin(local.y * 520.0) * 0.18 + 0.82;
  let vignette = 1.0 - dot(uv * uv, vec2f(0.7, 0.9)) * 0.35;
  // 정적의 방송: 창백한 들판에 서서 이쪽을 보는 사람. 텔레비전마다 조금씩 가깝고 멀다
  let near = sin(input.phase * 5.0) * 0.25 + 1.0;
  let fig = vec2f(uv.x + sin(input.phase * 3.0) * 0.18, uv.y + 0.12) * near;
  let headShape = length((fig - vec2f(0.0, 0.31)) * vec2f(1.15, 0.95)) - 0.1;
  let halfWidth = mix(0.1, 0.17, smoothstep(0.16, 0.02, fig.y)) - smoothstep(-0.1, -0.9, fig.y) * 0.05;
  let bodyShape = max(abs(fig.x) - halfWidth, fig.y - 0.19);
  let person = 1.0 - smoothstep(-0.02, 0.05, min(headShape, bodyShape) + (noise - 0.5) * 0.04);
  let field = mix(1.0, 0.5, smoothstep(-0.28, -0.4, uv.y));
  let still = field * (1.0 - person * 0.93);
  let shown = mix(picture, still, material.hush);
  let screenColor = base * 0.4 + input.signal * material.screenGlow * shown * scan * vignette * (noise * 0.2 + 0.8) + input.signal * band * 0.25 * (1.0 - material.hush);

  // 화면 빛이 앞면에 번진다
  let outside = max(abs(local.xy - SCREEN_CENTER.xy) - SCREEN_HALF, vec2f(0.0));
  let falloff = exp(length(outside) * -12.0);
  let front = smoothstep(SCREEN_CENTER.z - 0.05, SCREEN_CENTER.z, local.z);
  let toScreen = normalize(vec3f(SCREEN_CENTER.xy, SCREEN_CENTER.z + 0.08) - local);
  let facing = max(dot(normalize(input.localNormal), toScreen), 0.0) * 0.75 + 0.25;
  let bodyColor = base + input.signal * material.spill * falloff * front * facing;

  let fogged = airFog(input.world) * select(1.0, 0.72, isScreen);
  let air = airSky(-V);
  return meadowEmit(mix(toDisplay(select(bodyColor, screenColor, isScreen)), air, max(fogged, input.fade)), 1.0);
}
`,
};

/** 하늘 텔레비전 화면 앞의 빛 번짐 (가산 혼합) */
export const SKY_TV_GLOW_MATERIAL: MaterialType = {
  name: 'meadow.skyTvGlow',
  params: [...AIR_PARAMS, { name: 'glow', type: 'f32' }],
  vertex: ['position'],
  state: { bucket: 'transparent', blend: 'additive', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}${SKY_TV_COMMON}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
  @location(1) strength: f32,
  @location(2) fog: f32,
  @location(3) signal: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let corner = v.position.xy;
  let tv = skyTvInstance(v);
  let center = tv.position + rotateByQuat(tv.rotation, (SCREEN_CENTER + vec3f(0.0, 0.0, 0.06)) * tv.scale);
  let toCamera = normalize(frame.cameraPosition - center);
  let screenNormal = rotateByQuat(tv.rotation, vec3f(0.0, 0.0, 1.0));
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), toCamera));
  let up = cross(toCamera, right);
  let size = tv.scale * 1.5;
  let world = center + (right * corner.x + up * corner.y * 0.85) * size;
  var out: VertexOut;
  out.uv = corner;
  out.strength = smoothstep(-0.15, 0.8, dot(screenNormal, toCamera));
  out.fog = max(airFog(center) * 0.7, tvFade(tv.position));
  out.signal = tv.signal;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let r2 = dot(input.uv, input.uv);
  let falloff = max(exp(r2 * -3.2) - ${f(Math.exp(-3.2))}, 0.0);
  let glow = input.signal * falloff * input.strength * material.glow * (1.0 - input.fog);
  if (max(glow.r, max(glow.g, glow.b)) < 0.002) {
    discard;
  }
  return meadowEmit(glow, 1.0);
}
`,
};

/** 하늘 텔레비전을 매단 줄: 카메라를 향한 얇은 띠, 멀면 최소 픽셀 폭으로 넓히고 옅게 */
export const SKY_TV_STRING_MATERIAL: MaterialType = {
  name: 'meadow.skyTvString',
  params: [
    ...AIR_PARAMS,
    { name: 'stringColor', type: 'vec3f' },
    { name: 'stringLength', type: 'f32' },
    { name: 'stringWidth', type: 'f32' },
    { name: 'stringMinPixels', type: 'f32' },
    { name: 'pixelSize', type: 'f32', default: 0.001 },
  ],
  vertex: ['position'],
  state: { bucket: 'transparent', blend: 'alpha', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}${SKY_TV_COMMON}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) across: f32,
  @location(2) coverage: f32,
  @location(3) fade: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let corner = v.position.xy;
  let tv = skyTvInstance(v);
  let attach = tv.position + rotateByQuat(tv.rotation, STRING_ATTACH * tv.scale);
  let up = vec3f(0.0, 1.0, 0.0);
  let center = attach + up * (corner.y * material.stringLength);
  let toCamera = frame.cameraPosition - center;
  let dist = length(toCamera);
  let side = normalize(cross(up, toCamera / max(dist, 1e-4)));
  let minWidth = material.stringMinPixels * material.pixelSize * dist;
  let width = max(material.stringWidth, minWidth);
  let world = center + side * (corner.x * width * 0.5);
  var out: VertexOut;
  out.world = world;
  out.across = corner.x;
  out.coverage = material.stringWidth / width;
  out.fade = 1.0 - tvFade(tv.position);
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let color = linearToSrgb(material.stringColor * (frame.skyColor + frame.lightColor / MEADOW_PI));
  let edge = 1.0 - smoothstep(0.4, 1.0, abs(input.across));
  return meadowEmit(color, edge * sqrt(clamp(input.coverage, 0.0, 1.0)) * input.fade * (1.0 - airFog(input.world)));
}
`,
};

/** 빗줄기: 인스턴스 번호의 해시 자리, 카메라 둘레 상자로 되감기, 속도 방향으로 늘인 반투명 사각형 */
export const RAIN_MATERIAL: MaterialType = {
  name: 'meadow.rain',
  params: [
    ...AIR_PARAMS,
    { name: 'boxMin', type: 'vec3f' },
    { name: 'fall', type: 'f32' },
    { name: 'boxSize', type: 'vec3f' },
    { name: 'fallJitter', type: 'f32' },
    { name: 'velocity', type: 'vec3f' },
    { name: 'streakSeconds', type: 'f32' },
    { name: 'color', type: 'vec3f' },
    { name: 'width', type: 'f32' },
    { name: 'drift', type: 'vec2f' },
    { name: 'opacity', type: 'f32' },
  ],
  vertex: ['position'],
  state: { bucket: 'transparent', blend: 'alpha', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `${MEADOW_SHADING}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) alpha: f32,
  @location(1) across: f32,
}

fn floorMod(x: vec3f, y: vec3f) -> vec3f {
  return x - y * floor(x / y);
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let corner = v.position.xy;
  let id = v.instanceIndex;
  let seed = vec3f(pcg3d(vec3u(id, id * 7u + 3u, 1898u))) / 4294967296.0;
  // 떨어지는 빠르기 몫은 1/60 단위로 끊는다
  let jitter = fract(seed.x * 37.0 + seed.z * 11.0) * 2.0 - 1.0;
  let speed = floor(jitter * material.fallJitter * 60.0 + 0.5) / 60.0 + 1.0;

  let raw = seed * material.boxSize + vec3f(material.drift.x, -(material.fall * speed), material.drift.y);
  let origin = frame.cameraPosition + material.boxMin;
  let local = floorMod(raw - origin, material.boxSize);
  let head = origin + local;

  let velocity = vec3f(material.velocity.x, material.velocity.y * speed, material.velocity.z);
  // 정적에는 줄기가 짧아져 허공에 멈춘 방울이 된다
  let speedNow = max(length(velocity), 1e-3);
  let tail = head - velocity / speedNow * max(speedNow * material.streakSeconds, material.width * 1.6);
  var world = mix(head, tail, corner.y);

  let toCamera = frame.cameraPosition - head;
  let dist = length(toCamera);
  let sideRaw = cross(velocity, toCamera);
  let side = sideRaw / max(length(sideRaw), 1e-4);
  let widen = dist * 0.03 + 1.0;
  world = world + side * corner.x * material.width * widen;

  // 카메라 바로 앞과 상자 가장자리·위아래의 줄기는 흐리게
  let horizontal = length(head.xz - frame.cameraPosition.xz);
  let radius = material.boxSize.x * 0.5;
  var out: VertexOut;
  out.alpha = smoothstep(1.5, 5.0, dist) * (1.0 - smoothstep(radius * 0.5, radius * 0.95, horizontal)) * smoothstep(0.0, 4.0, local.y)
    * (1.0 - smoothstep(material.boxSize.y - 6.0, material.boxSize.y, local.y)) / widen;
  out.across = corner.x;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let alpha = material.opacity * input.alpha * (1.0 - input.across * input.across);
  if (alpha < 0.003) {
    discard;
  }
  return meadowEmit(material.color, alpha);
}
`,
};

/** 번개 줄기와 구름 속 번쩍임이 같이 쓰는 값: 심·번짐 폭, 빛 색 (sRGB), 밝기, 번쩍임 자리·크기·세기 */
const LIGHTNING_PARAMS = [
  ...AIR_PARAMS,
  { name: 'color', type: 'vec3f' },
  { name: 'flash', type: 'f32' },
  { name: 'center', type: 'vec3f' },
  { name: 'size', type: 'f32' },
  { name: 'width', type: 'vec2f' },
  { name: 'glow', type: 'f32' },
] as const;

const LIGHTNING_STATE = { bucket: 'transparent', blend: 'additive', depthWrite: false, cull: 'none', castShadow: false } as const;

/** 번개 줄기: 마디마다 카메라를 향한 사각형, 심과 번짐 두 벌. 꼭짓점: `position` 마디 시작, `normal` 끝, `uv` 모서리, `uv1` (무게, 번짐) */
export const BOLT_MATERIAL: MaterialType = {
  name: 'meadow.bolt',
  params: [...LIGHTNING_PARAMS],
  vertex: ['position', 'normal', 'uv', 'uv1'],
  state: LIGHTNING_STATE,
  shader: /* wgsl */ `${MEADOW_SHADING}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) across: f32,
  @location(1) glow: f32,
  @location(2) weight: f32,
  @location(3) fog: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let start = v.position;
  let end = vertexNormal(v);
  let corner = vertexUv(v);
  let tag = vertexUv1(v);
  var world = mix(start, end, corner.y);
  let toCamera = frame.cameraPosition - world;
  let sideRaw = cross(end - start, toCamera);
  let side = sideRaw / max(length(sideRaw), 1e-4);
  let width = mix(material.width.x, material.width.y, tag.y) * mix(0.55, 1.0, tag.x);
  world = world + side * corner.x * width;
  var out: VertexOut;
  out.across = corner.x;
  out.glow = tag.y;
  out.weight = tag.x;
  out.fog = airFog(world);
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let edge = 1.0 - input.across * input.across;
  let core = edge * edge;
  let halo = edge * edge * edge * 0.22;
  let shape = mix(core, halo, input.glow);
  let tint = mix(vec3f(1.0), material.color, input.glow * 0.8 + 0.2);
  let light = tint * shape * material.flash * mix(0.6, 1.0, input.weight) * (1.0 - input.fog * 0.5);
  if (max(light.r, max(light.g, light.b)) < 0.002) {
    discard;
  }
  return meadowEmit(light, 1.0);
}
`,
};

/** 번개가 친 구름 속 번쩍임: 구름 자리에 카메라를 향한 큰 사각형 */
export const CLOUD_GLOW_MATERIAL: MaterialType = {
  name: 'meadow.cloudGlow',
  params: [...LIGHTNING_PARAMS],
  vertex: ['position'],
  state: LIGHTNING_STATE,
  shader: /* wgsl */ `${MEADOW_SHADING}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) uv: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let corner = v.position.xy;
  let toCamera = normalize(frame.cameraPosition - material.center);
  let right = normalize(cross(vec3f(0.0, 1.0, 0.0), toCamera));
  let up = cross(toCamera, right);
  // 구름 속 빛은 옆으로 넓게 퍼진다
  let world = material.center + (right * corner.x * 1.4 + up * corner.y * 0.8) * material.size;
  var out: VertexOut;
  out.uv = corner;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let r2 = dot(input.uv, input.uv);
  let falloff = max(exp(r2 * -2.5) - ${f(Math.exp(-2.5))}, 0.0);
  let light = material.color * falloff * material.flash * material.glow;
  if (max(light.r, max(light.g, light.b)) < 0.002) {
    discard;
  }
  return meadowEmit(light, 1.0);
}
`,
};

/** 초원의 재질 타입 모두 (확인 도구가 셰이더를 컴파일해 본다) */
export const MEADOW_TYPES: readonly MaterialType[] = [
  SKY_MATERIAL,
  GROUND_MATERIAL,
  GRASS_MATERIAL,
  POLE_MATERIAL,
  WIRE_MATERIAL,
  GIANT_MATERIAL,
  SKY_TV_MATERIAL,
  SKY_TV_GLOW_MATERIAL,
  SKY_TV_STRING_MATERIAL,
  RAIN_MATERIAL,
  BOLT_MATERIAL,
  CLOUD_GLOW_MATERIAL,
];

export { GRASS_MATERIAL, GROUND_MATERIAL };
