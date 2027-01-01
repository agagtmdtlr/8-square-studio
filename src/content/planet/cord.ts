import { CatmullRomCurve3 } from '../../lib/geometry';
import { dot, normalize, type Vec3 } from '../../lib/math/math';
import { Vector3 } from '../../lib/math/vector';
import { createRandom } from '../../lib/math/random';
import knot from './cordKnot.json';

/**
 * 행성을 위에서 매단 꼰 실 (docs/content/planet/cord.md). 세 가닥을 꼬아 만든 실이 옭매듭을 지나 꼭대기에서 풀려 땅에 눌어붙고, 끝과 겉에 보풀이 인다.
 * 여기서는 꼭짓점만 만든다. GPU와 DOM에 의존하지 않는다. 길이의 단위는 따로 적지 않으면 행성 바탕 반지름 1이다.
 */

/** 실 규칙 (튜닝 `cord` 페이지) */
export interface CordRules {
  /** 꼰 실의 반지름 */
  readonly thickness: number;
  /** 보풀의 양 (1이 보통) */
  readonly fuzz: number;
}

/** 실이 묶인 자리(북극) 둘레로 나무·배가 비켜 가는 각 (라디안) */
export const CORD_REACH = 0.3;

/** 표면 방향이 실이 묶인 자리에서 `margin`(라디안) 안인지 */
export const underCord = (direction: Vec3, margin = 0): boolean => direction[1] > Math.cos(CORD_REACH + margin);

/** 꼰 가닥 수, 가닥 굵기(실 반지름의 몫), 한 바퀴 꼬이는 길이(실 반지름의 배) */
const PLIES = 3;
const PLY = 0.5;
const LAY = 7.5;
/** 실이 화면 밖으로 나가는 높이 */
const TOP = 13;
/** 매듭 가운데의 높이와 가닥이 풀리기 시작하는 높이 (실 반지름의 배, 땅에서) */
const KNOT_AT = 4.1;
const UNLAY_AT = 0.95;
/** 묶인 데서 이 높이까지만 촘촘히 나누고 보풀을 다 둔다 */
const FINE = 1.6;
/** 가닥 단면의 각 수 (가는 실은 덜 나눈다) */
const sidesFor = (r: number): number => (r < 0.03 ? 8 : 12);

/** 삼각형 꼭짓점: `color`는 골의 그늘, `uv`는 (가닥 둘레 각, 가닥 굵기를 1로 잰 길이) */
export interface CordShape {
  readonly position: Float32Array;
  readonly normal: Float32Array;
  readonly uv: Float32Array;
  readonly color: Float32Array;
  readonly index: Uint32Array;
}

const add = (a: Vec3, b: Vec3, s = 1): Vec3 => [a[0] + b[0] * s, a[1] + b[1] * s, a[2] + b[2] * s];
const sub = (a: Vec3, b: Vec3): Vec3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const cross = (a: Vec3, b: Vec3): Vec3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const length = (a: Vec3): number => Math.hypot(a[0], a[1], a[2]);
const unit = (a: Vec3): Vec3 => normalize(a) as Vec3;
/** `v`에서 `axis`(단위) 쪽을 뺀 단위 벡터 */
const across = (v: Vec3, axis: Vec3): Vec3 => unit(add(v, axis, -dot(v, axis)));
const smooth = (a: number, b: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function spaced(points: readonly Vec3[], step: number): Vec3[] {
  const curve = new CatmullRomCurve3(points.map((p) => new Vector3(...p)));
  return curve.getSpacedPoints(Math.max(2, Math.ceil(curve.getLength() / step))).map((p): Vec3 => [p.x, p.y, p.z]);
}

/** 가닥 한 점: 가운데, 바깥쪽(꼰 실의 축에서 멀어지는 쪽, 풀린 데서는 땅 위쪽), 골 그늘의 세기 */
interface PlyPoint {
  readonly at: Vec3;
  readonly out: Vec3;
  readonly groove: number;
}

/** 꼰 실의 가운데 길: 땅에서 매듭을 지나 화면 밖까지 */
export function cordPath(ground: number, r: number): Vec3[] {
  const knotted = (knot.points as unknown as Vec3[]).filter(([, y]) => y > UNLAY_AT - KNOT_AT).map(([x, y, z]): Vec3 => [x * r, ground + (y + KNOT_AT) * r, z * r]);
  const path = spaced(knotted, r * 0.3);
  for (let y = path[path.length - 1][1]; y < TOP; ) {
    y += r * (y < ground + FINE ? 0.45 : 0.9);
    path.push([0, y, 0]);
  }
  return path;
}

/** 가닥들: 풀린 끝에서 위로. `groundAt`은 그 방향의 땅이나 수면까지의 거리 */
function plies(r: number, groundAt: (direction: Vec3) => number): PlyPoint[][] {
  const top = groundAt([0, 1, 0]);
  const path = cordPath(top, r);
  const lines: PlyPoint[][] = Array.from({ length: PLIES }, () => []);
  let side: Vec3 = [1, 0, 0];
  let travelled = 0;
  path.forEach((center, i) => {
    const tangent = unit(sub(path[Math.min(i + 1, path.length - 1)], path[Math.max(i - 1, 0)]));
    side = across(side, tangent);
    const front = cross(tangent, side);
    if (i > 0) travelled += length(sub(center, path[i - 1]));
    for (let k = 0; k < PLIES; k++) {
      const turn = (travelled / (LAY * r) + k / PLIES) * Math.PI * 2;
      const out = add([side[0] * Math.cos(turn), side[1] * Math.cos(turn), side[2] * Math.cos(turn)], front, Math.sin(turn));
      lines[k].push({ at: add(center, out, r * PLY * 1.08), out, groove: smooth(0, 6, i) });
    }
  });
  return lines.map((line, k) => {
    const first = line[0];
    const angle = Math.atan2(first.out[2], first.out[0]);
    const onGround = (reach: number, turn: number): Vec3 => {
      const a = angle - turn;
      const direction = unit([Math.cos(a) * reach * r, top, Math.sin(a) * reach * r]);
      const h = groundAt(direction) + r * PLY * 0.62;
      return [direction[0] * h, direction[1] * h, direction[2] * h];
    };
    const reach = 4.4 + ((k * 0.37) % 1) * 1.1;
    const fan = spaced([add(first.at, unit(sub(line[1].at, first.at)), r * 0.01), onGround(1.45, 0.3), onGround(2.9, 0.55), onGround(reach, 0.6 + k * 0.2)], r * 0.25).slice(1);
    const loose = fan.map((at, i): PlyPoint => {
      const t = smooth(0, fan.length * 0.5, i);
      return { at, out: unit(add([first.out[0] * (1 - t), first.out[1] * (1 - t), first.out[2] * (1 - t)], unit(at), t + 0.05)), groove: 0 };
    });
    return [...loose.reverse(), ...line];
  });
}

/** 꼭짓점을 모으는 그릇 */
class Mold {
  readonly position: number[] = [];
  readonly normal: number[] = [];
  readonly uv: number[] = [];
  readonly color: number[] = [];
  readonly index: number[] = [];

  /** 점들을 지나는 관. `ring`이 점마다 굵기·바깥쪽·길이를, `shade`가 둘레 각마다 밝기를 낸다 */
  tube(points: readonly Vec3[], sides: number, ring: (i: number) => { radius: number; out: Vec3; along: number }, shade: (i: number, cosine: number) => number): void {
    const start = this.position.length / 3;
    points.forEach((p, i) => {
      const tangent = unit(sub(points[Math.min(i + 1, points.length - 1)], points[Math.max(i - 1, 0)]));
      const { radius, out, along } = ring(i);
      const up = across(out, tangent);
      const right = cross(tangent, up);
      for (let s = 0; s <= sides; s++) {
        // 이음매는 안쪽(±π)에 숨는다
        const a = (s / sides) * Math.PI * 2 - Math.PI;
        const n = add([up[0] * Math.cos(a), up[1] * Math.cos(a), up[2] * Math.cos(a)], right, Math.sin(a));
        this.position.push(...add(p, n, radius));
        this.normal.push(...n);
        this.uv.push(a, along);
        const c = shade(i, Math.cos(a));
        this.color.push(c, c, c);
      }
    });
    const row = sides + 1;
    for (let i = 0; i + 1 < points.length; i++)
      for (let s = 0; s < sides; s++) {
        const a = start + i * row + s;
        this.index.push(a, a + 1, a + row, a + 1, a + row + 1, a + row);
      }
  }

  shape(): CordShape {
    return { position: new Float32Array(this.position), normal: new Float32Array(this.normal), uv: new Float32Array(this.uv), color: new Float32Array(this.color), index: new Uint32Array(this.index) };
  }
}

/** 꼰 실(`twist`)과 보풀(`fuzz`)을 만든다. `groundAt`은 매달린 것의 가운데에서 그 방향의 겉까지의 거리다. 같은 규칙과 땅이면 늘 같다 */
export function buildCord(rules: CordRules, groundAt: (direction: Vec3) => number): { twist: CordShape; fuzz: CordShape } {
  const r = rules.thickness;
  const ply = r * PLY;
  const top = groundAt([0, 1, 0]);
  const lines = plies(r, groundAt);
  const twist = new Mold();
  const fuzz = new Mold();
  const random = createRandom(4211);
  const between = (a: number, b: number) => a + (b - a) * random();

  /** 보풀 한 올: `from`에서 `way`로 나가 `curl`로 휜다 */
  const hair = (from: Vec3, way: Vec3, curl: Vec3, size: number, thick: number) => {
    const points = [0, 0.22, 0.45, 0.7, 1].map((t) => add(add(from, way, size * t), curl, size * t * t));
    const seed = between(0, 500);
    fuzz.tube(points, 3, (i) => ({ radius: thick * (1 - 0.16 * i), out: [0.31, 0.2, 0.93], along: seed + i }), () => between(0.85, 1.15));
  };
  const anyWay = (): Vec3 => unit([between(-1, 1), between(-1, 1), between(-1, 1) + 0.001]);

  for (const line of lines) {
    const along: number[] = [0];
    for (let i = 1; i < line.length; i++) along.push(along[i - 1] + length(sub(line[i].at, line[i - 1].at)) / ply);
    const points = line.map(({ at }) => at);
    // 끝은 해져서 조금 퍼졌다가 오므라든다
    const radius = (i: number) => ply * (along[i] < 1.2 ? 0.35 + 0.65 * Math.sqrt(along[i] / 1.2) : 1);
    twist.tube(points, sidesFor(r), (i) => ({ radius: radius(i), out: line[i].out, along: along[i] }), (i, cosine) => {
      const groove = 0.22 + 0.78 * smooth(-0.3, 0.8, cosine);
      const under = 0.45 + 0.55 * smooth(-0.7, 0.3, cosine);
      return under + (groove - under) * line[i].groove;
    });

    // 겉에 이는 보풀: 꼰 결을 따라 눕다가 밖으로 들린다
    for (let i = 2; i < line.length - 1; i++) {
      const { at, out } = line[i];
      const step = length(sub(line[i + 1].at, at));
      const far = at[1] > top + FINE ? 0.3 * Math.min(1, r / 0.045) : 1;
      const wanted = (step / r) * 11 * far * rules.fuzz;
      const count = Math.floor(wanted) + (random() < wanted % 1 ? 1 : 0);
      const tangent = unit(sub(line[i + 1].at, line[i - 1].at));
      const up = across(out, tangent);
      const right = cross(tangent, up);
      for (let h = 0; h < count; h++) {
        const a = between(-1.5, 1.5);
        const n = add([up[0] * Math.cos(a), up[1] * Math.cos(a), up[2] * Math.cos(a)], right, Math.sin(a));
        const lean = add(add(tangent, n, between(0.1, 0.75)), cross(tangent, n), between(-0.9, 0.3));
        const size = r * (0.25 + 0.85 * random() ** 3);
        hair(add(at, n, ply * 0.93), unit(random() < 0.5 ? lean : add(lean, tangent, -2)), add(anyWay(), n, 0.1), size, r * between(0.018, 0.03));
      }
    }

    // 풀린 끝의 술: 땅 위로 부챗살처럼 퍼진다
    const end = line[0].at;
    const ahead = unit(sub(end, line[3].at));
    const up = unit(end);
    const flat = cross(ahead, up);
    for (let h = 0; h < Math.round(90 * rules.fuzz); h++) {
      const spread = between(-1, 1);
      const way = unit(add(add(ahead, flat, spread * 0.75), up, between(-0.1, 0.35)));
      const from = add(add(end, flat, spread * ply * 0.5), ahead, -ply * between(0.2, 1.4));
      hair(from, way, add(add([0, 0, 0], flat, between(-0.35, 0.35)), up, -0.22), r * between(0.9, 2.4), r * between(0.02, 0.034));
    }
  }
  return { twist: twist.shape(), fuzz: fuzz.shape() };
}
