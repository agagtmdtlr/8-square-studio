import { boxGeometry, capsuleGeometry, mergeGeometries, planeGeometry, roundedBoxGeometry, sphereGeometry, type Geometry } from '../../../../lib/geometry';
import { dot, quatFromEuler, quatRotateVec3, type Quat, type Vec3 } from '../../../../lib/math/math';
import { UNLIT_MATERIAL, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Node, Scene } from '../../../../lib/scene';
import { installShading, OUTLINE_MATERIAL, PBR_MATERIAL, TOON_MATERIAL } from '../../../../lib/shading/wgsl';
import { enableRoomEnvironment } from '../../../../lib/shading/wgsl/environment';
import { SURFACE_KINDS } from '../../../../lib/shading/surfaceKinds';
import { CanvasTexture } from '../../../../lib/texture';
import type { CameraView } from '../../../../runtime/frame';
import { jellyIdle, JellySpring, pickRay, raySphere, squashMatrix } from '../../jelly';
import { SampleControls, type SampleTarget } from '../../sampleControls';
import { CATHODE_SHELL } from '../../shaders/constants';
import { cellCenter, CUBE_RADIUS, CUBE_SIZE, LABEL_SIZE, labelCenter, labelRowV, MATERIAL_STYLES, type MaterialStyle, type MaterialStyleId } from '../../styles';
import { SampleTurns, TURN } from '../../turn';
import { LABEL_ART_SIZE, paintMaterialLabels } from '../labelArt';
import { EYES, SHELL_SCALE, SHELLS, type Rgb } from '../look';
import { MATERIALS_TYPES } from './materialTypes';

/** 진흙(Clay Blank) 빛: 프레임 빛으로 넘긴다 (`materialsView`) */
export const CLAY_LIGHT: { readonly lightColor: Vec3; readonly skyColor: Vec3; readonly groundColor: Vec3 } = {
  lightColor: [1.7, 1.7, 1.7],
  skyColor: [0.5, 0.52, 0.56],
  groundColor: [0.12, 0.12, 0.13],
};

/**
 * 재질 격자를 순수 WebGPU 길(docs/plans/webgpuPort.md 단계 6)의 scene 데이터로 둔다.
 * 칸 노드 아래에 몸·둘레 빛 껍데기·눈·장식을 달고, 칸이 돈다. 재질 식은 `materialTypes.ts`(WGSL), 공용 툰·윤곽·PBR은 `lib/shading/wgsl`.
 * 반투명 몸(Frosted·Jelly)은 뒷배경 읽기(`readsScene`), 티타늄 반사는 방 환경 큐브 맵(`enableRoomEnvironment`)을 쓴다.
 * 끌면 샘플이 제자리에서 돈다 (`SampleControls` → `SampleTurns`). 젤리는 누르는 순간 눌린다.
 * 그리는 차례(`renderOrder`): 껍데기 0, 몸 1, 반투명 몸 2, 이름표 3.
 */
export class MaterialsGpuScene implements SampleTarget {
  readonly scene = new Scene('materials');
  private readonly cells: Node[] = [];
  private readonly jellyMaterials: Material[] = [];
  private readonly jellyInner = new Node('jelly inner');
  private readonly jelly = new JellySpring();
  private readonly cathode: Material;
  private readonly labels: CanvasTexture | null;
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
    const sphere = sphereGeometry({ radius: 1, widthSegments: 64, heightSegments: 40 });
    const cube = roundedBoxGeometry({ width: CUBE_SIZE, height: CUBE_SIZE, depth: CUBE_SIZE, segments: 8, radius: CUBE_RADIUS });
    const eye = capsuleGeometry({ radius: 0.075, height: 0.22, capSegments: 6, radialSegments: 16 });
    this.cathode = new Material('materials.cathode', { half: CUBE_SIZE / 2, radius: CUBE_RADIUS, shellScale: CATHODE_SHELL }, 'cathode');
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
      toon: () => new Material(TOON_MATERIAL.name, { color: [0.72, 0.95, 0.32], shadeEdges: [0.2, -0.35], shadeLevels: [1, 0.82, 0.62], rim: 0 }, 'toon'),
    };
    MATERIAL_STYLES.forEach((style, index) => {
      const cell = new Node(style.id);
      cell.setPosition(...cellCenter(index));
      const body = style.shape === 'sphere' ? sphere : cube;
      const half = style.shape === 'sphere' ? 1 : CUBE_SIZE / 2;
      this.build(cell, style, body, half, eye, bodies[style.id]());
      this.scene.add(cell);
      this.cells.push(cell);
    });
    this.labels = options.labels === false ? null : new CanvasTexture(LABEL_ART_SIZE.width, LABEL_ART_SIZE.height, (g) => paintMaterialLabels(g), { colorSpace: 'srgb' });
    if (this.labels) {
      const mesh = new Mesh(labelGeometry(), new Material('materials.label', {}, 'labels').setTexture('map', this.labels), 'labels');
      mesh.renderOrder = 3;
      this.scene.add(mesh);
    }
    render.addScene(this.scene);
    this.controls = new SampleControls(canvas, this);
    this.calm = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : { matches: false };
  }

  /** 칸을 돌리고 젤리 스프링을 푼다. 그리기 전에 부른다 */
  sync(camera: CameraView): void {
    this.camera = camera;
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

  private build(cell: Node, style: MaterialStyle, body: Geometry, half: number, eye: Geometry, material: Material): void {
    const mesh = new Mesh(body, material, `${style.id} body`);
    mesh.renderOrder = style.id === 'frosted' || style.id === 'jelly' ? 2 : 1;
    cell.add(mesh);

    const shell = SHELLS[style.id];
    if (shell) {
      const glowMaterial = new Material('materials.shell', { color: shell[0], strength: shell[1] }, `${style.id} shell`);
      if (style.id === 'jelly') this.jellyMaterial(glowMaterial);
      const glow = new Mesh(body, glowMaterial, `${style.id} shell`).setScale(SHELL_SCALE);
      cell.add(glow);
    }
    if (style.id === 'toon') {
      cell.add(new Mesh(body, new Material(OUTLINE_MATERIAL.name, { thickness: 9, ink: [0.45, 0.2, 0.85] }, 'toon ink'), 'toon ink'));
    }

    const inner = style.id === 'jelly' ? this.jellyInner : cell;
    if (style.id === 'jelly') {
      cell.add(this.jellyInner);
    }

    const eyeMaterial = glowColor(EYES[style.id], `${style.id} eyes`);
    const front = style.id === 'jelly' ? half * 0.45 : style.shape === 'sphere' ? half * 0.965 : half;
    for (const x of [-0.26, 0.26]) inner.add(new Mesh(eye, eyeMaterial, `${style.id} eye`).setPosition(x, -0.1, front).setScale(1, 1, 0.4));

    if (style.id === 'frosted') {
      // 몸 속에 세워 어느 각도에서도 몸 밖으로 나오지 않고 흐리게 비친다
      const bar = boxGeometry({ width: 0.2, height: 0.95, depth: 0.1 });
      const colors: Rgb[] = [
        [1, 0.45, 0.6],
        [1, 0.9, 0.35],
        [0.4, 0.9, 0.7],
        [0.95, 0.95, 1],
      ];
      colors.forEach((color, i) => cell.add(new Mesh(bar, glowColor(color, 'frosted bar'), 'frosted bar').setPosition((i - (colors.length - 1) / 2) * 0.36, 0, -0.1)));
    }
    if (style.id === 'jelly') {
      const core = new Mesh(sphereGeometry({ radius: 0.42, widthSegments: 32, heightSegments: 20 }), glowColor([1, 0.9, 0.3], 'jelly core'), 'jelly core');
      inner.add(core.setPosition(0, -0.15, 0));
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
    let best: { index: number; local: Vec3 } | null = null;
    let near = Infinity;
    this.cells.forEach((cell, index) => {
      const [x, y, z] = cell.position;
      const at = raySphere(camera.position, ray, [x, y, z], 1);
      if (!at) return;
      const distance = dot([at[0] - camera.position[0], at[1] - camera.position[1], at[2] - camera.position[2]], ray);
      if (distance >= near) return;
      near = distance;
      best = { index, local: this.toBody(index, [at[0] - x, at[1] - y, at[2] - z]) };
    });
    return best;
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

/** 이름표 판 아홉 장을 한 모양으로: 판마다 자기 칸 위 자리, 그림의 자기 줄 uv */
function labelGeometry(): Geometry {
  const parts = MATERIAL_STYLES.map((_, i) => {
    const plane = planeGeometry({ width: LABEL_SIZE.width, height: LABEL_SIZE.height });
    const [v0, v1] = labelRowV(i);
    const uvs = plane.attribute('uv');
    for (let k = 0; k < uvs.count; k++) uvs.set(k, 1, uvs.get(k, 1) > 0.5 ? v1 : v0);
    return plane.translate(...labelCenter(i));
  });
  const merged = mergeGeometries(parts);
  merged.label = 'material labels';
  return merged;
}
