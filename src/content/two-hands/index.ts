import { ARM_SIDES, type ArmGoal, type ArmSide, ArmsMotion, fingertip, GripMotion, pressDepth, PressMotion, type PressTarget, TurnMotion } from '../../lib/arms';
import { assetUrl } from '../../lib/assets/assetUrl';
import { FlyCamera } from '../../lib/camera/flyCamera';
import { add, normalize, quatFromEuler, quatMultiply, quatRotateVec3, scale, sub, type Quat, type Vec3 } from '../../lib/math/math';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import type { FrameView } from '../../runtime/frame';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { BUTTON, ButtonState, CAP, inSight, pickTarget, pressHand } from './button';
import { DIAL_AT, DIAL_MIDDLE, DialState } from './dial';
import { GrabControls } from './grabControls';
import type { HandsGpuScene } from './graphics/gpu/handsGpuScene';
import { gripHand, leverGrip, LeverState } from './lever';
import { PULL_OUTWARD, pullGrip, PullState } from './pull';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ready: ['두 손', '빨간 버튼을 누르고, 레버를 움직이고, 다이얼을 돌려 보세요.', '시작하기'],
  paused: ['일시 정지', '버튼을 누르면 이어서 봅니다.', '계속하기'],
  over: ['끝났습니다', '버튼을 누르면 처음부터 다시 합니다.', '다시 하기'],
};
const CONTROLS: readonly ControlHint[] = [
  [['마우스 이동'], '둘러보기'],
  [['마우스 왼쪽'], '왼손으로 누르기·쥐기'],
  [['마우스 오른쪽'], '오른손으로 누르기·쥐기'],
  [['레버를 쥔 채 앞뒤로'], '밀기·당기기'],
  [['다이얼을 쥔 채 휠'], '돌리기'],
  [['노란 레버를 쥔 채 뒤로'], '당기기'],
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
function makeWay(idle: ArmGoal, side: ArmSide, other: number, at: Vec3): ArmGoal {
  const s = side === 'left' ? -1 : 1;
  const across = other * Math.min(1, Math.max(0, (at[0] * s + 0.02) / 0.12));
  return across > 0 ? { ...idle, wrist: add(idle.wrist, [s * 0.05 * across, -0.17 * across, 0.07 * across]) } : idle;
}

const otherOf = (side: ArmSide): ArmSide => (side === 'left' ? 'right' : 'left');

/** 누른 손이 맡은 일. 누르는 순간 정하고 뗄 때까지 바꾸지 않는다 */
type Task = 'button' | 'lever' | 'dial' | 'pull' | 'fist' | null;

class TwoHandsContent implements ContentInstance {
  private readonly look: WalkFlyControls;
  private readonly grab: GrabControls;
  private readonly camera = new FlyCamera(EYE, { near: 0.03, maxPitch: MAX_PITCH, lookSensitivity: 0.0021 });
  private readonly motion = new ArmsMotion();
  private readonly press: Readonly<Record<ArmSide, PressMotion>> = { left: new PressMotion(), right: new PressMotion() };
  private readonly grip: Readonly<Record<ArmSide, GripMotion>> = { left: new GripMotion(), right: new GripMotion() };
  private readonly turning: Readonly<Record<ArmSide, TurnMotion>> = { left: new TurnMotion(), right: new TurnMotion() };
  /** 당기는 레버를 쥐는 손. 다른 레버에서 건너뛰지 않게 따로 둔다 */
  private readonly haul: Readonly<Record<ArmSide, GripMotion>> = { left: new GripMotion(), right: new GripMotion() };
  private readonly task: Record<ArmSide, Task> = { left: null, right: null };
  private readonly button = new ButtonState();
  private readonly lever = new LeverState();
  /** 이번 프레임에 레버를 민 만큼 */
  private push = 0;
  private readonly dial = new DialState();
  private readonly pull = new PullState();
  /** 이번 프레임에 당기는 레버를 당긴 만큼 */
  private drawn = 0;
  /** 이번 프레임에 다이얼을 쥔 채 굴린 휠의 칸 수 */
  private spin = 0;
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
    this.debug = { camera: this.camera, motion: this.motion, button: this.button, lever: this.lever, dial: this.dial, pull: this.pull, haul: this.haul, turning: this.turning, task: this.task, scene, inspect: this.inspect };
  }

  beforeStep(): void {
    const { lookX, lookY } = this.look.read();
    this.pressed = this.grab.read();
    this.choose();
    const notches = this.grab.notches();
    // 레버들은 마우스로 밀고 당기고 다이얼은 휠로 돌린다. 잡는 동안 시점은 멈춘다
    const [lever, dial, pull] = [this.sideOf('lever'), this.sideOf('dial'), this.sideOf('pull')];
    if (lever) this.push -= lookY * TUNED.lever.pull;
    if (dial) this.spin += notches;
    if (pull) this.drawn += lookY * TUNED.pull.pull;
    if (!lever && !dial && !pull) this.camera.applyLook(lookX, lookY);
  }

  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused') return;
    const { yaw, pitch } = this.camera;
    const dt = Math.min(seconds, 0.1);
    const sees = inSight(this.target().at);
    for (const side of ARM_SIDES) {
      const [press, grip, turning, haul, task] = [this.press[side], this.grip[side], this.turning[side], this.haul[side], this.task[side]];
      // 하던 일에서 손이 돌아온 다음에 다른 일로 간다
      press.step(dt, task === 'button' && sees && grip.amount + turning.amount + haul.amount < 0.05);
      grip.step(dt, task === 'lever' && press.amount + turning.amount + haul.amount < 0.05);
      turning.step(dt, task === 'dial' && press.amount + grip.amount + haul.amount < 0.05);
      haul.step(dt, task === 'pull' && press.amount + grip.amount + turning.amount < 0.05);
    }
    const holder = this.sideOf('lever');
    this.lever.step(dt, holder !== undefined && this.grip[holder].holding, this.push);
    const turner = this.sideOf('dial');
    this.dial.step(dt, turner !== undefined, this.spin, (by) => (turner ? this.turning[turner].carry(by) : 0));
    const hauler = this.sideOf('pull');
    this.pull.step(dt, hauler !== undefined && this.haul[hauler].holding, this.drawn);
    this.push = this.spin = this.drawn = 0;
    const fist = (side: ArmSide) => this.task[side] === 'fist' && this.press[side].amount + this.grip[side].amount + this.turning[side].amount + this.haul[side].amount < 0.05;
    this.motion.step(dt, this.lastYaw - yaw, pitch - this.lastPitch, { left: fist('left'), right: fist('right') });
    this.lastYaw = yaw;
    this.lastPitch = pitch;
    this.button.step(dt, this.pushed());
  }

  /** 막 누른 손의 일을 정한다: 보이는 것 가운데 다른 손이 쓰지 않는 것, 아무것도 안 보이면 주먹 */
  private choose(): void {
    for (const side of ARM_SIDES) {
      if (!this.pressed[side]) this.task[side] = null;
      else if (!this.task[side]) {
        const other = otherOf(side);
        const spots = ([
          { name: 'button', at: this.target().at, busy: this.press[other].amount },
          { name: 'lever', at: this.bar(), busy: this.grip[other].amount },
          { name: 'dial', at: this.toEye(sub(DIAL_MIDDLE, EYE)), busy: this.turning[other].amount },
          { name: 'pull', at: this.handle(), busy: this.haul[other].amount },
        ] as const)
          .filter((spot) => spot.busy < 0.3 && this.task[other] !== spot.name);
        this.task[side] = pickTarget(side, spots) ?? 'fist';
      }
    }
  }

  /** 그 일을 맡은 손 */
  private sideOf(task: Task): ArmSide | undefined {
    return ARM_SIDES.find((side) => this.task[side] === task);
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

  /** 눈 기준의 레버 손잡이 */
  private bar(): Vec3 {
    return this.toEye(sub(leverGrip(this.lever.at), EYE));
  }

  /** 눈 기준의 당기는 레버 손잡이 */
  private handle(): Vec3 {
    return this.toEye(sub(pullGrip(this.pull.at), EYE));
  }

  /** 지금 팔의 목표와 눈 기준의 버튼 */
  private goals(): { arms: Record<ArmSide, ArmGoal>; target: PressTarget } {
    const target = this.target();
    const bar = this.bar();
    const handle = this.handle();
    const knob = this.toEye(sub(DIAL_AT, EYE));
    const goal = (side: ArmSide): ArmGoal => {
      const other = otherOf(side);
      let goal = makeWay(this.motion.goal(side, TUNED.arms), side, this.press[other].amount, target.at);
      goal = makeWay(goal, side, this.grip[other].amount, bar);
      goal = makeWay(goal, side, this.turning[other].amount, knob);
      goal = makeWay(goal, side, this.haul[other].amount, handle);
      const rest = this.scene.arms?.rest(side);
      if (!rest) return goal;
      const press = pressHand(side);
      const grip = gripHand(side);
      goal = this.press[side].goal(rest, goal, target, this.toEye(press.forward), this.toEye(press.palm));
      goal = this.grip[side].goal(rest, goal, bar, this.toEye(grip.forward), this.toEye(grip.palm));
      goal = this.haul[side].goal(rest, goal, handle, this.toEye(grip.forward), this.toEye(grip.palm), PULL_OUTWARD);
      return this.turning[side].goal(rest, goal, knob, target.normal);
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
    this.scene.sync(EYE, this.turn(), this.goals().arms, this.button, this.lever.at, this.dial.angle, this.pull.at);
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
