import { normalize, type Vec3 } from '../../lib/math/math';
import { createRandom } from '../../lib/math/random';

/**
 * 행성 옆에 따로 매단 작은 달 (docs/content/planet/cord.md "달"). 달의 높낮이와 자리만 셈한다. GPU와 DOM에 의존하지 않는다.
 */

/** 달 규칙 (튜닝 `moon` 페이지). 길이는 행성 바탕 반지름 1 기준 */
export interface MoonRules {
  readonly enabled: boolean;
  readonly size: number;
  /** 행성 축(+Y)에서 떨어진 거리, 행성 가운데에서 잰 높이 */
  readonly distance: number;
  readonly height: number;
  /** 행성 축 둘레의 방향 (도). 0이 +Z, 90이 +X */
  readonly angle: number;
}

/** 달을 매단 실의 반지름 (달 반지름의 몫) */
export const MOON_CORD = 0.1;

export function moonAt({ distance, height, angle }: MoonRules): Vec3 {
  const a = (angle * Math.PI) / 180;
  return [Math.sin(a) * distance, height, Math.cos(a) * distance];
}

interface Crater {
  readonly at: Vec3;
  /** 각 반지름 (라디안) */
  readonly reach: number;
}

/** 씨앗으로 정한 분화구: 큰 것 몇과 작은 것 여럿. 실을 묶는 꼭대기는 비운다 */
const CRATERS: readonly Crater[] = (() => {
  const random = createRandom(77);
  const craters: Crater[] = [];
  for (let tries = 0; craters.length < 34 && tries < 2000; tries++) {
    const y = random() * 2 - 1;
    const a = random() * Math.PI * 2;
    const s = Math.sqrt(1 - y * y);
    const at: Vec3 = [Math.cos(a) * s, y, Math.sin(a) * s];
    const reach = craters.length < 7 ? 0.3 + random() * 0.16 : 0.09 + random() * 0.12;
    const clear = (other: Vec3, gap: number) => Math.acos(Math.min(1, at[0] * other[0] + at[1] * other[1] + at[2] * other[2])) > gap;
    if (clear([0, 1, 0], reach + 0.45) && craters.every((c) => clear(c.at, (c.reach + reach) * 0.95))) craters.push({ at, reach });
  }
  return craters;
})();

const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** 달 표면 (달 반지름 1 기준): 가운데에서 잰 거리와 색의 밝기(분화구 바닥과 바다가 어둡다) */
export function moonSurface(direction: Vec3): { radius: number; shade: number } {
  const [x, y, z] = normalize(direction) as Vec3;
  // 손으로 빚은 듯한 낮은 굴곡
  let radius = 1 + 0.012 * Math.sin(x * 5.1 + y * 2.3 + 0.7) * Math.sin(z * 4.3 - y * 3.1) + 0.006 * Math.sin(x * 13 + z * 9) * Math.sin(y * 12 - z * 7);
  // 바다: 넓고 어두운 얼룩
  const sea = Math.sin(x * 2.4 + 1.1) * Math.sin(y * 2.9 - 0.4) + Math.sin(z * 2.7 + x * 1.3 + 2.2) * 0.7;
  let shade = 1 - 0.38 * smooth(0.25, 0.75, sea);
  for (const { at, reach } of CRATERS) {
    const d = Math.acos(Math.min(1, at[0] * x + at[1] * y + at[2] * z)) / reach;
    if (d > 1.7) continue;
    const bowl = 1 - smooth(0.35, 0.95, d);
    const rim = Math.exp(-(((d - 1.02) / 0.2) ** 2));
    radius += reach * (-0.24 * bowl + 0.1 * rim);
    shade *= 1 - 0.36 * bowl + 0.16 * rim;
  }
  return { radius, shade };
}

/** 카메라가 달이나 달을 매단 실에 너무 붙었는지 (붙으면 화면을 가려 잠깐 감춘다) */
export function moonInFace(eye: Vec3, rules: MoonRules): boolean {
  const [x, y, z] = moonAt(rules);
  return Math.hypot(eye[0] - x, Math.min(0, eye[1] - y), eye[2] - z) < rules.size + 0.25;
}

/** `origin`에서 `direction`(단위)으로 본 시선을 달이 `distance`보다 앞에서 가리는지 */
export function moonInFront(origin: Vec3, direction: Vec3, rules: MoonRules, distance: number): boolean {
  const c = moonAt(rules);
  const to = [c[0] - origin[0], c[1] - origin[1], c[2] - origin[2]];
  const along = to[0] * direction[0] + to[1] * direction[1] + to[2] * direction[2];
  return along > 0 && along < distance && to[0] ** 2 + to[1] ** 2 + to[2] ** 2 - along ** 2 < rules.size ** 2;
}
