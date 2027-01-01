import type { MaterialType } from '../../../../lib/render';
import { CELL, REST_DENSITY, TANK_CELLS } from '../../tank';
import { FIELD_READ_WGSL, GRID, PAD } from './waterSim.wgsl';

/** 작은 값에서 큰 값으로 가는 색 (선형 RGB). 셰이더와 범례(`simPanel.ts`)가 함께 쓴다 */
export const RAMP = [
  [0.02, 0.05, 0.2],
  [0.0, 0.3, 0.5],
  [0.35, 0.8, 0.5],
  [1.0, 0.78, 0.25],
] as const;

/** 색의 끝이 되는 값: 빠르기와 회전은 시뮬레이션 단위, 질량은 한 칸에 든 입자 수, 압력은 상태 방정식의 값 */
export const TOP = { speed: 1.6, mass: REST_DENSITY * 1.5, pressure: 10, spin: 0.6, density: 1.3 } as const;

const f = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const ramp = RAMP.map((c) => `vec3f(${c.map(f).join(', ')})`);

/** 수조와 함께 기우는 자리: 칸 좌표(벽 밖 여유 칸 포함) → 수조 좌표(m) → 월드 */
const SPACE = /* wgsl */ `
const GRID = vec3i(${GRID.join(', ')});
const PAD = ${f(PAD)};
const CELL = ${f(CELL)};
const INNER = vec3f(${TANK_CELLS.map(f).join(', ')});
const FIXED = 1048576.0;

fn fromCell(x: vec3f) -> vec3f {
  let p = (x - PAD - vec3f(INNER.x * 0.5, 0.0, INNER.z * 0.5)) * CELL;
  return material.center + material.axisX * p.x + material.axisY * p.y + material.axisZ * p.z;
}

fn heat(value: f32) -> vec3f {
  let t = clamp(value, 0.0, 1.0) * 3.0;
  return mix(mix(mix(${ramp[0]}, ${ramp[1]}, clamp(t, 0.0, 1.0)), ${ramp[2]}, clamp(t - 1.0, 0.0, 1.0)), ${ramp[3]}, clamp(t - 2.0, 0.0, 1.0));
}

/// 보는 층(z)의 \`n\`번째 칸
fn layerCell(n: u32) -> vec3i {
  return vec3i(i32(n) % GRID.x, i32(n) / GRID.x, i32(floor(material.slice)));
}

/// 격자 칸 하나: 마지막 걸음이 남긴 속도 x·y·z와 질량. 정수 넷(16 B)이 vec4f 한 칸과 크기가 같아 비트만 다시 읽는다
fn gridAt(c: vec3i) -> vec4f {
  return vec4f(bitcast<vec4i>(gridBuffer[c.x + GRID.x * (c.y + GRID.y * c.z)])) / FIXED;
}
`;

const SPACE_PARAMS = [
  { name: 'axisX', type: 'vec3f', default: [1, 0, 0] },
  { name: 'axisY', type: 'vec3f', default: [0, 1, 0] },
  { name: 'axisZ', type: 'vec3f', default: [0, 0, 1] },
  { name: 'center', type: 'vec3f', default: [0, 0, 0] },
  /** 보는 층 (칸 좌표 z) */
  { name: 'slice', type: 'f32', default: PAD + TANK_CELLS[2] / 2 },
  /** 1이면 그 층에 든 입자만 층 앞에 붙여 그린다 */
  { name: 'flat', type: 'f32', default: 0 },
  { name: 'stiffness', type: 'f32', default: 8 },
] as const;

const PLAIN = { cull: 'none', castShadow: false } as const;

/** 격자를 읽지 않는 재질에서는 `gridAt`을 뺀다 */
const withoutGrid = SPACE.slice(0, SPACE.indexOf('/// 격자 칸 하나'));

/** 입자마다 카메라를 보는 작은 공. 색은 버퍼에 든 값 하나다 */
export const POINTS_MATERIAL: MaterialType = {
  name: 'sea.sim-points',
  params: SPACE_PARAMS,
  buffers: ['particles'],
  defines: ['VIEW_PRESSURE', 'VIEW_SPIN', 'VIEW_DOTS'],
  vertex: ['position'],
  state: PLAIN,
  shader: /* wgsl */ `${withoutGrid}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) color: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  // 입자 하나는 vec4f 다섯 칸이다: 자리와 J, 속도, 속도 기울기 C의 세 열
  let first = v.instanceIndex * 5u;
  let position = particlesBuffer[first];
  let velocity = particlesBuffer[first + 1u].xyz;
  let cx = particlesBuffer[first + 2u].xyz;
  let cy = particlesBuffer[first + 3u].xyz;
  let cz = particlesBuffer[first + 4u].xyz;
  var value = length(velocity) / ${f(TOP.speed)};
  if (VIEW_PRESSURE) { value = material.stiffness * (pow(position.w, 5.0) - 1.0) / ${f(TOP.pressure)}; }
  if (VIEW_SPIN) { value = length(vec3f(cy.z - cz.y, cz.x - cx.z, cx.y - cy.x)) / ${f(TOP.spin)}; }
  out.color = heat(value);
  var x = position.xyz;
  let shown = material.flat < 0.5 || floor(x.z) == floor(material.slice);
  if (material.flat > 0.5) { x.z = floor(material.slice) + 1.1; }
  let right = vec3f(frame.view[0].x, frame.view[1].x, frame.view[2].x);
  let up = vec3f(frame.view[0].y, frame.view[1].y, frame.view[2].y);
  let radius = CELL * select(0.3, 0.16, VIEW_DOTS);
  let world = fromCell(x) + (right * v.position.x + up * v.position.y) * radius;
  out.at = v.position.xy;
  out.clip = select(vec4f(0.0, 0.0, 2.0, 1.0), frame.viewProjection * vec4f(world, 1.0), shown);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let r = dot(input.at, input.at);
  if (r > 1.0) { discard; }
  let lit = 0.45 + 0.65 * max(dot(vec3f(input.at, sqrt(1.0 - r)), vec3f(-0.35, 0.72, 0.6)), 0.0);
  if (VIEW_DOTS) { return vec4f(outputFromLinear(vec3f(select(1.0, 0.01, r > 0.42))), 1.0); }
  return vec4f(outputFromLinear(input.color * lit), 1.0);
}
`,
};

/** 한 층의 격자 칸을 네모로 깔고 질량을 색으로 보인다. 벽 밖 여유 칸은 붉은 테두리다 */
export const CELLS_MATERIAL: MaterialType = {
  name: 'sea.sim-cells',
  params: SPACE_PARAMS,
  buffers: ['grid'],
  vertex: ['position'],
  state: PLAIN,
  shader: /* wgsl */ `${SPACE}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec2f,
  @location(1) @interpolate(flat) color: vec3f,
  @location(2) @interpolate(flat) line: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let c = layerCell(v.instanceIndex);
  let mass = gridAt(c).w;
  let x = vec2f(c.xy);
  let outside = any(x < vec2f(PAD)) || any(x >= INNER.xy + PAD);
  out.color = select(vec3f(0.006, 0.01, 0.02), heat(mass / ${f(TOP.mass)}), mass > 0.0);
  out.line = select(vec3f(0.06, 0.09, 0.14), vec3f(0.3, 0.07, 0.04), outside);
  out.at = v.position.xy;
  out.clip = frame.viewProjection * vec4f(fromCell(vec3f(x + v.position.xy * 0.5 + 0.5, f32(c.z) + 1.0)), 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let edge = max(abs(input.at.x), abs(input.at.y));
  return vec4f(outputFromLinear(mix(input.color, input.line, smoothstep(0.84, 0.94, edge))), 1.0);
}
`,
};

/** 한 층의 격자 칸마다 속도의 x·y를 화살표로 놓는다. 길이와 색은 빠르기다 */
export const ARROWS_MATERIAL: MaterialType = {
  name: 'sea.sim-arrows',
  params: SPACE_PARAMS,
  buffers: ['grid'],
  vertex: ['position'],
  state: PLAIN,
  shader: /* wgsl */ `${SPACE}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) @interpolate(flat) color: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let c = layerCell(v.instanceIndex);
  let cell = gridAt(c);
  let speed = length(cell.xy);
  let along = cell.xy / max(speed, 1e-5);
  let size = clamp(speed / ${f(TOP.speed)}, 0.0, 1.0);
  // 모양의 x는 화살표를 따라 -0.5~0.5, y는 가로지르는 폭이다
  let spot = along * v.position.x * (0.35 + 1.25 * size) + vec2f(-along.y, along.x) * v.position.y * (0.4 + 0.5 * size);
  out.color = heat(0.25 + 0.75 * size);
  let world = fromCell(vec3f(vec2f(c.xy) + 0.5 + spot, f32(c.z) + 1.0));
  out.clip = select(vec4f(0.0, 0.0, 2.0, 1.0), frame.viewProjection * vec4f(world, 1.0), cell.w > 0.02);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  return vec4f(outputFromLinear(input.color), 1.0);
}
`,
};

/** 그리기용 밀도 칸의 한 층. `VIEW_COUNTS`는 번지기 전에 센 값, 아니면 다 번진 밀도와 수면(0.5)의 줄 */
export const DENSITY_MATERIAL: MaterialType = {
  name: 'sea.sim-density',
  params: SPACE_PARAMS,
  buffers: ['field', 'counts'],
  defines: ['VIEW_COUNTS'],
  vertex: ['position'],
  state: PLAIN,
  shader: /* wgsl */ `${withoutGrid.replace(/fn layerCell[\s\S]*?\n}\n/, '').replace('/// 보는 층(z)의 `n`번째 칸\n', '')}
${FIELD_READ_WGSL}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) at: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.at = v.position.xy * 0.5 + 0.5;
  out.clip = frame.viewProjection * vec4f(fromCell(vec3f(out.at * INNER.xy + PAD, floor(material.slice) + 1.0)), 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let z = (floor(material.slice) - PAD) * 2.0;
  let c = clamp(vec3i(vec3f(input.at * vec2f(FIELD.xy), z)), vec3i(0), FIELD - 1);
  let i = c.x + FIELD.x * (c.y + FIELD.y * c.z);
  let counted = f32(bitcast<vec4u>(countsBuffer[i / 4])[i % 4]) / 4096.0 * ${f(8 / REST_DENSITY)};
  let spread = fieldBuffer[i].x;
  var color = heat(select(spread, counted, VIEW_COUNTS) / ${f(TOP.density)});
  let p = vec3f(mix(TANK_MIN.xy, TANK_MAX.xy, input.at), TANK_MIN.z + (z + 0.5) * FIELD_CELL);
  let smoothed = densityAt(p);
  let line = abs(smoothed - SURFACE) / max(fwidth(smoothed), 1e-4);
  if (!VIEW_COUNTS) { color = mix(vec3f(1.0), color, smoothstep(0.8, 1.8, line)); }
  return vec4f(outputFromLinear(color), 1.0);
}
`,
};

/** 수조의 열두 모서리 */
export const EDGES_MATERIAL: MaterialType = {
  name: 'sea.sim-edges',
  params: SPACE_PARAMS,
  vertex: ['position'],
  state: PLAIN,
  shader: /* wgsl */ `${withoutGrid}
@vertex
fn vs(v: VertexIn) -> @builtin(position) vec4f {
  // 모서리 번호: 앞 둘은 축, 뒤 두 비트는 나머지 두 축의 끝
  let axis = v.instanceIndex / 4u;
  let side = vec2f(f32(v.instanceIndex & 1u), f32((v.instanceIndex >> 1u) & 1u));
  var low = vec3f(0.0, side);
  var high = vec3f(1.0, side);
  if (axis == 1u) { low = vec3f(side.x, 0.0, side.y); high = vec3f(side.x, 1.0, side.y); }
  if (axis == 2u) { low = vec3f(side, 0.0); high = vec3f(side, 1.0); }
  let a = fromCell(low * INNER + PAD);
  let b = fromCell(high * INNER + PAD);
  let at = mix(a, b, v.position.x + 0.5);
  let across = normalize(cross(b - a, frame.cameraPosition - at));
  return frame.viewProjection * vec4f(at + across * v.position.y * 0.008, 1.0);
}

@fragment
fn fs() -> @location(0) vec4f {
  return vec4f(outputFromLinear(vec3f(0.16, 0.22, 0.3)), 1.0);
}
`,
};
