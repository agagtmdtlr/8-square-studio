import type { Vec3 } from '../../lib/math/math';
import { defineStages } from '../../lib/stageView';
import { BOX_STACK_TUNING } from './tuning';

/** 렌더링 단계 보기 (`?content=box-stack&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(BOX_STACK_TUNING, {
  /** 공을 던지기 전 (`stageThrow`가 던지지 않는다) */
  stacked: { defines: ['VIEW_FLAT'] },
  flat: { defines: ['VIEW_FLAT'] },
  instances: { defines: ['VIEW_INSTANCE'] },
  lambert: { defines: ['VIEW_LAMBERT'] },
  bands: { set: { rim: 0 } },
  final: {},
});

/** 단계 그림에서 던지는 공: 걸음 번호 → 나가는 자리와 쪽. 피라미드 위층과 양옆 기둥을 맞힌다 */
const THROWS: Readonly<Record<number, { readonly from: Vec3; readonly to: Vec3 }>> = {
  6: { from: [2, 5, 16], to: [-2, 0.6, -15] },
  14: { from: [9, 5, 14], to: [-3, 2, -14] },
  20: { from: [-9, 5, 14], to: [3, 1.5, -14] },
  28: { from: [-2, 4, 16], to: [2, 0.6, -15] },
};

/** 단계 그림의 카메라: 오른쪽 앞에서 더미를 본다 */
export const STAGE_CAMERA = { position: [8, 6, 13] as Vec3, yaw: 0.55, pitch: -0.14 } as const;

/** `step`번째 물리 걸음에 던질 공 */
export const stageThrow = (stage: string, step: number): { readonly from: Vec3; readonly to: Vec3 } | null => (stage === 'stacked' ? null : (THROWS[step] ?? null));
