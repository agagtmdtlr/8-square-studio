import { sub, type Vec3 } from '../../lib/math/math';
import { type Backdrop, backdropPoint, FLOOR_LAMP } from './layout';
import { lampColor, type LampSetting, type LightSetting, type ModeName } from './lighting';

/**
 * 배경 다섯 (docs/content/interviewStudio.md "배경"): 같은 사람을 어디에 앉히느냐가 바꾸는 분위기를 견준다.
 * 모두 같은 자리의 뒤와 옆을 두르므로 카메라와 조명은 그대로 쓴다. GPU와 DOM을 모른다.
 */

export const SETS = [
  { key: 'paper', title: '종이 롤', note: '깔끔해서 사람에게만 눈이 가요' },
  { key: 'black', title: '검은 배경', note: '말과 얼굴만 남아요' },
  { key: 'study', title: '서재', note: '책과 스탠드가 살아온 시간을 말해요' },
  { key: 'window', title: '창가 방', note: '창과 커튼, 찻잔. 일상의 대화 같아요' },
  { key: 'bare', title: '빈 스튜디오', note: '벽돌과 장비를 숨기지 않아요' },
] as const;
export type SetName = (typeof SETS)[number]['key'];

/** 화면에 보이는 빛: 서재의 스탠드 갓과 창밖 하늘. 조명 모드를 따라 밝기와 색이 바뀐다 */
export interface Practicals {
  /** 스탠드 갓의 밝기 */
  readonly lamp: number;
  /** 창밖의 밝기와 색온도 (K) */
  readonly sky: number;
  readonly skyKelvin: number;
}

const seen = (lamp: number, sky: number, skyKelvin: number): Practicals => ({ lamp, sky, skyKelvin });
export const PRACTICALS: Readonly<Record<ModeName, Practicals>> = {
  classic: seen(0.7, 0.95, 5000),
  bright: seen(0.6, 1.5, 5000),
  window: seen(0, 1.35, 5400),
  evening: seen(1.25, 0.16, 9500),
  rembrandt: seen(0.45, 0.12, 6500),
  overhead: seen(0, 0.03, 6500),
  silhouette: seen(0.25, 2, 5000),
};

/** 스탠드 갓이 내는 색온도 (K) */
const LAMP_KELVIN = 2700;

/** 보이는 빛의 색 (선형) */
export function practicalColors({ lamp, sky, skyKelvin }: Practicals, whiteBalance: number): { readonly lamp: Vec3; readonly sky: Vec3 } {
  const lit = (kelvin: number, power: number) => lampColor(kelvin, whiteBalance).map((v) => v * power) as unknown as Vec3;
  return { lamp: lit(LAMP_KELVIN, lamp), sky: lit(skyKelvin, sky) };
}

/** 스탠드 자리에 놓은 배경등 */
function atLamp(power: number, eye: Vec3, backdrop: Backdrop): LampSetting {
  const [x, , z] = sub(backdropPoint([FLOOR_LAMP.x, 0, FLOOR_LAMP.z], backdrop), eye);
  return { power, kelvin: LAMP_KELVIN, angle: (Math.atan2(x, z) * 180) / Math.PI, height: (FLOOR_LAMP.low + FLOOR_LAMP.high) / 2, distance: Math.hypot(x, z), size: 0.35, beam: 1 };
}
/** 스탠드가 모서리 벽에 비추는 밝기 (갓 밝기에 곱한다) */
const LAMP_SPILL = 0.6;

/** 켜진 스탠드가 배경등보다 밝으면 배경등이 스탠드 자리로 간다: 화면에 보이는 등이 정말로 벽을 비춘다 */
export function lampLit(setting: LightSetting, glow: number, eye: Vec3, backdrop: Backdrop): LightSetting {
  const power = glow * LAMP_SPILL;
  return power > setting.lamps.back.power ? { ...setting, lamps: { ...setting.lamps, back: atLamp(power, eye, backdrop) } } : setting;
}

/** 고른 배경과 소품·장비를 보일지. `step`이 -1이면 앞의 배경 */
export class Stage {
  index = 0;
  props = true;
  gear = true;
  /** 마지막으로 세운 배경. 하나도 서지 않았으면 비운다 */
  private last: number | null = null;

  /** 서재의 스탠드가 서 있다 */
  get lamp(): boolean {
    return this.standing.key === 'study' && this.props;
  }

  /** 고른 배경 */
  get set(): (typeof SETS)[number] {
    return SETS[this.index];
  }

  /** 서 있는 배경: 고른 배경의 파일이 아직 오지 않았으면 앞의 배경이 그대로 서 있다 */
  get standing(): (typeof SETS)[number] {
    return SETS[this.last ?? this.index];
  }

  /** 고른 배경을 세울 수 있으면 세운다 (프레임마다) */
  settle(ready: boolean): void {
    if (ready) this.last = this.index;
  }

  next(step = 1): void {
    this.index = (this.index + step + SETS.length) % SETS.length;
  }
}
