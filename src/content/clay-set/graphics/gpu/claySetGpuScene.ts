import { ClayMaterials, ClayYouth } from '../../../../lib/clay';
import { buildGltfScene, parseGlb, readMaterials } from '../../../../lib/gltf';
import { linearHex } from '../../../../lib/math';
import { length, normalize, quatFromUnitVectors, scale, sub, type Vec3 } from '../../../../lib/math/math';
import { PanelShadowFeature, type RenderContext } from '../../../../lib/render';
import { Material, Node, Scene, SceneLights } from '../../../../lib/scene';
import { installShading, PBR_MATERIAL } from '../../../../lib/shading/wgsl';
import { lampJoints } from '../../lamp';
import { YOUTH_SPOT } from '../../layout';
import { LAMP_NODES, SET_MATERIALS, type SetMaterialName, SHADOWLESS } from '../../setLook';
import { TUNED } from '../../tuning';

/** 받는 모델 (GLB): 세트와 소품(리소스 `clay-set/set`), 앉은 청년(`clay-set/youth`) */
export interface ClaySetModels {
  readonly set: () => Promise<ArrayBuffer>;
  readonly youth: () => Promise<ArrayBuffer>;
}

/** 작업등에서 움직이는 노드들 (세트 파일을 받은 뒤) */
interface LampRig {
  readonly lower: Node;
  readonly upper: Node;
  readonly elbow: Node;
  readonly head: Node;
}

/**
 * 점토 촬영장의 장면 (docs/content/claySet.md): 책상 위 점토 세트, 앉아서 커피를 마시는 청년, 손으로 끄는 작업등과 그 그림자.
 * 세트와 소품의 모양은 파일로 받고(`tools/clay-set/setParts.ts`가 빚어 구운 것), 색은 `setLook.ts`에서 입힌다.
 * 작업등은 판 광원 하나와 그 원근 그림자(`PanelShadowFeature`)다. 등·카메라의 자리와 동작 차례는 콘텐츠가 넘긴다.
 */
export class ClaySetGpuScene {
  readonly scene = new Scene('clay set');
  /** 앉은 청년 (`step`은 `stepYouth`로, 누르면 `youth.sip()`) */
  readonly youth: ClayYouth;
  private readonly lights = new SceneLights();
  private readonly shadow = new PanelShadowFeature({ panels: 1, size: 2048, fov: 105, near: 0.2, far: 14 });
  private readonly materials = new Map<SetMaterialName, Material>();
  private readonly clays: ClayMaterials;
  /** 세트 파일을 받아 달았거나 실패를 알린 뒤 풀린다 */
  readonly ready: Promise<void>;
  private rig: LampRig | null = null;
  private disposed = false;

  constructor(
    private readonly render: RenderContext,
    models: ClaySetModels,
    onError: (error: unknown) => void,
  ) {
    installShading(render);
    this.clays = new ClayMaterials(render);
    render.lights = this.lights;
    render.enable(this.shadow);
    this.shadow.setCount(1);
    this.youth = new ClayYouth(models.youth, onError, () => this.shadow.invalidate());
    this.youth.node.setPosition(...YOUTH_SPOT);
    this.scene.add(this.youth.node);
    render.addScene(this.scene);
    this.ready = models
      .set()
      .then((bytes) => this.adoptSet(bytes))
      .catch((error: unknown) => onError(error));
  }

  /** 청년이 `dt`초 나아간다. 스톱모션이면 콘텐츠가 찍는 때에만 부른다 */
  stepYouth(dt: number): void {
    this.youth.step(dt);
  }

  /** 작업등을 놓는다: 갓 입 자리, 빛이 나가는 쪽, 전구 색(선형) */
  placeLamp(head: Vec3, direction: Vec3, color: Vec3): void {
    if (this.rig) poseLamp(this.rig, head, direction);
    this.clays.setPrints(TUNED.clay.prints);
    const l = TUNED.lamp;
    const r = TUNED.room;
    this.material('bulb').set('emissive', scale(color, l.strength * 0.45));
    this.material('lamp lip').set('emissive', scale(color, l.strength * 0.05));
    this.lights
      .setSun(normalize(r.rimDirection as Vec3), scale(r.rimColor as Vec3, r.rimStrength))
      .setAmbient(scale(r.sky as Vec3, r.ambient), scale(r.ground as Vec3, r.ambient))
      .setPanels([{ position: head, normal: direction, color: scale(color, l.strength) }], 0.25);
    this.shadow.setReading(0.00004, l.shadowBias);
    this.shadow.setPanel(0, { eye: head, target: [head[0] + direction[0], head[1] + direction[1], head[2] + direction[2]], up: [0, 1, 0] });
  }

  /** 찍는 중 불빛 (스톱모션일 때 켜진다) */
  setRolling(on: boolean): void {
    this.material('tally').set('emissive', on ? [2.4, 0.07, 0.04] : [0, 0, 0]);
  }

  dispose(): void {
    this.disposed = true;
    this.youth.dispose();
    this.render.removeScene(this.scene);
    this.render.disable(this.shadow.name);
  }

  /** 받은 세트에 재질을 입혀 단다. 떠난 뒤에 온 파일은 버린다 */
  private adoptSet(bytes: ArrayBuffer): void {
    if (this.disposed) return;
    const doc = parseGlb(bytes);
    const materials = readMaterials(doc).map(({ name }) => this.material(name as SetMaterialName));
    const model = buildGltfScene(doc, (index) => materials[index], 'clay set parts');
    for (const { mesh } of model.parts) {
      mesh.castShadow = !SHADOWLESS.has(mesh.parent?.name ?? '');
      mesh.receiveShadow = true;
    }
    const nodes = [...model.nodes.values()];
    const find = (name: string): Node => {
      const found = nodes.find((node) => node.name === name);
      if (!found) throw new Error(`세트 파일에 ${name} 노드가 없습니다`);
      return found;
    };
    this.rig = { lower: find(LAMP_NODES.lower), upper: find(LAMP_NODES.upper), elbow: find(LAMP_NODES.elbow), head: find(LAMP_NODES.head) };
    this.scene.add(model.root);
    this.shadow.invalidate();
  }

  /** 이름으로 재질을 받는다. 같은 이름은 하나를 함께 쓴다 */
  private material(name: SetMaterialName): Material {
    let material = this.materials.get(name);
    if (material) return material;
    const look = SET_MATERIALS[name];
    if (!look) throw new Error(`세트 파일의 재질 ${name}이 색 표에 없습니다 (setLook.ts)`);
    if ('clay' in look) material = this.clays.get(look.clay);
    else {
      const { color, surface, ...values } = look;
      material = new Material(PBR_MATERIAL.name, { ...values, baseColor: linearHex(color), surface: surface ?? -1 }, `clay set ${name}`);
      if (surface !== undefined) material.define('SURFACE', true);
    }
    this.materials.set(name, material);
    return material;
  }
}

/** 팔 두 마디를 관절 사이에 걸고 갓을 비추는 쪽으로 돌린다 */
function poseLamp(rig: LampRig, head: Vec3, direction: Vec3): void {
  const { shoulder, elbow, neck } = lampJoints(head);
  const link = (node: Node, from: Vec3, to: Vec3) => {
    const line = sub(to, from);
    node.setPosition(...from).setQuaternion(quatFromUnitVectors([0, 1, 0], normalize(line))).setScale(1, length(line), 1);
  };
  link(rig.lower, shoulder, elbow);
  link(rig.upper, elbow, neck);
  rig.elbow.setPosition(...elbow);
  rig.head.setPosition(...head).setQuaternion(quatFromUnitVectors([0, -1, 0], direction));
}
