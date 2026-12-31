import { ClayMaterials, ClayYouth } from '../../../../lib/clay';
import { linearHex } from '../../../../lib/math';
import { normalize, quatFromEuler, scale, sub, type Vec3 } from '../../../../lib/math/math';
import { PanelShadowFeature, type RenderContext } from '../../../../lib/render';
import { Material, Node, Scene, SceneLights } from '../../../../lib/scene';
import { SURFACE_KINDS } from '../../../../lib/shading/surfaceKinds';
import { installShading, PBR_MATERIAL } from '../../../../lib/shading/wgsl';
import { INTERVIEWER, SUBJECT, type Backdrop } from '../../layout';
import { CAMERA_COLORS, measureSubject, type Subject } from '../../shots';
import { LAMPS, lampColor, lampPanel, tinted, WHITE_TINT, type LampName, type LightSetting } from '../../lighting';
import type { SetName } from '../../sets';
import { type BaseGroup, CLAYS, type FiledSet, type StudioMaterial } from '../../studioLook';
import { TUNED } from '../../tuning';
import { StudioModel } from './studioModel';
import { StudioSets, type SetView } from './studioSets';

/** 나타나고 사라지는 빠르기 (1/초) */
const POP = 9;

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

/** 받는 모델 (GLB): 방·인터뷰어·장비(리소스 `interview-studio/base`), 앉은 청년(`clay-set/youth`). 배경은 `adoptSet`으로 하나씩 받는다 */
export interface StudioModels {
  readonly base: () => Promise<ArrayBuffer>;
  readonly youth: () => Promise<ArrayBuffer>;
}

/** 조명 하나의 모형: 갓이 빛을 내는 쪽(-Z)을 보고, 다리는 바닥까지 곧게 선다. 갓은 폭 1로 빚어 등의 크기만큼 줄인다 */
interface Lamp {
  readonly root: Node;
  readonly head: Node;
  readonly tilt: Node;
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

/**
 * 인터뷰 스튜디오의 장면 (docs/content/interviewStudio.md): 둥글게 두른 종이 배경, 나머지 배경 넷(`StudioSets`), 앉은 청년, 점토 인터뷰어, 조명 넷과 카메라 모형 9대.
 * 모양은 모두 파일로 받고(`tools/interview-studio/studioParts.ts`가 빚어 구운 것) 움직이는 마디와 재질은 여기서 만든다. 어느 카메라가 켜졌는지는 콘텐츠가 넘긴다.
 */
export class StudioGpuScene {
  readonly scene = new Scene('interview studio');
  readonly youth: ClayYouth;
  /** 기본 파일을 받아 달았거나 실패를 알린 뒤 풀린다 */
  readonly ready: Promise<void>;
  private readonly lights = new SceneLights();
  // 주광과 뒷빛만 그림자를 만든다 (보조광은 그늘을 풀어 줄 뿐이고, 배경등은 인물 뒤에 있다)
  private readonly shadow = new PanelShadowFeature({ panels: 2, size: 1536, fov: 76, near: 0.2, far: 9 });
  private readonly clays: ClayMaterials;
  private readonly floor = new Material(PBR_MATERIAL.name, { baseColor: linearHex(0x8a6547), metersPerUnit: 1, surface: SURFACE_KINDS.wood }, 'studio floor').define('SURFACE', true);
  private readonly wall = new Material(PBR_MATERIAL.name, { baseColor: linearHex(0x5d6a66), metersPerUnit: 1, surface: SURFACE_KINDS.plaster }, 'studio wall').define('SURFACE', true);
  private readonly glass = new Material(PBR_MATERIAL.name, { baseColor: linearHex(0x101a2a), roughness: 0.08 }, 'studio lens');
  private readonly paper = new Material(PBR_MATERIAL.name, { roughness: 0.94, surface: SURFACE_KINDS.paper, metersPerUnit: 1 }, 'studio paper').define('SURFACE', true);
  private readonly room = new Node('room');
  private readonly person = new Node('interviewer').setPosition(...INTERVIEWER);
  private readonly sets: StudioSets;
  private readonly lamps: Readonly<Record<LampName, Lamp>>;
  private readonly rigs: readonly Rig[];
  private readonly interviewer: Pop;
  private readonly gear: Pop;
  private readonly cameras: Pop;
  private disposed = false;

  constructor(
    private readonly render: RenderContext,
    models: StudioModels,
    onError: (error: unknown) => void,
  ) {
    installShading(render);
    this.clays = new ClayMaterials(render);
    render.lights = this.lights;
    render.enable(this.shadow);
    this.shadow.setCount(2);
    this.youth = new ClayYouth(models.youth, onError, () => this.shadow.invalidate());
    this.youth.node.setPosition(...SUBJECT);
    this.lamps = { key: createLamp('key'), fill: createLamp('fill'), rim: createLamp('rim'), back: createLamp('back') };
    this.rigs = CAMERA_COLORS.map((_, i) => createRig(i));
    this.interviewer = new Pop([this.person]);
    this.gear = new Pop(LAMPS.map((name) => this.lamps[name].root));
    this.cameras = new Pop(this.rigs.map((rig) => rig.root));
    this.sets = new StudioSets(this.paper);
    this.scene.add(this.room, this.sets.fixed, this.sets.moving, this.youth.node, this.person, ...this.gear.nodes, ...this.cameras.nodes);
    render.addScene(this.scene);
    this.ready = models
      .base()
      .then((bytes) => this.adoptBase(bytes))
      .catch((error: unknown) => onError(error));
  }

  /** 이 배경을 받아 세울 수 있나 */
  has(name: SetName): boolean {
    return this.sets.has(name);
  }

  /** 받은 배경 파일을 짓는다 */
  adoptSet(name: FiledSet, bytes: ArrayBuffer): void {
    if (this.disposed) return;
    this.sets.adopt(name, new StudioModel(bytes), (key) => this.material(key));
    this.shadow.invalidate();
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
  stage(show: { readonly interviewer: boolean; readonly gear: boolean; readonly cameras: boolean }, set: SetView, seconds: number, now: boolean): void {
    this.interviewer.step(show.interviewer, seconds, now);
    this.gear.step(show.gear, seconds, now);
    this.cameras.step(show.cameras, seconds, now);
    this.sets.step(set, seconds, now);
  }

  /** 카메라 모형 `index`를 놓는다 */
  placeRig(index: number, position: Vec3, target: Vec3): void {
    const { root, head, legs } = this.rigs[index];
    const d = normalize(sub(target, position));
    root.setPosition(position[0], 0, position[2]).setQuaternion(quatFromEuler(0, Math.atan2(-d[0], -d[2]), 0));
    head.setPosition(0, position[1], 0).setQuaternion(quatFromEuler(Math.asin(d[1]), 0, 0));
    legs.setScale(1, position[1] - 0.08, 1);
  }

  /** 빛과 등 모형, 옮긴 배경을 놓는다 (프레임마다). `inShade`면 배경등이 서재의 스탠드 갓 안에 있어 모형을 감춘다 */
  light(setting: LightSetting, eye: Vec3, backdrop: Backdrop, inShade = false): void {
    this.sets.moving.setPosition(backdrop.x, 0, backdrop.z).setQuaternion(quatFromEuler(0, (backdrop.turn * Math.PI) / 180, 0));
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
      const on = name === 'back' && inShade ? 0 : Math.min(1, t.power * 8);
      lamp.root.setPosition(position[0], 0, position[2]);
      lamp.head.setPosition(0, position[1], 0).setQuaternion(quatFromEuler(0, Math.atan2(-normal[0], -normal[2]), 0)).setScale(Math.max(1e-3, t.size * on));
      lamp.tilt.setQuaternion(quatFromEuler(Math.asin(normal[1]), 0, 0));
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
    this.disposed = true;
    this.youth.dispose();
    this.render.removeScene(this.scene);
    this.render.disable(this.shadow.name);
  }

  /** 기본 파일의 무리를 제 마디에 단다. 등과 카메라는 하나씩 받아 여러 번 놓는다 */
  private adoptBase(bytes: ArrayBuffer): void {
    if (this.disposed) return;
    const model = new StudioModel(bytes);
    const attach = (node: Node, group: BaseGroup, own: Partial<Record<StudioMaterial, Material>> = {}) => void node.add(...model.meshes(group, (key) => own[key] ?? this.material(key)));
    attach(this.room, 'room');
    attach(this.person, 'interviewer');
    for (const name of LAMPS) {
      const { tilt, pole, foot, face } = this.lamps[name];
      attach(tilt, name === 'key' ? 'key lamp' : 'lamp', { 'lamp face': face });
      attach(pole, 'lamp pole');
      attach(foot, 'lamp foot');
    }
    this.rigs.forEach(({ head, legs }, i) => {
      attach(head, 'camera head', { 'camera body': this.clays.get(CAMERA_COLORS[i]) });
      attach(legs, 'camera legs');
    });
    this.sets.adoptPaper(model.meshes('backdrop', (key) => this.material(key)));
    this.shadow.invalidate();
  }

  /** 파일에 적힌 이름의 재질 */
  private material(name: StudioMaterial): Material {
    if (name in CLAYS) return this.clays.get(CLAYS[name as keyof typeof CLAYS]);
    const found = { floor: this.floor, wall: this.wall, lens: this.glass, paper: this.paper }[name as string] ?? this.sets.material(name);
    if (!found) throw new Error(`스튜디오 파일의 재질 ${name}을 모릅니다 (studioLook.ts)`);
    return found;
  }
}

function createLamp(name: LampName): Lamp {
  const tilt = new Node('lamp tilt');
  const head = new Node('lamp yaw').add(tilt);
  const [pole, foot] = [new Node('lamp pole'), new Node('lamp foot')];
  const face = new Material(PBR_MATERIAL.name, { baseColor: linearHex(0xfbf3e4), roughness: 0.7 }, `studio lamp ${name}`);
  return { root: new Node(`lamp ${name}`).add(head, pole, foot), head, tilt, pole, foot, face };
}

function createRig(index: number): Rig {
  const [head, legs] = [new Node('camera head'), new Node('camera legs')];
  return { root: new Node(`camera ${index + 1}`).add(head, legs), head, legs };
}
