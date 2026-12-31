import { defineStages } from '../../lib/stageView';
import { BONES, MORPHS, type SausageActor } from './actor';
import { SAUSAGE_TUNING } from './tuning';

const BODY_ONLY = ['chair', '* ink'];
/** 얼굴이 크게 보이게 당겨 본다 */
const CLOSE = { environment: { fovDegrees: 23 } };

/** 렌더링 단계 보기 (`?content=sausage&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(SAUSAGE_TUNING, {
  /** 뼈를 돌리지 않은 기본 자세 (`stageStep`) */
  bind: { defines: ['VIEW_NORMAL'], hide: BODY_ONLY },
  posed: { defines: ['VIEW_NORMAL'], hide: BODY_ONLY },
  /** 셰이프 키를 넣지 않은 얼굴 (`stageStep`) */
  neutral: { tune: CLOSE },
  face: { tune: CLOSE },
  flat: { defines: ['VIEW_FLAT'], hide: ['* ink'] },
  shade: { defines: ['VIEW_SHADE'], hide: ['* ink'] },
  highlight: { hide: ['* ink'] },
  hull: { only: ['* ink'] },
  final: {},
});

/** 단계 그림의 몸짓: 손을 흔들며 입을 벌린다. `bind`는 뼈를, `posed`·`neutral`은 표정을 되돌린다 */
export function stageStep(stage: string, actor: SausageActor, seconds: number): void {
  if (actor.action === null) actor.play('wave');
  actor.sing('A');
  actor.step(seconds);
  if (stage === 'bind') for (const bone of BONES) actor.bones[bone] = [0, 0, 0];
  if (stage === 'bind' || stage === 'posed' || stage === 'neutral') for (const morph of MORPHS) actor.morphs[morph] = 0;
}
