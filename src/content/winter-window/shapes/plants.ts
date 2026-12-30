import { Geometry, cylinderGeometry, latheGeometry, mergeGeometries, planeGeometry } from '../../../lib/geometry';
import { createRandom } from '../../../lib/math';
import type { PlantSpot } from '../layout';

/** 끝이 뾰족하고 길이 방향으로 휘는 잎 하나 (밑이 원점, 위로 자란다). 판을 조각으로 나눠 윤곽과 휨을 준다 */
export function leafGeometry(length: number, width: number, curl: number, rows = 5): Geometry {
  const leaf = planeGeometry({ width: 1, height: 1, widthSegments: 4, heightSegments: rows });
  const position = leaf.attribute('position');
  for (let i = 0; i < position.count; i++) {
    const x = position.array[i * 3];
    const v = position.array[i * 3 + 1] + 0.5;
    // 밑은 좁고 가운데가 가장 넓고 끝은 뾰족한 윤곽
    const outline = Math.sin(Math.PI * Math.pow(v, 0.72)) * (1 - 0.25 * v);
    position.setXYZ(i, x * 2 * outline * width * 0.5, v * length, -curl * v * v * length);
  }
  return leaf.computeVertexNormals();
}

/** 화분 (곡면 옆모습을 돌려 만든다): 입이 넓고 밑이 좁으며 가장자리가 말려 있다 */
export function potGeometry(radius: number, style: PlantSpot['potStyle']): Geometry {
  const r = radius;
  const h = r * (style === 'stone' ? 1.5 : 1.25);
  const profile: [number, number][] =
    style === 'dark'
      ? [[0, 0], [r * 0.62, 0], [r * 0.7, h * 0.08], [r * 0.95, h * 0.9], [r * 1.02, h * 0.98], [r * 0.98, h], [r * 0.86, h], [r * 0.88, h * 0.9]]
      : [[0, 0], [r * 0.55, 0], [r * 0.62, h * 0.06], [r * 0.88, h * 0.88], [r * 1.06, h * 0.93], [r * 1.08, h], [r * 0.99, h], [r * 0.94, h * 0.9]];
  return latheGeometry({ points: profile.map(([x, y]) => [x, y] as [number, number]), segments: 28 });
}

/** 화분 흙 (입 안쪽의 얕은 둔덕) */
export function soilGeometry(radius: number, potHeight: number): Geometry {
  return latheGeometry({ points: [[0, 0.02], [radius * 0.85, 0], [radius * 0.92, -0.01]], segments: 20 }).translate(0, potHeight * 0.92, 0);
}

function stem(length: number, radius: number): Geometry {
  return cylinderGeometry({ radiusTop: radius * 0.6, radiusBottom: radius, height: length, radialSegments: 5, openEnded: true }).translate(0, length / 2, 0);
}

/**
 * 잎과 줄기를 한 지오메트리로 합친 식물 (화분 입 위, 밑이 원점). 씨앗이 같으면 모양도 같다.
 * - broad: 큰 잎이 긴 잎자루 끝에서 퍼진다 (고무나무·몬스테라 느낌)
 * - bush: 작은 둥근 잎이 수북하게 덮는다
 * - tree: 굵은 줄기 하나와 윗부분을 덮는 잎 무리
 * - sprig: 가늘고 긴 잎이 솟는 작은 풀
 * `detail`은 잎 수 배율 (간소화판은 줄인다)
 */
export function plantGeometry(spot: Pick<PlantSpot, 'kind' | 'height' | 'seed'>, detail = 1): Geometry {
  const random = createRandom(spot.seed);
  const range = (a: number, b: number) => a + (b - a) * random();
  const parts: Geometry[] = [];
  const h = spot.height;

  const blade = (length: number, width: number, curl: number, tilt: number, yaw: number, at: [number, number, number], rows = 5) => {
    parts.push(leafGeometry(length, width, curl, rows).rotateX(tilt).rotateY(yaw).translate(...at));
  };

  if (spot.kind === 'broad') {
    const count = Math.round(9 * detail);
    for (let i = 0; i < count; i++) {
      const yaw = (i / count) * Math.PI * 2 + range(-0.3, 0.3);
      const reach = range(0.35, 1) * h;
      const petiole = reach * 0.75;
      const lean = range(0.25, 0.85);
      parts.push(stem(petiole, 0.008).rotateX(lean).rotateY(yaw));
      const top: [number, number, number] = [Math.sin(yaw) * Math.sin(lean) * petiole, Math.cos(lean) * petiole, Math.cos(yaw) * Math.sin(lean) * petiole];
      blade(h * range(0.4, 0.55), h * range(0.3, 0.4), range(0.3, 0.7), lean + range(0.6, 1.1), yaw, top, 6);
    }
  } else if (spot.kind === 'bush') {
    const count = Math.round(70 * detail);
    for (let i = 0; i < count; i++) {
      const yaw = range(0, Math.PI * 2);
      const tilt = range(0.2, 1.5);
      const spread = range(0.05, 0.3) * h;
      const base: [number, number, number] = [Math.sin(yaw) * spread, range(0.05, 0.8) * h, Math.cos(yaw) * spread];
      blade(h * range(0.2, 0.32), h * range(0.12, 0.2), range(0.1, 0.4), tilt, yaw, base, 3);
    }
    parts.push(stem(h * 0.5, 0.012));
  } else if (spot.kind === 'tree') {
    const trunk = h * 0.55;
    parts.push(stem(trunk, 0.035));
    const branches = Math.round(10 * detail);
    for (let b = 0; b < branches; b++) {
      const yaw = (b / branches) * Math.PI * 2 + range(-0.4, 0.4);
      const start = trunk * range(0.45, 0.95);
      const len = range(0.25, 0.6);
      const lean = range(0.6, 1.1);
      parts.push(stem(len, 0.011).rotateX(lean).rotateY(yaw).translate(0, start, 0));
      const tip: [number, number, number] = [Math.sin(yaw) * Math.sin(lean) * len, start + Math.cos(lean) * len, Math.cos(yaw) * Math.sin(lean) * len];
      const leaves = Math.round(16 * detail);
      for (let i = 0; i < leaves; i++) {
        const a = range(0, Math.PI * 2);
        const spread = range(0, 0.22);
        blade(range(0.1, 0.17), range(0.05, 0.085), range(0.15, 0.5), range(0.5, 1.7), a, [tip[0] + Math.sin(a) * spread, tip[1] + range(-0.1, 0.18), tip[2] + Math.cos(a) * spread], 3);
      }
    }
  } else {
    const count = Math.round(14 * detail);
    for (let i = 0; i < count; i++) {
      blade(h * range(0.7, 1.1), h * range(0.07, 0.12), range(0.15, 0.6), range(0.05, 0.6), range(0, Math.PI * 2), [0, 0, 0], 5);
    }
  }
  return mergeGeometries(parts);
}
