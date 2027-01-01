import { add, clamp, cross, dot, length, normalize, quatFromAxisAngle, quatFromUnitVectors, quatMultiply, quatRotateVec3, scale, sub, type Quat, type Vec3 } from '../math/math';

/**
 * 1인칭 팔의 자세 계산 (docs/lib/arms.md). 모델의 묶은 자세(관절 자리)와 손목이 갈 곳을 받아, 관절마다
 * 묶은 자세에서 얼마나 돌고 어디로 가는지를 낸다. 뼈의 축 방향을 묻지 않으므로 어느 모델에나 쓴다. GPU와 DOM에 의존하지 않는다.
 */

export const FINGERS = ['thumb', 'index', 'middle', 'ring', 'pinky'] as const;
export type Finger = (typeof FINGERS)[number];
/** 손가락 하나의 마디 셋과 끝의 자리 (손바닥 쪽부터) */
export type FingerRest = readonly [Vec3, Vec3, Vec3, Vec3];

/** 묶은 자세의 팔 하나 (모델 공간, 미터) */
export interface ArmRest {
  readonly shoulder: Vec3;
  readonly elbow: Vec3;
  readonly wrist: Vec3;
  readonly fingers: Readonly<Record<Finger, FingerRest>>;
  /** 손바닥이 보는 쪽 (단위 벡터) */
  readonly palm: Vec3;
  /** 팔꿈치가 굽는 축 (위팔 → 아래팔로 도는 오른손 방향) */
  readonly hinge: Vec3;
}

/** 손가락 하나의 굽힘 (라디안, 묶은 자세에서 더 굽는 만큼): 뿌리 마디, 가운데 마디, 끝 마디, 엄지 쪽으로 벌림 */
export type FingerBend = readonly [root: number, middle: number, tip: number, spread: number];
export type HandShape = Readonly<Record<Finger, FingerBend>>;

/** 손목이 갈 곳 */
export interface ArmGoal {
  readonly shoulder: Vec3;
  readonly wrist: Vec3;
  /** 손목에서 가운뎃손가락 뿌리로 가는 쪽 */
  readonly forward: Vec3;
  /** 손바닥이 보는 쪽 */
  readonly palm: Vec3;
  /** 팔꿈치가 향하는 쪽 */
  readonly pole: Vec3;
  readonly shape: HandShape;
}

/** 관절 하나: 묶은 자세에서 돈 만큼과 관절의 새 자리 */
export interface JointPose {
  readonly turn: Quat;
  readonly at: Vec3;
}

export interface ArmPose {
  readonly upper: JointPose;
  /** 아래팔. 비틀림이 없는 팔꿈치 쪽 */
  readonly fore: JointPose;
  /** 손목까지의 비틀림 (라디안). 아래팔 뼈가 여럿이면 `twistedFore`로 나눠 갖는다 */
  readonly twist: number;
  readonly foreAxis: Vec3;
  readonly hand: JointPose;
  readonly fingers: Readonly<Record<Finger, readonly [JointPose, JointPose, JointPose]>>;
}

/** 팔을 다 펴지 않는다: 곧게 펴진 순간 팔꿈치가 튀는 것을 막는다 */
const MAX_REACH = 0.985;

/** 두 마디 IK: 팔꿈치와 (닿을 수 있는) 손목의 자리 */
export function solveTwoBone(root: Vec3, goal: Vec3, pole: Vec3, upper: number, fore: number): { elbow: Vec3; wrist: Vec3 } {
  const line = sub(goal, root);
  const reach = clamp(length(line), Math.abs(upper - fore) + 1e-4, (upper + fore) * MAX_REACH);
  const along = normalize(length(line) > 1e-6 ? line : [0, 0, -1]);
  let side = reject(pole, along);
  if (length(side) < 1e-4) side = reject(Math.abs(along[1]) < 0.9 ? [0, -1, 0] : [1, 0, 0], along);
  const x = (upper * upper - fore * fore + reach * reach) / (2 * reach);
  const y = Math.sqrt(Math.max(0, upper * upper - x * x));
  return { elbow: add(root, add(scale(along, x), scale(normalize(side), y))), wrist: add(root, scale(along, reach)) };
}

/** `v`에서 단위 벡터 `axis` 성분을 뺀다 */
const reject = (v: Vec3, axis: Vec3): Vec3 => sub(v, scale(axis, dot(v, axis)));

/** 단위 벡터 `axis`를 축으로 `from`에서 `to`까지 도는 각 */
function angleAbout(axis: Vec3, from: Vec3, to: Vec3): number {
  const a = reject(from, axis);
  const b = reject(to, axis);
  return Math.atan2(dot(cross(a, b), axis), dot(a, b));
}

/** 방향 `dir`과 옆 기준 `side`를 가진 물체를 `toDir`, `toSide`로 맞추는 회전 */
export function alignFrame(dir: Vec3, side: Vec3, toDir: Vec3, toSide: Vec3): Quat {
  const swing = quatFromUnitVectors(dir, toDir);
  return quatMultiply(quatFromAxisAngle(toDir, angleAbout(toDir, quatRotateVec3(swing, side), toSide)), swing);
}

/** 회전 `q`에서 단위 벡터 `axis`를 축으로 돈 각 (swing-twist 분해, -π~π) */
export function twistAngle(q: Quat, axis: Vec3): number {
  const half = Math.atan2(q[0] * axis[0] + q[1] * axis[1] + q[2] * axis[2], q[3]);
  const full = half * 2;
  return full > Math.PI ? full - 2 * Math.PI : full < -Math.PI ? full + 2 * Math.PI : full;
}

const conjugate = (q: Quat): Quat => [-q[0], -q[1], -q[2], q[3]];

/** 묶은 자세와 목표로 팔 하나의 자세를 푼다 */
export function solveArm(rest: ArmRest, goal: ArmGoal): ArmPose {
  const upperRest = sub(rest.elbow, rest.shoulder);
  const foreRest = sub(rest.wrist, rest.elbow);
  const { elbow, wrist } = solveTwoBone(goal.shoulder, goal.wrist, goal.pole, length(upperRest), length(foreRest));
  const upperDir = normalize(sub(elbow, goal.shoulder));
  const foreDir = normalize(sub(wrist, elbow));
  const hinge = normalize(cross(upperDir, foreDir));
  const upper = { turn: alignFrame(normalize(upperRest), rest.hinge, upperDir, hinge), at: goal.shoulder };
  const fore = { turn: alignFrame(normalize(foreRest), rest.hinge, foreDir, hinge), at: elbow };
  const handRest = normalize(sub(rest.fingers.middle[0], rest.wrist));
  const hand = { turn: alignFrame(handRest, rest.palm, goal.forward, goal.palm), at: wrist };
  const twist = twistAngle(quatMultiply(hand.turn, conjugate(fore.turn)), foreDir);
  const fingers = Object.fromEntries(FINGERS.map((name) => [name, bendFinger(rest, name, hand, goal.shape[name])]));
  return { upper, fore, twist, foreAxis: foreDir, hand, fingers: fingers as unknown as ArmPose['fingers'] };
}

/** 아래팔의 `share`(0 팔꿈치 ~ 1 손목) 자리에 있는 뼈의 회전. 사람의 아래팔처럼 손목으로 갈수록 더 비튼다 */
export const twistedFore = (pose: ArmPose, share: number): Quat => quatMultiply(quatFromAxisAngle(pose.foreAxis, pose.twist * share), pose.fore.turn);

/** 손가락 마디를 손바닥 쪽으로 굽힌다. 축은 묶은 자세에서 정하므로 마디마다 부모의 회전에 이어 곱하면 된다 */
function bendFinger(rest: ArmRest, name: Finger, hand: JointPose, [root, middle, tip, spread]: FingerBend): readonly [JointPose, JointPose, JointPose] {
  const joints = rest.fingers[name];
  const axis = flexAxis(rest, name);
  const side = spreadAxis(rest);
  let turn = quatMultiply(hand.turn, quatMultiply(quatFromAxisAngle(side, name === 'thumb' ? 0 : spread), quatFromAxisAngle(axis, root)));
  let at = add(hand.at, quatRotateVec3(hand.turn, sub(joints[0], rest.wrist)));
  const first = { turn, at };
  at = add(at, quatRotateVec3(turn, sub(joints[1], joints[0])));
  turn = quatMultiply(turn, quatFromAxisAngle(axis, middle));
  const second = { turn, at };
  at = add(at, quatRotateVec3(turn, sub(joints[2], joints[1])));
  turn = quatMultiply(turn, quatFromAxisAngle(axis, tip));
  return [first, second, { turn, at }];
}

/** 손가락을 엄지 쪽으로 벌리는 축. 왼손과 오른손에서 반대다 */
function spreadAxis(rest: ArmRest): Vec3 {
  const forward = sub(rest.fingers.middle[0], rest.wrist);
  const toThumb = sub(rest.fingers.index[0], rest.fingers.pinky[0]);
  return dot(cross(rest.palm, forward), toThumb) > 0 ? rest.palm : scale(rest.palm, -1);
}

/** 손가락이 굽는 축 (묶은 자세). 엄지는 손바닥 가운데 앞으로 모이고, 나머지는 손바닥 쪽으로 접힌다 */
export function flexAxis(rest: ArmRest, name: Finger): Vec3 {
  const joints = rest.fingers[name];
  const along = normalize(sub(joints[3], joints[0]));
  if (name !== 'thumb') return normalize(cross(along, rest.palm));
  const center = scale(add(rest.wrist, rest.fingers.middle[0]), 0.5);
  const opposite = add(add(center, scale(sub(rest.fingers.middle[0], rest.wrist), 0.5)), scale(rest.palm, 0.045));
  return normalize(cross(along, sub(opposite, joints[3])));
}
