import { BufferUsage, ShaderStage, UniformBlock, UniformLayout, type BindGroupLayoutDesc, type ComputePipelineDesc, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { FeatureFrame, RenderFeature } from '../../../../lib/render';
import { MAX_STEP_SECONDS, type FieldParticles } from '../../../../lib/particles';
import { BufferRef } from '../../../../lib/scene';
import { DRIP_RATE, landing, YARD_SPOUTS, type Spout } from '../../objects/eaves';
import { DRY, TOPS, TOPS_COLUMNS, TOPS_MIN, TOPS_ROWS } from '../../objects/hardTops';
import { WALL } from '../../objects/layout';
import { leafDrips } from '../../objects/leafDrips';
import { wallWater } from '../../objects/wallWater';

/** 빗줄기 파티클 수의 위쪽 한계 (슬롯 배치의 한 줄) */
export const MAX_RAIN = 340;
/** 파티클 하나가 남길 수 있는 물결 수. 낮은 데서 다시 난 파티클은 곧바로 또 닿으므로 넉넉히 둔다 */
export const SPLASHES_EACH = 12;
/** 물결이 남는 가장 긴 시간(초): `rwSplashes`의 `life`가 크기 1.35일 때 */
export const SPLASH_SECONDS = 1.2 + 0.9 * 1.35;
/** 물결 저장 버퍼의 칸 수 (칸마다 `vec4f`: 자리 x, 자리 z, 태어난 시각, 1) */
export const SPLASH_SLOTS = MAX_RAIN * SPLASHES_EACH;

/** 안뜰을 나눈 1m 칸과 칸마다 적는 물결 수. 픽셀은 제 칸에 닿는 물결만 본다 */
export const NEARBY_COLUMNS = Math.ceil(WALL.maxX - WALL.minX);
export const NEARBY_ROWS = Math.ceil(WALL.maxZ - WALL.minZ);
export const NEARBY_STRIDE = 128;
/** 낙숫물 하나가 남긴 물결 가운데 아직 살아 있을 수 있는 수 */
export const DRIPS_ALIVE = Math.ceil(SPLASH_SECONDS * DRIP_RATE);

/** 딱딱한 면에서 튄 방울이 다 떨어질 때까지의 시간(초) */
export const HIT_SECONDS = 0.45;
/** 빗줄기 하나가 적을 수 있는 튐의 수. 낮은 데서 다시 나면 곧바로 또 닿는다 */
const HITS_EACH = 2;
export const RAIN_HITS = MAX_RAIN * HITS_EACH;
/** 줄기로 그리지 않는 가는 비가 튀는 자리의 수 */
export const FINE_HITS = 1792;
/** 튐 저장 버퍼의 칸 수 (칸마다 `vec4f`: 자리 x, y, z, 닿은 시각). 앞은 빗줄기, 뒤는 가는 비 */
export const HIT_SLOTS = RAIN_HITS + FINE_HITS;

/** 물결을 일으키는 물줄기: 처마의 것, 담에서 떨어져 바닥에 닿는 것, 잎 끝에서 물에 떨어지는 것 차례 */
const WALL_SPOUTS: readonly Spout[] = wallWater().rippling;
const LEAF_SPOUTS: readonly Spout[] = leafDrips().filter((d) => d.onto === 'water').map((d) => ({ at: d.at, out: [0, 0], fall: d.fall, flow: 0, phase: d.phase }));
export const RIPPLING: readonly Spout[] = [...YARD_SPOUTS, ...WALL_SPOUTS, ...LEAF_SPOUTS];

const LAYOUT = new UniformLayout('Splash', [
  { name: 'count', type: 'f32' },
  { name: 'clock', type: 'f32' },
  { name: 'surface', type: 'f32' },
  { name: 'reach', type: 'f32' },
  { name: 'drips', type: 'f32' },
  /** 담에서 떨어지는 물의 양 */
  { name: 'leaks', type: 'f32' },
  /** 잎 끝에서 떨어지는 물방울의 양 */
  { name: 'foliage', type: 'f32' },
  /** 이번 걸음의 시간 (초) */
  { name: 'dt', type: 'f32' },
  /** 가는 비가 튀는 몫 0~1 */
  { name: 'fine', type: 'f32' },
]);

const GROUP: BindGroupLayoutDesc = [
  { kind: 'uniform', visibility: ShaderStage.COMPUTE },
  { kind: 'read-only-storage', visibility: ShaderStage.COMPUTE },
  { kind: 'storage', visibility: ShaderStage.COMPUTE },
];

const HIT_GROUP: BindGroupLayoutDesc = [...GROUP, { kind: 'read-only-storage', visibility: ShaderStage.COMPUTE }, { kind: 'storage', visibility: ShaderStage.COMPUTE }];

const WGSL = /* wgsl */ `${LAYOUT.wgsl}

@group(0) @binding(0) var<uniform> splashData: Splash;
@group(0) @binding(1) var<storage, read> particles: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> splashes: array<vec4f>;
/// 위에서 본 면의 지도: 딱딱한 면의 높이, 물 0, 무른 면 -1 (objects/hardTops.ts)
@group(0) @binding(3) var<storage, read> tops: array<f32>;
@group(0) @binding(4) var<storage, read_write> hits: array<vec4f>;

fn topAt(p: vec2f) -> f32 {
  let cell = vec2i(floor((p - vec2f(${TOPS_MIN.map((v) => v.toFixed(3)).join(', ')})) / ${TOPS.cell.toFixed(3)}));
  if (any(cell < vec2i(0)) || cell.x >= ${TOPS_COLUMNS} || cell.y >= ${TOPS_ROWS}) { return -1.0; }
  return tops[cell.x + cell.y * ${TOPS_COLUMNS}];
}

/// 가는 비: 다 튄 칸마다 안뜰의 아무 자리나 골라, 딱딱한 면이면 거기서 튄다
@compute @workgroup_size(64)
fn fine(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${FINE_HITS}u) { return; }
  let slot = ${RAIN_HITS}u + id.x;
  let h = fract(sin(vec3f(f32(id.x) * 12.9898, f32(id.x) * 78.233, f32(id.x) * 39.346) + fract(splashData.clock * 0.731) * vec3f(91.7, 57.3, 33.1)) * 43758.5453);
  // 칸마다 쉬는 시간이 달라 한꺼번에 튀지 않는다
  if (splashData.clock - hits[slot].w < ${HIT_SECONDS} || h.z > splashData.dt * 9.0 || f32(id.x) >= splashData.fine * ${FINE_HITS}.0) { return; }
  let at = vec2f(${TOPS_MIN.map((v) => v.toFixed(3)).join(', ')}) + h.xy * vec2f(${(TOPS_COLUMNS * TOPS.cell).toFixed(3)}, ${(TOPS_ROWS * TOPS.cell).toFixed(3)});
  let top = topAt(at);
  if (top > ${DRY}) { hits[slot] = vec4f(at.x, top, at.y, splashData.clock); }
}

@compute @workgroup_size(64)
fn main(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= u32(splashData.count)) {
    return;
  }
  let head = particles[id.x * 2u];
  let motion = particles[id.x * 2u + 1u];
  let top = topAt(head.xz);
  // 이번 걸음에 딱딱한 면을 지난다: 그 자리에서 부서진다
  if (motion.w > 0.0 && top > ${DRY} && head.y > top && head.y + motion.y * splashData.dt <= top) {
    for (var g = 0u; g < ${HITS_EACH}u; g++) {
      let slot = id.x + g * ${MAX_RAIN}u;
      if (splashData.clock - hits[slot].w < ${HIT_SECONDS}) { continue; }
      hits[slot] = vec4f(head.x, top, head.z, splashData.clock);
      break;
    }
  }
  // 살아 있는 파티클이 물 높이 아래로 내려왔다: 이번 걸음에 다시 나므로 지금이 닿은 때다 (파티클마다 딱 한 번)
  // 돌이나 흙이 덮은 자리에는 물결이 없다
  if (motion.w > 0.0 && head.y <= splashData.surface && top > -0.5 && top < 0.05) {
    // 제 칸들 가운데 다 사라진 물결의 자리에만 쓴다. 모두 퍼지는 중이면 이번 물결을 거른다 (퍼지던 물결이 갑자기 사라지지 않게)
    for (var g = 0u; g < ${SPLASHES_EACH}u; g++) {
      let slot = id.x + g * ${MAX_RAIN}u;
      let old = splashes[slot];
      if (old.w > 0.5 && splashData.clock - old.z < ${SPLASH_SECONDS}) { continue; }
      splashes[slot] = vec4f(head.x, head.z, splashData.clock, 1.0);
      break;
    }
  }
}
`;

const PIPELINE: ComputePipelineDesc = { label: 'rain splashes', code: WGSL, entry: 'main', bindGroups: [HIT_GROUP] };
const FINE_PIPELINE: ComputePipelineDesc = { label: 'rain splashes fine', code: WGSL, entry: 'fine', bindGroups: [HIT_GROUP] };

/** 칸마다 지금 닿아 있는 물결을 추린다. 빈 자리의 w = 0이 끝이다 */
const SORT_WGSL = /* wgsl */ `${LAYOUT.wgsl}
/// 낙숫물이 닿는 자리 (x, z)와 떨어지는 시간, 제 박자
const SPOUTS = array<vec4f, ${RIPPLING.length}>(${RIPPLING.map((s) => `vec4f(${[...landing(s), s.fall, s.phase].map((v) => v.toFixed(4)).join(', ')})`).join(', ')});

@group(0) @binding(0) var<uniform> splashData: Splash;
@group(0) @binding(1) var<storage, read> splashes: array<vec4f>;
@group(0) @binding(2) var<storage, read_write> nearby: array<vec4f>;

@compute @workgroup_size(64)
fn sortNearby(@builtin(global_invocation_id) id: vec3u) {
  if (id.x >= ${NEARBY_COLUMNS * NEARBY_ROWS}u) {
    return;
  }
  let low = vec2f(f32(id.x % ${NEARBY_COLUMNS}u) + ${WALL.minX.toFixed(1)}, f32(id.x / ${NEARBY_COLUMNS}u) + ${WALL.minZ.toFixed(1)});
  var used = 0u;
  for (var i = 0u; i < ${SPLASH_SLOTS}u && used < ${NEARBY_STRIDE - 1}u; i++) {
    let s = splashes[i];
    let age = splashData.clock - s.z;
    if (s.w < 0.5 || age < 0.0 || age > ${SPLASH_SECONDS}) { continue; }
    // 가장 빠르고 큰 고리(크기 1.35)의 맨 앞
    let front = min(age * 0.62, 1.5) * splashData.reach;
    let gap = s.xy - clamp(s.xy, low, low + 1.0);
    if (dot(gap, gap) > front * front) { continue; }
    nearby[id.x * ${NEARBY_STRIDE}u + used] = s;
    used++;
  }
  // 처마의 낙숫물은 시계로 정해진 때에 떨어지므로 저장하지 않고 여기서 셈한다
  for (var i = 0u; i < ${RIPPLING.length}u; i++) {
    if (select(select(splashData.drips, splashData.leaks, i >= ${YARD_SPOUTS.length}u), splashData.foliage, i >= ${YARD_SPOUTS.length + WALL_SPOUTS.length}u) <= 0.0) { continue; }
    let spout = SPOUTS[i];
    let beat = floor((splashData.clock - spout.z) * ${DRIP_RATE.toFixed(2)} + spout.w);
    for (var k = 0u; k < ${DRIPS_ALIVE}u && used < ${NEARBY_STRIDE - 1}u; k++) {
      let n = beat - f32(k);
      let born = (n - spout.w) / ${DRIP_RATE.toFixed(2)} + spout.z;
      let age = splashData.clock - born;
      // 떨어질 때마다 자리가 조금 어긋난다
      let at = spout.xy + (fract(sin(vec2f(n * 12.9898 + spout.w * 78.2, n * 39.346 + spout.w * 11.1)) * 437.585) - 0.5) * 0.07;
      if (n < 0.0 || age < 0.0 || age > ${SPLASH_SECONDS}) { continue; }
      let wave = min(age * 0.62, 1.5) * splashData.reach;
      let gap = at - clamp(at, low, low + 1.0);
      if (dot(gap, gap) > wave * wave) { continue; }
      nearby[id.x * ${NEARBY_STRIDE}u + used] = vec4f(at, born, 1.0);
      used++;
    }
  }
  nearby[id.x * ${NEARBY_STRIDE}u + used] = vec4f(0.0);
}
`;
const SORT_PIPELINE: ComputePipelineDesc = { label: 'rain splashes nearby', code: SORT_WGSL, entry: 'sortNearby', bindGroups: [GROUP] };

/**
 * 빗줄기 파티클이 물에 닿은 자리를 모으는 render 층 기능 (docs/content/ripplePond.md). `FieldParticles`의 상태 버퍼를 읽어
 * 닿은 파티클의 (x, z, 때)를 저장 버퍼에 쓰고, 이어서 1m 칸마다 닿아 있는 물결만 `nearby`에 추린다. 못과 바닥의 재질이 이 버퍼를 읽어 그 자리에서 물결을 퍼뜨린다.
 * 파티클 걸음보다 먼저 돌아야 하므로 `FieldParticles`보다 먼저 켠다 (`RenderContext.enable`). 같은 프레임에 걸음이 없으면 돌지 않는다.
 */
export class RainSplashes implements RenderFeature {
  readonly name = 'rain-splashes';
  /** 재질에 꽂는, 칸마다 추린 물결 버퍼의 이름표 */
  readonly nearby = new BufferRef('rain splashes nearby');
  /** 딱딱한 면에서 튀는 자리와 때의 이름표 (`splashMaterial.ts`가 읽는다) */
  readonly hits = new BufferRef('rain hits');
  /** 위에서 본 면의 지도의 이름표 (`fineRainMaterial.ts`가 읽는다) */
  readonly groundMap = new BufferRef('hard tops');
  /** 가는 비가 튀는 몫 (0~1) */
  fine = 1;
  /** 고리가 퍼지는 거리 (재질의 `reach`와 같아야 한다) */
  reach = 1;
  /** 재질과 같은 시계 (초) */
  clock = 0;
  /** 처마에서 떨어지는 물의 양 (0이면 낙숫물의 물결이 없다) */
  drips = 1;
  /** 담에서 떨어지는 물의 양 */
  leaks = 1;
  /** 잎 끝의 물방울의 양 (0이면 그 물결도 없다) */
  foliage = 1;
  /** 물 높이 (월드 y) */
  surface = 0;
  private gpu: GpuContext | null = null;
  private uniforms: GpuBuffer | null = null;
  private store: GpuBuffer | null = null;
  private cells: GpuBuffer | null = null;
  private tops: GpuBuffer | null = null;
  private hitStore: GpuBuffer | null = null;
  private groups: GPUBindGroup[] = [];
  private groupKey = '';
  private block = new UniformBlock(LAYOUT);
  private seconds = 0;
  private started = false;

  constructor(
    private readonly buffers: Map<BufferRef, GpuBuffer>,
    private readonly particles: FieldParticles,
    /** `hardTops`가 만든 지도 */
    private readonly ground: Float32Array<ArrayBuffer>,
  ) {}

  /** `FieldParticles.advance`와 같은 시간을 넘긴다 */
  advance(seconds: number): void {
    this.seconds += seconds;
  }

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    this.uniforms = gpu.buffer(BufferUsage.UNIFORM, LAYOUT.size, 'rain splashes uniforms');
    this.store = gpu.buffer(BufferUsage.STORAGE, SPLASH_SLOTS * 16, 'rain splashes');
    this.cells = gpu.buffer(BufferUsage.STORAGE, NEARBY_COLUMNS * NEARBY_ROWS * NEARBY_STRIDE * 16, 'rain splashes nearby');
    this.buffers.set(this.nearby, this.cells);
    this.tops = gpu.buffer(BufferUsage.STORAGE, this.ground.byteLength, 'hard tops');
    this.tops.write(this.ground);
    this.buffers.set(this.groundMap, this.tops);
    this.hitStore = gpu.buffer(BufferUsage.STORAGE, HIT_SLOTS * 16, 'rain hits');
    this.buffers.set(this.hits, this.hitStore);
    this.groupKey = '';
    this.block = new UniformBlock(LAYOUT);
    this.started = false;
  }

  beforeScene(frame: FeatureFrame): void {
    const { gpu, uniforms, store, cells, tops, hitStore } = this;
    const state = this.buffers.get(this.particles.particles);
    if (!gpu || !uniforms || !store || !cells || !tops || !hitStore || !state) return;
    const pipeline = gpu.computePipelines.get(PIPELINE);
    const fine = gpu.computePipelines.get(FINE_PIPELINE);
    const sort = gpu.computePipelines.get(SORT_PIPELINE);
    if (!pipeline || !fine || !sort) return;
    // 파티클의 첫 걸음은 미리 흘리기(warmup)를 겸하니 그 프레임은 건너뛴다
    const steps = this.started ? (this.seconds > 0 ? 1 : 0) : 0;
    const dt = Math.min(this.seconds, MAX_STEP_SECONDS);
    this.seconds = 0;
    this.started = true;
    if (steps === 0) return;
    this.block.set('count', Math.min(this.particles.count, MAX_RAIN));
    this.block.set('clock', this.clock);
    this.block.set('surface', this.surface);
    this.block.set('reach', this.reach);
    this.block.set('drips', this.drips);
    this.block.set('leaks', this.leaks);
    this.block.set('foliage', this.foliage);
    this.block.set('dt', dt);
    this.block.set('fine', Math.min(this.fine, 1));
    this.block.flush(uniforms);
    const key = `${uniforms.id}#${uniforms.version}|${state.id}#${state.version}|${store.id}#${store.version}|${cells.id}#${cells.version}`;
    if (this.groupKey !== key) {
      this.groups = [[uniforms, state, store, tops, hitStore], [uniforms, store, cells]].map((buffers) =>
        gpu.device.createBindGroup({
          label: 'rain splashes',
          layout: gpu.bindGroupLayouts.get(buffers.length > 3 ? HIT_GROUP : GROUP),
          entries: buffers.map((buffer, binding) => ({ binding, resource: { buffer: buffer.gpu } })),
        }),
      );
      this.groupKey = key;
    }
    const [collect, pick] = this.groups;
    const workgroups = Math.ceil(Math.min(this.particles.count, MAX_RAIN) / 64);
    frame.graph.addPass({
      name: 'rain splashes',
      setup: (builder) => builder.sideEffect(),
      execute: (context) => {
        const pass = context.frame.beginComputePass('rain splashes');
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, collect);
        pass.dispatchWorkgroups(workgroups);
        pass.setPipeline(fine);
        pass.dispatchWorkgroups(FINE_HITS / 64);
        pass.setPipeline(sort);
        pass.setBindGroup(0, pick);
        pass.dispatchWorkgroups(Math.ceil((NEARBY_COLUMNS * NEARBY_ROWS) / 64));
        pass.end();
      },
    });
  }

  detach(): void {
    this.buffers.delete(this.nearby);
    this.buffers.delete(this.hits);
    this.buffers.delete(this.groundMap);
    this.tops?.destroy();
    this.hitStore?.destroy();
    this.tops = this.hitStore = null;
    this.uniforms?.destroy();
    this.store?.destroy();
    this.cells?.destroy();
    this.uniforms = this.store = this.cells = null;
    this.groups = [];
  }
}
