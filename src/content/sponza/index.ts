import type { Environment, FrameView } from '../../runtime/frame';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import { ClickToPlay } from '../../runtime/ui/clickToPlay';
import { PlayScreen } from '../../runtime/ui/playScreen';
import { assetUrl } from '../../lib/assets/assetUrl';
import { FlyCamera } from '../../lib/camera/flyCamera';
import { debugControls } from '../../lib/profiler';
import { ScreenPassList } from '../../lib/shading/post';
import type { SponzaGpuScene } from './graphics/gpu/sponzaGpuScene';
import { clothEnabled } from './look';
import { Daytime, startHour, sunAt } from './objects/daytime';
import { startRain, Weather } from './objects/weather';
import { RainSound, type RainSoundFrame } from './sound/rainSound';
import { stageOf } from './stages';
import { SPONZA_PASS_OPTIONS, SPONZA_TUNING, TUNED } from './tuning';
import type { ScreenPass } from '../../lib/render';
import { SoundSwitch } from '../../lib/sound';
import { storageKey } from '../../lib/storage/namespace';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { WeatherBar } from './weatherBar';

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: { scene: typeof import('./graphics/gpu/sponzaGpuScene'); post: typeof import('../../lib/shading/post/gpu') } | null = null;

/** 미리 받기 시작한 모델 (`preload`). 바이트가 커서 한 번 넘기면 놓는다 */
let modelBytes: Promise<ArrayBuffer> | null = null;
const fetchModel = (): Promise<ArrayBuffer> => fetch(assetUrl('sponza/model')).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`sponza/model: ${r.status}`))));
const takeModel = (): Promise<ArrayBuffer> => {
  const bytes = modelBytes ?? fetchModel();
  modelBytes = null;
  return bytes;
};

/** 시작 화면의 조작 안내 */
const CONTROLS: readonly ControlHint[] = [
  [['W', 'A', 'S', 'D'], '이동'],
  [['Q', 'E'], '아래·위로'],
  [['마우스'], '시점 돌리기'],
  [['R'], '맑음 ⇄ 비'],
  [['휠', '[', ']'], '비의 세기'],
  [[',', '.'], '해의 시각'],
  [['M'], '소리 켜고 끄기'],
  [['Esc'], '일시 정지'],
];

/** 후처리 모듈 하나 */
interface SponzaPass extends ScreenPass {
  tick?(time: { clock: number; scene: number }): void;
}

/**
 * 그래픽스 데모로 널리 쓰이는 Crytek Sponza 아트리움을 PBR로 그리고 자유 카메라로 둘러보는 씬 (docs/content/sponza.md).
 * 모델은 Khronos glTF Sponza를 줄여 묶은 리소스 `sponza/model`이다.
 * 순수 WebGPU 길(`SponzaGpuScene`, 편집기 없음)로 그린다 (three 길은 WebGPU 포팅 단계 8b에서 지웠다).
 */
export const sponzaContent: ContentDefinition = {
  id: 'sponza',
  async preload() {
    if (!modelBytes) {
      modelBytes = fetchModel();
      modelBytes.catch(() => undefined); // 실패는 장면이 받아 알린다
    }
    if (!gpuGraphics) {
      const [scene, post] = await Promise.all([import('./graphics/gpu/sponzaGpuScene'), import('../../lib/shading/post/gpu')]);
      gpuGraphics = { scene, post };
    }
  },
  create(ctx) {
    return new SponzaContent(ctx);
  },
};

/** 자유 카메라 값 (모델 단위는 미터) */
export const SPONZA_FLY = { speed: 4, acceleration: 5, near: 0.05 };
/** 카메라 먼 면 (미터). 아트리움 전체가 30m 남짓이다 */
const FAR = 120;
/** 시작 자리: 아트리움 한쪽 끝, 사람 눈높이에서 긴 쪽(+X)을 본다 */
export const SPONZA_START = { position: [-11, 1.7, -0.4] as [number, number, number], yaw: -Math.PI / 2, pitch: 0.08 };

/**
 * 후처리를 쓰는지: 주소에 `?post=off`를 붙이면 스크린 패스 없이 예전처럼 재질 안에서 ACES로 톤 매핑해 캔버스에 바로 그린다
 * (HDR 카메라를 켜고 끈 화면·프레임 시간 견주기).
 */
export function postEnabled(search = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).get('post') !== 'off';
}

/** 지금 튜닝 값으로 HDR 카메라를 쓰는지 (체인에 있고 켜져 있다). 그러면 재질은 톤 매핑하지 않은 밝기를 낸다 */
export function hdrActive(chain: readonly string[], hdrCameraEnabled: boolean, post = true): boolean {
  return post && hdrCameraEnabled && chain.includes('hdrCamera');
}

/** 엔진 환경: 해와 둘레 빛은 장면이 대기산란 하늘에서 정해 덮는다 (`SponzaGpuScene.sync`) */
export function sponzaEnvironment(): Environment {
  return {
    lightDirection: sunAt(TUNED.environment.startHour),
    lightColor: [1, 1, 1],
    skyColor: [0.4, 0.55, 0.8],
    groundColor: [0.4, 0.35, 0.3],
    background: [0.36, 0.58, 0.9],
  };
}

class SponzaContent implements ContentInstance {
  private readonly controls: WalkFlyControls;
  private readonly camera: FlyCamera;
  /** gpu 길 장면 (천을 `advance`로 움직인다) */
  private readonly sponza: SponzaGpuScene;
  private readonly passes: ScreenPassList<SponzaPass>;
  private hdr = false;
  /** 렌더링 단계 보기 (`?stage=`, docs/content/tech.md). 평소에는 없다 */
  private readonly stage = stageOf();
  private readonly weather = new Weather(this.stage?.rain ?? startRain());
  private readonly daytime = new Daytime(startHour());
  private readonly sound: SoundSwitch<RainSoundFrame, RainSound>;
  readonly loaded: Promise<void>;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(ctx: RuntimeContext) {
    const graphics = ctx.graphics;
    // 시작·멈춤 화면과 나는 조작 (앞뒤·옆·위아래 Q/E·Shift·시점)
    if (this.stage) ctx.own(new ClickToPlay(ctx.session, ctx.canvas));
    else {
      ctx.own(new PlayScreen(ctx.session, undefined, CONTROLS));
      ctx.own(new WeatherBar(this.weather, this.daytime, ctx.session));
    }
    this.sound = ctx.own(new SoundSwitch(ctx.session, storageKey('gameblog.sponza.sound'), (context) => new RainSound(context)));
    this.controls = ctx.own(new WalkFlyControls(ctx));
    const start = this.stage?.view ?? SPONZA_START;
    this.camera = new FlyCamera(start.position, SPONZA_FLY);
    this.camera.yaw = start.yaw;
    this.camera.pitch = start.pitch;
    const render = graphics.renderContext;
    if (!gpuGraphics || !render) throw new Error('sponza: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    const scene = new gpuGraphics.scene.SponzaGpuScene(render, {
      source: takeModel,
      decode: gpuGraphics.scene.decodeImage,
      cloth: clothEnabled(),
      stage: this.stage,
      onError: ctx.onError,
    });
    this.sponza = scene;
    this.loaded = scene.ready;
    ctx.own({ dispose: () => scene.dispose() });
    this.passes = new ScreenPassList<SponzaPass>(gpuGraphics.post.standaloneGpuPassFactories(TUNED), false);
    // HDR 카메라를 쓰면 재질은 톤 매핑하지 않은 밝기(HDR)를 낸다 (톤 없음 2), 안 쓰면 ACES(0)
    const setTone = (hdr: boolean) => {
      render.tone = { kind: hdr ? 2 : 0 };
    };

    // 후처리: 순서는 튜닝 `post.chain`(처음 블룸 → HDR 카메라). 편집기에서 바꾸면 새 순서로 다시 넘긴다 (빠진 모듈은 엔진이 지운다).
    const post = this.stage ? this.stage.post.length > 0 : postEnabled();
    // 디버그 패널 `url` 줄: `?post=off`·`?cloth=off`를 바꿔 다시 불러온다 (docs/lib/profiler/debugPanel.md "디버그 패널")
    debugControls.flag({ param: 'post', on: post });
    debugControls.flag({ param: 'cloth', on: new URLSearchParams(location.search).get('cloth') !== 'off' });
    const chain = () => {
      const names = this.stage?.post ?? (post ? TUNED.post.chain : []);
      for (const name of SPONZA_PASS_OPTIONS) SPONZA_TUNING.setActive(name, names.includes(name));
      return this.passes.update(names);
    };
    // HDR 카메라를 쓰면 재질은 톤 매핑하지 않은 밝기(HDR)를 내고 노출·톤은 HDR 카메라가 맡는다. 안 쓰면 예전처럼 재질이 ACES로 누른다.
    const applyTone = () => {
      this.hdr = hdrActive(this.stage?.post ?? TUNED.post.chain, TUNED.hdrCamera.enabled, post);
      setTone(this.hdr);
    };
    ctx.own(this.passes);
    graphics.setScreenPasses(chain());
    applyTone();
    ctx.own(
      SPONZA_TUNING.onChange(() => {
        graphics.setScreenPasses(chain());
        applyTone();
      }, 'post', 'chain'),
    );
    ctx.own(SPONZA_TUNING.onChange(() => (this.daytime.target = TUNED.environment.startHour), 'environment', 'startHour'));
    ctx.own(SPONZA_TUNING.onChange(applyTone, 'hdrCamera', 'enabled'));
    this.debug = { camera: this.camera, weather: this.weather, daytime: this.daytime, sponza: this.sponza, passes: this.passes };
  }

  beforeStep(): void {
    const { forward, strafe, rise, fast, lookX, lookY } = this.controls.read();
    this.camera.applyLook(lookX, lookY);
    this.camera.steer(forward, strafe, rise, fast);
  }

  fixedStep(dt: number): void {
    this.camera.fixedStep(dt);
  }

  update(seconds: number): void {
    this.sponza.advance(seconds);
    this.weather.advance(seconds);
    this.daytime.advance(seconds);
    // 자동 노출 적응·필름 그레인은 일시 정지해도 흐르는 실제 시계를 따른다.
    this.passes.tick({ clock: (performance.now() / 1000) % 1000, scene: this.sponza.seconds });
  }

  render(alpha: number): FrameView {
    const view = this.camera.view(alpha, TUNED.environment.fovDegrees, FAR);
    const frame: FrameView = {
      camera: view,
      environment: this.stage ? { ...sponzaEnvironment(), background: [0, 0, 0] } : sponzaEnvironment(),
    };
    this.sponza.sync(frame, this.hdr, this.weather, this.daytime.sun);
    this.sound.update({ rain: this.weather.rain, wet: this.weather.wet, openness: this.sponza.shelter?.openness(view.position) ?? 1 });
    return frame;
  }
}
