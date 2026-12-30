import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import type { FrameView } from '../../runtime/frame';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import { PlayScreen, WALK_SCREEN_TEXT, type PlayScreenText } from '../../runtime/ui/playScreen';
import { FlyCamera } from '../../lib/camera/flyCamera';
import type { ForestGpuScene } from './graphics/gpu/forestGpuScene';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ...WALK_SCREEN_TEXT,
  ready: ['우림 물가', '물 건너에 벽처럼 선 거대한 숲과, 풀밭 끝에 앉은 아주 작은 사람을 바라봅니다. 숲은 물 위에 그대로 거꾸로 비칩니다.', '시작하기'],
};

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: { scene: typeof import('./graphics/gpu/forestGpuScene') } | null = null;

/** 물 건너 거대한 우림과 작은 사람 (docs/content/rainforest.md) */
export const rainforestContent: ContentDefinition = {
  id: 'rainforest',
  async preload() {
    if (!gpuGraphics) gpuGraphics = { scene: await import('./graphics/gpu/forestGpuScene') };
  },
  create(ctx) {
    return new RainforestContent(ctx);
  },
};

/** 시작 자리: 물가 눈높이에서 숲을 마주 보되, 조금 올려다봐 수평선이 화면 아래쪽에 놓인다 */
export const startCamera = (): FlyCamera => {
  const camera = new FlyCamera([-4, 1.3, 0], { speed: 4 });
  camera.pitch = 0.2;
  return camera;
};

/** 이번 프레임의 카메라와 배경 */
export function forestView(camera: FlyCamera, alpha: number): FrameView {
  return {
    camera: camera.view(alpha, TUNED.environment.fovDegrees, 500),
    environment: { lightDirection: [0, 1, 0], lightColor: [1, 1, 1], skyColor: [0.7, 0.75, 0.8], groundColor: [0.1, 0.2, 0.1], background: [0.7, 0.75, 0.8] },
  };
}

class RainforestContent implements ContentInstance {
  private readonly controls: WalkFlyControls;
  private readonly camera = startCamera();
  private readonly scene: ForestGpuScene;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(private readonly ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT));
    this.controls = ctx.own(new WalkFlyControls(ctx));
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('rainforest: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    this.scene = new gpuGraphics.scene.ForestGpuScene(ctx.graphics.renderContext);
    this.debug = { camera: this.camera, scene: this.scene };
  }

  beforeStep(): void {
    const { forward, strafe, rise, fast, lookX, lookY } = this.controls.read();
    this.camera.applyLook(lookX, lookY);
    this.camera.steer(forward, strafe, rise, fast);
  }

  /** 물결은 프레임 시간으로 간다. 일시 정지하면 멈춘다 */
  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused') return;
    this.scene.advance(seconds);
  }

  fixedStep(dt: number): void {
    this.camera.fixedStep(dt);
  }

  render(alpha: number): FrameView {
    this.scene.sync();
    return forestView(this.camera, alpha);
  }
}
