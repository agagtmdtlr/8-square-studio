import { CELL, TANK_CELLS } from '../../tank';
import { DUCK_BOUND, DUCK_CELLS, DUCK_HEAVY, DUCK_LUMPS, DUCK_SIZE } from '../../duck';

const f = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);
const vec = (v: readonly number[]): string => `vec3f(${v.map(f).join(', ')})`;

/** 오리 상태 버퍼의 칸 (vec4f): 무게 중심, 자세(사원수), 속도, 회전, 이번 걸음에 푼 속도와 회전 */
export const DUCK_SLOTS = 6;
/** 벽 바깥의 여유 칸 (`waterSim.wgsl.ts`의 `PAD`) */
const PAD = 2;

/**
 * 오리의 자리와 몸 (docs/content/squareSea.md "고무 오리"). 시뮬레이션·밀도 칸·빛무늬·재질이 함께 쓰며, 쓰는 쪽이 `duckBuffer`를 묶는다.
 * 모양의 숫자는 `duck.ts`에 있다.
 */
export const DUCK_WGSL = /* wgsl */ `
const DUCK_CELLS = ${f(DUCK_CELLS)};
const DUCK_SIZE = ${f(DUCK_SIZE)};
const DUCK_HEAVY = ${vec(DUCK_HEAVY)};
const DUCK_MIDDLE = ${vec(DUCK_BOUND.center)};
const DUCK_RADIUS = ${f(DUCK_BOUND.radius)};

fn turned(q: vec4f, v: vec3f) -> vec3f {
  return v + 2.0 * cross(q.xyz, cross(q.xyz, v) + q.w * v);
}

fn unturned(q: vec4f, v: vec3f) -> vec3f {
  return turned(vec4f(-q.xyz, q.w), v);
}

/// 칸 좌표를 오리 단위로
fn duckFromCell(x: vec3f) -> vec3f {
  return unturned(duckBuffer[1], x - duckBuffer[0].xyz) / DUCK_CELLS + DUCK_HEAVY;
}

/// 수조 좌표(m)를 오리 단위로
fn duckFromTank(p: vec3f) -> vec3f {
  return duckFromCell(p / ${f(CELL)} + ${vec([TANK_CELLS[0] / 2 + PAD, PAD, TANK_CELLS[2] / 2 + PAD])});
}

fn lump(p: vec3f, radii: vec3f) -> f32 {
  let q = p / radii;
  let k = length(q);
  return k * (k - 1.0) / max(length(q / radii), 1e-6);
}

fn joined(a: f32, b: f32, blend: f32) -> f32 {
  let h = max(blend - abs(a - b), 0.0) / blend;
  return min(a, b) - h * h * blend * 0.25;
}

/// 물과 부딪히는 몸 (오리 단위)
fn duckSolid(p: vec3f) -> f32 {
  var d = lump(p - ${vec(DUCK_LUMPS[0].center)}, ${vec(DUCK_LUMPS[0].radii)});
${DUCK_LUMPS.slice(1).map((l) => `  d = joined(d, lump(p - ${vec(l.center)}, ${vec(l.radii)}), ${f(l.blend)});`).join('\n')}
  return d;
}

fn duckSolidNormal(p: vec3f) -> vec3f {
  let e = vec2f(0.01, -0.01);
  return normalize(e.xyy * duckSolid(p + e.xyy) + e.yyx * duckSolid(p + e.yyx) + e.yxy * duckSolid(p + e.yxy) + e.xxx * duckSolid(p + e.xxx));
}

/// 오리를 감싼 공을 지나는 구간. x > y면 지나지 않는다
fn duckSpan(p: vec3f, d: vec3f) -> vec2f {
  let to = p - DUCK_MIDDLE;
  let b = dot(to, d);
  let h = b * b - dot(to, to) + DUCK_RADIUS * DUCK_RADIUS;
  if (h < 0.0) { return vec2f(1.0, 0.0); }
  let s = sqrt(h);
  return vec2f(max(-b - s, 0.0), -b + s);
}

/// \`p\`에서 \`d\`로 \`far\`(m) 안에 오리의 몸이 가로막나 (수조 좌표)
fn duckBlocks(p: vec3f, d: vec3f, far: f32) -> bool {
  let o = duckFromTank(p);
  let w = unturned(duckBuffer[1], d);
  let span = duckSpan(o, w);
  let end = min(span.y, far / DUCK_SIZE);
  var t = span.x;
  for (var i = 0; i < 20 && t < end; i++) {
    let gap = duckSolid(o + w * t);
    if (gap < 0.006) { return true; }
    t += max(gap, 0.01);
  }
  return false;
}
`;
