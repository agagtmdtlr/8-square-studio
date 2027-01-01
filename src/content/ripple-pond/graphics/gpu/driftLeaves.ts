import { BufferUsage, ShaderStage, UniformBlock, UniformLayout, type BindGroupLayoutDesc, type ComputePipelineDesc, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { FeatureFrame, MaterialType, RenderFeature } from '../../../../lib/render';
import { BufferRef } from '../../../../lib/scene';
import { DRIFT_COLUMNS, DRIFT_ROWS, DRIFT_STRIDE, driftStart, MAX_DRIFT } from '../../objects/driftLeaves';
import { POOL, WALL } from '../../objects/layout';
import { AROUND, COMMON, LEAF_TEXTURES, PARAMS } from './courtyardMaterial';
import { RINGS } from './pondMaterial';
import { NEARBY_COLUMNS, NEARBY_ROWS, NEARBY_STRIDE, type RainSplashes } from './rainSplashes';
import { WET_LEAF } from './wetLeaf';

const LAYOUT = new UniformLayout('Drift', [
  { name: 'count', type: 'f32' },
  { name: 'clock', type: 'f32' },
  /** 이번 걸음의 시간 (초) */
  { name: 'dt', type: 'f32' },
  /** 물이 흐르는 빠르기의 몫 */
  { name: 'flow', type: 'f32' },
]);

const GROUP: BindGroupLayoutDesc = [
  { kind: 'uniform', visibility: ShaderStage.COMPUTE },
  { kind: 'read-only-storage', visibility: ShaderStage.COMPUTE },
  { kind: 'storage', visibility: ShaderStage.COMPUTE },
];

const WGSL = /* wgsl */ `${LAYOUT.wgsl}

@group(0) @binding(0) var<uniform> drift: Drift;
/// 1m 칸마다 추린 물결 (RainSplashes)
@group(0) @binding(1) var<storage, read> splashes: array<vec4f>;
/// 잎마다 둘: (x, z, 방향, 키), (빠르기 x, 빠르기 z, 도는 빠르기, 그림 칸). 그 뒤는 1m 칸마다 닿는 잎의 번호
@group(0) @binding(2) var<storage, read_write> leaves: array<vec4f>;

/// 못을 천천히 도는 물: 소용돌이 몇 개가 겹친 흐름 (퍼지거나 모이지 않는다)
fn current(p: vec2f) -> vec2f {
  let t = drift.clock;
  let a = p * 0.62 + vec2f(t * 0.021, -t * 0.016);
  let b = p.yx * 1.37 + vec2f(1.7 - t * 0.031, t * 0.027);
  return vec2f(-sin(a.x) * sin(a.y) + 0.6 * cos(b.x) * cos(b.y), -cos(a.x) * cos(a.y) + 0.6 * sin(b.x) * sin(b.y)) * 0.045 * drift.flow;
}

@compute @workgroup_size(${MAX_DRIFT})
fn main(@builtin(global_invocation_id) id: vec3u) {
  let i = id.x;
  if (i >= u32(drift.count)) { return; }
  let place = leaves[i * 2u];
  let motion = leaves[i * 2u + 1u];
  let p = place.xy;
  let own = place.w * 0.42;
  var push = vec2f(0.0);
  var twist = 0.0;
  // 빗방울이 낸 고리의 앞이 지나가며 잎을 바깥으로 민다. 비껴 맞으면 돈다
  let cell = clamp(vec2i(floor(p - vec2f(${WALL.minX.toFixed(1)}, ${WALL.minZ.toFixed(1)}))), vec2i(0), vec2i(${NEARBY_COLUMNS - 1}, ${NEARBY_ROWS - 1}));
  let first = u32(cell.y * ${NEARBY_COLUMNS} + cell.x) * ${NEARBY_STRIDE}u;
  for (var k = 0u; k < ${NEARBY_STRIDE}u; k++) {
    let s = splashes[first + k];
    if (s.w < 0.5) { break; }
    let age = drift.clock - s.z;
    let away = p - s.xy;
    let d = max(length(away), 1e-3);
    let front = (d - age * 0.55) / 0.09;
    if (abs(front) > 3.0) { continue; }
    let hit = exp(-front * front) * exp(-age * 2.2) / (0.25 + d);
    push += away / d * hit * 0.34;
    twist += sin(atan2(away.y, away.x) * 3.0 - place.z) * hit * 1.3;
  }
  // 서로 겹치지 않게 비켜선다
  for (var k = 0u; k < u32(drift.count); k++) {
    if (k == i) { continue; }
    let o = leaves[k * 2u];
    let away = p - o.xy;
    let d = max(length(away), 1e-3);
    let gap = own + o.w * 0.42;
    if (d < gap) { push += away / d * (1.0 - d / gap) * 0.9; }
  }
  // 돌 테두리에 닿으면 밀려난다
  let low = vec2f(${POOL.minX.toFixed(2)}, ${POOL.minZ.toFixed(2)}) + own;
  let high = vec2f(${POOL.maxX.toFixed(2)}, ${POOL.maxZ.toFixed(2)}) - own;
  push += (max(low + 0.12 - p, vec2f(0.0)) - max(p - high + 0.12, vec2f(0.0))) * 1.6;
  // 물은 얇은 잎을 곧 제 빠르기로 데려간다
  let water = current(p);
  let keep = exp(-drift.dt * 1.5);
  var velocity = mix(water, motion.xy, keep) + push * drift.dt;
  velocity *= min(1.0, 0.35 / max(length(velocity), 1e-4));
  let e = 0.1;
  let whirl = (current(p + vec2f(e, 0.0)).y - current(p - vec2f(e, 0.0)).y - current(p + vec2f(0.0, e)).x + current(p - vec2f(0.0, e)).x) / (4.0 * e);
  let spin = clamp(mix(whirl * 1.6, motion.z, exp(-drift.dt * 0.9)) + twist * drift.dt, -1.5, 1.5);
  leaves[i * 2u] = vec4f(clamp(p + velocity * drift.dt, low, high), place.z + spin * drift.dt, place.w);
  leaves[i * 2u + 1u] = vec4f(velocity, spin, motion.w);
}

/// 칸마다 닿는 잎을 추린다
@compute @workgroup_size(64)
fn sort(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${DRIFT_COLUMNS * DRIFT_ROWS}u) { return; }
  let low = vec2f(f32(id.x % ${DRIFT_COLUMNS}u) + ${POOL.minX.toFixed(1)}, f32(id.x / ${DRIFT_COLUMNS}u) + ${POOL.minZ.toFixed(1)});
  var found: array<f32, ${DRIFT_STRIDE}>;
  var used = 0u;
  for (var i = 0u; i < u32(drift.count) && used < ${DRIFT_STRIDE}u; i++) {
    let place = leaves[i * 2u];
    let gap = place.xy - clamp(place.xy, low, low + 1.0);
    if (dot(gap, gap) > 0.5 * place.w * place.w) { continue; }
    found[used] = f32(i);
    used++;
  }
  for (var k = used; k < ${DRIFT_STRIDE}u; k++) { found[k] = -1.0; }
  for (var k = 0u; k < ${DRIFT_STRIDE / 4}u; k++) {
    leaves[${MAX_DRIFT * 2}u + id.x * ${DRIFT_STRIDE / 4}u + k] = vec4f(found[k * 4u], found[k * 4u + 1u], found[k * 4u + 2u], found[k * 4u + 3u]);
  }
}
`;
const PIPELINE: ComputePipelineDesc = { label: 'drift leaves', code: WGSL, entry: 'main', bindGroups: [GROUP] };
const SORT_PIPELINE: ComputePipelineDesc = { label: 'drift leaves nearby', code: WGSL, entry: 'sort', bindGroups: [GROUP] };

/** 물 위의 낙엽을 떠내려 보내는 render 층 기능 (docs/content/ripplePond.md "물 위의 낙엽"). `RainSplashes`가 추린 물결을 읽으므로 그보다 뒤에 켠다 */
export class DriftLeaves implements RenderFeature {
  readonly name = 'drift-leaves';
  /** 잎마다의 자리와 빠르기의 이름표. 잎과 물의 재질이 읽는다 */
  readonly leaves = new BufferRef('drift leaves');
  count = 0;
  clock = 0;
  flow = 1;
  private gpu: GpuContext | null = null;
  private uniforms: GpuBuffer | null = null;
  private store: GpuBuffer | null = null;
  private group: GPUBindGroup | null = null;
  private groupKey = '';
  private block = new UniformBlock(LAYOUT);
  private seconds = 0;

  constructor(
    private readonly buffers: Map<BufferRef, GpuBuffer>,
    private readonly splashes: RainSplashes,
  ) {}

  advance(seconds: number): void {
    this.seconds += seconds;
  }

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    this.uniforms = gpu.buffer(BufferUsage.UNIFORM, LAYOUT.size, 'drift leaves uniforms');
    const start = driftStart();
    const filled = new Float32Array(start.length + DRIFT_COLUMNS * DRIFT_ROWS * DRIFT_STRIDE).fill(-1);
    filled.set(start);
    this.store = gpu.buffer(BufferUsage.STORAGE, filled.byteLength, 'drift leaves');
    this.store.write(filled);
    this.buffers.set(this.leaves, this.store);
    this.block = new UniformBlock(LAYOUT);
    this.groupKey = '';
  }

  beforeScene(frame: FeatureFrame): void {
    const { gpu, uniforms, store } = this;
    const nearby = this.buffers.get(this.splashes.nearby);
    if (!gpu || !uniforms || !store || !nearby || this.seconds <= 0 || this.count < 1) return;
    const pipeline = gpu.computePipelines.get(PIPELINE);
    const sort = gpu.computePipelines.get(SORT_PIPELINE);
    if (!pipeline || !sort) return;
    this.block.set('count', Math.min(this.count, MAX_DRIFT));
    this.block.set('clock', this.clock);
    this.block.set('dt', Math.min(this.seconds, 0.05));
    this.block.set('flow', this.flow);
    this.seconds = 0;
    this.block.flush(uniforms);
    const buffers = [uniforms, nearby, store];
    const key = buffers.map((b) => `${b.id}#${b.version}`).join('|');
    if (this.groupKey !== key) {
      this.group = gpu.device.createBindGroup({ label: 'drift leaves', layout: gpu.bindGroupLayouts.get(GROUP), entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer: buffer.gpu } })) });
      this.groupKey = key;
    }
    frame.graph.addPass({
      name: 'drift leaves',
      setup: (builder) => builder.sideEffect(),
      execute: (context) => {
        const pass = context.frame.beginComputePass('drift leaves');
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, this.group);
        pass.dispatchWorkgroups(1);
        pass.setPipeline(sort);
        pass.dispatchWorkgroups(Math.ceil((DRIFT_COLUMNS * DRIFT_ROWS) / 64));
        pass.end();
      },
    });
  }

  detach(): void {
    this.buffers.delete(this.leaves);
    this.uniforms?.destroy();
    this.store?.destroy();
    this.uniforms = this.store = null;
    this.group = null;
  }
}

/** 잎 하나가 물결을 타고 휜다. 높이와 기울기를 못과 같은 식(`RINGS`)으로 구해 물에서 뜨거나 잠기지 않는다 */
const SHADER = /* wgsl */ `${COMMON}${AROUND}${WET_LEAF}${RINGS}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) uv: vec2f,
  @location(3) @interpolate(flat) own: vec4f,
  /// 물에서 들린 높이 (m)
  @location(4) lift: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let place = leavesBuffer[v.instanceIndex * 2u];
  let cell = leavesBuffer[v.instanceIndex * 2u + 1u].w;
  let own = fract(vec3f(0.618, 0.755, 0.57) * f32(v.instanceIndex + 1u) + cell * 0.13);
  let q = v.position.xy - 0.5;
  let across = vec2f(cos(place.z), sin(place.z));
  let along = vec2f(-across.y, across.x);
  let at = place.xy + (across * q.x + along * q.y) * place.w;
  // 물 위의 잎: 가운데는 물에 붙고, 마르며 말린 가장자리와 끝이 들린다
  let curl = mix(0.25, 1.0, own.x);
  let bend = vec2f(q.x * (0.5 + own.y), q.y * (0.35 + 0.8 * own.z));
  let lift = place.w * curl * 0.62 * dot(bend, bend);
  let rise = place.w * curl * 1.24 * vec2f(bend.x * (0.5 + own.y), bend.y * (0.35 + 0.8 * own.z));
  // 잎은 뻣뻣해서 잔물결은 눌러 편다
  let wave = rwSplashes(at, 1.0) * 0.7;
  out.world = vec3f(at.x, 0.0035 + wave.x + lift + f32(v.instanceIndex) * 0.00006, at.y);
  let slope = wave.yz * 0.6 + across * rise.x / place.w + along * rise.y / place.w;
  out.normal = normalize(vec3f(-slope.x, 1.0, -slope.y));
  out.uv = (vec2f(cell - 4.0 * floor(cell * 0.25), floor(cell * 0.25)) + clamp(vec2f(v.position.x, 1.0 - v.position.y), vec2f(0.004), vec2f(0.996))) * vec2f(0.25, 0.5);
  out.own = vec4f(own, place.z);
  out.lift = lift;
  out.clip = frame.viewProjection * vec4f(out.world, 1.0);
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let photo = textureSample(mapTexture, mapSampler, input.uv);
  let relief = textureSample(surfaceTexture, surfaceSampler, input.uv).xy * 2.0 - 1.0;
  let grain = length(fwidth(p));
  let edge = max(fwidth(photo.a), 0.02);
  // 가장자리 한 점은 물과 섞어 톱니가 지지 않는다
  let cover = clamp((photo.a - 0.42) / edge + 0.5, 0.0, 1.0);
  if (cover < 0.04) { discard; }
  let v = normalize(p - frame.cameraPosition);
  let up = normalize(input.normal);
  let turned = vec2f(cos(input.own.w), sin(input.own.w));
  let across = normalize(vec3f(turned.x, 0.0, turned.y) - up * dot(vec3f(turned.x, 0.0, turned.y), up));
  let along = normalize(vec3f(-turned.y, 0.0, turned.x) - up * dot(vec3f(-turned.y, 0.0, turned.x), up));
  let slope = relief * material.leafBump;
  let n = normalize(up + across * slope.x + along * slope.y);
  // 물을 먹은 낙엽은 짙다. 물에 붙은 데는 더 짙고, 들린 가장자리는 말라 밝다
  let soaked = 1.0 - smoothstep(0.001, 0.012, input.lift);
  var base = photo.rgb * mix(vec3f(0.66, 0.58, 0.5), vec3f(0.42, 0.34, 0.28), soaked * material.wet) * (0.75 + 0.4 * input.own.y);
  let open = openness(p + vec3f(0.0, 0.05, 0.0), vec3f(0.0, 1.0, 0.0));
  let sun = vec3f(1.0, 0.93, 0.78) * material.sky * material.sun * sunAt(p, up, 5, 3.0);
  var color = base * (overcast(n) * open + sun * max(dot(n, KEY), 0.0) * 1.9 + lantern(p, n));
  // 들린 데는 얇은 잎을 지나온 빛이 조금 돈다
  color += base * leafThrough(0.9) * sun * 0.35 * (1.0 - soaked);
  color = wetLeaf(color, base, p, v, n, up, across, along, input.uv * vec2f(4.0, 2.0) * 0.16 + input.own.x, grain, open * 0.7, sun);
  return vec4f(outputFromLinear(color), cover);
}
`;

/** 물 위의 낙엽 재질 (`pond.drift`). 물 재질이 읽는 화면에 들지 않게 반투명 통에서 물 다음에 그린다 */
export const DRIFT_MATERIAL: MaterialType = {
  name: 'pond.drift',
  params: [...PARAMS, { name: 'leafBump', type: 'f32', default: 1 }, { name: 'drops', type: 'f32', default: 1 }, { name: 'reach', type: 'f32', default: 1 }, { name: 'chop', type: 'f32', default: 1 }],
  textures: LEAF_TEXTURES,
  buffers: ['splashes', 'leaves'],
  vertex: ['position'],
  state: { bucket: 'transparent', blend: 'alpha', depthWrite: true, cull: 'none', castShadow: false },
  shader: SHADER,
};
