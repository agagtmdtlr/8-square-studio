import { LIGHT_MODES, type ModeName } from './lighting';
import { SETS, type SetName } from './sets';
import { SHOTS, type ShotName } from './shots';

/** 추천 조합 (docs/content/interviewStudio.md "조합과 견주기"): 배경, 조명, 카메라를 맞춘 다큐의 얼굴 여섯. GPU와 DOM을 모른다 */
export interface Combo {
  readonly title: string;
  readonly note: string;
  /** `SETS`, `LIGHT_MODES`, `SHOTS`의 번호 */
  readonly set: number;
  readonly light: number;
  readonly camera: number;
}

const combo = (title: string, note: string, set: SetName, light: ModeName, camera: ShotName): Combo => ({
  title, note, set: SETS.findIndex((s) => s.key === set), light: LIGHT_MODES.findIndex((m) => m.key === light), camera: SHOTS.findIndex((s) => s.key === camera),
});

export const COMBOS: readonly Combo[] = [
  combo('차분한 전문가', '군더더기 없이 말의 내용만 남겨요', 'paper', 'classic', 'quarter'),
  combo('렌즈를 보는 고백', '어둠 속에서 나에게 바로 말해요', 'black', 'rembrandt', 'direct'),
  combo('미제 사건', '눈가의 그늘이 무언가 숨긴 것 같아요', 'bare', 'overhead', 'closeUp'),
  combo('오래된 기억', '저녁 스탠드 곁에서 옛일을 꺼내요', 'study', 'evening', 'side'),
  combo('어느 오후', '창가의 빛과 차 한 잔. 마주 앉아 듣는 듯해요', 'window', 'window', 'shoulder'),
  combo('익명 제보', '얼굴은 그늘에, 창밖만 환해요', 'window', 'silhouette', 'profile'),
];

/** 지금 고른 것과 꼭 맞는 조합의 번호. 색 무드를 입혔거나 맞는 것이 없으면 -1 */
export const comboOf = (now: Pick<Combo, 'set' | 'light' | 'camera'>, plain: boolean): number =>
  plain ? COMBOS.findIndex((c) => c.set === now.set && c.light === now.light && c.camera === now.camera) : -1;

/** 다음 조합. 조합에서 벗어나 있으면 처음 것 (거꾸로면 끝 것) */
export const nextCombo = (index: number, step = 1): number => (index < 0 ? (step > 0 ? 0 : COMBOS.length - 1) : (index + step + COMBOS.length) % COMBOS.length);
