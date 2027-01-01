import { type ArmSide, ArmsMotion } from '../../lib/arms';
import { assetUrl } from '../../lib/assets/assetUrl';
import { FlyCamera } from '../../lib/camera/flyCamera';
import { normalize, scale, type Vec3 } from '../../lib/math/math';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import type { FrameView } from '../../runtime/frame';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { GrabControls } from './grabControls';
import type { HandsGpuScene } from './graphics/gpu/handsGpuScene';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ready: ['두 손', '둘러보고, 손을 뻗어 쥐어 보세요.', '시작하기'],
  paused: ['일시 정지', '버튼을 누르면 이어서 봅니다.', '계속하기'],
  over: ['끝났습니다', '버튼을 누르면 처음부터 다시 합니다.', '다시 하기'],
};
const CONTROLS: readonly ControlHint[] = [
  [['마우스'], '둘러보기'],
  [['왼쪽 단추', 'Q'], '왼손 뻗어 쥐기'],
  [['오른쪽 단추', 'E'], '오른손 뻗어 쥐기'],
  [['Esc'], '일시 정지'],
];

/** 서 있는 눈높이 (미터) */
const EYE: Vec3 = [0, 1.62, 0];
const START_PITCH = -0.16;
const MAX_PITCH = 1.15;

let gpuGraphics: typeof import('./graphics/gpu/handsGpuScene') | null = null;

const fetchArm = (): Promise<ArrayBuffer> =>
  fetch(assetUrl('arms/left')).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`arms/left: ${r.status}`))));

/** 1인칭으로 보이는 두 팔과 손 (docs/content/twoHands.md) */
export const twoHandsContent: ContentDefinition = {
  id: 'two-hands',
  async preload() {
    gpuGraphics ??= await import('./graphics/gpu/handsGpuScene');
  },
  create(ctx) {
    return new TwoHandsContent(ctx);
  },
};

class TwoHandsContent implements ContentInstance {
  private readonly look: WalkFlyControls;
  private readonly grab: GrabControls;
  private readonly camera = new FlyCamera(EYE, { near: 0.03, maxPitch: MAX_PITCH, lookSensitivity: 0.0021 });
  private readonly motion = new ArmsMotion();
  private readonly scene: HandsGpuScene;
  private pressed: Record<ArmSide, boolean> = { left: false, right: false };
  private lastYaw = 0;
  private lastPitch = START_PITCH;
  /** 확인용: 팔은 그대로 두고 다른 데서 본다 (개발 서버의 `__content.inspect`) */
  private readonly inspect: { from: Vec3 | null; at: Vec3; fov: number } = { from: null, at: EYE, fov: 30 };
  readonly loaded: Promise<void>;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(private readonly ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT, CONTROLS));
    this.look = ctx.own(new WalkFlyControls(ctx));
    this.grab = ctx.own(new GrabControls(ctx));
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('two-hands: 그림 코드를 먼저 받아야 한다 (preload)');
    this.camera.pitch = START_PITCH;
    const scene = new gpuGraphics.HandsGpuScene(ctx.graphics.renderContext, fetchArm, ctx.onError);
    this.scene = scene;
    this.loaded = scene.ready;
    ctx.own({ dispose: () => scene.dispose() });
    this.debug = { camera: this.camera, motion: this.motion, scene, inspect: this.inspect };
  }

  beforeStep(): void {
    const { lookX, lookY } = this.look.read();
    this.camera.applyLook(lookX, lookY);
    this.pressed = this.grab.read();
  }

  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused') return;
    const { yaw, pitch } = this.camera;
    this.motion.step(Math.min(seconds, 0.1), this.lastYaw - yaw, pitch - this.lastPitch, this.pressed);
    this.lastYaw = yaw;
    this.lastPitch = pitch;
  }

  render(alpha: number): FrameView {
    const { yaw, pitch } = this.camera;
    const { light, arms, camera } = TUNED;
    this.scene.sync(EYE, yaw, pitch, { left: this.motion.goal('left', arms), right: this.motion.goal('right', arms) });
    const view = this.camera.view(alpha, camera.fovDegrees, 60);
    const { from, at, fov } = this.inspect;
    return {
      camera: from ? { ...view, position: from, target: at, up: [0, 1, 0], fovY: (fov * Math.PI) / 180 } : view,
      environment: {
        lightDirection: normalize(light.sunDirection as Vec3),
        lightColor: scale(light.sunColor as Vec3, light.sunStrength),
        skyColor: light.sky,
        groundColor: light.ground,
        background: light.background,
      },
    };
  }
}
