import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import type { FrameView } from '../../runtime/frame';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import { PlayScreen, WALK_SCREEN_TEXT, type PlayScreenText } from '../../runtime/ui/playScreen';
import { FlyCamera } from '../../lib/camera/flyCamera';
import type { PondGpuScene } from './graphics/gpu/pondGpuScene';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ...WALK_SCREEN_TEXT,
  ready: ['번지는 빗방울', '비 오는 날 얕은 물 위로 번지는 물결을 내려다봅니다. 움직이면 물에 비친 모습과 밑바닥이 같이 일렁입니다.', '시작하기'],
};

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: { scene: typeof import('./graphics/gpu/pondGpuScene') } | null = null;

/** 비 오는 날 얕은 못 (docs/content/ripplePond.md): 빗줄기 파티클이 물에 닿은 자리마다 물결이 퍼지고, 셰이더가 그 물결로 밑바닥 타일과 맞은편 풍경을 비춘다 */
export const ripplePondContent: ContentDefinition = {
  id: 'ripple-pond',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    if (!gpuGraphics) gpuGraphics = { scene: await import('./graphics/gpu/pondGpuScene') };
  },
  create(ctx) {
    return new RipplePondContent(ctx);
  },
};

/** 시작 자리: 못 위에서 비스듬히 내려다본다 (멀리는 비침, 가까이는 바닥) */
export const startCamera = (): FlyCamera => {
  const camera = new FlyCamera([0, 2.2, 1.2], { speed: 2.5 });
  camera.pitch = -0.8;
  return camera;
};

/** 이번 프레임의 카메라와 배경 */
export function pondView(camera: FlyCamera, alpha: number): FrameView {
  return {
    camera: camera.view(alpha, TUNED.environment.fovDegrees, 200),
    environment: { lightDirection: [0, 1, 0], lightColor: [1, 1, 1], skyColor: [0.8, 0.85, 0.85], groundColor: [0.1, 0.2, 0.1], background: [0.8, 0.86, 0.84] },
  };
}

class RipplePondContent implements ContentInstance {
  private readonly controls: WalkFlyControls;
  private readonly camera = startCamera();
  private readonly scene: PondGpuScene;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(private readonly ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT));
    this.controls = ctx.own(new WalkFlyControls(ctx));
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('ripple-pond: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    this.scene = new gpuGraphics.scene.PondGpuScene(ctx.graphics.renderContext);
    this.debug = { camera: this.camera, scene: this.scene };
  }

  beforeStep(): void {
    const { forward, strafe, rise, fast, lookX, lookY } = this.controls.read();
    this.camera.applyLook(lookX, lookY);
    this.camera.steer(forward, strafe, rise, fast);
  }

  /** 빗줄기와 물결은 프레임 시간으로 간다. 일시 정지하면 멈춘다 */
  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused') return;
    this.scene.advance(seconds);
  }

  fixedStep(dt: number): void {
    this.camera.fixedStep(dt);
  }

  render(alpha: number): FrameView {
    this.scene.sync();
    return pondView(this.camera, alpha);
  }
}
