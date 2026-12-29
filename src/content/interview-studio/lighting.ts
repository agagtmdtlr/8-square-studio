import { length, lerp, normalize, scale, sub, type Vec3 } from '../../lib/math/math';
import type { PanelLight } from '../../lib/scene';
import { backdropPoint, STILL, type Backdrop } from './layout';

/** 등 넷: 주광, 보조광, 뒷빛, 배경등. 앞의 둘 자리(주광·뒷빛)만 그림자를 만든다 */
export const LAMPS = ['key', 'fill', 'rim', 'back'] as const;
export type LampName = (typeof LAMPS)[number];
export const LAMP_TITLES: Readonly<Record<LampName, string>> = { key: '주광', fill: '보조광', rim: '뒷빛', back: '배경등' };

/** 등 하나 */
export interface LampSetting {
  /** 비추는 곳(인물의 눈, 배경등은 종이)에 닿는 밝기. 등을 옮기거나 키워도 그곳의 밝기는 그대로다 */
  readonly power: number;
  /** 색온도 (K). 낮으면 촛불처럼 붉고 높으면 하늘처럼 푸르다 */
  readonly kelvin: number;
  /** 인물 둘레의 각도 (도). 0이 정면, +가 카메라들이 선 쪽 */
  readonly angle: number;
  readonly height: number;
  /** 인물까지 바닥에서 잰 거리 (m) */
  readonly distance: number;
  /** 빛나는 면의 지름 (m). 크면 그림자가 부드럽다 */
  readonly size: number;
  /** 빛을 모으는 정도. 1은 넓게 퍼지고 크면 좁은 스포트라이트 */
  readonly beam: number;
}

export type LampSet = Readonly<Record<LampName, LampSetting>>;

export interface LightSetting {
  readonly lamps: LampSet;
  /** 방 전체의 둘레 빛 */
  readonly ambient: number;
  /** 둘레 빛의 색온도 (K) */
  readonly ambientKelvin: number;
  /** 등마다 끼운 색 젤 (선형 RGB를 빛에 곱한다). 없으면 희다 */
  readonly tint?: LightTint;
}

export type LightTint = Readonly<Record<LampName | 'ambient', Vec3>>;

export const WHITE_TINT: LightTint = { key: [1, 1, 1], fill: [1, 1, 1], rim: [1, 1, 1], back: [1, 1, 1], ambient: [1, 1, 1] };

export type ModeName = 'classic' | 'bright' | 'window' | 'evening' | 'rembrandt' | 'overhead' | 'silhouette';

export interface LightMode {
  readonly key: ModeName;
  readonly title: string;
  readonly note: string;
  readonly setting: LightSetting;
}

const lamp = (power: number, kelvin: number, angle: number, height: number, distance: number, size: number, beam = 1): LampSetting => ({ power, kelvin, angle, height, distance, size, beam });
const OFF = (l: LampSetting): LampSetting => ({ ...l, power: 0 });
/** 인물 뒤 바닥에 숨겨 배경 모서리를 비추는 등 */
const back = (power: number, kelvin: number): LampSetting => lamp(power, kelvin, 184, 0.32, 0.6, 0.3, 2);

/** 조명 모드 일곱 (계획서의 조명 목록). 명암비는 밝은 쪽 얼굴과 어두운 쪽 얼굴의 밝기 비다 */
export const LIGHT_MODES: readonly LightMode[] = [
  {
    key: 'classic', title: '기본 삼점', note: '주광, 보조광, 뒷빛. 차분하고 믿음직해요',
    setting: { lamps: { key: lamp(2.2, 4300, -46, 1.95, 1.9, 0.9), fill: lamp(0.75, 4800, -4, 1.7, 3, 0.9), rim: lamp(1.8, 4300, 152, 2.35, 1.7, 0.3, 2), back: back(0.35, 4500) }, ambient: 0.28, ambientKelvin: 4800 },
  },
  {
    key: 'bright', title: '밝은 종이', note: '그늘을 거의 지워요. 산뜻하고 열린 느낌이에요',
    setting: { lamps: { key: lamp(1.6, 5000, -34, 1.8, 2, 1.2), fill: lamp(1.15, 5000, 4, 2.1, 3, 1.2), rim: lamp(0.8, 5200, 160, 2.4, 1.7, 0.4, 2), back: back(2.2, 5000) }, ambient: 0.7, ambientKelvin: 5000 },
  },
  {
    key: 'window', title: '창가 낮빛', note: '큰 창 하나처럼 옆에서만 들어와요. 조용한 오후예요',
    setting: { lamps: { key: lamp(2.6, 5700, -78, 1.75, 1.7, 1.5), fill: lamp(0.25, 6200, 0, 1.6, 3, 0.9), rim: OFF(lamp(0, 5600, 152, 2.35, 1.7, 0.3, 2)), back: back(0.15, 5400) }, ambient: 0.22, ambientKelvin: 6200 },
  },
  {
    key: 'evening', title: '저녁 스탠드', note: '가까운 스탠드 하나와 푸른 저녁. 속이야기가 나와요',
    setting: { lamps: { key: lamp(2.3, 3150, -58, 1.35, 1.2, 0.35, 2), fill: lamp(0.2, 7200, 0, 1.7, 3, 0.9), rim: lamp(0.9, 7200, 150, 2.2, 1.7, 0.35, 2), back: back(0.12, 3000) }, ambient: 0.16, ambientKelvin: 7000 },
  },
  {
    key: 'rembrandt', title: '렘브란트', note: '어두운 쪽 뺨에 작은 세모 빛이 남아요. 무겁고 진지해요',
    setting: { lamps: { key: lamp(2.8, 4000, -52, 2.35, 1.8, 0.4, 7), fill: lamp(0.1, 4600, 0, 1.6, 3, 0.9), rim: lamp(1, 4200, 150, 2.35, 1.7, 0.25, 4), back: back(0.1, 3800) }, ambient: 0.07, ambientKelvin: 5000 },
  },
  {
    key: 'overhead', title: '위에서 하나', note: '눈가에 그늘이 져요. 캐묻는 방 같아요',
    setting: { lamps: { key: lamp(2.9, 4100, 0, 2.95, 0.3, 0.45, 6), fill: lamp(0.05, 5000, 0, 1.6, 3, 0.9), rim: OFF(lamp(0, 4000, 152, 2.35, 1.7, 0.3, 2)), back: OFF(back(0, 4200)) }, ambient: 0.05, ambientKelvin: 6000 },
  },
  {
    key: 'silhouette', title: '실루엣', note: '배경만 밝혀요. 얼굴을 숨긴 익명 제보예요',
    setting: { lamps: { key: OFF(lamp(0, 4300, -46, 1.95, 1.9, 0.9)), fill: OFF(lamp(0, 5000, 0, 1.6, 3, 0.9)), rim: lamp(0.4, 5200, 150, 2.4, 1.7, 0.3, 3), back: back(2.4, 4300) }, ambient: 0.05, ambientKelvin: 5200 },
  },
];

/** 배경등이 겨누는 곳: 둥근 모서리 가운데 */
const BACKDROP: Vec3 = [-1.4, 1.35, -1.62];

/** 흑체 궤적의 색도 (Kim 외의 3차식, 1667~25000K) */
function chromaticity(kelvin: number): readonly [x: number, y: number] {
  const t = 1000 / Math.min(25000, Math.max(1667, kelvin));
  const x = kelvin < 4000 ? ((-0.2661239 * t - 0.234358) * t + 0.8776956) * t + 0.17991 : ((-3.0258469 * t + 2.1070379) * t + 0.2226347) * t + 0.24039;
  const y =
    kelvin < 2222 ? ((-1.1063814 * x - 1.3481102) * x + 2.18555832) * x - 0.20219683
    : kelvin < 4000 ? ((-0.9549476 * x - 1.37418593) * x + 2.09137015) * x - 0.16748867
    : ((3.081758 * x - 5.8733867) * x + 3.75112997) * x - 0.37001483;
  return [x, y];
}

function linearOf(kelvin: number): Vec3 {
  const [x, y] = chromaticity(kelvin);
  const [X, Z] = [x / y, (1 - x - y) / y];
  return [3.2406 * X - 1.5372 - 0.4986 * Z, -0.9689 * X + 1.8758 + 0.0415 * Z, 0.0557 * X - 0.204 + 1.057 * Z];
}

/** 색온도 → 화면에 보이는 빛 색 (선형). 카메라의 화이트 밸런스와 같은 온도가 흰색이고, 밝기는 늘 1이다 */
export function lampColor(kelvin: number, whiteBalance: number): Vec3 {
  const [c, white] = [linearOf(kelvin), linearOf(whiteBalance)];
  const seen = c.map((v, k) => Math.max(0, v / white[k]));
  const bright = 0.2126 * seen[0] + 0.7152 * seen[1] + 0.0722 * seen[2];
  return [seen[0] / bright, seen[1] / bright, seen[2] / bright];
}

export const tinted = (c: Vec3, tint: Vec3): Vec3 => [c[0] * tint[0], c[1] * tint[1], c[2] * tint[2]];

/** 등이 선 자리 */
export function lampPosition(l: LampSetting, eye: Vec3): Vec3 {
  const a = (l.angle * Math.PI) / 180;
  return [eye[0] + Math.sin(a) * l.distance, l.height, eye[2] + Math.cos(a) * l.distance];
}

/** 등 → 판 광원. 비추는 곳에 닿는 밝기가 `power`가 되게 세기를 거꾸로 푼다 (거리 제곱으로 어두워진다) */
export function lampPanel(name: LampName, l: LampSetting, eye: Vec3, whiteBalance: number, tint: Vec3 = WHITE_TINT.key, backdrop: Backdrop = STILL): PanelLight {
  const position = lampPosition(l, eye);
  const to = sub(name === 'back' ? backdropPoint(BACKDROP, backdrop) : eye, position);
  // 감쇠를 누르는 크기는 지름의 반쯤이다 (넓은 면은 가까이 가도 끝없이 밝아지지 않는다)
  const size = l.size * 0.4;
  const reach = length(to) ** 2 + size ** 2;
  return { position, normal: normalize(to), color: scale(tinted(lampColor(l.kelvin, whiteBalance), tint), l.power * reach), size, beam: l.beam };
}

/** 얼굴의 밝은 쪽 : 어두운 쪽 (주광·보조광·둘레 빛만 센 어림). 얼굴을 비추는 등이 없으면 0 */
export const contrastOf = ({ lamps, ambient }: LightSetting): number => (lamps.key.power + lamps.fill.power < 0.05 ? 0 : (lamps.key.power + lamps.fill.power + ambient * 0.5) / Math.max(1e-3, lamps.fill.power + ambient * 0.5));

const turnBetween = (from: number, to: number): number => ((((to - from + 180) % 360) + 360) % 360) - 180;

const mixLamp = (a: LampSetting, b: LampSetting, t: number): LampSetting => {
  const mix = (p: number, q: number) => p + (q - p) * t;
  return {
    power: mix(a.power, b.power),
    // 색온도는 역수(미레드)로 섞어야 고르게 바뀌어 보인다
    kelvin: 1 / mix(1 / a.kelvin, 1 / b.kelvin),
    // 가까운 쪽으로 돈다
    angle: a.angle + turnBetween(a.angle, b.angle) * t,
    height: mix(a.height, b.height),
    distance: mix(a.distance, b.distance),
    size: mix(a.size, b.size),
    beam: mix(a.beam, b.beam),
  };
};

const mixTints = (a: LightTint = WHITE_TINT, b: LightTint = WHITE_TINT, t: number): LightTint => ({
  key: lerp(a.key, b.key, t), fill: lerp(a.fill, b.fill, t), rim: lerp(a.rim, b.rim, t), back: lerp(a.back, b.back, t), ambient: lerp(a.ambient, b.ambient, t),
});

export const mixLights = (a: LightSetting, b: LightSetting, t: number): LightSetting => ({
  lamps: { key: mixLamp(a.lamps.key, b.lamps.key, t), fill: mixLamp(a.lamps.fill, b.lamps.fill, t), rim: mixLamp(a.lamps.rim, b.lamps.rim, t), back: mixLamp(a.lamps.back, b.lamps.back, t) },
  ambient: a.ambient + (b.ambient - a.ambient) * t,
  ambientKelvin: 1 / (1 / a.ambientKelvin + (1 / b.ambientKelvin - 1 / a.ambientKelvin) * t),
  ...(a.tint || b.tint ? { tint: mixTints(a.tint, b.tint, t) } : {}),
});

/** 손으로 옮길 때 등이 따라오는 시간 (초) */
const HELD_FADE = 0.15;

/** 켜 둔 조명 모드. 바꾸면 등이 새 자리로 미끄러지며 밝기와 색이 함께 바뀐다. GPU와 DOM을 모른다 */
export class LightDesk {
  index = 0;
  /** 손으로 옮기는 중이면 0보다 크다 (초). 그동안은 손을 바로 따라간다 */
  private held = 0;
  private shown: LightSetting;

  /** `dress`는 모드의 조명에 색을 입힌다 (`color.ts`의 `colored`) */
  constructor(
    private readonly setting: (name: ModeName) => LightSetting,
    private readonly dress: (setting: LightSetting, mode: ModeName) => LightSetting = (s) => s,
  ) {
    this.shown = this.goal;
  }

  get mode(): LightMode {
    return LIGHT_MODES[this.index];
  }

  get now(): LightSetting {
    return this.shown;
  }

  /** 다음 모드 (`step`이 -1이면 앞 모드) */
  next(step = 1): void {
    this.held = 0;
    this.index = (this.index + step + LIGHT_MODES.length) % LIGHT_MODES.length;
  }

  /** 등을 손으로 바꿨다 */
  hold(): void {
    this.held = 0.6;
  }

  /** 가려는 조명 (조작 판이 보이는 값) */
  get target(): LightSetting {
    return this.goal;
  }

  update(seconds: number, fade: number, now: boolean): void {
    const slow = this.held > 0 ? Math.min(fade, HELD_FADE) : fade;
    this.held = Math.max(0, this.held - seconds);
    this.shown = now ? this.goal : mixLights(this.shown, this.goal, 1 - Math.exp((-4 * seconds) / Math.max(slow, 1e-3)));
  }

  private get goal(): LightSetting {
    return this.dress(this.setting(this.mode.key), this.mode.key);
  }
}

/** 등이 가리키는 바닥 자리 (지도) */
export const lampSpots = (setting: LightSetting, eye: Vec3): readonly { readonly name: LampName; readonly at: Vec3; readonly power: number }[] =>
  LAMPS.map((name) => ({ name, at: lampPosition(setting.lamps[name], eye), power: setting.lamps[name].power }));
