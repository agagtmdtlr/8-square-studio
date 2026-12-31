import { UniformLayout } from '../../../../lib/gpu';
import { CLOTH_SOLVER, HAND, SURFACE_SPLIT, type CrumpleClothOptions } from '../../objects/cloth';

/** 걸음마다 바뀌는 값 (그룹 0 자리 0, `clothStep`) */
export const CLOTH_STEP_LAYOUT = new UniformLayout('ClothStep', [
  { name: 'hand', type: 'vec2f' },
  { name: 'drag', type: 'vec2f' },
  { name: 'drift', type: 'vec2f' },
  /** 0 없음, 1 구기기, 2 펴기 */
  { name: 'mode', type: 'f32' },
  /** 모두 펴는 중이면 1 */
  { name: 'flatten', type: 'f32' },
  { name: 'dt', type: 'f32' },
  /** 손을 뗀 뒤 천이 가라앉아 붙잡아도 되는 몫 (0~1) */
  { name: 'calm', type: 'f32' },
]);

/** 묶음 하나가 푸는 거리 제약 (그룹 1 자리 0). 같은 묶음의 제약은 점을 나눠 쓰지 않아 한꺼번에 풀 수 있다 */
export interface ClothTies {
  /** 앞 점(칸 번호에 더할 몫)과 뒤 점 */
  readonly from: readonly [number, number];
  readonly to: readonly [number, number];
  /** 색을 가르는 축 (0 가로, 1 세로), 그 축에서 이어진 칸 수, 색 (0·1) */
  readonly axis: 0 | 1;
  readonly run: number;
  readonly color: 0 | 1;
  readonly stiffness: number;
  /** 굽힘이면 점마다 기억한 길이(`lengths`)의 몇째 칸인지, 아니면 -1 (쉬는 길이를 쓴다) */
  readonly memory: number;
}

const tie = (from: ClothTies['from'], to: ClothTies['to'], axis: 0 | 1, run: number, stiffness: number, memory = -1): ClothTies[] =>
  ([0, 1] as const).map((color) => ({ from, to, axis, run, color, stiffness, memory }));

/** 반복 한 번에 차례로 푸는 묶음 16개: 가로·세로, 두 대각, 두 칸 굽힘, 네 칸 굽힘 */
export const CLOTH_TIES: readonly ClothTies[] = [
  ...tie([0, 0], [1, 0], 0, 1, 1),
  ...tie([0, 0], [0, 1], 1, 1, 1),
  ...tie([0, 0], [1, 1], 0, 1, CLOTH_SOLVER.shear),
  ...tie([1, 0], [0, 1], 0, 1, CLOTH_SOLVER.shear),
  ...tie([0, 0], [2, 0], 0, 2, CLOTH_SOLVER.bend, 0),
  ...tie([0, 0], [0, 2], 1, 2, CLOTH_SOLVER.bend, 1),
  ...tie([0, 0], [4, 0], 0, 4, CLOTH_SOLVER.bendWide, 2),
  ...tie([0, 0], [0, 4], 1, 4, CLOTH_SOLVER.bendWide, 3),
];

export const CLOTH_TIES_LAYOUT = new UniformLayout('ClothTies', [
  { name: 'start', type: 'vec2f' },
  { name: 'end', type: 'vec2f' },
  { name: 'axis', type: 'f32' },
  { name: 'run', type: 'f32' },
  { name: 'color', type: 'f32' },
  { name: 'stiffness', type: 'f32' },
  { name: 'memory', type: 'f32' },
]);

/** 공간 해시의 칸 수(2의 거듭제곱)와 칸마다 담는 점 수 */
export const HASH_CELLS = 1 << 14;
export const HASH_SLOTS = 8;
/** 점 격자를 도는 작업 묶음 한 변 */
export const GRID_GROUP = 8;
export const HASH_GROUP = 64;

const f = (value: number): string => (Number.isInteger(value) ? `${value}.0` : `${value}`);

/**
 * 천 시뮬레이션의 컴퓨트 셰이더 (docs/content/holo.md "천"). 진입 함수마다 파이프라인 하나를 만든다.
 * 한 걸음: `integrate`(중력과 손) → `solve` 묶음 16개 × 반복 → `hashClear`·`hashFill`·`separate`(천끼리) → `ground`(바닥 마찰) → `remember`(주름 기억).
 * 프레임마다 끝에 `surface`가 점을 균일 3차 B-스플라인 면으로 이어 그릴 자리와 법선을 쓴다.
 */
export function clothSimWgsl({ count, size, thickness }: CrumpleClothOptions): string {
  const spacing = size / (count - 1);
  const s = CLOTH_SOLVER;
  return /* wgsl */ `${CLOTH_STEP_LAYOUT.wgsl}
${CLOTH_TIES_LAYOUT.wgsl}

const COUNT = ${count};
const SIDE = ${(count - 1) * SURFACE_SPLIT + 1};
const SPLIT = ${SURFACE_SPLIT};
const SPACING = ${f(spacing)};
const HALF = ${f(size / 2)};
const THICKNESS = ${f(thickness)};
const REACH = ${f(s.separation * spacing)};
const HASH_CELLS = ${HASH_CELLS}u;
const HASH_SLOTS = ${HASH_SLOTS}u;

@group(0) @binding(0) var<uniform> clothStep: ClothStep;
@group(0) @binding(1) var<storage, read_write> points: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> previous: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> lengths: array<vec4f>;
@group(0) @binding(4) var<storage, read_write> pushes: array<vec4f>;
@group(0) @binding(5) var<storage, read_write> hashCounts: array<atomic<u32>>;
@group(0) @binding(6) var<storage, read_write> hashIds: array<u32>;
@group(0) @binding(7) var<storage, read_write> surfaceOut: array<vec4f>;
@group(1) @binding(0) var<uniform> ties: ClothTies;

fn restOf(i: i32, j: i32) -> vec2f {
  return vec2f(f32(i), f32(j)) * SPACING - HALF;
}

// 천 위 자리마다 들어 올리는 몫 (0~1): 서로 어긋난 느린 물결 둘. 점마다 튀지 않고 넓은 주름이 솟는다
fn liftWave(p: vec2f) -> f32 {
  return 0.5 + 0.25 * (sin(p.x * 11.3 + p.y * 6.1) + sin(p.y * 12.7 - p.x * 7.9 + 1.7));
}

const REST_LENGTHS = vec4f(2.0, 2.0, 4.0, 4.0) * SPACING;

@compute @workgroup_size(${GRID_GROUP}, ${GRID_GROUP})
fn integrate(@builtin(global_invocation_id) id: vec3u) {
  let i = i32(id.x);
  let j = i32(id.y);
  if (i >= COUNT || j >= COUNT) { return; }
  let k = j * COUNT + i;
  let before = points[k].xyz;
  var p = before + (before - previous[k].xyz) * ${f(s.damping)};
  p.y -= ${f(s.gravity)} * clothStep.dt * clothStep.dt;
  // 손이 옮긴 몫은 지난 자리도 함께 옮긴다: 속도가 되지 않고, 바닥 마찰이 손을 붙잡지 않는다
  var last = before;
  let rest = restOf(i, j);
  var touched = 0.0;

  if (clothStep.flatten > 0.5) {
    let u = (rest + clothStep.drift - p.xz) * ${f(HAND.flattenPull)};
    p += vec3f(u.x, (THICKNESS - p.y) * ${f(HAND.flattenPull * 1.6)}, u.y);
    last += vec3f(u.x, 0.0, u.y);
    touched = ${f(HAND.flattenPull)};
  }
  let away = p.xz - clothStep.hand;
  if (clothStep.mode > 1.5) {
    let r = length(away) / ${f(HAND.spreadRadius)};
    if (r < 1.0) {
      let w = (1.0 - r) * (1.0 + r);
      let u = (rest + clothStep.drift - p.xz) * ${f(HAND.spreadPull)} * w;
      p += vec3f(u.x, (THICKNESS - p.y) * ${f(HAND.spreadPull * 1.6)} * w, u.y);
      last += vec3f(u.x, 0.0, u.y);
      touched = max(touched, ${f(HAND.spreadPull)} * w);
    }
  } else if (clothStep.mode > 0.5) {
    let r = length(away) / ${f(HAND.crumpleRadius)};
    if (r < 1.0) {
      let w = (1.0 - r) * (1.0 - r);
      let u = (clothStep.drag - away * ${f(HAND.crumplePull)}) * w;
      p += vec3f(u.x, 0.0, u.y);
      last += vec3f(u.x, 0.0, u.y);
      if (p.y < THICKNESS + ${f(HAND.crumpleLift)} * w) { p.y += w * (0.006 + 0.02 * liftWave(rest)); }
    }
  }
  // 펴기가 닿은 자리는 접힌 기억을 지운다
  lengths[k] = mix(lengths[k], REST_LENGTHS, min(1.0, touched * 3.0));
  points[k] = vec4f(p, 0.0);
  previous[k] = vec4f(last, 0.0);
}

// 색마다 절반의 점만 돈다: id.x가 색을 가르는 축에서 이어진 칸(run)을 하나 걸러 짚는다
@compute @workgroup_size(${GRID_GROUP}, ${GRID_GROUP})
fn solve(@builtin(global_invocation_id) id: vec3u) {
  let run = i32(ties.run);
  let along = i32(id.x);
  let across = i32(id.y);
  let place = (along / run) * 2 * run + i32(ties.color) * run + along % run;
  let cell = select(vec2i(across, place), vec2i(place, across), ties.axis < 0.5);
  let first = cell + vec2i(ties.start);
  let second = cell + vec2i(ties.end);
  if (any(cell >= vec2i(COUNT)) || any(first >= vec2i(COUNT)) || any(second >= vec2i(COUNT))) { return; }
  let a = first.y * COUNT + first.x;
  let b = second.y * COUNT + second.x;
  let memory = i32(ties.memory);
  var goal = length(ties.end - ties.start) * SPACING;
  if (memory >= 0) { goal = lengths[a][memory]; }
  let pa = points[a].xyz;
  let pb = points[b].xyz;
  let d = pb - pa;
  let len = max(length(d), 1e-9);
  let u = d * (ties.stiffness * (len - goal) / (len * 2.0));
  let na = pa + u;
  let nb = pb - u;
  points[a] = vec4f(na.x, max(na.y, THICKNESS), na.z, 0.0);
  points[b] = vec4f(nb.x, max(nb.y, THICKNESS), nb.z, 0.0);
}

fn hashCellOf(p: vec3f) -> vec3i {
  return vec3i(floor(p / REACH));
}

fn hashOf(c: vec3i) -> u32 {
  return bitcast<u32>((c.x * 92837111) ^ (c.y * 689287499) ^ (c.z * 283923481)) & (HASH_CELLS - 1u);
}

@compute @workgroup_size(${HASH_GROUP})
fn hashClear(@builtin(global_invocation_id) id: vec3u) {
  atomicStore(&hashCounts[id.x], 0u);
}

@compute @workgroup_size(${GRID_GROUP}, ${GRID_GROUP})
fn hashFill(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(COUNT) || id.y >= u32(COUNT)) { return; }
  let k = id.y * u32(COUNT) + id.x;
  let h = hashOf(hashCellOf(points[k].xyz));
  let slot = atomicAdd(&hashCounts[h], 1u);
  if (slot < HASH_SLOTS) { hashIds[h * HASH_SLOTS + slot] = k; }
}

// 천끼리: 격자에서 두 칸 넘게 떨어진 점이 REACH보다 가까우면 서로 절반씩 물러난다.
// 칸에 담긴 차례는 돌릴 때마다 달라질 수 있어, 차례와 상관없이 같은 합이 되게 정수로 더한다
@compute @workgroup_size(${GRID_GROUP}, ${GRID_GROUP})
fn separate(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(COUNT) || id.y >= u32(COUNT)) { return; }
  let i = i32(id.x);
  let j = i32(id.y);
  let k = j * COUNT + i;
  let p = points[k].xyz;
  let home = hashCellOf(p);
  var sum = vec3i(0);
  for (var c = 0; c < 27; c++) {
    let cell = home + vec3i(c % 3, (c / 3) % 3, c / 9) - 1;
    let h = hashOf(cell);
    let held = min(atomicLoad(&hashCounts[h]), HASH_SLOTS);
    for (var s = 0u; s < held; s++) {
      let q = i32(hashIds[h * HASH_SLOTS + s]);
      if (abs(i - q % COUNT) <= 2 && abs(j - q / COUNT) <= 2) { continue; }
      let other = points[q].xyz;
      if (any(hashCellOf(other) != cell)) { continue; }
      let e = other - p;
      let d = length(e);
      if (d >= REACH || d < 1e-7) { continue; }
      sum -= vec3i(round(e * ((REACH - d) / (d * 2.0) * 0.8) * 1048576.0));
    }
  }
  pushes[k] = vec4f(vec3f(sum) / 1048576.0, 0.0);
}

// 밀어낸 몫을 더하고 바닥을 본다: 닿은 점은 마찰로 붙잡는다. 조금 밀리면 멈추고(정지 마찰), 크게 밀리면 덜 미끄러진다
@compute @workgroup_size(${GRID_GROUP}, ${GRID_GROUP})
fn ground(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(COUNT) || id.y >= u32(COUNT)) { return; }
  let k = id.y * u32(COUNT) + id.x;
  // 모두 펴는 동안은 겹이 저절로 벌어져 천끼리 밀어내기를 쉰다
  var p = points[k].xyz + select(pushes[k].xyz, vec3f(0.0), clothStep.flatten > 0.5);
  if (p.y <= THICKNESS + 1e-4) {
    p.y = THICKNESS;
    let last = previous[k].xz;
    let slip = p.xz - last;
    let far = length(slip);
    let keep = select((far - ${f(s.grip)}) / max(far, 1e-9) * ${f(Number((1 - s.friction).toFixed(6)))}, 0.0, far <= ${f(s.grip)});
    p = vec3f(last.x + slip.x * keep, p.y, last.y + slip.y * keep);
  }
  // 구김이 천천히 주저앉지 않게, 손에서 멀거나 손을 뗀 지 지난 점은 느리게 움직이면 제자리에 둔다
  let far_ = select(0.0, smoothstep(${f(s.holdNear)}, ${f(s.holdFar)}, distance(p.xz, clothStep.hand)), clothStep.mode > 0.5);
  let hold = max(${f(s.hold)} * far_, ${f(s.holdRest)} * clothStep.calm);
  if (distance(p, previous[k].xyz) < hold) { p = previous[k].xyz; }
  points[k] = vec4f(p, 0.0);
}

// 접힌 자리의 기억: 굽힘이 줄어든 만큼 쉬는 길이가 따라 줄어든다
@compute @workgroup_size(${GRID_GROUP}, ${GRID_GROUP})
fn remember(@builtin(global_invocation_id) id: vec3u) {
  let i = i32(id.x);
  let j = i32(id.y);
  if (i >= COUNT || j >= COUNT) { return; }
  let k = j * COUNT + i;
  let p = points[k].xyz;
  var now = lengths[k];
  if (i + 2 < COUNT) { now.x = min(now.x, distance(p, points[k + 2].xyz)); }
  if (j + 2 < COUNT) { now.y = min(now.y, distance(p, points[k + 2 * COUNT].xyz)); }
  if (i + 4 < COUNT) { now.z = min(now.z, distance(p, points[k + 4].xyz)); }
  if (j + 4 < COUNT) { now.w = min(now.w, distance(p, points[k + 4 * COUNT].xyz)); }
  lengths[k] = mix(lengths[k], now, ${f(s.crease)});
}

fn splineWeight(t: f32) -> vec4f {
  let u = 1.0 - t;
  return vec4f(u * u * u, 3.0 * t * t * t - 6.0 * t * t + 4.0, -3.0 * t * t * t + 3.0 * t * t + 3.0 * t + 1.0, t * t * t) / 6.0;
}

fn splineSlope(t: f32) -> vec4f {
  let u = 1.0 - t;
  return vec4f(-u * u, 3.0 * t * t - 4.0 * t, -3.0 * t * t + 2.0 * t + 1.0, t * t) * 0.5;
}

// 그리는 면: 점을 조종점으로 삼은 균일 3차 B-스플라인. 가장자리는 끝 점을 되풀이해 쓴다. 자리와 법선을 번갈아 쓴다
@compute @workgroup_size(${GRID_GROUP}, ${GRID_GROUP})
fn surface(@builtin(global_invocation_id) id: vec3u) {
  let x = i32(id.x);
  let z = i32(id.y);
  if (x >= SIDE || z >= SIDE) { return; }
  let i = x / SPLIT;
  let j = z / SPLIT;
  let wx = splineWeight(f32(x % SPLIT) / f32(SPLIT));
  let wz = splineWeight(f32(z % SPLIT) / f32(SPLIT));
  let sx = splineSlope(f32(x % SPLIT) / f32(SPLIT));
  let sz = splineSlope(f32(z % SPLIT) / f32(SPLIT));
  var position = vec3f(0.0);
  var alongX = vec3f(0.0);
  var alongZ = vec3f(0.0);
  for (var b = 0; b < 4; b++) {
    let row = clamp(j + b - 1, 0, COUNT - 1) * COUNT;
    var at = vec3f(0.0);
    var slope = vec3f(0.0);
    for (var a = 0; a < 4; a++) {
      let p = points[row + clamp(i + a - 1, 0, COUNT - 1)].xyz;
      at += p * wx[a];
      slope += p * sx[a];
    }
    position += at * wz[b];
    alongX += slope * wz[b];
    alongZ += at * sz[b];
  }
  let n = cross(alongZ, alongX);
  let k = (z * SIDE + x) * 2;
  surfaceOut[k] = vec4f(position, 1.0);
  surfaceOut[k + 1] = vec4f(n / max(length(n), 1e-12), 0.0);
}
`;
}
