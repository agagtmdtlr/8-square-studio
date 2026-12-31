import { PBR_CHANNELS, type PbrChannel } from '../../lib/shading/wgsl';
import { defineStages } from '../../lib/stageView';
import { OVERGROWN_TUNING } from './tuning';

const RAW = { post: { chain: [] } };
/** 겉면이 보이게 당겨 본다 */
const CLOSE = { camera: { fovDegrees: 13 } };
const channel = (name: PbrChannel) => ({ tune: RAW, defines: ['CHANNEL_VIEW'], set: { channel: PBR_CHANNELS[name] } });

/** 렌더링 단계 보기 (`?content=overgrown&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(OVERGROWN_TUNING, {
  /** 잎·풀·이끼 포기는 모두 `overgrown <모양>` 인스턴스 묶음이다 */
  shapes: { ...channel('faceNormal'), hide: ['overgrown *'] },
  grown: channel('faceNormal'),
  clean: { ...channel('base'), tune: { ...RAW, ...CLOSE, weather: { moss: 0 } }, hide: ['overgrown *'] },
  weathered: { ...channel('base'), tune: { ...RAW, ...CLOSE }, hide: ['overgrown *'] },
  still: { tune: { ...RAW, ...CLOSE }, set: { windStrength: 0 } },
  /** 흔들림이 보이게 바람을 평소의 다섯 배로 */
  windy: { tune: { ...RAW, ...CLOSE }, set: { windStrength: 3 } },
  base: channel('base'),
  sun: { tune: RAW, off: ['shadow'] },
  'shadow-view': channel('shadow'),
  shadow: { tune: RAW },
  occlusion: { tune: { post: { chain: ['ssao'] } } },
  final: {},
});
