import { defineTuning } from '../../lib/tuning';
import saved from './tuning.json';

/** 열대 해변 씬의 튜닝 값 (docs/content/tropicalShore.md). GPU와 DOM에 의존하지 않는다 */
export const SHORE_TUNING = defineTuning(
  'tropical-shore',
  'src/content/tropical-shore/tuning.json',
  {
    environment: {
      label: '카메라',
      params: {
        fovDegrees: { type: 'number', default: 55, min: 30, max: 100, step: 1, label: '세로 시야각(도)' },
      },
    },
    sea: {
      label: '바다와 파도',
      files: ['./graphics/gpu/shoreMaterial.ts', './graphics/gpu/shoreGpuScene.ts'],
      params: {
        deep: { type: 'color', default: [0.11, 0.24, 0.38], space: 'srgb', label: '깊은 물 색' },
        shallow: { type: 'color', default: [0.3, 0.5, 0.6], space: 'srgb', label: '얕은 물 색' },
        foam: { type: 'color', default: [0.93, 0.88, 0.76], space: 'srgb', label: '거품 색' },
        waveSpeed: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: '파도 빠르기' },
        waveSize: { type: 'number', default: 13, min: 4, max: 20, step: 0.1, label: '파도 간격(m)' },
        foamAmount: { type: 'number', default: 1, min: 0, max: 1.5, step: 0.02, label: '거품의 양' },
      },
    },
    land: {
      label: '모래와 숲',
      files: ['./graphics/gpu/shoreMaterial.ts', './graphics/gpu/shoreGpuScene.ts'],
      params: {
        sand: { type: 'color', default: [0.94, 0.88, 0.72], space: 'srgb', label: '마른 모래 색' },
        wetSand: { type: 'color', default: [0.8, 0.6, 0.36], space: 'srgb', label: '젖은 모래 색' },
        forest: { type: 'color', default: [0.035, 0.06, 0.035], space: 'srgb', label: '숲 색' },
        frond: { type: 'color', default: [0.09, 0.15, 0.07], space: 'srgb', label: '야자잎 색' },
        gold: { type: 'color', default: [0.78, 0.62, 0.28], space: 'srgb', label: '잎 끝 금빛' },
        hill: { type: 'number', default: 1, min: 0.3, max: 2, step: 0.05, label: '숲 언덕 높이 배율' },
        canvas: { type: 'number', default: 1, min: 0, max: 2, step: 0.05, label: '캔버스 결 세기' },
      },
    },
    walker: {
      label: '걷는 사람',
      files: ['./graphics/gpu/shoreGpuScene.ts'],
      params: {
        size: { type: 'number', default: 1.7, min: 0.5, max: 6, step: 0.1, label: '크기 배율', help: '높은 데서 내려다보므로 키운다' },
        shirt: { type: 'color', default: [0.08, 0.14, 0.38], space: 'srgb', label: '윗옷 색' },
        trousers: { type: 'color', default: [0.5, 0.42, 0.3], space: 'srgb', label: '바지 색' },
      },
    },
    sound: {
      label: '소리',
      files: ['sound/shoreSound.ts'],
      params: {
        master: { type: 'number', default: 0.45, min: 0, max: 2, step: 0.01, label: '전체 크기' },
        waves: { type: 'number', default: 0.5, min: 0, max: 2, step: 0.01, label: '파도' },
        wind: { type: 'number', default: 0.35, min: 0, max: 2, step: 0.01, label: '바람' },
        leaves: { type: 'number', default: 0.12, min: 0, max: 2, step: 0.01, label: '나무·잎 스치는 소리' },
      },
    },
  },
  saved,
  {
    look: [
      { ref: 'sea.deep', group: '색', label: '깊은 물 색' },
      { ref: 'land.sand', group: '색', label: '마른 모래 색' },
      { ref: 'land.forest', group: '색', label: '숲 색' },
      { ref: 'sea.foamAmount', group: '빛', label: '거품의 양' },
    ],
  },
);

export const TUNED = SHORE_TUNING.values;
