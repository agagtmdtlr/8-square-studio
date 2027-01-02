import { BufferUsage, DEPTH_FORMAT, TextureUsage, UniformBlock, UniformLayout, VertexLayout, type BindGroupLayoutDesc, type GpuBuffer, type GpuContext, type GpuTexture, type PipelineDesc } from '../../../../lib/gpu';
import type { FeatureFrame, FeaturePrepare, RenderFeature } from '../../../../lib/render';
import { TextureRef } from '../../../../lib/scene';
import { KEY } from '../../objects/layout';
import { BED_DEPTH } from '../../objects/pondBed';
import { waterPlants } from '../../objects/waterPlants';

const LAYOUT = new UniformLayout('Under', [
  { name: 'viewProjection', type: 'mat4x4f' },
  { name: 'eye', type: 'vec3f' },
  { name: 'clock', type: 'f32' },
  { name: 'moss', type: 'vec3f' },
  /** 지은 깊이에 견준 물 깊이 */
  { name: 'deep', type: 'f32' },
  { name: 'sky', type: 'f32' },
  { name: 'sun', type: 'f32' },
]);
const GROUP: BindGroupLayoutDesc = [{ kind: 'uniform' }];
/** 선형으로 섞고 풀면서 어두운 데를 아끼는 8비트 형식 */
const FORMAT: GPUTextureFormat = 'rgba8unorm-srgb';
const SAMPLES = 4;
/** 그림의 긴 변 (px). 물결에 흔들려 이보다 촘촘해도 티가 나지 않는다 */
const MOST = 2048;

/**
 * 꼭짓점마다 잔잔한 물낯의 어디를 지나 눈에 드는지 풀어 (스넬의 법칙) 그 자리의 화면에 그린다.
 * 그래서 그림은 물결이 없을 때 꺾여 보이는 모습 그대로이고, 물 재질은 물결이 민 만큼만 비켜 읽는다 (`rwPlants`).
 */
const WGSL = /* wgsl */ `${LAYOUT.wgsl}
@group(0) @binding(0) var<uniform> under: Under;

struct Out {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) color: vec4f,
  @location(3) uv: vec2f,
}

fn hash(p: vec3f) -> f32 {
  let q = fract(p * 0.1031);
  let r = q + dot(q, q.zyx + 31.32);
  return fract((r.x + r.y) * r.z);
}
fn noise(p: vec3f) -> f32 {
  let i = floor(p);
  let f = fract(p);
  let u = f * f * (3.0 - 2.0 * f);
  return mix(
    mix(mix(hash(i), hash(i + vec3f(1.0, 0.0, 0.0)), u.x), mix(hash(i + vec3f(0.0, 1.0, 0.0)), hash(i + vec3f(1.0, 1.0, 0.0)), u.x), u.y),
    mix(mix(hash(i + vec3f(0.0, 0.0, 1.0)), hash(i + vec3f(1.0, 0.0, 1.0)), u.x), mix(hash(i + vec3f(0.0, 1.0, 1.0)), hash(i + vec3f(1.0)), u.x), u.y), u.z);
}

@vertex
fn vs(@location(0) position: vec3f, @location(1) normal: vec3f, @location(4) color: vec4f, @location(2) uv: vec2f) -> Out {
  var p = position * vec3f(1.0, under.deep, 1.0);
  // 못을 도는 물에 느리게 눕고, 끝일수록 크게 흔들린다
  let bend = color.a * color.a;
  let phase = dot(p.xz, vec2f(2.3, 1.7));
  let t = under.clock;
  p += vec3f(sin(t * 0.7 + phase) + 0.4 * sin(t * 1.9 + phase * 2.7), 0.0, cos(t * 0.6 + phase * 1.3) + 0.4 * sin(t * 1.6 + phase * 3.1)) * 0.011 * bend;
  let real = vec3f(p.x, select(position.y, p.y, p.y < 0.0), p.z);
  p.y = min(p.y, -0.006);
  // 눈에서 물낯의 한 점까지, 거기서 p까지의 꺾임이 스넬의 법칙에 맞는 점을 찾는다
  let flat = p.xz - under.eye.xz;
  let far = max(length(flat), 1e-4);
  let h = under.eye.y;
  let d = -p.y;
  var low = 0.0;
  var high = far;
  var s = far * h / (h + d * 0.75);
  for (var i = 0; i < 7; i++) {
    let a = s / sqrt(s * s + h * h);
    let b = (far - s) / sqrt((far - s) * (far - s) + d * d);
    let miss = a - 1.333 * b;
    if (miss > 0.0) { high = s; } else { low = s; }
    let slope = h * h / pow(s * s + h * h, 1.5) + 1.333 * d * d / pow((far - s) * (far - s) + d * d, 1.5);
    let next = s - miss / slope;
    s = select((low + high) * 0.5, next, next > low && next < high);
  }
  let seen = under.eye.xz + flat * (s / far);
  var out: Out;
  out.clip = under.viewProjection * vec4f(seen.x, 0.0, seen.y, 1.0);
  // 앞뒤는 눈에서의 실제 거리로 가린다
  out.clip.z = clamp(length(p - under.eye) / 40.0, 0.0, 1.0) * out.clip.w;
  out.world = real;
  out.normal = normal;
  out.color = color;
  out.uv = uv;
  return out;
}

const KEY = vec3f(${KEY.map((v) => v.toFixed(3)).join(', ')});

@fragment
fn fs(input: Out) -> @location(0) vec4f {
  let p = input.world;
  // 물 위로 나온 몫은 marshMaterial.ts가 그린다
  if (p.y > -0.001) { discard; }
  let kind = floor(input.uv.y * 0.5);
  let along = input.uv.y - kind * 2.0;
  let down = normalize(p - vec3f(under.eye.x, under.eye.y * 1.6, under.eye.z));
  var n = normalize(input.normal);
  var base = input.color.rgb;
  var glow = 0.0;
  // 밑동은 서로 가려 어둡다
  var open = mix(0.3, 1.0, smoothstep(-0.15, 0.6, input.color.a));
  if (kind > 0.5 && kind < 1.5) {
    // 물때와 이끼가 앉은 돌
    let grain = 0.5 * noise(p * 46.0) + 0.3 * noise(p * 110.0) + 0.2 * noise(p * 240.0);
    let blotch = 0.6 * noise(p * 9.0) + 0.4 * noise(p * 23.0);
    let bump = vec3f(noise(p * 60.0 + 3.0), noise(p * 60.0 + 17.0), noise(p * 60.0 + 41.0)) - 0.5;
    n = normalize(n + bump * 0.5);
    base *= mix(vec3f(0.06, 0.06, 0.055), vec3f(0.17, 0.165, 0.145), grain) * (0.7 + 0.6 * blotch);
    let green = smoothstep(0.42, 0.62, blotch + 0.34 * n.y - 0.12 + 0.2 * (grain - 0.5));
    base = mix(base, under.moss * (0.3 + 0.9 * grain), green * 0.9);
    open = 0.45 + 0.55 * clamp(0.5 + 0.5 * n.y, 0.0, 1.0);
  } else {
    n = select(n, -n, dot(n, down) > 0.0);
    if (kind < 0.5) {
      // 가운데 잎맥과 세로결, 물때로 얼룩진 살
      let rib = 1.0 - smoothstep(0.0, 0.14, abs(input.uv.x));
      let veins = 0.5 + 0.5 * sin(abs(input.uv.x) * 17.0 - along * 46.0);
      base *= (0.86 + 0.2 * veins) * (0.72 + 0.55 * noise(p * 70.0)) * (1.0 + 0.35 * rib);
    }
    glow = 0.45;
  }
  let sky = mix(vec3f(0.19, 0.24, 0.24), vec3f(0.96, 1.12, 1.2), 0.5 + 0.5 * n.y);
  let through = mix(vec3f(0.19, 0.24, 0.24), vec3f(0.96, 1.12, 1.2), 0.5 - 0.5 * n.y);
  let sun = vec3f(0.84, 0.95, 1.0) * under.sun * max(dot(n, KEY), 0.0) * 2.0;
  // 물은 지나온 길이만큼 붉은 빛부터 삼킨다
  let water = exp(p.y * (1.0 + 1.0 / max(-down.y, 0.4)) * vec3f(0.85, 0.45, 0.6));
  let color = base * (sky + sun + through * glow) * open * water * under.sky * 1.95;
  return vec4f(color, 1.0);
}
`;
const PIPELINE: PipelineDesc = {
  label: 'pond underwater',
  code: WGSL,
  vertexLayout: new VertexLayout([
    { attributes: [{ semantic: 'position', format: 'float32x3' }] },
    { attributes: [{ semantic: 'normal', format: 'float32x3' }] },
    { attributes: [{ semantic: 'color', format: 'float32x4' }] },
    { attributes: [{ semantic: 'uv', format: 'float32x2' }] },
  ]),
  bindGroups: [GROUP],
  targets: [{ format: FORMAT }],
  depth: { format: DEPTH_FORMAT, write: true, compare: 'less' },
  cull: 'none',
  samples: SAMPLES,
};

/** 물속의 돌과 수초를 제 그림에 따로 그리는 기능 (docs/content/ripplePond.md "수초"). 물 재질이 그 그림을 물결만큼 밀어 읽는다 */
export class Underwater implements RenderFeature {
  readonly name = 'pond-underwater';
  /** 물속을 그린 그림 (A는 덮은 몫, 색에 이미 곱해져 있다) */
  readonly picture = new TextureRef('pond underwater');
  clock = 0;
  depth = BED_DEPTH;
  /** 수초의 양 0~1 (0이면 돌만 남는다) */
  plants = 1;
  moss: readonly number[] = [0.06, 0.25, 0.055];
  sky = 1;
  sun = 0.35;
  private gpu: GpuContext | null = null;
  private uniforms: GpuBuffer | null = null;
  private vertices: GpuBuffer[] = [];
  private index: GpuBuffer | null = null;
  private group: GPUBindGroup | null = null;
  private target: GpuTexture | null = null;
  private block = new UniformBlock(LAYOUT);
  private waiting = 0;

  constructor(private readonly textures: Map<TextureRef, GpuTexture>) {}

  attach(gpu: GpuContext): void {
    this.gpu = gpu;
    const { geometry } = waterPlants();
    this.uniforms = gpu.buffer(BufferUsage.UNIFORM, LAYOUT.size, 'pond underwater uniforms');
    this.vertices = (['position', 'normal', 'color', 'uv'] as const).map((name) => gpu.bufferWithData(BufferUsage.VERTEX, geometry.attribute(name).array as Float32Array<ArrayBuffer>, `water plants ${name}`));
    this.index = gpu.bufferWithData(BufferUsage.INDEX, geometry.index as Uint32Array<ArrayBuffer>, 'water plants index');
    this.target = gpu.texture({ width: 1, height: 1, format: FORMAT, usage: TextureUsage.TEXTURE_BINDING | TextureUsage.RENDER_ATTACHMENT, label: 'pond underwater' });
    this.textures.set(this.picture, this.target);
    this.block = new UniformBlock(LAYOUT);
    this.group = null;
  }

  /** 그림의 크기를 화면에 맞춘다. 재질 묶음이 그림을 꽂기 전이라야 한다 */
  prepare({ gpu }: FeaturePrepare): void {
    const { width, height } = gpu.canvas;
    const scale = Math.min(1, MOST / Math.max(width, height));
    this.target?.resize(Math.max(1, Math.round(width * scale)), Math.max(1, Math.round(height * scale)));
  }

  beforeScene(frame: FeatureFrame): void {
    const { gpu, uniforms, index, target, vertices } = this;
    this.waiting = 0;
    if (!gpu || !uniforms || !index || !target) return;
    const pipeline = gpu.pipelines.get(PIPELINE);
    if (!pipeline) {
      this.waiting = 1;
      return;
    }
    const { camera } = frame;
    this.block.set('viewProjection', camera.viewProjection.toArray());
    this.block.set('eye', [...camera.position]);
    this.block.set('clock', this.clock);
    this.block.set('moss', [...this.moss]);
    this.block.set('deep', this.depth / BED_DEPTH);
    this.block.set('sky', this.sky);
    this.block.set('sun', this.sun);
    this.block.flush(uniforms);
    this.group ??= gpu.device.createBindGroup({ label: 'pond underwater', layout: gpu.bindGroupLayouts.get(GROUP), entries: [{ binding: 0, resource: { buffer: uniforms.gpu } }] });
    const group = this.group;
    const { rocks, stems, geometry } = waterPlants();
    const fixed = this.plants > 0 ? rocks + stems : rocks;
    const count = fixed + Math.floor((((geometry.index as Uint32Array).length - rocks - stems) * Math.min(1, Math.max(0, this.plants))) / 3) * 3;
    const handle = frame.graph.importTexture(target, 'pond underwater');
    frame.scenePass.read(handle);
    const size = { width: target.width, height: target.height };
    let color: ReturnType<typeof frame.graph.importTexture>;
    let depth: typeof color;
    frame.graph.addPass({
      name: 'pond underwater',
      setup(builder) {
        color = builder.create({ label: 'pond underwater msaa', format: FORMAT, size, samples: SAMPLES });
        depth = builder.create({ label: 'pond underwater depth', format: DEPTH_FORMAT, size, samples: SAMPLES });
        builder.write(handle);
      },
      execute(context) {
        const pass = context.frame.beginRenderPass({
          label: 'pond underwater',
          colorAttachments: [{ view: context.view(color), resolveTarget: target.view, clearValue: { r: 0, g: 0, b: 0, a: 0 }, loadOp: 'clear', storeOp: 'discard' }],
          depthStencilAttachment: { view: context.view(depth), depthClearValue: 1, depthLoadOp: 'clear', depthStoreOp: 'discard' },
        });
        pass.setPipeline(pipeline);
        pass.setBindGroup(0, group);
        vertices.forEach((buffer, slot) => pass.setVertexBuffer(slot, buffer.gpu));
        pass.setIndexBuffer(index.gpu, 'uint32');
        pass.drawIndexed(count);
        pass.end();
      },
    });
  }

  pending(): number {
    return this.waiting;
  }

  detach(): void {
    this.textures.delete(this.picture);
    for (const buffer of [...this.vertices, this.index, this.uniforms]) buffer?.destroy();
    this.target?.destroy();
    this.vertices = [];
    this.index = this.uniforms = null;
    this.target = null;
    this.group = null;
    this.gpu = null;
  }
}
