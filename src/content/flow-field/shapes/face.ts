import { blend, carve, ellipsoid, limb, placed, raised, sphere, type Sdf } from './sdf';

/** 눈을 감은 얼굴 (직접 빚은 모양. 실제 인물을 본뜨지 않았다). +Z를 본다. 길이 단위는 센티미터쯤이고 눈높이가 y = 0 */
export function face(): Sdf {
  const local: Sdf = (x, y, z) => {
    const s = Math.abs(x);
    // 머리통, 얼굴, 턱
    let d = ellipsoid(x, y - 3.2, z + 1.4, 7.2, 8, 8.9);
    d = blend(d, ellipsoid(x, y + 3.2, z - 1.6, 5.8, 7.4, 6), 2.5);
    d = blend(d, limb(s, y, z, 5, -5.2, -0.8, 1.3, 1.5, -9.4, 5, 1.5), 2.2);
    d = blend(d, ellipsoid(x, y + 9.6, z - 5.9, 1.9, 1.5, 1.6), 1.8);
    // 목
    d = blend(d, limb(x, y, z, 0, -6, -2.6, 4.3, 0, -18, -4.4, 4.9), 1.8);
    // 광대, 눈썹뼈, 눈구멍
    d = blend(d, ellipsoid(s - 3.9, y + 2.6, z - 4.6, 2.1, 1.7, 1.7), 3);
    d = blend(d, limb(s, y, z, 1.4, 2.1, 6.7, 0.7, 4.7, 2.5, 4.9, 0.6), 2.6);
    d = carve(d, ellipsoid(s - 3.2, y - 0.1, z - 8.3, 2.1, 1.35, 1.9), 1.8);
    // 감은 눈꺼풀과 속눈썹 금
    d = blend(d, ellipsoid(s - 3.2, y, z - 5.3, 1.75, 1.3, 1.6), 0.35);
    const lash = Math.sqrt(((s - 3.2) / 1.7) ** 2 + 1) * 1.1 - 1.1;
    d = carve(d, Math.max(Math.hypot(y + 0.62 - lash * 0.9, Math.max(0, 6.1 - z)) - 0.13, Math.abs(s - 3.2) - 1.65), 0.2);
    // 코: 콧대, 코끝, 콧방울, 콧구멍
    d = blend(d, limb(x, y, z, 0, 1.6, 7.2, 0.65, 0, -3.3, 9.5, 0.85), 1.1);
    d = blend(d, sphere(x, y + 3.6, z - 9.6, 1.05), 0.6);
    d = blend(d, ellipsoid(s - 1.25, y + 4, z - 8.5, 0.75, 0.75, 1), 0.5);
    d = carve(d, ellipsoid(s - 0.68, y + 4.75, z - 9.2, 0.36, 0.4, 0.6), 0.25);
    // 입: 둔덕, 인중, 두 입술, 다문 금
    d = blend(d, ellipsoid(x, y + 6.8, z - 5.8, 3, 2.3, 2.3), 1.6);
    d = carve(d, limb(x, y, z, 0, -5.1, 8.7, 0.18, 0, -6, 8.6, 0.25), 0.5);
    d = blend(d, ellipsoid(s - 0.75, y + 6.55, z - 7.75, 1.35, 0.48, 0.85), 0.35);
    d = blend(d, ellipsoid(x, y + 7.55, z - 7.6, 1.6, 0.6, 0.95), 0.35);
    const bow = 7 - 0.12 * Math.cos(x * 2) + 0.02 * x * x;
    d = carve(d, Math.max(Math.hypot(y + bow, Math.max(0, 7.4 - 0.12 * x * x - z)) - 0.14, s - 2.35), 0.25);
    // 귀
    const tilt = z + 1.4 + (y + 0.8) * 0.2;
    const out = s - 7.1 + tilt * 0.35;
    const ear = carve(ellipsoid(out, y + 0.9, tilt, 0.7, 2.8, 1.7), ellipsoid(out - 0.65, y + 0.6, tilt - 0.2, 0.55, 1.9, 1), 0.3);
    return blend(d, ear, 0.7);
  };
  return raised(placed(local, 0.84, 0, -1.5, 0.3), 0.12);
}
