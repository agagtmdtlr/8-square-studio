import { add, clamp, normalize, quatFromAxisAngle, quatMultiply, quatRotateVec3, sub, type Quat, type Vec3 } from '../../lib/math/math';
import { CORD_TOP } from './cord';

/**
 * 줄을 건드리면 행성과 달이 매달린 채 흔들린다 (docs/content/planet/hanging.md "흔들림"). GPU와 DOM에 의존하지 않는다.
 * 매단 것 하나는 저절로 잦아드는 떨림 셋이다: 추처럼 오가는 자리, 제자리에서 갸웃하는 기울기, 튕긴 줄의 떨림.
 */

/** 흔들림 규칙 (튜닝 `swing` 페이지). 길이는 행성 바탕 반지름 1 기준 */
export interface SwingRules {
  readonly enabled: boolean;
  /** 행성과 달이 제자리에서 가장 멀리 벗어나는 거리 */
  readonly reach: number;
  readonly moonReach: number;
  /** 행성이 가장 크게 갸웃하는 각 (도). 달은 가벼워 `MOON_TILT`배다 */
  readonly tilt: number;
  /** 행성이 한 번 오가는 시간 (초) */
  readonly period: number;
  /** 흔들림이 1/e로 잦아드는 시간 (초) */
  readonly calm: number;
}

const MOON_TILT = 2.5;
/** 달은 줄이 짧게 묶인 듯 조금 더 빨리 오간다 (행성 주기에 대한 몫) */
const MOON_PERIOD = 0.8;
/** 갸웃거림은 오가는 것보다 이만큼 빠르고, 이 몫의 시간에 잦아든다 */
const TILT_RATE = 2.6;
const TILT_CALM = 0.45;
/** 튕긴 줄: 가장 크게 벗어나는 거리, 떨리는 주기와 잦아드는 시간 (초) */
const PLUCK = { reach: 0.06, period: 0.2, calm: 0.35 };
/** 이보다 작은 떨림은 멈춘 것으로 친다 (제자리에서 벗어난 거리·라디안) */
const STILL = 2e-4;

/** 가로 두 축(x, z)의 잦아드는 떨림 */
class Wobble {
  x = 0;
  z = 0;
  private vx = 0;
  private vz = 0;

  /** 가장 멀리 `amount`만큼 갈 빠르기를 더하고, 모두 합쳐 `limit`을 넘지 않게 한다 */
  kick(x: number, z: number, amount: number, limit: number, period: number): void {
    const rate = (Math.PI * 2) / period;
    this.vx += x * amount * rate;
    this.vz += z * amount * rate;
    const size = this.size(rate);
    if (size > limit) this.scale(limit / size);
  }

  /** 시간을 잘게 나누지 않아도 되게 감쇠 진동의 정확한 풀이로 나아간다 */
  step(seconds: number, period: number, calm: number): void {
    if (this.still) return;
    const rate = (Math.PI * 2) / period;
    const fade = Math.exp(-seconds / calm);
    const c = Math.cos(rate * seconds);
    const s = Math.sin(rate * seconds);
    const go = (at: number, v: number): [number, number] => {
      const push = (v + at / calm) / rate;
      const next = fade * (at * c + push * s);
      return [next, fade * rate * (push * c - at * s) - next / calm];
    };
    [this.x, this.vx] = go(this.x, this.vx);
    [this.z, this.vz] = go(this.z, this.vz);
    if (this.size(rate) < STILL) this.x = this.z = this.vx = this.vz = 0;
  }

  get still(): boolean {
    return this.x === 0 && this.z === 0 && this.vx === 0 && this.vz === 0;
  }

  /** 앞으로 갈 수 있는 가장 먼 거리 */
  private size(rate: number): number {
    return Math.hypot(this.x, this.z, this.vx / rate, this.vz / rate);
  }

  private scale(k: number): void {
    this.x *= k;
    this.z *= k;
    this.vx *= k;
    this.vz *= k;
  }
}

/** 줄에 매달린 것 하나 */
export class Hanging {
  private readonly sway = new Wobble();
  private readonly lean = new Wobble();
  private readonly pluck = new Wobble();
  /** 줄을 건드린 높이 */
  private touched = 2;

  /** 줄의 `height`를 가로 방향 `direction`으로 `strength`(0~1)만큼 민다 */
  push(direction: Vec3, strength: number, height: number, reach: number, tilt: number, period: number): void {
    const [x, , z] = normalize([direction[0], 0, direction[2]]);
    this.touched = height;
    this.sway.kick(x, z, reach * strength, reach, period);
    // 줄이 묶인 꼭대기가 먼저 끌려가며 갸웃한다
    this.lean.kick(z, -x, tilt * strength, tilt, period / TILT_RATE);
    this.pluck.kick(x, z, PLUCK.reach * strength, PLUCK.reach, PLUCK.period);
  }

  step(seconds: number, period: number, calm: number): void {
    this.sway.step(seconds, period, calm);
    this.lean.step(seconds, period / TILT_RATE, calm * TILT_CALM);
    this.pluck.step(seconds, PLUCK.period, PLUCK.calm);
  }

  get still(): boolean {
    return this.sway.still && this.lean.still && this.pluck.still;
  }

  /** 제자리에서 벗어난 만큼 */
  get offset(): Vec3 {
    return [this.sway.x, 0, this.sway.z];
  }

  get rotation(): Quat {
    const { x, z } = this.lean;
    const angle = Math.hypot(x, z);
    return angle === 0 ? [0, 0, 0, 1] : quatFromAxisAngle([x / angle, 0, z / angle], angle);
  }

  /**
   * 줄이 지나는 점들 (월드, 묶인 자리부터 위로). `rest`는 매단 것의 제자리, `foot`은 그 가운데에서 묶인 자리까지의 높이다.
   * 튕긴 동안 건드린 높이가 가장 크게 휜다
   */
  cord(rest: Vec3, foot: number): Vec3[] {
    const low = add(add(rest, this.offset), quatRotateVec3(this.rotation, [0, foot, 0]));
    const top: Vec3 = [rest[0], CORD_TOP, rest[2]];
    const touched = Math.max(low[1] + 0.05, this.touched);
    const fade = (touched - low[1]) * 2 + 0.8;
    return Array.from({ length: CORD_POINTS }, (_, i) => {
      // 눈에 보이는 아래쪽을 촘촘히 나눈다
      const t = (i / (CORD_POINTS - 1)) ** 1.6;
      const y = low[1] + (top[1] - low[1]) * t;
      const bend = y < touched ? Math.sin(((y - low[1]) / (touched - low[1])) * (Math.PI / 2)) : Math.cos(Math.min(1, (y - touched) / fade) * (Math.PI / 2)) ** 2;
      return [low[0] + (top[0] - low[0]) * t + this.pluck.x * bend, y, low[2] + (top[2] - low[2]) * t + this.pluck.z * bend];
    });
  }
}

/** 줄 하나를 나눈 점의 수 */
export const CORD_POINTS = 33;

/** 함께 매달린 행성과 달 */
export class Swing {
  readonly planet = new Hanging();
  readonly moon = new Hanging();

  push(what: 'planet' | 'moon', direction: Vec3, strength: number, height: number, rules: SwingRules): void {
    if (!rules.enabled) return;
    const moon = what === 'moon';
    const tilt = (rules.tilt * Math.PI) / 180;
    this[what].push(direction, clamp(strength, 0, 1), height, moon ? rules.moonReach : rules.reach, moon ? tilt * MOON_TILT : tilt, moon ? rules.period * MOON_PERIOD : rules.period);
  }

  step(seconds: number, rules: SwingRules): void {
    this.planet.step(seconds, rules.period, rules.calm);
    this.moon.step(seconds, rules.period * MOON_PERIOD, rules.calm);
  }

  get still(): boolean {
    return this.planet.still && this.moon.still;
  }

  /**
   * 월드의 점을 행성에 붙은 좌표로 옮긴다. 땅·바다 재질과 누르기가 행성 가운데를 원점으로 여겨,
   * 행성을 움직이는 대신 카메라와 달과 줄을 거꾸로 옮겨 그린다
   */
  toPlanet(point: Vec3): Vec3 {
    return this.turnToPlanet(sub(point, this.planet.offset));
  }

  /** 방향만 옮긴다 */
  turnToPlanet(direction: Vec3): Vec3 {
    return quatRotateVec3(conjugate(this.planet.rotation), direction);
  }

  /** 행성에 붙은 좌표에서 본 달의 기울기 */
  get moonRotation(): Quat {
    return quatMultiply(conjugate(this.planet.rotation), this.moon.rotation);
  }
}

const conjugate = ([x, y, z, w]: Quat): Quat => [-x, -y, -z, w];

/** 화면의 한 점 (정규 장치 좌표) */
export interface ScreenPoint {
  readonly x: number;
  readonly y: number;
}

/** 커서가 줄에 닿은 자리 */
export interface CordTouch {
  readonly point: Vec3;
  /** 줄에서 커서까지 가로 거리 (+가 오른쪽, 화면 높이의 반이 1) */
  readonly side: number;
}

/** 행성(반지름 1)이 눈에서 그 점까지를 가리는지 */
function behindPlanet(eye: Vec3, point: Vec3): boolean {
  const to = sub(point, eye);
  const t = clamp(-(eye[0] * to[0] + eye[1] * to[1] + eye[2] * to[2]) / (to[0] ** 2 + to[1] ** 2 + to[2] ** 2), 0, 1);
  return Math.hypot(eye[0] + to[0] * t, eye[1] + to[1] * t, eye[2] + to[2] * t) < 0.99;
}

/**
 * 커서가 `from`에서 `to`로 움직이며 줄을 스쳤거나, `to`가 줄에서 `slack`(화면 높이의 반이 1) 안인지.
 * 줄과 눈은 `viewProjection`과 같은 좌표다. 행성 뒤로 넘어간 줄은 닿지 않는다
 */
export function touchCord(cord: readonly Vec3[], eye: Vec3, viewProjection: readonly number[], aspect: number, from: ScreenPoint, to: ScreenPoint, slack = 0): CordTouch | null {
  const m = viewProjection;
  const project = ([x, y, z]: Vec3): [number, number] | null => {
    const w = m[3] * x + m[7] * y + m[11] * z + m[15];
    return w > 1e-3 ? [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w) * aspect, (m[1] * x + m[5] * y + m[9] * z + m[13]) / w] : null;
  };
  const fx = from.x * aspect;
  const tx = to.x * aspect;
  const mx = tx - fx;
  const my = to.y - from.y;
  for (let i = 0; i + 1 < cord.length; i++) {
    const a = project(cord[i]);
    const b = project(cord[i + 1]);
    if (!a || !b) continue;
    const cx = b[0] - a[0];
    const cy = b[1] - a[1];
    let along = -1;
    // 커서가 지나온 선분과 줄의 선분이 만나는지
    const turn = mx * cy - my * cx;
    if (Math.abs(turn) > 1e-9) {
      const moved = ((a[0] - fx) * cy - (a[1] - from.y) * cx) / turn;
      const at = ((a[0] - fx) * my - (a[1] - from.y) * mx) / turn;
      if (moved >= 0 && moved <= 1 && at >= 0 && at <= 1) along = at;
    }
    if (along < 0 && slack > 0) {
      const at = clamp(((tx - a[0]) * cx + (to.y - a[1]) * cy) / Math.max(1e-12, cx * cx + cy * cy), 0, 1);
      if (Math.hypot(a[0] + cx * at - tx, a[1] + cy * at - to.y) <= slack) along = at;
    }
    if (along < 0) continue;
    const point = add(cord[i], [(cord[i + 1][0] - cord[i][0]) * along, (cord[i + 1][1] - cord[i][1]) * along, (cord[i + 1][2] - cord[i][2]) * along]);
    if (!behindPlanet(eye, point)) return { point, side: tx - (a[0] + cx * along) };
  }
  return null;
}
