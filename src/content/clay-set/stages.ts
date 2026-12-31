import { defineStages } from '../../lib/stageView';
import { PBR_CHANNELS, type PbrChannel } from '../../lib/shading/wgsl';
import { CLAY_SET_TUNING } from './tuning';

const RAW = { post: { chain: [] } };
/** 손자국이 보이게 당겨 본다 */
const CLOSE = { camera: { fovDegrees: 12 } };
const channel = (name: PbrChannel) => ({ tune: RAW, defines: ['CHANNEL_VIEW'], set: { channel: PBR_CHANNELS[name] } });

/** 렌더링 단계 보기 (`?content=clay-set&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(CLAY_SET_TUNING, {
  base: channel('base'),
  faces: { ...channel('faceNormal'), tune: { ...RAW, ...CLOSE } },
  prints: { ...channel('normal'), tune: { ...RAW, ...CLOSE } },
  smooth: { tune: { ...RAW, ...CLOSE, clay: { prints: 0 } } },
  printed: { tune: { ...RAW, ...CLOSE } },
  lamp: { tune: RAW, off: ['panelShadow'] },
  'shadow-view': channel('panelShadow'),
  shadow: { tune: RAW },
  // 하늘 가림이 없는 장면이라 `sky` 값은 어디서나 1이다. 그 위에 곱한 SSAO만 남는다
  'occlusion-view': { ...channel('sky'), tune: { post: { chain: ['ssao'] } } },
  occlusion: { tune: { post: { chain: ['ssao'] } } },
  focus: { tune: { post: { chain: ['ssao', 'depthOfField'] } } },
  final: {},
});
