import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import type { FrameView } from '../../runtime/frame';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import { PlayScreen, WALK_SCREEN_TEXT, type PlayScreenText } from '../../runtime/ui/playScreen';
import { FlyCamera } from '../../lib/camera/flyCamera';
import { START_EYE, START_PITCH, START_YAW } from './layout';
import type { WinterGpuScene } from './graphics/gpu/winterGpuScene';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ...WALK_SCREEN_TEXT,
  ready: ['겨울 유리 방', '눈 내리는 밤거리를 내다보는 유리 방입니다. 노트북 하는 사람과 화분 사이를 걸어 다니며 바깥을 둘러봅니다.', '시작하기'],
};

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: { scene: typeof import('./graphics/gpu/winterGpuScene') } | null = null;

/** 겨울 유리 방 (docs/content/winterWindow.md): 유리 두 면이 만나는 모서리 방 안에서 눈 내리는 밤거리를 본다 */
export const winterWindowContent: ContentDefinition = {
  id: 'winter-window',
  async preload() {
    if (!gpuGraphics) gpuGraphics = { scene: await import('./graphics/gpu/winterGpuScene') };
  },
  create(ctx) {
    return new WinterWindowContent(ctx);
  },
};

/** 시작 자리: 방 한가운데에서 모서리를 왼쪽 3분의 1에 두고 남자를 본다 */
export const startCamera = (): FlyCamera => {
  const camera = new FlyCamera([...START_EYE], { speed: 1.6 });
  camera.yaw = START_YAW;
  camera.pitch = START_PITCH;
  return camera;
};

/** 이번 프레임의 카메라와 배경 (배경은 거의 가려져 보이지 않는다) */
export function winterView(camera: FlyCamera, alpha: number): FrameView {
  return {
    camera: camera.view(alpha, TUNED.environment.fovDegrees, 200),
    environment: { lightDirection: [0.2, 0.9, -0.4], lightColor: [0.02, 0.03, 0.07], skyColor: [0.012, 0.02, 0.045], groundColor: [0.004, 0.004, 0.006], background: [0.02, 0.04, 0.1] },
  };
}

class WinterWindowContent implements ContentInstance {
  private readonly controls: WalkFlyControls;
  private readonly camera = startCamera();
  private readonly scene: WinterGpuScene;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(private readonly ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT));
    this.controls = ctx.own(new WalkFlyControls(ctx));
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('winter-window: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    this.scene = new gpuGraphics.scene.WinterGpuScene(ctx.graphics.renderContext);
    ctx.own({ dispose: () => this.scene.dispose() });
    this.debug = { camera: this.camera, scene: this.scene };
  }

  beforeStep(): void {
    const { forward, strafe, rise, fast, lookX, lookY } = this.controls.read();
    this.camera.applyLook(lookX, lookY);
    this.camera.steer(forward, strafe, rise, fast);
  }

  /** 눈송이는 프레임 시간으로 떨어진다. 일시 정지하면 멈춘다 */
  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused') return;
    this.scene.advance(seconds);
  }

  fixedStep(dt: number): void {
    this.camera.fixedStep(dt);
  }

  render(alpha: number): FrameView {
    this.scene.sync();
    return winterView(this.camera, alpha);
  }
}
