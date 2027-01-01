import { Geometry, latheGeometry, mergeGeometries, roundedBoxGeometry } from '../../../../lib/geometry';
import { DIAL } from '../../dial';

/** 다이얼의 모양 (docs/content/twoHands.md "다이얼"). 꼭지 밑면 가운데가 원점, +Y가 축, -Z가 가운데 눈금 쪽 */

const { radius: R, height: H } = DIAL;
/** 손이 미끄러지지 않게 세로로 판 골의 수와 깊이 */
const FLUTES = 36;
const FLUTE_DEPTH = 0.0011;

/** 꼭지의 옆모습: 반지름, 높이, 골의 깊이 몫 */
const PROFILE: readonly (readonly [number, number, number])[] = [
  [R + 0.0042, -0.001, 0], [R + 0.0042, 0.0022, 0], [R + 0.0038, 0.0031, 0], [R + 0.0028, 0.0036, 0], [R + 0.0008, 0.0039, 0], [R + 0.0001, 0.0044, 0], [R, 0.0054, 0.3],
  [R, 0.0066, 1], [R, 0.012, 1], [R, 0.018, 1], [R, 0.024, 1], [R, H - 0.0052, 1], [R - 0.0001, H - 0.004, 0.5], [R - 0.0004, H - 0.003, 0],
  [R - 0.001, H - 0.0016, 0], [R - 0.0021, H - 0.0005, 0], [R - 0.0036, H, 0], [R - 0.0046, H - 0.0001, 0], [R - 0.0052, H - 0.0008, 0], [R - 0.0054, H - 0.0016, 0],
];

/** 골을 판 꼭지. 법선은 면의 식에서 바로 구해 이은 자리가 보이지 않는다 */
export function knobGeometry(): Geometry {
  const columns = FLUTES * 10;
  const at = (row: number, column: number): [number, number, number] => {
    const [r, h, cut] = PROFILE[Math.min(PROFILE.length - 1, Math.max(0, row))];
    const angle = (column / columns) * 2 * Math.PI;
    const groove = (0.5 - 0.5 * Math.cos(angle * FLUTES)) ** 2;
    const out = r - FLUTE_DEPTH * cut * groove;
    return [Math.sin(angle) * out, h, Math.cos(angle) * out];
  };
  const position: number[] = [];
  const normal: number[] = [];
  const uv: number[] = [];
  const index: number[] = [];
  PROFILE.forEach((_, row) => {
    for (let c = 0; c <= columns; c++) {
      const [a, b, l, r] = [at(row + 1, c), at(row - 1, c), at(row, c - 0.5), at(row, c + 0.5)];
      const up = a.map((v, k) => v - b[k]);
      const side = r.map((v, k) => v - l[k]);
      const n = [side[1] * up[2] - side[2] * up[1], side[2] * up[0] - side[0] * up[2], side[0] * up[1] - side[1] * up[0]];
      const size = Math.hypot(...n);
      position.push(...at(row, c));
      normal.push(...n.map((v) => v / size));
      uv.push(c / columns, row / (PROFILE.length - 1));
      if (row && c) {
        const p = row * (columns + 1) + c;
        const q = p - columns - 1;
        index.push(q - 1, q, p, q - 1, p, p - 1);
      }
    }
  });
  return new Geometry('dial knob')
    .setAttribute('position', new Float32Array(position), 3)
    .setAttribute('normal', new Float32Array(normal), 3)
    .setAttribute('uv', new Float32Array(uv), 2)
    .setIndex(index);
}

/** 윗면에 박은 쇠 원판: 가운데가 살짝 꺼졌다 */
export const discGeometry = (): Geometry =>
  latheGeometry({ segments: 96, points: [[R - 0.0054, H - 0.0022], [R - 0.0056, H - 0.0013], [R - 0.0064, H - 0.001], [0.012, H - 0.0013], [0.006, H - 0.0016], [0, H - 0.0017]] });

/** 꼭지가 가리키는 쪽의 흰 줄: 윗면과 치마 */
export const pointerGeometry = (): Geometry =>
  mergeGeometries([
    roundedBoxGeometry({ width: 0.0022, height: 0.0012, depth: 0.0125, segments: 2, radius: 0.0005 }).translate(0, H - 0.0011, -0.0125),
    roundedBoxGeometry({ width: 0.002, height: 0.0014, depth: 0.0042, segments: 2, radius: 0.0005 }).translate(0, 0.0034, -(R + 0.0021)),
  ]);

/** 상판에 새긴 눈금. 양 끝과 가운데가 길다 */
export function marksGeometry(): Geometry {
  return mergeGeometries(
    Array.from({ length: DIAL.marks }, (_, i) => {
      const long = i % ((DIAL.marks - 1) / 2) === 0;
      const depth = long ? 0.0085 : 0.0055;
      const angle = (i / (DIAL.marks - 1)) * 2 * DIAL.range - DIAL.range;
      return roundedBoxGeometry({ width: long ? 0.0019 : 0.0013, height: 0.0008, depth, segments: 1, radius: 0.0003 }).translate(0, 0, -(R + 0.0085 + depth / 2)).rotateY(-angle);
    }),
  );
}
