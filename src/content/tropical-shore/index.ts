import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import type { FrameView } from '../../runtime/frame';
import { PlayScreen, WALK_SCREEN_TEXT, type PlayScreenText } from '../../runtime/ui/playScreen';
import { FlyCamera } from '../../lib/camera/flyCamera';
import type { ShoreGpuScene } from './graphics/gpu/shoreGpuScene';
import { SoundSwitch } from './sound/soundSwitch';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ...WALK_SCREEN_TEXT,
  ready: ['유화 속 해변', '숲 너머로 멀리 파도가 부서지는 해변을 내려다봅니다. 젖은 모래 위로 한 사람이 천천히 오갑니다. M 키로 소리를 켜고 끕니다.', '시작하기'],
  paused: ['일시 정지', '버튼을 누르면 이어서 봅니다.', '계속하기'],
};

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: { scene: typeof import('./graphics/gpu/shoreGpuScene') } | null = null;

/** 숲 너머 해변과 바다를 높은 데서 내려다보며 파도가 밀려오고 한 사람이 거니는 씬 (docs/content/tropicalShore.md) */
export const tropicalShoreContent: ContentDefinition = {
  id: 'tropical-shore',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    if (!gpuGraphics) gpuGraphics = { scene: await import('./graphics/gpu/shoreGpuScene') };
  },
  create(ctx) {
    return new TropicalShoreContent(ctx);
  },
};

/** 고정 시점: 숲 위 높은 데서 바다 쪽을 내려다본다 (움직이지 않는다) */
export const startCamera = (): FlyCamera => {
  const camera = new FlyCamera([48, 62, 46], { speed: 8 });
  camera.pitch = -0.78;
  camera.yaw = 0.83;
  return camera;
};

/** 이번 프레임의 카메라와 배경 */
export function shoreView(camera: FlyCamera, alpha: number): FrameView {
  return {
    camera: camera.view(alpha, TUNED.environment.fovDegrees, 600),
    environment: { lightDirection: [0, 1, 0], lightColor: [1, 1, 1], skyColor: [0.1, 0.2, 0.35], groundColor: [0.1, 0.1, 0.1], background: [0.02, 0.06, 0.16] },
  };
}

class TropicalShoreContent implements ContentInstance {
  private readonly camera = startCamera();
  private readonly scene: ShoreGpuScene;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(private readonly ctx: RuntimeContext) {
    // 카메라는 고정이라 조작 안내는 비운다. 소리는 시작 단추로 켜고 M으로 끄고 켠다
    ctx.own(new SoundSwitch(ctx.session));
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT, []));
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('tropical-shore: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    this.scene = new gpuGraphics.scene.ShoreGpuScene(ctx.graphics.renderContext);
    this.debug = { camera: this.camera, scene: this.scene };
  }

  /** 파도와 걷는 사람은 프레임 시간으로 간다. 일시 정지하면 멈춘다 */
  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused') return;
    this.scene.advance(seconds);
  }

  render(alpha: number): FrameView {
    this.scene.sync();
    return shoreView(this.camera, alpha);
  }
}
