import { BLOOM_PARAMS } from '../../lib/shading/post/passes/bloom/params';
import { DEPTH_OF_FIELD_EDGE_PARAMS, DEPTH_OF_FIELD_PARAMS } from '../../lib/shading/post/passes/depthOfField/params';
import { passChainParam, type PassModuleName } from '../../lib/shading/post/passes/modules';
import { SSAO_PARAMS } from '../../lib/shading/post/passes/ssao/params';
import { defineTuning } from '../../lib/tuning';
import saved from './tuning.json';

/** 공용 모듈의 기본값 가운데 이 씬에서 다르게 시작하는 것 */
const BLOOM = { ...BLOOM_PARAMS, intensity: { ...BLOOM_PARAMS.intensity, default: 0.45 }, threshold: { ...BLOOM_PARAMS.threshold, default: 0.9 } };
const DEPTH_OF_FIELD = { ...DEPTH_OF_FIELD_PARAMS, aperture: { ...DEPTH_OF_FIELD_PARAMS.aperture, default: 1.4 }, maxRadius: { ...DEPTH_OF_FIELD_PARAMS.maxRadius, default: 0.016 } };

export const CLAY_SET_PASS_OPTIONS: readonly PassModuleName[] = ['ssao', 'depthOfField', 'bloom'];

/** 점토 촬영장의 튜닝 값 (docs/content/claySet.md). GPU와 DOM에 의존하지 않는다 */
export const CLAY_SET_TUNING = defineTuning(
  'clay-set',
  'src/content/clay-set/tuning.json',
  {
    lamp: {
      label: '작업등',
      files: ['lamp.ts', 'graphics/gpu/claySetGpuScene.ts'],
      params: {
        strength: { type: 'number', default: 9.5, min: 0, max: 60, step: 0.5, label: '세기' },
        warm: { type: 'color', default: [1, 0.78, 0.54], space: 'linear', label: '노란 전구' },
        white: { type: 'color', default: [1, 0.93, 0.84], space: 'linear', label: '흰 전구' },
        blue: { type: 'color', default: [0.46, 0.66, 1], space: 'linear', label: '푸른 전구' },
        shadowBias: { type: 'number', default: 0.012, min: 0, max: 0.1, step: 0.001, label: '그림자 밀어 읽기', help: '법선 쪽으로 밀어 읽는 거리. 크면 가는 그림자가 사라진다' },
      },
    },
    room: {
      label: '둘레 빛과 배경',
      params: {
        rimDirection: { type: 'vec3', default: [0.75, 0.5, -0.6], min: -1, max: 1, label: '뒷빛 방향' },
        rimColor: { type: 'color', default: [0.4, 0.55, 0.95], space: 'linear', label: '뒷빛 색' },
        rimStrength: { type: 'number', default: 0.35, min: 0, max: 4, step: 0.05, label: '뒷빛 세기' },
        sky: { type: 'color', default: [0.3, 0.34, 0.46], space: 'linear', label: '위에서 오는 둘레 빛' },
        ground: { type: 'color', default: [0.26, 0.17, 0.11], space: 'linear', label: '책상에서 되비친 빛' },
        ambient: { type: 'number', default: 0.3, min: 0, max: 3, step: 0.02, label: '둘레 빛 세기' },
        background: { type: 'color', default: [0.055, 0.05, 0.06], space: 'srgb', label: '배경 색' },
      },
    },
    clay: {
      label: '점토',
      files: ['../../lib/clay/clayMaterial.ts'],
      params: { prints: { type: 'number', default: 1, min: 0, max: 4, step: 0.05, label: '손자국 깊이' } },
    },
    camera: {
      label: '구도',
      params: { fovDegrees: { type: 'number', default: 26, min: 8, max: 60, step: 0.5, label: '세로 시야각(도)' } },
    },
    motion: {
      label: '스톱모션',
      files: ['../../lib/clay/youthActs.ts'],
      params: { framesPerSecond: { type: 'number', default: 12, min: 4, max: 24, step: 1, label: '1초에 찍는 장수' } },
    },
    post: { label: '후처리 순서 (스크린 패스)', params: { chain: passChainParam(CLAY_SET_PASS_OPTIONS, ['ssao', 'depthOfField', 'bloom']) } },
    ssao: { label: '둘레 빛 가림 (스크린 패스)', files: ['../../lib/shading/post/gpu/ssao.ts'], params: SSAO_PARAMS },
    depthOfField: {
      label: '피사계 심도 (스크린 패스)',
      files: ['../../lib/shading/post/gpu/depthOfFieldSoft.ts'],
      params: {
        ...DEPTH_OF_FIELD,
        ...DEPTH_OF_FIELD_EDGE_PARAMS,
        range: { type: 'number', default: 1.7, min: 0, max: 6, step: 0.05, label: '선명한 깊이', help: '청년 앞뒤로 이만큼은 흐리지 않는다', group: '흐림' },
      },
    },
    bloom: { label: '블룸 (스크린 패스)', files: ['../../lib/shading/post/gpu/bloom.ts'], params: BLOOM },
  },
  saved,
  {
    // 핵심 룩 (배포 사이트 룩 패널, docs/tools/lookPanel.md): 작업등과 방의 어둠
    look: [
      { ref: 'lamp.strength', group: '빛', label: '작업등 세기' },
      { ref: 'lamp.warm', group: '빛', label: '노란 전구 색' },
      { ref: 'room.rimStrength', group: '빛', label: '뒷빛 세기' },
      { ref: 'room.rimColor', group: '빛', label: '뒷빛 색' },
      { ref: 'room.ambient', group: '둘레 빛', label: '둘레 빛 세기' },
      { ref: 'room.sky', group: '둘레 빛', label: '둘레 빛 색' },
      { ref: 'room.background', group: '색', label: '배경 색' },
      { ref: 'ssao.intensity', group: '그림자', label: '구석 그늘 (SSAO)' },
      { ref: 'depthOfField.aperture', group: '후처리', label: '배경 흐림' },
      { ref: 'bloom.intensity', group: '후처리', label: '블룸 세기' },
    ],
  },
);

export const TUNED = CLAY_SET_TUNING.values;
