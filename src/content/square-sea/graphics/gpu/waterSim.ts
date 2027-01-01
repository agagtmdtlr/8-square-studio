import { BufferUsage, ShaderStage, UniformBlock, type BindGroupLayoutDesc, type ComputePipelineDesc, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { Vec3 } from '../../../../lib/math/math';
import type { FeatureFrame, RenderFeature } from '../../../../lib/render';
import { BufferRef } from '../../../../lib/scene';
import { DUCK_START, duckMass } from '../../duck';
import { MAX_STEPS, startPositions, STEP_TIME, TIME_PER_SECOND } from '../../tank';
import { DUCK_SLOTS } from './duck.wgsl';
import { CAUSTICS, CAUSTICS_WGSL, DUCK_BOX, DUCK_BULK, DUCK_SUMS, FIELD_COUNT, FIELD_WGSL, GRID_COUNT, PAD, PARTICLE_BYTES, PHOTONS_PER_TEXEL, SIM_LAYOUT, SIM_WGSL, WORKGROUP } from './waterSim.wgsl';

const at = (kind: 'uniform' | 'storage' | 'read-only-storage') => ({ kind, visibility: ShaderStage.COMPUTE });
const SIM_GROUP: BindGroupLayoutDesc = [at('uniform'), at('storage'), at('storage'), at('storage'), at('storage')];
const FIELD_GROUP: BindGroupLayoutDesc = [at('uniform'), at('read-only-storage'), at('storage'), at('storage'), at('storage'), at('storage'), at('read-only-storage')];
const LIGHT_GROUP: BindGroupLayoutDesc = [at('uniform'), at('read-only-storage'), at('storage'), at('storage'), at('read-only-storage')];

const pipeline = (code: string, group: BindGroupLayoutDesc, entry: string): ComputePipelineDesc => ({ label: `water ${entry}`, code, entry, bindGroups: [group] });
const PIPELINES = {
  clearGrid: pipeline(SIM_WGSL, SIM_GROUP, 'clearGrid'),
  scatterMass: pipeline(SIM_WGSL, SIM_GROUP, 'scatterMass'),
  scatterStress: pipeline(SIM_WGSL, SIM_GROUP, 'scatterStress'),
  moveGrid: pipeline(SIM_WGSL, SIM_GROUP, 'moveGrid'),
  pushDuck: pipeline(SIM_WGSL, SIM_GROUP, 'pushDuck'),
  solveDuck: pipeline(SIM_WGSL, SIM_GROUP, 'solveDuck'),
  holdWater: pipeline(SIM_WGSL, SIM_GROUP, 'holdWater'),
  floatDuck: pipeline(SIM_WGSL, SIM_GROUP, 'floatDuck'),
  gather: pipeline(SIM_WGSL, SIM_GROUP, 'gather'),
  clearCounts: pipeline(FIELD_WGSL, FIELD_GROUP, 'clearCounts'),
  splat: pipeline(FIELD_WGSL, FIELD_GROUP, 'splat'),
  blurX: pipeline(FIELD_WGSL, FIELD_GROUP, 'blurX'),
  blurY: pipeline(FIELD_WGSL, FIELD_GROUP, 'blurY'),
  blurZ: pipeline(FIELD_WGSL, FIELD_GROUP, 'blurZ'),
  pack: pipeline(FIELD_WGSL, FIELD_GROUP, 'pack'),
  clearLight: pipeline(CAUSTICS_WGSL, LIGHT_GROUP, 'clearLight'),
  castLight: pipeline(CAUSTICS_WGSL, LIGHT_GROUP, 'castLight'),
  settleLight: pipeline(CAUSTICS_WGSL, LIGHT_GROUP, 'settleLight'),
};
type Stage = keyof typeof PIPELINES;
const INSIDE = ['particles', 'grid', 'counts'] as const;

/** 이번 프레임에 물이 느끼는 것. 길이는 칸, 시간은 시뮬레이션 단위다 (`tank.ts`) */
export interface WaterInput {
  force: Vec3;
  stirOrigin: Vec3;
  stirDirection: Vec3;
  stirVelocity: Vec3;
  stirHold: number;
  stirRadius: number;
  stiffness: number;
  viscosity: number;
  /** 해를 향하는 방향 (수조 좌표) */
  sun: Vec3;
  refraction: number;
  /** 입자를 수면으로 번지게 하는 폭 (밀도 칸) */
  smoothing: number;
  /** 같은 부피의 물에 견준 오리의 무게 */
  duckWeight: number;
}

interface Buffers {
  readonly uniforms: GpuBuffer;
  readonly particles: GpuBuffer;
  readonly grid: GpuBuffer;
  readonly counts: GpuBuffer;
  readonly first: GpuBuffer;
  readonly second: GpuBuffer;
  readonly field: GpuBuffer;
  readonly light: GpuBuffer;
  readonly floor: GpuBuffer;
  readonly duck: GpuBuffer;
  readonly duckSums: GpuBuffer;
}

/**
 * 수조 속 물의 GPU 시뮬레이션 (docs/content/squareSea.md). render 층 기능으로 켠다.
 * 프레임마다 메인 패스 앞에서 밀린 시간만큼 MLS-MPM 걸음을 돌리고, 입자를 밀도 칸에 담아(`field`) 바닥 빛무늬(`floor`)까지 만든다.
 * 상태는 GPU에만 있고, 장치를 잃으면 처음의 물기둥부터 다시 시작한다.
 */
export class WaterSim implements RenderFeature {
  readonly name = 'water-sim';
  /** 밀도 칸 (`densityAt`이 읽는다) */
  readonly field = new BufferRef('water field');
  /** 바닥에 모인 빛 */
  readonly floor = new BufferRef('water floor light');
  /** 오리의 자리와 자세 (`duck.wgsl.ts`) */
  readonly duck = new BufferRef('water duck');
  /** 시뮬레이션 보기(`simView.ts`)가 읽는 안쪽 버퍼: 입자, 격자, 번지기 전의 밀도 칸 */
  readonly particles = new BufferRef('water particles');
  readonly grid = new BufferRef('water grid');
  readonly counts = new BufferRef('water counts');
  readonly input: WaterInput = {
    force: [0, -0.2, 0], stirOrigin: [0, 0, 0], stirDirection: [0, 0, 1], stirVelocity: [0, 0, 0], stirHold: 0, stirRadius: 4,
    stiffness: 8, viscosity: 0.05, sun: [0, 1, 0], refraction: 1.333, smoothing: 1.6, duckWeight: 0.3,
  };
  readonly start = startPositions();
  readonly count = this.start.length / 3;
  private gpu: GpuContext | null = null;
  private buffers: Buffers | null = null;
  private groups: { sim: GPUBindGroup; field: GPUBindGroup; light: GPUBindGroup } | null = null;
  private block = new UniformBlock(SIM_LAYOUT);
  /** 아직 돌지 않은 시간 (시뮬레이션 단위) */
  private owed = 0;
  private waiting = 0;

  constructor(private readonly provided: Map<BufferRef, GpuBuffer>) {}

  advance(seconds: number): void {
    this.owed = Math.min(this.owed + seconds * TIME_PER_SECOND, MAX_STEPS * STEP_TIME);
  }

  pending(): number {
    return this.waiting;
  }

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    const store = (bytes: number, label: string) => gpu.buffer(BufferUsage.STORAGE | BufferUsage.COPY_SRC, bytes, `water ${label}`);
    const buffers: Buffers = {
      uniforms: gpu.buffer(BufferUsage.UNIFORM, SIM_LAYOUT.size, 'water uniforms'),
      particles: store(this.count * PARTICLE_BYTES, 'particles'),
      grid: store(GRID_COUNT * 16, 'grid'),
      counts: store(FIELD_COUNT * 4, 'counts'),
      first: store(FIELD_COUNT * 4, 'blur 1'),
      second: store(FIELD_COUNT * 4, 'blur 2'),
      field: store(FIELD_COUNT * 16, 'field'),
      light: store(CAUSTICS[0] * CAUSTICS[1] * 4, 'light'),
      floor: store(CAUSTICS[0] * CAUSTICS[1] * 16, 'floor light'),
      duck: store(DUCK_SLOTS * 16, 'duck'),
      duckSums: store(DUCK_SUMS * 4, 'duck sums'),
    };
    this.buffers = buffers;
    this.block = new UniformBlock(SIM_LAYOUT);
    const state = new Float32Array((this.count * PARTICLE_BYTES) / 4);
    for (let i = 0; i < this.count; i++) {
      for (let a = 0; a < 3; a++) state[i * 20 + a] = this.start[i * 3 + a] + PAD;
      state[i * 20 + 3] = 1;
    }
    buffers.particles.write(state);
    const turn = (DUCK_START.turnDegrees * Math.PI) / 360;
    const duckState = new Float32Array(DUCK_SLOTS * 4);
    duckState.set([...DUCK_START.at.map((v) => v + PAD), 0, 0, Math.sin(turn), 0, Math.cos(turn)]);
    buffers.duck.write(duckState);
    this.provided.set(this.field, buffers.field);
    this.provided.set(this.floor, buffers.floor);
    this.provided.set(this.duck, buffers.duck);
    for (const name of INSIDE) this.provided.set(this[name], buffers[name]);
    const group = (layout: BindGroupLayoutDesc, list: readonly GpuBuffer[], label: string) =>
      gpu.device.createBindGroup({ label, layout: gpu.bindGroupLayouts.get(layout), entries: list.map((buffer, binding) => ({ binding, resource: { buffer: buffer.gpu } })) });
    const { uniforms, particles, grid, counts, first, second, field, light, floor, duck, duckSums } = buffers;
    this.groups = {
      sim: group(SIM_GROUP, [uniforms, particles, grid, duck, duckSums], 'water sim'),
      field: group(FIELD_GROUP, [uniforms, particles, counts, first, second, field, duck], 'water field'),
      light: group(LIGHT_GROUP, [uniforms, field, light, floor, duck], 'water light'),
    };
  }

  /** 입자 상태 버퍼 (시험이 읽는다) */
  get particleBuffer(): GpuBuffer | null {
    return this.buffers?.particles ?? null;
  }

  /** 오리 상태 버퍼 (시험이 읽는다) */
  get duckState(): GpuBuffer | null {
    return this.buffers?.duck ?? null;
  }

  beforeScene(frame: FeatureFrame): void {
    const { gpu, buffers, groups } = this;
    if (!gpu || !buffers || !groups) return;
    const ready = {} as Record<Stage, GPUComputePipeline>;
    this.waiting = 0;
    for (const [stage, desc] of Object.entries(PIPELINES) as [Stage, ComputePipelineDesc][]) {
      const made = gpu.computePipelines.get(desc);
      if (made) ready[stage] = made;
      else this.waiting++;
    }
    if (this.waiting > 0) return;
    const steps = Math.floor(this.owed / STEP_TIME + 1e-6);
    this.owed = Math.max(0, this.owed - steps * STEP_TIME);
    const { duckWeight, ...input } = this.input;
    for (const [name, value] of Object.entries(input)) this.block.set(name, value);
    this.block.set('duckMass', duckMass(DUCK_BULK.volume, duckWeight));
    this.block.set('count', this.count);
    this.block.flush(buffers.uniforms);
    const pass = (name: string, work: (run: (stage: Stage, x: number, y?: number, z?: number) => void, use: (group: GPUBindGroup) => void) => void) =>
      frame.graph.addPass({
        name,
        setup: (builder) => builder.sideEffect(),
        execute: (context) => {
          const encoder = context.frame.beginComputePass(name);
          work(
            (stage, x, y = 1, z = 1) => {
              encoder.setPipeline(ready[stage]);
              encoder.dispatchWorkgroups(x, y, z);
            },
            (group) => encoder.setBindGroup(0, group),
          );
          encoder.end();
        },
      });
    const perParticle = Math.ceil(this.count / WORKGROUP);
    const perCell = Math.ceil(GRID_COUNT / WORKGROUP);
    const perField = Math.ceil(FIELD_COUNT / WORKGROUP);
    const box = DUCK_BOX / 4;
    if (steps > 0) {
      pass('water steps', (run, use) => {
        use(groups.sim);
        for (let i = 0; i < steps; i++) {
          run('clearGrid', perCell);
          run('scatterMass', perParticle);
          run('scatterStress', perParticle);
          run('moveGrid', perCell);
          run('pushDuck', box, box, box);
          run('solveDuck', 1);
          run('holdWater', box, box, box);
          run('floatDuck', 1);
          run('gather', perParticle);
        }
      });
    }
    pass('water surface', (run, use) => {
      use(groups.field);
      run('clearCounts', perField);
      run('splat', perParticle);
      run('blurX', perField);
      run('blurY', perField);
      run('blurZ', perField);
      run('pack', perField);
    });
    pass('water light', (run, use) => {
      use(groups.light);
      run('clearLight', Math.ceil((CAUSTICS[0] * CAUSTICS[1]) / WORKGROUP));
      run('castLight', Math.ceil((CAUSTICS[0] * PHOTONS_PER_TEXEL) / 8), Math.ceil((CAUSTICS[1] * PHOTONS_PER_TEXEL) / 8));
      run('settleLight', Math.ceil((CAUSTICS[0] * CAUSTICS[1]) / WORKGROUP));
    });
  }

  detach(): void {
    this.provided.delete(this.field);
    this.provided.delete(this.floor);
    this.provided.delete(this.duck);
    for (const name of INSIDE) this.provided.delete(this[name]);
    for (const buffer of Object.values(this.buffers ?? {})) (buffer as GpuBuffer).destroy();
    this.buffers = this.groups = this.gpu = null;
  }
}
