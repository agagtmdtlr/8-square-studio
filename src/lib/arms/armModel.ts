import { Geometry } from '../geometry';
import { buildGltfScene, decodeImage, gltfTextures, parseGlb, readMaterials } from '../gltf';
import { add, cross, length, normalize, quatRotateVec3, scale, sub, type Quat, type Vec3 } from '../math/math';
import { Material, Node, Skeleton, SkinnedMesh } from '../scene';
import { ARM_SIDES, type ArmSide } from './motion';
import { type ArmGoal, type ArmPose, type ArmRest, FINGERS, type FingerRest, type JointPose, solveArm, twistedFore } from './pose';
import { SKIN_MATERIAL } from './skinMaterial';

/** 아래팔 뼈 둘이 손목의 비틀림을 나눠 갖는 몫 */
const TWIST_SHARE: Readonly<Record<string, number>> = { lowerarm01: 0.25, lowerarm02: 0.8 };

/** 모델에서 읽은 왼팔: 관절 이름 → 묶은 자세의 자리 */
export type ArmJoints = ReadonlyMap<string, Vec3>;

/** 관절 자리로 묶은 자세를 짓는다. `mirror`면 오른팔 */
export function armRest(joints: ArmJoints, mirror: boolean): ArmRest {
  const at = (name: string): Vec3 => {
    const p = joints.get(name);
    if (!p) throw new Error(`팔 모델에 관절 ${name}이 없습니다`);
    return mirror ? [-p[0], p[1], p[2]] : p;
  };
  const fingers = Object.fromEntries(
    FINGERS.map((name, i) => [name, ['1', '2', '3', 'tip'].map((k) => at(`finger${i + 1}-${k}`))]),
  ) as unknown as Record<(typeof FINGERS)[number], FingerRest>;
  const shoulder = at('upperarm01');
  const elbow = at('lowerarm01');
  const wrist = at('wrist');
  // 쉬는 손가락은 손바닥 쪽으로 조금 굽어 있다: 손의 면에 선 두 방향 가운데 손끝이 처진 쪽이 손바닥이다
  const across = sub(fingers.index[0], fingers.pinky[0]);
  const ahead = sub(fingers.middle[0], wrist);
  let palm = normalize(cross(across, ahead));
  const droop = (['index', 'middle', 'ring', 'pinky'] as const).reduce<Vec3>((sum, name) => add(sum, sub(fingers[name][3], fingers[name][0])), [0, 0, 0]);
  if (palm[0] * droop[0] + palm[1] * droop[1] + palm[2] * droop[2] < 0) palm = scale(palm, -1);
  const fold = cross(normalize(sub(elbow, shoulder)), normalize(sub(wrist, elbow)));
  if (length(fold) < 0.02) throw new Error('팔 모델의 팔꿈치가 펴져 있어 굽는 축을 알 수 없습니다');
  return { shoulder, elbow, wrist, fingers, palm, hinge: normalize(fold) };
}

/** 뼈 이름마다 이번 자세의 회전과 자리 */
export function placeBone(name: string, rest: ArmRest, pose: ArmPose, restAt: Vec3): JointPose {
  const from = (joint: JointPose, origin: Vec3, turn: Quat = joint.turn): JointPose => ({ turn, at: add(joint.at, quatRotateVec3(turn, sub(restAt, origin))) });
  if (name.startsWith('upperarm')) return from(pose.upper, rest.shoulder);
  if (name in TWIST_SHARE) return from(pose.fore, rest.elbow, twistedFore(pose, TWIST_SHARE[name]));
  const finger = /^finger(\d)-(\d)$/.exec(name);
  if (finger) return pose.fingers[FINGERS[Number(finger[1]) - 1]][(Number(finger[2]) - 1) as 0 | 1 | 2];
  return from(pose.hand, rest.wrist);
}

interface Arm {
  readonly rest: ArmRest;
  readonly bones: readonly { readonly name: string; readonly node: Node; readonly restAt: Vec3 }[];
}

/**
 * 화면에 놓는 두 팔 (docs/lib/arms.md "모델"). 리소스 `arms/left`의 왼팔을 읽고 오른팔은 거울로 뒤집어 짓는다.
 * 뼈는 모두 `root` 바로 아래의 노드다: 자세(`solveArm`)가 관절마다 자리와 회전을 통째로 내므로 나무로 잇지 않는다.
 * `root`를 눈 자리와 방향에 두면 팔이 시점을 따라온다.
 */
export class FirstPersonArms {
  readonly root = new Node('first person arms');
  readonly material: Material;
  private readonly arms: Readonly<Record<ArmSide, Arm>>;

  private constructor(source: Geometry, names: readonly string[], joints: ArmJoints, material: Material) {
    this.material = material;
    const build = (side: ArmSide): Arm => {
      const mirror = side === 'right';
      const rest = armRest(joints, mirror);
      const inverse = new Float32Array(names.length * 16);
      const bones = names.map((name, i) => {
        const p = joints.get(name)!;
        const restAt: Vec3 = mirror ? [-p[0], p[1], p[2]] : p;
        inverse.set([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -restAt[0], -restAt[1], -restAt[2], 1], i * 16);
        return { name, node: new Node(`${side} ${name}`), restAt };
      });
      this.root.add(...bones.map((b) => b.node));
      const mesh = new SkinnedMesh(mirror ? mirrored(source) : source, material, new Skeleton(bones.map((b) => b.node), inverse), `${side} arm`);
      mesh.castShadow = mesh.receiveShadow = true;
      this.root.add(mesh);
      return { rest, bones };
    };
    this.arms = { left: build('left'), right: build('right') };
  }

  static async load(bytes: ArrayBuffer): Promise<FirstPersonArms> {
    const doc = parseGlb(bytes);
    const infos = readMaterials(doc);
    const textures = await gltfTextures(doc, infos, decodeImage, { anisotropy: 8, label: 'arms' });
    const material = new Material(SKIN_MATERIAL.name, { roughness: 1, metallic: 0 }, 'skin');
    const slots = [['map', 'MAP', infos[0]?.baseColorTexture], ['normalMap', 'NORMAL_MAP', infos[0]?.normalTexture], ['metalRough', 'METAL_ROUGH_MAP', infos[0]?.metallicRoughnessTexture]] as const;
    for (const [slot, define, info] of slots) {
      const texture = info ? textures.get(info.image) : undefined;
      if (texture) material.setTexture(slot, texture).define(define, true);
    }
    const model = buildGltfScene(doc, () => material, 'arm source');
    const mesh = model.parts[0]?.mesh;
    if (!(mesh instanceof SkinnedMesh)) throw new Error('팔 모델에 뼈대가 없습니다');
    model.root.updateWorld(true);
    const joints = new Map<string, Vec3>();
    for (const node of model.nodes.values()) joints.set(node.name, [node.world[12], node.world[13], node.world[14]]);
    return new FirstPersonArms(mesh.geometry, mesh.skeleton.bones.map((b) => b.name), joints, material);
  }

  /** 그 팔의 묶은 자세 (손끝 자리를 셈할 때 쓴다) */
  rest(side: ArmSide): ArmRest {
    return this.arms[side].rest;
  }

  /** 두 팔을 목표로 옮긴다 (눈 기준) */
  pose(goals: Readonly<Record<ArmSide, ArmGoal>>): void {
    for (const side of ARM_SIDES) {
      const { rest, bones } = this.arms[side];
      const pose = solveArm(rest, goals[side]);
      for (const { name, node, restAt } of bones) {
        const { turn, at } = placeBone(name, rest, pose, restAt);
        node.setPosition(...at).setQuaternion(turn);
      }
    }
  }
}

/** x를 뒤집은 지오메트리 (삼각형의 도는 방향도 뒤집는다). 그림 자리와 뼈 무게는 나눠 쓴다 */
export function mirrored(source: Geometry): Geometry {
  const out = new Geometry(`${source.label} mirrored`);
  for (const [name, attribute] of source.attributes) {
    if (name !== 'position' && name !== 'normal') {
      out.setAttribute(name, attribute);
      continue;
    }
    const values = Float32Array.from(attribute.array);
    for (let i = 0; i < values.length; i += attribute.itemSize) values[i] = -values[i];
    out.setAttribute(name, values, attribute.itemSize);
  }
  const index = source.index;
  if (!index) throw new Error('거울로 뒤집을 지오메트리에 색인이 없습니다');
  const flipped = index.slice();
  for (let i = 0; i < flipped.length; i += 3) [flipped[i + 1], flipped[i + 2]] = [flipped[i + 2], flipped[i + 1]];
  return out.setIndex(flipped);
}
