import { planeGeometry } from '../../../lib/geometry';
import { findAssetUrl } from '../../../lib/assets/assetUrl';
import type { RenderContext } from '../../../lib/render';
import { Material, Mesh, Scene } from '../../../lib/scene';
import { installShading } from '../../../lib/shading/wgsl';
import { ImageTexture } from '../../../lib/texture';
import type { FrameView } from '../../../runtime/frame';
import { ROOM_MATERIAL } from './roomMaterial';
import { LAYOUTS, SCREENS, roomView, screenMatrix, type RoomShape, type RoomView } from './roomLayout';

/**
 * 첫 화면 (docs/content/home/studio.md): 사용자의 방 사진 책상 위에 큐브 글자가 서 있다. 글자는 미리 렌더링해 사진에 구웠고
 * (바탕·틈 빛·모니터가 보이는 자리의 세 겹), 여기서 틈 빛의 박자와 모니터 속 그림, 캐릭터의 눈을 움직인다.
 */

/** 모니터마다 돌려 보여 줄 작품 그림 (리소스 이름). 바꾸려면 이 목록만 고친다 */
export const SCREEN_WORKS: readonly (readonly string[])[] = [
  ['preview/rainforest', 'preview/overgrown', 'preview/tropical-shore'],
  ['preview/planet', 'preview/meadow', 'preview/sponza'],
];

/** 그림 하나를 보여 주는 시간과 섞이는 시간 (초) */
const HOLD = 9;
const FADE = 1.6;
const LAYERS = ['plate', 'glow', 'vis'] as const;

async function loadImage(id: string, colorSpace: 'srgb' | 'linear' = 'srgb'): Promise<ImageTexture | null> {
  const url = findAssetUrl(id);
  if (!url) return null;
  const img = new Image();
  img.crossOrigin = 'anonymous';
  img.src = url;
  try {
    await img.decode();
  } catch {
    return null;
  }
  return new ImageTexture(img, { colorSpace, flipY: false, label: id });
}

export class RoomGpuScene {
  readonly scene = new Scene('studio-room');
  private readonly material: Material;
  private readonly mesh: Mesh;
  private shape: RoomShape | null = null;
  private readonly works: (ImageTexture | null)[][] = SCREEN_WORKS.map(() => []);
  private time = 0;
  private strength = 0;
  private readonly look: [number, number] = [0, 0];
  private tapAge = 99;

  /** `onMissing`: 그림을 받지 못했을 때 (HTML 제목을 되살린다) */
  constructor(render: RenderContext, private readonly onMissing: () => void) {
    installShading(render);
    render.materials.register(ROOM_MATERIAL);
    this.material = new Material(ROOM_MATERIAL.name, {}, 'studio room');
    SCREENS.forEach((corners, s) => {
      const m = screenMatrix(corners);
      for (let r = 0; r < 3; r++) this.material.set(`screen${s}${'abc'[r]}`, m.slice(r * 3, r * 3 + 3));
    });
    this.mesh = new Mesh(planeGeometry({ width: 2, height: 2 }), this.material);
    this.mesh.visible = false;
    this.scene.add(this.mesh);
    render.addScene(this.scene);
    SCREEN_WORKS.forEach((ids, s) => ids.forEach((id, i) => void loadImage(id).then((t) => (this.works[s][i] = t))));
  }

  rest(on: boolean): void {
    this.mesh.visible = !on && this.shape !== null && this.material.texture('plate') !== null;
  }

  tap(at: readonly [number, number]): void {
    this.tapAge = 0;
    this.material.set('tap', [...at]);
  }

  /** `pointer`는 사진 픽셀 좌표 */
  sync(seconds: number, view: RoomView, pointer: readonly [number, number] | null, calm: boolean): void {
    if (view.shape !== this.shape) this.place(view.shape);
    const dt = Math.min(0.1, seconds);
    if (!calm) this.time += dt;
    this.tapAge += dt;
    const { eyes } = LAYOUTS[view.shape];
    const ease = 1 - Math.exp(-dt * 7);
    this.strength += ((pointer ? 1 : 0) - this.strength) * ease;
    // 마우스가 없으면 천천히 둘러본다
    const mid = [(eyes[0][0] + eyes[1][0]) / 2, (eyes[0][1] + eyes[1][1]) / 2];
    let to = [Math.sin(this.time * 0.43) * 0.7 * Math.sign(Math.sin(this.time * 0.17) + 0.4), Math.sin(this.time * 0.29) * 0.35];
    if (pointer) {
      const d = [pointer[0] - mid[0], pointer[1] - mid[1]];
      const far = Math.hypot(d[0], d[1]) + 160;
      to = [d[0] / far, d[1] / far];
    }
    for (const k of [0, 1] as const) this.look[k] += (to[k] - this.look[k]) * ease;
    const m = this.material;
    m.set('view', [view.x, view.y, view.width, view.height]);
    if (pointer) m.set('pointer', [...pointer]);
    m.set('near', this.strength).set('clock', this.time).set('tapAge', this.tapAge).set('look', [...this.look]).set('lid', blink(this.time));
    SCREEN_WORKS.forEach((_, s) => this.show(s));
  }

  private show(s: number): void {
    const ready = this.works[s].filter((t): t is ImageTexture => t != null);
    if (ready.length === 0) return;
    // 두 모니터가 한꺼번에 바뀌지 않게 반 박자 어긋난다
    const t = this.time + s * HOLD * 0.5;
    const n = Math.floor(t / HOLD);
    const a = ready[n % ready.length];
    const b = ready[(n + 1) % ready.length];
    const [w, h] = [SCREENS_ASPECT, 1];
    const cover = (i: ImageTexture): [number, number] => {
      const r = i.width / i.height;
      return r > w / h ? [w / r, 1] : [1, r / w];
    };
    this.material
      .setTexture(`work${s}a`, a)
      .setTexture(`work${s}b`, b)
      .set(`cover${s}`, [...cover(a), ...cover(b)])
      .set(`fade${s}`, ready.length > 1 ? Math.max(0, ((t % HOLD) - (HOLD - FADE)) / FADE) : 0);
  }

  /** 배치의 세 겹을 받아 함께 갈아 끼운다 */
  private place(shape: RoomShape): void {
    this.shape = shape;
    this.mesh.visible = false;
    void Promise.all(LAYERS.map((n) => loadImage(`studio/room-${shape}-${n}`, n === 'vis' ? 'linear' : 'srgb'))).then((maps) => {
      if (this.shape !== shape) return;
      if (maps.some((t) => !t)) return this.onMissing();
      LAYERS.forEach((n, i) => this.material.setTexture(n, maps[i]));
      const { canvas, eyes } = LAYOUTS[shape];
      this.material.set('canvas', [...canvas]).set('eye0', [...eyes[0]]).set('eye1', [...eyes[1]]);
    });
  }

  view(): FrameView {
    return ROOM_VIEW;
  }
}

const SCREENS_ASPECT = 16 / 9;

/** 눈꺼풀이 내려온 정도 (0 뜸, 1 감음). 몇 초마다 한 번, 가끔 두 번 깜빡인다 */
function blink(t: number): number {
  const at = t % 4.7;
  const once = (from: number): number => Math.max(0, 1 - Math.abs(at - from) / 0.09);
  return Math.max(once(3.1), Math.floor(t / 4.7) % 3 === 1 ? once(3.42) : 0);
}

const ROOM_VIEW: FrameView = {
  camera: { position: [0, 0, 3], target: [0, 0, 0], up: [0, 1, 0], fovY: 0.8, near: 0.1, far: 10 },
  environment: { lightDirection: [0, 1, 0], lightColor: [1, 1, 1], skyColor: [1, 1, 1], groundColor: [1, 1, 1], background: [0.05, 0.05, 0.045] },
};

export { roomView };
