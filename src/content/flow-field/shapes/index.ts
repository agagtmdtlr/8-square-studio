import type { Vec3 } from '../../../lib/math/math';
import { curlNoise, SurfaceBake, VectorField, type SurfaceShape } from '../../../lib/vectorField';
import { bunny } from './bunny';
import { face } from './face';
import { teapot } from './teapot';

/** 표면을 붙드는 세기. 세면 형태가 또렷하고, 약하면 굽은 곳에서 바깥으로 부푼다 */
const HOLD = { pull: 2.4, reach: 1.7 };

/** 결에 섞는 잔물결. 격자점마다 노이즈를 셈하면 굽는 시간의 절반이 들어 성긴 필드에 한 번 구워 읽는다 */
const ripple = (seed: number, cell: number): ((p: Vec3) => Vec3) => {
  const field = new VectorField({ size: [25, 25, 25], min: [-12, -12, -12], max: [12, 12, 12] }).fill(curlNoise(seed, cell));
  return (p) => field.sample(p);
};

/** 0에서 1로 부드럽게 오르는 계단 (`from`이 더 크면 내린다) */
const smooth = (from: number, to: number, v: number): number => {
  const t = Math.min(1, Math.max(0, (v - from) / (to - from)));
  return t * t * (3 - 2 * t);
};

/** 주전자: 몸통을 감아 돌고, 주둥이로는 솟아 나가고, 손잡이는 고리를 따라 돈다 */
function teapotFlow(): SurfaceShape {
  const stir = ripple(21, 4);
  return {
    ...HOLD,
    distance: teapot(),
    guide: (p) => {
      const [x, y, z] = [p[0] + 0.5, p[1], p[2]];
      const r = Math.hypot(x, z) || 1;
      const narrow = 1 - smooth(0.5, 1.6, Math.abs(z) - 1.4);
      const spout = smooth(5.6, 6.8, x) * narrow;
      const handle = smooth(5.6, 6.6, -x) * narrow;
      const body = 1 - Math.max(spout, handle);
      const s = stir(p);
      // 손잡이 고리의 가운데 (-6.2, -0.3)
      const [hx, hy] = [x + 6, y - 0.1];
      const h = Math.hypot(hx, hy) || 1;
      return [
        (-z / r) * 0.85 * body + 0.45 * spout + (-hy / h) * 0.9 * handle + s[0] * 0.12,
        0.12 * body + 0.95 * spout + (hx / h) * 0.9 * handle + s[1] * 0.12,
        (x / r) * 0.85 * body + s[2] * 0.12,
      ];
    },
  };
}

/** 토끼: 코에서 꼬리로 털 결처럼 흐르고, 귀로는 끝까지 솟는다 */
function bunnyFlow(): SurfaceShape {
  const stir = ripple(31, 3.2);
  // 몸이 돌아선 각에 맞춘 뒤쪽 (`bunny.ts`의 turned)
  const back: Vec3 = [-Math.cos(-0.6), 0, Math.sin(-0.6)];
  return {
    ...HOLD,
    distance: bunny(),
    guide: (p) => {
      const ears = smooth(3.6, 5, p[1]);
      const s = stir(p);
      const along = 0.8 * (1 - ears);
      return [back[0] * along + s[0] * 0.3, -0.35 * (1 - ears) + 0.8 * ears + s[1] * 0.3, back[2] * along + s[2] * 0.3];
    },
  };
}

/** 눈꺼풀 가운데의 높이 (월드) */
const LID_HEIGHT = 1.8;

/** 얼굴: 같은 깊이를 잇는 등고선을 따라 돌아, 코·눈·입 둘레에서 결이 휘어 감긴다 */
function faceFlow(): SurfaceShape {
  const stir = ripple(41, 4);
  return {
    ...HOLD,
    distance: face(),
    guide: (p, n) => {
      const s = stir(p);
      // 앞을 보는 면에서만 등고선을 따르고, 머리 뒤와 목은 아래로 흘린다
      const front = smooth(0, 4, p[2]) * smooth(-9, -7, p[1]);
      // n × z: 깊이가 같은 쪽. 좌우를 거울처럼 돌게 한다
      const side = p[0] < 0 ? -1 : 1;
      const mirror = side * smooth(0, 0.5, Math.abs(p[0]));
      // 눈꺼풀은 고리로 돌면 가운데가 비어 뜬 눈처럼 보인다. 안쪽에서 바깥쪽으로 쓸어 감은 눈이 되게 한다
      const lid = smooth(1.5, 0.7, Math.sqrt(((Math.abs(p[0]) - 2.7) / 1.25) ** 2 + (p[1] - LID_HEIGHT) ** 2)) * front;
      const ring = 1.3 * front * mirror * (1 - lid);
      // 좌우가 턱 가운데서 만나 한 줄로 뭉치지 않게 아래쪽은 바깥으로 벌린다
      const part = 0.35 * mirror * smooth(-4, -6.5, p[1]);
      const x = n[1] * ring + side * 0.9 * lid + part + s[0] * 0.15;
      const y = -n[0] * ring + (-0.7 + 0.45 * front) * (1 - 0.6 * lid) + s[1] * 0.15;
      // 앞을 똑바로 보는 곳(코끝, 이마, 눈꺼풀)은 등고선이 느려 빛줄기가 점으로 줄어든다. 그래도 결이 보일 만큼은 흐르게 한다
      const lift = Math.max(1, 0.75 / Math.max(0.05, Math.sqrt(x * x + y * y)));
      return [x * lift, y * lift, s[2] * 0.12];
    },
  };
}

/** 격자 한 칸 0.17~0.19: 입술과 눈꺼풀의 금까지 담긴다 */
export const bakeTeapot = (): SurfaceBake => new SurfaceBake({ size: [129, 73, 89], min: [-11.5, -6.5, -8], max: [11.5, 6.5, 8] }, teapotFlow());
export const bakeBunny = (): SurfaceBake => new SurfaceBake({ size: [113, 121, 105], min: [-10.5, -10.5, -9.5], max: [10.5, 11.5, 9.5] }, bunnyFlow());
export const bakeFace = (): SurfaceBake => new SurfaceBake({ size: [97, 137, 113], min: [-8, -12, -9.8], max: [8, 11.4, 9.8] }, faceFlow());
