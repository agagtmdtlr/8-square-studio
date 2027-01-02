import { type Geometry, latheGeometry, mergeGeometries, roundedBoxGeometry } from '../../../../lib/geometry';
import { PULL } from '../../pull';

/** 당기는 레버의 모양 (docs/content/twoHands.md "당기는 레버"). 두 팔이 가로 손잡이를 양 끝에서 잡는다 */

const { length: L, gripRadius: R, half: HALF, sunk: SUNK } = PULL;
/** 팔의 가운데가 손잡이 가운데에서 떨어진 거리 */
const ARM = HALF + 0.004;
const SIDES = [-1, 1] as const;

/** 축을 원점으로 선 두 팔 */
export const armsGeometry = (): Geometry =>
  mergeGeometries(SIDES.map((s) => roundedBoxGeometry({ width: 0.008, height: L + 0.008, depth: 0.015, segments: 4, radius: 0.0028 }).translate(s * ARM, L / 2, 0)));

/** 손잡이 양 끝의 둥근 머리 */
export const headsGeometry = (): Geometry =>
  mergeGeometries(
    SIDES.map((s) =>
      latheGeometry({ segments: 56, points: [[0, -0.005], [0.0155, -0.005], [0.0172, -0.0042], [0.018, -0.0025], [0.018, 0.0025], [0.0172, 0.0042], [0.0155, 0.005], [0.006, 0.0056], [0, 0.0058]] })
        .rotateZ((-s * Math.PI) / 2).translate(s * ARM, L, 0)),
  );

/** 두 팔 사이의 손잡이. 가운데가 살짝 굵다 */
export function gripGeometry(): Geometry {
  const points: [number, number][] = [[0, -HALF], [R - 0.0016, -HALF], [R - 0.0012, -HALF + 0.004]];
  for (let i = -4; i <= 4; i++) points.push([R - 0.0007 * (i / 4) ** 2, i * 0.0125]);
  points.push([R - 0.0012, HALF - 0.004], [R - 0.0016, HALF], [0, HALF]);
  return latheGeometry({ segments: 64, points }).rotateZ(Math.PI / 2).translate(0, L, 0);
}

/** 팔이 지나는 홈의 앞뒤 끝 (상판 면, +가 보는 사람 쪽) */
const FROM = -SUNK * Math.tan(PULL.back) - 0.011;
const TO = SUNK * Math.tan(PULL.front) + 0.0135;
const slots = (width: number, height: number, grow: number, y: number, radius: number): Geometry =>
  mergeGeometries(SIDES.map((s) => roundedBoxGeometry({ width, height, depth: TO - FROM + grow, segments: 4, radius }).translate(s * ARM, y, (FROM + TO) / 2)));

/** 홈을 두른 쇠 틀과 그 속의 어두운 홈 */
export const framesGeometry = (): Geometry => slots(0.024, 0.006, 0.014, 0.001, 0.0026);
export const slotsGeometry = (): Geometry => slots(0.0118, 0.002, 0, 0.0036, 0.0009);
