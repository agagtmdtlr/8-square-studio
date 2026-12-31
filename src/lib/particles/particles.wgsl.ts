import { UniformLayout } from '../gpu';
import { sampleFieldWgsl } from '../vectorField';
import { FREE_FLOW, SPAWN_BAND, SPAWN_TRIES } from './simulation';

/** 작업 묶음 하나의 파티클 수 */
export const WORKGROUP_SIZE = 64;

/** 한 걸음의 값 (그룹 0 자리 0) */
export const STEP_LAYOUT = new UniformLayout('Step', [
  { name: 'fieldMin', type: 'vec3f' },
  { name: 'dt', type: 'f32' },
  { name: 'fieldMax', type: 'vec3f' },
  { name: 'count', type: 'f32' },
  { name: 'fieldSize', type: 'vec3f' },
  { name: 'speed', type: 'f32' },
  { name: 'nextMin', type: 'vec3f' },
  { name: 'blend', type: 'f32' },
  { name: 'nextMax', type: 'vec3f' },
  /** 표면 필드면 1 */
  { name: 'fieldSurface', type: 'f32' },
  { name: 'nextSize', type: 'vec3f' },
  { name: 'nextSurface', type: 'f32' },
  { name: 'boundsMin', type: 'vec3f' },
  { name: 'spawn', type: 'f32' },
  { name: 'boundsMax', type: 'vec3f' },
  { name: 'response', type: 'f32' },
  { name: 'life', type: 'vec2f' },
  { name: 'brushRadius', type: 'f32' },
  { name: 'brushHold', type: 'f32' },
  { name: 'brushOrigin', type: 'vec3f' },
  { name: 'brushPush', type: 'f32' },
  { name: 'brushDirection', type: 'vec3f' },
  { name: 'brushSwirl', type: 'f32' },
  { name: 'brushSweep', type: 'vec3f' },
  { name: 'freedom', type: 'f32' },
  { name: 'eye', type: 'vec3f' },
]);

/** 파티클 한 걸음 (docs/lib/particles.md). CPU판 `stepParticles`와 같은 식이다. 한쪽을 고치면 다른 쪽도 고친다 */
export const PARTICLE_STEP_WGSL = /* wgsl */ `${STEP_LAYOUT.wgsl}

struct Particle {
  position: vec3f,
  age: f32,
  velocity: vec3f,
  life: f32,
}

@group(0) @binding(0) var<uniform> stepData: Step;
@group(0) @binding(1) var<storage, read> fieldData: array<vec4f>;
@group(0) @binding(2) var<storage, read> nextData: array<vec4f>;
@group(0) @binding(3) var<storage, read_write> particles: array<Particle>;
/** 그리기가 읽는 표면: xyz 바깥 방향 × 표면에 붙은 정도, w 보이는 정도 */
@group(0) @binding(4) var<storage, read_write> surfaces: array<vec4f>;

${sampleFieldWgsl('sampleField', 'fieldData')}

${sampleFieldWgsl('sampleNext', 'nextData')}

fn fieldValue(p: vec3f) -> vec4f {
  return sampleField(p, stepData.fieldMin, stepData.fieldMax, stepData.fieldSize);
}

fn nextValue(p: vec3f) -> vec4f {
  return sampleNext(p, stepData.nextMin, stepData.nextMax, stepData.nextSize);
}

fn fieldAt(p: vec3f) -> vec3f {
  if (stepData.blend <= 0.0) {
    return fieldValue(p).xyz;
  }
  return mix(fieldValue(p).xyz, nextValue(p).xyz, stepData.blend);
}

/** 두 필드 가운데 몫이 큰 쪽이 새 자리와 표면을 정한다 */
fn mainly() -> bool {
  return stepData.blend >= 0.5;
}

fn distanceAt(p: vec3f) -> f32 {
  if (mainly()) {
    return nextValue(p).w;
  }
  return fieldValue(p).w;
}

/** 표면의 바깥 방향: 격자 한 칸 폭으로 잰 거리의 기울기 */
fn outward(p: vec3f) -> vec3f {
  let lo = select(stepData.fieldMin, stepData.nextMin, mainly());
  let hi = select(stepData.fieldMax, stepData.nextMax, mainly());
  let size = select(stepData.fieldSize, stepData.nextSize, mainly());
  let h = (hi.x - lo.x) / (size.x - 1.0) * 0.75;
  let x = vec3f(h, 0.0, 0.0);
  let y = vec3f(0.0, h, 0.0);
  let z = vec3f(0.0, 0.0, h);
  let g = vec3f(distanceAt(p + x) - distanceAt(p - x), distanceAt(p + y) - distanceAt(p - y), distanceAt(p + z) - distanceAt(p - z));
  return g / max(length(g), 1e-6);
}

fn pcg(v: u32) -> u32 {
  let s = v * 747796405u + 2891336453u;
  let w = ((s >> ((s >> 28u) + 4u)) ^ s) * 277803737u;
  return (w >> 22u) ^ w;
}

var<private> seed: u32;

fn random() -> f32 {
  seed = pcg(seed);
  return f32(seed) / 4294967296.0;
}

/** 필드 상자에 꼭 맞는 타원체 안의 고른 자리 */
fn randomPlace(lo: vec3f, hi: vec3f) -> vec3f {
  let up = random() * 2.0 - 1.0;
  let turn = random() * 6.283185307;
  let r = pow(random(), 1.0 / 3.0) * stepData.spawn;
  let flat_ = sqrt(max(0.0, 1.0 - up * up));
  return (lo + hi) * 0.5 + (hi - lo) * 0.5 * vec3f(cos(turn) * flat_, up, sin(turn) * flat_) * r;
}

/** 표면 둘레의 얇은 껍질에서 고른 자리를 뽑아 표면으로 옮긴다 */
fn surfacePlace(lo: vec3f, hi: vec3f) -> vec3f {
  var best = vec3f(0.0);
  var nearest = 1e9;
  for (var i = 0; i < ${SPAWN_TRIES}; i++) {
    let p = lo + (hi - lo) * vec3f(random(), random(), random());
    let d = abs(distanceAt(p));
    if (d < nearest) {
      best = p;
      nearest = d;
    }
    if (d < ${SPAWN_BAND.toFixed(3)}) {
      break;
    }
  }
  for (var i = 0; i < 2; i++) {
    best -= outward(best) * distanceAt(best);
  }
  return best;
}

fn spawned(index: u32, old: Particle) -> Particle {
  seed = pcg(index) ^ bitcast<u32>(old.position.x) ^ pcg(bitcast<u32>(old.position.z));
  let lo = select(stepData.fieldMin, stepData.nextMin, mainly());
  let hi = select(stepData.fieldMax, stepData.nextMax, mainly());
  var out: Particle;
  if (select(stepData.fieldSurface, stepData.nextSurface, mainly()) > 0.0) {
    out.position = surfacePlace(lo, hi);
  } else {
    out.position = randomPlace(lo, hi);
  }
  out.life = mix(stepData.life.x, stepData.life.y, random());
  out.age = select(0.0, random() * out.life, old.life <= 0.0);
  out.velocity = fieldAt(out.position) * stepData.speed;
  return out;
}

fn swirl(q: vec3f) -> vec3f {
  return sin(q.zxy) + cos(q.yzx);
}

/** 크고 작은 소용돌이 둘을 겹친 흐름 */
fn wander(p: vec3f, phase: f32) -> vec3f {
  return swirl(p * 0.55 + phase) * 0.5 + swirl(p * 1.3 + phase * 3.0) * 0.25;
}

/** 필드의 제약을 푼다: 표면으로 끌어당기는 몫을 줄이고, 필드를 덜 따르는 대신 소용돌이를 더한다 */
fn loosened(index: u32, p: vec3f, flow: vec3f) -> vec3f {
  let freedom = stepData.freedom;
  if (freedom <= 0.0) {
    return flow;
  }
  var v = flow;
  let share = select(stepData.fieldSurface * (1.0 - stepData.blend), stepData.nextSurface * stepData.blend, mainly());
  if (share > 0.0) {
    let n = outward(p);
    v -= n * dot(v, n) * share * (1.0 - (1.0 - freedom) * (1.0 - freedom));
  }
  return v * (1.0 - ${(1 - FREE_FLOW).toFixed(3)} * freedom) + wander(p, 6.283185307 * f32(pcg(index)) / 4294967296.0) * freedom;
}

/** 붓: 시선 둘레의 흐름을 휘젓는다. 바라는 속도 \`wish\`를 고쳐 돌려준다 */
fn brushed(index: u32, p: vec3f, wish: vec3f) -> vec3f {
  if (stepData.brushRadius <= 0.0) {
    return wish;
  }
  let from_ = p - stepData.brushOrigin;
  let depth = dot(from_, stepData.brushDirection);
  if (depth <= 0.0) {
    return wish;
  }
  let off = (from_ - stepData.brushDirection * depth) / stepData.brushRadius;
  let w = exp(-dot(off, off));
  let force = stepData.brushSweep * depth + off * stepData.brushPush + cross(stepData.brushDirection, off) * stepData.brushSwirl;
  // 파티클마다 다르게 밀려 한 덩어리로 뭉치지 않고 흩날린다
  let loose = 0.25 + 1.25 * f32(pcg(index)) / 4294967296.0;
  return wish * (1.0 - w * stepData.brushHold) + force * (w * loose);
}

/** 표면에 붙은 정도와 방향, 눈에서 보이는 정도 */
fn surfaceOf(p: vec3f) -> vec4f {
  let share = select(stepData.fieldSurface * (1.0 - stepData.blend), stepData.nextSurface * stepData.blend, mainly());
  if (share <= 0.0) {
    return vec4f(0.0, 0.0, 0.0, 1.0);
  }
  let away = max(0.0, abs(distanceAt(p)) - 0.15);
  let attached = share * exp(-away * away * 2.0);
  let n = outward(p);
  // 눈까지 거슬러 가며 모양에 가리는지 본다. 앞의 표면에 비스듬히 스치는 것까지 막지 않게 조금 띄워 시작한다
  let toEye = normalize(stepData.eye - p);
  var open = 1.0;
  var t = 0.45;
  for (var i = 0; i < 14; i++) {
    let d = distanceAt(p + n * 0.15 + toEye * t);
    open = min(open, smoothstep(-0.12, 0.06, d));
    t += clamp(abs(d) * 0.9, 0.3, 3.0);
    if (open <= 0.0 || t > 24.0) {
      break;
    }
  }
  // 파인 곳은 어둡게: 바깥으로 나간 만큼 거리가 늘지 않으면 둘레가 막힌 곳이다
  let hollow = clamp(distanceAt(p + n * 0.9) / 0.9, 0.0, 1.0);
  return vec4f(n * attached, mix(1.0, open * (0.5 + 0.5 * hollow), share));
}

@compute @workgroup_size(${WORKGROUP_SIZE})
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(stepData.count)) {
    return;
  }
  var p = particles[id.x];
  let dt = stepData.dt;
  let age = p.age + dt;
  let outside = any(p.position < stepData.boundsMin) || any(p.position > stepData.boundsMax);
  if (p.life <= 0.0 || age >= p.life || outside) {
    p = spawned(id.x, p);
  } else {
    // 반 걸음 앞의 필드를 읽는다 (중점법)
    let middle = p.position + p.velocity * dt * 0.5;
    let wish = brushed(id.x, middle, loosened(id.x, middle, fieldAt(middle)) * stepData.speed);
    p.velocity = wish + (p.velocity - wish) * exp(-dt / max(stepData.response, 1e-4));
    p.position += p.velocity * dt;
    p.age = age;
  }
  particles[id.x] = p;
  surfaces[id.x] = surfaceOf(p.position);
}
`;
