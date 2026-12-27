import { add, clamp, cross, dot, length, normalize, scale, sub, type Vec3 } from '../../lib/math/math';

/**
 * 손으로 끄는 작업등 (docs/content/claySet.md). 갓은 청년을 가운데 둔 구면 위를 다니고 늘 청년 쪽을 비춘다.
 * 자리는 두 각이다: `azimuth`(0이 앞 +Z, +가 오른쪽 +X), `elevation`(0이 수평). 끌면 갓이 포인터 밑에 오는 각을 찾는다.
 * 단위는 세트 단위(점토 청년의 1미터 = 1). GPU·DOM을 모른다.
 */
export const LAMP = {
  /** 비추는 곳: 앉은 청년의 가슴께 */
  target: [0, 0.92, 0.05] as Vec3,
  /** 비추는 곳에서 갓까지 */
  radius: 2.2,
  /** 도는 범위 (라디안). 뒷벽 뒤로는 가지 않는다 */
  azimuth: [-1.72, 1.35] as const,
  elevation: [0.12, 1.25] as const,
  /** 앞을 지날 때는 청년을 가리지 않게 이 높이까지 올라간다: 가운데에서의 가장 낮은 각과 그 너비 */
  frontElevation: 0.62,
  frontWidth: 0.85,
  /** 팔이 붙은 받침 기둥 꼭대기 */
  shoulder: [-2.75, 0.32, -0.35] as Vec3,
  /** 위·아래 팔 길이 */
  arm: 4.1,
  /** 갓 입에서 팔이 붙는 목까지 */
  neck: 0.5,
  /** 갓이 끄는 손을 따라가는 빠르기 (1/초) */
  follow: 16,
} as const;

/** 갓의 가장 낮은 각: 앞 가운데로 올수록 높다 */
export function lowestElevation(azimuth: number): number {
  const t = clamp(1 - Math.abs(azimuth) / LAMP.frontWidth, 0, 1);
  return LAMP.elevation[0] + (LAMP.frontElevation - LAMP.elevation[0]) * t * t * (3 - 2 * t);
}

/** 두 각의 갓 입 자리 */
export function lampHead(azimuth: number, elevation: number): Vec3 {
  const c = Math.cos(elevation);
  return add(LAMP.target, scale([Math.sin(azimuth) * c, Math.sin(elevation), Math.cos(azimuth) * c], LAMP.radius));
}

/** 팔 두 마디의 관절 자리: 어깨, 팔꿈치, 갓의 목 */
export function lampJoints(head: Vec3): { readonly shoulder: Vec3; readonly elbow: Vec3; readonly neck: Vec3 } {
  const { shoulder, arm } = LAMP;
  const neck = add(head, scale(normalize(sub(head, LAMP.target)), LAMP.neck));
  const line = sub(neck, shoulder);
  const reach = length(line);
  const along = normalize(line);
  // 팔꿈치는 위로, 조금은 세트 바깥(왼쪽)으로 꺾인다
  const hint: Vec3 = [-0.45, 1, 0];
  const side = normalize(sub(hint, scale(along, dot(hint, along))));
  const rise = Math.sqrt(Math.max(0, arm * arm - (reach * reach) / 4));
  return { shoulder, elbow: add(add(shoulder, scale(line, 0.5)), scale(side, rise)), neck };
}

/** 월드 자리를 화면 자리(NDC)로 옮기는 함수 */
export type Project = (point: Vec3) => readonly [number, number];

export class Lamp {
  azimuth: number;
  elevation: number;
  private goal: { azimuth: number; elevation: number };
  /** 끄는 동안: 잡은 자리에서 갓 가운데까지의 화면 거리 */
  private grip: readonly [number, number] | null = null;

  constructor(azimuth = -1.12, elevation = 0.56) {
    this.azimuth = azimuth;
    this.elevation = elevation;
    this.goal = { azimuth, elevation };
  }

  get head(): Vec3 {
    return lampHead(this.azimuth, this.elevation);
  }

  /** 빛이 나가는 쪽 */
  get direction(): Vec3 {
    return normalize(sub(LAMP.target, this.head));
  }

  get dragging(): boolean {
    return this.grip !== null;
  }

  /** 화면의 (x, y)에서 갓을 잡는다 */
  grab(x: number, y: number, project: Project): void {
    const [hx, hy] = project(this.head);
    this.goal = { azimuth: this.azimuth, elevation: this.elevation };
    this.grip = [hx - x, hy - y];
  }

  release(): void {
    this.grip = null;
  }

  /**
   * 갓이 화면의 (x, y)를 따라오게 목표 각을 옮긴다. 화면에서 어느 쪽으로 움직이는지를 두 각으로 재어(차분) 되짚는다.
   * 갓이 시선 쪽으로만 움직이는 자리에서도 튀지 않게 눌러 푼다 (감쇠 최소 제곱).
   */
  drag(x: number, y: number, project: Project): void {
    if (!this.grip) return;
    const want = [x + this.grip[0], y + this.grip[1]];
    const step = 1e-3;
    for (let i = 0; i < 6; i++) {
      const { azimuth, elevation } = this.goal;
      const at = project(lampHead(azimuth, elevation));
      const a = project(lampHead(azimuth + step, elevation));
      const e = project(lampHead(azimuth, elevation + step));
      const j = [(a[0] - at[0]) / step, (e[0] - at[0]) / step, (a[1] - at[1]) / step, (e[1] - at[1]) / step];
      const dx = want[0] - at[0];
      const dy = want[1] - at[1];
      const damp = 0.004;
      const aa = j[0] * j[0] + j[2] * j[2] + damp;
      const ab = j[0] * j[1] + j[2] * j[3];
      const bb = j[1] * j[1] + j[3] * j[3] + damp;
      const ga = j[0] * dx + j[2] * dy;
      const gb = j[1] * dx + j[3] * dy;
      const det = aa * bb - ab * ab;
      this.aim(azimuth + clamp((ga * bb - gb * ab) / det, -0.3, 0.3), elevation + clamp((gb * aa - ga * ab) / det, -0.3, 0.3));
    }
  }

  /** 목표 각을 정한다 (범위 안으로) */
  aim(azimuth: number, elevation: number): void {
    const a = clamp(azimuth, LAMP.azimuth[0], LAMP.azimuth[1]);
    this.goal = { azimuth: a, elevation: clamp(elevation, lowestElevation(a), LAMP.elevation[1]) };
  }

  /** `dt`초 나아간다. 움직였으면 참 (그림자를 다시 그린다) */
  step(dt: number): boolean {
    const t = 1 - Math.exp(-LAMP.follow * dt);
    const da = (this.goal.azimuth - this.azimuth) * t;
    const de = (this.goal.elevation - this.elevation) * t;
    this.azimuth += da;
    this.elevation = Math.max(this.elevation + de, lowestElevation(this.azimuth));
    return Math.abs(da) + Math.abs(de) > 1e-5;
  }
}

/** 시선이 구에 닿는 거리. 비켜 가면 `null` */
export function hitSphere(origin: Vec3, direction: Vec3, center: Vec3, radius: number): number | null {
  const to = sub(center, origin);
  const near = dot(to, direction);
  const miss = length(cross(to, direction));
  return near > 0 && miss < radius ? near - Math.sqrt(radius * radius - miss * miss) : null;
}

/** 시선이 축에 맞춘 상자에 닿는 거리. 비켜 가면 `null` */
export function hitBox(origin: Vec3, direction: Vec3, min: Vec3, max: Vec3): number | null {
  let near = 0;
  let far = Infinity;
  for (let k = 0; k < 3; k++) {
    const a = (min[k] - origin[k]) / direction[k];
    const b = (max[k] - origin[k]) / direction[k];
    near = Math.max(near, Math.min(a, b));
    far = Math.min(far, Math.max(a, b));
  }
  return near <= far ? near : null;
}
