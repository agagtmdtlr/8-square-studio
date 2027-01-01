import { defineTuning } from '../../lib/tuning';
import saved from './tuning.json';

const SEA = './graphics/gpu/seaMaterial.ts';
const SIM = './graphics/gpu/waterSim.wgsl.ts';

/** 네모난 바다의 튜닝 값 (docs/content/squareSea.md). GPU와 DOM에 의존하지 않는다 */
export const SEA_TUNING = defineTuning(
  'square-sea',
  'src/content/square-sea/tuning.json',
  {
    environment: {
      label: '빛과 배경',
      files: [SEA],
      params: {
        fovDegrees: { type: 'number', default: 32, min: 15, max: 80, step: 1, label: '세로 시야각(도)' },
        sunDirection: { type: 'vec3', default: [-0.45, 0.85, 0.3], min: -1, max: 1, label: '해 방향' },
        sunColor: { type: 'color', default: [1.5, 1.35, 1.15], space: 'linear', label: '해 색' },
        skyHigh: { type: 'color', default: [0.16, 0.3, 0.62], space: 'linear', label: '배경 위쪽 색' },
        skyLow: { type: 'color', default: [0.86, 0.42, 0.28], space: 'linear', label: '배경 아래쪽 색' },
        softbox: { type: 'number', default: 3.2, min: 0, max: 12, step: 0.1, label: '물에 비치는 조명', help: '머리 위 네모난 조명이 물결에 비치는 밝기' },
      },
    },
    water: {
      label: '물빛',
      files: [SEA],
      params: {
        absorption: { type: 'color', default: [1, 0.2, 0.13], space: 'linear', label: '물이 삼키는 색', help: '붉은빛을 많이 삼킬수록 푸르다' },
        depthTint: { type: 'number', default: 2.6, min: 0, max: 6, step: 0.05, label: '물빛 짙기', help: '1m를 지날 때 빛을 삼키는 세기' },
        scatter: { type: 'color', default: [0.0, 0.16, 0.26], space: 'linear', label: '물속에서 번지는 색' },
        cloudiness: { type: 'number', default: 0.9, min: 0, max: 3, step: 0.01, label: '탁한 정도' },
        refraction: { type: 'number', default: 1.333, min: 1.01, max: 1.8, step: 0.001, label: '굴절률' },
        caustics: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: '바닥 빛무늬 세기' },
      },
    },
    tank: {
      label: '수조',
      files: [SEA],
      params: {
        tile: { type: 'color', default: [0.8, 0.88, 0.86], space: 'linear', label: '타일 색' },
        grout: { type: 'color', default: [0.36, 0.55, 0.58], space: 'linear', label: '줄눈 색' },
        edge: { type: 'number', default: 0.5, min: 0, max: 2, step: 0.01, label: '유리 모서리 밝기' },
      },
    },
    duck: {
      label: '고무 오리',
      files: [SEA],
      params: {
        color: { type: 'color', default: [1, 0.5, 0.012], space: 'linear', label: '몸 색' },
        beak: { type: 'color', default: [0.95, 0.2, 0.02], space: 'linear', label: '부리 색' },
        gloss: { type: 'number', default: 0.6, min: 0, max: 1.5, step: 0.01, label: '반들거림' },
        weight: { type: 'number', default: 0.3, min: 0.1, max: 0.95, step: 0.01, label: '무게', help: '같은 부피의 물에 견준 무게. 크면 깊이 잠긴다' },
      },
    },
    motion: {
      label: '출렁임',
      files: [SIM],
      params: {
        gravity: { type: 'number', default: 6.3, min: 1, max: 12, step: 0.1, label: '중력(m/s²)', help: '작을수록 물이 크고 느리게 보인다' },
        rockDegrees: { type: 'number', default: 1.2, min: 0, max: 12, step: 0.1, label: '저절로 기우는 각(도)' },
        rockSeconds: { type: 'number', default: 3.3, min: 1, max: 12, step: 0.05, label: '기우는 주기(초)', help: '물이 혼자 왔다 갔다 하는 주기와 맞으면 크게 출렁인다' },
        stiffness: { type: 'number', default: 8, min: 1, max: 14, step: 0.1, label: '눌리지 않는 정도' },
        viscosity: { type: 'number', default: 0.1, min: 0, max: 1, step: 0.01, label: '끈끈함' },
        smoothing: { type: 'number', default: 1.7, min: 0.6, max: 2.2, step: 0.05, label: '수면 매끈함', help: '크면 잔물결이 뭉개지고 작은 물방울이 사라진다' },
        stirRadius: { type: 'number', default: 0.16, min: 0.05, max: 0.5, step: 0.01, label: '젓는 막대 굵기(m)' },
      },
    },
  },
  saved,
  {
    look: [
      { ref: 'environment.sunDirection', group: '빛', label: '해 방향' },
      { ref: 'environment.sunColor', group: '빛', label: '해 색' },
      { ref: 'environment.softbox', group: '빛', label: '물에 비치는 조명' },
      { ref: 'water.caustics', group: '빛', label: '바닥 빛무늬' },
      { ref: 'environment.skyHigh', group: '색', label: '배경 위쪽' },
      { ref: 'environment.skyLow', group: '색', label: '배경 아래쪽' },
      { ref: 'water.absorption', group: '색', label: '물이 삼키는 색' },
      { ref: 'water.depthTint', group: '색', label: '물빛 짙기' },
      { ref: 'water.scatter', group: '색', label: '물속 색' },
      { ref: 'duck.color', group: '색', label: '오리 색' },
    ],
  },
);

export const TUNED = SEA_TUNING.values;
