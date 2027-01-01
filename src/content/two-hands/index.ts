import { ARM_SIDES, type ArmGoal, type ArmSide, ArmsMotion, fingertip, pressDepth, PressMotion, type PressTarget } from '../../lib/arms';
import { assetUrl } from '../../lib/assets/assetUrl';
import { FlyCamera } from '../../lib/camera/flyCamera';
import { add, normalize, quatFromEuler, quatMultiply, quatRotateVec3, scale, sub, type Quat, type Vec3 } from '../../lib/math/math';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import type { FrameView } from '../../runtime/frame';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { BUTTON, ButtonState, CAP, inSight, pressHand } from './button';
import { GrabControls } from './grabControls';
import type { HandsGpuScene } from './graphics/gpu/handsGpuScene';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ready: ['두 손', '빨간 버튼을 눌러 보세요.', '시작하기'],
  paused: ['일시 정지', '버튼을 누르면 이어서 봅니다.', '계속하기'],
  over: ['끝났습니다', '버튼을 누르면 처음부터 다시 합니다.', '다시 하기'],
};
const CONTROLS: readonly ControlHint[] = [
  [['마우스'], '둘러보기'],
  [['왼쪽 단추', 'Q'], '왼손으로 누르기'],
  [['오른쪽 단추', 'E'], '오른손으로 누르기'],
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

/** 다른 손이 이쪽으로 건너와 누르면 팔끼리 뚫지 않게 아래로 비켜 준다 */
function makeWay(idle: ArmGoal, side: ArmSide, other: number, target: PressTarget): ArmGoal {
  const s = side === 'left' ? -1 : 1;
  const across = other * Math.min(1, Math.max(0, (target.at[0] * s + 0.02) / 0.12));
  return across > 0 ? { ...idle, wrist: add(idle.wrist, [s * 0.05 * across, -0.17 * across, 0.07 * across]) } : idle;
}

class TwoHandsContent implements ContentInstance {
  private readonly look: WalkFlyControls;
  private readonly grab: GrabControls;
  private readonly camera = new FlyCamera(EYE, { near: 0.03, maxPitch: MAX_PITCH, lookSensitivity: 0.0021 });
  private readonly motion = new ArmsMotion();
  private readonly press: Readonly<Record<ArmSide, PressMotion>> = { left: new PressMotion(), right: new PressMotion() };
  private readonly button = new ButtonState();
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
    this.debug = { camera: this.camera, motion: this.motion, button: this.button, scene, inspect: this.inspect };
  }

  beforeStep(): void {
    const { lookX, lookY } = this.look.read();
    this.camera.applyLook(lookX, lookY);
    this.pressed = this.grab.read();
  }

  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused') return;
    const { yaw, pitch } = this.camera;
    const dt = Math.min(seconds, 0.1);
    // 버튼이 보이면 누르고, 딴 데를 보고 있으면 허공을 쥔다. 버튼은 한 손만 누른다
    const sees = inSight(this.target().at);
    for (const side of ARM_SIDES) {
      const other = this.press[side === 'left' ? 'right' : 'left'];
      this.press[side].step(dt, this.pressed[side] && sees && !other.active);
    }
    const grabs = (side: ArmSide) => this.pressed[side] && !sees && !this.press[side].active;
    this.motion.step(dt, this.lastYaw - yaw, pitch - this.lastPitch, { left: grabs('left'), right: grabs('right') });
    this.lastYaw = yaw;
    this.lastPitch = pitch;
    this.button.step(dt, this.pushed());
  }

  private turn(): Quat {
    return quatMultiply(quatFromEuler(0, this.camera.yaw, 0), quatFromEuler(this.camera.pitch, 0, 0));
  }

  private toEye(v: Vec3): Vec3 {
    const [x, y, z, w] = this.turn();
    return quatRotateVec3([-x, -y, -z, w], v);
  }

  /** 눈 기준의 버튼 */
  private target(): PressTarget {
    return { at: this.toEye(sub(BUTTON.at, EYE)), normal: this.toEye(BUTTON.normal), travel: BUTTON.travel };
  }

  /** 지금 팔의 목표와 눈 기준의 버튼 */
  private goals(): { arms: Record<ArmSide, ArmGoal>; target: PressTarget } {
    const target = this.target();
    const goal = (side: ArmSide): ArmGoal => {
      const idle = makeWay(this.motion.goal(side, TUNED.arms), side, this.press[side === 'left' ? 'right' : 'left'].amount, target);
      const rest = this.scene.arms?.rest(side);
      if (!rest) return idle;
      const { forward, palm } = pressHand(side);
      return this.press[side].goal(rest, idle, target, this.toEye(forward), this.toEye(palm));
    };
    return { arms: { left: goal('left'), right: goal('right') }, target };
  }

  /** 손끝이 버튼 머리를 밀어 넣은 깊이. 계획한 자리가 아니라 푼 자세의 손끝으로 잰다 */
  private pushed(): number {
    const arms = this.scene.arms;
    if (!arms || !ARM_SIDES.some((side) => this.press[side].amount > 0.5)) return 0;
    const { arms: goals, target } = this.goals();
    return Math.max(...ARM_SIDES.map((side) => (this.press[side].amount > 0.5 ? pressDepth(fingertip(arms.rest(side), goals[side], 'index'), target, CAP.radius) : 0)));
  }

  render(alpha: number): FrameView {
    const { light, camera } = TUNED;
    this.scene.sync(EYE, this.turn(), this.goals().arms, this.button);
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
