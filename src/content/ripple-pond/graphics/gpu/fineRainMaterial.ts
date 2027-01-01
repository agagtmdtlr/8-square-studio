import { Geometry } from '../../../../lib/geometry';
import type { MaterialType } from '../../../../lib/render';
import { TOPS, TOPS_COLUMNS, TOPS_MIN, TOPS_ROWS } from '../../objects/hardTops';
import { BED, WALL } from '../../objects/layout';
import { GUST_WGSL, WIND_TOWARD } from '../../objects/rainWind';

/** 튜닝 "채우는 빗줄기"가 1일 때의 수 */
export const FINE_RAIN = 11000;
/** 내리는 상자: 안뜰과 담 너머 조금까지. 높이는 담 위로 하늘을 배경으로도 보일 만큼 */
const OUT = 3;
const BOX = { x: WALL.minX - OUT, z: WALL.minZ - OUT, wide: WALL.maxX - WALL.minX + OUT * 2, deep: WALL.maxZ - WALL.minZ + OUT * 2, top: 7.5 } as const;

/** 띠 하나의 사각형: x 가로 -1~1, y 꼬리 0 ~ 머리 1 */
export function fineRainGeometry(): Geometry {
  return new Geometry('fine rain quad').setAttribute('position', new Float32Array([-1, 0, 0, 1, 0, 0, 1, 1, 0, -1, 0, 0, 1, 1, 0, -1, 1, 0]), 3);
}

/**
 * 빗줄기 사이를 채우는 가늘고 옅은 비 (`pond.fine-rain`, docs/content/ripplePond.md "채우는 빗줄기"). 물결을 일으키는 파티클과 달리 상태가 없다:
 * 줄기마다 제 박자로 떨어지고, 한 번 떨어질 때마다 시계에서 새 자리를 셈한다. 높이 지도(`hardTops`)로 돌·지붕·흙·물에서 멈춘다.
 */
export const FINE_RAIN_MATERIAL: MaterialType = {
  name: 'pond.fine-rain',
  params: [
    { name: 'clock', type: 'f32', default: 0 },
    { name: 'speed', type: 'f32', default: 8 },
    /** 비를 미는 바람 (m/s) */
    { name: 'wind', type: 'f32', default: 0 },
    { name: 'brightness', type: 'f32', default: 1 },
    { name: 'tint', type: 'vec3f', default: [0.9, 0.95, 1] },
  ],
  buffers: ['tops'],
  vertex: ['position'],
  state: { bucket: 'transparent', blend: 'additive', depthWrite: false, cull: 'none', castShadow: false },
  shader: /* wgsl */ `
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) shown: f32,
}

fn hash3(p: vec3f) -> vec3f {
  var q = fract(p * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yxx) * q.zyx);
}

${GUST_WGSL}
fn landingAt(p: vec2f) -> f32 {
  let cell = vec2i(floor((p - vec2f(${TOPS_MIN.map((v) => v.toFixed(3)).join(', ')})) / ${TOPS.cell.toFixed(3)}));
  if (any(cell < vec2i(0)) || cell.x >= ${TOPS_COLUMNS} || cell.y >= ${TOPS_ROWS}) { return 0.0; }
  // 재질에 꽂는 버퍼는 vec4f로 읽는다
  let i = cell.x + cell.y * ${TOPS_COLUMNS};
  let top = topsBuffer[i / 4][i % 4];
  return select(top, ${BED.soil.toFixed(2)}, top < 0.0);
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let id = f32(v.instanceIndex);
  let own = hash3(vec3f(id, id * 0.37 + 11.0, 7.0));
  let speed = material.speed * (0.75 + 0.4 * own.x);
  let length_ = speed * (0.03 + 0.035 * own.y);
  // 상자를 지나는 시간마다 새 자리에서 다시 떨어진다
  let turn = material.clock * speed / (${BOX.top.toFixed(1)} + length_) + own.z;
  let h = hash3(vec3f(id + 0.5, floor(turn) % 977.0, 3.0));
  let place = vec2f(${BOX.x.toFixed(1)}, ${BOX.z.toFixed(1)}) + h.xy * vec2f(${BOX.wide.toFixed(1)}, ${BOX.deep.toFixed(1)});
  let head = ${BOX.top.toFixed(1)} - fract(turn) * (${BOX.top.toFixed(1)} + length_);
  // 머리가 면에 닿으면 거기서 멈추고 꼬리가 따라 들어간다
  let ground = landingAt(place);
  let y = max(head + (1.0 - v.position.y) * length_, ground);
  // 떠난 때의 바람만큼 기운 곧은 길. 느린 줄기일수록 더 기울고, 모두 \`place\`에 닿는다
  let left = (floor(turn) - own.z) * (${BOX.top.toFixed(1)} + length_) / speed;
  let lean = vec2f(${WIND_TOWARD.map((v) => v.toFixed(3)).join(', ')}) * material.wind * gustAt(left) / speed;
  var world = vec3f(place - lean * (y - ground), y).xzy;
  // 비스듬히 오는 길을 지붕이나 담이 막으면 그리지 않는다
  var open = true;
  for (var i = 1; i < 5; i++) {
    let up = ground + f32(i) * 0.8;
    open = open && landingAt(place - lean * (up - ground)) < up + 0.05;
  }
  let eye = frame.cameraPosition - world;
  let distance = length(eye.xz);
  let pixel = 2.0 * length(eye) / (frame.projection[1][1] * frame.resolution.y);
  let thick = 0.004 + 0.003 * own.y;
  // 기운 선이 한 픽셀 폭이면 계단마다 끊겨 점선처럼 보인다. 두 픽셀에 걸치고 그만큼 옅게 한다
  let wide = max(thick, pixel * 2.0);
  world += normalize(cross(vec3f(lean.x, -1.0, lean.y), eye) + vec3f(1e-6, 0.0, 0.0)) * v.position.x * wide * 0.5;
  // 눈앞의 것은 굵은 선으로 보이므로 지운다
  out.shown = thick / wide * (0.5 + 0.5 * h.z) * smoothstep(0.7, 2.5, distance);
  out.at = v.position.xy;
  out.clip = select(vec4f(0.0, 0.0, 2.0, 1.0), frame.viewProjection * vec4f(world, 1.0), open && head + length_ > ground);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let edge = 1.0 - input.at.x * input.at.x;
  let tail = smoothstep(0.0, 0.6, input.at.y) * smoothstep(1.0, 0.85, input.at.y);
  return vec4f(outputFromLinear(material.tint * edge * tail * input.shown * material.brightness * 0.32), 0.0);
}
`,
};
