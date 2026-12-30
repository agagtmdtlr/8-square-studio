import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import type { CameraView, Environment, FrameView } from '../../runtime/frame';
import type { Input } from '../../runtime/input';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { add, cross, normalize, scale, sub, type Vec3 } from '../../lib/math/math';
import type { ScreenPass } from '../../lib/render';
import { ScreenPassList } from '../../lib/shading/post';
import { FaceDeformer } from './deform';
import type { FaceGpuScene, FaceImages } from './graphics/gpu/faceGpuScene';
import { FaceMotion, headMatrix } from './motion';
import { FacePointer } from './press';
import { buildFace, CAMERA_DISTANCE } from './shape';
import { FACE_PASS_OPTIONS, FACE_TUNING, TUNED } from './tuning';

let gpuGraphics: {
  scene: typeof import('./graphics/gpu/faceGpuScene');
  post: typeof import('../../lib/shading/post/gpu');
  images: FaceImages;
} | null = null;

interface FacePass extends ScreenPass {
  tick?(time: { clock: number; scene: number }): void;
}

const SCREEN_TEXT: PlayScreenText = {
  ready: ['얼굴', '눈을 맞추고, 볼을 당기고, 조명을 옮겨 보세요.', '시작하기'],
  paused: ['일시 정지', '버튼을 누르면 이어서 합니다.', '계속하기'],
  over: ['끝났습니다', '버튼을 누르면 처음부터 다시 합니다.', '다시 하기'],
};
const CONTROLS: readonly ControlHint[] = [
  [['마우스 움직이기'], '눈 맞추기'],
  [['얼굴 끌기'], '살 당기기'],
  [['배경 끌기'], '조명 옮기기'],
  [['Space'], '눈 깜빡이기'],
  [['Esc'], '일시 정지'],
];

/** 배경을 화면 끝까지 끌 때 빛이 도는 각 (도) */
const LIGHT_YAW = 95;
const LIGHT_PITCH = 60;
const clamp = (v: number, low: number, high: number): number => Math.min(high, Math.max(low, v));

/** 정면 사진 한 장에서 만든 실시간 얼굴 (docs/content/face.md) */
export const faceContent: ContentDefinition = {
  id: 'face',
  async preload() {
    if (gpuGraphics) return;
    const [scene, post] = await Promise.all([import('./graphics/gpu/faceGpuScene'), import('../../lib/shading/post/gpu')]);
    gpuGraphics = { scene, post, images: await scene.loadFaceImages() };
  },
  create(ctx) {
    return new FaceContent(ctx);
  },
};

export function faceCamera(): CameraView {
  return { position: [0, 0, CAMERA_DISTANCE], target: [0, 0, 0], up: [0, 1, 0], fovY: (TUNED.environment.fovDegrees * Math.PI) / 180, near: 1, far: 40 };
}

/** 끌어 옮긴 각(도)을 더한 빛 */
export function faceEnvironment(yaw = 0, pitch = 0): Environment {
  const e = TUNED.environment;
  const a = ((e.lightYaw + yaw) * Math.PI) / 180;
  const b = ((e.lightPitch + pitch) * Math.PI) / 180;
  return {
    lightDirection: [Math.sin(a) * Math.cos(b), Math.sin(b), Math.cos(a) * Math.cos(b)],
    lightColor: e.lightColor,
    skyColor: [0, 0, 0],
    groundColor: [0, 0, 0],
    background: e.background,
  };
}

/** 화면의 한 점으로 카메라에서 나가는 단위 방향 */
function screenRay(camera: CameraView, x: number, y: number, aspect: number): Vec3 {
  const forward = normalize(sub(camera.target, camera.position));
  const right = normalize(cross(forward, camera.up));
  const half = Math.tan(camera.fovY / 2);
  return normalize(add(forward, add(scale(right, x * half * aspect), scale(cross(right, forward), y * half))));
}

class FaceContent implements ContentInstance {
  private readonly face = new FaceDeformer(buildFace());
  private readonly motion = new FaceMotion();
  private readonly pointer: FacePointer;
  private readonly input: Input;
  private readonly canvas: HTMLCanvasElement;
  private readonly scene: FaceGpuScene;
  private readonly passes: ScreenPassList<FacePass>;
  /** 지금 끄는 것: 살(잡은 점까지의 거리와 자리) 또는 빛 */
  private drag: { kind: 'skin'; depth: number; from: Vec3 } | { kind: 'light'; yaw: number; pitch: number } | null = null;
  private light = { yaw: 0, pitch: 0 };
  private blinkHeld = false;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT, CONTROLS));
    this.pointer = ctx.own(new FacePointer(ctx));
    ctx.own(ctx.session.subscribe(() => this.pointer.clear()));
    this.input = ctx.input;
    this.canvas = ctx.canvas;
    const render = ctx.graphics.renderContext;
    if (!gpuGraphics || !render) throw new Error('face: 그림 코드를 먼저 받아야 한다 (preload)');
    this.scene = new gpuGraphics.scene.FaceGpuScene(render, this.face, gpuGraphics.images);
    this.passes = ctx.own(new ScreenPassList<FacePass>(gpuGraphics.post.standaloneGpuPassFactories(TUNED), false));
    const chain = () => {
      const names = TUNED.post.chain;
      for (const name of FACE_PASS_OPTIONS) FACE_TUNING.setActive(name, names.includes(name));
      return this.passes.update(names);
    };
    ctx.graphics.setScreenPasses(chain());
    ctx.own(FACE_TUNING.onChange(() => ctx.graphics.setScreenPasses(chain()), 'post', 'chain'));
    this.debug = { motion: this.motion, face: this.face, light: this.light };
  }

  beforeStep(): void {
    const blink = this.input.isDown('Space');
    if (blink && !this.blinkHeld) this.motion.blinkNow();
    this.blinkHeld = blink;
    const { hover, start } = this.pointer;
    if (hover) this.motion.lookAt(hover.x, hover.y);
    if (!start || !hover) {
      this.motion.release();
      this.drag = null;
      return;
    }
    const camera = faceCamera();
    const aspect = this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
    if (!this.drag) {
      const ray = screenRay(camera, start.x, start.y, aspect);
      const hit = this.face.pick(camera.position, ray);
      if (hit < 0) this.drag = { kind: 'light', ...this.light };
      else {
        const { rest } = this.face.mesh;
        const from = this.scene.vertex(hit);
        const offset = sub(from, camera.position);
        this.drag = { kind: 'skin', depth: offset[2] / ray[2], from: add(camera.position, scale(ray, offset[2] / ray[2])) };
        this.motion.take([rest[hit * 3], rest[hit * 3 + 1], rest[hit * 3 + 2]]);
      }
    }
    if (this.drag.kind === 'light') {
      const e = TUNED.environment;
      this.light.yaw = clamp(this.drag.yaw + (hover.x - start.x) * LIGHT_YAW, -110 - e.lightYaw, 110 - e.lightYaw);
      this.light.pitch = clamp(this.drag.pitch + (hover.y - start.y) * LIGHT_PITCH, -40 - e.lightPitch, 80 - e.lightPitch);
      return;
    }
    // 끈 만큼을 고개가 돌기 전 방향으로 되돌린다. 살은 조금 앞으로도 딸려 나온다
    const to = add(camera.position, scale(screenRay(camera, hover.x, hover.y, aspect), this.drag.depth));
    const flat = sub(to, this.drag.from);
    const d: Vec3 = [flat[0], flat[1], flat[2] + Math.hypot(flat[0], flat[1]) * 0.35];
    const m = headMatrix(this.motion.yaw, this.motion.pitch, this.motion.roll);
    this.motion.hold = [m[0] * d[0] + m[3] * d[1] + m[6] * d[2], m[1] * d[0] + m[4] * d[1] + m[7] * d[2], m[2] * d[0] + m[5] * d[1] + m[8] * d[2]];
  }

  fixedStep(dt: number): void {
    this.motion.step(dt, TUNED.motion);
  }

  update(): void {
    this.passes.tick({ clock: (performance.now() / 1000) % 1000, scene: this.motion.time });
  }

  render(): FrameView {
    this.face.update(this.motion, TUNED.motion.pullRadius);
    this.scene.sync(this.motion, FaceDeformer.breath(this.motion.time));
    return { camera: faceCamera(), environment: faceEnvironment(this.light.yaw, this.light.pitch) };
  }
}
