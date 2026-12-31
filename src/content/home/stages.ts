import { PBR_CHANNELS, type PbrChannel } from '../../lib/shading/wgsl';
import { defineStages } from '../../lib/stageView';
import { HOME_TUNING } from './handheld/tuning';

/** 단계마다 같은 자리에서 본다: 손떨림과 포인터 고개를 끈다 */
const STILL = { handheldCamera: { amount: 0, follow: 0, overscan: 0 } };
const RAW = { ...STILL, post: { chain: [] } };
const NO_SUN = { intensity: 0 };
const OFF = { screenLight: { intensity: 0, deskGlow: 0 }, ceilingLight: { intensity: 0 } };
/** 창과 커튼, 모니터를 가까이 본다 */
const WINDOW = { camera: { fovY: 34, position: [5.5, -5.5, 12], target: [-8.6, 0.6, 4.6] } };
const SCREEN = { camera: { fovY: 9, position: [0, -8, 13], target: [-0.9, 2.4, 3.5] } };
/** 방 빛만으로는 어두워 노출을 올려 본다 */
const BRIGHT = { toneMapping: { exposure: 1.6 } };
const channel = (name: PbrChannel) => ({ tune: RAW, defines: ['CHANNEL_VIEW'], set: { channel: PBR_CHANNELS[name] } });

/** 렌더링 단계 보기 (`?content=home&stage=<이름>`, docs/content/tech.md). 창을 여는 단계는 `STAGE_WINDOW` */
export const STAGES = defineStages(HOME_TUNING, {
  base: channel('base'),
  normal: channel('normal'),
  roughness: channel('roughness'),
  flat: { tune: { ...RAW, ...OFF, ...BRIGHT, windowSun: { ...NO_SUN, room: 0 } } },
  room: { tune: { ...RAW, ...OFF, ...BRIGHT, windowSun: NO_SUN } },
  'shadow-view': channel('shadow'),
  'mask-view': channel('lightMask'),
  sun: { tune: { ...RAW, ...OFF } },
  'panel-view': channel('panelShadow'),
  open: { tune: RAW, off: ['panelShadow'] },
  lit: { tune: RAW },
  curtain: { tune: { ...RAW, ...WINDOW } },
  wind: { tune: { ...RAW, ...WINDOW } },
  screen: { tune: { ...RAW, ...SCREEN }, defines: ['VIEW_FLAT'] },
  crt: { tune: { ...RAW, ...SCREEN } },
  clip: { tune: RAW, tone: 2 },
  occlusion: { tune: { ...STILL, post: { chain: ['ssao'] } } },
  shafts: { tune: { ...STILL, post: { chain: ['ssao', 'lightShafts'] } } },
  uncut: { tune: { ...STILL, post: { chain: ['ssao', 'lightShafts', 'titleCard'] } }, off: ['homeTitleMask'] },
  title: { tune: { ...STILL, post: { chain: ['ssao', 'lightShafts', 'titleCard'] } } },
  final: { tune: STILL },
});

/** 창을 연 몫 (0 닫힘 ~ 1 활짝) */
export const STAGE_WINDOW: Readonly<Record<string, number>> = { wind: 1 };
