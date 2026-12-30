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
      label: '빗줄기와 물결',
      files: ['./graphics/gpu/pondMaterial.ts', './graphics/gpu/pondGpuScene.ts'],
      params: {
        count: { type: 'int', default: 22, min: 4, max: 96, label: '빗줄기 파티클 수', help: '많을수록 물결이 자주 생긴다 (물결이 남는 시간은 약 1.8초)' },
        fallSpeed: { type: 'number', default: 8, min: 2, max: 20, step: 0.1, label: '떨어지는 빠르기(m/s)' },
        streakColor: { type: 'color', default: [0.9, 0.95, 1], space: 'linear', label: '빗줄기 색' },
        streakBrightness: { type: 'number', default: 1.6, min: 0, max: 4, step: 0.05, label: '빗줄기 밝기' },
        reach: { type: 'number', default: 1.0, min: 0.3, max: 3, step: 0.05, label: '물결이 퍼지는 거리', help: '가장 큰 물방울이 퍼지는 거리(m)' },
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
      { ref: 'rain.streakBrightness', group: '빛', label: '빗줄기 밝기' },
      { ref: 'water.reflection', group: '빛', label: '비침의 세기' },
    ],
  },
);

export const TUNED = POND_TUNING.values;
