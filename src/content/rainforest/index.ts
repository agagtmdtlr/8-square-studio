import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import type { FrameView } from '../../runtime/frame';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import { PlayScreen, WALK_SCREEN_TEXT, type PlayScreenText } from '../../runtime/ui/playScreen';
import { FlyCamera } from '../../lib/camera/flyCamera';
import type { ForestGpuScene } from './graphics/gpu/forestGpuScene';
import { runInWorker } from '../../lib/worker';
import { buildForest, type ForestData } from './objects/plants';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ...WALK_SCREEN_TEXT,
  ready: ['우림 앞의 한 사람', '물 건너에 벽처럼 선 거대한 우림과, 풀밭 끝에 앉은 아주 작은 사람을 바라봅니다. 정해진 자리에서 조금만 움직이고, 휠로 다가가 줄기와 잎을 살펴보세요. 숲은 물 위에 그대로 거꾸로 비칩니다.', '시작하기'],
};

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: { scene: typeof import('./graphics/gpu/forestGpuScene') } | null = null;

/** 숲 배치. 셈이 길어 워커가 그림 코드·장치를 받는 동안 만든다. 한 번 만들면 다시 쓴다 */
let forestData: Promise<ForestData> | null = null;
const loadForest = (): Promise<ForestData> =>
  (forestData ??= runInWorker(() => new Worker(new URL('./objects/forestWorker.ts', import.meta.url), { type: 'module' }), buildForest));

/** 물 건너 거대한 우림과 작은 사람 (docs/content/rainforest.md) */
export const rainforestContent: ContentDefinition = {
  id: 'rainforest',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    void loadForest();
    if (!gpuGraphics) gpuGraphics = { scene: await import('./graphics/gpu/forestGpuScene') };
  },
  create(ctx) {
    return new RainforestContent(ctx);
  },
};

/** 시작 자리: 물가 눈높이에서 숲을 마주 보되, 조금 올려다봐 수평선이 화면 아래쪽에 놓인다 */
export const startCamera = (): FlyCamera => {
  const camera = new FlyCamera([-4, 1.5, 10], { speed: 2.2 });
  camera.pitch = 0.2;
  return camera;
};

/** 둘러볼 수 있는 범위: 정해진 구도에서 조금만 움직이고 돌아본다 */
export const LIMITS = { x: [-12, 5], y: [0.9, 3.4], z: [6, 14], yaw: [-0.15, 0.45], pitch: [-0.15, 0.55] } as const;

/** 카메라를 범위 안으로 되돌린다 */
export function clampCamera(camera: FlyCamera): void {
  const c = (v: number, [lo, hi]: readonly [number, number]) => Math.min(hi, Math.max(lo, v));
  camera.yaw = c(camera.yaw, LIMITS.yaw);
  camera.pitch = c(camera.pitch, LIMITS.pitch);
  camera.position = [c(camera.position[0], LIMITS.x), c(camera.position[1], LIMITS.y), c(camera.position[2], LIMITS.z)];
}

/** 이보다 납작한 화면(21:9 너머)은 가로로 더 넓게 보지 않고 세로 시야를 줄인다. 숲의 오른쪽 끝이 드러나지 않게 한다 */
export const WIDEST = 2.4;

/** 세로 시야각 (도) */
export function forestFov(aspect: number, zoom = 0): number {
  const half = Math.tan((TUNED.environment.fovDegrees * (1 - 0.68 * zoom) * Math.PI) / 360);
  return (Math.atan(half * Math.min(1, WIDEST / aspect)) * 360) / Math.PI;
}

/** 이번 프레임의 카메라와 배경 */
export function forestView(camera: FlyCamera, alpha: number, zoom = 0, aspect = 1.6): FrameView {
  return {
    camera: camera.view(alpha, forestFov(aspect, zoom), 500),
    environment: { lightDirection: [0, 1, 0], lightColor: [1, 1, 1], skyColor: [0.7, 0.75, 0.8], groundColor: [0.1, 0.2, 0.1], background: [0.7, 0.75, 0.8] },
  };
}

class RainforestContent implements ContentInstance {
  private readonly controls: WalkFlyControls;
  private readonly camera = startCamera();
  private readonly scene: ForestGpuScene;
  /** 휠로 다가가 보는 정도 (0 = 구도 전체, 1 = 가장 가까이) */
  private zoom = 0;
  private zoomGoal = 0;
  readonly loaded: Promise<void>;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(private readonly ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT));
    this.controls = ctx.own(new WalkFlyControls(ctx));
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('rainforest: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    this.scene = new gpuGraphics.scene.ForestGpuScene(ctx.graphics.renderContext);
    this.loaded = loadForest().then((data) => this.scene.setData(data));
    this.loaded.catch(ctx.onError);
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      if (ctx.session.playing) this.zoomGoal = Math.min(1, Math.max(0, this.zoomGoal - Math.sign(event.deltaY) * 0.12));
    };
    ctx.canvas.addEventListener('wheel', onWheel, { passive: false });
    ctx.own({ dispose: () => ctx.canvas.removeEventListener('wheel', onWheel) });
    this.debug = { camera: this.camera, scene: this.scene };
  }

  beforeStep(): void {
    const { forward, strafe, rise, fast, lookX, lookY } = this.controls.read();
    this.camera.applyLook(lookX, lookY);
    this.camera.steer(forward, strafe, rise, fast);
    clampCamera(this.camera);
  }

  /** 물결은 프레임 시간으로 간다. 일시 정지하면 멈춘다 */
  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused') return;
    this.scene.advance(seconds);
    this.zoom += (this.zoomGoal - this.zoom) * (1 - Math.exp(-6 * seconds));
  }

  fixedStep(dt: number): void {
    this.camera.fixedStep(dt);
    clampCamera(this.camera);
  }

  render(alpha: number): FrameView {
    this.scene.sync();
    const { clientWidth, clientHeight } = this.ctx.canvas;
    return forestView(this.camera, alpha, this.zoom, clientWidth / Math.max(1, clientHeight));
  }
}
