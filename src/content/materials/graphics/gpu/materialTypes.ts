import type { MaterialType } from '../../../../lib/render';

/**
 * 재질 격자의 gpu 길 재질 타입 (docs/content/materials.md, 포팅 단계 6).
 * 이름은 `materials.<이름>`. 공용 조각(`color`·`noise`)은 `installShading`이 넣는다.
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
  var p = v.position;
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

/** Quicksand Glow: 두꺼운 속은 남색, 얇아질수록 보라를 거쳐 호박색. 고운 모래알이 몸을 따라 흘러내린다 */
export const QUICKSAND_MATERIAL = body(
  'quicksand',
  /* wgsl */ `${INSIDE}
// 칸마다 하나씩 놓인 둥근 모래알 (0~1). 칸의 일부만 밝다
fn sandGrain(p: vec3f, share: f32) -> f32 {
  let cell = floor(p);
  let seed = hash3(cell);
  let center = vec3f(0.3) + 0.4 * vec3f(hash3(cell + 17.0), hash3(cell + 31.0), hash3(cell + 53.0));
  return smoothstep(0.42, 0.12, length(fract(p) - center)) * step(1.0 - share, seed);
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 무늬가 아래로 흐르고 옆으로 조금 휘돈다
  let drift = vec3f(sin(input.local.y * 3.0 + frame.time * 0.3) * 0.06, frame.time * 0.1, 0.0);
  let flow = fbm3(input.local * vec3f(2.4, 1.7, 2.4) + drift * 2.0) - 0.5;
  let fine = (input.local + drift) * 44.0;
  let fade = clamp(1.6 - length(fwidth(fine)), 0.0, 1.0);
  let dust = (valueNoise3(fine) - 0.5) * fade;
  // 0 얇은 가장자리 ~ 1 깊은 속. 알갱이가 경계를 흩뜨린다
  let deep = clamp(input.uv.x + flow * 0.42 + dust * 0.22, 0.0, 1.0);
  let amber = srgbToLinear(vec3f(1.0, 0.7, 0.24));
  let ember = srgbToLinear(vec3f(0.93, 0.42, 0.26));
  let violet = srgbToLinear(vec3f(0.42, 0.25, 0.62));
  let navy = srgbToLinear(vec3f(0.08, 0.06, 0.22));
  var color = mix(amber, ember, smoothstep(0.02, 0.24, deep));
  color = mix(color, violet, smoothstep(0.16, 0.46, deep));
  color = mix(color, navy, smoothstep(0.4, 0.85, deep));
  color *= mix(0.72, 1.12, softLight(input)) * (1.0 + dust * 0.5);
  // 반짝이는 알: 가장자리에 많고 속으로 갈수록 드물다
  let spark = sandGrain((input.local + drift) * 26.0, mix(0.2, 0.05, deep));
  color += spark * mix(amber, vec3f(1.0, 0.86, 0.6), 0.5) * mix(0.75, 0.3, deep) * clamp(1.6 - length(fwidth(input.local)) * 26.0, 0.0, 1.0);
  color += pow(1.0 - facing(input), 3.0) * amber * 0.45 + highlight(input, 18.0) * vec3f(0.03, 0.02, 0.06) + amber * seam(input, 0.05) * 0.35;
  return vec4f(outputFromLinear(color), 1.0);
}`,
);

/** Aurora Edge: 은은한 광택이 도는 검은 몸. 얇은 가장자리와 이음선에 파랑~보라 빛이 모이고, 색 띠가 몸을 따라 흐른다 */
export const AURORA_MATERIAL = body(
  'aurora',
  /* wgsl */ `${INSIDE}
@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 몸을 비스듬히 가로지르는 색 띠: 파랑 → 보라 → 분홍
  let wave = 0.5 + 0.5 * sin(input.local.x * 1.9 + input.local.y * 2.3 + input.local.z * 1.5 + frame.time * 0.35);
  let blue = srgbToLinear(vec3f(0.12, 0.5, 1.0));
  let violet = srgbToLinear(vec3f(0.52, 0.3, 1.0));
  let pink = srgbToLinear(vec3f(1.0, 0.36, 0.86));
  let tint = mix(mix(blue, violet, smoothstep(0.0, 0.6, wave)), pink, smoothstep(0.6, 1.0, wave));
  // 가장자리에서 안쪽으로 옅어지는 커튼. 결이 고르지 않아 일렁인다
  let curtain = 0.75 + 0.5 * fbm3(input.local * vec3f(3.2, 3.2, 3.2) + vec3f(0.0, 0.0, frame.time * 0.12));
  // 계단 줄이기(MSAA)에서는 윤곽 픽셀의 값이 삼각형 밖으로 넘칠 수 있어 0에서 자른다. 자르지 않으면 exp가 터져 흰 점이 번진다
  let near = exp(-max(input.uv.x, 0.0) / (0.16 * curtain));
  let graze = pow(1.0 - facing(input), 3.0);
  var color = srgbToLinear(vec3f(0.05, 0.05, 0.09)) * mix(0.35, 1.3, softLight(input));
  color += tint * (near * 0.85 + graze * 0.55);
  color += mix(tint, vec3f(0.75, 0.9, 1.0), 0.55) * seam(input, 0.03) * 1.1;
  // 검은 몸의 굴곡은 광택으로 읽힌다
  color += highlight(input, 9.0) * vec3f(0.026, 0.03, 0.055) + highlight(input, 60.0) * 0.16;
  return vec4f(outputFromLinear(color), 1.0);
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

/** Cathode Tube: 볼록한 초록 화면. 주사선이 몸에 붙어 굴곡을 따라 휘고, 가운데는 연두, 가장자리는 짙은 초록이다 */
export const CATHODE_MATERIAL = body(
  'cathode',
  /* wgsl */ `${INSIDE}
const SCAN_LINES = 17.0;

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  // 두께만큼 줄을 밀어 올려 볼록한 화면처럼 휜다
  let scan = (input.local.y + input.uv.y * 0.16) * SCAN_LINES;
  // 줄이 픽셀보다 가늘어지면 고른 밝기로 옅어진다
  let width = fwidth(scan);
  let wave = 0.5 + 0.5 * cos(scan * 6.2831853);
  let line = mix(0.62, mix(0.3, 1.0, smoothstep(0.12, 0.62, wave)), clamp(1.5 - width * 2.5, 0.0, 1.0));
  let core = srgbToLinear(vec3f(0.7, 0.98, 0.32));
  let phosphor = srgbToLinear(vec3f(0.2, 0.82, 0.28));
  let dark = srgbToLinear(vec3f(0.1, 0.58, 0.26));
  let center = smoothstep(0.05, 1.0, input.uv.x) * mix(0.35, 1.0, facing(input));
  var color = mix(mix(dark, phosphor, smoothstep(0.0, 0.35, input.uv.x)), core, center);
  // 화면을 천천히 훑어 내리는 밝은 띠와 아주 옅은 깜박임
  let sweep = (fract(input.local.y * 0.45 + frame.time * 0.16) - 0.5) / 0.09;
  color *= line * (1.0 + 0.28 * exp(-sweep * sweep)) * (0.98 + 0.02 * sin(frame.time * 41.0));
  color *= mix(0.68, 1.1, softLight(input)) * (1.0 - 0.35 * seam(input, 0.014));
  // 유리 겉: 비스듬한 곳의 초록 빛과 둥근 광택
  color += pow(1.0 - facing(input), 3.0) * srgbToLinear(vec3f(0.4, 1.0, 0.5)) * 0.4 + highlight(input, 70.0) * srgbToLinear(vec3f(0.8, 1.0, 0.8)) * 0.3;
  return vec4f(outputFromLinear(color), 1.0);
}`,
);

/**
 * Brushed Titanium: 가로 결이 난 금속. 창문이 비치는 방 대신 넓고 부드러운 조명 셋을 비추고, 반사를 결에 수직으로 길게 흐린다
 * (docs/content/materials.md "티타늄 결").
 */
export const TITANIUM_MATERIAL = body(
  'titanium',
  /* wgsl */ `${INSIDE}
const BLUR_TAPS = 5;

// 넓은 조명만 있는 스튜디오: 왼쪽 위의 큰 면, 오른쪽의 좁은 면, 바닥에서 되비친 빛
fn studio(r: vec3f) -> vec3f {
  let key = smoothstep(0.05, 1.0, dot(r, normalize(vec3f(-0.5, 0.75, 0.55))));
  let side = smoothstep(0.4, 1.0, dot(r, normalize(vec3f(0.92, 0.1, 0.3))));
  let floor = smoothstep(0.1, 1.0, -r.y);
  return vec3f(0.13, 0.135, 0.15) + vec3f(1.5, 1.46, 1.38) * key + vec3f(0.5, 0.54, 0.62) * side + vec3f(0.26, 0.23, 0.2) * floor;
}

// 결 한 겹: 높이로 가는 줄을 긋고, 결을 따라서는 천천히 바뀌어 줄이 길게 이어지다 끊긴다. 픽셀보다 가늘면 지운다
fn brushed(p: vec3f, lines: f32) -> f32 {
  let fade = clamp(1.5 - fwidth(p.y * lines) * 1.6, 0.0, 1.0);
  return (valueNoise3(vec3f(p.x * 2.2, p.y * lines, p.z * 2.2)) - 0.5) * fade;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let n = normalize(input.normal);
  let v = normalize(frame.cameraPosition - input.world);
  // 결은 몸을 가로로 감는 고리다. 맨 위와 맨 아래(고리가 한 점이 되는 곳)만 몸의 가로 축으로 이어 준다
  let up = normalize((object.world * vec4f(0.0, 1.0, 0.0, 0.0)).xyz);
  let axis = normalize((object.world * vec4f(1.0, 0.0, 0.0, 0.0)).xyz);
  let ring = cross(up, n);
  let along = normalize(ring + (axis - n * dot(axis, n)) * smoothstep(0.3, 0.0, length(ring)));
  let across = cross(n, along);
  let grain = brushed(input.local, 34.0) * 0.7 + brushed(input.local, 78.0) * 0.5;
  // 홈마다 면이 조금씩 기울어 결에 수직으로 반사가 번진다
  var light = vec3f(0.0);
  for (var i = 0; i < BLUR_TAPS; i++) {
    let tilt = (f32(i) / f32(BLUR_TAPS - 1) - 0.5) * 0.8 + grain * 0.35;
    light += studio(reflect(-v, normalize(n + across * tilt)));
  }
  light /= f32(BLUR_TAPS);
  let base = vec3f(0.6, 0.61, 0.64);
  let fresnel = base + (1.0 - base) * pow(1.0 - max(dot(n, v), 0.0), 5.0) * 0.6;
  var color = fresnel * light * (1.0 + grain * 0.55);
  // 이음선은 두 판이 맞물린 홈이다
  color *= 1.0 - 0.6 * seam(input, 0.012);
  return vec4f(outputFromLinear(color), 1.0);
}`,
);

/** Toon Shade: 또렷하게 끊긴 세 단계 색과 작은 광택, 이음선을 따라 두른 잉크 띠. 외곽선은 공용 `outline`이 그린다 */
export const TOON_SHADE_MATERIAL = body(
  'toon',
  /* wgsl */ `// 경계를 한 픽셀 폭으로만 풀어 계단 자국을 없앤다
fn toonStep(edge: f32, x: f32) -> f32 {
  let soft = max(fwidth(x), 1e-4);
  return smoothstep(edge - soft, edge + soft, x);
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let n = normalize(input.normal);
  let l = normalize(frame.lightDirection);
  let lit = dot(n, l);
  var color = mix(vec3f(0.3, 0.55, 0.36), vec3f(0.49, 0.74, 0.3), toonStep(0.12, lit));
  color = mix(color, vec3f(0.65, 0.86, 0.3), toonStep(0.52, lit));
  let half = normalize(l + normalize(frame.cameraPosition - input.world));
  color = mix(color, vec3f(0.95, 1.0, 0.8), toonStep(0.988, dot(n, half)));
  // 이음선은 외곽선과 같은 잉크로 두른 띠다
  color = mix(color, material.ink, (1.0 - toonStep(0.022, abs(input.local.z))) * step(input.uv.x, 0.3));
  return vec4f(outputFromSrgb(color), 1.0);
}`,
  { params: [{ name: 'ink', type: 'vec3f', default: [0.36, 0.14, 0.72] }] },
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
  TOON_SHADE_MATERIAL,
  LABEL_MATERIAL,
];
