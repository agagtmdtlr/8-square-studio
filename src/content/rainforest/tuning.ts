import { defineTuning } from '../../lib/tuning';
import saved from './tuning.json';

/** 우림 씬의 튜닝 값 (docs/content/rainforest.md). GPU와 DOM에 의존하지 않는다 */
export const FOREST_TUNING = defineTuning(
  'rainforest',
  'src/content/rainforest/tuning.json',
  {
    environment: {
      label: '카메라',
      params: {
        fovDegrees: { type: 'number', default: 62, min: 30, max: 100, step: 1, label: '세로 시야각(도)' },
      },
    },
    forest: {
      label: '우림과 사람',
      files: ['./graphics/gpu/forestMaterial.ts', './graphics/gpu/forestGpuScene.ts'],
      params: {
        tall: { type: 'number', default: 1, min: 0.5, max: 1.4, step: 0.01, label: '숲 키', help: '줄기와 숲 덩어리 높이 배율. 작을수록 사람과의 대비가 줄어든다' },
        haze: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: '먼 안개 숲' },
        wind: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: '바람', help: '잎과 야자 잎이 흔들리는 세기' },
        vines: { type: 'number', default: 1, min: 0, max: 1.5, step: 0.01, label: '덩굴 커튼 양' },
        leaf: { type: 'color', default: [1, 1, 1], space: 'linear', label: '잎 색 곱', help: '흰색이면 그린 그대로, 다른 색을 곱해 숲의 분위기를 바꾼다' },
        person: { type: 'color', default: [0.04, 0.06, 0.07], space: 'srgb', label: '사람 색' },
      },
    },
    water: {
      label: '물',
      files: ['./graphics/gpu/forestMaterial.ts'],
      params: {
        reflection: { type: 'number', default: 1, min: 0, max: 1.3, step: 0.01, label: '비침의 세기' },
        ripple: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: '앞쪽 잔물결', help: '맨 앞에만 이는 물결의 기울기. 클수록 비침이 많이 늘어진다' },
      },
    },
  },
  saved,
  {
    look: [
      { ref: 'forest.leaf', group: '색', label: '잎 색 곱' },
      { ref: 'forest.haze', group: '빛', label: '먼 안개 숲' },
      { ref: 'water.reflection', group: '빛', label: '비침의 세기' },
    ],
  },
);

export const TUNED = FOREST_TUNING.values;
