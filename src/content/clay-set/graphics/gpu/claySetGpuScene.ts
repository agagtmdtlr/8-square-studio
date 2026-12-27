import { cylinderGeometry, type Geometry, latheGeometry, mergeGeometries, planeGeometry, sphereGeometry, torusGeometry } from '../../../../lib/geometry';
import { bindAnimation, buildGltfScene, decodeImage, type GltfClip, type GltfMaterialInfo, gltfTextures, parseGlb, readAnimations, readMaterials } from '../../../../lib/gltf';
import { length, normalize, quatFromEuler, quatFromUnitVectors, scale, sub, type Vec3 } from '../../../../lib/math/math';
import { createRandom } from '../../../../lib/math/random';
import { PanelShadowFeature, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Node, Scene, SceneLights } from '../../../../lib/scene';
import { SURFACE_KINDS } from '../../../../lib/shading/surfaceKinds';
import { installShading, PBR_MATERIAL } from '../../../../lib/shading/wgsl';
import type { ImageTexture } from '../../../../lib/texture';
import { createYouthActs, type YouthActs } from '../../acts';
import { lampJoints } from '../../lamp';
import { DESK_Y, FILM_CAMERA, SET, WALL_Z, WINDOW, YOUTH_SPOT } from '../../layout';
import { clayBall, clayBox, clayLeaf, clayRoll, clayStick, clayTurned, cutBelow, donut, knead, rod, rugCoil, sleepingCat, wallDots } from '../../shapes';
import { TUNED } from '../../tuning';
import { CLAY_MATERIAL } from './claySetTypes';

/** 세트 1 = 청년의 1미터. 앉은 인형 키가 실제로 18cm쯤이라 책상·등의 결은 이만큼 작게 읽는다 */
const DESK_METERS = 0.13;
/** 모델의 의자 밑면 가운데 (미터, y 위) */
const YOUTH_BASE: Vec3 = [0, 0.359, 0.0275];

const linear = (hex: number): Vec3 => {
  const channel = (shift: number) => {
    const c = ((hex >> shift) & 255) / 255;
    return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
  };
  return [channel(16), channel(8), channel(0)];
};

/** 점토 색 (sRGB) */
const CLAY = {
  wall: 0x4f8f8a, dots: 0xe9d3a4, skirting: 0xf0dfc0, planks: [0xc98a4b, 0xbb7a3f, 0xd49a5a, 0xb06f3a],
  frame: 0xf3e3c6, dusk: 0xf2a65a, sun: 0xf7dc7a, hill: 0x6d5a86, hillNear: 0x4b4068,
  rugA: 0xc9533c, rugB: 0xf0d9ae, table: 0x8c4f34, plate: 0xf1e9da, dough: 0xd9a05b, icing: 0xea8fa3,
  pot: 0xc4643f, soil: 0x4a3226, leaf: 0x5d9450, leafDeep: 0x3f7748, cat: 0xe08a3c, cream: 0xf6e6cc, dark: 0x2b1d1a,
  book: [0x3f6c8f, 0xd9a441, 0x9a4152], sprinkle: [0xf7dc7a, 0x6fb7c8, 0xffffff, 0x8fbf5a],
} as const;

/**
 * 점토 촬영장의 장면 (docs/content/claySet.md): 책상 위 점토 세트, 앉아서 커피를 마시는 청년, 손으로 끄는 작업등과 그 그림자.
 * 작업등은 판 광원 하나와 그 원근 그림자(`PanelShadowFeature`)다. 등·카메라의 자리와 동작 차례는 콘텐츠가 넘긴다.
 */
export class ClaySetGpuScene {
  readonly scene = new Scene('clay set');
  readonly ready: Promise<void>;
  /** 청년의 동작 차례 (모델을 받은 뒤) */
  acts: YouthActs | null = null;
  private idle: GltfClip | null = null;
  private sip: GltfClip | null = null;
  private readonly lights = new SceneLights();
  private readonly shadow = new PanelShadowFeature({ panels: 1, size: 2048, fov: 105, near: 0.2, far: 14 });
  private readonly materials = new Map<string, Material>();
  private readonly clays: Material[] = [];
  private readonly youth = new Node('youth');
  private readonly arms = [new Node('lower arm'), new Node('upper arm')] as const;
  private readonly elbow = new Node('elbow');
  private readonly head = new Node('lamp head');
  private readonly bulb = new Material(PBR_MATERIAL.name, { baseColor: [0, 0, 0], roughness: 1 }, 'clay set bulb');
  /** 갓 입 둘레에 번지는 전구 빛 */
  private readonly lip = new Material(PBR_MATERIAL.name, { baseColor: linear(0xf2ead8), roughness: 0.5 }, 'clay set lamp lip');
  private readonly tally = new Material(PBR_MATERIAL.name, { baseColor: linear(0x5a1512), roughness: 0.4 }, 'clay set tally');
  private disposed = false;

  constructor(
    private readonly render: RenderContext,
    model: () => Promise<ArrayBuffer>,
    onError: (error: unknown) => void,
  ) {
    installShading(render);
    render.materials.register(CLAY_MATERIAL);
    render.lights = this.lights;
    render.enable(this.shadow);
    this.shadow.setCount(1);
    this.scene.add(this.createDesk(), this.createSet(), this.createLamp(), this.createFilmCamera(), this.createLeftovers(), this.youth);
    render.addScene(this.scene);
    this.ready = model()
      .then((bytes) => this.adopt(bytes))
      .catch((error: unknown) => onError(error));
  }

  /** 청년이 `dt`초 나아간다. 스톱모션이면 콘텐츠가 찍는 때에만 부른다 */
  stepYouth(dt: number): void {
    if (!this.acts || !this.idle || !this.sip) return;
    const { act, seconds, from, weight } = this.acts.step(dt);
    if (from !== null) this.idle.pose(from);
    (act === 'sip' ? this.sip : this.idle).pose(seconds, weight);
    this.shadow.invalidate();
  }

  /** 작업등을 놓는다: 갓 입 자리, 빛이 나가는 쪽, 전구 색(선형) */
  placeLamp(head: Vec3, direction: Vec3, color: Vec3): void {
    const { shoulder, elbow, neck } = lampJoints(head);
    const link = (node: Node, from: Vec3, to: Vec3) => {
      const line = sub(to, from);
      node.setPosition(...from).setQuaternion(quatFromUnitVectors([0, 1, 0], normalize(line))).setScale(1, length(line), 1);
    };
    link(this.arms[0], shoulder, elbow);
    link(this.arms[1], elbow, neck);
    this.elbow.setPosition(...elbow);
    this.head.setPosition(...head).setQuaternion(quatFromUnitVectors([0, -1, 0], direction));
    for (const material of this.clays) material.set('prints', TUNED.clay.prints);
    const l = TUNED.lamp;
    const r = TUNED.room;
    this.bulb.set('emissive', scale(color, l.strength * 0.45));
    this.lip.set('emissive', scale(color, l.strength * 0.05));
    this.lights
      .setSun(normalize(r.rimDirection as Vec3), scale(r.rimColor as Vec3, r.rimStrength))
      .setAmbient(scale(r.sky as Vec3, r.ambient), scale(r.ground as Vec3, r.ambient))
      .setPanels([{ position: head, normal: direction, color: scale(color, l.strength) }], 0.25);
    this.shadow.setReading(0.00004, l.shadowBias);
    this.shadow.setPanel(0, { eye: head, target: [head[0] + direction[0], head[1] + direction[1], head[2] + direction[2]], up: [0, 1, 0] });
  }

  /** 찍는 중 불빛 (스톱모션일 때 켜진다) */
  setRolling(on: boolean): void {
    this.tally.set('emissive', on ? [2.4, 0.07, 0.04] : [0, 0, 0]);
  }

  dispose(): void {
    this.disposed = true;
    this.render.removeScene(this.scene);
    this.render.disable(this.shadow.name);
  }

  // ---------- 재질 ----------

  /** 점토 한 색 */
  private clay(hex: number): Material {
    const key = `clay ${hex}`;
    let material = this.materials.get(key);
    if (!material) {
      material = new Material(CLAY_MATERIAL.name, { baseColor: linear(hex), surface: SURFACE_KINDS.clay, metersPerUnit: 0.9 }, `clay set ${key}`).define('SURFACE', true);
      this.materials.set(key, material);
      this.clays.push(material);
    }
    return material;
  }

  private material(key: string, values: Record<string, number | readonly number[]>, surface = -1): Material {
    let material = this.materials.get(key);
    if (!material) {
      material = new Material(PBR_MATERIAL.name, { ...values, surface }, `clay set ${key}`);
      if (surface >= 0) material.define('SURFACE', true);
      this.materials.set(key, material);
    }
    return material;
  }

  private mesh(geometry: Geometry, material: Material, name: string, x = 0, y = 0, z = 0, castShadow = true): Mesh {
    const mesh = new Mesh(geometry, material, name);
    mesh.setPosition(x, y, z);
    mesh.castShadow = castShadow;
    mesh.receiveShadow = true;
    return mesh;
  }

  // ---------- 책상과 세트 ----------

  private createDesk(): Node {
    const wood = this.material('desk', { baseColor: linear(0x7a4c30), metersPerUnit: DESK_METERS }, SURFACE_KINDS.wood);
    const top = planeGeometry({ width: 26, height: 16 }).rotateX(-Math.PI / 2);
    return new Node('desk').add(this.mesh(top, wood, 'desk top', 0, DESK_Y, 1, false));
  }

  private createSet(): Node {
    const set = new Node('set');
    const random = createRandom(5);
    // 바닥: 받침 판 위에 한 줄씩 깐 점토 널
    set.add(this.mesh(clayBox(SET.width + 0.1, 0.1, 2.72, 0.03, 1), this.clay(0x8d7b6a), 'base', 0, -0.108, 0.16));
    const planks = 9;
    const depth = 2.6 / planks;
    for (let i = 0; i < planks; i++) {
      const cut = (random() - 0.5) * 1.6;
      const z = WALL_Z + 0.1 + depth * (i + 0.5);
      for (const [from, to] of [[-SET.width / 2, cut - 0.006], [cut + 0.006, SET.width / 2]]) {
        const color = CLAY.planks[Math.floor(random() * CLAY.planks.length)];
        set.add(this.mesh(clayBox(to - from, 0.06, depth - 0.012, 0.018, 10 + i * 3 + (from < cut ? 0 : 1), 0.006, 0.16), this.clay(color), 'plank', (from + to) / 2, -0.032 + (random() - 0.5) * 0.006, z));
      }
    }
    // 뒷벽과 붙인 무늬, 걸레받이
    const nearWindow = (x: number, y: number) => Math.abs(x - WINDOW.x) < WINDOW.width / 2 + 0.14 && Math.abs(y - WINDOW.y) < WINDOW.height / 2 + 0.16;
    const nearPicture = (x: number, y: number) => Math.abs(x - 0.92) < 0.36 && Math.abs(y - 1.62) < 0.42;
    set.add(
      this.mesh(clayBox(SET.width, SET.height, 0.12, 0.05, 2, 0.024, 0.2), this.clay(CLAY.wall), 'wall', 0, SET.height / 2 - 0.02, WALL_Z),
      this.mesh(wallDots(SET.width - 0.1, SET.height, 0.29, (x, y) => y < 0.24 || nearWindow(x, y) || nearPicture(x, y)), this.clay(CLAY.dots), 'wall dots', 0, 0, WALL_Z + 0.072),
      this.mesh(clayBox(SET.width, 0.17, 0.05, 0.02, 3, 0.007), this.clay(CLAY.skirting), 'skirting', 0, 0.08, WALL_Z + 0.08),
    );
    // 벽 뒤를 받치는 나무 버팀대 (뒤로 돌아 보면 세트인 줄 안다)
    const pine = this.material('pine', { baseColor: linear(0xc79a63), metersPerUnit: DESK_METERS }, SURFACE_KINDS.wood);
    for (const x of [-1.1, 1.1]) {
      const brace = this.mesh(clayBox(0.1, 1.9, 0.1, 0.01, 4, 0), pine, 'brace', x, 0.66, WALL_Z - 0.5);
      brace.setQuaternion(quatFromEuler(0.46, 0, 0));
      set.add(brace);
    }
    set.add(this.createWindow(), this.createPicture(), this.createRug(), this.createTable(), this.createPlant(), this.createCat());
    return set;
  }

  /** 벽에 붙인 창: 노을을 점토로 겹쳐 붙였다 */
  private createWindow(): Node {
    const { x, y, width: w, height: h } = WINDOW;
    const node = new Node('window').setPosition(x, y, WALL_Z + 0.06);
    const hill = (points: readonly (readonly [number, number])[], seed: number) =>
      cutBelow(mergeGeometries(points.map(([px, r], i) => clayBall(r, [1.35, 0.8, 0.14], seed + i, 0.008).translate(px, -h / 2 + 0.05, 0))), -h / 2 + 0.01);
    const bar = (width: number, height: number, seed: number) => clayBox(width, height, 0.07, 0.022, seed, 0.006);
    const cream = this.clay(CLAY.frame);
    node.add(
      this.mesh(clayBox(w, h, 0.03, 0.01, 20, 0.006), this.clay(CLAY.dusk), 'dusk', 0, 0, 0.006),
      this.mesh(clayBall(0.13, [1, 1, 0.2], 21, 0.006), this.clay(CLAY.sun), 'sun', 0.17, 0.02, 0.026),
      this.mesh(hill([[-0.2, 0.26], [0.2, 0.2]], 22), this.clay(CLAY.hill), 'far hill', 0, 0, 0.03),
      this.mesh(hill([[0.26, 0.17], [-0.05, 0.14]], 25), this.clay(CLAY.hillNear), 'near hill', 0, 0, 0.046),
      this.mesh(clayRoll([[-0.36, 0.27, 0], [-0.26, 0.29, 0], [-0.13, 0.27, 0]], 0.03, 27), cream, 'cloud', 0, 0, 0.03),
      this.mesh(bar(w + 0.18, 0.1, 28), cream, 'frame top', 0, h / 2, 0.04),
      this.mesh(bar(0.1, h, 30), cream, 'frame left', -w / 2, 0, 0.04),
      this.mesh(bar(0.1, h, 31), cream, 'frame right', w / 2, 0, 0.04),
      this.mesh(bar(0.05, h, 32), cream, 'frame middle', 0, 0, 0.05),
      this.mesh(clayBox(w + 0.28, 0.08, 0.17, 0.025, 33, 0.006), cream, 'sill', 0, -h / 2 - 0.02, 0.08),
    );
    return node;
  }

  /** 삐뚜름하게 건 물고기 그림 */
  private createPicture(): Node {
    const node = new Node('picture').setPosition(0.92, 1.62, WALL_Z + 0.075).setQuaternion(quatFromEuler(0, 0, -0.05));
    node.add(
      this.mesh(clayBox(0.52, 0.42, 0.05, 0.02, 40, 0.006), this.clay(CLAY.table), 'picture frame'),
      this.mesh(clayBox(0.41, 0.31, 0.03, 0.01, 41, 0.004), this.clay(0xbfe0dc), 'picture sea', 0, 0, 0.018),
      this.mesh(clayBall(0.085, [1.3, 0.78, 0.25], 42, 0.004), this.clay(CLAY.rugA), 'fish', 0.02, 0, 0.034),
      this.mesh(clayBall(0.045, [0.7, 1.3, 0.35], 43, 0.003), this.clay(CLAY.rugA), 'fish tail', -0.105, 0, 0.034),
      this.mesh(clayBall(0.012, [1, 1, 0.8], 44, 0, 10), this.clay(CLAY.dark), 'fish eye', 0.075, 0.018, 0.056),
    );
    return node;
  }

  private createRug(): Node {
    return new Node('rug').add(
      this.mesh(rugCoil(0, 6.4, 0.062, 45), this.clay(CLAY.rugA), 'rug red', 0, 0.012, 0.12),
      this.mesh(rugCoil(1, 6.4, 0.062, 46), this.clay(CLAY.rugB), 'rug cream', 0, 0.012, 0.12),
    );
  }

  /** 옆 탁자: 도넛 접시와 책 */
  private createTable(): Node {
    const node = new Node('table').setPosition(1.02, 0, -0.3);
    const wood = this.clay(CLAY.table);
    const { dough, icing } = donut(0.075, 0.042, 47);
    const random = createRandom(9);
    node.add(
      this.mesh(clayTurned([[0, 0.585], [0.34, 0.585], [0.365, 0.605], [0.36, 0.64], [0, 0.645]], 48), wood, 'table top'),
      this.mesh(clayTurned([[0, 0], [0.2, 0], [0.19, 0.035], [0.06, 0.08], [0.045, 0.3], [0.06, 0.56], [0.12, 0.59]], 49), wood, 'table leg'),
      this.mesh(clayTurned([[0, 0], [0.1, 0], [0.165, 0.026], [0.16, 0.034], [0.095, 0.014], [0, 0.014]], 50, 0.003), this.clay(CLAY.plate), 'plate', 0.1, 0.645, 0.1),
      this.mesh(dough, this.clay(CLAY.dough), 'donut', 0.1, 0.7, 0.1),
      this.mesh(icing, this.clay(CLAY.icing), 'icing', 0.1, 0.703, 0.1),
    );
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2 + random() * 0.3;
      const r = 0.075 + (random() - 0.5) * 0.045;
      const lift = Math.sqrt(Math.max(0, 0.046 ** 2 - (r - 0.075) ** 2));
      const bit = this.mesh(clayBall(0.0065, [2.1, 0.8, 0.8], 70, 0, 8), this.clay(CLAY.sprinkle[i % 4]), 'sprinkle', 0.1 + Math.cos(a) * r, 0.704 + lift, 0.1 + Math.sin(a) * r);
      bit.setQuaternion(quatFromEuler(0, random() * 6, 0));
      node.add(bit);
    }
    CLAY.book.forEach((color, i) => {
      const book = this.mesh(clayBox(0.25 - i * 0.02, 0.045, 0.18, 0.012, 74 + i, 0.003), this.clay(color), 'book', -0.14, 0.67 + i * 0.045, -0.1);
      book.setQuaternion(quatFromEuler(0, 0.5 - i * 0.28, 0));
      node.add(book);
    });
    return node;
  }

  private createPlant(): Node {
    const node = new Node('plant').setPosition(-1.2, 0, -0.4);
    node.add(
      this.mesh(clayTurned([[0, 0], [0.17, 0], [0.22, 0.3], [0.255, 0.31], [0.255, 0.38], [0.215, 0.385], [0.205, 0.33], [0, 0.33]], 80, 0.009), this.clay(CLAY.pot), 'pot'),
      this.mesh(clayBall(0.2, [1, 0.2, 1], 81, 0.02), this.clay(CLAY.soil), 'soil', 0, 0.33, 0),
    );
    const random = createRandom(31);
    for (let i = 0; i < 9; i++) {
      const turn = i * 2.4;
      const tilt = 0.3 + (i % 3) * 0.32;
      const stem = 0.42 - (i % 3) * 0.1 + random() * 0.08;
      const out = Math.sin(tilt) * stem;
      const up = Math.cos(tilt) * stem;
      const tip: Vec3 = [Math.sin(turn) * out, 0.34 + up, Math.cos(turn) * out];
      node.add(this.mesh(clayRoll([[0, 0.32, 0], [tip[0] * 0.4, 0.32 + up * 0.55, tip[2] * 0.4], tip], 0.014, 90 + i, 16, 8), this.clay(CLAY.leafDeep), 'stem'));
      const leaf = this.mesh(clayLeaf(0.34 + random() * 0.08, 0.23, -0.35, 100 + i), this.clay(i % 2 ? CLAY.leaf : CLAY.leafDeep), 'leaf', ...tip);
      leaf.setQuaternion(quatFromEuler(0, turn, 0));
      const lean = new Node('leaf lean').setPosition(...tip).setQuaternion(quatFromEuler(0, turn, 0));
      leaf.setPosition(0, 0, 0).setQuaternion(quatFromEuler(tilt + 0.35, 0, 0));
      node.add(lean.add(leaf));
    }
    return node;
  }

  private createCat(): Node {
    const { fur, cream, dark } = sleepingCat();
    return new Node('cat').setPosition(0.86, 0, 0.78).setQuaternion(quatFromEuler(0, -0.35, 0)).add(
      this.mesh(fur, this.clay(CLAY.cat), 'cat'),
      this.mesh(cream, this.clay(CLAY.cream), 'cat muzzle'),
      this.mesh(dark, this.clay(CLAY.dark), 'cat face'),
    );
  }

  // ---------- 책상 위 도구 ----------

  /** 관절 작업등. 갓 안에서 빛이 나오므로 등은 그림자를 드리우지 않는다 */
  private createLamp(): Node {
    const enamel = this.material('enamel', { baseColor: linear(0xb8321f), roughness: 0.32 });
    const inside = this.material('enamel inside', { baseColor: linear(0xf2ead8), roughness: 0.5 });
    const steel = this.material('steel', { baseColor: linear(0xb9b4ab), roughness: 0.34, metallic: 1 });
    const part = (geometry: Geometry, material: Material, name: string) => this.mesh(geometry, material, name, 0, 0, 0, false);
    const { shoulder } = lampJoints([0, 1, 2]);
    const base = new Node('lamp base').setPosition(shoulder[0], DESK_Y, shoulder[2]);
    const baseMesh = this.mesh(latheGeometry({ points: [[0, 0], [0.5, 0], [0.52, 0.03], [0.5, 0.075], [0.4, 0.1], [0.08, 0.12], [0.06, 0.18], [0.06, shoulder[1] - DESK_Y], [0, shoulder[1] - DESK_Y]], segments: 56 }), enamel, 'lamp base');
    base.add(baseMesh);
    const knob = () => part(cylinderGeometry({ radiusTop: 0.085, radiusBottom: 0.085, height: 0.15, radialSegments: 28 }).rotateX(Math.PI / 2), steel, 'joint');
    const twin = () => mergeGeometries([rod(0.022).translate(0, 0, 0.05), rod(0.022).translate(0, 0, -0.05)]);
    for (const arm of this.arms) arm.add(part(twin(), steel, 'arm'));
    this.elbow.add(knob());
    // 갓: 입이 원점, 빛이 나가는 쪽이 -Y. 겉과 속을 따로 붙인다
    const outer: [number, number][] = [[0.36, -0.02], [0.35, 0.03], [0.3, 0.14], [0.2, 0.26], [0.13, 0.33], [0.115, 0.46], [0.09, 0.5], [0, 0.505]];
    const inner = outer.slice(0, 5).map(([r, y]): [number, number] => [r - 0.012, y]).concat([[0, 0.32]]).reverse();
    this.head.add(
      part(latheGeometry({ points: outer, segments: 56 }), enamel, 'shade'),
      part(latheGeometry({ points: inner, segments: 56 }), inside, 'shade inside'),
      part(torusGeometry({ radius: 0.355, tube: 0.013, radialSegments: 10, tubularSegments: 56 }).rotateX(Math.PI / 2).translate(0, -0.02, 0), this.lip, 'shade lip'),
      part(sphereGeometry({ radius: 0.13, widthSegments: 28, heightSegments: 18 }).translate(0, 0.1, 0), this.bulb, 'bulb'),
      knob().setPosition(0, 0.5, 0),
    );
    const shoulderKnob = knob().setPosition(...shoulder);
    return new Node('lamp').add(base, shoulderKnob, ...this.arms, this.elbow, this.head);
  }

  private createFilmCamera(): Node {
    const [x, y, z] = FILM_CAMERA.position;
    const node = new Node('film camera').setPosition(x, y, z).setQuaternion(quatFromEuler(0, Math.atan2(-x, -z) + Math.PI, 0));
    const body = this.material('camera body', { baseColor: linear(0x24262b), roughness: 0.55 });
    const steel = this.material('steel', {});
    const glass = this.material('lens', { baseColor: linear(0x0b1220), roughness: 0.08 });
    const top = FILM_CAMERA.height - 0.13;
    node.add(
      this.mesh(clayBox(0.22, 0.2, 0.3, 0.02, 1, 0), body, 'camera body', 0, top, 0),
      this.mesh(cylinderGeometry({ radiusTop: 0.075, radiusBottom: 0.07, height: 0.16, radialSegments: 32 }).rotateX(-Math.PI / 2), body, 'lens barrel', 0, top, -0.22),
      this.mesh(sphereGeometry({ radius: 0.062, widthSegments: 24, heightSegments: 14 }).scale(1, 1, 0.35), glass, 'lens', 0, top, -0.295),
      this.mesh(sphereGeometry({ radius: 0.03, widthSegments: 18, heightSegments: 12 }), this.tally, 'tally', 0, top + 0.115, -0.1, false),
    );
    for (const side of [-0.06, 0.09])
      node.add(this.mesh(cylinderGeometry({ radiusTop: 0.085, radiusBottom: 0.085, height: 0.045, radialSegments: 32 }).rotateZ(Math.PI / 2), body, 'reel', 0, top + 0.165, side));
    for (let i = 0; i < 3; i++) {
      const a = (i / 3) * Math.PI * 2 + Math.PI;
      const foot: Vec3 = [Math.sin(a) * 0.24, -(top - 0.09), Math.cos(a) * 0.24];
      const leg = this.mesh(rod(0.014), steel, 'tripod leg', 0, top - 0.09, 0);
      leg.setQuaternion(quatFromUnitVectors([0, 1, 0], normalize(foot))).setScale(1, length(foot), 1);
      node.add(leg);
    }
    return node;
  }

  /** 쓰다 남은 점토와 조각칼 */
  private createLeftovers(): Node {
    const node = new Node('leftovers').setPosition(-1.55, DESK_Y, 1.95);
    const stick = (color: number, x: number, y: number, z: number, turn: number, seed: number) => {
      const mesh = this.mesh(clayStick(0.62, seed), this.clay(color), 'clay stick', x, y + 0.05, z);
      mesh.setQuaternion(quatFromEuler(0, turn, 0));
      return mesh;
    };
    const tool = new Node('tool').setPosition(0.62, 0.022, 0.32).setQuaternion(quatFromEuler(0, 0.5, Math.PI / 2));
    tool.add(
      this.mesh(rod(0.02).scale(1, 0.62, 1), this.material('pine', {}), 'tool handle'),
      this.mesh(knead(sphereGeometry({ radius: 0.03, widthSegments: 16, heightSegments: 12 }).scale(0.5, 2.6, 1), 7, 0, 0.1), this.material('steel', {}), 'tool blade', 0, 0.68, 0),
    );
    node.add(
      stick(CLAY.wall, 0, 0, 0, 0.3, 110), stick(CLAY.rugA, 0.05, 0, 0.2, 0.42, 111), stick(CLAY.sun, 0.02, 0.1, 0.09, 0.16, 112),
      this.mesh(clayBall(0.13, [1, 0.9, 1], 113, 0.012), this.clay(CLAY.cat), 'clay ball', 0.5, 0.115, -0.12),
      this.mesh(clayBall(0.075, [1.1, 0.8, 1], 114, 0.007), this.clay(CLAY.icing), 'clay ball', 0.68, 0.058, 0.04),
      tool,
    );
    return node;
  }

  // ---------- 청년 ----------

  private async adopt(bytes: ArrayBuffer): Promise<void> {
    const doc = parseGlb(bytes);
    const infos = readMaterials(doc);
    const textures = await gltfTextures(doc, infos, decodeImage, { anisotropy: 8, label: 'clay youth', slots: ['baseColor', 'normal'] });
    if (this.disposed) return;
    const made = infos.map((info) => youthMaterial(info, textures));
    const model = buildGltfScene(doc, () => made[0], 'clay youth');
    for (const part of model.parts) {
      if (!made[part.material]) throw new Error('청년 모델에 재질이 없는 메시가 있습니다');
      part.mesh.material = made[part.material];
      part.mesh.castShadow = part.mesh.receiveShadow = true;
    }
    model.root.setPosition(-YOUTH_BASE[0], -YOUTH_BASE[1], -YOUTH_BASE[2]);
    const animations = readAnimations(doc);
    const clip = (name: string): GltfClip => {
      const found = animations.find((a) => a.name === name);
      if (!found) throw new Error(`청년 모델에 동작 ${name}이 없습니다`);
      return bindAnimation(found, model);
    };
    this.idle = clip('Idle');
    this.sip = clip('Sip');
    this.idle.pose(0);
    this.acts = createYouthActs(this.idle.duration, this.sip.duration);
    this.youth.setPosition(...YOUTH_SPOT).add(model.root);
    this.shadow.invalidate();
  }
}

/** glTF 재질 → 공용 PBR (모델에 든 바탕·노멀 그림). 천에는 보풀 광택을 얹는다 */
function youthMaterial(info: GltfMaterialInfo, textures: ReadonlyMap<number, ImageTexture>): Material {
  const material = new Material(PBR_MATERIAL.name, { baseColor: [info.baseColor[0], info.baseColor[1], info.baseColor[2]], roughness: info.roughness, metallic: 0 }, `youth ${info.name}`);
  const map = info.baseColorTexture && textures.get(info.baseColorTexture.image);
  if (map) material.setTexture('map', map).define('MAP', true);
  const normal = info.normalTexture && textures.get(info.normalTexture.image);
  if (normal) material.setTexture('normalMap', normal).define('NORMAL_MAP', true).set('normalScale', info.normalScale);
  if (info.name.startsWith('Cloth_')) material.define('SHEEN', true).set('sheen', [0.06, 0.06, 0.06]).set('sheenRoughness', 0.6);
  return material;
}
