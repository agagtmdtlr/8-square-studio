import type { MaterialType } from '../../../../lib/render';
import { EYES } from '../../shape';

/** 눈꺼풀 선을 WGSL 상수로 적는다 (사진 픽셀) */
const LIDS = EYES[0].lids.length;
const lidTable = EYES.flatMap((eye) => eye.lids.map(([x, up, low]) => `vec3f(${x.toFixed(2)}, ${up.toFixed(2)}, ${low.toFixed(2)})`)).join(', ');

/**
 * 살갗과 눈 `face.skin` (docs/content/face.md "그리기"). 메시는 앞면 하나이고, 눈은 눈꺼풀 선 안의 픽셀에서 광선을 안구에 쏘아 그린다.
 *   살갗: 사진에서 빛을 뺀 색에 채널마다 폭이 다른 감싼 확산(살 속 번짐), 거칠기 둘을 섞은 윤기, 사진에서 잰 잔굴곡, 코드로 만든 모공.
 *   깜빡임: 위 눈꺼풀 선을 내리고 그만큼 눈꺼풀 그림을 늘여 읽는다.
 *   윤곽: 그림의 투명도로 배경과 섞는다.
 */
const SKIN_SHADER = /* wgsl */ `#import hash, noise, surface, tone
const LID_POINTS = ${LIDS}u;
const LIDS = array<vec3f, ${LIDS * 2}>(${lidTable});
const PHOTO = 1024.0;
/** 눈꺼풀이 늘어나는 띠의 높이 (사진 픽셀) */
const LID_BAND = 7.0;

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let world = modelMatrix(v) * vec4f(v.position, 1.0);
  var out: VertexOut;
  out.clip = frame.viewProjection * world;
  out.world = world.xyz;
  out.normal = normalMatrix(v) * vertexNormal(v);
  out.uv = vertexUv(v);
  return out;
}

// 이 열의 눈꺼풀 [위, 아래]. 눈 밖의 열이면 위가 아래보다 밑이다
fn lidsAt(eye: u32, x: f32) -> vec2f {
  var lids = LIDS;
  let first = eye * LID_POINTS;
  for (var i = first; i < first + LID_POINTS - 1u; i++) {
    let a = lids[i];
    let b = lids[i + 1u];
    if (x >= a.x && x <= b.x) { return mix(a.yz, b.yz, (x - a.x) / (b.x - a.x)); }
  }
  return vec2f(1.0, 0.0);
}

fn toHead(v: vec3f) -> vec3f {
  return material.headX * v.x + material.headY * v.y + material.headZ * v.z;
}

fn ggx(ndh: f32, a: f32) -> f32 {
  let a2 = a * a;
  let d = ndh * ndh * (a2 - 1.0) + 1.0;
  return a2 / (3.14159 * d * d);
}

fn ambientAt(n: vec3f) -> vec3f {
  return mix(material.ambientGround, material.ambientSky, n.y * 0.5 + 0.5);
}

/// 넓은 조명의 부드러운 그림자: 빛에 수직인 둥근 판에서 여러 번 읽어 고른다
fn softShadow(world: vec3f, n: vec3f, l: vec3f, spin: f32) -> f32 {
  let side = normalize(cross(l, vec3f(0.31, 0.85, 0.42)));
  let top = cross(side, l);
  var sum = 0.0;
  for (var i = 0; i < 12; i++) {
    let r = sqrt((f32(i) + 0.5) / 12.0) * material.shadowSoft;
    let a = f32(i) * 2.39996 + spin * 6.28318;
    sum += receivedShadow(world + (side * cos(a) + top * sin(a)) * r + l * r * 0.6, n);
  }
  return sum / 12.0;
}

/// 안구: 머리 기준 광선으로 구를 맞혀 그린다. lid는 위 눈꺼풀에서 내려온 거리 (사진 픽셀)
fn eyeball(eye: u32, world: vec3f, shadow: f32, lid: f32) -> vec3f {
  let center = select(material.eyeRight, material.eyeLeft, eye == 0u);
  let origin = toHead(frame.cameraPosition - material.pivot) + material.neck;
  let ray = normalize(toHead(world - frame.cameraPosition));
  let l = normalize(toHead(frame.lightDirection));
  let oc = origin - center;
  let b = dot(oc, ray);
  let h = b * b - dot(oc, oc) + material.eyeRadius * material.eyeRadius;
  // 빗나가면 가장 가까운 가장자리
  let hit = oc + ray * (-b - sqrt(max(h, 0.0)));
  let n = normalize(hit);
  let gaze = normalize(material.gaze);
  let side = normalize(cross(vec3f(0.0, 1.0, 0.0), gaze));
  let top = cross(gaze, side);
  let on = vec2f(dot(n, side), dot(n, top)) / 0.337;
  let front = step(0.0, dot(n, gaze));
  let r = length(on) + (1.0 - front) * 4.0;
  // 각막 뒤로 들어간 홍채: 비스듬히 보면 안쪽이 밀려 보인다
  let sunk = on + vec2f(dot(ray, side), dot(ray, top)) * 0.16 * (1.0 - smoothstep(0.6, 1.0, r));
  let ri = length(sunk);
  let angle = atan2(sunk.y, sunk.x);
  let fiber = valueNoise2(vec2f(angle * 14.0, ri * 2.2) + f32(eye) * 9.0) * 0.6 + valueNoise2(vec2f(angle * 34.0, ri * 5.0)) * 0.4;
  var iris = mix(material.irisInner, material.irisOuter, smoothstep(0.45, 0.98, ri)) * (0.55 + fiber * 0.9);
  iris *= smoothstep(material.pupil - 0.05, material.pupil + 0.05, ri);
  // 빛 반대쪽 홍채가 밝다 (각막이 모은 빛)
  iris *= 1.0 + 0.5 * clamp(-dot(normalize(sunk + vec2f(1e-4)), vec2f(dot(l, side), dot(l, top))), 0.0, 1.0);
  let vein = smoothstep(0.62, 0.9, valueNoise2(vec2f(on.x * 2.0, on.y * 9.0))) * smoothstep(1.3, 2.6, r);
  var white = material.sclera * mix(vec3f(1.0), vec3f(1.0, 0.72, 0.66), vein * 0.35 + smoothstep(1.7, 2.9, r) * 0.45);
  let base = mix(iris, white, smoothstep(0.93, 1.06, r));
  // 위 눈꺼풀과 속눈썹이 드리운 그늘
  let covered = mix(0.22, 1.0, smoothstep(0.0, 9.0, lid));
  let wrapped = clamp((dot(n, l) + 0.35) / 1.35, 0.0, 1.0);
  var color = base * (ambientAt(n) + frame.lightColor * 0.32 * wrapped * mix(0.45, 1.0, shadow)) * covered;
  // 각막에 비친 네모 조명
  let bulge = normalize(mix(n, normalize(n - gaze * 0.62), (1.0 - smoothstep(0.75, 1.15, r)) * front));
  let mirror = reflect(ray, bulge);
  let lx = normalize(cross(vec3f(0.0, 1.0, 0.0), l));
  let ly = cross(l, lx);
  let q = abs(vec2f(dot(mirror, lx), dot(mirror, ly)));
  let box = (1.0 - smoothstep(0.17, 0.23, max(q.x, q.y))) * step(0.0, dot(mirror, l));
  color += frame.lightColor * box * material.glint * 0.3 * mix(0.3, 1.0, covered);
  color += material.ambientSky * pow(1.0 - max(dot(n, -ray), 0.0), 4.0) * 0.12;
  return color;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let geometry = normalize(input.normal);
  let photo = input.uv * PHOTO;
  let aa = max(fwidth(photo.y), 0.35);
  let eye = select(1u, 0u, photo.x < 510.0);
  let lids = lidsAt(eye, photo.x);
  let lidDrop = clamp(material.blink, 0.0, 1.0);
  // 아래를 보면 위 눈꺼풀이 따라 내려온다
  let closed = clamp(mix(lidDrop, 1.0, max(-material.gaze.y, 0.0) * 1.1) - max(material.gaze.y, 0.0) * 0.35, -0.12, 1.0);
  let upper = mix(lids.x, lids.y + 1.0, closed);
  let has = lids.y > lids.x;
  var uv = input.uv;
  if (has && photo.y > lids.x - LID_BAND && photo.y < upper) {
    uv.y = (lids.x - LID_BAND + (photo.y - lids.x + LID_BAND) * LID_BAND / max(upper - lids.x + LID_BAND, 0.5)) / PHOTO;
  }
  var albedo = textureSampleLevel(albedoTexture, albedoSampler, uv, 0.0).rgb;
  var detail = textureSampleLevel(detailTexture, detailSampler, uv, 0.0).rgb;
  if (has && photo.y > lids.x - LID_BAND && photo.y < upper) {
    // 내려온 눈꺼풀: 사진에는 접힌 좁은 띠뿐이라, 눈 아래 살빛을 뒤집어 펴 넣고 끝에 속눈썹 그늘을 둔다
    let down = clamp((upper - lids.x) / 10.0, 0.0, 1.0);
    let t = (photo.y - lids.x + LID_BAND) / max(upper - lids.x + LID_BAND, 0.5);
    let under = textureSampleLevel(albedoTexture, albedoSampler, vec2f(input.uv.x, (lids.y + 26.0 - t * 12.0) / PHOTO), 0.0).rgb;
    let spread = down * smoothstep(0.0, 0.45, t);
    let lash = 1.0 - 0.82 * (1.0 - smoothstep(0.6, 3.2, upper - photo.y));
    albedo = mix(albedo, under * 0.88 * lash, spread);
    detail = mix(detail, vec3f(0.5, 0.5, 1.0), spread);
  }
  let masks = textureSampleLevel(masksTexture, masksSampler, uv, 0.0).rgb;
  let edge = textureSample(detailTexture, detailSampler, input.uv).b;
  let skin = 1.0 - masks.r;
  let lips = masks.g;

  // 모공: 사진 자리에 붙은 두 겹의 잔 점. 화면에서 픽셀보다 잘아지면 뺀다
  let pore = input.uv * material.poreScale;
  let grain = valueNoise2(pore) * 0.6 + valueNoise2(pore * 2.3 + 7.0) * 0.4;
  let poreKeep = (1.0 - smoothstep(0.35, 0.9, length(fwidth(pore)))) * skin * (1.0 - lips * 0.6);
  let slope = (detail.rg * 2.0 - 1.0) * material.detail;
  // 그림의 +y는 아래쪽이다
  let tangent = normalize(vec3f(1.0, 0.0, 0.0) - geometry * geometry.x);
  let bitangent = cross(geometry, tangent);
  let wrinkled = normalize(geometry - tangent * slope.x + bitangent * slope.y);
  let n = surfaceBump(wrinkled, input.world, grain, poreKeep * material.poreDepth);
  let v = normalize(frame.cameraPosition - input.world);
  let l = normalize(frame.lightDirection);
  let shadow = softShadow(input.world, geometry, l, hash(input.clip.xy, 3.0));

  // 채널마다 폭이 다른 감싼 확산. 그림자 가장자리도 붉게 번진다
  let wrap = mix(vec3f(0.05), material.scatter, skin);
  let soft = mix(dot(n, l), dot(geometry, l), 0.45);
  let around = clamp((vec3f(mix(dot(n, l), soft, skin)) + wrap) / (1.0 + wrap), vec3f(0.0), vec3f(1.0));
  let bleed = pow(vec3f(shadow), mix(vec3f(1.0), vec3f(0.62, 0.95, 1.1), skin));
  let diffuse = around * around * (3.0 - 2.0 * around) * 0.42 + around * 0.16;
  var color = albedo * (frame.lightColor * diffuse * bleed + ambientAt(n));

  // 윤기: 넓은 결과 좁은 결을 섞는다. 입술은 더 매끈하고 머리카락·옷은 거의 없다
  let half = normalize(l + v);
  let ndh = max(dot(n, half), 0.0);
  let ndl = max(dot(n, l), 0.0);
  let ndv = max(dot(n, v), 0.02);
  let rough = mix(material.roughness, material.roughness * 0.72, lips);
  let fresnel = 0.028 + 0.972 * pow(1.0 - max(dot(v, half), 0.0), 5.0);
  let lobes = ggx(ndh, rough) * 0.7 + ggx(ndh, rough * 0.55) * 0.3;
  let shine = lobes * fresnel * ndl / (4.0 * max(ndl, ndv) + 0.1);
  color += frame.lightColor * shine * shadow * material.specular * mix(0.35, 1.0, skin) * 1.6;
  // 뒷빛: 카메라에서 비껴가는 가장자리
  let back = pow(1.0 - ndv, 3.5) * clamp(0.5 - n.x * sign(l.x + 1e-4) * 0.8, 0.0, 1.0);
  color += material.ambientSky * back * material.rim * mix(0.4, 1.0, skin) * (albedo * 0.7 + 0.3);

  if (has) {
    let inside = min(photo.y - upper, lids.y - photo.y);
    let open = smoothstep(-aa * 0.5, aa * 0.8, inside);
    if (open > 0.0) {
      let ball = eyeball(eye, input.world, shadow, photo.y - upper);
      // 아래 눈꺼풀에 고인 물기
      let wet = (1.0 - smoothstep(0.0, 1.8, lids.y - photo.y)) * 0.22;
      color = mix(color, ball + frame.lightColor * wet * 0.12, open);
    }
  }
  return vec4f(outputFromLinear(toneMap(color)), smoothstep(0.08, 0.92, edge));
}
`;

export const SKIN_MATERIAL: MaterialType = {
  name: 'face.skin',
  params: [
    { name: 'headX', type: 'vec3f', default: [1, 0, 0] },
    { name: 'headY', type: 'vec3f', default: [0, 1, 0] },
    { name: 'headZ', type: 'vec3f', default: [0, 0, 1] },
    { name: 'pivot', type: 'vec3f', default: [0, 0, 0] },
    { name: 'neck', type: 'vec3f', default: [0, 0, 0] },
    { name: 'eyeLeft', type: 'vec3f', default: [0, 0, 0] },
    { name: 'eyeRight', type: 'vec3f', default: [0, 0, 0] },
    { name: 'eyeRadius', type: 'f32', default: 0.23 },
    { name: 'gaze', type: 'vec3f', default: [0, 0, 1] },
    { name: 'blink', type: 'f32', default: 0 },
    { name: 'scatter', type: 'vec3f', default: [0, 0, 0] },
    { name: 'ambientSky', type: 'vec3f', default: [0, 0, 0] },
    { name: 'ambientGround', type: 'vec3f', default: [0, 0, 0] },
    { name: 'rim', type: 'f32', default: 0 },
    { name: 'shadowSoft', type: 'f32', default: 0 },
    { name: 'roughness', type: 'f32', default: 0.45 },
    { name: 'specular', type: 'f32', default: 1 },
    { name: 'detail', type: 'f32', default: 1 },
    { name: 'poreScale', type: 'f32', default: 300 },
    { name: 'poreDepth', type: 'f32', default: 0 },
    { name: 'irisInner', type: 'vec3f', default: [0.15, 0.14, 0.08] },
    { name: 'irisOuter', type: 'vec3f', default: [0.03, 0.03, 0.03] },
    { name: 'pupil', type: 'f32', default: 0.34 },
    { name: 'sclera', type: 'vec3f', default: [0.5, 0.48, 0.45] },
    { name: 'glint', type: 'f32', default: 1 },
  ],
  textures: [
    { name: 'albedo', sampler: { filter: 'linear', mipmapFilter: 'linear' } },
    { name: 'detail', sampler: { filter: 'linear', mipmapFilter: 'linear' } },
    { name: 'masks', sampler: { filter: 'linear', mipmapFilter: 'linear' } },
  ],
  vertex: ['position', 'normal', 'uv'],
  state: { bucket: 'transparent', blend: 'alpha', depthWrite: true, castShadow: true, cull: 'none' },
  shader: SKIN_SHADER,
};

/** 배경지 `face.backdrop`: 머리 뒤가 은은하게 밝은 무광 종이 */
const BACKDROP_SHADER = /* wgsl */ `#import hash, color
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let world = modelMatrix(v) * vec4f(v.position, 1.0);
  var out: VertexOut;
  out.clip = frame.viewProjection * world;
  out.world = world.xyz;
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 빛이 온 쪽 반대편이 조금 더 밝다
  let spot = input.world.xy - vec2f(-frame.lightDirection.x * 1.1, 0.35);
  let glow = exp(-dot(spot, spot) * 0.12) * material.glow;
  let low = smoothstep(-3.2, 0.2, input.world.y) * 0.45 + 0.55;
  let base = srgbToLinear(frame.background) * (0.55 + glow) * low;
  // 띠가 지지 않게 한 톤보다 작은 알갱이
  let grain = (hash(input.clip.xy, 1.0) - 0.5) / 255.0;
  return vec4f(outputFromSrgb(linearToSrgb(base) + grain), 1.0);
}
`;

export const BACKDROP_MATERIAL: MaterialType = {
  name: 'face.backdrop',
  params: [{ name: 'glow', type: 'f32', default: 1 }],
  vertex: ['position'],
  shader: BACKDROP_SHADER,
};

export const FACE_TYPES: readonly MaterialType[] = [SKIN_MATERIAL, BACKDROP_MATERIAL];
