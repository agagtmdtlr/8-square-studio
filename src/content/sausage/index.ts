import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { assetUrl } from '../../lib/assets/assetUrl';
import { PointerControls } from '../../runtime/controls/pointerControls';
import type { CameraView, FrameView } from '../../runtime/frame';
import type { Input } from '../../runtime/input';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { OrbitCamera } from '../../lib/camera/orbitCamera';
import { normalize, type Vec3 } from '../../lib/math/math';
import type { PlaySession } from '../../runtime/session';
import { SausageActor } from './actor';
import { AIM_HEIGHT, PLATE_SCALE, SausageGame } from './game';
import type { BattleGpuScene } from './graphics/gpu/battleGpuScene';
import { inkPixels } from './look';
import { pointOnPlane, TopCamera } from './topCamera';
import type { SausageGpuScene } from './graphics/gpu/sausageGpuScene';
import { stageName } from '../../lib/stageView';
import { stageStep } from './stages';
import { TUNED } from './tuning';

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: (typeof import('./graphics/gpu/sausageGpuScene') & typeof import('./graphics/gpu/battleGpuScene')) | null = null;

/** 리소스 바이트 (장면이 직접 받는다) */
const fetchAsset = (id: 'sausage/model' | 'sausage/chair') => () =>
  fetch(assetUrl(id)).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`${id}: ${r.status}`))));

const CONTROLS: readonly ControlHint[] = [
  [['W', 'A', 'S', 'D'], '의자 굴려 움직이기'],
  [['마우스'], '겨누기 (총은 저절로 나갑니다)'],
  [['Esc'], '일시 정지'],
];

/** 가까운 면과 먼 면 (미터) */
const NEAR = 0.05;
const FAR = 80;

/** 총의 조준 평면에서 주인공에 이보다 가까이 가리키면 겨누는 쪽을 바꾸지 않는다 (미터) */
const AIM_DEAD_ZONE = 0.25;

/**
 * 게이밍 의자에 앉은 소시지가 몸집만 한 케첩 총을 안고 접시 위로 몰려오는 적을 쏘며 버티는 탑뷰 슈팅 (docs/content/sausage.md).
 * 모델은 Blender 원본을 굳힌 리소스 `sausage/model`과 의자 `sausage/chair`이고, 총과 적은 코드로 짓는다 (`BattleGpuScene`).
 * 렌더링 단계 보기(`?stage=`)에서는 판을 벌이지 않고 캐릭터만 돌려 본다 (기술 페이지가 쓴다).
 */
export const sausageContent: ContentDefinition = {
  id: 'sausage',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    gpuGraphics ??= await Promise.all([import('./graphics/gpu/sausageGpuScene'), import('./graphics/gpu/battleGpuScene')]).then(([a, b]) => ({ ...a, ...b }));
  },
  create(ctx) {
    return new SausageContent(ctx);
  },
};

class SausageContent implements ContentInstance {
  private readonly pointer: PointerControls;
  private readonly input: Input;
  private readonly canvas: HTMLCanvasElement;
  private readonly session: PlaySession;
  private readonly orbit = new OrbitCamera({
    target: [0, 0.98, 0.05], distance: 5.4, minDistance: 1.6, maxDistance: 8, yaw: -0.25, pitch: 0.16, minPitch: 0.03,
  });
  private readonly camera = new TopCamera(this.orbit);
  private readonly actor = new SausageActor();
  private readonly game = new SausageGame();
  private readonly scene: SausageGpuScene;
  private readonly battle: BattleGpuScene | null;
  private readonly drawCanvas: { readonly height: number };
  private readonly stage = stageName();
  private move = { x: 0, z: 0 };
  /** 지난 프레임부터 흐른 시간 (조각이 튀는 빠르기) */
  private elapsed = 0;
  /** 이 기기에서 이 방문 동안 가장 오래 버틴 시간 */
  private best = 0;
  /** 판이 끝난 뒤 의자가 도는 빠르기 */
  private spin = 0;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(ctx: RuntimeContext) {
    this.session = ctx.session;
    ctx.own(new PlayScreen(ctx.session, this.screenText(), CONTROLS));
    this.pointer = ctx.own(new PointerControls(ctx));
    this.input = ctx.input;
    this.canvas = ctx.canvas;
    this.drawCanvas = ctx.graphics.canvas;
    const render = ctx.graphics.renderContext;
    if (!gpuGraphics || !render) throw new Error('sausage: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    const scene = new gpuGraphics.SausageGpuScene(render, { model: fetchAsset('sausage/model'), chair: fetchAsset('sausage/chair') }, ctx.onError);
    this.scene = scene;
    ctx.own({ dispose: () => scene.dispose() });
    this.battle = this.stage === null ? new gpuGraphics.BattleGpuScene(render) : null;
    if (this.battle) {
      const { battle } = this;
      ctx.own({ dispose: () => battle.dispose() });
      scene.hold(battle.gun);
      this.actor.armed = true;
    }
    ctx.own(ctx.session.subscribe((phase, previous) => {
      if (phase === 'playing' && previous === 'ready') this.begin();
    }));
    this.debug = { camera: this.orbit, top: this.camera, actor: this.actor, scene: this.scene, game: this.game };
  }

  beforeStep(): void {
    const { dragX, dragY, wheel } = this.pointer.read();
    if (!this.battle) {
      this.orbit.drag(dragX, dragY);
      this.orbit.zoom(wheel);
      return;
    }
    const held = (...codes: string[]) => (this.input.isDown(...codes) ? 1 : 0);
    // 떠오른 카메라는 +Z 쪽에서 보므로 화면 위쪽이 -Z다
    this.move = { x: held('KeyD', 'ArrowRight') - held('KeyA', 'ArrowLeft'), z: held('KeyS', 'ArrowDown') - held('KeyW', 'ArrowUp') };
    this.takeAim();
  }

  fixedStep(dt: number): void {
    // 접시가 다 커진 뒤에 판이 흐른다
    if (this.battle && this.camera.rise >= 1) this.game.step(dt, this.move.x, this.move.z);
    this.actor.step(dt);
  }

  update(seconds: number): void {
    this.elapsed = seconds;
    const { phase } = this.session;
    if (this.stage !== null) stageStep(this.stage, this.actor, seconds);
    else if (phase === 'ready' || phase === 'over') this.idle(seconds);
    this.orbit.update(seconds);
    this.camera.update(seconds, this.battle !== null && phase !== 'ready', this.game.hero);
    this.answer();
  }

  render(): FrameView {
    const e = TUNED.environment;
    const { battle, camera } = this;
    const grown = camera.blend;
    this.scene.setPlate(1 + (PLATE_SCALE.wide - 1) * grown, 1 + (PLATE_SCALE.high - 1) * grown);
    this.scene.sync(this.actor, this.game.hero);
    const view: FrameView = {
      camera: this.view(),
      environment: {
        lightDirection: this.light(),
        lightColor: [1, 1, 1],
        skyColor: e.background,
        groundColor: e.background,
        background: e.background,
      },
    };
    const { height } = this.drawCanvas;
    const ink = battle ? TUNED.game.ink : 0;
    this.scene.update(view, height, ink);
    battle?.update(this.elapsed, this.game, grown, Math.max(ink, inkPixels(TUNED.look.inkWidth, height, view.camera)));
    return view;
  }

  /** 새 판을 벌인다 */
  private begin(): void {
    this.game.reset();
    this.actor.action = null;
  }

  /** 시작 화면에서는 숨 쉬고, 판이 끝나면 의자가 빙글 돌다 멎는다 */
  private idle(seconds: number): void {
    const dt = Math.min(seconds, 1 / 30);
    if (this.session.phase === 'over' && this.actor.aim !== null) this.actor.aim += this.spin * dt;
    this.spin *= Math.exp(-1.2 * dt);
    this.actor.step(dt);
  }

  private view(): CameraView {
    const { cameraPitch, cameraDistance } = TUNED.game;
    return this.camera.view({ pitchDegrees: cameraPitch, distance: cameraDistance }, TUNED.environment.fovDegrees, NEAR, FAR);
  }

  /** 마우스가 가리키는 판 위의 자리로 겨눈다 */
  private takeAim(): void {
    const { game, actor } = this;
    const at = this.pointer.position;
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    const spot = at && this.camera.rise >= 1 ? pointOnPlane(this.view(), at.x, at.y, aspect, AIM_HEIGHT) : null;
    if (spot) {
      const dx = spot[0] - game.hero.x;
      const dz = spot[2] - game.hero.z;
      if (Math.hypot(dx, dz) > AIM_DEAD_ZONE) game.aim = Math.atan2(dx, dz);
    }
    actor.aim = game.aim;
  }

  /** 판에서 일어난 일에 캐릭터와 카메라가 답한다 */
  private answer(): void {
    const { battle, game, actor } = this;
    if (!battle) return;
    const events = game.drain();
    battle.react(events, game);
    for (const { type } of events) {
      if (type === 'level') actor.play('jump');
      if (type !== 'hurt') continue;
      actor.play('surprise');
      actor.poke(0.8, [Math.sin(game.aim), 0, Math.cos(game.aim)]);
      this.camera.shake = 0.16;
    }
    if (!game.over) return;
    this.spin = 14;
    this.best = Math.max(this.best, game.seconds);
    this.session.finish();
  }

  /** 카드 글. 끝난 카드의 글은 띄울 때의 성적으로 짓는다 */
  private screenText(): PlayScreenText {
    const clock = (seconds: number) => (seconds >= 60 ? `${Math.floor(seconds / 60)}분 ` : '') + `${Math.floor(seconds % 60)}초`;
    const { game } = this;
    const best = () => this.best;
    return {
      ready: ['의자 위의 소시지', '몸집만 한 케첩 총으로, 몰려오는 적을 쏘며 버티세요.', '시작하기'],
      paused: ['일시 정지', '버튼을 누르면 이어서 합니다.', '계속하기'],
      get over(): readonly [string, string, string] {
        return [`${clock(game.seconds)} 버텼습니다`, `${game.kills}마리를 잡았습니다. 최고 기록은 ${clock(best())}입니다.`, '다시 하기'];
      },
    };
  }

  /** 빛은 카메라와 함께 돈다: 시트처럼 어느 쪽에서 봐도 오른쪽 아래에 그늘이 진다 */
  private light(): Vec3 {
    const [x, y, z] = TUNED.environment.lightDirection;
    const c = Math.cos(this.camera.yaw);
    const s = Math.sin(this.camera.yaw);
    return normalize([x * c + z * s, y, z * c - x * s]);
  }
}
