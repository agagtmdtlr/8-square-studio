import type { Vec3 } from '../math/math';

/**
 * 지구 대기의 산란 (docs/lib/sky.md). Hillaire 2020 "A Scalable and Production Ready Sky and Atmosphere Rendering Technique"의 식을 CPU에서 푼다:
 * 공기 분자(레일리)·먼지(미)·오존, 해까지의 투과 표, 여러 번 산란한 빛의 표. 두 표는 해와 상관없어 한 번만 만든다.
 * 길이는 km, 빛은 대기 밖 해의 조도를 1로 본 휘도다. GPU와 DOM에 의존하지 않는다.
 */
const GROUND = 6360;
const TOP = 6460;
const RAYLEIGH: Vec3 = [5.802e-3, 13.558e-3, 33.1e-3];
const MIE_SCATTER = 3.996e-3;
const MIE_EXTINCT = 4.44e-3;
const OZONE: Vec3 = [0.65e-3, 1.881e-3, 0.085e-3];
const MIE_G = 0.8;
const GROUND_ALBEDO = 0.3;
/** 보는 자리의 높이 (km) */
const EYE = 0.2;

const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

interface Medium {
  readonly rayleigh: number;
  readonly mie: number;
  readonly ozone: number;
}

const medium = (h: number, haze: number): Medium => ({ rayleigh: Math.exp(-h / 8), mie: haze * Math.exp(-h / 1.2), ozone: Math.max(0, 1 - Math.abs(h - 25) / 15) });
const extinction = (m: Medium, c: number): number => RAYLEIGH[c] * m.rayleigh + MIE_EXTINCT * m.mie + OZONE[c] * m.ozone;

/** 반지름 r에서 천정과의 코사인 mu로 나가 반지름 R의 구에 닿는 거리 (안 닿으면 -1) */
function reach(r: number, mu: number, R: number): number {
  const d = r * r * (mu * mu - 1) + R * R;
  if (d < 0) return -1;
  const near = -r * mu - Math.sqrt(d);
  const far = -r * mu + Math.sqrt(d);
  return R < r ? (near > 0 ? near : -1) : far;
}

const T_H = 24;
const T_MU = 96;
/** mu를 지평선 근처가 촘촘한 0~1로 */
const muToU = (mu: number) => 0.5 + 0.5 * Math.sign(mu) * Math.sqrt(Math.abs(mu));
const uToMu = (u: number) => Math.sign(u - 0.5) * (2 * u - 1) ** 2;

const M_H = 6;
const M_MU = 16;

/** 먼지 양(`haze`, 1이 맑은 날)이 정해진 대기 */
export class Atmosphere {
  private readonly transmittance = new Float32Array(T_H * T_MU * 3);
  private readonly multiple = new Float32Array(M_H * M_MU * 3);

  constructor(readonly haze = 1) {
    this.fillTransmittance();
    this.fillMultiple();
  }

  /** 높이 h(km)에서 코사인 mu 쪽의 대기 끝까지 남는 빛의 몫. 땅에 가리면 0 */
  toSun(h: number, mu: number, out: [number, number, number] = [0, 0, 0]): [number, number, number] {
    // 땅에 가리는 끝은 해의 반지름만큼 부드럽다
    const r = GROUND + h;
    const horizon = -Math.sqrt(Math.max(0, 1 - (GROUND / r) ** 2));
    const seen = clamp01((mu - horizon) / 0.0093 + 0.5);
    this.read(this.transmittance, T_H, T_MU, Math.sqrt(clamp01(h / (TOP - GROUND))), muToU(mu), out);
    for (let c = 0; c < 3; c++) out[c] *= seen;
    return out;
  }

  /** 땅 가까이에서 `view` 쪽 하늘의 휘도 (해의 조도 1) */
  sky(view: Vec3, sun: Vec3): Vec3 {
    const r = GROUND + EYE;
    return this.march(r, Math.max(view[1], 0.0005), sun[1], view[0] * sun[0] + view[1] * sun[1] + view[2] * sun[2], 14, true).light;
  }

  private march(r: number, mu: number, sunMu: number, cosine: number, steps: number, directional: boolean): { light: [number, number, number]; carried: [number, number, number] } {
    const ground = reach(r, mu, GROUND);
    const length = ground > 0 ? ground : reach(r, mu, TOP);
    const rayleighPhase = directional ? (3 / (16 * Math.PI)) * (1 + cosine * cosine) : 1 / (4 * Math.PI);
    const g2 = MIE_G * MIE_G;
    const miePhase = directional ? ((3 / (8 * Math.PI)) * (1 - g2) * (1 + cosine * cosine)) / ((2 + g2) * (1 + g2 - 2 * MIE_G * cosine) ** 1.5) : 1 / (4 * Math.PI);
    const light: [number, number, number] = [0, 0, 0];
    const carried: [number, number, number] = [0, 0, 0];
    const through = [1, 1, 1];
    const lit: [number, number, number] = [0, 0, 0];
    const ms: [number, number, number] = [0, 0, 0];
    let before = 0;
    for (let i = 0; i < steps; i++) {
      // 가까운 공기가 짙으니 앞쪽을 촘촘히 걷는다
      const after = length * ((i + 1) / steps) ** 2;
      const t = (before + after) / 2;
      const dt = after - before;
      before = after;
      const at = Math.sqrt(r * r + t * t + 2 * r * mu * t);
      const h = Math.max(0, at - GROUND);
      // 이 자리 천정에서 본 해: 땅이 평평하다고 볼 만큼 가깝지 않으면 기울어진다 (해 쪽 수평 거리는 방위각으로 어림한다)
      const flat = Math.sqrt(Math.max(0, 1 - mu * mu));
      const sunFlat = Math.sqrt(Math.max(0, 1 - sunMu * sunMu));
      const azimuth = directional && flat > 1e-4 && sunFlat > 1e-4 ? (cosine - mu * sunMu) / (flat * sunFlat) : 0;
      const localMu = Math.max(-1, Math.min(1, ((r + t * mu) * sunMu + t * flat * sunFlat * azimuth) / at));
      const m = medium(h, this.haze);
      this.toSun(h, localMu, lit);
      if (directional) this.read(this.multiple, M_H, M_MU, clamp01(h / (TOP - GROUND)), muToU(localMu), ms);
      for (let c = 0; c < 3; c++) {
        const ext = extinction(m, c);
        const scatterR = RAYLEIGH[c] * m.rayleigh;
        const scatterM = MIE_SCATTER * m.mie;
        const step = Math.exp(-ext * dt);
        const gathered = ext > 1e-9 ? (through[c] * (1 - step)) / ext : through[c] * dt;
        light[c] += gathered * (lit[c] * (scatterR * rayleighPhase + scatterM * miePhase) + ms[c] * (scatterR + scatterM));
        carried[c] += gathered * (scatterR + scatterM);
        through[c] *= step;
      }
    }
    if (ground > 0 && !directional) {
      const at = Math.sqrt(r * r + ground * ground + 2 * r * mu * ground);
      const localMu = ((r + ground * mu) * sunMu) / at;
      this.toSun(0, localMu, lit);
      for (let c = 0; c < 3; c++) light[c] += (through[c] * lit[c] * Math.max(localMu, 0) * GROUND_ALBEDO) / Math.PI;
    }
    return { light, carried };
  }

  private fillTransmittance(): void {
    for (let i = 0; i < T_H; i++) {
      const h = (i / (T_H - 1)) ** 2 * (TOP - GROUND);
      for (let j = 0; j < T_MU; j++) {
        const mu = uToMu(j / (T_MU - 1));
        const length = reach(GROUND + h, mu, TOP);
        const depth = [0, 0, 0];
        const steps = 40;
        for (let k = 0; k < steps; k++) {
          const t = (length * (k + 0.5)) / steps;
          const at = Math.max(0, Math.sqrt((GROUND + h) ** 2 + t * t + 2 * (GROUND + h) * mu * t) - GROUND);
          const m = medium(at, this.haze);
          for (let c = 0; c < 3; c++) depth[c] += (extinction(m, c) * length) / steps;
        }
        for (let c = 0; c < 3; c++) this.transmittance[(i * T_MU + j) * 3 + c] = Math.exp(-depth[c]);
      }
    }
  }

  /** 여러 번 산란한 빛: 둘레가 고르게 비춘다고 보고 한 번 산란한 빛과 되돌아오는 몫을 재어 1 / (1 − 몫)로 끝없이 더한다 */
  private fillMultiple(): void {
    const directions = 24;
    for (let i = 0; i < M_H; i++) {
      const r = GROUND + Math.max(0.01, (i / (M_H - 1)) * (TOP - GROUND) - 0.01);
      for (let j = 0; j < M_MU; j++) {
        const sunMu = uToMu(j / (M_MU - 1));
        const light = [0, 0, 0];
        const carried = [0, 0, 0];
        for (let k = 0; k < directions; k++) {
          const one = this.march(r, 1 - (2 * (k + 0.5)) / directions, sunMu, 0, 16, false);
          for (let c = 0; c < 3; c++) {
            light[c] += one.light[c] / directions;
            carried[c] += one.carried[c] / directions;
          }
        }
        for (let c = 0; c < 3; c++) this.multiple[(i * M_MU + j) * 3 + c] = light[c] / (1 - Math.min(0.95, carried[c]));
      }
    }
  }

  private read(table: Float32Array, rows: number, columns: number, v: number, u: number, out: [number, number, number]): void {
    const y = clamp01(v) * (rows - 1);
    const x = clamp01(u) * (columns - 1);
    const i = Math.min(rows - 2, Math.floor(y));
    const j = Math.min(columns - 2, Math.floor(x));
    const [fy, fx] = [y - i, x - j];
    for (let c = 0; c < 3; c++) {
      const a = (i * columns + j) * 3 + c;
      const b = a + columns * 3;
      out[c] = (table[a] * (1 - fx) + table[a + 3] * fx) * (1 - fy) + (table[b] * (1 - fx) + table[b + 3] * fx) * fy;
    }
  }
}
