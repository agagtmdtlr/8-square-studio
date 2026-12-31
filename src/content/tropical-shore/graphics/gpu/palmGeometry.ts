import { Geometry, GeometryAttribute } from '../../../../lib/geometry';

/** 야자 한 그루 모양 (미터, 줄기 밑이 원점, 키 약 10m 기준). 셰이더가 그루마다 크기·방향을 곱한다 */
export const PALM = { trunkSides: 6, trunkRings: 8, fronds: 12, frondSegments: 10, height: 10, lean: 1.6 } as const;

/**
 * 야자 한 그루의 지오메트리: 휘어 올라간 가는 줄기와 둥글게 퍼져 처지는 잎 열두 장.
 * 꼭짓점 색 속성(rgba)이 부위를 알린다: 줄기는 (0, 줄기 높이 0~1, 0, 0), 잎은 (잎 방위/2π, 잎 길이 0~1, 잎 가로 -1~1, 1).
 * 잎은 리본이고 잎살 빗살은 셰이더가 파낸다. 방위 0은 줄기가 기우는 쪽이다.
 */
export function palmGeometry(): Geometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const { trunkSides, trunkRings, fronds, frondSegments, height, lean } = PALM;

  // 줄기: 기우는 쪽(+x)으로 휘며 가늘어진다
  const trunkAt = (t: number): [number, number, number] => [lean * t * t, height * t, 0];
  for (let ring = 0; ring < trunkRings; ring++) {
    const t = ring / (trunkRings - 1);
    const [cx, cy, cz] = trunkAt(t);
    const radius = 0.2 * (1 - 0.5 * t);
    for (let s = 0; s < trunkSides; s++) {
      const a = (s / trunkSides) * Math.PI * 2;
      positions.push(cx + Math.cos(a) * radius, cy, cz + Math.sin(a) * radius);
      colors.push(0, t, 0, 0);
    }
  }
  for (let ring = 0; ring < trunkRings - 1; ring++) {
    for (let s = 0; s < trunkSides; s++) {
      const a = ring * trunkSides + s;
      const b = ring * trunkSides + ((s + 1) % trunkSides);
      indices.push(a, b, a + trunkSides, b, b + trunkSides, a + trunkSides);
    }
  }

  // 잎: 우듬지에서 사방으로 솟았다가 처진다
  const [topX, topY] = trunkAt(1);
  for (let f = 0; f < fronds; f++) {
    const jitter = Math.sin(f * 12.9898) * 0.5 + Math.sin(f * 4.1414) * 0.3;
    const azimuth = ((f + jitter * 0.35) / fronds) * Math.PI * 2;
    const length = 4.6 + 0.9 * Math.sin(f * 7.7 + 1.0);
    const dx = Math.cos(azimuth);
    const dz = Math.sin(azimuth);
    // 마주 보는 둘레 잎은 더 처지고, 위로 선 어린 잎은 덜 처진다
    const droop = 1.25 + 0.5 * Math.sin(f * 3.3);
    const base = positions.length / 3;
    for (let i = 0; i <= frondSegments; i++) {
      const s = i / frondSegments;
      const reach = length * s;
      const rise = length * (0.95 * s - droop * s * s);
      const width = 0.62 * Math.pow(Math.sin(Math.PI * Math.min(0.999, s * 0.92 + 0.04)), 0.6) * (1 - 0.35 * s);
      for (const k of [-1, 1]) {
        // 잎 가운데 줄이 위로 솟고 양쪽 잎살이 아래로 처진다
        const sideX = -dz * width * k;
        const sideZ = dx * width * k;
        const fold = -0.38 * width;
        positions.push(topX + dx * reach + sideX, topY + rise + fold, dz * reach + sideZ);
        colors.push(azimuth / (Math.PI * 2), s, k, 1);
      }
    }
    for (let i = 0; i < frondSegments; i++) {
      const a = base + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
  }

  const geometry = new Geometry('palm');
  geometry.setAttribute('position', GeometryAttribute.float(positions, 3));
  geometry.setAttribute('color', GeometryAttribute.float(colors, 4));
  geometry.setIndex(indices);
  return geometry;
}
