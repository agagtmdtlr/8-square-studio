import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import type { FrameView } from '../../runtime/frame';
import { WalkFlyControls } from '../../runtime/controls/walkFlyControls';
import { PlayScreen, WALK_SCREEN_TEXT, type PlayScreenText } from '../../runtime/ui/playScreen';
import { FlyCamera } from '../../lib/camera/flyCamera';
import type { Vec3 } from '../../lib/math/math';
import { debugControls } from '../../lib/profiler';
import type { ScreenPass } from '../../lib/render';
import { stageName } from '../../lib/stageView';
import { ScreenPassList } from '../../lib/shading/post';
import { FlowBrush, rayThrough } from './brush';
import { ControlBar, FLOW_CONTROLS } from './controlBar';
import { FIELD_SHAPES, FieldSequence } from './fields';
import { LifecycleOverlay } from './lifecycleOverlay';
import type { FlowFieldGpuScene } from './graphics/gpu/flowFieldGpuScene';
import { stageShape } from './stages';
import { FLOW_FIELD_TUNING, FLOW_PASS_OPTIONS, TUNED } from './tuning';
import { WheelNotches } from './wheel';

/** [ ] 키 한 번에 바뀌는 자유도 */
const FREEDOM_STEP = 0.05;
/** 멈춘 화면에서 자유도를 바꾼 뒤 흐르는 시간 (초) */
const SHOW_SECONDS = 4;

const SCREEN_TEXT: PlayScreenText = {
  ...WALK_SCREEN_TEXT,
  ready: ['흐르는 빛', '빛의 흐름이 모양을 그립니다. 휠을 굴려 모양을 바꿔 보세요.', '시작하기'],
};

/** 그림 코드 (`preload`가 받는다) */
let gpuGraphics: { scene: typeof import('./graphics/gpu/flowFieldGpuScene'); post: typeof import('../../lib/shading/post/gpu') } | null = null;

/**
 * 3D 벡터 필드를 타고 흐르는 빛 파티클 (docs/content/flowField.md). 필드(`lib/vectorField`)를 GPU에 올리고
 * 컴퓨트 패스(`lib/particles`)가 파티클마다 제자리의 벡터를 읽어 옮긴다. 주전자·토끼·얼굴의 표면을 따라가는 필드와 회오리·고리·난류·끌개가 차례로 바뀐다.
 */
export const flowFieldContent: ContentDefinition = {
  id: 'flow-field',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    if (!gpuGraphics) {
      const [scene, post] = await Promise.all([import('./graphics/gpu/flowFieldGpuScene'), import('../../lib/shading/post/gpu')]);
      gpuGraphics = { scene, post };
    }
  },
  create(ctx) {
    return new FlowFieldContent(ctx);
  },
};

/** 시작 자리: 필드 상자 바깥에서 가운데를 조금 내려다본다 */
export const startCamera = (): FlyCamera => {
  const stage = stageName();
  // 단계 보기는 결이 보이게 다가간다
  const near = stage !== null && stageShape(stage) === 'teapot';
  const camera = new FlyCamera(near ? [0, 2, 17] : [0, 3.5, 32], { speed: 12 });
  camera.pitch = -0.1;
  return camera;
};

/** 단계 보기에서는 보여 줄 모양을 미리 다 구워 단계마다 같은 때에 모이게 한다 (`stages.ts`) */
function startFields(): FieldSequence {
  const stage = stageName();
  const fields = new FieldSequence(stage === null ? 0 : FIELD_SHAPES.findIndex((shape) => shape.name === stageShape(stage)));
  if (stage !== null) fields.finish();
  return fields;
}

/** 이번 프레임의 카메라와 배경 */
export function flowFieldView(camera: FlyCamera, alpha: number): FrameView {
  const e = TUNED.environment;
  return {
    camera: camera.view(alpha, e.fovDegrees, 200),
    environment: { lightDirection: [0, 1, 0], lightColor: [1, 1, 1], skyColor: [0, 0, 0], groundColor: [0, 0, 0], background: e.background },
  };
}

class FlowFieldContent implements ContentInstance {
  private readonly controls: WalkFlyControls;
  private readonly camera = startCamera();
  private readonly fields = startFields();
  private readonly scene: FlowFieldGpuScene;
  private readonly lifecycle: LifecycleOverlay;
  private readonly bar: ControlBar;
  private readonly brush = new FlowBrush();
  private readonly wheel = new WheelNotches();
  /** 창 안의 포인터 (-1~1, 위가 +). 아직 움직이지 않았으면 없다 */
  private pointer: readonly [number, number] | null = null;
  private buttons = 0;
  /** 멈춰 있어도 더 흐를 시간 (초) */
  private showing = 0;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(private readonly ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT, FLOW_CONTROLS));
    this.controls = ctx.own(new WalkFlyControls(ctx));
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('flow-field: gpu 길의 그림 코드를 먼저 받아야 한다 (preload)');
    const scene = new gpuGraphics.scene.FlowFieldGpuScene(ctx.graphics.renderContext, this.fields);
    this.scene = scene;
    scene.arrowSlice = stageName() === 'arrows';
    this.bar = ctx.own(new ControlBar(ctx.session, this.fields));
    const lifecycle = ctx.own(new LifecycleOverlay(scene.particles));
    this.lifecycle = lifecycle;
    ctx.own(debugControls.slider({ name: 'freedom', min: 0, max: 1, step: 0.01, get: () => TUNED.flow.freedom, set: (value) => this.setFreedom(value) }));
    ctx.own(debugControls.toggle('particle lifecycle', () => lifecycle.on, (on) => (lifecycle.on = on)));
    ctx.own(debugControls.toggle('field arrows', () => scene.arrowsVisible, (on) => (scene.arrowsVisible = on)));

    const passes = ctx.own(new ScreenPassList<ScreenPass>(gpuGraphics.post.standaloneGpuPassFactories(TUNED), false));
    const applyChain = () => {
      const names = TUNED.post.chain;
      for (const name of FLOW_PASS_OPTIONS) FLOW_FIELD_TUNING.setActive(name, names.includes(name));
      ctx.graphics.setScreenPasses(passes.update(names));
    };
    applyChain();
    ctx.own(FLOW_FIELD_TUNING.onChange(applyChain, 'post', 'chain'));

    const onKey = (event: KeyboardEvent) => {
      if (!ctx.session.playing) return;
      if (event.code === 'BracketLeft') this.setFreedom(TUNED.flow.freedom - FREEDOM_STEP);
      if (event.code === 'BracketRight') this.setFreedom(TUNED.flow.freedom + FREEDOM_STEP);
      if (event.repeat) return;
      if (event.code === 'Space') this.fields.turn(1);
      const digit = /^Digit([1-9])$/.exec(event.code);
      if (digit && Number(digit[1]) <= FIELD_SHAPES.length) this.fields.pick(Number(digit[1]) - 1);
      if (event.code === 'KeyF') scene.arrowsVisible = !scene.arrowsVisible;
      if (event.code === 'KeyG') lifecycle.on = !lifecycle.on;
    };
    window.addEventListener('keydown', onKey);
    ctx.own(() => window.removeEventListener('keydown', onKey));
    this.listenPointer();
    this.debug = { camera: this.camera, fields: this.fields, scene };
  }

  /** 자유도를 바꾼다. 멈춘 화면에서 패널로 바꾸면 달라진 흐름이 보이게 잠깐 흐른다 */
  private setFreedom(value: number): void {
    FLOW_FIELD_TUNING.set('flow', 'freedom', Math.round(Math.min(1, Math.max(0, value)) * 100) / 100);
    this.showing = SHOW_SECONDS;
  }

  /** 마우스 자리와 단추, 휠을 듣는다. 단추와 휠은 플레이 중에만 쓴다 (시작 화면의 단추를 누를 때 흩어지지 않게) */
  private listenPointer(): void {
    const { ctx } = this;
    const listen = <K extends 'mousemove' | 'mousedown' | 'mouseup' | 'contextmenu' | 'wheel'>(type: K, handler: (event: WindowEventMap[K]) => void) => {
      window.addEventListener(type, handler);
      ctx.own(() => window.removeEventListener(type, handler));
    };
    const read = (event: MouseEvent) => {
      this.pointer = [(event.clientX / window.innerWidth) * 2 - 1, 1 - (event.clientY / window.innerHeight) * 2];
      this.buttons = ctx.session.playing ? event.buttons : 0;
    };
    listen('mousemove', read);
    listen('mousedown', read);
    listen('mouseup', read);
    // Ctrl+휠은 브라우저의 확대다
    listen('wheel', (event) => {
      if (!ctx.session.playing || event.ctrlKey) return;
      const notches = this.wheel.add(event, window.devicePixelRatio);
      if (notches !== 0) this.fields.turn(notches);
    });
    listen('contextmenu', (event) => {
      if (ctx.session.playing) event.preventDefault();
    });
  }

  /** 포인터가 가리키는 시선. 포인터를 잠갔으면 화면 한가운데 */
  private pointerRay(): Vec3 | null {
    const { look, right } = this.camera;
    if (this.ctx.input.isPointerLocked) return look;
    if (!this.pointer) return null;
    return rayThrough(...this.pointer, look, right, (TUNED.environment.fovDegrees * Math.PI) / 180, window.innerWidth / window.innerHeight);
  }

  beforeStep(): void {
    const { forward, strafe, rise, fast, lookX, lookY } = this.controls.read();
    this.camera.applyLook(lookX, lookY);
    this.camera.steer(forward, strafe, rise, fast);
  }

  fixedStep(dt: number): void {
    this.camera.fixedStep(dt);
  }

  /** 흐름은 프레임 시간으로 간다. 시작 화면 뒤에서도 흐르고, 일시 정지하면 멈춘다 */
  update(seconds: number): void {
    if (this.ctx.session.phase === 'paused' && this.showing <= 0) return;
    this.showing = Math.max(0, this.showing - seconds);
    this.fields.step(seconds, TUNED.flow.blendSeconds, TUNED.flow.holdSeconds, TUNED.flow.pickSeconds);
    this.bar.update();
    this.scene.particles.brush = this.brush.step(seconds, this.camera.position, this.pointerRay(), this.buttons, TUNED.brush);
    this.scene.advance(seconds);
    this.lifecycle.update(seconds);
  }

  render(alpha: number): FrameView {
    this.scene.sync();
    return flowFieldView(this.camera, alpha);
  }
}
