import { add, length, scale, type Vec3 } from '../../lib/math/math';
import { PLAYER_RADIUS } from '../../lib/character/player';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import type { FrameView } from '../../runtime/frame';
import type { PlaySession } from '../../runtime/session';
import { PlayScreen } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { FIRST_PERSON, FirstPersonCamera } from './firstPersonCamera';
import type { MeadowFrameInput, MeadowGpuScene } from './graphics/gpu/meadowGpuScene';
import type { CamcorderHudPass } from './graphics/gpu/camcorderHud';
import type { TapePass } from './graphics/gpu/tapePass';
import { MeadowScreenPasses } from './graphics/screenPasses';
import { stageName } from '../../lib/stageView';
import { MEADOW_CENTER } from './objects/meadowTerrain';
import { Soundscape, type SoundInput } from './objects/soundscape';
import { SoundSwitch } from './sound/soundSwitch';
import { STAGE_PLAY, STAGE_START, type StagePlay } from './stages';
import { TUNED } from './tuning';
import { MEADOW_GROUND_COLOR, MeadowWorld } from './world';
import type { ScreenPass } from '../../lib/render';
import { runInWorker } from '../../lib/worker';
import { buildMeadowShapes, type MeadowShapes } from './graphics/shapes';

/** 시작 화면의 조작 안내 */
const CONTROLS: readonly ControlHint[] = [
  [['W', 'A', 'S', 'D'], '걷기'],
  [['마우스'], '시점 돌리기'],
  [['M'], '소리 켜고 끄기'],
  [['Esc'], '일시 정지'],
];

/** 단계 보기에서 앞당겨 흐르는 걸음 (초) */
const STAGE_STEP = 1 / 60;

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: {
  scene: typeof import('./graphics/gpu/meadowGpuScene');
  hud: typeof import('./graphics/gpu/camcorderHud');
  tape: typeof import('./graphics/gpu/tapePass');
  post: typeof import('../../lib/shading/post/gpu');
} | null = null;

/** 땅과 거인의 메시. 셈이 길어 워커가 그림 코드·장치를 받는 동안 만든다. 한 번 만들면 다시 쓴다 */
let meadowShapes: Promise<MeadowShapes> | null = null;
const loadShapes = (): Promise<MeadowShapes> =>
  (meadowShapes ??= runInWorker(() => new Worker(new URL('./graphics/shapesWorker.ts', import.meta.url), { type: 'module' }), buildMeadowShapes));

/**
 * 바람 부는 넓은 초원. 언덕진 분지를 빽빽한 잔디가 덮고, 바람 물결이 잔디를 눕히며 지나간다.
 * 하늘에는 플레이어 둘레에 절차적으로 스폰되는 검은 텔레비전들이 떠 있고, 바람에 비스듬히 비가 내리며, 하늘 곳곳에 번개가 쳐 초원을 번쩍 비춘다. 원경의 안개 속에는 거인들이 희미하게 서 있거나 걸어 다닌다.
 * 사람 눈높이의 1인칭 시점으로 걸어 다니고, 발치의 잔디가 갈라진다. 화면은 녹화 중인 옛날 캠코더처럼 보인다. 게임 규칙은 `MeadowWorld`가, 그래픽 등록은 `graphics/`가 맡는다.
 * 순수 WebGPU 길(`MeadowGpuScene`, 편집기 없음)로 그린다 (three 길은 WebGPU 포팅 단계 8c에서 지웠다).
 */
export const meadowContent: ContentDefinition = {
  id: 'meadow',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    void loadShapes();
    if (!gpuGraphics) {
      const [scene, hud, tape, post] = await Promise.all([
        import('./graphics/gpu/meadowGpuScene'),
        import('./graphics/gpu/camcorderHud'),
        import('./graphics/gpu/tapePass'),
        import('../../lib/shading/post/gpu'),
      ]);
      gpuGraphics = { scene, hud, tape, post };
    }
  },
  create(ctx) {
    return new MeadowContent(ctx);
  },
};

class MeadowContent implements ContentInstance {
  private readonly world = new MeadowWorld();
  private readonly camera = new FirstPersonCamera(this.world.player.position, MEADOW_CENTER, PLAYER_RADIUS);
  private readonly scene: MeadowGpuScene;
  private readonly hud: CamcorderHudPass;
  private readonly tape: TapePass;
  private readonly screen: MeadowScreenPasses<ScreenPass>;
  private readonly drawCanvas: HTMLCanvasElement;
  private direction: Vec3 = [0, 0, 0];
  private readonly session: PlaySession;
  private readonly sound: SoundSwitch;
  private readonly soundscape = new Soundscape();
  private readonly stage = stageName();
  private readonly controls: WalkFlyControls;

  readonly loaded: Promise<void>;
  readonly debug = { world: this.world, camera: this.camera };

  constructor(ctx: RuntimeContext) {
    const graphics = ctx.graphics;
    this.session = ctx.session;
    this.drawCanvas = graphics.canvas;
    // 시작·멈춤 화면과 걷기 조작 (1인칭: 앞뒤·옆·시점만 쓴다)
    ctx.own(new PlayScreen(ctx.session, undefined, CONTROLS));
    this.sound = ctx.own(new SoundSwitch(ctx.session));
    this.controls = ctx.own(new WalkFlyControls(ctx));
    const render = graphics.renderContext;
    if (!gpuGraphics || !render) throw new Error('meadow: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    const scene = new gpuGraphics.scene.MeadowGpuScene(render, MEADOW_GROUND_COLOR, null);
    this.scene = scene;
    this.loaded = loadShapes().then((shapes) => scene.setShapes(shapes));
    this.loaded.catch(ctx.onError);
    ctx.own({ dispose: () => scene.dispose() });
    // HUD는 렌즈를 지난 영상에 찍히고, 테이프 열화를 영상과 함께 겪는다
    this.hud = gpuGraphics.hud.createCamcorderHud();
    this.tape = gpuGraphics.tape.createTapePass();
    this.screen = new MeadowScreenPasses(gpuGraphics.post.standaloneGpuPassFactories(TUNED), [this.hud, this.tape]);
    // 렌즈 왜곡, 젖은 렌즈, 필름 룩은 스크린 패스로 한다. 순서는 튜닝 `post.chain`이고, 편집기에서 바꾸면 새 순서로 다시 넘긴다 (빠진 모듈은 엔진이 지운다).
    ctx.own(this.screen);
    graphics.setScreenPasses(this.screen.passes());
    this.screen.watch((passes) => graphics.setScreenPasses(passes));
    if (this.stage !== null) this.openStage(STAGE_PLAY[this.stage] ?? STAGE_START);
  }

  /** 단계 보기: 시작하기 전에도 시간이 흐르고, 정한 때와 보는 쪽에서 연다 */
  private openStage({ at, yaw, pitch, fov }: StagePlay): void {
    if (fov !== undefined) FIRST_PERSON.fovDegrees = fov;
    const pixels = Math.PI / 180 / FIRST_PERSON.lookSensitivity;
    this.camera.applyLook(yaw * pixels, -pitch * pixels);
    for (let t = 0; t < at; t += STAGE_STEP) this.world.fixedStep(STAGE_STEP, { direction: [0, 0, 0] });
    this.camera.follow(this.world.player.position, 1);
  }

  beforeStep(): void {
    const { forward, strafe, lookX, lookY } = this.controls.read();
    this.camera.applyLook(lookX, lookY);
    const direction = add(scale(this.camera.forward, forward), scale(this.camera.right, strafe));
    const magnitude = length(direction);
    this.direction = magnitude > 1 ? scale(direction, 1 / magnitude) : direction;
  }

  fixedStep(dt: number): void {
    this.world.fixedStep(dt, { direction: this.direction });
  }

  update(seconds: number, alpha: number): void {
    if (this.stage !== null && !this.session.playing && seconds > 0) this.world.fixedStep(seconds, { direction: [0, 0, 0] });
    if (this.session.playing) this.camera.follow(this.world.interpolatedPlayerPosition(alpha), seconds);
  }

  /** 지금 듣는 자리에서 본 초원 (소리가 읽는다) */
  private soundInput(input: MeadowFrameInput): SoundInput {
    const { velocity } = this.world.player;
    return {
      time: input.time,
      hush: input.hush,
      wind: input.wind,
      ear: this.camera.view.position,
      right: this.camera.right,
      speed: Math.hypot(velocity[0], velocity[2]),
      strike: input.strike,
      tvs: input.tvs,
      giants: this.world.giants.list,
    };
  }

  render(alpha: number): FrameView {
    const input = meadowFrameInput(this.world, alpha);
    if (this.session.playing) this.sound.update(this.soundscape.frame(this.soundInput(input)));
    this.hud.set({ time: input.time, level: this.sound.level(), muted: this.sound.muted, lost: input.hush > 0.5 });
    this.tape.set((performance.now() / 1000) % 1000, input.hush);
    // 렌즈의 빗방울은 바람 시간을 따라가 정적에 함께 멈춘다
    this.screen.set(input.wind.time);
    const view = { camera: this.camera.view, environment: this.world.environment(alpha) };
    this.scene.sync(input, view, this.drawCanvas.height);
    return view;
  }
}

/** 이번 프레임에 그림이 받는 값 */
export function meadowFrameInput(world: MeadowWorld, alpha: number): MeadowFrameInput {
  return {
    time: world.time,
    hush: world.hush(),
    wind: world.windFrame(alpha),
    pusher: world.grassPusher(alpha),
    strike: world.lightning.current,
    flash: world.lightningFlash(),
    tvs: world.skyTvList(),
    giants: world.giantPoses(),
  };
}
