import { defineTuning } from '../../lib/tuning';
import saved from './tuning.json';

/** 빗방울 못 씬의 튜닝 값 (docs/content/ripplePond.md). GPU와 DOM에 의존하지 않는다 */
export const POND_TUNING = defineTuning(
  'ripple-pond',
  'src/content/ripple-pond/tuning.json',
  {
    environment: {
      label: '카메라',
      params: {
        fovDegrees: { type: 'number', default: 60, min: 30, max: 100, step: 1, label: '세로 시야각(도)' },
      },
    },
    rain: {
      label: '빗방울과 물결',
      files: ['./graphics/gpu/pondMaterial.ts'],
      params: {
        activity: { type: 'number', default: 0.95, min: 0, max: 1, step: 0.01, label: '비의 양', help: '칸마다 한 사이클에 방울이 떨어질 확률. 0이면 잔잔한 물' },
        strength: { type: 'number', default: 1, min: 0, max: 4, step: 0.05, label: '물결의 기울기', help: '크면 비침과 밑바닥이 더 많이 일그러진다' },
      },
    },
    water: {
      label: '물과 바닥',
      files: ['./graphics/gpu/pondMaterial.ts'],
      params: {
        depth: { type: 'number', default: 0.35, min: 0.05, max: 2, step: 0.01, label: '물 깊이', help: '밑바닥이 얼마나 아래로 보이는가' },
        tileSize: { type: 'number', default: 0.55, min: 0.2, max: 2, step: 0.01, label: '타일 크기' },
        brightness: { type: 'number', default: 0.7, min: 0.2, max: 2.5, step: 0.01, label: '바닥 밝기' },
        reflection: { type: 'number', default: 1, min: 0, max: 1.5, step: 0.01, label: '비침의 세기' },
        moss: { type: 'color', default: [0.07, 0.42, 0.05], space: 'linear', label: '이끼 색' },
      },
    },
    scenery: {
      label: '물에 비치는 배경',
      files: ['./graphics/gpu/pondMaterial.ts'],
      params: {
        sky: { type: 'number', default: 1, min: 0.2, max: 2, step: 0.01, label: '벽과 하늘 밝기' },
        treeX: { type: 'number', default: 1.2, min: -4, max: 4, step: 0.05, label: '나무 가로 자리' },
        leaf: { type: 'color', default: [0.03, 0.2, 0.03], space: 'linear', label: '나뭇잎 색' },
      },
    },
  },
  saved,
  {
    look: [
      { ref: 'water.moss', group: '색', label: '이끼 색' },
      { ref: 'scenery.leaf', group: '색', label: '나뭇잎 색' },
      { ref: 'rain.activity', group: '빛', label: '비의 양' },
      { ref: 'water.reflection', group: '빛', label: '비침의 세기' },
    ],
  },
);

export const TUNED = POND_TUNING.values;
