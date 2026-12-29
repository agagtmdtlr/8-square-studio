import { clayBall, clayBox, ClayMaterials, clayRoll, clayTurned, ClayYouth, knead, rod } from '../../../../lib/clay';
import { cylinderGeometry, type Geometry, mergeGeometries, planeGeometry, sphereGeometry } from '../../../../lib/geometry';
import { linearHex, srgbToLinear } from '../../../../lib/math';
import { lerp, normalize, quatFromEuler, scale, sub, type Vec3 } from '../../../../lib/math/math';
import { PanelShadowFeature, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Node, Scene, SceneLights } from '../../../../lib/scene';
import { SURFACE_KINDS } from '../../../../lib/shading/surfaceKinds';
import { installShading, PBR_MATERIAL } from '../../../../lib/shading/wgsl';
import { INTERVIEWER, PAPER, paperLine, ROOM, SUBJECT, type Backdrop } from '../../layout';
import { CAMERA_COLORS, measureSubject, type Subject } from '../../shots';
import { LAMPS, lampColor, lampPanel, tinted, WHITE_TINT, type LampName, type LightSetting } from '../../lighting';
import { TUNED } from '../../tuning';

const CLAY = { skin: 0xe6b48f, sweater: 0xc98b3c, trousers: 0x4a5568, hair: 0x3a2a24, mouth: 0x9c4a3c, shoe: 0x6b3f2a, stool: 0x8c5a3c, note: 0xf3e9d2, kraft: 0xb98a5b, gear: 0x35322f, steel: 0x8d8880 } as const;

/** 나타나고 사라지는 빠르기 (1/초) */
const POP = 9;
/** 종이 색이 바뀌는 빠르기 (1/초) */
const PAPER_FADE = 5;

/** 점토처럼 부풀며 나타나고 오므라들며 사라지는 무리 */
class Pop {
  private size = 0;

  get shown(): boolean {
    return this.size > 0;
  }

  constructor(readonly nodes: readonly Node[]) {
    this.apply();
  }

  step(on: boolean, seconds: number, now: boolean): void {
    const goal = on ? 1 : 0;
    if (this.size === goal) return;
    this.size = now || Math.abs(goal - this.size) < 0.004 ? goal : this.size + (goal - this.size) * (1 - Math.exp(-POP * seconds));
    this.apply();
  }

  private apply(): void {
    for (const node of this.nodes) {
      node.visible = this.size > 0;
      node.setScale(Math.max(this.size, 1e-3));
    }
  }
}

/** 조명 하나의 모형: 갓이 빛을 내는 쪽(-Z)을 보고, 다리는 바닥까지 곧게 선다. 갓은 폭 1로 빚어 등의 크기만큼 줄인다 */
interface Lamp {
  readonly root: Node;
  readonly head: Node;
  readonly pole: Node;
  readonly foot: Node;
  readonly face: Material;
}

/** 카메라 모형: 다리는 높이에 맞춰 늘고 몸이 인물을 본다 */
interface Rig {
  readonly root: Node;
  readonly head: Node;
  readonly legs: Node;
}

const linearOf = (c: readonly number[]): Vec3 => [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];

/**
 * 인터뷰 스튜디오의 장면 (docs/content/interviewStudio.md): 둥글게 두른 종이 배경, 앉은 청년, 점토 인터뷰어, 조명 넷과 카메라 모형 9대.
 * 소품은 모두 코드로 빚고, 리소스는 청년 모델(`clay-set/youth`)만 받는다. 어느 카메라가 켜졌는지는 콘텐츠가 넘긴다.
 */
export class StudioGpuScene {
  readonly scene = new Scene('interview studio');
  readonly youth: ClayYouth;
  private readonly lights = new SceneLights();
  // 주광과 뒷빛만 그림자를 만든다 (보조광은 그늘을 풀어 줄 뿐이고, 배경등은 인물 뒤에 있다)
  private readonly shadow = new PanelShadowFeature({ panels: 2, size: 1536, fov: 76, near: 0.2, far: 9 });
  private readonly clays: ClayMaterials;
  private readonly materials = new Map<string, Material>();
  private readonly paper: Material;
  private paperColor: Vec3;
  private readonly backdrop: Node;
  private readonly lamps: Readonly<Record<LampName, Lamp>>;
  private readonly rigs: readonly Rig[];
  private readonly interviewer: Pop;
  private readonly gear: Pop;
  private readonly cameras: Pop;

  constructor(
    private readonly render: RenderContext,
    model: () => Promise<ArrayBuffer>,
    onError: (error: unknown) => void,
  ) {
    installShading(render);
    this.clays = new ClayMaterials(render);
    render.lights = this.lights;
    render.enable(this.shadow);
    this.shadow.setCount(2);
    this.youth = new ClayYouth(model, onError, () => this.shadow.invalidate());
    this.youth.node.setPosition(...SUBJECT);
    this.paperColor = linearOf(TUNED.room.stone);
    this.paper = new Material(PBR_MATERIAL.name, { baseColor: this.paperColor, roughness: 0.94, surface: SURFACE_KINDS.paper, metersPerUnit: 1 }, 'studio paper').define('SURFACE', true);
    const interviewer = this.createInterviewer();
    this.lamps = { key: this.createLamp('key', 1, 0.76), fill: this.createLamp('fill', 1, 1), rim: this.createLamp('rim', 1, 1), back: this.createLamp('back', 1, 1) };
    this.rigs = CAMERA_COLORS.map((color, i) => this.createRig(color, i));
    this.interviewer = new Pop([interviewer]);
    this.gear = new Pop(LAMPS.map((name) => this.lamps[name].root));
    this.cameras = new Pop(this.rigs.map((rig) => rig.root));
    this.backdrop = this.createPaper();
    this.scene.add(this.createRoom(), this.backdrop, this.youth.node, interviewer, ...this.gear.nodes, ...this.cameras.nodes);
    render.addScene(this.scene);
  }

  /** 모델에서 잰 인물 (받기 전이면 어림) */
  get subject(): Subject {
    return measureSubject(this.youth);
  }

  /** 청년이 `dt`초 나아간다 */
  stepYouth(dt: number): void {
    this.youth.step(dt);
  }

  get camerasShown(): boolean {
    return this.cameras.shown;
  }

  /** 무엇을 보일지. `now`면 바로 (자르기) */
  stage(show: { readonly interviewer: boolean; readonly gear: boolean; readonly cameras: boolean }, paper: Vec3, seconds: number, now: boolean): void {
    this.interviewer.step(show.interviewer, seconds, now);
    this.gear.step(show.gear, seconds, now);
    this.cameras.step(show.cameras, seconds, now);
    this.paperColor = lerp(this.paperColor, linearOf(paper), 1 - Math.exp(-PAPER_FADE * seconds));
    this.paper.set('baseColor', this.paperColor);
  }

  /** 카메라 모형 `index`를 놓는다 */
  placeRig(index: number, position: Vec3, target: Vec3): void {
    const { root, head, legs } = this.rigs[index];
    const d = normalize(sub(target, position));
    root.setPosition(position[0], 0, position[2]).setQuaternion(quatFromEuler(0, Math.atan2(-d[0], -d[2]), 0));
    head.setPosition(0, position[1], 0).setQuaternion(quatFromEuler(Math.asin(d[1]), 0, 0));
    legs.setScale(1, position[1] - 0.08, 1);
  }

  /** 빛과 등 모형, 옮긴 배경을 놓는다 (프레임마다) */
  light(setting: LightSetting, eye: Vec3, backdrop: Backdrop): void {
    this.backdrop.setPosition(backdrop.x, 0, backdrop.z).setQuaternion(quatFromEuler(0, (backdrop.turn * Math.PI) / 180, 0));
    const r = TUNED.room;
    const white = TUNED.lens.whiteBalance;
    this.clays.setPrints(r.prints);
    const tint = setting.tint ?? WHITE_TINT;
    const panel = (name: LampName) => {
      const t = setting.lamps[name];
      const light = lampPanel(name, t, eye, white, tint[name], backdrop);
      const { position, normal } = light;
      const lamp = this.lamps[name];
      // 끈 등은 치운다
      const on = Math.min(1, t.power * 8);
      lamp.root.setPosition(position[0], 0, position[2]);
      lamp.head.setPosition(0, position[1], 0).setQuaternion(quatFromEuler(0, Math.atan2(-normal[0], -normal[2]), 0)).setScale(Math.max(1e-3, t.size * on));
      lamp.head.children[0].setQuaternion(quatFromEuler(Math.asin(normal[1]), 0, 0));
      lamp.pole.setScale(Math.max(1e-3, on), position[1], Math.max(1e-3, on));
      lamp.foot.setScale(Math.max(1e-3, on * Math.min(1, position[1] / 0.6)));
      lamp.face.set('emissive', scale(tinted(lampColor(t.kelvin, white), tint[name]), Math.min(1.2 + t.power, 3.5) * on));
      return light;
    };
    // 그림자를 만드는 주광과 뒷빛이 앞에 온다
    const panels = [panel('key'), panel('rim'), panel('fill'), panel('back')];
    const sky = scale(tinted(lampColor(setting.ambientKelvin, white), tint.ambient), setting.ambient);
    this.lights
      .setSun([0, 1, 0], [0, 0, 0])
      .setAmbient(sky, [sky[0] * r.bounce[0], sky[1] * r.bounce[1], sky[2] * r.bounce[2]])
      .setPanels(panels);
    this.shadow.setReading(0.00006, r.shadowBias);
    (['key', 'rim'] as const).forEach((name, i) =>
      this.shadow.setPanel(i, { eye: panels[i].position, target: [eye[0], eye[1] - 0.3, eye[2]], up: [0, 1, 0] }).setDiameter(i, setting.lamps[name].size),
    );
  }

  dispose(): void {
    this.youth.dispose();
    this.render.removeScene(this.scene);
    this.render.disable(this.shadow.name);
  }

  private material(key: string, values: Record<string, number | readonly number[]>, surface = -1): Material {
    let material = this.materials.get(key);
    if (!material) {
      material = new Material(PBR_MATERIAL.name, surface >= 0 ? { ...values, surface } : values, `studio ${key}`);
      if (surface >= 0) material.define('SURFACE', true);
      this.materials.set(key, material);
    }
    return material;
  }

  private mesh(geometry: Geometry, material: Material, name: string, x = 0, y = 0, z = 0): Mesh {
    const mesh = new Mesh(geometry, material, name);
    mesh.setPosition(x, y, z);
    mesh.receiveShadow = true;
    return mesh;
  }

  // ---------- 방과 배경 ----------

  private createRoom(): Node {
    const [w, d] = [ROOM.right - ROOM.side, ROOM.front - ROOM.back];
    const [cx, cz] = [(ROOM.right + ROOM.side) / 2, (ROOM.front + ROOM.back) / 2];
    const floor = this.material('floor', { baseColor: linearHex(0x8a6547), metersPerUnit: 1 }, SURFACE_KINDS.wood);
    const wall = this.material('wall', { baseColor: linearHex(0x5d6a66), metersPerUnit: 1 }, SURFACE_KINDS.plaster);
    return new Node('room').add(
      this.mesh(planeGeometry({ width: w, height: d }).rotateX(-Math.PI / 2), floor, 'floor', cx, -0.004, cz),
      this.mesh(planeGeometry({ width: w, height: ROOM.height }), wall, 'back wall', cx, ROOM.height / 2, ROOM.back),
      this.mesh(planeGeometry({ width: d, height: ROOM.height }).rotateY(Math.PI / 2), wall, 'side wall', ROOM.side, ROOM.height / 2, cz),
    );
  }

  /** 종이: 위에서 늘어뜨려 바닥으로 둥글게 이어 깐다 */
  private createPaper(): Node {
    const sheet = this.mesh(paperSheet(), this.paper, 'paper');
    const top: [number, number, number][] = Array.from({ length: 25 }, (_, i) => {
      const [x, z, nx, nz] = paperLine(i / 24);
      return [x - nx * 0.03, PAPER.height + 0.01, z - nz * 0.03];
    });
    const roll = this.mesh(clayRoll(top, 0.04, 3, 120), this.clays.get(CLAY.kraft), 'paper roll');
    const node = new Node('backdrop').add(sheet, roll);
    for (const t of [0.012, 0.5, 0.988]) {
      const [x, z, nx, nz] = paperLine(t);
      node.add(this.mesh(rod(0.022).scale(1, PAPER.height, 1), this.clays.get(CLAY.gear), 'paper stand', x - nx * 0.09, 0, z - nz * 0.09));
    }
    return node;
  }

  // ---------- 인터뷰어 ----------

  /** 어깨 너머로 보이는 점토 인터뷰어. 등을 보이고 앉아 인물 쪽(-Z)을 본다 */
  private createInterviewer(): Node {
    const node = new Node('interviewer').setPosition(...INTERVIEWER);
    const c = (hex: number) => this.clays.get(hex);
    const limb = (points: readonly Vec3[], radius: number, seed: number) => clayRoll(points, radius, seed);
    const both = (make: (side: number) => Geometry) => mergeGeometries([make(-1), make(1)]);
    node.add(
      this.mesh(clayTurned([[0, 0.42], [0.2, 0.42], [0.215, 0.44], [0.2, 0.47], [0, 0.475]], 201), c(CLAY.stool), 'stool'),
      this.mesh(mergeGeometries([0, 1, 2, 3].map((i) => limb([[0.13 * (i & 1 ? 1 : -1), 0.43, 0.13 * (i & 2 ? 1 : -1)], [0.17 * (i & 1 ? 1 : -1), 0.02, 0.17 * (i & 2 ? 1 : -1)]], 0.018, 202 + i))), c(CLAY.stool), 'stool legs'),
      this.mesh(both((s) => limb([[s * 0.09, 0.54, 0.02], [s * 0.11, 0.55, -0.36], [s * 0.115, 0.46, -0.43], [s * 0.115, 0.1, -0.4]], 0.075, 210 + s)), c(CLAY.trousers), 'legs'),
      this.mesh(both((s) => clayBall(0.06, [1, 0.7, 1.7], 214 + s, 0.004).translate(s * 0.115, 0.045, -0.45)), c(CLAY.shoe), 'shoes'),
      this.mesh(mergeGeometries([clayBall(0.2, [0.98, 1.5, 0.72], 220, 0.01, 40).translate(0, 0.78, 0), limb([[-0.17, 0.985, 0], [0, 1.02, 0.005], [0.17, 0.985, 0]], 0.072, 221)]), c(CLAY.sweater), 'body'),
      this.mesh(both((s) => limb([[s * 0.2, 0.975, 0], [s * 0.265, 0.78, -0.02], [s * 0.2, 0.68, -0.2], [s * 0.08, 0.7, -0.31]], 0.056, 224 + s)), c(CLAY.sweater), 'arms'),
      this.mesh(both((s) => clayBall(0.045, [1, 0.8, 1.2], 228 + s, 0.003).translate(s * 0.065, 0.7, -0.34)), c(CLAY.skin), 'hands'),
      this.mesh(mergeGeometries([limb([[0, 1.0, 0.005], [0, 1.12, -0.005]], 0.05, 230), clayBall(0.118, [0.92, 1.12, 1], 231, 0.004, 40).translate(0, 1.225, -0.015), both((s) => clayBall(0.026, [0.5, 1.1, 0.8], 232 + s, 0.001, 14).translate(s * 0.108, 1.215, 0))]), c(CLAY.skin), 'head'),
      this.mesh(knead(mergeGeometries([clayBall(0.128, [0.97, 0.98, 0.95], 236, 0.012, 40).translate(0, 1.265, 0.022), clayBall(0.05, [1.1, 1, 1], 237, 0.006).translate(0.01, 1.39, 0.055)]), 238, 0.006, 0.03), c(CLAY.hair), 'hair'),
      this.mesh(both((s) => clayBall(0.0125, [0.85, 1.25, 0.7], 242 + s, 0, 14).translate(s * 0.04, 1.232, -0.128)), c(CLAY.hair), 'eyes'),
      this.mesh(clayBall(0.017, [0.85, 0.9, 1], 245, 0.001, 14).translate(0, 1.203, -0.134), c(CLAY.skin), 'nose'),
      this.mesh(clayRoll([[-0.02, 1.168, -0.119], [0, 1.162, -0.124], [0.02, 1.168, -0.119]], 0.004, 246), c(CLAY.mouth), 'mouth'),
      this.mesh(clayBox(0.17, 0.018, 0.23, 0.008, 240, 0.002).rotateX(0.35).translate(0, 0.7, -0.4), c(CLAY.note), 'notebook'),
    );
    return node;
  }

  // ---------- 장비 ----------

  private createLamp(name: string, width: number, height: number): Lamp {
    const dark = this.clays.get(CLAY.gear);
    const face = new Material(PBR_MATERIAL.name, { baseColor: linearHex(0xfbf3e4), roughness: 0.7 }, `studio lamp ${name}`);
    const root = new Node(`lamp ${name}`);
    const head = new Node('lamp yaw');
    // 빛나는 면이 -Z를 보게 뒤로 돌린 판. 상자는 그 뒤에 선다
    head.add(
      new Node('lamp tilt').add(
        this.mesh(clayBox(width + 0.05, height + 0.05, 0.14, 0.04, 300, 0.004), dark, 'lamp box', 0, 0, 0.085),
        this.mesh(planeGeometry({ width: width * 0.94, height: height * 0.94 }).rotateY(Math.PI), face, 'lamp face', 0, 0, 0.006),
      ),
    );
    const pole = new Node('lamp pole').add(this.mesh(rod(0.016), this.clays.get(CLAY.steel), 'pole', 0, 0, 0.13));
    const legs = mergeGeometries([0, 1, 2].map((i) => {
      const a = (i / 3) * Math.PI * 2;
      return clayRoll([[0, 0.24, 0.13], [Math.sin(a) * 0.3, 0.015, 0.13 + Math.cos(a) * 0.3]], 0.012, 310 + i);
    }));
    const foot = this.mesh(legs, this.clays.get(CLAY.steel), 'lamp foot');
    root.add(head, pole, foot);
    return { root, head, pole, foot, face };
  }

  private createRig(color: number, index: number): Rig {
    const root = new Node(`camera ${index + 1}`);
    const head = new Node('camera head');
    const glass = this.material('lens', { baseColor: linearHex(0x101a2a), roughness: 0.08 });
    head.add(
      this.mesh(
        mergeGeometries([
          clayBox(0.13, 0.13, 0.22, 0.025, 320, 0.003).translate(0, 0, 0.06),
          clayRoll([[0, 0.06, 0.14], [0, 0.115, 0.1], [0, 0.115, 0.0], [0, 0.06, -0.03]], 0.014, 321),
        ]),
        this.clays.get(color), 'camera body',
      ),
      this.mesh(cylinderGeometry({ radiusTop: 0.052, radiusBottom: 0.046, height: 0.13, radialSegments: 24 }).rotateX(-Math.PI / 2), this.clays.get(CLAY.gear), 'camera barrel', 0, 0, -0.11),
      this.mesh(sphereGeometry({ radius: 0.042, widthSegments: 20, heightSegments: 12 }).scale(1, 1, 0.35), glass, 'camera lens', 0, 0, -0.172),
    );
    const legs = this.mesh(tripodLegs(), this.clays.get(CLAY.gear), 'camera legs');
    root.add(head, legs);
    return { root, head, legs };
  }
}

/** 높이 1인 세 다리 (세로로만 늘인다) */
const tripodLegs = (): Geometry =>
  mergeGeometries([0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2;
    return clayRoll([[0, 1, 0], [Math.sin(a) * 0.27, 0.01, Math.cos(a) * 0.27]], 0.014, 330 + i);
  }));

/** 종이 한 장: 위 끝에서 내려와 바닥 앞까지. 앞면이 인물 쪽이다 */
export function paperSheet(): Geometry {
  const { height, sweep, floor } = PAPER;
  const g = planeGeometry({ width: 1, height: 1, widthSegments: 110, heightSegments: 48 });
  const p = g.attribute('position').array;
  const straight = height - sweep;
  const arc = (Math.PI / 2) * sweep;
  const total = straight + arc + (floor - sweep);
  for (let i = 0; i < p.length; i += 3) {
    const [x, z, nx, nz] = paperLine(1 - (p[i] + 0.5));
    const at = (0.5 - p[i + 1]) * total;
    let y = height - at;
    let out = 0;
    if (at > straight + arc) [y, out] = [0, sweep + (at - straight - arc)];
    else if (at > straight) {
      const a = (at - straight) / sweep;
      [y, out] = [sweep - Math.sin(a) * sweep, sweep - Math.cos(a) * sweep];
    }
    p[i] = x + nx * out;
    p[i + 1] = y + 0.002;
    p[i + 2] = z + nz * out;
  }
  // 늘어뜨린 종이의 느슨한 물결
  return knead(g, 7, 0.005, 0.7);
}
