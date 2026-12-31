import { BufferUsage, ShaderStage, UniformBlock, type BindGroupLayoutDesc, type ComputePipelineDesc, type GpuBuffer, type GpuContext } from '../gpu';
import type { Vec3 } from '../math/math';
import type { FeatureFrame, RenderFeature } from '../render';
import { BufferRef } from '../scene';
import { GI_LAYOUT, GI_STEP_WGSL, GI_WORKGROUP, PROBE_STRIDE } from './gi.wgsl';
import type { VoxelScene } from './voxelScene';

const GROUP: BindGroupLayoutDesc = [
  { kind: 'uniform', visibility: ShaderStage.COMPUTE },
  { kind: 'read-only-storage', visibility: ShaderStage.COMPUTE },
  { kind: 'read-only-storage', visibility: ShaderStage.COMPUTE },
  { kind: 'storage', visibility: ShaderStage.COMPUTE },
];
const PIPELINE: ComputePipelineDesc = { label: 'voxel gi', code: GI_STEP_WGSL, bindGroups: [GROUP] };

/** 빛이 그대로면 이만큼 모으고 쉰다 */
export const SETTLED_STEPS = 96;
/** 처음에는 한 프레임에 여러 번 모아, 화면이 열릴 때 이미 자리 잡은 빛을 보인다 */
const FIRST_STEPS = 32;
const STEPS_AT_FIRST = 4;
/** 빛이 바뀌는 동안 지난 값을 이만큼만 믿는다 (작을수록 빨리 따라가고 더 떨린다) */
const MEMORY_WHILE_CHANGING = 8;
/** 새로 잰 빛을 섞는 가장 작은 몫: 여러 번 튕긴 빛이 뒤늦게라도 들어온다 */
const LEAST_BLEND = 0.03;

/** 장면을 비추는 빛 (공용 PBR의 해·하늘 빛과 같은 단위) */
export interface GiLighting {
  readonly sunDirection: Vec3;
  readonly sun: Vec3;
  readonly sky: Vec3;
  /** 빛이 되비칠 때만 면 색에 곱하는 값 (기본 1). 그림이 실제보다 어두운 모델에서 실내로 드는 빛을 살린다 */
  readonly lift?: number;
  /** 천에 닿은 빛 가운데 지나가는 몫 (기본 0) */
  readonly through?: number;
}

export interface VoxelGiOptions {
  /** 프로브 간격 (월드) */
  readonly spacing: number;
  /** 프로브 하나가 한 번에 쏘는 광선 수 */
  readonly rays: number;
}

/**
 * 실시간 간접광 (docs/lib/gi.md): 장면을 복셀로 나누고, 고르게 놓은 프로브가 컴퓨트에서 광선을 쏘아 면에서 튕긴 빛을 모은다.
 * 여러 번 튕긴 빛은 지난번 프로브 값을 되먹여 얻는다. 빛이 바뀔 때만 돌고, 자리 잡으면 쉰다.
 * 재질은 `probes`를 버퍼 자리에 꽂고 `GI_LOOKUP_WGSL`의 `giLight`로 읽는다.
 */
export class VoxelGi implements RenderFeature {
  readonly name = 'voxel-gi';
  readonly probes = new BufferRef('gi probes');
  /** 프로브 격자: 모서리, 칸 수 */
  probeMin: Vec3 = [0, 0, 0];
  probeSize: Vec3 = [1, 1, 1];
  /** 지금 빛으로 모은 횟수 */
  steps = 0;
  private total = 0;
  private voxels: VoxelScene | null = null;
  private lighting: GiLighting | null = null;
  private gpu: GpuContext | null = null;
  private uniforms: GpuBuffer[] = [];
  private voxelBuffer: GpuBuffer | null = null;
  private current: GpuBuffer | null = null;
  private next: GpuBuffer | null = null;
  private groups: GPUBindGroup[] = [];
  private waiting = false;

  constructor(
    private readonly buffers: Map<BufferRef, GpuBuffer>,
    private readonly options: VoxelGiOptions,
  ) {}

  get spacing(): number {
    return this.options.spacing;
  }

  /** 프로브가 놓이고 빛을 한 번이라도 모았나 (그 전에는 재질이 옛 둘레 빛을 쓴다) */
  get ready(): boolean {
    return this.total > 0;
  }

  setScene(voxels: VoxelScene): void {
    this.voxels = voxels;
    const { spacing } = this.options;
    this.probeMin = voxels.min;
    this.probeSize = voxels.size.map((n) => Math.max(1, Math.ceil((n * voxels.cell) / spacing))) as [number, number, number];
    this.steps = this.total = 0;
    this.upload();
  }

  /** 이번 프레임의 빛. 달라졌으면 다시 모은다 */
  setLighting(lighting: GiLighting): void {
    const old = this.lighting;
    const same = old && old.lift === lighting.lift && old.through === lighting.through && (['sunDirection', 'sun', 'sky'] as const).every((key) => old[key].every((v, i) => Math.abs(v - lighting[key][i]) < 1e-4));
    if (same) return;
    this.lighting = lighting;
    this.steps = Math.min(this.steps, MEMORY_WHILE_CHANGING);
  }

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    this.steps = this.total = 0;
    // 컴파일이 길다: 장면(복셀)이 오기 전에 미리 맡긴다
    void gpu.computePipelines.ready(PIPELINE);
    this.upload();
  }

  private upload(): void {
    const { gpu, voxels } = this;
    if (!gpu || !voxels) return;
    this.release();
    this.uniforms = Array.from({ length: STEPS_AT_FIRST }, (_, i) => gpu.buffer(BufferUsage.UNIFORM, GI_LAYOUT.size, `gi step ${i}`));
    this.voxelBuffer = gpu.buffer(BufferUsage.STORAGE, voxels.data.byteLength, 'gi voxels');
    this.voxelBuffer.write(voxels.data);
    const bytes = this.probeSize[0] * this.probeSize[1] * this.probeSize[2] * PROBE_STRIDE * 16;
    this.current = gpu.buffer(BufferUsage.STORAGE | BufferUsage.COPY_DST | BufferUsage.COPY_SRC, bytes, 'gi probes');
    this.next = gpu.buffer(BufferUsage.STORAGE | BufferUsage.COPY_SRC, bytes, 'gi probes next');
    this.buffers.set(this.probes, this.current);
    const layout = gpu.bindGroupLayouts.get(GROUP);
    const [voxelBuffer, current, next] = [this.voxelBuffer, this.current, this.next];
    this.groups = this.uniforms.map((uniform) =>
      gpu.device.createBindGroup({ label: 'voxel gi', layout, entries: [uniform, voxelBuffer, current, next].map((buffer, binding) => ({ binding, resource: { buffer: buffer.gpu } })) }),
    );
  }

  beforeScene(frame: FeatureFrame): void {
    this.waiting = false;
    const { gpu, voxels, lighting, current, next } = this;
    if (!gpu || !voxels || !lighting || !current || !next || this.steps >= SETTLED_STEPS) return;
    const pipeline = gpu.computePipelines.get(PIPELINE);
    this.waiting = pipeline === null || this.total < FIRST_STEPS;
    if (!pipeline) return;
    const { spacing, rays } = this.options;
    const count = this.total < FIRST_STEPS ? STEPS_AT_FIRST : 1;
    for (let i = 0; i < count; i++) {
      const values = {
        voxelMin: voxels.min,
        cell: voxels.cell,
        voxelSize: voxels.size,
        rays,
        probeMin: this.probeMin,
        spacing,
        probeSize: this.probeSize,
        blend: Math.max(LEAST_BLEND, 1 / (this.steps + 1)),
        sunDirection: lighting.sunDirection,
        step: this.total,
        sunLight: lighting.sun,
        skyLight: lighting.sky,
        lift: lighting.lift ?? 1,
        through: lighting.through ?? 0,
      };
      const block = new UniformBlock(GI_LAYOUT);
      for (const [name, value] of Object.entries(values)) block.set(name, value);
      block.flush(this.uniforms[i]);
      this.steps++;
      this.total++;
    }
    const groups = this.groups;
    const workgroups = Math.ceil((this.probeSize[0] * this.probeSize[1] * this.probeSize[2]) / GI_WORKGROUP);
    frame.graph.addPass({
      name: 'voxel gi',
      setup: (builder) => builder.sideEffect(),
      execute: (context) => {
        for (let i = 0; i < count; i++) {
          const pass = context.frame.beginComputePass('voxel gi');
          pass.setPipeline(pipeline);
          pass.setBindGroup(0, groups[i]);
          pass.dispatchWorkgroups(workgroups);
          pass.end();
          context.frame.encoder.copyBufferToBuffer(next.gpu, 0, current.gpu, 0, current.size);
        }
      },
    });
  }

  pending(): number {
    return this.waiting ? 1 : 0;
  }

  detach(): void {
    this.release();
    this.gpu = null;
  }

  private release(): void {
    for (const buffer of [...this.uniforms, this.voxelBuffer, this.current, this.next]) buffer?.destroy();
    this.buffers.delete(this.probes);
    this.uniforms = [];
    this.groups = [];
    this.voxelBuffer = this.current = this.next = null;
  }
}
