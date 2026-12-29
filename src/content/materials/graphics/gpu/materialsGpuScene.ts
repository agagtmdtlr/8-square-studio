import { boxGeometry, planeGeometry, sphereGeometry, type Geometry } from '../../../../lib/geometry';
import { quatFromEuler, quatRotateVec3, type Quat, type Vec3 } from '../../../../lib/math/math';
import { UNLIT_MATERIAL, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Node, Scene } from '../../../../lib/scene';
import { installShading, OUTLINE_MATERIAL, PBR_MATERIAL, TOON_MATERIAL } from '../../../../lib/shading/wgsl';
import { enableRoomEnvironment } from '../../../../lib/shading/wgsl/environment';
import { SURFACE_KINDS } from '../../../../lib/shading/surfaceKinds';
import { CanvasTexture } from '../../../../lib/texture';
import type { CameraView } from '../../../../runtime/frame';
import { cushionGeometry, cushionHeight, cushionHit, EYE } from '../../cushion';
import { jellyIdle, JellySpring, pickRay, squashMatrix } from '../../jelly';
import { SampleControls, type SampleTarget } from '../../sampleControls';
import { CATHODE_SHELL } from '../../shaders/constants';
import { LABEL_DROP, LABEL_SIZE, labelRowV, labelScale, layoutFor, MATERIAL_STYLES, type MaterialStyleId } from '../../styles';
import { SampleTurns, TURN } from '../../turn';
import { LABEL_ART_SIZE, paintMaterialLabels } from '../labelArt';
import { EYES, type Rgb } from '../look';
import { MATERIALS_TYPES } from './materialTypes';

/** 진흙(Clay Blank) 빛: 프레임 빛으로 넘긴다 (`materialsView`) */
export const CLAY_LIGHT: { readonly lightColor: Vec3; readonly skyColor: Vec3; readonly groundColor: Vec3 } = {
  lightColor: [1.2, 1.18, 1.14],
  skyColor: [0.32, 0.33, 0.36],
  groundColor: [0.12, 0.12, 0.13],
};

/**
 * 재질 격자를 순수 WebGPU 길(docs/plans/webgpuPort.md 단계 6)의 scene 데이터로 둔다.
 * 샘플 노드 아래에 몸(뭉게 쿠션)·눈·장식을 달고, 샘플이 돈다. 재질 식은 `materialTypes.ts`(WGSL), 공용 툰·윤곽·PBR은 `lib/shading/wgsl`.
 * 반투명 몸(Frosted·Jelly)은 뒷배경 읽기(`readsScene`), 티타늄 반사는 방 환경 큐브 맵(`enableRoomEnvironment`)을 쓴다.
 * 끌면 샘플이 제자리에서 돈다 (`SampleControls` → `SampleTurns`). 젤리는 누르는 순간 눌린다.
 * 그리는 차례(`renderOrder`): 몸 1, 반투명 몸 2, 이름표 3.
 */
export class MaterialsGpuScene implements SampleTarget {
  readonly scene = new Scene('materials');
  private readonly cells: Node[] = [];
  private readonly labels: Mesh[] = [];
  private readonly jellyMaterials: Material[] = [];
  private readonly jellyInner = new Node('jelly inner');
  private readonly jelly = new JellySpring();
  private readonly cathode: Material;
  private camera: CameraView | null = null;
  private lastTime = performance.now() / 1000;
  /** 젤리가 도는 중 (도는 힘에 출렁인다) */
  private swinging = false;
  private readonly controls: SampleControls;
  private readonly calm: { readonly matches: boolean };
  /** 돌려 보기 (테스트·디버그에서도 읽는다) */
  readonly turns = new SampleTurns(MATERIAL_STYLES.length);

  /** `labels: false`면 이름표를 빼고 그린다 (그림 그릴 문서가 없는 픽셀 견주기) */
  constructor(
    render: RenderContext,
    private readonly canvas: HTMLCanvasElement,
    options: { readonly labels?: boolean } = {},
  ) {
    installShading(render);
    for (const type of MATERIALS_TYPES) render.materials.register(type);
    const environment = enableRoomEnvironment(render, { size: 128 });
    const body = cushionGeometry();
    const eye = sphereGeometry({ radius: 1, widthSegments: 24, heightSegments: 14 });
    this.cathode = new Material('materials.cathode', { shellScale: CATHODE_SHELL }, 'cathode');
    const bodies: Record<MaterialStyleId, () => Material> = {
      frosted: () => new Material('materials.frosted', {}, 'frosted'),
      quicksand: () => new Material('materials.quicksand', {}, 'quicksand'),
      cathode: () => this.cathode,
      aurora: () => new Material('materials.aurora', {}, 'aurora'),
      sunset: () => new Material('materials.sunset', {}, 'sunset'),
      jelly: () => this.jellyMaterial(new Material('materials.jelly', {}, 'jelly')),
      titanium: () => new Material('materials.titanium', { envMaxLod: environment.maxLod }, 'titanium').setTexture('env', environment.ref),
      clay: () =>
        new Material(PBR_MATERIAL.name, { baseColor: [0.62, 0.62, 0.6], roughness: 0.92, surface: SURFACE_KINDS.clay, metersPerUnit: 4 }, 'clay').define('SURFACE', true),
      toon: () => new Material(TOON_MATERIAL.name, { color: [0.66, 0.87, 0.3], shadeEdges: [0.2, -0.35], shadeLevels: [1, 0.82, 0.62], rim: 0 }, 'toon'),
    };
    for (const { id } of MATERIAL_STYLES) {
      const cell = new Node(id);
      this.build(cell, id, body, eye, bodies[id]());
      this.scene.add(cell);
      this.cells.push(cell);
    }
    if (options.labels !== false) {
      const art = new CanvasTexture(LABEL_ART_SIZE.width, LABEL_ART_SIZE.height, (g) => paintMaterialLabels(g), { colorSpace: 'srgb' });
      const material = new Material('materials.label', {}, 'labels').setTexture('map', art);
      MATERIAL_STYLES.forEach((_, index) => {
        const mesh = new Mesh(labelGeometry(index), material, 'label');
        mesh.renderOrder = 3;
        this.scene.add(mesh);
        this.labels.push(mesh);
      });
    }
    render.addScene(this.scene);
    this.controls = new SampleControls(canvas, this);
    this.calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  }

  /** 화면 비율에 맞춰 자리를 놓고, 샘플을 돌리고, 젤리 스프링을 푼다. 그리기 전에 부른다 */
  sync(camera: CameraView, aspect: number): void {
    this.camera = camera;
    this.place(aspect);
    const t = performance.now() / 1000;
    this.turns.advance(Math.min(Math.max(t - this.lastTime, 0), MAX_FRAME), (i) => idlePose(i, this.calm.matches ? 0 : t));
    this.cells.forEach((cell, i) => cell.setQuaternion(this.turns.pose(i)).setScale(this.turns.size(i)));
    const width = this.canvas.clientWidth;
    this.cathode.set('devicePixelRatio', width > 0 ? this.canvas.width / width : 1);
    this.updateJelly(t - this.lastTime, t);
    this.lastTime = t;
  }

  dispose(): void {
    this.controls.dispose();
  }

  /** 화면 점에 있는 샘플 (몸을 반지름 1 구로 본다). 없으면 null */
  hit(clientX: number, clientY: number): number | null {
    return this.touch(clientX, clientY)?.index ?? null;
  }

  press(index: number | null, clientX: number, clientY: number): void {
    if (index === JELLY) this.jelly.press(this.touch(clientX, clientY)?.local ?? [0, 0, 1]);
  }

  grab(index: number | null): void {
    this.turns.grab(index);
    this.swinging = index === null || index === JELLY;
  }

  drag(dx: number, dy: number): void {
    this.turns.drag(dx, dy);
    if (this.swinging) this.swing(dx, dy);
  }

  release(vx: number, vy: number): void {
    this.turns.release(vx, vy);
    this.swinging = false;
  }

  /** 처음 자세로. 젤리는 거듭 누르며 노는 샘플이라 빈 곳을 두 번 눌러야 돌아온다 */
  doubleTap(index: number | null): void {
    if (index !== JELLY) this.turns.home(index);
  }

  pressable(index: number): boolean {
    return index === JELLY;
  }

  private jellyMaterial(material: Material): Material {
    this.jellyMaterials.push(material.define('JELLY', true));
    return material;
  }

  private place(aspect: number): void {
    const { centers, halfHeight } = layoutFor(aspect);
    const height = this.canvas.clientHeight;
    const scale = height > 0 ? labelScale(height / (2 * halfHeight)) : 1;
    centers.forEach(([x, y, z], i) => {
      this.cells[i].setPosition(x, y, z);
      this.labels[i]?.setPosition(x, y - LABEL_DROP, z).setScale(scale);
    });
  }

  private build(cell: Node, id: MaterialStyleId, body: Geometry, eye: Geometry, material: Material): void {
    const mesh = new Mesh(body, material, `${id} body`);
    mesh.renderOrder = id === 'frosted' || id === 'jelly' ? 2 : 1;
    cell.add(mesh);
    if (id === 'toon') {
      cell.add(new Mesh(body, new Material(OUTLINE_MATERIAL.name, { thickness: 6, ink: [0.36, 0.14, 0.72], recede: 0.12 }, 'toon ink').define('RECEDE', true), 'toon ink'));
    }

    const inner = id === 'jelly' ? this.jellyInner : cell;
    if (id === 'jelly') cell.add(this.jellyInner);

    // 눈: 눌린 자국 바닥에 납작하게 앉는다. 젤리의 눈은 몸 속에 있다
    const eyeMaterial = glowColor(EYES[id], `${id} eyes`);
    // Cathode는 거리장으로 그려 자국이 없으니 겉에 붙인다
    const front = cushionHeight(EYE.x, EYE.y) - (id === 'jelly' ? 0.16 : id === 'cathode' ? 0 : EYE.depth);
    for (const x of [-EYE.x, EYE.x]) inner.add(new Mesh(eye, eyeMaterial, `${id} eye`).setPosition(x, EYE.y, front).setScale(0.08, 0.095, 0.022));

    if (id === 'frosted') {
      // 몸 속에 세워 어느 각도에서도 몸 밖으로 나오지 않고 흐리게 비친다
      const bar = boxGeometry({ width: 0.2, height: 0.62, depth: 0.1 });
      const colors: Rgb[] = [
        [1, 0.45, 0.6],
        [1, 0.9, 0.35],
        [0.4, 0.9, 0.7],
        [0.95, 0.95, 1],
      ];
      colors.forEach((color, i) => cell.add(new Mesh(bar, glowColor(color, 'frosted bar'), 'frosted bar').setPosition((i - (colors.length - 1) / 2) * 0.36, -0.2, -0.05)));
    }
    if (id === 'jelly') {
      const core = new Mesh(sphereGeometry({ radius: 0.36, widthSegments: 32, heightSegments: 20 }), glowColor([1, 0.8, 0.25], 'jelly core'), 'jelly core');
      inner.add(core.setPosition(0, -0.14, 0).setScale(1, 0.92, 0.6));
    }
  }

  private updateJelly(seconds: number, t: number): void {
    this.jelly.advance(seconds);
    const idle = jellyIdle(t);
    for (const material of this.jellyMaterials) {
      material.set('jellyIdle', idle).set('jellyAmount', this.jelly.amount).set('jellyAxis', this.jelly.axis);
    }
    // 속 물체·눈: 쉴 때 출렁임 다음 눌림 (행 우선 3 × 3을 열 우선 4 × 4로)
    const both = multiply3(squashMatrix(this.jelly.axis, this.jelly.amount), squashMatrix([0, 1, 0], idle));
    this.jellyInner.setLocalMatrix([both[0], both[3], both[6], 0, both[1], both[4], both[7], 0, both[2], both[5], both[8], 0, 0, 0, 0, 1]);
  }

  /** 도는 축을 따라 납작해져 옆으로 부푼다: 많이 돌수록 크게 */
  private swing(dx: number, dy: number): void {
    const length = Math.hypot(dx, dy);
    if (length === 0) return;
    const axis = this.toBody(JELLY, [dy / length, dx / length, 0]);
    this.jelly.press(axis, Math.min(length * TURN.sensitivity * SWING, SWING_LIMIT));
  }

  /** 월드 방향을 샘플 `index`의 몸 좌표로 */
  private toBody(index: number, v: Vec3): Vec3 {
    const q = this.cells[index].quaternion;
    const inverse: Quat = [-q[0], -q[1], -q[2], q[3]];
    return quatRotateVec3(inverse, v);
  }

  /** 화면 점에서 쏜 광선이 처음 닿는 샘플과 닿은 점 (몸 좌표) */
  private touch(clientX: number, clientY: number): { index: number; local: Vec3 } | null {
    const camera = this.camera;
    const rect = this.canvas.getBoundingClientRect();
    if (!camera || rect.width <= 0 || rect.height <= 0) return null;
    const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
    const ray = pickRay(camera, ndcX, ndcY, rect.width / rect.height);
    // 샘플끼리는 화면에서 겹치지 않아 처음 닿는 것이 답이다
    for (let index = 0; index < this.cells.length; index++) {
      const [x, y, z] = this.cells[index].position;
      const size = this.turns.size(index);
      const eye = this.toBody(index, [(camera.position[0] - x) / size, (camera.position[1] - y) / size, (camera.position[2] - z) / size]);
      const local = cushionHit(eye, this.toBody(index, ray));
      if (local) return { index, local };
    }
    return null;
  }
}

/** 젤리의 자리 (누르면 눌린다) */
const JELLY = MATERIAL_STYLES.findIndex((style) => style.id === 'jelly');
/** 한 프레임에 풀 시간의 한도 (탭을 다녀온 뒤 한꺼번에 풀지 않게) */
const MAX_FRAME = 1 / 15;
/** 젤리가 도는 각(라디안)마다 받는 눌림 속도와 한 번의 한도 */
const SWING = 2;
const SWING_LIMIT = 0.5;

/** 가만히 둔 샘플 `index`의 자세: 좌우 25도쯤 천천히 흔들린다. `t`는 초 */
function idlePose(index: number, t: number): Quat {
  return quatFromEuler(0, Math.sin(t * 0.6 + index) * 0.44, Math.sin(t * 0.4 + index * 1.7) * 0.06 + 0.1);
}

/** 빛 없이 화면 색(sRGB) 하나 */
function glowColor(color: Rgb, label: string): Material {
  return new Material(UNLIT_MATERIAL.name, { color }, label);
}

/** 행 우선 3 × 3 곱 a · b */
function multiply3(a: readonly number[], b: readonly number[]): number[] {
  const out: number[] = [];
  for (let r = 0; r < 3; r++) for (let c = 0; c < 3; c++) out.push(a[r * 3] * b[c] + a[r * 3 + 1] * b[3 + c] + a[r * 3 + 2] * b[6 + c]);
  return out;
}

/** 이름표 판: 그림의 자기 줄만 읽는다 */
function labelGeometry(index: number): Geometry {
  const plane = planeGeometry({ width: LABEL_SIZE.width, height: LABEL_SIZE.height });
  const [v0, v1] = labelRowV(index);
  const uvs = plane.attribute('uv');
  for (let k = 0; k < uvs.count; k++) uvs.set(k, 1, uvs.get(k, 1) > 0.5 ? v1 : v0);
  return plane;
}
