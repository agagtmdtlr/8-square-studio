import { defineStages } from '../../lib/stageView';
import { PBR_CHANNELS, type PbrChannel } from '../../lib/shading/wgsl';
import { STUDIO_TUNING } from './tuning';

const RAW = { chain: [] };
const DARK = { keyPower: 0, fillPower: 0, rimPower: 0, backPower: 0 };
const channel = (name: PbrChannel) => ({ tune: { post: RAW }, defines: ['CHANNEL_VIEW'], set: { channel: PBR_CHANNELS[name] } });
/** 렌즈만 바꾸고 얼굴 크기를 지키는 거리 (50mm에서 2.3m) */
const lens = (mm: number) => ({ lens: mm, distance: (2.3 * mm) / 50 });

/** 렌더링 단계 보기 (`?content=interview-studio&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(STUDIO_TUNING, {
  base: channel('base'),
  ambient: { tune: { post: RAW, classic: DARK } },
  key: { tune: { post: RAW, classic: { ...DARK, keyPower: 2.2 } }, off: ['panelShadow'] },
  hard: { tune: { post: RAW, classic: { ...DARK, keyPower: 2.2, keySize: 0.06 } } },
  soft: { tune: { post: RAW, classic: { ...DARK, keyPower: 2.2 } } },
  'shadow-view': channel('panelShadow'),
  fill: { tune: { post: RAW, classic: { rimPower: 0, backPower: 0 } } },
  lit: { tune: { post: RAW } },
  daylight: { tune: { post: RAW, lens: { whiteBalance: 6500 } } },
  short: { tune: { post: RAW, quarter: lens(28) } },
  long: { tune: { post: RAW, quarter: lens(85) } },
  occlusion: { tune: { post: { chain: ['ssao'] } } },
  focus: { tune: { post: { chain: ['ssao', 'depthOfField'] } } },
  final: {},
});
