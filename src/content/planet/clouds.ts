import { add, normalize, scale, type Vec3 } from '../../lib/math/math';
import { createRandom } from '../../lib/math/random';

/**
 * 행성 둘레를 도는 구름 띠 (docs/content/planet.md "구름 띠", 4단계 디오라마 연출). 씨앗으로 구름 자리와 뭉게 모양을 정하고,
 * 구름은 행성 축(+Y) 둘레를 저마다 조금 다른 빠르기로 돈다. GPU와 DOM에 의존하지 않는다.
 */

/** 구름 한 덩이를 이루는 뭉게 하나 (구름 자리 기준, 크기 1 단위: x가 옆, y가 위(바깥), z가 앞) */
export interface Puff {
  readonly x: number;
  readonly y: number;
  readonly z: number;
  readonly radius: number;
}

/** 구름 한 덩이 */
export interface Cloud {
  /** 처음 자리 (도) */
  readonly latitude: number;
  readonly longitude: number;
  /** 긴 쪽이 향하는 방향 (라디안) */
  readonly heading: number;
  /** 가운데에서 구름 가운데까지 (바탕 반지름 1 기준) */
  readonly orbit: number;
  /** 크기 (월드 단위, 뭉게 단위에 곱한다) */
  readonly size: number;
  /** 도는 빠르기 (라디안/초, 행성 축 둘레) */
  readonly speed: number;
  readonly puffs: readonly Puff[];
}

/** 구름 규칙 (튜닝 `clouds` 페이지) */
export interface CloudRules {
  readonly enabled: boolean;
  readonly seed: number;
  readonly count: number;
  /** 땅 바탕(반지름 1) 위 구름 높이 */
  readonly height: number;
  /** 구름마다 높이를 흔드는 양 */
  readonly heightJitter: number;
  /** 구름 크기 (월드 단위) */
  readonly size: number;
  /** 구름이 떠다니는 위도 띠 (적도에서 ± 도) */
  readonly band: number;
  /** 도는 빠르기 (라디안/초) */
  readonly speed: number;
}

/** 해 그림자 상자 안에 들도록 구름 바깥 끝을 이 반지름 아래로 둔다 (`graphics/gpu/planetGpuScene.ts`의 상자 반폭 `SHADOW_HALF` 1.32) */
export const CLOUD_LIMIT = 1.3;

/** 뭉게를 위아래로 누른 몫과, 뭉게가 맞닿은 골을 메우는 폭 (뭉게 단위) */
const FLAT = 0.72;
const MELT = 0.03;

/** 구름 겉까지의 대략적인 거리 (안이 음수). 뭉게들을 매끄러운 최솟값으로 녹여 잇는다 */
function cloudDistance(puffs: readonly Puff[], [x, y, z]: Vec3): number {
  let sum = 0;
  for (const p of puffs) sum += Math.exp((p.radius - Math.hypot(x - p.x, (y - p.y) / FLAT, z - p.z)) / MELT);
  return -MELT * Math.log(Math.max(sum, 1e-300)) + knead(x + puffs[0].radius * 40, y, z) + pressed(puffs, x, y, z);
}

/** 손으로 주물러 빚은 듯한 낮은 굴곡 (뭉게 단위) */
function knead(x: number, y: number, z: number): number {
  return 0.022 * Math.sin(x * 5.3 + y * 2.1) * Math.sin(z * 6.1 - y * 4.3 + 0.8) + 0.011 * Math.sin(x * 10.7 - z * 4.9) * Math.sin(y * 11.3 + z * 7.7 + 1.9);
}

/** 뭉게마다 손가락 끝으로 누른 자리 */
const PRESSES = 3;
const PRESS_DEPTH = 0.06;
const PRESS_REACH = 0.19;

/** 손가락 끝으로 눌러 오목한 만큼 (뭉게 단위). 누른 자리는 뭉게의 크기에서 정해져 구름마다 다르고, 늘 같다 */
function pressed(puffs: readonly Puff[], x: number, y: number, z: number): number {
  let depth = 0;
  puffs.forEach((p, i) => {
    for (let k = 0; k < PRESSES; k++) {
      const turn = (p.radius * 97 + i * 1.7 + k) * 2.39996;
      const up = Math.sin((p.radius * 61 + k * 2.1 + i) * 3.7) * 0.9;
      const side = Math.sqrt(1 - up * up) * p.radius;
      const away = (x - p.x - Math.cos(turn) * side) ** 2 + ((y - p.y) / FLAT - up * p.radius) ** 2 + (z - p.z - Math.sin(turn) * side) ** 2;
      depth += PRESS_DEPTH * Math.exp(-away / PRESS_REACH ** 2);
    }
  });
  return depth;
}

/** 구름 한 덩이의 매끈한 겉: 가운데에서 `direction`(단위)으로 나가 겉에 닿는 점과 그 법선 (뭉게 단위) */
export function cloudSurface(puffs: readonly Puff[], direction: Vec3): { point: Vec3; normal: Vec3 } {
  const middle = scale(puffs.reduce<Vec3>((sum, p) => add(sum, [p.x, p.y, p.z]), [0, 0, 0]), 1 / puffs.length);
  const at = (t: number): Vec3 => add(middle, scale(direction, t));
  // 뭉게가 서로 깊이 겹쳐 가운데에서 보면 겉이 한 겹이다
  let inside = 0;
  let outside = 2.5;
  for (let i = 0; i < 24; i++) {
    const t = (inside + outside) / 2;
    if (cloudDistance(puffs, at(t)) < 0) inside = t;
    else outside = t;
  }
  const point = at(outside);
  const slope = (axis: Vec3) => cloudDistance(puffs, add(point, scale(axis, 1e-3))) - cloudDistance(puffs, add(point, scale(axis, -1e-3)));
  return { point, normal: normalize([slope([1, 0, 0]), slope([0, 1, 0]), slope([0, 0, 1])]) };
}

/** 구름 띠를 만든다. 같은 규칙·씨앗이면 늘 같다 */
export function cloudBand(rules: CloudRules): Cloud[] {
  if (!rules.enabled) return [];
  const random = createRandom(Math.round(rules.seed) * 6151 + 17);
  const count = Math.max(0, Math.round(rules.count));
  const clouds: Cloud[] = [];
  for (let i = 0; i < count; i++) {
    // 경도는 고르게 나누고 조금 흔들어 한쪽에 몰리지 않게 한다
    const longitude = ((i + 0.5 + (random() - 0.5) * 0.7) / count) * 360 - 180;
    const latitude = (random() * 2 - 1) * rules.band;
    const heading = Math.PI / 2 + (random() - 0.5) * 0.6;
    const size = rules.size * (0.7 + random() * 0.6);
    const orbit = Math.min(1 + rules.height + (random() * 2 - 1) * rules.heightJitter, CLOUD_LIMIT - size * 1.2);
    const speed = rules.speed * (0.8 + random() * 0.4);
    const puffs: Puff[] = [];
    const n = 3 + Math.floor(random() * 3);
    for (let p = 0; p < n; p++) {
      const t = n === 1 ? 0 : p / (n - 1) - 0.5;
      // 가운데가 크고 높은 뭉게, 양끝이 작고 낮은 뭉게
      const middle = 1 - Math.abs(t) * 1.2;
      puffs.push({
        x: t * 1.6 + (random() - 0.5) * 0.25,
        y: middle * 0.25 + (random() - 0.5) * 0.1,
        z: (random() - 0.5) * 0.45,
        radius: 0.42 + middle * 0.3 + random() * 0.12,
      });
    }
    clouds.push({ latitude, longitude, heading, orbit, size, speed, puffs });
  }
  return clouds;
}
