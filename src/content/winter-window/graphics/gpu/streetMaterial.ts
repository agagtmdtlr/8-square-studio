import type { MaterialType } from '../../../../lib/render';

/**
 * 유리 밖 눈 내리는 밤거리 (docs/content/winterWindow.md). 카메라를 둘러싼 큰 원통 하나를 이 재질로 그린다.
 * 색은 보는 방향만으로 정한다: 하늘 → 건물 줄(거리가 다른 세 겹, 창과 네온 간판) → 번져 보이는 불빛(눈 때문에 흐려진 가로등·간판)
 * → 아래쪽 젖은 길(횡단보도, 위쪽 풍경의 반사) → 눈송이 세 겹. 입체 물건(승합차·가로등·가까운 눈)은 이 앞에 따로 그린다.
 * 텍스처·리소스가 없다. 시간은 `frame.time`.
 */
const SHADER = /* wgsl */ `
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

fn wh1(p: f32) -> f32 { return fract(sin(p * 127.1 + 11.7) * 43758.5453); }
fn wh2(p: vec2f) -> f32 { return fract(sin(dot(p, vec2f(127.1, 311.7))) * 43758.5453); }
fn wh22(p: vec2f) -> vec2f {
  return fract(sin(vec2f(dot(p, vec2f(127.1, 311.7)), dot(p, vec2f(269.5, 183.3)))) * 43758.5453);
}

fn wNoise(p: vec2f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(mix(wh2(i), wh2(i + vec2f(1.0, 0.0)), u.x), mix(wh2(i + vec2f(0.0, 1.0)), wh2(i + vec2f(1.0, 1.0)), u.x), u.y);
}

// 간판·불빛 색: 주황, 노랑, 빨강, 청록, 흰빛 도는 따뜻한 색
fn wPalette(h: f32) -> vec3f {
  let k = floor(h * 5.0);
  if (k < 1.0) { return vec3f(1.0, 0.36, 0.07); }
  if (k < 2.0) { return vec3f(1.0, 0.78, 0.16); }
  if (k < 3.0) { return vec3f(1.0, 0.1, 0.08); }
  if (k < 4.0) { return vec3f(0.15, 0.85, 1.0); }
  return vec3f(1.0, 0.62, 0.3);
}

// 먼 거리의 건물 한 겹. 방위각을 칸으로 나눠 칸마다 건물 하나(높이·창·간판이 해시로 정해진다). 못 맞으면 알파 0
fn wBuildings(d: vec3f, distance: f32, cellWidth: f32, seed: f32, tall: f32, eye: f32) -> vec4f {
  let hz = max(length(d.xz), 1e-4);
  let az = atan2(d.x, -d.z);
  let s = az * distance;
  let cell = floor(s / cellWidth);
  let fx = fract(s / cellWidth);
  let y = eye + d.y / hz * distance;
  let present = step(0.1, wh1(cell * 1.7 + seed));
  let height = (6.0 + 30.0 * pow(wh1(cell * 3.1 + seed * 2.3), 1.7)) * tall;
  let inside = present * step(0.04, fx) * step(fx, 0.96) * step(y, height) * step(0.0, y);
  if (inside < 0.5) { return vec4f(0.0); }
  // 벽: 어두운 청회색에 길가 불빛이 아래에서 올라온다
  var c = vec3f(0.012, 0.018, 0.034) * (0.7 + 0.6 * wh1(cell + seed));
  c += vec3f(0.55, 0.32, 0.14) * 0.16 * exp(-y / 7.0);
  // 창: 칸마다 켜진 것과 꺼진 것
  let wx = s / 1.3;
  let wy = y / 1.7;
  let win = vec2f(floor(wx), floor(wy));
  let wf = vec2f(fract(wx), fract(wy));
  let mask = step(0.16, wf.x) * step(wf.x, 0.84) * step(0.2, wf.y) * step(wf.y, 0.78);
  let lit = step(0.78, wh2(win + cell * 13.0)) * mask;
  let tint = mix(vec3f(1.0, 0.72, 0.34), vec3f(0.55, 0.82, 1.0), step(0.72, wh2(win.yx + cell * 3.0)));
  c += tint * lit * 0.4 * material.windows;
  // 네온 간판: 세로 띠 (아래층)
  let signOn = step(0.72, wh1(cell * 5.7 + seed));
  let sx = (fx - 0.3) / 0.2;
  let y0 = 3.0 + 7.0 * wh1(cell * 7.3 + seed);
  let sh = 2.0 + 6.0 * wh1(cell * 2.9 + seed);
  let on = signOn * step(0.0, sx) * step(sx, 1.0) * step(y0, y) * step(y, y0 + sh);
  let stripes = 0.78 + 0.22 * sin(y * 5.0 + cell);
  c = mix(c, wPalette(wh1(cell * 11.0 + seed)) * 1.5 * stripes * material.neon, on);
  return vec4f(c, 1.0);
}

// 손으로 놓은 큰 간판 몇 개 (왼쪽 거리): (방위각, 아래 높이각, 폭, 키)
var<private> SIGN_AREA = array<vec4f, 5>(
  vec4f(-0.66, 0.015, 0.045, 0.16),
  vec4f(-0.5, 0.02, 0.035, 0.12),
  vec4f(-0.42, 0.012, 0.075, 0.03),
  vec4f(-0.32, 0.03, 0.04, 0.1),
  vec4f(-0.78, 0.05, 0.09, 0.025),
);
var<private> SIGN_COLOR = array<vec3f, 5>(
  vec3f(1.0, 0.3, 0.06),
  vec3f(1.0, 0.8, 0.18),
  vec3f(1.0, 0.45, 0.12),
  vec3f(1.0, 0.16, 0.1),
  vec3f(0.95, 0.9, 0.75),
);

// 눈에 번져 부드럽게 보이는 불빛 (방위각-높이각 격자의 칸마다 해시로 정한 점 하나)
fn wBokeh(az: f32, el: f32) -> vec3f {
  var acc = vec3f(0.0);
  for (var layer = 0; layer < 2; layer++) {
    let size = select(0.05, 0.095, layer == 1);
    let g = vec2f(az, el) / size;
    let id = floor(g);
    for (var j = -1; j <= 1; j++) {
      for (var i = -1; i <= 1; i++) {
        let cell = id + vec2f(f32(i), f32(j));
        let h = wh22(cell + f32(layer) * 37.0);
        if (h.x > 0.16) { continue; }
        let jitter = wh22(cell * 1.3 + 5.0);
        let center = (cell + 0.2 + 0.6 * jitter) * size;
        if (center.y > 0.17 || center.y < -0.01) { continue; }
        let r = size * (0.2 + 0.28 * h.y);
        let dist = length(vec2f(az, el) - center);
        let disc = smoothstep(r, r * 0.5, dist) * 0.3;
        let core = exp(-dist * dist / (r * r * 5.0));
        let heat = 1.0 - smoothstep(0.0, 0.17, center.y);
        acc += wPalette(wh1(h.y * 91.0 + h.x * 17.0)) * (disc + core * 0.9) * (0.2 + 0.8 * heat) * 0.7;
      }
    }
  }
  for (var k = 0; k < 5; k++) {
    let s = SIGN_AREA[k];
    let q = vec2f((az - s.x) / s.z, (el - s.y) / s.w);
    let edge = smoothstep(1.0, 0.7, abs(q.x * 2.0 - 1.0)) * smoothstep(1.0, 0.7, abs(q.y * 2.0 - 1.0));
    let halo = exp(-(pow(q.x - 0.5, 2.0) / (0.9) + pow(q.y - 0.5, 2.0) / (0.9)));
    acc += SIGN_COLOR[k] * (edge * 1.5 + halo * 0.22);
  }
  return acc;
}

// 하늘과 건물과 불빛: 방향 \`d\`에서 눈에 들어오는 위쪽 풍경 (길 반사에도 쓴다)
fn wCity(d: vec3f, eye: f32) -> vec3f {
  let el = asin(clamp(d.y, -1.0, 1.0));
  let az = atan2(d.x, -d.z);
  let t = clamp(d.y, 0.0, 1.0);
  var col = mix(material.skyHorizon, material.skyTop, pow(t, 0.42));
  // 도시 불빛이 낮은 구름에 번진 따뜻한 띠
  col += vec3f(0.34, 0.18, 0.08) * 0.1 * exp(-t * 7.0) * (0.6 + 0.8 * wNoise(vec2f(az * 6.0, 1.0)));
  let haze = mix(material.skyHorizon, vec3f(0.14, 0.2, 0.34), 0.5);
  let far = wBuildings(d, 62.0, 9.0, 31.0, 1.5, eye);
  col = mix(col, mix(far.rgb, haze, 0.35), far.a);
  let mid = wBuildings(d, 38.0, 7.0, 17.0, 1.0, eye);
  col = mix(col, mix(mid.rgb, haze, 0.12), mid.a);
  let near = wBuildings(d, 24.0, 5.5, 5.0, 0.7, eye);
  col = mix(col, near.rgb, near.a);
  col += wBokeh(az, el) * material.bokeh;
  return col;
}

// 방향 \`d\`로 보이는 눈송이 세 겹의 밝기. 방위각-높이각 격자의 칸마다 눈송이 하나가 떨어지며 살랑인다
fn wFlakes(d: vec3f) -> f32 {
  let el = asin(clamp(d.y, -1.0, 1.0));
  let az = atan2(d.x, -d.z);
  var sum = 0.0;
  for (var l = 0; l < 3; l++) {
    let fl = f32(l);
    let size = 0.012 + 0.011 * fl;
    let speed = 0.012 + 0.016 * fl;
    let sway = sin(frame.time * (0.7 + 0.3 * fl) + el * (40.0 - 8.0 * fl)) * 0.0025 * (1.0 + fl);
    let p = vec2f(az + sway, el + frame.time * speed) / size;
    let id = floor(p);
    let f = fract(p);
    let h = wh22(id + fl * 17.0);
    if (h.x > 0.5) { continue; }
    let center = 0.2 + 0.6 * h;
    let radius = (0.0008 + 0.0007 * fl) * (0.6 + 0.8 * h.y);
    let dist = length((f - center) * size);
    sum += smoothstep(radius, radius * 0.25, dist) * (0.45 + 0.55 * h.y);
  }
  return sum;
}

// 길: 어두운 젖은 아스팔트, 횡단보도, 위쪽 풍경이 세로로 길게 번져 비친다
fn wGround(d: vec3f, eye: f32) -> vec3f {
  let t = eye / max(-d.y, 1e-3);
  let p = frame.cameraPosition.xz + d.xz * t;
  var col = vec3f(0.012, 0.016, 0.026);
  col += vec3f(0.02, 0.022, 0.03) * wNoise(p * 2.4);
  // 길가 인도 (유리 바로 밖)
  let curb = smoothstep(-7.4, -7.0, p.y);
  col = mix(col, vec3f(0.06, 0.065, 0.085), curb);
  // 횡단보도: 가로로 놓인 줄무늬
  let band = step(-11.2, p.y) * step(p.y, -8.2) * step(-1.5, p.x);
  let stripe = step(fract(p.x * 0.75), 0.58);
  let wear = 0.7 + 0.3 * wNoise(p * 5.0);
  col = mix(col, vec3f(0.5, 0.53, 0.58) * 0.5 * wear, band * stripe * 0.9);
  // 젖은 반사: 높이를 늘려 세 번 보고 평균 (세로로 길게 번진다)
  let grazing = pow(1.0 - clamp(-d.y, 0.0, 1.0), 2.2);
  var refl = vec3f(0.0);
  for (var k = 0; k < 3; k++) {
    let stretch = 1.0 + 0.5 * f32(k);
    let rd = normalize(vec3f(d.x, -d.y * stretch * 1.0, d.z));
    refl += wCity(rd, eye) / 3.0;
  }
  col += refl * material.wet * (0.04 + 0.3 * grazing) * (0.5 + 0.8 * wNoise(p * 1.7 + vec2f(0.0, p.x * 0.3)));
  // 먼 곳은 안개처럼 하늘색으로 녹는다
  return mix(col, mix(material.skyHorizon, vec3f(0.1, 0.14, 0.25), 0.4), 1.0 - exp(-t * 0.008));
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let d = normalize(input.world - frame.cameraPosition);
  let eye = frame.cameraPosition.y - material.groundY;
  var col: vec3f;
  if (d.y < -0.004) {
    col = wGround(d, eye);
  } else {
    col = wCity(d, eye);
  }
  col *= material.brightness;
  col += vec3f(0.8, 0.88, 1.0) * wFlakes(d) * material.flakes;
  return vec4f(outputFromLinear(col), 1.0);
}
`;

export const STREET_MATERIAL: MaterialType = {
  name: 'winter.street',
  params: [
    { name: 'brightness', type: 'f32', default: 1 },
    { name: 'neon', type: 'f32', default: 1 },
    { name: 'windows', type: 'f32', default: 1 },
    { name: 'bokeh', type: 'f32', default: 1 },
    { name: 'wet', type: 'f32', default: 1 },
    { name: 'flakes', type: 'f32', default: 1 },
    /** 바깥 길바닥 높이 (월드 y) */
    { name: 'groundY', type: 'f32', default: -0.12 },
    { name: 'skyTop', type: 'vec3f', default: [0.004, 0.014, 0.1] },
    { name: 'skyHorizon', type: 'vec3f', default: [0.04, 0.08, 0.22] },
  ],
  vertex: ['position'],
  state: { cull: 'none', castShadow: false },
  shader: SHADER,
};

/**
 * 가로등·신호등·차 불빛 둘레의 번진 빛무리: 카메라를 보는 부드러운 판 하나를 더하기로 그린다. 판의 가운데는 노드 자리.
 * 안쪽은 밝은 심, 바깥은 눈 때문에 퍼진 둥근 번짐.
 */
export const GLOW_MATERIAL: MaterialType = {
  name: 'winter.glow',
  params: [
    { name: 'color', type: 'vec3f', default: [1, 0.6, 0.25] },
    { name: 'size', type: 'f32', default: 0.6 },
    { name: 'intensity', type: 'f32', default: 1 },
  ],
  vertex: ['position'],
  state: { bucket: 'transparent', blend: 'additive', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) quad: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let center = object.world[3].xyz;
  let right = vec3f(frame.view[0][0], frame.view[1][0], frame.view[2][0]);
  let up = vec3f(frame.view[0][1], frame.view[1][1], frame.view[2][1]);
  let world = center + (right * v.position.x + up * v.position.y) * material.size;
  var out: VertexOut;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  out.quad = v.position.xy;
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let r = length(input.quad);
  if (r > 1.0) { discard; }
  let core = exp(-r * r * 22.0);
  let halo = exp(-r * r * 4.5) * 0.28;
  let rim = smoothstep(1.0, 0.55, r) * 0.1;
  return vec4f(outputFromLinear(material.color * (core + halo + rim) * material.intensity), 0.0);
}
`,
};
