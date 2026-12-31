import { blend, carve, ellipsoid, limb, placed, sphere, turned, type Sdf } from './sdf';

/** 귀 한쪽: 뒤로 비스듬히 선 납작한 타원체. 앞쪽을 오목하게 판다 */
function ear(x: number, y: number, z: number): number {
  // 귀뿌리 (3.6, 5.4, 0.9)에서 위·뒤·바깥으로 기운 축
  const [px, py, pz] = [x - 2.5, y - 8.6, z - 1.75];
  const [ux, uy, uz] = [-0.32, 0.92, 0.226];
  const along = px * ux + py * uy + pz * uz;
  // 앞(+X)을 보는 축과 나머지 옆 축
  const [fx, fy, fz] = [0.9, 0.36, -0.19];
  const front = px * fx + py * fy + pz * fz;
  const side = px * (uy * fz - uz * fy) + py * (uz * fx - ux * fz) + pz * (ux * fy - uy * fx);
  const shell = ellipsoid(along, side, front, 3.9, 1.35, 0.72);
  return carve(shell, ellipsoid(along + 0.1, side, front - 0.85, 3, 0.85, 0.55), 0.3);
}

/** 앉은 토끼 (직접 빚은 모양. 스탠퍼드 토끼의 자료는 쓰지 않는다). 얼굴이 오른쪽 앞을 본다 */
export function bunny(): Sdf {
  const local: Sdf = (x, y, z) => {
    // 좌우 대칭
    const s = Math.abs(z);
    let d = ellipsoid(x + 2.2, y + 2.3, z, 5, 4.9, 4);
    d = blend(d, ellipsoid(x - 2.4, y + 1.6, z, 3.2, 4.4, 3), 2.2);
    // 허벅지, 뒷발, 앞발
    d = blend(d, ellipsoid(x + 1.8, y + 4, s - 2.9, 3.5, 3.1, 1.7), 0.7);
    d = blend(d, limb(x, y, s, -1.6, -6.6, 3.4, 0.95, 2.6, -6.8, 3.7, 0.8), 0.6);
    d = blend(d, limb(x, y, s, 3.5, -2.8, 1.3, 1.3, 4.6, -6.7, 1.5, 0.85), 0.9);
    d = blend(d, sphere(x + 7.2, y + 3.4, z, 1.7), 0.5);
    // 머리, 주둥이, 볼
    d = blend(d, ellipsoid(x - 4.9, y - 3.5, z, 2.9, 2.5, 2.25), 1.4);
    d = blend(d, ellipsoid(x - 7, y - 2.8, z, 1.5, 1.3, 1.3), 1.2);
    d = blend(d, sphere(x - 5.6, y - 2.6, s - 1.2, 1.35), 0.8);
    d = blend(d, ear(x, y, s), 0.7);
    // 눈: 둘레를 파고 눈알을 넣는다. 코밑의 갈라진 금
    d = carve(d, sphere(x - 6.05, y - 4.15, s - 2.05, 0.78), 0.35);
    d = blend(d, sphere(x - 5.95, y - 4.13, s - 1.75, 0.68), 0.08);
    return carve(d, limb(x, y, z, 8.6, 2.9, 0, 0.12, 8.1, 1.7, 0, 0.16), 0.25);
  };
  return turned(placed(local, 1.08, 0.3, 1.9, 0), -0.6);
}
