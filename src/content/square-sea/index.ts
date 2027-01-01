import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import type { FrameView } from '../../runtime/frame';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { OrbitCamera, type OrbitSettings } from '../../lib/camera/orbitCamera';
import { clamp, type Vec3 } from '../../lib/math/math';
import type { SeaGpuScene } from './graphics/gpu/seaGpuScene';
import type { SimPanel } from './simPanel';
import { stageName } from '../../lib/stageView';
import { TankPointer } from './pointer';
import { STEP_TIME, Tank, TANK_SIZE, TIME_PER_SECOND } from './tank';
import { TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ready: ['네모난 바다', '수조에 담긴 바다가 출렁입니다. 저어 보고, 기울여 보고, 흔들어 보세요.', '시작하기'],
  paused: ['일시 정지', '버튼을 누르면 이어서 출렁입니다.', '계속하기'],
  over: ['끝났습니다', '버튼을 누르면 처음부터 다시 합니다.', '다시 하기'],
};
const CONTROLS: readonly ControlHint[] = [
  [['물 위로 끌기'], '물 젓기'],
  [['←', '→', '↑', '↓'], '수조 기울이기'],
  [['Space'], '수조를 홱 밀기'],
  [['오른쪽 끌기', '바퀴'], '돌려 보기, 다가가기'],
  [['Esc'], '일시 정지'],
];
const NEAR = 0.05;
const FAR = 60;

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: typeof import('./graphics/gpu/seaGpuScene') | null = null;
/** 시뮬레이션 보기와 그 판. 그 단계를 열 때만 받는다 (`graphics/gpu/simView.ts`) */
let simView: (typeof import('./graphics/gpu/simView') & typeof import('./simPanel')) | null = null;

/**
 * 네모난 바다 (docs/content/squareSea.md): 수조에 담긴 물 입자 십몇만 개를 GPU에서 MLS-MPM으로 굴리고, 그 밀도를 시선으로 따라가며
 * 굴절·반사·바닥 빛무늬까지 그린다. 마우스로 젓고, 화살표로 기울이고, Space로 민다.
 */
export const squareSeaContent: ContentDefinition = {
  id: 'square-sea',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    gpuGraphics ??= await import('./graphics/gpu/seaGpuScene');
    if (stageName()?.startsWith('sim-')) {
      const [view, panel] = await Promise.all([import('./graphics/gpu/simView'), import('./simPanel')]);
      simView = { ...view, ...panel };
    }
  },
  create(ctx) {
    return new SquareSeaContent(ctx);
  },
};

/** 파이프라인을 기다리는 첫 프레임의 지우기 색: 재질의 배경과 같은 톤 매핑(ACES 근사식)과 sRGB */
function filmed(c: number): number {
  const x = clamp((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14), 0, 1);
  return x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055;
}

export const startCamera = (settings: Partial<OrbitSettings> = {}): OrbitCamera =>
  new OrbitCamera({ target: [0, TANK_SIZE[1] * 0.34, 0], distance: 5.8, minDistance: 3.2, maxDistance: 9, yaw: 0.5, pitch: 0.42, minPitch: 0.03, maxPitch: 1.35, ...settings });

class SquareSeaContent implements ContentInstance {
  private readonly pointer: TankPointer;
  private readonly camera: OrbitCamera;
  private readonly tank = new Tank();
  private readonly scene: SeaGpuScene;
  private readonly panel: SimPanel | null;
  private shoveHeld = false;
  /** 왼쪽 단추로 무엇을 잡았나: 물이면 젓고, 수조 밖이면 카메라를 돌린다 */
  private grabbed: 'water' | 'view' | null = null;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(private readonly ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT, CONTROLS));
    this.pointer = ctx.own(new TankPointer(ctx));
    const render = ctx.graphics.renderContext;
    if (!gpuGraphics || !render) throw new Error('square-sea: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    const info = simView?.SIM_VIEWS[stageName() ?? ''];
    this.camera = startCamera(simView && info ? simView.simCamera(info) : {});
    this.scene = new gpuGraphics.SeaGpuScene(render, simView && info ? { SimView: simView.SimView, info } : undefined);
    this.panel = simView && this.scene.view ? ctx.own(new simView.SimPanel(this.scene.view)) : null;
    this.debug = { camera: this.camera, tank: this.tank, scene: this.scene };
  }

  /** 가리키는 자리로 나가는 시선 (월드) */
  private ray(x: number, y: number): { origin: Vec3; direction: Vec3 } {
    const { canvas } = this.ctx;
    return { origin: this.camera.position, direction: this.camera.ray(x, y, TUNED.environment.fovDegrees, canvas.clientWidth / Math.max(1, canvas.clientHeight)) };
  }

  beforeStep(): void {
    const { input } = this.ctx;
    const axis = (plus: readonly string[], minus: readonly string[]) => (input.isDown(...plus) ? 1 : 0) - (input.isDown(...minus) ? 1 : 0);
    this.tank.tilt(axis(['ArrowRight', 'KeyD'], ['ArrowLeft', 'KeyA']), axis(['ArrowDown', 'KeyS'], ['ArrowUp', 'KeyW']));
    const shove = input.isDown('Space');
    if (shove && !this.shoveHeld) this.tank.shove();
    this.shoveHeld = shove;
  }

  fixedStep(): void {}

  /** 물은 프레임 시간으로 간다. 시작 화면 뒤에서도 출렁이고, 일시 정지하면 멈춘다 */
  update(seconds: number): void {
    const { dragX, dragY, wheel } = this.pointer.read();
    const { press } = this.pointer;
    const ray = press ? this.ray(press.at.x, press.at.y) : null;
    if (!press || !ray) this.grabbed = null;
    else this.grabbed ??= press.button === 0 && this.tank.hit(ray.origin, ray.direction) ? 'water' : 'view';
    if (this.grabbed === 'view') this.camera.drag(dragX, dragY);
    this.camera.zoom(wheel);
    this.camera.update(seconds);
    if (this.ctx.session.phase === 'paused') return;
    if (this.panel?.paused) {
      // 멈춘 채 한 걸음씩: 수조는 그대로 두고 물만 누른 만큼 돈다
      this.scene.water.advance((this.panel.takeSteps() * STEP_TIME) / TIME_PER_SECOND);
      return;
    }
    this.tank.grip(this.grabbed === 'water' ? ray : null, seconds);
    const m = TUNED.motion;
    this.tank.step(seconds, { degrees: m.rockDegrees, seconds: m.rockSeconds, gravity: m.gravity });
    this.scene.water.advance(seconds);
  }

  render(): FrameView {
    this.scene.sync(this.tank);
    const e = TUNED.environment;
    return {
      camera: this.camera.view(e.fovDegrees, NEAR, FAR),
      environment: { lightDirection: e.sunDirection, lightColor: e.sunColor, skyColor: e.skyHigh, groundColor: e.skyLow, background: e.skyLow.map((c) => filmed(c)) as [number, number, number] },
    };
  }
}
