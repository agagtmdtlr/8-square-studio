import { ARMS_LOOK } from '../../lib/arms';
import { defineTuning } from '../../lib/tuning';
import saved from './tuning.json';

/** 두 손 씬의 튜닝 값 (docs/content/twoHands.md). GPU와 DOM에 의존하지 않는다 */
export const HANDS_TUNING = defineTuning(
  'two-hands',
  'src/content/two-hands/tuning.json',
  {
    camera: {
      label: '카메라',
      params: {
        fovDegrees: { type: 'number', default: 58, min: 35, max: 90, step: 1, label: '세로 시야각(도)' },
      },
    },
    arms: {
      label: '팔',
      files: ['../../lib/arms/motion.ts'],
      params: {
        side: { type: 'number', default: ARMS_LOOK.side, min: 0.05, max: 0.35, step: 0.005, label: '두 손 사이(m)', help: '가운데에서 손목까지' },
        drop: { type: 'number', default: ARMS_LOOK.drop, min: 0.05, max: 0.4, step: 0.005, label: '손 높이(m)', help: '눈에서 아래로 내린 거리' },
        ahead: { type: 'number', default: ARMS_LOOK.ahead, min: 0.25, max: 0.55, step: 0.005, label: '손까지 거리(m)' },
        reach: { type: 'number', default: ARMS_LOOK.reach, min: 0, max: 0.3, step: 0.005, label: '뻗는 거리(m)' },
        breath: { type: 'number', default: ARMS_LOOK.breath, min: 0, max: 0.02, step: 0.0005, label: '숨쉬기(m)' },
        lag: { type: 'number', default: ARMS_LOOK.lag, min: 0, max: 2, step: 0.05, label: '늦게 따라오기', help: '시점을 돌릴 때 팔이 뒤처지는 정도' },
      },
    },
    skin: {
      label: '살갗',
      files: ['../../lib/arms/skinMaterial.ts'],
      params: {
        tint: { type: 'color', default: [1, 1, 1], space: 'linear', label: '살빛에 곱하는 색' },
        relief: { type: 'number', default: 1.3, min: 0, max: 2.5, step: 0.05, label: '주름과 살결의 깊이' },
        roughness: { type: 'number', default: 1, min: 0.5, max: 1.6, step: 0.01, label: '거칠기 배율' },
        scatter: { type: 'number', default: 0.7, min: 0, max: 2, step: 0.05, label: '살에 스미는 빛' },
        through: { type: 'number', default: 0.25, min: 0, max: 1.5, step: 0.05, label: '가장자리로 비치는 빛' },
      },
    },
    button: {
      label: '빨간 버튼',
      files: ['./graphics/gpu/buttonModel.ts'],
      params: {
        color: { type: 'color', default: [0.46, 0.008, 0.007], space: 'linear', label: '머리 색' },
        glow: { type: 'number', default: 3, min: 0, max: 8, step: 0.05, label: '불 세기' },
        body: { type: 'color', default: [0.46, 0.44, 0.41], space: 'linear', label: '받침 색' },
      },
    },
    lever: {
      label: '레버',
      files: ['./lever.ts', './graphics/gpu/buttonModel.ts'],
      params: {
        grip: { type: 'color', default: [0.022, 0.022, 0.024], space: 'linear', label: '손잡이 색' },
        pull: { type: 'number', default: 0.0065, min: 0.002, max: 0.02, step: 0.0005, label: '마우스에 따라오는 정도', help: '마우스 1픽셀에 움직이는 몫' },
      },
    },
    dial: {
      label: '다이얼',
      files: ['./dial.ts', './graphics/gpu/dialModel.ts'],
      params: {
        knob: { type: 'color', default: [0.03, 0.031, 0.034], space: 'linear', label: '꼭지 색' },
      },
    },
    pull: {
      label: '당기는 레버',
      files: ['./pull.ts', './graphics/gpu/pullModel.ts'],
      params: {
        grip: { type: 'color', default: [0.62, 0.25, 0.012], space: 'linear', label: '손잡이 색' },
        pull: { type: 'number', default: 0.0045, min: 0.001, max: 0.015, step: 0.0005, label: '마우스에 따라오는 정도', help: '마우스 1픽셀에 움직이는 몫' },
      },
    },
    light: {
      label: '빛과 둘레',
      files: ['./graphics/gpu/handsGpuScene.ts'],
      params: {
        sunDirection: { type: 'vec3', default: [-0.55, 0.75, 0.15], min: -1, max: 1, step: 0.01, label: '해 방향' },
        sunColor: { type: 'color', default: [1, 0.93, 0.84], space: 'linear', label: '해 색' },
        sunStrength: { type: 'number', default: 1.7, min: 0, max: 4, step: 0.05, label: '해 세기' },
        sky: { type: 'color', default: [0.2, 0.24, 0.3], space: 'linear', label: '하늘 빛' },
        ground: { type: 'color', default: [0.13, 0.1, 0.085], space: 'linear', label: '땅에서 튀는 빛' },
        floor: { type: 'color', default: [0.43, 0.46, 0.48], space: 'srgb', label: '바닥 색' },
        pool: { type: 'number', default: 5, min: 1, max: 20, step: 0.1, label: '빛 웅덩이 반지름(m)' },
        background: { type: 'color', default: [0.2, 0.235, 0.265], space: 'srgb', label: '배경 색' },
      },
    },
  },
  saved,
  {
    look: [
      { ref: 'light.sunDirection', group: '빛', label: '해 방향' },
      { ref: 'light.sunStrength', group: '빛', label: '해 세기' },
      { ref: 'light.sunColor', group: '빛', label: '해 색' },
      { ref: 'skin.tint', group: '색', label: '살빛' },
      { ref: 'skin.relief', group: '빛', label: '주름 깊이' },
      { ref: 'button.color', group: '색', label: '버튼 색' },
      { ref: 'light.background', group: '색', label: '배경 색' },
    ],
  },
);

export const TUNED = HANDS_TUNING.values;
