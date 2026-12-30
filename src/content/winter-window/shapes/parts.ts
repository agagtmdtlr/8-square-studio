import { Geometry, boxGeometry, capsuleGeometry, cylinderGeometry, latheGeometry, roundedBoxGeometry, sphereGeometry } from '../../../lib/geometry';
import { length, normalize, quatFromUnitVectors, sub, type Quat, type Vec3 } from '../../../lib/math/math';

/** 모양 하나와 놓는 자리 (부모 노드 기준). 재질은 이름으로 가리키고 GPU 쪽에서 입힌다 */
export interface Part {
  readonly name: string;
  readonly geometry: Geometry;
  readonly material: string;
  readonly position: Vec3;
  readonly quaternion?: Quat;
  readonly scale?: Vec3;
}

/** 두 점 사이를 잇는 캡슐 (팔다리·다리). 끝이 둥글어 이음새가 각지지 않는다 */
export function capsuleBetween(name: string, material: string, a: Vec3, b: Vec3, radius: number, squash: Vec3 = [1, 1, 1]): Part {
  const line = sub(b, a);
  const span = Math.max(length(line) - 2 * radius, 0.001);
  return {
    name,
    material,
    geometry: capsuleGeometry({ radius, height: span, capSegments: 6, radialSegments: 14 }),
    position: [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2],
    quaternion: quatFromUnitVectors([0, 1, 0], normalize(line)),
    scale: squash,
  };
}

const blob = (name: string, material: string, radius: number, position: Vec3, scale: Vec3 = [1, 1, 1], quaternion?: Quat): Part => ({
  name,
  material,
  geometry: sphereGeometry({ radius, widthSegments: 24, heightSegments: 16 }),
  position,
  scale,
  quaternion,
});

const soft = (name: string, material: string, size: Vec3, radius: number, position: Vec3, quaternion?: Quat): Part => ({
  name,
  material,
  geometry: roundedBoxGeometry({ width: size[0], height: size[1], depth: size[2], radius, segments: 3 }),
  position,
  quaternion,
});

/**
 * 의자에 앉아 노트북을 치는 남자 (원점 = 의자 밑 바닥, −Z를 본다). 각진 조각을 덧대지 않고 캡슐·타원체로만 짓는다 (docs/content/winterWindow.md).
 * 몸을 앞으로 살짝 숙여 어깨가 둥글게 말리고, 두 손은 책상 위 키보드에 있다.
 */
export function manParts(): Part[] {
  const parts: Part[] = [];
  const hip: Vec3 = [0, 0.56, 0.02];
  const chest: Vec3 = [0, 0.99, -0.1];
  for (const side of [-1, 1]) {
    const knee: Vec3 = [0.1 * side, 0.54, -0.42];
    const ankle: Vec3 = [0.1 * side, 0.1, -0.5];
    parts.push(capsuleBetween(`thigh ${side}`, 'trousers', [0.1 * side, 0.56, 0.02], knee, 0.078));
    parts.push(capsuleBetween(`shin ${side}`, 'trousers', knee, ankle, 0.062));
    parts.push(blob(`shoe ${side}`, 'shoe', 0.06, [0.1 * side, 0.05, -0.56], [0.85, 0.7, 1.7]));
    const shoulder: Vec3 = [0.2 * side, 1.05, -0.08];
    const elbow: Vec3 = [0.23 * side, 0.82, -0.2];
    const wrist: Vec3 = [0.1 * side, 0.8, -0.58];
    parts.push(blob(`shoulder ${side}`, 'hoodie', 0.085, shoulder, [1, 0.95, 1]));
    parts.push(capsuleBetween(`upper arm ${side}`, 'hoodie', shoulder, elbow, 0.062));
    parts.push(capsuleBetween(`forearm ${side}`, 'hoodie', elbow, wrist, 0.05));
    parts.push(blob(`hand ${side}`, 'skin', 0.04, [0.09 * side, 0.78, -0.63], [1, 0.55, 1.3]));
  }
  parts.push(capsuleBetween('torso', 'hoodie', hip, chest, 0.17, [1.12, 1, 0.82]));
  parts.push(blob('pelvis', 'trousers', 0.15, [0, 0.55, 0.0], [1.15, 0.8, 1]));
  parts.push(blob('chest', 'hoodie', 0.17, [0, 1.0, -0.09], [1.18, 0.9, 0.85]));
  parts.push(blob('hood', 'hoodie', 0.1, [0, 1.12, 0.0], [1.3, 0.7, 0.9]));
  parts.push(capsuleBetween('neck', 'skin', [0, 1.1, -0.1], [0, 1.2, -0.15], 0.045));
  parts.push(blob('head', 'skin', 0.108, [0, 1.3, -0.18], [0.92, 1.08, 1]));
  parts.push(blob('hair', 'hair', 0.114, [0, 1.325, -0.165], [0.96, 1.02, 1.02]));
  return parts;
}

/** 등받이가 곡선 널빤지인 나무 의자 (붉은 방석). 원점 = 의자 밑 바닥, 등받이가 +Z */
export function chairParts(): Part[] {
  const parts: Part[] = [];
  parts.push(soft('seat', 'wood', [0.46, 0.05, 0.44], 0.02, [0, 0.46, -0.02]));
  parts.push(soft('cushion', 'redCloth', [0.4, 0.06, 0.38], 0.028, [0, 0.505, -0.02]));
  parts.push(soft('backrest', 'redCloth', [0.4, 0.34, 0.05], 0.022, [0, 0.76, 0.22], quatFromUnitVectors([0, 0, 1], normalize([0, 0.12, 1]))));
  for (const x of [-1, 1]) {
    parts.push(capsuleBetween(`front leg ${x}`, 'wood', [0.2 * x, 0.02, -0.19], [0.2 * x, 0.45, -0.19], 0.02));
    parts.push(capsuleBetween(`back leg ${x}`, 'wood', [0.2 * x, 0.02, 0.19], [0.2 * x, 0.9, 0.22], 0.02));
  }
  parts.push(capsuleBetween('rung', 'wood', [-0.2, 0.22, 0.19], [0.2, 0.22, 0.19], 0.013));
  return parts;
}

/** 병 (곡면 옆모습을 돌려 만든다) */
function bottle(name: string, material: string, radius: number, height: number, position: Vec3): Part {
  const neck = height * 0.78;
  return {
    name,
    material,
    geometry: latheGeometry({
      points: [[0, 0], [radius * 0.92, 0], [radius, height * 0.06], [radius, neck * 0.7], [radius * 0.45, neck], [radius * 0.34, neck + height * 0.02], [radius * 0.34, height * 0.96], [radius * 0.4, height], [0, height]] as [number, number][],
      segments: 18,
    }),
    position,
  };
}

/** 작은 책상과 그 위·아래의 물건 (원점 = 책상 가운데 밑 바닥). 노트북은 화면이 +Z(방 안쪽)를 본다 */
export function deskParts(deskHeight: number): Part[] {
  const parts: Part[] = [];
  parts.push(soft('top', 'wood', [0.95, 0.045, 0.52], 0.018, [0, deskHeight, 0]));
  parts.push(soft('shelf', 'wood', [0.88, 0.03, 0.46], 0.012, [0, 0.24, 0]));
  for (const x of [-1, 1]) for (const z of [-1, 1]) parts.push(capsuleBetween(`leg ${x}${z}`, 'wood', [0.43 * x, 0, 0.22 * z], [0.43 * x, deskHeight, 0.22 * z], 0.02));
  // 아래 선반의 책더미
  const books: [string, number, number][] = [['book a', 0.34, 0.035], ['book b', 0.3, 0.028], ['book c', 0.36, 0.04], ['book d', 0.28, 0.03]];
  let y = 0.255;
  books.forEach(([name, w, t], i) => {
    parts.push(soft(name, i % 2 ? 'paper' : 'bookCover', [w, t, 0.24], 0.006, [-0.2 + (i % 2) * 0.03, y + t / 2, 0.02], quatFromUnitVectors([0, 0, 1], normalize([0.05 * (i - 1.5), 0, 1]))));
    y += t;
  });
  parts.push(soft('book e', 'bookCover', [0.32, 0.05, 0.22], 0.008, [0.22, 0.28, -0.02]));
  // 책상 위: 노트북 (밑판 + 뒤로 젖힌 화면), 병, 종이
  const top = deskHeight + 0.0225;
  parts.push(soft('laptop base', 'laptopBody', [0.32, 0.016, 0.22], 0.008, [-0.04, top + 0.008, -0.02]));
  const tilt = quatFromUnitVectors([0, 0, 1], normalize([0, 0.42, 1]));
  parts.push(soft('laptop lid', 'laptopBody', [0.32, 0.215, 0.011], 0.005, [-0.04, top + 0.125, -0.145], tilt));
  parts.push({
    name: 'laptop screen',
    material: 'screen',
    geometry: boxGeometry({ width: 0.29, height: 0.185, depth: 0.002 }),
    position: [-0.04, top + 0.127, -0.138],
    quaternion: tilt,
  });
  parts.push(bottle('bottle a', 'glassBottle', 0.032, 0.2, [0.3, top, -0.08]));
  parts.push(bottle('bottle b', 'darkBottle', 0.026, 0.15, [0.37, top, 0.02]));
  parts.push(bottle('bottle c', 'glassBottle', 0.02, 0.11, [0.25, top, 0.07]));
  parts.push({
    name: 'cup',
    material: 'cup',
    geometry: latheGeometry({ points: [[0, 0], [0.034, 0], [0.04, 0.09], [0.037, 0.092], [0.031, 0.01]] as [number, number][], segments: 18 }),
    position: [-0.34, top, 0.12],
  });
  parts.push(soft('notebook', 'paper', [0.2, 0.012, 0.15], 0.004, [0.13, top + 0.006, 0.1], quatFromUnitVectors([0, 0, 1], normalize([-0.25, 0, 1]))));
  parts.push(soft('papers', 'paper', [0.17, 0.01, 0.12], 0.003, [-0.34, top + 0.005, -0.12], quatFromUnitVectors([0, 0, 1], normalize([0.4, 0, 1]))));
  return parts;
}

/** 길가의 가로등: 가는 기둥과 팔, 불 켜진 머리 (원점 = 기둥 밑). `armX`가 머리 쪽 */
export function lampPostParts(height: number, armX: number): Part[] {
  return [
    { name: 'pole', material: 'steel', geometry: cylinderGeometry({ radiusTop: 0.04, radiusBottom: 0.07, height, radialSegments: 10 }), position: [0, height / 2, 0] },
    capsuleBetween('arm', 'steel', [0, height - 0.05, 0], [armX, height + 0.1, 0], 0.03),
    blob('lamp', 'lampLight', 0.14, [armX, height + 0.04, 0], [1.4, 0.55, 1]),
  ];
}

/** 행인의 그림자 같은 모습: 두툼한 외투와 머리 (원점 = 발밑) */
export function walkerParts(height: number): Part[] {
  const body = height * 0.5;
  return [
    capsuleBetween('coat', 'coat', [0, height * 0.35, 0], [0, height * 0.78, 0], height * 0.13, [1.15, 1, 0.8]),
    capsuleBetween('legs', 'coat', [0, 0.05, 0], [0, body * 0.75, 0], height * 0.07),
    blob('head', 'skin', height * 0.065, [0, height * 0.93, 0]),
  ];
}

/** 빨간 승합차 (원점 = 바퀴 밑 가운데, 앞이 −X). 모서리를 모두 둥글렸다 */
export function vanParts(): Part[] {
  const parts: Part[] = [];
  parts.push(soft('body', 'vanPaint', [3.5, 1.0, 1.55], 0.22, [0, 0.82, 0]));
  parts.push(soft('cabin', 'vanPaint', [2.15, 0.62, 1.48], 0.26, [0.35, 1.5, 0]));
  parts.push(soft('side window', 'vanGlass', [1.75, 0.38, 1.5], 0.1, [0.38, 1.52, 0]));
  parts.push(soft('windshield', 'vanGlass', [0.1, 0.42, 1.34], 0.05, [-0.7, 1.46, 0], quatFromUnitVectors([0, 1, 0], normalize([-0.45, 1, 0]))));
  for (const x of [-1.1, 1.1]) for (const z of [-0.72, 0.72]) {
    parts.push({ name: 'wheel', material: 'tyre', geometry: cylinderGeometry({ radiusTop: 0.34, radiusBottom: 0.34, height: 0.24, radialSegments: 22 }), position: [x, 0.34, z], quaternion: quatFromUnitVectors([0, 1, 0], [0, 0, 1]) });
  }
  parts.push(soft('bumper', 'tyre', [0.14, 0.2, 1.5], 0.07, [-1.78, 0.45, 0]));
  parts.push(blob('headlight', 'headLight', 0.14, [-1.74, 0.88, -0.5], [0.5, 0.8, 1.1]));
  parts.push(blob('headlight', 'headLight', 0.14, [-1.74, 0.88, 0.5], [0.5, 0.8, 1.1]));
  parts.push(blob('tail light', 'tailLight', 0.1, [1.76, 0.95, -0.55], [0.4, 1.5, 0.8]));
  parts.push(blob('tail light', 'tailLight', 0.1, [1.76, 0.95, 0.55], [0.4, 1.5, 0.8]));
  return parts;
}
