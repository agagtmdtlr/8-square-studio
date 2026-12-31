import type { MaterialType } from '../../../../lib/render';
import type { UniformField } from '../../../../lib/gpu';

/**
 * 물가의 거대한 우림 (docs/content/rainforest.md). 나무는 CPU가 모양을 갖지 않는다: 줄기·야자 잎·잎 덩이·덩굴이 모두
 * 인스턴스 번호(`v.instanceIndex`)의 해시로 정한 나무 목록(`treeAt`)에서 자리·키·굵기를 읽어 꼭짓점 셰이더가 직접 짓는다.
 * 줄기는 굽고 퍼지는 통(밑동 뿌리 뻗음, 야자는 마디 무늬), 야자 잎은 가운데 맥에서 작은잎이 갈라지는 휜 띠,
 * 활엽수 잎은 작은잎 여럿이 달린 겹잎 카드 수만 장이다 (알파 자르기). 물에 비침은 같은 장면을 y로 뒤집어(`mirror`) 물 밑에 한 번 더 그리고,
 * 반투명한 물 판이 그 위를 덮는다. 시간은 재질 값 `clock`.
 */

/** 모든 타입이 같은 값 목록을 쓴다 (장면이 한 번에 값을 쓴다) */
const PARAMS: readonly UniformField[] = [
  /** 1이면 y를 뒤집어 물 밑 비침으로 그린다 */
  { name: 'mirror', type: 'f32', default: 0 },
  { name: 'clock', type: 'f32', default: 0 },
  /** 숲 키 (미터, 가장 높은 줄기) */
  { name: 'height', type: 'f32', default: 36 },
  { name: 'wind', type: 'f32', default: 1 },
  { name: 'haze', type: 'f32', default: 1 },
  { name: 'ripple', type: 'f32', default: 1 },
  { name: 'reflection', type: 'f32', default: 1 },
  /** 잎 카드의 겹(0 = 키 큰 나무 머리, 1 = 숲 덩어리, 2 = 기슭 덤불), 단색 면의 종류(0 = 풀밭 띠, 1 = 사람) */
  { name: 'layer', type: 'f32', default: 0 },
  { name: 'vines', type: 'f32', default: 1 },
  { name: 'leaf', type: 'vec3f', default: [1, 1, 1] },
  { name: 'solid', type: 'vec3f', default: [0.04, 0.06, 0.07] },
];

const COMMON = /* wgsl */ `
#import color, noise, hash

const PI = 3.14159265;
const N_TREES = 64u;
const N_FRONT = 16u;
const WALL_L = -31.0;
const WALL_R = 105.0;
const FRONDS = 13u;
const CROWN_CARDS = 260u;
const SUN = vec3f(-0.4, 0.8, 0.45);

struct VOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) uv: vec2f,
  @location(2) n: vec3f,
  @location(3) data: vec4f,
}

fn hiddenOut() -> VOut {
  var o: VOut;
  o.clip = vec4f(2.0, 2.0, 2.0, 1.0);
  o.world = vec3f(0.0);
  o.uv = vec2f(0.0);
  o.n = vec3f(0.0, 1.0, 0.0);
  o.data = vec4f(0.0);
  return o;
}

fn rn(i: u32, s: u32) -> vec3f {
  return vec3f(pcg3d(vec3u(i, s, 7919u))) / 4294967296.0;
}

// 물 밑 비침이면 y를 뒤집고, 물결로 가로·세로를 일렁이게 한다
fn finishWorld(w: vec3f) -> vec3f {
  var p = w;
  if (material.mirror > 0.5) {
    let wob = sin(w.y * 1.3 + material.clock * 1.3 + w.x * 0.11) * 0.22 + sin(w.y * 3.7 - material.clock * 2.1) * 0.07;
    p.x += wob * material.ripple;
    p.y = -w.y;
  }
  return p;
}

fn clipOf(w: vec3f) -> vec4f {
  return frame.viewProjection * vec4f(finishWorld(w), 1.0);
}

struct Tree {
  base: vec3f,
  h: f32,
  r: f32,
  palm: f32,
  lean: vec2f,
  seed: f32,
}

// 나무 목록: 앞줄 16그루는 줄지어 선 키 큰 줄기, 나머지는 뒤에 빽빽이 선 줄기
fn treeAt(t: u32) -> Tree {
  let a = rn(t, 11u);
  let b = rn(t, 12u);
  let H = material.height;
  var T: Tree;
  if (t < N_FRONT) {
    T.base = vec3f(-26.0 + (f32(t) + a.x * 0.7) * 7.9, 0.0, mix(-47.5, -43.8, a.y));
    T.h = (0.7 + 0.3 * a.z) * H;
    T.palm = select(0.0, 1.0, b.x < 0.62);
  } else {
    T.base = vec3f(mix(-28.0, WALL_R, a.x), 0.0, mix(-60.0, -48.5, a.y));
    T.h = (0.34 + 0.56 * a.z) * H;
    T.palm = select(0.0, 1.0, b.x < 0.35);
  }
  T.r = (0.42 + 0.3 * b.y) * (0.6 + 0.4 * T.h / H);
  T.lean = (vec2f(b.z, fract(a.x * 7.3 + b.y)) - 0.5) * 0.11;
  T.seed = fract(a.x * 17.0 + b.z * 3.0);
  return T;
}

// 줄기 중심선 (s = 0 밑동, 1 꼭대기)
fn treeCenter(T: Tree, s: f32) -> vec3f {
  let k = s * s;
  return T.base + vec3f(T.lean.x * k * T.h + sin(s * 4.0 + T.seed * 20.0) * 0.25 * s, s * T.h, T.lean.y * k * T.h);
}

fn lightOf(n: vec3f) -> f32 {
  return pow(clamp(dot(normalize(n), normalize(SUN)) * 0.5 + 0.5, 0.0, 1.0), 1.25);
}

// 안개(먼 공기)와 물 밑 비침 색을 마지막에 입힌다
fn finish(color: vec3f, world: vec3f) -> vec4f {
  var c = color;
  let dist = length(world - frame.cameraPosition);
  let hazeCol = srgbToLinear(vec3f(0.62, 0.70, 0.72));
  c = mix(c, hazeCol, clamp((0.08 + smoothstep(40.0, 160.0, dist) * 0.3) * material.haze, 0.0, 1.0));
  if (material.mirror > 0.5) {
    let deep = srgbToLinear(vec3f(0.07, 0.15, 0.15));
    c = mix(c, deep, 0.22) * 0.9;
  }
  return vec4f(outputFromLinear(c), 1.0);
}
`;

// ───────────────────────── 줄기 ─────────────────────────
const TRUNK = /* wgsl */ `
${COMMON}

@vertex
fn vs(v: VertexIn) -> VOut {
  let T = treeAt(v.instanceIndex);
  let s = v.position.y + 0.5;
  let ang = atan2(v.position.z, v.position.x);
  let radial = normalize(vec3f(v.position.x, 0.0, v.position.z) + vec3f(1e-5, 0.0, 0.0));
  let ridges = 0.5 + 0.5 * sin(ang * 5.0 + T.seed * 40.0);
  var prof = 1.0;
  if (T.palm > 0.5) {
    prof = 1.0 - 0.28 * s + 0.75 * exp(-s * T.h / 1.5);
  } else {
    prof = 1.0 - 0.72 * pow(s, 0.8) + (0.35 + 1.1 * ridges) * exp(-s * T.h / 2.6);
  }
  let c = treeCenter(T, s);
  let rad = T.r * prof;
  let world = c + radial * rad;
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  let arc = (ang / (2.0 * PI) + 0.5) * 2.0 * PI * T.r;
  out.uv = vec2f(0.0);
  out.n = radial;
  out.data = vec4f(T.palm, s * T.h, arc, T.seed);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let palm = in.data.x;
  let along = in.data.y;
  let arc = in.data.z;
  let seed = in.data.w;
  var col = vec3f(0.0);
  if (palm > 0.5) {
    // 야자: 매끈한 회갈색 줄기에 잎 떨어진 마디 고리
    let ring = fract(along * 2.4 + seed * 3.0);
    let scar = smoothstep(0.0, 0.08, ring) * smoothstep(0.26, 0.1, ring);
    let fibre = fbm2(vec2f(arc * 5.0, along * 0.7 + seed * 9.0));
    col = mix(vec3f(0.22, 0.20, 0.17), vec3f(0.42, 0.38, 0.31), fibre);
    col *= mix(1.0, 0.45, scar);
    col *= 0.88 + 0.2 * valueNoise2(vec2f(arc * 14.0, along * 3.0));
  } else {
    // 활엽수: 세로로 길게 갈라진 껍질 (마루는 밝고 골은 어둡다)
    let warp = fbm2(vec2f(arc * 1.4 + seed * 7.0, along * 0.10));
    let rid = 1.0 - abs(fract(arc * 2.1 + warp * 2.6 + sin(along * 0.12 + seed * 9.0) * 0.5) - 0.5) * 2.0;
    let crevice = smoothstep(0.42, 0.08, rid);
    let fine = fbm2(vec2f(arc * 9.0, along * 0.9));
    col = mix(vec3f(0.34, 0.30, 0.25), vec3f(0.07, 0.06, 0.05), crevice);
    col = mix(col, vec3f(0.42, 0.38, 0.33), smoothstep(0.7, 1.0, rid) * 0.6);
    col *= 0.7 + 0.55 * fine;
    // 껍질 조각이 가로로 끊긴 자국
    col *= 1.0 - 0.35 * smoothstep(0.88, 1.0, valueNoise2(vec2f(arc * 2.0 + seed * 11.0, along * 1.7)));
  }
  // 밑동 이끼와 줄기를 타는 이끼 무늬
  let mossAmt = smoothstep(7.0, 0.0, along) * 0.8 + smoothstep(0.64, 0.78, fbm2(vec2f(arc * 0.8 + seed * 5.0, along * 0.12))) * 0.7;
  col = mix(col, vec3f(0.14, 0.34, 0.10) * (0.6 + 0.7 * fbm2(vec2f(arc * 7.0, along * 1.4))), clamp(mossAmt, 0.0, 0.85));
  let lit = lightOf(in.n);
  let rim = pow(1.0 - clamp(abs(dot(normalize(in.n), normalize(in.world - frame.cameraPosition))), 0.0, 1.0), 2.0);
  let shade = 0.28 + 0.95 * lit - 0.12 * rim;
  return finish(srgbToLinear(col) * shade * 1.15, in.world);
}
`;

// ───────────────────────── 야자 잎 ─────────────────────────
const FROND = /* wgsl */ `
${COMMON}

@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  let t = i / FRONDS;
  let k = i % FRONDS;
  let T = treeAt(t);
  if (T.palm < 0.5) { return hiddenOut(); }
  let r1 = rn(i, 21u);
  let H = material.height;
  let base = treeCenter(T, 1.0) + vec3f(0.0, 0.5, 0.0);
  let fk = f32(k) / f32(FRONDS);
  let yaw = f32(k) * 2.39996 + T.seed * 6.2832;
  let elev = mix(1.15, -0.35, pow(fk, 0.9)) + (r1.x - 0.5) * 0.3;
  let L = (6.0 + 3.6 * r1.y) * (0.7 + 0.3 * H / 36.0);
  let droop = 0.45 + 0.5 * r1.z + 0.35 * fk;
  let u = v.position.y + 0.5;
  let a = v.position.x * 2.0;
  let dirH = vec3f(cos(yaw), 0.0, sin(yaw));
  let sway = sin(material.clock * 1.1 + T.seed * 30.0 + f32(k)) * 0.05 * material.wind;
  let up = vec3f(0.0, 1.0, 0.0);
  let along = dirH * (cos(elev) * L * u) + up * (sin(elev) * L * u - droop * L * u * u + sway * L * u * u);
  let tangent = normalize(dirH * (cos(elev) * L) + up * (sin(elev) * L - 2.0 * droop * L * u + 2.0 * sway * L * u));
  var side = normalize(vec3f(-dirH.z, 0.0, dirH.x));
  let roll = (r1.z - 0.5) * 0.8;
  side = normalize(side * cos(roll) + cross(tangent, side) * sin(roll));
  let nrm = normalize(cross(side, tangent));
  let w = L * 0.2 * pow(max(sin(PI * pow(u, 0.55)), 0.0), 0.85);
  // 가운데 맥을 따라 V자로 접힌다
  let world = base + along + side * (a * w) + nrm * (abs(a) * w * 0.28);
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(u, a);
  out.n = nrm;
  out.data = vec4f(fk, r1.x, r1.y, T.seed);
  return out;
}

@fragment
fn fs(in: VOut, @builtin(front_facing) front: bool) -> @location(0) vec4f {
  let u = in.uv.x;
  let a = in.uv.y;
  let aa = abs(a);
  // 작은잎: 맥에서 비스듬히 앞으로 뻗고, 가장자리로 갈수록 서로 갈라진다
  let phase = u * 26.0 - aa * 2.4;
  let tt = fract(phase);
  let finger = smoothstep(0.0, 0.22, tt) * smoothstep(1.0, 0.7, tt);
  let split = smoothstep(0.12, 0.45, aa);
  let mask = mix(1.0, finger, split);
  let tip = smoothstep(1.0, 0.8, aa + (1.0 - u) * 0.15);
  if (mask * tip < 0.45 || u < 0.01) { discard; }
  let rib = smoothstep(0.08, 0.0, aa);
  let upper = vec3f(0.08, 0.36, 0.07) * (0.6 + 0.9 * u) * mix(1.0, 0.85, finger);
  let lower = vec3f(0.12, 0.26, 0.08);
  var col = select(lower, upper, front);
  col = mix(col, vec3f(0.55, 0.62, 0.34), rib * 0.8);
  col *= material.leaf * (0.85 + 0.3 * in.data.y);
  var n = normalize(in.n);
  if (!front) { n = -n; }
  let lit = lightOf(n);
  // 뒤에서 빛이 비치면 잎이 환하게 비친다
  let trans = pow(clamp(dot(normalize(-in.n), normalize(SUN)) * 0.5 + 0.5, 0.0, 1.0), 2.0) * 0.35;
  let shade = 0.34 + 0.85 * lit + select(trans, 0.0, front);
  return finish(srgbToLinear(col) * shade * 1.0, in.world);
}
`;

// ───────────────────────── 잎 카드 (겹잎) ─────────────────────────
const LEAF = /* wgsl */ `
${COMMON}

struct Card {
  pos: vec3f,
  size: f32,
  voln: vec3f,
  tone: f32,
  depth: f32,
  vis: f32,
}

fn dirIn(r: vec3f) -> vec3f {
  return normalize(r * 2.0 - 1.0 + vec3f(1e-4));
}

fn topAt(x: f32, z: f32) -> f32 {
  let H = material.height;
  return H * (0.8 + 0.2 * (fbm2(vec2f(x * 0.05, z * 0.08)) - 0.4) * 2.0) + 1.2 * valueNoise2(vec2f(x * 0.7, 2.0));
}

// 키 큰 활엽수의 머리
fn cardCrown(i: u32) -> Card {
  var c: Card;
  let t = i / CROWN_CARDS;
  let T = treeAt(t);
  c.vis = select(1.0, 0.0, T.palm > 0.5);
  let r = rn(i, 51u);
  let q = rn(i, 52u);
  let d = dirIn(r);
  let shell = 0.5 + 0.5 * pow(q.x, 0.4);
  let Rc = (4.2 + 3.6 * T.seed) * (0.7 + 0.3 * material.height / 36.0);
  let center = treeCenter(T, 0.97);
  c.pos = center + vec3f(d.x * Rc, d.y * Rc * 0.55 + Rc * 0.1, d.z * Rc) * shell;
  c.voln = normalize(vec3f(d.x, d.y * 1.4 + 0.3, d.z));
  c.size = 0.9 + 0.8 * q.y;
  c.tone = fract(T.seed * 5.0 + q.z * 0.45);
  c.depth = shell;
  return c;
}

// 줄기 사이를 메우는 숲 덩어리 (왼쪽은 벽처럼 곧고 위는 둥글게 부푼다)
fn cardMass(i: u32) -> Card {
  var c: Card;
  c.vis = 1.0;
  let r = rn(i, 61u);
  let q = rn(i, 62u);
  let z = mix(-60.0, -48.2, pow(r.y, 0.9));
  let xl = WALL_L + 1.6 * (valueNoise2(vec2f(r.z * 40.0, 3.0)) - 0.5);
  let x = xl + (WALL_R - xl) * r.x;
  let top = topAt(x, z);
  let low = q.y < 0.24;
  let y = select(top * (0.3 + 0.7 * pow(q.x, 0.55)), top * 0.42 * q.z, low);
  c.pos = vec3f(x, y, z);
  let n0 = fbm2(vec2f(x, y) * 0.3 + z * 0.1) - 0.45;
  c.voln = normalize(vec3f(n0 * 1.5, (y / top) * 1.6 + 0.1, 0.6));
  c.size = 1.6 + 1.1 * q.z;
  c.tone = clamp(fbm2(vec2f(x, y) * 0.2) * 1.2 + (q.z - 0.5) * 0.3, 0.0, 1.0);
  c.depth = clamp((z + 60.0) / 12.0, 0.0, 1.0) * mix(0.5, 1.0, y / top);
  return c;
}

// 기슭 덤불
fn cardBush(i: u32) -> Card {
  var c: Card;
  c.vis = 1.0;
  let r = rn(i, 71u);
  let q = rn(i, 72u);
  let x = mix(WALL_L - 1.0, WALL_R, r.x);
  let z = mix(-47.0, -41.5, r.y);
  let hmax = 1.2 + 3.2 * fbm2(vec2f(x * 0.35, 4.0));
  let y = 0.25 + hmax * pow(q.x, 1.3);
  c.pos = vec3f(x, y, z);
  c.voln = normalize(vec3f((r.z - 0.5) * 0.8, 0.5 + q.x, 0.6));
  c.size = 0.45 + 0.5 * q.y;
  c.tone = clamp(0.15 + q.z * 0.6, 0.0, 1.0);
  c.depth = 0.55 + 0.45 * q.x;
  return c;
}

@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  var c: Card;
  if (material.layer < 0.5) { c = cardCrown(i); }
  else if (material.layer < 1.5) { c = cardMass(i); }
  else { c = cardBush(i); }
  if (c.vis < 0.5) { return hiddenOut(); }
  let r = rn(i, 31u + u32(material.layer));
  let toCam = normalize(frame.cameraPosition - c.pos);
  let nrm = normalize(toCam + (r * 2.0 - 1.0) * 0.95 + vec3f(0.0, 0.1, 0.0));
  let right0 = normalize(cross(vec3f(0.0, 1.0, 0.0), nrm));
  let up0 = cross(nrm, right0);
  let roll = PI + (rn(i, 41u).x - 0.5) * 3.4;
  let ax = right0 * cos(roll) + up0 * sin(roll);
  let ay = -right0 * sin(roll) + up0 * cos(roll);
  let corner = v.position.xy;
  let sway = sin(material.clock * 1.25 + c.pos.x * 0.3 + c.pos.y * 0.2 + r.x * 6.0) * 0.18 * material.wind * c.size;
  let world = c.pos + (ax * corner.x + ay * corner.y) * c.size * select(1.0, 1.5, material.mirror > 0.5) + vec3f(sway, 0.0, sway * 0.5) * (corner.y + 0.5);
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = corner * 2.0;
  out.n = normalize(c.voln * 0.85 + nrm * 0.15 * sign(dot(nrm, toCam)));
  out.data = vec4f(c.tone, c.depth, r.z, material.layer);
  return out;
}

// 겹잎: 줄기 하나에 작은잎이 짝지어 붙고 끝에 한 장이 선다. (알파, 가운데 맥)
fn leafShape(p: vec2f, seed: f32) -> vec3f {
  var a = 0.0;
  var vein = 0.0;
  var edge = 0.0;
  let stem = smoothstep(0.07, 0.03, abs(p.x));
  if (p.y > -0.95 && p.y < 0.9) { a = stem; vein = stem; }
  let wid = 0.15 + 0.07 * seed;
  for (var i = 0; i < 5; i++) {
    let yy = -0.7 + f32(i) * 0.3;
    for (var sd = 0; sd < 2; sd++) {
      let sx = select(-1.0, 1.0, sd == 1);
      let dir = normalize(vec2f(sx * 0.8, 0.6));
      let q = p - vec2f(0.0, yy);
      let al = dot(q, dir);
      let pe = dot(q, vec2f(-dir.y, dir.x));
      let len = 0.62 - 0.06 * f32(i);
      let e = pow((al - len * 0.5) / (len * 0.5), 2.0) + pow(pe / wid, 2.0);
      if (e < 1.0) {
        a = 1.0;
        edge = e;
        vein = max(vein, smoothstep(0.06, 0.0, abs(pe)) * 0.9);
      }
    }
  }
  let tq = p - vec2f(0.0, 0.78);
  let te = pow(tq.y / 0.2, 2.0) + pow(tq.x / (wid * 0.95), 2.0);
  if (te < 1.0) { a = 1.0; edge = te; vein = max(vein, smoothstep(0.05, 0.0, abs(tq.x)) * 0.9); }
  return vec3f(a, vein, edge);
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let s = leafShape(in.uv, in.data.z);
  if (s.x < 0.5) { discard; }
  let tone = in.data.x;
  let depth = in.data.y;
  let lit = lightOf(in.n);
  let dark = vec3f(0.03, 0.11, 0.04);
  let mid = vec3f(0.08, 0.26, 0.07);
  let light = vec3f(0.26, 0.50, 0.13);
  var col = mix(dark, mid, smoothstep(0.1, 0.6, tone + 0.2 * lit));
  col = mix(col, light, smoothstep(0.72, 1.05, tone * 0.5 + lit * 0.6) * depth);
  col = mix(col, vec3f(0.55, 0.66, 0.26), s.y * 0.4);
  col *= 1.0 - 0.32 * s.z * s.z;
  col *= material.leaf;
  let shade = (0.2 + 0.8 * lit) * mix(0.3, 1.0, depth * depth);
  return finish(srgbToLinear(col) * shade * (1.0 + 0.5 * smoothstep(0.7, 1.0, lit) * depth), in.world);
}
`;

// ───────────────────────── 덩굴 ─────────────────────────
const VINE = /* wgsl */ `
${COMMON}

@vertex
fn vs(v: VertexIn) -> VOut {
  let i = v.instanceIndex;
  let r = rn(i, 81u);
  let q = rn(i, 82u);
  let H = material.height;
  if (q.z > material.vines) { return hiddenOut(); }
  let x = WALL_L - 0.6 + pow(r.x, 1.5) * 11.0;
  let z = mix(-47.0, -44.5, r.y);
  let top = H * (0.62 + 0.2 * valueNoise2(vec2f(x * 0.6, 8.0)) + 0.12 * q.y);
  let len = H * (0.18 + 0.5 * q.x);
  let u = v.position.y + 0.5;
  let sway = sin(material.clock * 0.8 + r.y * 20.0 + u * 2.0) * 0.12 * material.wind * u + sin(u * 5.0 + r.x * 30.0) * 0.08;
  let width = 0.16 + 0.26 * q.y;
  let world = vec3f(x + sway + v.position.x * width, top - u * len, z);
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(v.position.x * 2.0, u * len);
  out.n = normalize(vec3f(0.0, 0.3, 1.0));
  out.data = vec4f(q.y, u, r.z, r.x);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let along = in.uv.y;
  let seed = in.data.z;
  let across = in.uv.x;
  // 줄기 한 줄에 작은 잎이 어긋나게 달린다
  let cell = along * 3.2 + seed * 10.0;
  let id = floor(cell);
  let f = fract(cell);
  let sd = select(-1.0, 1.0, fract(id * 0.5) > 0.25);
  let lp = vec2f((across - sd * 0.45) * 2.2, (f - 0.5) * 2.0);
  let leaf = 1.0 - smoothstep(0.7, 1.0, length(lp * vec2f(1.0, 0.85)));
  let stem = smoothstep(0.14, 0.06, abs(across));
  let alpha = max(select(0.0, 1.0, leaf > 0.3), stem);
  if (alpha < 0.5) { discard; }
  let glow = smoothstep(0.0, 1.0, 1.0 - in.data.y * 0.6);
  var col = mix(vec3f(0.07, 0.24, 0.06), vec3f(0.30, 0.52, 0.18), glow * (0.3 + 0.7 * in.data.x));
  col = mix(col, vec3f(0.12, 0.25, 0.08), stem * 0.6);
  col *= material.leaf;
  return finish(srgbToLinear(col) * 1.0 * (0.5 + 0.5 * lightOf(in.n)), in.world);
}
`;

// ───────────────────────── 하늘 ─────────────────────────
const SKY = /* wgsl */ `
${COMMON}

@vertex
fn vs(v: VertexIn) -> VOut {
  let world = (modelMatrix(v) * vec4f(v.position, 1.0)).xyz;
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = vec2f(0.0);
  out.n = vec3f(0.0, 0.0, 1.0);
  out.data = vec4f(0.0);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let x = in.world.x;
  let y = in.world.y;
  // 높이 (미터, 이 벽은 250m 앞에 있다): 위는 옅은 회청색, 수평선 쪽은 더 희다
  let ang = y / 250.0;
  var col = mix(vec3f(0.82, 0.86, 0.88), vec3f(0.58, 0.65, 0.73), smoothstep(0.0, 0.65, ang));
  col += (fbm2(vec2f(x, y) * 0.012) - 0.45) * 0.05;
  // 왼쪽 멀리 안개 낀 푸른 숲
  let farTop = 15.0 + 12.0 * (fbm2(vec2f(x * 0.025, 2.0)) - 0.4) + 3.0 * valueNoise2(vec2f(x * 0.25, 5.0));
  if (y < farTop && x < 30.0) {
    let far = mix(vec3f(0.64, 0.73, 0.75), vec3f(0.48, 0.59, 0.62), smoothstep(0.0, farTop, y));
    col = mix(col, far, clamp(0.9 * material.haze, 0.0, 1.0));
  }
  var c = srgbToLinear(col);
  if (material.mirror > 0.5) { c = mix(c, srgbToLinear(vec3f(0.07, 0.15, 0.15)), 0.12) * 0.95; }
  return vec4f(outputFromLinear(c), 1.0);
}
`;

// ───────────────────────── 물 ─────────────────────────
const WATER = /* wgsl */ `
${COMMON}

@vertex
fn vs(v: VertexIn) -> VOut {
  let world = (modelMatrix(v) * vec4f(v.position, 1.0)).xyz;
  var out: VOut;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  out.world = world;
  out.uv = vec2f(0.0);
  out.n = vec3f(0.0, 1.0, 0.0);
  out.data = vec4f(0.0);
  return out;
}

// 가로로 긴 사인 물결 다섯 겹의 기울기 (x, z). 파장이 픽셀보다 촘촘한 겹은 foot(픽셀 발자국, 월드)로 줄인다
fn rippleSlope(q: vec2f, foot: f32) -> vec2f {
  let t = material.clock;
  var g = vec2f(0.0);
  for (var i = 0; i < 5; i++) {
    let fi = f32(i);
    let k = vec2f(sin(fi * 2.3) * (1.1 + fi * 0.5), 3.4 + fi * 3.3);
    let w = 0.8 + 0.35 * fi;
    let a = 1.0 / (1.0 + fi * 1.6);
    let fade = smoothstep(0.6, 0.12, foot * length(k) / 6.28);
    g += k * (a * fade * cos(dot(k, q) + t * w + fi * 1.9));
  }
  return g * 0.012;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  let p = in.world;
  let v = normalize(p - frame.cameraPosition);
  let dist = length(p - frame.cameraPosition);
  let near = smoothstep(45.0, 3.0, dist);
  let gs = rippleSlope(p.xz, length(fwidth(p.xz))) * (0.15 + 0.85 * near) * material.ripple;
  let c = clamp(-v.y + gs.y * 6.0, 0.0, 1.0);
  // 비스듬히 볼수록 비침이 많다 (물 판이 덜 덮는다)
  var alpha = mix(0.3, 0.04, pow(1.0 - c, 2.0));
  alpha = clamp(1.0 - (1.0 - alpha) * material.reflection, 0.0, 1.0);
  var color = srgbToLinear(vec3f(0.04, 0.10, 0.09));
  let glint = smoothstep(0.004, 0.012, abs(gs.y)) * near;
  color = mix(color, srgbToLinear(vec3f(0.80, 0.88, 0.92)), glint * 0.4);
  alpha = max(alpha, glint * 0.3);
  return vec4f(outputFromLinear(color), alpha);
}
`;

// ───────────────────────── 단색 면 (풀밭 띠, 사람) ─────────────────────────
const SOLID = /* wgsl */ `
${COMMON}

@vertex
fn vs(v: VertexIn) -> VOut {
  let world = (modelMatrix(v) * vec4f(v.position, 1.0)).xyz;
  var out: VOut;
  out.clip = clipOf(world);
  out.world = world;
  out.uv = v.position.xz;
  out.n = normalize(normalMatrix(v) * vertexNormal(v));
  out.data = vec4f(0.0);
  return out;
}

@fragment
fn fs(in: VOut) -> @location(0) vec4f {
  var col = material.solid;
  if (material.layer < 0.5) {
    col = mix(vec3f(0.22, 0.42, 0.12), vec3f(0.42, 0.62, 0.20), valueNoise2(in.world.xz * vec2f(3.0, 6.0)));
    col = mix(col, vec3f(0.06, 0.16, 0.06), smoothstep(0.7, 0.2, in.n.y));
  }
  if (material.layer > 1.5) {
    // 숲 안쪽 어둠: 잎 카드 틈으로 보이는 짙은 초록 벽
    let m = fbm2(in.world.xy * vec2f(0.5, 0.6));
    col = mix(vec3f(0.02, 0.07, 0.03), vec3f(0.07, 0.19, 0.06), m) * material.leaf;
    return finish(srgbToLinear(col), in.world);
  }
  let shade = 0.5 + 0.7 * lightOf(in.n);
  return finish(srgbToLinear(col) * shade, in.world);
}
`;

const type = (name: string, shader: string, vertex: MaterialType['vertex'], state: MaterialType['state']): MaterialType => ({ name, params: PARAMS, vertex, shader, state });

export const TRUNK_MATERIAL = type('rainforest.trunk', TRUNK, ['position'], { cull: 'none', castShadow: false });
export const FROND_MATERIAL = type('rainforest.frond', FROND, ['position'], { bucket: 'cutout', cull: 'none', castShadow: false });
export const LEAF_MATERIAL = type('rainforest.leaf', LEAF, ['position'], { bucket: 'cutout', cull: 'none', castShadow: false });
export const VINE_MATERIAL = type('rainforest.vine', VINE, ['position'], { bucket: 'cutout', cull: 'none', castShadow: false });
export const SKY_MATERIAL = type('rainforest.sky', SKY, ['position'], { cull: 'none', castShadow: false });
export const WATER_MATERIAL = type('rainforest.water', WATER, ['position'], { bucket: 'transparent', blend: 'alpha', depthWrite: false, cull: 'none', castShadow: false });
export const SOLID_MATERIAL = type('rainforest.solid', SOLID, ['position', 'normal'], { cull: 'none', castShadow: false });

export const FOREST_MATERIALS: readonly MaterialType[] = [TRUNK_MATERIAL, FROND_MATERIAL, LEAF_MATERIAL, VINE_MATERIAL, SKY_MATERIAL, WATER_MATERIAL, SOLID_MATERIAL];
