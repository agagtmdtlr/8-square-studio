import { BufferUsage, MapMode, ShaderStage, UniformBlock, type BindGroupLayoutDesc, type GpuBuffer, type GpuContext } from '../../../../lib/gpu';
import type { FeatureFrame, RenderFeature } from '../../../../lib/render';
import { BufferRef } from '../../../../lib/scene';
import { CLOTH_SOLVER, layOutCloth, surfaceSide, type ClothShape } from '../../objects/cloth';
import type { ClothStep } from '../../objects/hand';
import { CLOTH_STEP_LAYOUT, CLOTH_TIES, CLOTH_TIES_LAYOUT, clothSimWgsl, GRID_GROUP, HASH_CELLS, HASH_GROUP, HASH_SLOTS } from './clothSim.wgsl';

const COMPUTE = ShaderStage.COMPUTE;
const STATE_GROUP: BindGroupLayoutDesc = [{ kind: 'uniform', visibility: COMPUTE }, ...Array.from({ length: 7 }, () => ({ kind: 'storage' as const, visibility: COMPUTE }))];
const TIES_GROUP: BindGroupLayoutDesc = [{ kind: 'uniform', visibility: COMPUTE }];
const ENTRIES = ['integrate', 'solve', 'hashClear', 'hashFill', 'separate', 'ground', 'remember', 'surface'] as const;
type Entry = (typeof ENTRIES)[number];

/** uniform 자리 사이의 간격 (WebGPU `minUniformBufferOffsetAlignment`의 기본값) */
const SLOT = 256;
/** 한 프레임에 푸는 걸음의 끝. 30fps까지는 제 빠르기고, 더 느리면 걸음을 버려 느려질지언정 밀리지 않는다 */
export const MAX_STEPS_PER_FRAME = 4;
/** 읽어 온 모양이 걸음마다 이보다 덜 움직이고 그런 읽기가 이만큼 이어지면 쉰다 */
const REST_MOVE = 2e-5;
const REST_READS = 6;

/**
 * 천의 GPU 시뮬레이션 (docs/content/holo.md "천"). render 층 기능으로 켠다. 메인 패스 앞의 컴퓨트 패스 하나가 밀린 걸음을 모두 풀고
 * 그릴 면을 쓴다. 상태는 GPU에만 있고, 그리는 쪽은 이름표 `surface`를 재질에 꽂는다.
 * 손이 누른 자리를 찾는 데 쓸 점 자리만 몇 프레임 늦게 `shape`로 읽어 온다. 손을 떼고 천이 멈추면 계산도 읽기도 쉰다.
 */
export class ClothSim implements RenderFeature {
  readonly name = 'holo-cloth';
  /** 그릴 면 (꼭짓점마다 자리와 법선 `vec4f` 둘) */
  readonly surface = new BufferRef('holo cloth surface');
  /** 밀린 걸음을 버리지 않고 여러 프레임에 나눠 푼다 (확인 도구가 정한 만큼 흘릴 때) */
  keepBacklog = false;
  private readonly code: string;
  private readonly queue: ClothStep[] = [];
  private gpu: GpuContext | null = null;
  private steps: GpuBuffer | null = null;
  private ties: GpuBuffer | null = null;
  private buffers: Record<'points' | 'previous' | 'lengths' | 'pushes' | 'hashCounts' | 'hashIds' | 'surface', GpuBuffer> | null = null;
  private stepGroups: GPUBindGroup[] = [];
  private tieGroups: GPUBindGroup[] = [];
  private waiting = false;
  private drawn = false;
  /** 읽는 중인 사본과, 지난 읽기 뒤로 푼 걸음 수 */
  private staging: GpuBuffer | null = null;
  private read: 'idle' | 'copied' | 'mapping' = 'idle';
  private stepsSinceRead = 0;
  private quietReads = 0;

  constructor(
    /** 이름표를 풀 곳 (`RenderContext.buffers`) */
    private readonly refs: Map<BufferRef, GpuBuffer>,
    readonly shape: ClothShape,
  ) {
    this.code = clothSimWgsl(shape.options);
  }

  /** 천이 멈춰 쉬는 중인가 */
  get resting(): boolean {
    return this.quietReads >= REST_READS;
  }

  /** 고정 걸음 하나를 맡긴다. 다음에 그릴 때 푼다 */
  advance(step: ClothStep): void {
    if (step.mode || step.flatten) this.quietReads = 0;
    else if (this.resting) return;
    this.queue.push(step);
  }

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    const { count, points } = this.shape;
    const side = surfaceSide(count);
    const storage = (bytes: number, label: string, extra = 0) => gpu.buffer(BufferUsage.STORAGE | extra, bytes, `holo cloth ${label}`);
    const b = (this.buffers = {
      points: storage(points * 16, 'points', BufferUsage.COPY_SRC),
      previous: storage(points * 16, 'previous'),
      lengths: storage(points * 16, 'lengths'),
      pushes: storage(points * 16, 'pushes'),
      hashCounts: storage(HASH_CELLS * 4, 'hash counts'),
      hashIds: storage(HASH_CELLS * HASH_SLOTS * 4, 'hash ids'),
      surface: storage(side * side * 32, 'surface', BufferUsage.COPY_SRC),
    });
    const start = layOutCloth(this.shape.options);
    b.points.write(start);
    b.previous.write(start);
    const spacing = this.shape.spacing;
    b.lengths.write(new Float32Array(points * 4).map((_, i) => (i % 4 < 2 ? 2 : 4) * spacing));
    this.refs.set(this.surface, b.surface);
    this.shape.pos.set(start);
    this.staging = gpu.buffer(BufferUsage.MAP_READ, points * 16, 'holo cloth read');

    this.steps = gpu.buffer(BufferUsage.UNIFORM, SLOT * MAX_STEPS_PER_FRAME, 'holo cloth steps');
    this.ties = gpu.buffer(BufferUsage.UNIFORM, SLOT * CLOTH_TIES.length, 'holo cloth ties');
    const tieData = new Float32Array((SLOT / 4) * CLOTH_TIES.length);
    const block = new UniformBlock(CLOTH_TIES_LAYOUT);
    CLOTH_TIES.forEach((t, i) => {
      for (const [name, value] of Object.entries({ start: t.from, end: t.to, axis: t.axis, run: t.run, color: t.color, stiffness: t.stiffness, memory: t.memory })) block.set(name, value);
      tieData.set(block.data, (i * SLOT) / 4);
    });
    this.ties.write(tieData);

    const slot = (buffer: GpuBuffer, index: number, size: number) => ({ buffer: buffer.gpu, offset: index * SLOT, size });
    const state = [b.points, b.previous, b.lengths, b.pushes, b.hashCounts, b.hashIds, b.surface];
    this.stepGroups = Array.from({ length: MAX_STEPS_PER_FRAME }, (_, i) =>
      gpu.device.createBindGroup({
        label: 'holo cloth state',
        layout: gpu.bindGroupLayouts.get(STATE_GROUP),
        entries: [{ binding: 0, resource: slot(this.steps!, i, CLOTH_STEP_LAYOUT.size) }, ...state.map((buffer, k) => ({ binding: k + 1, resource: { buffer: buffer.gpu } }))],
      }),
    );
    this.tieGroups = CLOTH_TIES.map((_, i) =>
      gpu.device.createBindGroup({ label: 'holo cloth ties', layout: gpu.bindGroupLayouts.get(TIES_GROUP), entries: [{ binding: 0, resource: slot(this.ties!, i, CLOTH_TIES_LAYOUT.size) }] }),
    );
    this.queue.length = 0;
    this.drawn = false;
    this.read = 'idle';
    this.stepsSinceRead = this.quietReads = 0;
  }

  beforeScene(frame: FeatureFrame): void {
    const { gpu, steps: stepBuffer, queue } = this;
    if (!gpu || !stepBuffer) return;
    const found = ENTRIES.map((entry) => gpu.computePipelines.get({ label: `holo cloth ${entry}`, code: this.code, entry, bindGroups: [STATE_GROUP, TIES_GROUP] }));
    this.waiting = found.includes(null);
    if (!this.keepBacklog && queue.length > MAX_STEPS_PER_FRAME) queue.splice(0, queue.length - MAX_STEPS_PER_FRAME);
    if (this.waiting) return;
    const pipelines = Object.fromEntries(ENTRIES.map((entry, i) => [entry, found[i]])) as Record<Entry, GPUComputePipeline>;
    const steps = queue.splice(0, MAX_STEPS_PER_FRAME);
    if (steps.length > 0 || !this.drawn) {
      this.drawn = true;
      this.writeSteps(stepBuffer, steps);
      frame.graph.addPass({
        name: 'holo cloth',
        setup: (builder) => builder.sideEffect(),
        execute: (context) => {
          const pass = context.frame.beginComputePass('cloth');
          this.encode(pass, pipelines, steps);
          pass.end();
        },
      });
      this.stepsSinceRead += steps.length;
    }
    this.stepRead(frame);
  }

  private writeSteps(buffer: GpuBuffer, steps: readonly ClothStep[]): void {
    if (steps.length === 0) return;
    const data = new Float32Array((SLOT / 4) * steps.length);
    const block = new UniformBlock(CLOTH_STEP_LAYOUT);
    steps.forEach((s, i) => {
      const mode = s.mode === 'crumple' ? 1 : s.mode === 'spread' ? 2 : 0;
      for (const [name, value] of Object.entries({ hand: s.hand, drag: s.move, drift: s.drift, mode, flatten: s.flatten ? 1 : 0, dt: s.dt, calm: s.calm })) block.set(name, value);
      data.set(block.data, (i * SLOT) / 4);
    });
    buffer.write(data);
  }

  private encode(pass: GPUComputePassEncoder, pipelines: Record<Entry, GPUComputePipeline>, steps: readonly ClothStep[]): void {
    const { count } = this.shape;
    const grid = Math.ceil(count / GRID_GROUP);
    const half = Math.ceil(count / 2 / GRID_GROUP);
    const overPoints = (entry: Entry) => {
      pass.setPipeline(pipelines[entry]);
      pass.dispatchWorkgroups(grid, grid);
    };
    pass.setBindGroup(1, this.tieGroups[0]);
    pass.setBindGroup(0, this.stepGroups[0]);
    steps.forEach((step, i) => {
      pass.setBindGroup(0, this.stepGroups[i]);
      overPoints('integrate');
      pass.setPipeline(pipelines.solve);
      const iterations = step.flatten ? CLOTH_SOLVER.flattenIterations : CLOTH_SOLVER.iterations;
      for (let k = 0; k < iterations; k++) {
        for (const ties of this.tieGroups) {
          pass.setBindGroup(1, ties);
          pass.dispatchWorkgroups(half, grid);
        }
      }
      if (!step.flatten) {
        pass.setPipeline(pipelines.hashClear);
        pass.dispatchWorkgroups(HASH_CELLS / HASH_GROUP);
        overPoints('hashFill');
        overPoints('separate');
      }
      overPoints('ground');
      overPoints('remember');
    });
    const side = Math.ceil(surfaceSide(count) / GRID_GROUP);
    pass.setPipeline(pipelines.surface);
    pass.dispatchWorkgroups(side, side);
  }

  /** 점 자리를 읽어 온다: 이번 프레임의 계산 뒤에 베끼고, 다음 프레임에 연다. 한 번에 하나만 돈다 */
  private stepRead(frame: FeatureFrame): void {
    const { staging, buffers } = this;
    if (!staging || !buffers) return;
    const bytes = this.shape.points * 16;
    if (this.read === 'idle' && this.stepsSinceRead > 0) {
      this.read = 'copied';
      const steps = this.stepsSinceRead;
      this.stepsSinceRead = 0;
      this.readSteps = steps;
      frame.graph.addPass({
        name: 'holo cloth read',
        setup: (builder) => builder.sideEffect(),
        execute: (context) => context.frame.encoder.copyBufferToBuffer(buffers.points.gpu, 0, staging.gpu, 0, bytes),
      });
    } else if (this.read === 'copied') {
      this.read = 'mapping';
      staging.gpu
        .mapAsync(MapMode.READ, 0, bytes)
        .then(() => {
          if (this.staging !== staging) return;
          const moved = this.shape.receive(new Float32Array(staging.gpu.getMappedRange(0, bytes)));
          staging.gpu.unmap();
          this.read = 'idle';
          this.quietReads = moved < REST_MOVE * this.readSteps ? this.quietReads + 1 : 0;
        })
        // 장치를 잃으면 열기가 실패한다. 다음 `attach`가 처음부터 다시 만든다
        .catch(() => {});
    }
  }

  private readSteps = 0;

  pending(): number {
    return this.waiting || (this.keepBacklog && (this.queue.length > 0 || this.read !== 'idle' || this.stepsSinceRead > 0)) ? 1 : 0;
  }

  /** 그릴 면의 버퍼 (GPU 확인 도구가 읽는다) */
  get surfaceBuffer(): GpuBuffer | null {
    return this.buffers?.surface ?? null;
  }

  detach(): void {
    for (const buffer of [this.steps, this.ties, this.staging, ...Object.values(this.buffers ?? {})]) buffer?.destroy();
    this.refs.delete(this.surface);
    this.gpu = this.steps = this.ties = this.staging = this.buffers = null;
    this.stepGroups = [];
    this.tieGroups = [];
  }
}
