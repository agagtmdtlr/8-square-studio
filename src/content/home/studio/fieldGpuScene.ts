import { roundedBoxGeometry } from '../../../lib/geometry';
import type { Vec3 } from '../../../lib/math/math';
import { ShadowFeature, type RenderContext } from '../../../lib/render';
import { InstanceSet, Material, Scene } from '../../../lib/scene';
import { createBloomGpu } from '../../../lib/shading/post/gpu';
import type { BloomValues } from '../../../lib/shading/post/passes/bloom/params';
import { installShading } from '../../../lib/shading/wgsl';
import type { CameraView, Environment, FrameView } from '../../../runtime/frame';
import { BLOCK_MATERIAL } from './blockMaterial';
import { addTitle, titleCalm, titleShape, TITLE_LEVEL, type Title, type TitleShape } from './titleScene';
import { TUNED } from './tuning';
import { BLOCK, cellNoise, crest, viewTest, visibleRange, type BlockField } from './field';

export type Tone = 'dark' | 'light';

interface Look {
  readonly environment: Environment;
  /** 이보다 밝은 곳이 번진다 */
  readonly threshold: number;
}

const SUN: Vec3 = [-0.62, 0.62, 0.1];

/** 밝기마다의 하늘·해 (선형, `background`만 화면 값 sRGB). 블록 색과 틈 빛은 튜닝(`tuning.ts`)에 있다 */
const LOOKS: Readonly<Record<Tone, Look>> = {
  dark: {
    environment: { lightDirection: SUN, lightColor: [0.85, 0.9, 1.05], skyColor: [0.3, 0.33, 0.42], groundColor: [0.05, 0.05, 0.06], background: [0.1, 0.1, 0.11] },
    threshold: 0.5,
  },
  light: {
    environment: { lightDirection: SUN, lightColor: [0.62, 0.6, 0.57], skyColor: [0.5, 0.5, 0.52], groundColor: [0.12, 0.1, 0.08], background: [0.9, 0.87, 0.8] },
    threshold: 0.9,
  },
};

/** 블록의 길이: 가장 낮은 이웃 옆에서도 밑면이 보이지 않는다 */
const DEPTH = 4;

/** 끝없는 블록 밭을 인스턴스 묶음 하나로 그린다. 보이는 칸만 넣는다 */
export class FieldGpuScene {
  readonly scene = new Scene('studio-field');
  private readonly blocks: InstanceSet;
  private readonly look: Look;
  private readonly bloom: { -readonly [K in keyof BloomValues]: BloomValues[K] };

  private readonly title: Title;
  private shape: TitleShape | null = null;
  private range = '';
  private tops = new Float32Array(0);
  private calm = new Float32Array(0);

  constructor(render: RenderContext, private readonly tone: Tone) {
    installShading(render);
    render.materials.register(BLOCK_MATERIAL);
    const look = (this.look = LOOKS[tone]);
    this.bloom = { enabled: true, intensity: TUNED[tone].bloom, tint: [1, 1, 1], threshold: look.threshold, knee: 0.25, levels: 6, radius: 1 };
    const shape = roundedBoxGeometry({ width: BLOCK, height: DEPTH, depth: BLOCK, segments: 1, radius: 0.018 }).translate(0, -DEPTH / 2, 0);
    shape.label = 'studio block';
    const material = new Material(BLOCK_MATERIAL.name, {}, 'studio block');
    this.blocks = new InstanceSet(shape, material, ['instanceMatrix', 'instanceData', 'instanceTag'], 1024, 'blocks');
    this.blocks.castShadow = true;
    this.blocks.receiveShadow = true;
    this.scene.add(this.blocks);
    this.title = addTitle(render, this.scene);
    render.enable(new ShadowFeature({ area: { center: [0, 0, 0], radius: 26 } }));
    render.setScreenPasses([createBloomGpu(this.bloom)]);
    render.addScene(this.scene);
  }

  /** 첫 화면이 보이지 않는 동안(스크롤, 콘텐츠 틀에 덮임) 그리지 않는다 */
  rest(on: boolean): void {
    this.blocks.visible = !on;
    for (const set of this.title.sets) set.visible = !on;
    this.bloom.enabled = !on;
  }

  /** 보이는 블록의 자리와 이웃 높이를 쓴다 */
  sync(field: BlockField, camera: CameraView, aspect: number): void {
    const { base, glow, strength, reach, bloom } = TUNED[this.tone];
    this.blocks.material.set('base', base).set('glow', glow).set('strength', strength).set('reach', reach);
    this.bloom.intensity = bloom;
    const { i0, i1, j0, j1 } = field.cells(visibleRange(camera, aspect));
    const shape = titleShape(aspect);
    if (shape !== this.shape) {
      this.title.place((this.shape = shape));
      this.range = '';
    }
    const tops = this.settle(shape, field, i0, i1, j0, j1);
    const across = j1 - j0 + 3;
    const seen = viewTest(camera, aspect);
    const blocks = this.blocks.setCount((i1 - i0 + 1) * (j1 - j0 + 1));
    const { data, stride } = blocks;
    const matrix = blocks.offsetOf('instanceMatrix');
    const around = blocks.offsetOf('instanceData');
    const tag = blocks.offsetOf('instanceTag');
    let count = 0;
    for (let i = i0; i <= i1; i++) {
      for (let j = j0; j <= j1; j++) {
        if (!seen(i, j)) continue;
        const at = count++ * stride;
        const k = (i - i0 + 1) * across + (j - j0 + 1);
        const top = tops[k];
        data.fill(0, at + matrix, at + matrix + 16);
        data[at + matrix] = data[at + matrix + 5] = data[at + matrix + 10] = data[at + matrix + 15] = 1;
        data[at + matrix + 12] = i;
        data[at + matrix + 13] = top;
        data[at + matrix + 14] = j;
        data[at + around] = tops[k + across];
        data[at + around + 1] = tops[k - across];
        data[at + around + 2] = tops[k + 1];
        data[at + around + 3] = tops[k - 1];
        data[at + tag] = top;
        // 틈 빛도 물결과 다른 박자로 밭을 훑는다
        data[at + tag + 1] = 0.75 * (0.12 + 1.05 * crest(i * 0.17 - j * 0.23 + field.time * 0.5) + 0.12 * cellNoise(i, j, 4));
      }
    }
    blocks.setCount(count);
    blocks.markChanged();
  }

  /** 칸의 윗면 높이 (둘레 한 칸 더). 글자 둘레는 받침 높이로 고르게 한다 */
  private settle(shape: TitleShape, field: BlockField, i0: number, i1: number, j0: number, j1: number): Float32Array {
    const across = j1 - j0 + 3;
    const size = (i1 - i0 + 3) * across;
    const range = `${i0},${i1},${j0},${j1}`;
    if (range !== this.range) {
      this.range = range;
      this.tops = new Float32Array(size);
      this.calm = new Float32Array(size);
      for (let k = 0; k < size; k++) this.calm[k] = titleCalm(shape, i0 - 1 + Math.floor(k / across), j0 - 1 + (k % across));
    }
    for (let k = 0, i = i0 - 1; i <= i1 + 1; i++)
      for (let j = j0 - 1; j <= j1 + 1; j++, k++) {
        const h = field.height(i, j);
        this.tops[k] = h + (TITLE_LEVEL - 0.02 - h) * this.calm[k];
      }
    return this.tops;
  }

  view(camera: CameraView): FrameView {
    return { camera, environment: this.look.environment };
  }
}

export { titleCamera } from './titleScene';
