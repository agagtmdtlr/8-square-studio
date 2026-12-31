import { Geometry, GeometryAttribute } from '../../../../lib/geometry';

/** 야자 한 그루 모양 (미터, 줄기 밑이 원점, 키 약 10m 기준). 셰이더가 그루마다 크기·방향을 곱한다 */
export const PALM = { trunkSides: 7, trunkRings: 9, fronds: 10, rachisSegments: 12, leafletsPerSide: 11, height: 10, lean: 1.6 } as const;

/**
 * 야자 한 그루의 지오메트리: 휘어 올라가며 가늘어지는 줄기, 둥글게 퍼져 처지는 잎 열 장.
 * 잎은 가운데 줄기(잎자루)와 양쪽으로 비스듬히 늘어진 가는 잎살 삼각형들이다 (알파 파내기 없이 진짜 모양이 윤곽을 만든다).
 * 꼭짓점 색 속성(rgba)이 부위를 알린다: 줄기는 (0, 줄기 높이 0~1, 0, 0), 잎자루는 (방위/2π, 잎 길이 0~1, 0, 1),
 * 잎살은 (방위/2π, 잎 길이 0~1, 잎살 가로 0~1(밑 0, 끝 1), 2). 방위 0은 줄기가 기우는 쪽이다.
 */
export function palmGeometry(): Geometry {
  const positions: number[] = [];
  const colors: number[] = [];
  const indices: number[] = [];
  const { trunkSides, trunkRings, fronds, rachisSegments, leafletsPerSide, height, lean } = PALM;

  const push = (x: number, y: number, z: number, r: number, g: number, b: number, a: number): number => {
    positions.push(x, y, z);
    colors.push(r, g, b, a);
    return positions.length / 3 - 1;
  };

  // 줄기: 기우는 쪽(+x)으로 휘며 위로 가늘어지고, 밑이 불룩하다
  const trunkAt = (t: number): [number, number, number] => [lean * t * t, height * t, 0.25 * Math.sin(t * 2.2)];
  for (let ring = 0; ring < trunkRings; ring++) {
    const t = ring / (trunkRings - 1);
    const [cx, cy, cz] = trunkAt(t);
    const radius = 0.26 * (1 - 0.5 * t) + 0.16 * Math.pow(1 - t, 6);
    for (let s = 0; s < trunkSides; s++) {
      const a = (s / trunkSides) * Math.PI * 2;
      push(cx + Math.cos(a) * radius, cy, cz + Math.sin(a) * radius, 0, t, 0, 0);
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
  const [topX, topY, topZ] = trunkAt(1);
  for (let f = 0; f < fronds; f++) {
    const jitter = Math.sin(f * 12.9898) * 0.5 + Math.sin(f * 4.1414) * 0.3;
    const azimuth = ((f + jitter * 0.35) / fronds) * Math.PI * 2;
    const length = 5.4 + 1.0 * Math.sin(f * 7.7 + 1.0);
    const dx = Math.cos(azimuth);
    const dz = Math.sin(azimuth);
    const droop = 1.15 + 0.5 * Math.sin(f * 3.3);
    const az = azimuth / (Math.PI * 2);
    // 잎자루 곡선 위의 점과 접선
    const rachis = (s: number): { p: [number, number, number]; tan: [number, number, number] } => {
      const reach = length * s;
      const rise = length * (0.95 * s - droop * s * s);
      const dRise = length * (0.95 - 2 * droop * s);
      const tx = dx * length, ty = dRise, tz = dz * length;
      const n = Math.hypot(tx, ty, tz);
      return { p: [topX + dx * reach, topY + rise, topZ + dz * reach], tan: [tx / n, ty / n, tz / n] };
    };
    // 잎자루: 가는 띠 (잎 방향 수직 가로로 아주 좁게)
    const rachisBase = positions.length / 3;
    for (let i = 0; i <= rachisSegments; i++) {
      const s = i / rachisSegments;
      const { p } = rachis(s);
      const w = 0.05 * (1 - 0.7 * s);
      push(p[0] - dz * w, p[1], p[2] + dx * w, az, s, 0, 1);
      push(p[0] + dz * w, p[1], p[2] - dx * w, az, s, 0, 1);
    }
    for (let i = 0; i < rachisSegments; i++) {
      const a = rachisBase + i * 2;
      indices.push(a, a + 1, a + 2, a + 1, a + 3, a + 2);
    }
    // 잎살: 잎자루 양쪽으로 갈라져 비스듬히 끝쪽을 향하며 아래로 처지는 가는 삼각형
    for (let side = -1; side <= 1; side += 2) {
      for (let j = 0; j < leafletsPerSide; j++) {
        const s = 0.1 + (0.88 * (j + 0.5)) / leafletsPerSide;
        const { p, tan } = rachis(s);
        // 잎 가로(수평, 잎 방향에 수직) 단위 벡터
        const sx = -dz * side, sz = dx * side;
        const len = 1.35 * Math.pow(Math.sin(Math.PI * Math.min(0.97, s * 0.95 + 0.06)), 0.65) * (1 - 0.25 * s);
        // 끝쪽으로 40도 눕고 아래로 처진다
        const tipX = p[0] + sx * len * 0.55 + tan[0] * len * 0.5;
        const tipY = p[1] - len * 0.85 + tan[1] * len * 0.5;
        const tipZ = p[2] + sz * len * 0.55 + tan[2] * len * 0.5;
        const bw = 0.2 * (1 - 0.3 * s);
        const a = push(p[0] - tan[0] * bw, p[1] - tan[1] * bw, p[2] - tan[2] * bw, az, s, 0, 2);
        const b = push(p[0] + tan[0] * bw, p[1] + tan[1] * bw, p[2] + tan[2] * bw, az, s, 0, 2);
        const c = push(tipX, tipY, tipZ, az, s, 1, 2);
        indices.push(a, b, c);
      }
    }
  }

  const geometry = new Geometry('palm');
  geometry.setAttribute('position', GeometryAttribute.float(positions, 3));
  geometry.setAttribute('color', GeometryAttribute.float(colors, 4));
  geometry.setIndex(indices);
  return geometry;
}
