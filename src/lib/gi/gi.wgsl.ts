import { UniformLayout } from '../gpu';

/** 프로브 하나가 차지하는 `vec4f` 수: 튕긴 빛 r·g·b, 하늘 (각각 평균과 방향 기울기), 여섯 축으로 막힌 데까지의 거리 둘 */
export const PROBE_STRIDE = 6;
export const GI_WORKGROUP = 64;

/**
 * 프로브 읽기 (컴퓨트와 재질이 함께 쓴다). 부르는 쪽이 `fn giProbe(i: u32) -> vec4f`를 둔다.
 * 둘레 여덟 프로브를 자리로 섞되, 벽 너머(그 축으로 막힌 거리보다 먼) 프로브와 면 뒤쪽 프로브의 무게를 줄여 빛이 새지 않게 한다.
 */
export const GI_LOOKUP_WGSL = /* wgsl */ `struct GiGrid {
  min: vec3f,
  spacing: f32,
  size: vec3f,
}

struct GiLight {
  /// 다른 면에서 튕겨 온 빛
  bounce: vec3f,
  /// 하늘이 보이는 몫 0~1 (면이 향한 반구에서)
  sky: f32,
}

fn giLight(p: vec3f, n: vec3f, grid: GiGrid) -> GiLight {
  let q = (p - grid.min) / grid.spacing - vec3f(0.5);
  let base = floor(q);
  let f = q - base;
  var red = vec4f(0.0);
  var green = vec4f(0.0);
  var blue = vec4f(0.0);
  var sky = vec4f(0.0);
  var total = 0.0;
  for (var k = 0u; k < 8u; k++) {
    let o = vec3f(f32(k & 1u), f32((k >> 1u) & 1u), f32(k >> 2u));
    let c = clamp(base + o, vec3f(0.0), grid.size - vec3f(1.0));
    let at = u32(c.x + grid.size.x * (c.y + grid.size.y * c.z)) * ${PROBE_STRIDE}u;
    let ahead = giProbe(at + 4u);
    if (ahead.w < 0.5) {
      continue;
    }
    let side = mix(vec3f(1.0) - f, f, o);
    let near = side.x * side.y * side.z;
    let probe = grid.min + (c + vec3f(0.5)) * grid.spacing;
    let away = p - probe;
    let reach = select(giProbe(at + 5u).xyz, ahead.xyz, away > vec3f(0.0));
    let open = vec3f(1.0) - smoothstep(vec3f(0.12), vec3f(0.36), abs(away) - reach);
    let facing = dot(-away / max(length(away), 1e-3), n) * 0.5 + 0.5;
    let w = near * max(open.x * open.y * open.z * (facing * facing + 0.05), 1e-4) + 1e-7;
    red += giProbe(at) * w;
    green += giProbe(at + 1u) * w;
    blue += giProbe(at + 2u) * w;
    sky += giProbe(at + 3u) * w;
    total += w;
  }
  if (total <= 0.0) {
    return GiLight(vec3f(0.0), 0.0);
  }
  // 면이 받는 빛 = 평균 + 2 × (빛 × 방향)의 평균 · 법선 (코사인 무게)
  let lobe = vec4f(1.0, 2.0 * n) / total;
  return GiLight(max(vec3f(dot(red, lobe), dot(green, lobe), dot(blue, lobe)), vec3f(0.0)), clamp(dot(sky, lobe), 0.0, 1.0));
}
`;

export const GI_LAYOUT = new UniformLayout('GiStep', [
  { name: 'voxelMin', type: 'vec3f' },
  { name: 'cell', type: 'f32' },
  { name: 'voxelSize', type: 'vec3f' },
  { name: 'rays', type: 'f32' },
  { name: 'probeMin', type: 'vec3f' },
  { name: 'spacing', type: 'f32' },
  { name: 'probeSize', type: 'vec3f' },
  /** 새로 잰 빛을 섞는 몫 */
  { name: 'blend', type: 'f32' },
  { name: 'sunDirection', type: 'vec3f' },
  { name: 'step', type: 'f32' },
  { name: 'sunLight', type: 'vec3f' },
  { name: 'skyLight', type: 'vec3f' },
  /** 되비칠 때 면 색에 곱하는 값 */
  { name: 'lift', type: 'f32' },
  /** 천에 닿은 빛 가운데 천 색으로 물들어 지나가는 몫 */
  { name: 'through', type: 'f32' },
]);

/** 프로브마다 광선을 쏘아 닿은 면의 빛(해 + 하늘 + 지난번에 튕긴 빛)을 모은다 */
export const GI_STEP_WGSL = /* wgsl */ `${GI_LAYOUT.wgsl}

@group(0) @binding(0) var<uniform> gi: GiStep;
@group(0) @binding(1) var<storage, read> voxels: array<u32>;
@group(0) @binding(2) var<storage, read> before: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> after: array<vec4f>;

fn giProbe(i: u32) -> vec4f {
  return before[i];
}
${GI_LOOKUP_WGSL}
struct Hit {
  /// 0보다 작으면 아무것도 없이 장면을 벗어났다
  t: f32,
  color: vec3f,
  normal: vec3f,
  /// 지나온 천이 물들인 빛의 몫
  tint: vec3f,
  /// 닿은 것이 천이면 1, 벽이면 0
  cloth: f32,
  /// 천을 지나왔으면 1
  veiled: f32,
}

fn voxelAt(c: vec3f) -> u32 {
  return voxels[u32(c.x + gi.voxelSize.x * (c.y + gi.voxelSize.y * c.z))];
}

fn lifted(v: u32) -> vec3f {
  return min(unpack4x8unorm(v).rgb * gi.lift, vec3f(0.85));
}

/// 천은 chance보다 gi.through가 크면 물들며 지나간다 (여러 광선의 평균이 맞는 몫이 된다). 1이면 천도 벽이다
fn trace(origin: vec3f, dir: vec3f, chance: f32) -> Hit {
  let o = (origin - gi.voxelMin) / gi.cell;
  let safe = select(dir, vec3f(1e-6), abs(dir) < vec3f(1e-6));
  let way = sign(safe);
  let each = abs(1.0 / safe);
  var c = floor(o);
  var next = (c + max(way, vec3f(0.0)) - o) / safe;
  var t = 0.0;
  var normal = vec3f(0.0);
  var tint = vec3f(1.0);
  var inCloth = false;
  var veiled = false;
  for (var i = 0; i < 260; i++) {
    if (any(c < vec3f(0.0)) || any(c >= gi.voxelSize)) {
      break;
    }
    let v = voxelAt(c);
    let cloth = v != 0u && (v >> 24u) < 255u;
    if (v != 0u && !(cloth && chance < gi.through)) {
      return Hit(t * gi.cell, lifted(v), normal, tint, f32(cloth), f32(veiled));
    }
    // 두꺼운 칸 여럿에 걸쳐도 천 한 겹이다. 가장 밝은 색 성분을 1로 맞춰 색만 물들인다
    if (cloth && !inCloth) {
      let c3 = lifted(v);
      tint *= mix(vec3f(1.0), c3 / max(max(c3.r, max(c3.g, c3.b)), 1e-3), 0.25);
    }
    inCloth = cloth;
    veiled = veiled || cloth;
    let axis = select(select(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 1.0, 0.0), next.y <= next.z), vec3f(1.0, 0.0, 0.0), next.x <= next.y && next.x <= next.z);
    t = dot(next, axis);
    next += each * axis;
    c += way * axis;
    normal = -way * axis;
  }
  return Hit(-1.0, vec3f(0.0), vec3f(0.0), tint, 0.0, f32(veiled));
}

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

fn free(origin: vec3f, dir: vec3f) -> f32 {
  let hit = trace(origin, dir, 1.0);
  return select(hit.t, 1000.0, hit.t < 0.0);
}

@compute @workgroup_size(${GI_WORKGROUP})
fn main(@builtin(global_invocation_id) id: vec3u) {
  let size = vec3u(gi.probeSize);
  if (id.x >= size.x * size.y * size.z) {
    return;
  }
  let cell = vec3f(f32(id.x % size.x), f32((id.x / size.x) % size.y), f32(id.x / (size.x * size.y)));
  let origin = gi.probeMin + (cell + vec3f(0.5)) * gi.spacing;
  let at = id.x * ${PROBE_STRIDE}u;
  let ahead = vec3f(free(origin, vec3f(1.0, 0.0, 0.0)), free(origin, vec3f(0.0, 1.0, 0.0)), free(origin, vec3f(0.0, 0.0, 1.0)));
  if (min(ahead.x, min(ahead.y, ahead.z)) <= 0.0) {
    // 벽 속에 박힌 프로브는 쓰지 않는다
    for (var k = 0u; k < ${PROBE_STRIDE}u; k++) {
      after[at + k] = vec4f(0.0);
    }
    return;
  }
  let grid = GiGrid(gi.probeMin, gi.spacing, gi.probeSize);
  let seed = pcg(id.x ^ pcg(u32(gi.step)));
  let shift = f32(seed & 0xffffu) / 65536.0;
  let turn = f32(seed >> 16u) / 65536.0 * 6.2831853;
  var red = vec4f(0.0);
  var green = vec4f(0.0);
  var blue = vec4f(0.0);
  var sky = vec4f(0.0);
  let rays = u32(gi.rays);
  for (var i = 0u; i < rays; i++) {
    let up = 1.0 - 2.0 * (f32(i) + shift) / gi.rays;
    let around = f32(i) * 2.39996323 + turn;
    let flat_ = sqrt(max(0.0, 1.0 - up * up));
    let dir = vec3f(cos(around) * flat_, up, sin(around) * flat_);
    let lobe = vec4f(1.0, dir);
    let dice = pcg(seed + i * 2u);
    let hit = trace(origin, dir, f32(dice & 0xffffu) / 65536.0);
    if (hit.t < 0.0) {
      if (hit.veiled > 0.5) {
        // 천을 지나온 하늘빛은 곧장 보이는 하늘이 아니다. 천 색으로 물든 빛으로 센다
        let veil = gi.skyLight * hit.tint * step(0.0, dir.y);
        red += lobe * veil.r;
        green += lobe * veil.g;
        blue += lobe * veil.b;
      } else {
        sky += lobe * step(0.0, dir.y);
      }
      continue;
    }
    // 닿은 면 바로 앞 빈 칸에서 해가 보이는지 본다
    let p = origin + dir * hit.t + hit.normal * gi.cell * 0.6;
    let toward = max(dot(hit.normal, gi.sunDirection), 0.0);
    var light = vec3f(0.0);
    if (toward > 0.0) {
      let sun = trace(p, gi.sunDirection, f32(dice >> 16u) / 65536.0);
      light = select(vec3f(0.0), gi.sunLight * toward * sun.tint, sun.t < 0.0);
    }
    let around_ = giLight(p, hit.normal, grid);
    if (hit.cloth > 0.5) {
      // 천은 뒤에서 받은 빛으로도 빛난다
      let back = origin + dir * hit.t - hit.normal * gi.cell * 2.6;
      let toBack = max(dot(-hit.normal, gi.sunDirection), 0.0);
      if (toBack > 0.0) {
        let sun = trace(back, gi.sunDirection, 1.0);
        light += select(vec3f(0.0), gi.sunLight * toBack * gi.through, sun.t < 0.0);
      }
      let behind = giLight(back, -hit.normal, grid);
      light += (behind.bounce + gi.skyLight * behind.sky) * gi.through;
    }
    light = (light + around_.bounce + gi.skyLight * around_.sky) * hit.color * hit.tint;
    red += lobe * light.r;
    green += lobe * light.g;
    blue += lobe * light.b;
  }
  let k = 1.0 / gi.rays;
  after[at] = mix(before[at], red * k, gi.blend);
  after[at + 1u] = mix(before[at + 1u], green * k, gi.blend);
  after[at + 2u] = mix(before[at + 2u], blue * k, gi.blend);
  after[at + 3u] = mix(before[at + 3u], sky * k, gi.blend);
  after[at + 4u] = vec4f(ahead, 1.0);
  after[at + 5u] = vec4f(free(origin, vec3f(-1.0, 0.0, 0.0)), free(origin, vec3f(0.0, -1.0, 0.0)), free(origin, vec3f(0.0, 0.0, -1.0)), 0.0);
}
`;
