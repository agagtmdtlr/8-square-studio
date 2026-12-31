import type { Vec3 } from '../../lib/math/math';
import type { PbrChannel } from '../../lib/shading/wgsl';

/**
 * 렌더링을 단계로 나눠 보는 길 (`?content=sponza&stage=<id>`, docs/content/tech.md). 기술 페이지의 그림과 "직접 둘러보기"가 이 주소를 쓴다.
 * 앞 단계에 효과를 하나씩 더해 가며, 실제 장면의 값을 끄거나(빛·그림자·가림·간접광·후처리) 재질의 중간 값 하나(`channel`)를 그대로 보인다.
 * 주소에 `stage`가 없으면 이 길은 아무 일도 하지 않는다.
 */
export interface SponzaStage {
  /** 음영 대신 재질의 중간 값 하나를 보인다 */
  readonly channel?: PbrChannel;
  /** 해의 직사광 */
  readonly sun: boolean;
  /** 해 그림자 */
  readonly shadow: boolean;
  /** 하늘 구와, 하늘에서 오는 둘레 빛 */
  readonly sky: boolean;
  /** 하늘 가림 */
  readonly occlusion: boolean;
  /** 간접광 (끄면 고른 땅 빛) */
  readonly gi: boolean;
  /** 후처리 차례. 비면 재질이 고정 노출과 ACES로 바로 화면 값을 낸다 */
  readonly post: readonly string[];
  /** 비의 세기 */
  readonly rain: number;
  /** 처음 서는 자리와 보는 쪽. 없으면 평소 시작 자리 */
  readonly view?: { readonly position: Vec3; readonly yaw: number; readonly pitch: number };
}

const NOTHING: SponzaStage = { sun: false, shadow: false, sky: false, occlusion: false, gi: false, post: [], rain: 0 };
const SUN: SponzaStage = { ...NOTHING, sun: true };
const SHADOW: SponzaStage = { ...SUN, shadow: true };
const SKY: SponzaStage = { ...SHADOW, sky: true };
const OCCLUSION: SponzaStage = { ...SKY, occlusion: true };
const GI: SponzaStage = { ...OCCLUSION, gi: true };
const CAMERA: SponzaStage = { ...GI, post: ['hdrCamera'] };
const FINAL: SponzaStage = { ...GI, post: ['bloom', 'hdrCamera'] };

/** 마당에서 뚫린 지붕을 올려다본다 */
const LOOK_UP = { position: [-6, 1.7, -0.3], yaw: -Math.PI / 2, pitch: 0.95 } as const;
/** 마당 바닥을 비스듬히 내려다본다 */
const LOOK_AT_FLOOR = { position: [-7.5, 1.5, -0.4], yaw: -Math.PI / 2, pitch: -0.2 } as const;
const RAIN: SponzaStage = { ...FINAL, rain: 0.8, view: LOOK_AT_FLOOR };

/** 단계 이름 → 켜는 것. `-view`는 그 단계가 만든 중간 값 */
export const SPONZA_STAGES = {
  geometry: { ...NOTHING, channel: 'faceNormal' },
  base: { ...NOTHING, channel: 'base' },
  normal: { ...NOTHING, channel: 'normal' },
  roughness: { ...NOTHING, channel: 'roughness' },
  sun: SUN,
  'shadow-view': { ...SHADOW, channel: 'shadow' },
  shadow: SHADOW,
  sky: SKY,
  'sky-view': { ...SKY, view: LOOK_UP },
  'occlusion-view': { ...OCCLUSION, channel: 'sky' },
  occlusion: OCCLUSION,
  'gi-view': { ...GI, channel: 'bounce' },
  gi: GI,
  camera: CAMERA,
  bloom: FINAL,
  dry: { ...FINAL, view: LOOK_AT_FLOOR },
  'rain-view': { ...RAIN, post: [], channel: 'roughness' },
  rain: RAIN,
} as const satisfies Record<string, SponzaStage>;

export type SponzaStageId = keyof typeof SPONZA_STAGES;

/** 주소의 `?stage=`. 없거나 모르는 이름이면 `null` (평소 장면) */
export function stageOf(search = typeof location === 'undefined' ? '' : location.search): SponzaStage | null {
  const id = new URLSearchParams(search).get('stage');
  return id !== null && Object.hasOwn(SPONZA_STAGES, id) ? SPONZA_STAGES[id as SponzaStageId] : null;
}
