import type { Vec3 } from '../../lib/math/math';
import { defineStages } from '../../lib/stageView';
import { SPHERES_TUNING } from './tuning';

/** 안개를 걷는다 */
const CLEAR = { environment: { fogNear: 5000, fogFar: 6000 } };

/** 렌더링 단계 보기 (`?content=spheres&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(SPHERES_TUNING, {
  /** 밖에서 내려다본 들판: 컬링 없이 모두, 시작 자리의 시야로 거른 것 (`STAGE_PLAY`) */
  everything: { tune: CLEAR, defines: ['VIEW_BASE'] },
  culled: { tune: CLEAR, defines: ['VIEW_BASE'] },
  /** 구 층의 묶음 이름은 `spheres`다 */
  quads: { defines: ['VIEW_QUAD', 'VIEW_NORMAL'], only: ['spheres'] },
  impostors: { defines: ['VIEW_NORMAL'], only: ['spheres'] },
  normal: { defines: ['VIEW_NORMAL'] },
  base: { defines: ['VIEW_BASE'] },
  lit: { tune: CLEAR },
  wake: {},
  burst: {},
  final: {},
});

/** 단계 그림에서만 하는 일. `outside`는 밖에서 내려다보기, `wake`는 포인터로 쓸기, `burst`는 터뜨리기 */
interface StagePlay {
  readonly outside?: boolean;
  readonly culling?: boolean;
  readonly wake?: boolean;
  readonly burst?: boolean;
}

export const STAGE_PLAY: Readonly<Record<string, StagePlay>> = {
  everything: { outside: true, culling: false },
  culled: { outside: true },
  wake: { wake: true },
  burst: { burst: true },
};

/** 단계 그림의 카메라: 빽빽한 무리 앞 */
export const STAGE_CAMERA = { position: [-370, 333, -426] as Vec3, yaw: 0.594, pitch: -0.155 } as const;
/** 밖에서 내려다보는 카메라 */
export const OUTSIDE = { position: [0, 1350, 1150] as Vec3, target: [0, 0, 120] as Vec3, far: 5000 } as const;
/** 터지는 때(초)와 카메라 앞 거리 */
export const STAGE_BURST = { at: 0.1, distance: 62 } as const;
/** 포인터가 화면을 왼쪽에서 오른쪽으로 쓰는 때 (초). 화면 좌표 -1~1 */
export const stagePointer = (time: number): { readonly x: number; readonly y: number } => ({ x: Math.min(0.55, -0.6 + Math.max(0, time - 0.1) * 1.5), y: 0.05 });
