import { UniformLayout } from '../../../../lib/gpu';
import { CELL, REST_DENSITY, STEP_TIME, TANK_CELLS, TANK_SIZE } from '../../tank';

/** 벽 바깥의 여유 칸 수 (입자 하나가 둘레 27칸에 나눠 쓰므로 벽 밖 칸이 있어야 한다) */
export const PAD = 2;
export const GRID = TANK_CELLS.map((n) => n + PAD * 2) as [number, number, number];
export const GRID_COUNT = GRID[0] * GRID[1] * GRID[2];
/** 그리는 밀도 칸: 계산 칸 하나를 한 변에 둘로 나눈다 */
export const FIELD_SCALE = 2;
export const FIELD = TANK_CELLS.map((n) => n * FIELD_SCALE) as [number, number, number];
export const FIELD_COUNT = FIELD[0] * FIELD[1] * FIELD[2];
/** 바닥 빛무늬 지도의 칸 수와, 칸 하나에 한 변으로 쏘는 빛줄기 수 */
export const CAUSTICS = [FIELD[0] * 2, FIELD[2] * 2] as const;
export const PHOTONS_PER_TEXEL = 2;
/** 입자 하나의 크기 (바이트): 자리, 속도, 둘레 속도의 기울기 세 열 */
export const PARTICLE_BYTES = 80;
export const WORKGROUP = 64;

export const SIM_LAYOUT = new UniformLayout('Sim', [
  { name: 'force', type: 'vec3f' },
  { name: 'count', type: 'u32' },
  { name: 'stirOrigin', type: 'vec3f' },
  { name: 'stirHold', type: 'f32' },
  { name: 'stirDirection', type: 'vec3f' },
  { name: 'stirRadius', type: 'f32' },
  { name: 'stirVelocity', type: 'vec3f' },
  { name: 'stiffness', type: 'f32' },
  { name: 'sun', type: 'vec3f' },
  { name: 'viscosity', type: 'f32' },
  { name: 'refraction', type: 'f32' },
  { name: 'smoothing', type: 'f32' },
]);

const f = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const vec = (v: readonly number[]): string => `vec3f(${v.map(f).join(', ')})`;
const veci = (v: readonly number[]): string => `vec3i(${v.join(', ')})`;

const PARTICLE = /* wgsl */ `struct Particle {
  position: vec4f,
  velocity: vec4f,
  affine: mat3x3f,
}
`;

/**
 * 물 시뮬레이션 한 걸음 (MLS-MPM, docs/content/squareSea.md "시뮬레이션"). 단위는 칸과 시간 단위(`TIME_PER_SECOND`)다.
 * 격자 칸은 정수 넷(운동량 x y z, 질량)이고 여러 입자가 한꺼번에 더하도록 고정 소수점 원자 더하기를 쓴다.
 */
export const SIM_WGSL = /* wgsl */ `${SIM_LAYOUT.wgsl}
${PARTICLE}
@group(0) @binding(0) var<uniform> sim: Sim;
@group(0) @binding(1) var<storage, read_write> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> grid: array<atomic<i32>>;

const GRID = ${veci(GRID)};
const LOW = ${f(PAD)};
const HIGH = ${vec(TANK_CELLS.map((n) => n + PAD))};
const DT = ${f(STEP_TIME)};
const FIXED = 1048576.0;
const RELAX = 0.1;
const REST = ${f(REST_DENSITY)};

fn cellIndex(c: vec3i) -> u32 {
  return u32(c.x + GRID.x * (c.y + GRID.y * c.z)) * 4u;
}

// 2차 B-스플라인: 둘레 세 칸에 나누는 몫
fn weights(x: vec3f) -> array<vec3f, 3> {
  let d = x - floor(x) - 0.5;
  return array<vec3f, 3>(0.5 * (0.5 - d) * (0.5 - d), 0.75 - d * d, 0.5 * (0.5 + d) * (0.5 + d));
}

fn addMomentum(at: u32, m: vec3f) {
  let q = vec3i(round(m * FIXED));
  atomicAdd(&grid[at], q.x);
  atomicAdd(&grid[at + 1u], q.y);
  atomicAdd(&grid[at + 2u], q.z);
}

@compute @workgroup_size(${WORKGROUP})
fn clearGrid(@builtin(global_invocation_id) id: vec3u) {
  let at = id.x * 4u;
  if (at >= arrayLength(&grid)) { return; }
  for (var i = 0u; i < 4u; i++) { atomicStore(&grid[at + i], 0); }
}

// 입자 → 격자: 질량과 운동량 (APIC)
@compute @workgroup_size(${WORKGROUP})
fn scatterMass(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= sim.count) { return; }
  let p = particles[id.x];
  let x = p.position.xyz;
  var w = weights(x);
  let base = vec3i(floor(x)) - 1;
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    let weight = w[i].x * w[j].y * w[k].z;
    let c = base + vec3i(i, j, k);
    let away = vec3f(c) + 0.5 - x;
    let at = cellIndex(c);
    addMomentum(at, weight * (p.velocity.xyz + p.affine * away));
    atomicAdd(&grid[at + 3u], i32(round(weight * FIXED)));
  } } }
}

// 입자 → 격자: 둘레 질량으로 밀도를 재고, 눌린 만큼의 압력과 끈끈함을 운동량에 더한다 (MLS-MPM)
@compute @workgroup_size(${WORKGROUP})
fn scatterStress(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= sim.count) { return; }
  let p = particles[id.x];
  let x = p.position.xyz;
  var w = weights(x);
  let base = vec3i(floor(x)) - 1;
  var density = 0.0;
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    density += w[i].x * w[j].y * w[k].z * f32(atomicLoad(&grid[cellIndex(base + vec3i(i, j, k)) + 3u])) / FIXED;
  } } }
  // 벽 밖에는 물이 없어 벽 곁에서는 덜 재어진다. 잰 둘레가 수조 안에 든 몫으로 나눈다
  let inside = 1.0 / (1.0 + exp(-2.4 * (x - LOW))) * (1.0 / (1.0 + exp(-2.4 * (HIGH - x))));
  density /= max(inside.x * inside.y * inside.z, 0.12);
  // 재어 본 밀도만 쓰면 알갱이 무늬가 힘이 되어 물이 스스로 끓는다. 속도의 퍼짐으로 이어 온 값에 잰 값을 조금씩만 섞는다
  let squeeze = clamp(mix(p.position.w, density / REST, RELAX), 0.6, 1.6);
  particles[id.x].position.w = squeeze;
  let squeeze2 = squeeze * squeeze;
  let pressure = max(-0.1, sim.stiffness * (squeeze2 * squeeze2 * squeeze - 1.0));
  var stress = (p.affine + transpose(p.affine)) * sim.viscosity;
  stress[0][0] -= pressure;
  stress[1][1] -= pressure;
  stress[2][2] -= pressure;
  let push = stress * (-4.0 * DT / max(density, 1e-3));
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    let c = base + vec3i(i, j, k);
    let away = vec3f(c) + 0.5 - x;
    addMomentum(cellIndex(c), push * away * (w[i].x * w[j].y * w[k].z));
  } } }
}

// 격자: 운동량 → 속도, 힘(중력·기울기·밀기)과 젓는 막대, 벽
@compute @workgroup_size(${WORKGROUP})
fn moveGrid(@builtin(global_invocation_id) id: vec3u) {
  let at = id.x * 4u;
  if (at >= arrayLength(&grid)) { return; }
  let mass = f32(atomicLoad(&grid[at + 3u])) / FIXED;
  if (mass <= 0.0) { return; }
  let momentum = vec3f(f32(atomicLoad(&grid[at])), f32(atomicLoad(&grid[at + 1u])), f32(atomicLoad(&grid[at + 2u]))) / FIXED;
  var v = momentum / mass + sim.force * DT;
  let n = i32(id.x);
  let c = vec3i(n % GRID.x, (n / GRID.x) % GRID.y, n / (GRID.x * GRID.y));
  let x = vec3f(c) + 0.5;
  if (sim.stirHold > 0.0) {
    let to = x - sim.stirOrigin;
    let along = dot(to, sim.stirDirection);
    let off = length(to - sim.stirDirection * along);
    let hold = sim.stirHold * smoothstep(sim.stirRadius, sim.stirRadius * 0.4, off);
    let slide = sim.stirDirection * dot(v, sim.stirDirection);
    v = mix(v, sim.stirVelocity + slide, hold * 0.5);
  }
  // 한 걸음에 칸 하나를 넘지 않는다
  let speed = length(v);
  v *= min(1.0, 0.9 / (DT * max(speed, 1e-6)));
  // 벽: 밖으로 나가는 몫만 없앤다 (미끄러지고, 떨어져 나올 수 있다)
  v = select(v, max(v, vec3f(0.0)), x < vec3f(LOW + 1.0));
  v = select(v, min(v, vec3f(0.0)), x > HIGH - 1.0);
  atomicStore(&grid[at], i32(round(v.x * FIXED)));
  atomicStore(&grid[at + 1u], i32(round(v.y * FIXED)));
  atomicStore(&grid[at + 2u], i32(round(v.z * FIXED)));
}

// 격자 → 입자: 속도와 그 기울기를 읽고 자리를 옮긴다
@compute @workgroup_size(${WORKGROUP})
fn gather(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= sim.count) { return; }
  let x = particles[id.x].position.xyz;
  var w = weights(x);
  let base = vec3i(floor(x)) - 1;
  var velocity = vec3f(0.0);
  var affine = mat3x3f();
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    let c = base + vec3i(i, j, k);
    let at = cellIndex(c);
    let v = vec3f(f32(atomicLoad(&grid[at])), f32(atomicLoad(&grid[at + 1u])), f32(atomicLoad(&grid[at + 2u]))) / FIXED * (w[i].x * w[j].y * w[k].z);
    let away = vec3f(c) + 0.5 - x;
    velocity += v;
    affine += mat3x3f(v * away.x, v * away.y, v * away.z);
  } } }
  let next = clamp(x + velocity * DT, vec3f(LOW + 0.02), HIGH - 0.02);
  particles[id.x].position = vec4f(next, particles[id.x].position.w * (1.0 - DT * 4.0 * (affine[0][0] + affine[1][1] + affine[2][2])));
  particles[id.x].velocity = vec4f(velocity, 0.0);
  particles[id.x].affine = affine * 4.0;
}
`;

/** 밀도 칸 읽기 (컴퓨트와 재질이 함께 쓴다). 칸마다 x·y로 이웃한 네 값을 묶어 두어 두 번만 읽고 고르게 잇는다 */
export const FIELD_READ_WGSL = /* wgsl */ `
const TANK_MIN = ${vec([-TANK_SIZE[0] / 2, 0, -TANK_SIZE[2] / 2])};
const TANK_MAX = ${vec([TANK_SIZE[0] / 2, TANK_SIZE[1], TANK_SIZE[2] / 2])};
const FIELD = ${veci(FIELD)};
const FIELD_CELL = ${f(CELL / FIELD_SCALE)};
const SURFACE = 0.5;

/// 수조 좌표(m)의 물 밀도. 1이 쉬는 물, \`SURFACE\`가 수면이다
fn densityAt(p: vec3f) -> f32 {
  let q = clamp((p - TANK_MIN) / FIELD_CELL - 0.5, vec3f(0.0), vec3f(FIELD - 1));
  let c = vec3i(q);
  let t = q - vec3f(c);
  let at = c.x + FIELD.x * (c.y + FIELD.y * c.z);
  let layer = FIELD.x * FIELD.y * select(0, 1, c.z < FIELD.z - 1);
  let four = mix(fieldBuffer[at], fieldBuffer[at + layer], t.z);
  let two = mix(four.xy, four.zw, t.y);
  return mix(two.x, two.y, t.x);
}

/// 물 바깥을 향하는 법선
fn surfaceNormal(p: vec3f) -> vec3f {
  let e = FIELD_CELL * 1.5;
  let g = vec3f(
    densityAt(p - vec3f(e, 0.0, 0.0)) - densityAt(p + vec3f(e, 0.0, 0.0)),
    densityAt(p - vec3f(0.0, e, 0.0)) - densityAt(p + vec3f(0.0, e, 0.0)),
    densityAt(p - vec3f(0.0, 0.0, e)) - densityAt(p + vec3f(0.0, 0.0, e)),
  );
  return g / max(length(g), 1e-5);
}

/// \`p\`에서 \`d\`로 가다 수면을 지나는 거리. \`far\`까지 없으면 \`far\`
fn toSurface(p: vec3f, d: vec3f, start: f32, far: f32, inside: bool, stride: f32) -> f32 {
  var before = start;
  for (var t = start + stride; before < far; t += stride) {
    let now = min(t, far);
    if ((densityAt(p + d * now) > SURFACE) != inside) {
      var a = before;
      var b = now;
      for (var i = 0; i < 5; i++) {
        let m = (a + b) * 0.5;
        if ((densityAt(p + d * m) > SURFACE) != inside) { b = m; } else { a = m; }
      }
      return (a + b) * 0.5;
    }
    before = now;
  }
  return far;
}
`;

/** 입자를 고운 밀도 칸에 나눠 담고 세 축으로 번져 매끈한 수면을 만든다. 벽에서는 거울처럼 되접어 물이 유리에 붙는다 */
export const FIELD_WGSL = /* wgsl */ `${SIM_LAYOUT.wgsl}
${PARTICLE}
@group(0) @binding(0) var<uniform> sim: Sim;
@group(0) @binding(1) var<storage, read> particles: array<Particle>;
@group(0) @binding(2) var<storage, read_write> counts: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> first: array<f32>;
@group(0) @binding(4) var<storage, read_write> second: array<f32>;
@group(0) @binding(5) var<storage, read_write> packed: array<vec4f>;

const FIELD = ${veci(FIELD)};
const FIXED = 4096.0;

fn fold(c: vec3i) -> vec3i {
  let low = select(c, -1 - c, c < vec3i(0));
  return select(low, 2 * FIELD - 1 - low, low >= FIELD);
}

fn at(c: vec3i) -> u32 {
  let q = fold(c);
  return u32(q.x + FIELD.x * (q.y + FIELD.y * q.z));
}

fn cellOf(i: u32) -> vec3i {
  let n = i32(i);
  return vec3i(n % FIELD.x, (n / FIELD.x) % FIELD.y, n / (FIELD.x * FIELD.y));
}

@compute @workgroup_size(${WORKGROUP})
fn clearCounts(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&counts)) { atomicStore(&counts[id.x], 0u); }
}

@compute @workgroup_size(${WORKGROUP})
fn splat(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= sim.count) { return; }
  let x = (particles[id.x].position.xyz - ${f(PAD)}) * ${f(FIELD_SCALE)};
  let d = x - floor(x) - 0.5;
  var w = array<vec3f, 3>(0.5 * (0.5 - d) * (0.5 - d), 0.75 - d * d, 0.5 * (0.5 + d) * (0.5 + d));
  let base = vec3i(floor(x)) - 1;
  for (var i = 0; i < 3; i++) { for (var j = 0; j < 3; j++) { for (var k = 0; k < 3; k++) {
    atomicAdd(&counts[at(base + vec3i(i, j, k))], u32(w[i].x * w[j].y * w[k].z * FIXED + 0.5));
  } } }
}

// 한 축으로 번지는 몫 (가우스, 폭은 밀도 칸)
fn spread() -> array<f32, 4> {
  let k = -0.5 / (sim.smoothing * sim.smoothing);
  let w = vec3f(exp(k), exp(4.0 * k), exp(9.0 * k));
  let all = 1.0 + 2.0 * (w.x + w.y + w.z);
  return array<f32, 4>(1.0 / all, w.x / all, w.y / all, w.z / all);
}

@compute @workgroup_size(${WORKGROUP})
fn blurX(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&first)) { return; }
  var kernel = spread();
  let c = cellOf(id.x);
  var sum = 0.0;
  for (var i = -3; i <= 3; i++) { sum += kernel[abs(i)] * f32(atomicLoad(&counts[at(c + vec3i(i, 0, 0))])); }
  first[id.x] = sum * ${f(FIELD_SCALE ** 3 / REST_DENSITY)} / FIXED;
}

@compute @workgroup_size(${WORKGROUP})
fn blurY(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&second)) { return; }
  var kernel = spread();
  let c = cellOf(id.x);
  var sum = 0.0;
  for (var i = -3; i <= 3; i++) { sum += kernel[abs(i)] * first[at(c + vec3i(0, i, 0))]; }
  second[id.x] = sum;
}

@compute @workgroup_size(${WORKGROUP})
fn blurZ(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&first)) { return; }
  var kernel = spread();
  let c = cellOf(id.x);
  var sum = 0.0;
  for (var i = -3; i <= 3; i++) { sum += kernel[abs(i)] * second[at(c + vec3i(0, 0, i))]; }
  first[id.x] = sum;
}

@compute @workgroup_size(${WORKGROUP})
fn pack(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&packed)) { return; }
  let c = cellOf(id.x);
  packed[id.x] = vec4f(first[id.x], first[at(c + vec3i(1, 0, 0))], first[at(c + vec3i(0, 1, 0))], first[at(c + vec3i(1, 1, 0))]);
}
`;

/** 바닥 빛무늬: 해에서 고르게 쏜 빛줄기를 수면에서 꺾어 바닥에 떨어뜨리고, 칸마다 모인 빛을 센다 */
export const CAUSTICS_WGSL = /* wgsl */ `${SIM_LAYOUT.wgsl}
@group(0) @binding(0) var<uniform> sim: Sim;
@group(0) @binding(1) var<storage, read> fieldBuffer: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> light: array<atomic<u32>>;
@group(0) @binding(3) var<storage, read_write> floorLight: array<vec4f>;
${FIELD_READ_WGSL}
const MAP = vec2i(${CAUSTICS[0]}, ${CAUSTICS[1]});
const BEAMS = vec2u(${CAUSTICS[0] * PHOTONS_PER_TEXEL}u, ${CAUSTICS[1] * PHOTONS_PER_TEXEL}u);
const FIXED = 256.0;

@compute @workgroup_size(${WORKGROUP})
fn clearLight(@builtin(global_invocation_id) id: vec3u) {
  if (id.x < arrayLength(&light)) { atomicStore(&light[id.x], 0u); }
}

@compute @workgroup_size(8, 8)
fn castLight(@builtin(global_invocation_id) id: vec3u) {
  if (any(id.xy >= BEAMS)) { return; }
  let size = TANK_MAX - TANK_MIN;
  let down = -sim.sun;
  // 꺾이지 않으면 바닥의 이 자리에 떨어지는 빛줄기
  let aim = TANK_MIN.xz + (vec2f(id.xy) + 0.5) / vec2f(BEAMS) * size.xz;
  let length0 = TANK_MAX.y / max(sim.sun.y, 0.2);
  let origin = vec3f(aim.x, 0.0, aim.y) - down * length0;
  // 옆 유리로 들어오는 빛은 유리면에서 시작한다
  let sides = (select(TANK_MIN.xz, TANK_MAX.xz, down.xz < vec2f(0.0)) - origin.xz) / select(down.xz, vec2f(1e-6), abs(down.xz) < vec2f(1e-6));
  let enter = max(0.0, max(sides.x, sides.y));
  let wet = enter > 0.0 && densityAt(origin + down * (enter + 1e-3)) > SURFACE;
  let t = select(toSurface(origin, down, enter, length0, false, FIELD_CELL * 1.5), enter, wet);
  var at = vec3f(aim.x, 0.0, aim.y);
  if (t < length0) {
    let hit = origin + down * t;
    let wall = select(vec3f(0.0, 0.0, -sign(down.z)), vec3f(-sign(down.x), 0.0, 0.0), sides.x > sides.y);
    let n = select(surfaceNormal(hit), wall, wet);
    let bent = refract(down, n, 1.0 / sim.refraction);
    if (bent.y > -0.05) { return; }
    at = hit - bent * (hit.y / bent.y);
  }
  // 벽에 닿은 빛은 유리에서 되비친다
  var uv = (at.xz - TANK_MIN.xz) / size.xz;
  uv = abs(uv);
  uv = 1.0 - abs(1.0 - uv);
  let q = clamp(uv, vec2f(0.0), vec2f(1.0)) * vec2f(MAP) - 0.5;
  let c = vec2i(floor(q));
  let s = q - vec2f(c);
  for (var y = 0; y < 2; y++) { for (var x = 0; x < 2; x++) {
    let m = clamp(c + vec2i(x, y), vec2i(0), MAP - 1);
    let share = select(1.0 - s.x, s.x, x == 1) * select(1.0 - s.y, s.y, y == 1);
    atomicAdd(&light[u32(m.x + MAP.x * m.y)], u32(share * FIXED + 0.5));
  } }
}

// 지난 프레임과 섞어 깜빡임을 누른다
@compute @workgroup_size(${WORKGROUP})
fn settleLight(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= arrayLength(&floorLight)) { return; }
  let n = i32(id.x);
  let c = vec2i(n % MAP.x, n / MAP.x);
  var sum = 0.0;
  for (var y = -1; y <= 1; y++) { for (var x = -1; x <= 1; x++) {
    let m = clamp(c + vec2i(x, y), vec2i(0), MAP - 1);
    sum += f32(atomicLoad(&light[u32(m.x + MAP.x * m.y)])) * f32((2 - abs(x)) * (2 - abs(y))) / 16.0;
  } }
  let now = sum / (FIXED * ${f(PHOTONS_PER_TEXEL ** 2)});
  floorLight[id.x] = vec4f(mix(floorLight[id.x].x, now, 0.5), 0.0, 0.0, 0.0);
}
`;
