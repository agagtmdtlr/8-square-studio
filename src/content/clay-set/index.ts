import { assetUrl } from '../../lib/assets/assetUrl';
import { OrbitCamera } from '../../lib/camera/orbitCamera';
import { fetchClayYouth } from '../../lib/clay';
import { clamp, lerp, mat4LookAt, mat4Multiply, mat4PerspectiveZO, normalize, scale, type Vec3 } from '../../lib/math/math';
import type { ScreenPass } from '../../lib/render';
import { ScreenPassList } from '../../lib/shading/post';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { PointerControls, type Tap } from '../../runtime/controls/pointerControls';
import type { FrameView } from '../../runtime/frame';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import type { ClaySetGpuScene } from './graphics/gpu/claySetGpuScene';
import { hitBox, hitSphere, Lamp, type Project } from './lamp';
import { FILM_CAMERA_BOX, YOUTH_BOX } from './layout';
import { CLAY_SET_PASS_OPTIONS, CLAY_SET_TUNING, TUNED } from './tuning';

const SCREEN_TEXT: PlayScreenText = {
  ready: ['점토 청년의 커피 시간', '작업등을 끌어 점토 세트의 빛을 바꿔 보세요.', '시작하기'],
  paused: ['일시 정지', '버튼을 누르면 이어서 봅니다.', '계속하기'],
  over: ['끝났습니다', '버튼을 누르면 처음부터 다시 합니다.', '다시 하기'],
};
const CONTROLS: readonly ControlHint[] = [
  [['등 끌기'], '빛 옮기기'],
  [['등 누르기'], '전구 색 바꾸기'],
  [['청년 누르기'], '커피 한 모금'],
  [['카메라 누르기'], '스톱모션으로 보기'],
  [['끌기', '바퀴'], '돌려 보기, 다가가기'],
  [['Esc'], '일시 정지'],
];

/** 처음 구도: 세트와 작업등이 함께 보인다. 다가갈수록 청년 얼굴 쪽으로 옮긴다 */
const WIDE_TARGET: Vec3 = [-0.3, 1.1, 0];
const CLOSE_TARGET: Vec3 = [0, 1.02, 0.12];
const WIDE_DISTANCE = 7.5;
const NEAR = 0.4;
const FAR = 40;
/** 갓을 잡는 구: 갓 입에서 목 쪽으로 옮긴 가운데와 반지름 */
const GRIP = { back: 0.2, radius: 0.46 } as const;
const BULBS = ['warm', 'white', 'blue'] as const;
/** 전구 색이 바뀌는 빠르기 (1/초) */
const BULB_FADE = 6;

let gpuGraphics: { scene: typeof import('./graphics/gpu/claySetGpuScene'); post: typeof import('../../lib/shading/post/gpu') } | null = null;

/** 세트와 소품 모델(리소스 `clay-set/set`)을 받는다 */
const fetchSet = (): Promise<ArrayBuffer> =>
  fetch(assetUrl('clay-set/set')).then((r) => (r.ok ? r.arrayBuffer() : Promise.reject(new Error(`clay-set/set: ${r.status}`))));
/** 그림 코드와 함께 미리 받기 시작한 세트. 한 번 쓰고 비운다 */
let earlySet: Promise<ArrayBuffer> | null = null;

type Target = 'lamp' | 'youth' | 'camera';

/** 책상 위 점토 세트에 앉은 청년을 작업등으로 비춰 보는 촬영장 (docs/content/claySet.md) */
export const claySetContent: ContentDefinition = {
  id: 'clay-set',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    earlySet = fetchSet();
    // 실패는 씬이 받아 알린다. 씬을 만들기 전에 실패해도 처리 안 된 오류로 남지 않게 한다
    earlySet.catch(() => {});
    if (gpuGraphics) return;
    const [scene, post] = await Promise.all([import('./graphics/gpu/claySetGpuScene'), import('../../lib/shading/post/gpu')]);
    gpuGraphics = { scene, post };
  },
  create(ctx) {
    return new ClaySetContent(ctx);
  },
};

class ClaySetContent implements ContentInstance {
  private readonly pointer: PointerControls;
  private readonly canvas: HTMLCanvasElement;
  private readonly camera = new OrbitCamera({
    target: WIDE_TARGET, distance: WIDE_DISTANCE, minDistance: 2.6, maxDistance: 11, yaw: 0.2, pitch: 0.13, minPitch: 0.02, maxPitch: 1.2,
  });
  private readonly lamp = new Lamp();
  private readonly layer: ClaySetGpuScene;
  private readonly passes: ScreenPassList<ScreenPass>;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private bulb = 0;
  private color: Vec3 = [...TUNED.lamp.warm] as unknown as Vec3;
  /** 스톱모션: 찍는 사이에는 청년이 멈춰 있다 */
  private stopMotion = false;
  private untilShot = 0;
  private wasPressed = false;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT, CONTROLS));
    this.pointer = ctx.own(new PointerControls(ctx));
    this.canvas = ctx.canvas;
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('clay-set: 그림 코드를 먼저 받아야 한다 (preload)');
    const { scene, post } = gpuGraphics;
    const set = earlySet;
    earlySet = null;
    const layer = new scene.ClaySetGpuScene(ctx.graphics.renderContext, { set: () => set ?? fetchSet(), youth: fetchClayYouth }, ctx.onError);
    this.layer = layer;
    ctx.own({ dispose: () => layer.dispose() });
    ctx.own({ dispose: () => (this.canvas.style.cursor = '') });
    this.passes = ctx.own(
      new ScreenPassList<ScreenPass>({ ...post.standaloneGpuPassFactories(TUNED), depthOfField: () => post.createDepthOfFieldGpu(TUNED.depthOfField, { soft: true }) }, false),
    );
    const chain = () => {
      const names = TUNED.post.chain;
      for (const name of CLAY_SET_PASS_OPTIONS) CLAY_SET_TUNING.setActive(name, names.includes(name));
      return this.passes.update(names);
    };
    ctx.graphics.setScreenPasses(chain());
    ctx.own(CLAY_SET_TUNING.onChange(() => ctx.graphics.setScreenPasses(chain()), 'post', 'chain'));
    this.debug = { camera: this.camera, lamp: this.lamp, layer };
  }

  beforeStep(): void {
    const { dragX, dragY, wheel, tap } = this.pointer.read();
    const pressed = this.pointer.pressed;
    const at = this.pointer.position;
    if (pressed && !this.wasPressed && this.targetAt(pressed) === 'lamp') this.lamp.grab(pressed.x, pressed.y, this.project());
    this.wasPressed = pressed !== null;
    if (!pressed) this.lamp.release();
    if (!this.lamp.dragging) this.camera.drag(dragX, dragY);
    else if (at && (dragX || dragY)) this.lamp.drag(at.x, at.y, this.project());
    this.camera.zoom(wheel);
    if (tap) this.press(this.targetAt(tap));
    this.canvas.style.cursor = this.lamp.dragging ? 'grabbing' : at && !pressed ? { lamp: 'grab', youth: 'pointer', camera: 'pointer', none: '' }[this.targetAt(at) ?? 'none'] : '';
  }

  private press(target: Target | null): void {
    if (target === 'lamp') this.bulb = (this.bulb + 1) % BULBS.length;
    else if (target === 'youth') this.layer.youth.sip();
    else if (target === 'camera') {
      this.stopMotion = !this.stopMotion;
      this.untilShot = 0;
      this.layer.setRolling(this.stopMotion);
    }
  }

  /** 화면의 한 점에 보이는 누를 것 (가까운 것) */
  private targetAt({ x, y }: Tap): Target | null {
    const eye = this.camera.position;
    const ray = this.camera.ray(x, y, TUNED.camera.fovDegrees, this.aspect);
    const head = this.lamp.head;
    const back = this.lamp.direction.map((v, k) => head[k] - v * GRIP.back) as unknown as Vec3;
    const hits: [Target, number | null][] = [
      ['lamp', hitSphere(eye, ray, back, GRIP.radius)],
      ['youth', hitBox(eye, ray, ...YOUTH_BOX)],
      ['camera', hitBox(eye, ray, ...FILM_CAMERA_BOX)],
    ];
    let best: Target | null = null;
    let near = Infinity;
    for (const [target, distance] of hits) if (distance !== null && distance < near) [best, near] = [target, distance];
    return best;
  }

  private get aspect(): number {
    return this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
  }

  /** 지금 카메라로 월드 자리를 화면 자리(NDC)로 */
  private project(): Project {
    const { position, target, up, fovY } = this.camera.view(TUNED.camera.fovDegrees, NEAR, FAR);
    const m = mat4Multiply(mat4PerspectiveZO(fovY, this.aspect, NEAR, FAR), mat4LookAt(position, target, up));
    return ([x, y, z]) => {
      const w = Math.max(m[3] * x + m[7] * y + m[11] * z + m[15], NEAR);
      return [(m[0] * x + m[4] * y + m[8] * z + m[12]) / w, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w];
    };
  }

  update(seconds: number): void {
    this.camera.update(seconds);
    // 다가가면 청년을, 물러나면 등까지 한 화면에 둔다
    const { minDistance } = this.camera.settings;
    this.camera.settings.target = lerp(CLOSE_TARGET, WIDE_TARGET, clamp((this.camera.distance - minDistance) / (WIDE_DISTANCE - minDistance), 0, 1));
    this.lamp.step(seconds);
    this.color = lerp(this.color, TUNED.lamp[BULBS[this.bulb]] as Vec3, 1 - Math.exp(-BULB_FADE * seconds));
    if (this.calm.matches && !this.stopMotion) return;
    if (!this.stopMotion) return this.layer.stepYouth(seconds);
    // 한 장씩: 정한 간격이 차면 그만큼을 한 번에 나아간다
    const shot = 1 / TUNED.motion.framesPerSecond;
    this.untilShot += seconds;
    if (this.untilShot < shot) return;
    const frames = Math.floor(this.untilShot / shot);
    this.untilShot -= frames * shot;
    this.layer.stepYouth(frames * shot);
  }

  render(): FrameView {
    const r = TUNED.room;
    this.layer.placeLamp(this.lamp.head, this.lamp.direction, this.color);
    const focus = this.passes.get('depthOfField') as { setFocus?(near: number, far: number): void } | undefined;
    const range = TUNED.depthOfField.range;
    focus?.setFocus?.(Math.max(NEAR, this.camera.distance - range), this.camera.distance + range);
    return {
      camera: this.camera.view(TUNED.camera.fovDegrees, NEAR, FAR),
      environment: {
        lightDirection: normalize(r.rimDirection as Vec3),
        lightColor: scale(r.rimColor as Vec3, r.rimStrength),
        skyColor: r.sky,
        groundColor: r.ground,
        background: r.background,
      },
    };
  }
}
