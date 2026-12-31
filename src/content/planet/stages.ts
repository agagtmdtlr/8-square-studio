import { PBR_CHANNELS, type PbrChannel } from '../../lib/shading/wgsl';
import { defineStages, type StageView } from '../../lib/stageView';
import { PLANET_TUNING } from './tuning';

const RAW = { post: { chain: [] } };
const FLAT = { ...RAW, brush: { enabled: false } };
/** 붓결이 보이게 당겨 본다 */
const CLOSE = { camera: { fovDegrees: 11 } };
const LAND = ['planet-ground'];
const PLANET = ['planet-ground', 'planet-sea'];
const channel = (name: PbrChannel): StageView => ({ defines: ['CHANNEL_VIEW'], set: { channel: PBR_CHANNELS[name] } });

/** 렌더링 단계 보기 (`?content=planet&stage=<이름>`, docs/content/tech.md) */
export const STAGES = defineStages(PLANET_TUNING, {
  shape: { ...channel('faceNormal'), tune: FLAT, only: LAND },
  bands: { ...channel('base'), tune: FLAT, only: LAND },
  sea: { ...channel('base'), tune: FLAT, only: PLANET },
  smooth: { ...channel('base'), tune: { ...FLAT, ...CLOSE }, only: PLANET },
  painted: { ...channel('base'), tune: { ...RAW, ...CLOSE }, only: PLANET },
  matte: { tune: { ...RAW, ...CLOSE, brush: { relief: 0, press: 0 } }, only: PLANET },
  relief: { tune: { ...RAW, ...CLOSE }, only: PLANET },
  land: { tune: RAW, only: PLANET, off: ['shadow'] },
  grown: { tune: RAW, off: ['shadow'] },
  'shadow-view': { ...channel('shadow'), tune: RAW },
  shadow: { tune: RAW },
  final: {},
});
