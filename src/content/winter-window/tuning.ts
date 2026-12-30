import { defineTuning } from '../../lib/tuning';
import saved from './tuning.json';

/** 겨울 유리 방 씬의 튜닝 값 (docs/content/winterWindow.md). GPU와 DOM에 의존하지 않는다 */
export const WINTER_TUNING = defineTuning(
  'winter-window',
  'src/content/winter-window/tuning.json',
  {
    environment: {
      label: '카메라',
      params: {
        fovDegrees: { type: 'number', default: 62, min: 30, max: 100, step: 1, label: '세로 시야각(도)' },
      },
    },
    snow: {
      label: '눈',
      files: ['./graphics/gpu/winterGpuScene.ts', './graphics/gpu/streetMaterial.ts'],
      params: {
        count: { type: 'int', default: 5000, min: 200, max: 20000, label: '가까운 눈송이 수', help: '유리 바깥 가까이 떨어지는 입체 눈송이. 멀리의 눈은 셰이더가 그린다' },
        fallSpeed: { type: 'number', default: 0.9, min: 0.2, max: 4, step: 0.05, label: '떨어지는 빠르기(m/s)' },
        drift: { type: 'number', default: 0.18, min: -1, max: 1, step: 0.01, label: '바람에 쏠리는 정도' },
        size: { type: 'number', default: 0.022, min: 0.006, max: 0.08, step: 0.001, label: '눈송이 크기(m)' },
        brightness: { type: 'number', default: 2.2, min: 0, max: 8, step: 0.05, label: '눈송이 밝기' },
        color: { type: 'color', default: [0.8, 0.88, 1], space: 'linear', label: '눈송이 색' },
        far: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: '먼 눈의 양' },
      },
    },
    street: {
      label: '바깥 거리',
      files: ['./graphics/gpu/streetMaterial.ts'],
      params: {
        brightness: { type: 'number', default: 1, min: 0.2, max: 3, step: 0.01, label: '거리 밝기' },
        neon: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: '네온 간판 세기' },
        windows: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: '건물 창 불빛' },
        bokeh: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: '번진 불빛 세기', help: '눈에 번져 보이는 먼 거리 불빛' },
        wet: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '젖은 길 반사' },
        skyTop: { type: 'color', default: [0.004, 0.014, 0.1], space: 'linear', label: '하늘 위쪽 색' },
        skyHorizon: { type: 'color', default: [0.04, 0.08, 0.22], space: 'linear', label: '하늘 아래쪽 색' },
      },
    },
    room: {
      label: '방 안의 빛',
      files: ['./graphics/gpu/winterGpuScene.ts'],
      params: {
        laptop: { type: 'number', default: 1, min: 0, max: 4, step: 0.01, label: '노트북 화면 빛' },
        spill: { type: 'number', default: 3, min: 0, max: 4, step: 0.01, label: '거리 불빛이 스미는 정도' },
        ambient: { type: 'number', default: 3, min: 0, max: 4, step: 0.01, label: '방의 푸른 어스름' },
      },
    },
  },
  saved,
  {
    look: [
      { ref: 'street.skyTop', group: '색', label: '하늘 위쪽 색' },
      { ref: 'street.skyHorizon', group: '색', label: '하늘 아래쪽 색' },
      { ref: 'snow.color', group: '색', label: '눈송이 색' },
      { ref: 'street.neon', group: '빛', label: '네온 간판 세기' },
      { ref: 'room.laptop', group: '빛', label: '노트북 화면 빛' },
    ],
  },
);

export const TUNED = WINTER_TUNING.values;
