import { createRandom } from '../../../lib/math/random';

/**
 * 우림의 식물 배치 (docs/content/rainforest.md "배치"). GPU 없이 도는 순수 계산이라 테스트가 빈틈과 층을 확인한다.
 *
 * 숲 전체의 윤곽은 크고 단순한 굴곡 하나(`hull`)다. 그 아래를 키가 다른 층(`TIERS`)이 관중석처럼 뒤에서 앞으로 낮아지며 채우고,
 * 맨 앞에는 키 큰 줄기·야자·고사리를 세운다. 잎은 머리(타원체) 겉에 붙는 카드이고, 어느 시점에서도 다른 머리에 가리는 카드는
 * 버리고 남은 카드마다 해와 하늘이 얼마나 보이는지를 미리 구한다 (그림자가 층을 갈라 보이게 한다).
 */

/** 숲의 왼쪽·오른쪽 끝 (월드 x) */
export const FOREST_LEFT = -31;
export const FOREST_RIGHT = 184;
/** 구도에 드는 숲의 오른쪽 끝. 그 너머는 카메라를 돌렸을 때 숲이 끊겨 보이지 않게 따로 이어 심는다 */
const MAIN_RIGHT = 112;
/** 해가 있는 쪽 (왼쪽 위 앞) */
export const SUN: readonly [number, number, number] = [-0.5, 0.78, 0.38];

/** 잎 모양 (셰이더 `leafShape`와 같은 번호) */
export const LEAF = { compound: 0, rosette: 1, fine: 2, blade: 3, twig: 4 } as const;
/** 잎 색 (셰이더 `palette`와 같은 번호) */
export const HUE = { deep: 0, yellow: 1, blue: 2, olive: 3, fresh: 4, bare: 5 } as const;

export interface Plant {
  /** 밑동 */
  x: number;
  z: number;
  /** 꼭대기 높이 */
  h: number;
  /** 머리의 가운데와 반지름 (야자·고사리는 `r`이 잎 길이, `ry`는 0) */
  cx: number;
  cy: number;
  cz: number;
  r: number;
  ry: number;
  trunk: number;
  leaf: number;
  hue: number;
  seed: number;
  /** 층 번호 (0 = 가장 낮은 덤불). 앞에 세운 키 큰 나무는 7 */
  tier: number;
}

/** 층: 자리(z)·윤곽에 대한 키 몫·머리 반지름·간격. 낮은 층은 `metres`로 키를 바로 준다 */
const TIERS: readonly { z: number; share?: number; metres?: readonly [number, number]; r: readonly [number, number]; flat: number; gap: number; card: number }[] = [
  { z: -45.6, metres: [0.9, 2.4], r: [0.9, 1.6], flat: 0.85, gap: 1.5, card: 0.6 },
  { z: -47.2, metres: [3, 5.8], r: [1.8, 2.9], flat: 0.9, gap: 2.7, card: 0.85 },
  { z: -49.2, share: 0.27, r: [2.8, 4.2], flat: 0.9, gap: 3.7, card: 1.05 },
  { z: -51.6, share: 0.44, r: [3.8, 5.3], flat: 0.85, gap: 4.6, card: 1.2 },
  { z: -54.4, share: 0.62, r: [4.6, 6.4], flat: 0.8, gap: 5.3, card: 1.3 },
  { z: -57.4, share: 0.81, r: [5.4, 7.4], flat: 0.76, gap: 5.6, card: 1.4 },
  { z: -60.6, share: 1, r: [6.2, 8.6], flat: 0.72, gap: 5.6, card: 1.5 },
];

/** 숲 전체의 윤곽 높이: 왼쪽은 벽처럼 서고, 위는 크고 느린 굴곡 */
export function hull(x: number): number {
  const edge = Math.sqrt(Math.min(1, Math.max(0, (x - FOREST_LEFT + 5) / 15)));
  return (37.5 + 4.6 * Math.cos(((x + 6) / 56) * Math.PI * 2) + 1.4 * Math.cos(x * 0.23 + 0.6)) * (0.72 + 0.28 * edge);
}

/** 뒤로 갈수록 멀어 작아 보이는 만큼 키를 돌려준다. 그래야 맨 뒤 층의 꼭대기가 화면에서 윤곽선이 된다 */
const reach = (z: number) => (10 - z) / 56;

type Random = () => number;

const mix = (a: number, b: number, t: number) => a + (b - a) * t;

export interface Plants {
  /** 야자와 고사리 (휜 띠 잎) */
  palms: Plant[];
  /** 가지가 드러나는 앞쪽 큰 나무 */
  giants: Plant[];
  /** 층을 채우는 나무와 덤불 (낮은 층부터) */
  fill: Plant[];
}

/** 앞쪽 큰 나무: x, 윤곽에 대한 키 몫, 머리 반지름(가로·세로), 잎 모양, 색 */
type GiantSpot = readonly [number, number, number, number, number, number];
/** 키 큰 야자: x, 윤곽에 대한 키 몫 */
type PalmSpot = readonly [number, number];

/** 식물을 심는다. 오른쪽으로 이어 심는 숲은 난수를 따로 써서 구도 안의 배치를 바꾸지 않는다 */
export function plantForest(random: Random = createRandom(20261231)): Plants {
  const main = plantStretch(random, FOREST_LEFT, MAIN_RIGHT, [
    [-24, 0.8, 6.2, 3.2, LEAF.rosette, HUE.deep], [-12, 1.04, 6.4, 3.4, LEAF.twig, HUE.bare], [1.5, 0.7, 8.4, 3.6, LEAF.rosette, HUE.olive],
    [18, 0.86, 6.6, 3.6, LEAF.fine, HUE.fresh], [36, 0.68, 8, 3.6, LEAF.rosette, HUE.yellow], [53, 0.88, 7, 3.4, LEAF.fine, HUE.deep],
    [72, 0.7, 8.6, 3.6, LEAF.rosette, HUE.olive], [92, 0.86, 7.4, 3.4, LEAF.fine, HUE.deep],
  ], [[-21, 0.74], [-7.5, 0.6], [8.5, 0.72], [13.5, 0.5], [25.5, 0.86], [31, 0.63], [44, 0.76], [60, 0.7], [66, 0.88], [80, 0.66], [100, 0.8]]);
  const beyond = plantStretch(createRandom(20261232), MAIN_RIGHT, FOREST_RIGHT, [
    [112, 0.72, 8.2, 3.6, LEAF.rosette, HUE.yellow], [131, 0.86, 7.2, 3.4, LEAF.fine, HUE.fresh], [152, 0.72, 8.4, 3.6, LEAF.rosette, HUE.olive], [171, 0.84, 7.4, 3.4, LEAF.fine, HUE.deep],
  ], [[107, 0.62], [121, 0.8], [140, 0.68], [146, 0.84], [163, 0.72], [177, 0.8]]);
  return { palms: [...main.palms, ...beyond.palms], giants: [...main.giants, ...beyond.giants], fill: [...main.fill, ...beyond.fill] };
}

/** x가 `from`에서 `to`까지인 숲을 심는다 */
function plantStretch(random: Random, from: number, to: number, giantSpots: readonly GiantSpot[], palmSpots: readonly PalmSpot[]): Plants {
  const fill: Plant[] = [];
  const pick = <T>(list: readonly T[]): T => list[Math.floor(random() * list.length)];
  TIERS.forEach((tier, index) => {
    for (let x = from + tier.r[0] * 0.9 + random(); x < to; x += tier.gap * mix(0.75, 1.25, random())) {
      const big = random();
      const r = mix(tier.r[0], tier.r[1], big);
      const ry = r * tier.flat * mix(0.85, 1.15, random());
      // 층끼리 키가 엇갈려야 줄무늬로 보이지 않는다. 맨 뒤 층은 윤곽을 그대로 따른다
      const wander = index === TIERS.length - 1 ? mix(0.96, 1.02, random()) : mix(0.82, 1.2, random());
      const h = tier.metres ? mix(tier.metres[0], tier.metres[1], big * 0.6 + random() * 0.4) : hull(x) * tier.share! * wander * reach(tier.z);
      const z = tier.z + (random() - 0.5) * 2;
      const leaves = index < 2 ? [LEAF.compound, LEAF.blade, LEAF.rosette, LEAF.compound] : index < 4 ? [LEAF.rosette, LEAF.compound, LEAF.fine, LEAF.blade] : [LEAF.fine, LEAF.rosette, LEAF.fine, LEAF.rosette, LEAF.compound];
      const hues = index < 2 ? [HUE.fresh, HUE.deep, HUE.yellow, HUE.blue, HUE.deep] : [HUE.deep, HUE.blue, HUE.deep, HUE.olive, HUE.fresh, HUE.yellow, HUE.blue];
      fill.push({
        x: x + (random() - 0.5) * r * 0.5, z, h, cx: x, cy: Math.max(h - ry, ry * 0.35), cz: z, r, ry,
        trunk: index < 2 ? 0 : 0.1 + r * 0.035, leaf: pick(leaves), hue: pick(hues), seed: random(), tier: index,
      });
    }
  });

  // 층 사이로 하늘이 새지 않게 맨 뒤를 메우는 그늘진 덤불 (층의 키를 재지 않게 번호는 8)
  for (const share of [0.12, 0.24, 0.42, 0.62, 0.8]) {
    for (let x = from === FOREST_LEFT ? from + 7 : from; x < to; x += 5) {
      const h = hull(x) * share * reach(-63);
      fill.push({ x, z: -63, h, cx: x, cy: h - 5, cz: -63, r: 6.5, ry: 6.5, trunk: 0, leaf: LEAF.fine, hue: HUE.deep, seed: random(), tier: 8 });
    }
  }

  // 줄기 사이 눈높이로 보이는 안쪽 덤불. 자리를 수식으로 정해 다른 식물의 난수를 건드리지 않는다
  for (let x = from === FOREST_LEFT ? from + 5 : from; x < to; x += 3.2) {
    const wave = 0.5 + 0.5 * Math.sin(x * 1.7), h = 6 + 5 * wave;
    fill.push({ x, z: -56.5 - wave, h, cx: x, cy: h - 4, cz: -56.5 - wave, r: 3.6, ry: 4, trunk: 0, leaf: wave > 0.5 ? LEAF.rosette : LEAF.compound, hue: wave > 0.3 ? HUE.deep : HUE.blue, seed: wave, tier: 8 });
  }

  // 앞에 세운 큰 나무: 우산처럼 납작한 머리. 하나는 잎 없는 잔가지 나무
  const giants: Plant[] = giantSpots.map(([x, share, r, ry, leaf, hue]) => {
    const h = hull(x) * share;
    const z = mix(-48.2, -45.6, random());
    return { x, z, h, cx: x + (random() - 0.5) * 3, cy: h - ry, cz: z - 0.8, r, ry, trunk: 0.5 + random() * 0.2, leaf, hue, seed: random(), tier: 7 };
  });

  const palms: Plant[] = [];
  const palm = (x: number, h: number, length: number, z: number, tier: number) => {
    const lean = (random() - 0.5) * 0.07 * h;
    palms.push({ x, z, h, cx: x + lean, cy: h, cz: z, r: length, ry: 0, trunk: tier === 7 ? 0.42 + random() * 0.12 : h > 1.5 ? 0.12 + h * 0.012 : 0.1, leaf: 0, hue: HUE.fresh, seed: random(), tier });
  };
  // 키 큰 야자: 윤곽의 절반에서 꼭대기 가까이까지
  for (const [x, share] of palmSpots) {
    palm(x, hull(x) * share, mix(5.6, 7.4, random()), mix(-46.4, -44.9, random()), 7);
  }
  // 중간 키 야자와 바닥 고사리
  for (let x = from + 3; x < to; x += mix(5, 10, random())) palm(x, mix(4, 12.5, random()), mix(3.2, 4.6, random()), mix(-46.6, -45.2, random()), 2);
  for (let x = from + 0.5; x < to; x += mix(1.6, 4.4, random())) palm(x, mix(0.35, 0.9, random()), mix(1.3, 2.4, random()), mix(-44.9, -44.1, random()), 0);
  return { palms, giants, fill };
}

/** 나무 머리를 이루는 잎 뭉치 하나. 가지 하나가 줄기에서 여기까지 뻗는다 */
export interface Lobe {
  x: number;
  y: number;
  z: number;
  r: number;
  ry: number;
  hue: number;
  leaf: number;
  seed: number;
  /** 가지가 있는가 (가운데 속 덩이는 없다) */
  branch: boolean;
}

/** 머리를 크기가 다른 뭉치로 나눈다. 황금각으로 돌려 고르게 흩고, 가운데에 그늘진 속 덩이를 둔다 */
export function lobesOf(p: Plant, random: Random): Lobe[] {
  // 맨 뒤의 그늘진 덤불은 틈을 메우는 벽이라 나누지 않는다
  if (p.tier === 8) return [{ x: p.cx, y: p.cy, z: p.cz, r: p.r * 1.2, ry: p.ry * 1.2, hue: p.hue, leaf: p.leaf, seed: p.seed, branch: false }];
  const count = p.tier === 7 ? 15 : p.tier >= 3 ? 10 : p.tier === 2 ? 8 : 5;
  const lobes: Lobe[] = [{ x: p.cx, y: p.cy, z: p.cz, r: p.r * 0.6, ry: p.ry * 0.6, hue: p.hue, leaf: p.leaf, seed: p.seed, branch: false }];
  for (let k = 0; k < count; k++) {
    const turn = k * 2.39996 + p.seed * 6.28;
    const up = mix(0.95, -0.45, (k + 0.5) / count) + (random() - 0.5) * 0.25;
    const ring = Math.sqrt(Math.max(0, 1 - up * up));
    const reachOut = mix(0.56, 0.78, random());
    const r = p.r * mix(0.3, 0.5, random()) * (count < 6 ? 1.25 : 1);
    lobes.push({
      x: p.cx + Math.cos(turn) * ring * p.r * reachOut, y: p.cy + up * p.ry * reachOut, z: p.cz + Math.sin(turn) * ring * p.r * reachOut,
      r, ry: Math.min(r * mix(0.62, 0.85, random()), p.ry * 0.75),
      // 뭉치 몇은 이웃한 나무의 색과 잎이 섞여 든다
      hue: p.hue !== HUE.bare && random() < 0.2 ? [HUE.deep, HUE.fresh, HUE.olive, HUE.blue][Math.floor(random() * 4)] : p.hue,
      leaf: p.leaf !== LEAF.twig && random() < 0.3 ? [LEAF.fine, LEAF.compound, LEAF.rosette][Math.floor(random() * 3)] : p.leaf,
      seed: random(), branch: p.trunk > 0,
    });
  }
  return lobes;
}

/** 잎 뭉치 안쪽의 어두운 덩이가 뭉치 반지름의 얼마인가 (셰이더 `CORE`와 같다) */
export const CORE = 0.74;
/** 머리 전체를 타원체 하나로 보고 가림을 셈할 때의 크기. 뭉치 사이가 비므로 머리보다 작다 */
const SOLID = 0.72;

/** 광선이 머리 안쪽 덩이에 막히는지 본다 (x로 나눈 칸으로 후보를 줄인다) */
export class Occluders {
  private readonly bins = new Map<number, Plant[]>();
  private static readonly BIN = 6;

  constructor(crowns: readonly Plant[]) {
    for (const p of crowns) {
      for (let b = Math.floor((p.cx - p.r) / Occluders.BIN); b <= Math.floor((p.cx + p.r) / Occluders.BIN); b++) {
        const list = this.bins.get(b);
        if (list) list.push(p);
        else this.bins.set(b, [p]);
      }
    }
  }

  /** (o)에서 (d)로 나가는 광선이 숲을 벗어나기 전에 막히는가. `skip`은 보지 않는다 */
  blocked(ox: number, oy: number, oz: number, dx: number, dy: number, dz: number, skip: Plant | null, scale = SOLID): boolean {
    let far = 60;
    if (dz > 1e-4) far = Math.min(far, (-43 - oz) / dz);
    if (dy > 1e-4) far = Math.min(far, (50 - oy) / dy);
    if (far <= 0) return false;
    const end = ox + dx * far;
    const last = Math.floor(Math.max(ox, end) / Occluders.BIN);
    for (let b = Math.floor(Math.min(ox, end) / Occluders.BIN); b <= last; b++) {
      for (const p of this.bins.get(b) ?? []) {
        if (p === skip) continue;
        const ir = 1 / (p.r * scale), iy = 1 / (p.ry * scale);
        const qx = (ox - p.cx) * ir, qy = (oy - p.cy) * iy, qz = (oz - p.cz) * ir;
        const ex = dx * ir, ey = dy * iy, ez = dz * ir;
        const c = qx * qx + qy * qy + qz * qz - 1;
        if (c < 0) return true;
        const bb = qx * ex + qy * ey + qz * ez;
        if (bb < 0 && bb * bb > (ex * ex + ey * ey + ez * ez) * c) return true;
      }
    }
    return false;
  }
}

/** 카드가 보이는지 따질 시점들 (둘러볼 수 있는 범위의 끝과 가운데) */
export const VIEWPOINTS: readonly (readonly [number, number, number])[] = [[-12, 1, 6], [-4, 2, 10], [5, 3.2, 14]];

/** 카드 하나의 값 수 (vec4 셋: 자리·크기 / 바깥 방향·잎 모양 / 색·해·하늘·난수) */
export const CARD_FLOATS = 12;
/** 덩굴 하나의 값 수 (vec4 둘: 꼭대기 자리·길이 / 너비·난수·해·밝기) */
export const VINE_FLOATS = 8;
/** 잎 뭉치 하나의 값 수 (vec4 셋: 가운데·반지름 / 세로 반지름·색·하늘·식물 번호 / 난수·가지가 나는 높이·가지 유무·0) */
export const LOBE_FLOATS = 12;
/** 식물 하나의 값 수 (vec4 셋) */
export const PLANT_FLOATS = 12;

export interface ForestData {
  /** 야자, 큰 나무, 층의 차례로 이어 담은 식물 */
  plants: Float32Array;
  palmCount: number;
  giantCount: number;
  plantCount: number;
  /** 앞에서 뒤로 놓은 잎 카드 (앞 것이 뒤를 가려 겹쳐 칠하는 일이 준다) */
  cards: Float32Array;
  cardCount: number;
  vines: Float32Array;
  vineCount: number;
  lobes: Float32Array;
  lobeCount: number;
}

/** 배치를 GPU에 올릴 배열로 만든다 */
export function buildForest(seed = 20261231): ForestData {
  const random = createRandom(seed);
  const { palms, giants, fill } = plantForest(random);
  const crowns = [...giants, ...fill];
  const solid = crowns.filter((p) => p.leaf !== LEAF.twig);
  const occluders = new Occluders(solid);
  const sunLength = Math.hypot(...SUN);
  const sun = SUN.map((v) => v / sunLength);
  /** 해가 보이는 몫 (조금씩 흔든 광선 셋) */
  const sunAt = (x: number, y: number, z: number, skip: Plant | null) => {
    let seen = 0;
    for (let i = 0; i < 3; i++) if (!occluders.blocked(x, y, z, sun[0] + (random() - 0.5) * 0.3, sun[1], sun[2] + (random() - 0.5) * 0.3, skip)) seen++;
    return seen / 3;
  };
  const skyAt = (x: number, y: number, z: number, skip: Plant | null) => {
    let seen = 0;
    for (const [dx, dy, dz] of [[0, 1, 0.15], [0.45, 0.6, 0.6], [-0.45, 0.5, 0.7], [0, 0.25, 1]]) if (!occluders.blocked(x, y, z, dx, dy, dz, skip)) seen++;
    return seen / 4;
  };

  /** 같은 나무의 다른 뭉치에 가리는가 */
  const hidden = (own: readonly Lobe[], self: Lobe, x: number, y: number, z: number, dx: number, dy: number, dz: number) => own.some((l) => {
    if (l === self) return false;
    const ir = 1 / (l.r * 0.8), iy = 1 / (l.ry * 0.8);
    const qx = (x - l.x) * ir, qy = (y - l.y) * iy, qz = (z - l.z) * ir, ex = dx * ir, ey = dy * iy, ez = dz * ir;
    const c = qx * qx + qy * qy + qz * qz - 1;
    if (c < 0) return true;
    const b = qx * ex + qy * ey + qz * ez;
    return b < 0 && b * b > (ex * ex + ey * ey + ez * ez) * c;
  });

  const all = [...palms, ...crowns];
  const cards: number[][] = [];
  const lobes: number[][] = [];
  crowns.forEach((p, index) => {
    const own = lobesOf(p, random);
    const twig = p.leaf === LEAF.twig;
    const crownSky = skyAt(p.cx, p.cy + p.ry, p.cz + p.r * 0.5, p);
    for (const lobe of own) {
      lobes.push([lobe.x, lobe.y, lobe.z, lobe.r, lobe.ry, lobe.hue + 0.4, crownSky, palms.length + index, lobe.seed, mix(0.55, 0.95, random()), lobe.branch ? 1 : 0, 0]);
      if (!lobe.branch && p.trunk > 0) continue;
      // 구도 밖으로 이어 심은 먼 숲은 큰 잎을 적게 쓴다
      const size = (p.cx > MAIN_RIGHT ? 1.35 : 1) * (p.tier === 7 ? (twig ? 2.2 : 1.1) : (TIERS[p.tier]?.card ?? 1.8) * 0.84 * (lobe.leaf === LEAF.blade ? 1.25 : 1));
      const count = Math.ceil((twig ? 0.8 : p.tier === 8 ? 1.4 : 2.7) * ((4 * Math.PI * lobe.r * (lobe.r + 2 * lobe.ry)) / 3) / (size * size));
      for (let i = 0; i < count; i++) {
        const up = random() * 2 - 1, turn = random() * Math.PI * 2, ring = Math.sqrt(1 - up * up);
        const nx = ring * Math.cos(turn), nz = ring * Math.sin(turn);
        // 셋 중 하나는 안쪽에 들여 두 겹으로 보이고, 몇은 밖으로 삐져나와 윤곽을 흐트러뜨린다
        const inner = random() < 0.33;
        const shell = inner ? mix(0.66, 0.9, random()) : mix(0.9, 1.22, random() * random());
        const x = lobe.x + nx * lobe.r * shell, y = lobe.y + up * lobe.ry * shell, z = lobe.z + nz * lobe.r * shell;
        if (y < 0.3) continue;
        if (VIEWPOINTS.every(([vx, vy, vz]) => {
          const l = Math.hypot(vx - x, vy - y, vz - z);
          const dx = (vx - x) / l, dy = (vy - y) / l, dz = (vz - z) / l;
          return hidden(own, lobe, x, y, z, dx, dy, dz) || occluders.blocked(x, y, z, dx, dy, dz, p);
        })) continue;
        // 볼록한 뭉치와 머리 전체의 방향을 섞어, 뭉치도 나무도 둥글게 빛을 받는다
        const gx = nx / lobe.r + (0.5 * (x - p.cx)) / (p.r * lobe.r), gy = up / lobe.ry + (0.5 * (y - p.cy)) / (p.ry * lobe.r), gz = nz / lobe.r + (0.5 * (z - p.cz)) / (p.r * lobe.r);
        const nl = Math.hypot(gx, gy, gz);
        const own1 = hidden(own, lobe, x, y, z, sun[0], sun[1], sun[2]) ? 0.25 : 1;
        const own2 = hidden(own, lobe, x, y, z, 0, 0.9, 0.44) ? 0.55 : 1;
        const deep = inner ? 0.6 : 1;
        cards.push([x, y, z, size * mix(0.6, 1.3, random()), gx / nl, gy / nl, gz / nl, lobe.leaf, (random() < 0.25 ? p.hue : lobe.hue) + Math.min(0.999, lobe.seed * 0.5 + random() * 0.5), sunAt(x, y, z, p) * own1 * deep, skyAt(x, y, z, p) * own2 * deep, random()]);
      }
    }
  });
  cards.sort((a, b) => b[2] - a[2]);

  const vines: number[][] = [];
  const bunch = (x: number, top: number, z: number, length: number, spread: number, strands: number, glow: number) => {
    for (let i = 0; i < strands; i++) {
      const off = (random() + random() - 1) * spread;
      const vx = x + off, vz = z + (random() - 0.5) * 0.9;
      const l = Math.min(top - 1.2, length * mix(0.45, 1, random()) * (1 - 0.35 * Math.abs(off / spread)));
      if (l > 0.8) vines.push([vx, top - Math.abs(off) * 0.35, vz, l, mix(0.2, 0.42, random()), random(), sunAt(vx, top - l * 0.4, vz + 1, null), glow]);
    }
  };
  // 왼쪽 끝의 덩굴 커튼: 다발마다 길이가 다르다
  for (let i = 0; i < 15; i++) {
    const t = random();
    bunch(FOREST_LEFT - 1.8 + t * 8.5, hull(FOREST_LEFT) * mix(0.7, 0.98, random()), mix(-50, -45.6, random()), hull(FOREST_LEFT) * mix(0.2, 0.75, random()), 0.8, 8, mix(0.7, 0.35, t));
  }
  // 앞쪽 큰 나무 머리 밑과 층 사이에 늘어지는 덩굴
  for (const p of giants) if (p.leaf !== LEAF.twig) for (let i = 0; i < 7; i++) bunch(p.cx + (random() - 0.5) * p.r * 1.7, p.cy - p.ry * 0.3, p.cz + random() * p.r * 0.3, mix(3, 13, random()), 0.6, 6, 0.4);
  for (const p of fill) if (p.tier >= 3 && p.tier < 7 && random() < 0.35) bunch(p.cx + (random() - 0.5) * p.r, p.cy - p.ry * 0.2, p.cz + p.r * 0.95, mix(3, 8, random()), 0.6, 5, 0.25);

  const plants = new Float32Array(all.length * PLANT_FLOATS);
  all.forEach((p, i) => plants.set([p.x, p.z, p.cy, p.trunk, p.cx - p.x, p.cz - p.z, p.r, p.ry, p.ry === 0 ? 1 : 0, p.hue + Math.min(0.999, p.seed), p.seed, skyAt(p.cx, p.cy + p.ry, p.cz + p.r * 0.5, p)], i * PLANT_FLOATS));
  return {
    plants, palmCount: palms.length, giantCount: giants.length, plantCount: all.length,
    cards: new Float32Array(cards.flat()), cardCount: cards.length,
    vines: new Float32Array(vines.flat()), vineCount: vines.length,
    lobes: new Float32Array(lobes.flat()), lobeCount: lobes.length,
  };
}
