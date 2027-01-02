import { defineTuning } from '../../lib/tuning';
import saved from './tuning.json';

/**
 * 소시지 방의 튜닝 값 (docs/content/sausage.md). 값은 `tuning.json`에 두고, 이 파일은 종류·범위·기본값을 둔다.
 * 몸짓의 각과 박자는 놀이라 `actor.ts`에 둔다. GPU와 DOM에 의존하지 않는다.
 */
export const SAUSAGE_TUNING = defineTuning(
  'sausage',
  'src/content/sausage/tuning.json',
  {
    look: {
      label: '캐릭터',
      params: {
        body: { type: 'color', default: [0.961, 0.635, 0.62], space: 'srgb', label: '몸' },
        shade: { type: 'color', default: [0.871, 0.522, 0.514], space: 'srgb', label: '몸의 그늘' },
        highlight: { type: 'color', default: [0.984, 0.788, 0.773], space: 'srgb', label: '하이라이트' },
        highlightSize: { type: 'number', default: 0.011, min: 0, max: 0.06, step: 0.001, label: '하이라이트 크기' },
        shadeEdge: { type: 'number', default: 0.1, min: -1, max: 1, step: 0.01, label: '그늘이 시작하는 N·L' },
        peel: { type: 'color', default: [0.914, 0.263, 0.259], space: 'srgb', label: '껍질 띠' },
        clip: { type: 'color', default: [0.886, 0.847, 0.847], space: 'srgb', label: '꼭지 고리' },
        knotInside: { type: 'color', default: [0.816, 0.478, 0.478], space: 'srgb', label: '꼭지 안쪽' },
        blush: { type: 'color', default: [0.929, 0.49, 0.494], space: 'srgb', label: '볼터치' },
        eye: { type: 'color', default: [0.271, 0.102, 0.11], space: 'srgb', label: '눈' },
        mouth: { type: 'color', default: [0.659, 0.267, 0.275], space: 'srgb', label: '입 안' },
        tongue: { type: 'color', default: [0.922, 0.467, 0.467], space: 'srgb', label: '혀' },
        fang: { type: 'color', default: [1, 0.98, 0.98], space: 'srgb', label: '송곳니' },
        ink: { type: 'color', default: [0.322, 0.125, 0.118], space: 'srgb', label: '선' },
        inkWidth: { type: 'number', default: 0.0078, min: 0, max: 0.03, step: 0.0002, label: '외곽선 굵기(m)' },
      },
    },
    chair: {
      label: '의자',
      params: {
        white: { type: 'color', default: [0.941, 0.941, 0.941], space: 'srgb', label: '흰 가죽' },
        black: { type: 'color', default: [0.243, 0.243, 0.251], space: 'srgb', label: '검은 가죽' },
        plastic: { type: 'color', default: [0.3, 0.3, 0.314], space: 'srgb', label: '받침과 팔걸이' },
        steel: { type: 'color', default: [0.769, 0.769, 0.776], space: 'srgb', label: '쇠' },
        stitch: { type: 'color', default: [0.467, 0.467, 0.486], space: 'srgb', label: '박음질' },
        ink: { type: 'color', default: [0.075, 0.075, 0.078], space: 'srgb', label: '선' },
      },
    },
    stage: {
      label: '접시',
      params: {
        plate: { type: 'color', default: [0.99, 0.97, 0.93], space: 'srgb', label: '접시' },
        rim: { type: 'color', default: [0.36, 0.6, 0.68], space: 'srgb', label: '접시 테' },
        plateShadow: { type: 'color', default: [0.89, 0.85, 0.78], space: 'srgb', label: '접시 위 그림자' },
        tableShadow: { type: 'color', default: [0.9, 0.69, 0.34], space: 'srgb', label: '식탁 그림자' },
      },
    },
    game: {
      label: '게임',
      params: {
        gun: { type: 'color', default: [0.2, 0.6, 0.66], space: 'srgb', label: '총' },
        gunDark: { type: 'color', default: [0.15, 0.24, 0.3], space: 'srgb', label: '총의 어두운 부품' },
        gunLight: { type: 'color', default: [0.97, 0.95, 0.9], space: 'srgb', label: '총의 밝은 부품' },
        sauce: { type: 'color', default: [0.9, 0.16, 0.13], space: 'srgb', label: '케첩 (총알, 통)' },
        flare: { type: 'color', default: [1, 0.84, 0.3], space: 'srgb', label: '총구 불꽃' },
        pea: { type: 'color', default: [0.52, 0.78, 0.3], space: 'srgb', label: '완두콩' },
        fork: { type: 'color', default: [0.74, 0.79, 0.84], space: 'srgb', label: '포크' },
        tomato: { type: 'color', default: [0.95, 0.33, 0.22], space: 'srgb', label: '토마토' },
        leaf: { type: 'color', default: [0.29, 0.58, 0.25], space: 'srgb', label: '토마토 꼭지' },
        foeEye: { type: 'color', default: [0.16, 0.1, 0.1], space: 'srgb', label: '적의 눈' },
        drop: { type: 'color', default: [1, 0.76, 0.12], space: 'srgb', label: '경험치 (머스터드)' },
        heart: { type: 'color', default: [0.93, 0.22, 0.3], space: 'srgb', label: '체력' },
        empty: { type: 'color', default: [0.83, 0.78, 0.71], space: 'srgb', label: '빈 눈금' },
        pattern: { type: 'color', default: [0.72, 0.83, 0.84], space: 'srgb', label: '접시 무늬' },
        cameraPitch: { type: 'number', default: 58, min: 35, max: 80, step: 1, label: '내려다보는 각(도)' },
        cameraDistance: { type: 'number', default: 20, min: 8, max: 26, step: 0.5, label: '카메라 거리(m)' },
        ink: { type: 'number', default: 1.6, min: 0, max: 5, step: 0.1, label: '가장 가는 외곽선(픽셀)' },
      },
    },
    environment: {
      label: '배경과 카메라',
      params: {
        background: { type: 'color', default: [0.98, 0.8, 0.45], space: 'srgb', label: '배경' },
        lightDirection: { type: 'vec3', default: [-0.42, 0.55, 0.72], min: -1, max: 1, label: '빛 방향 (카메라를 따라 돈다)' },
        fovDegrees: { type: 'number', default: 30, min: 15, max: 70, step: 1, label: '세로 시야각(도)' },
      },
    },
  },
  saved,
  {
    // 핵심 룩 (배포 사이트 룩 패널, docs/tools/lookPanel.md): 소시지 툰 색과 그늘
    look: [
      { ref: 'environment.lightDirection', group: '빛', label: '빛 방향' },
      { ref: 'look.highlight', group: '빛', label: '하이라이트' },
      { ref: 'environment.background', group: '색', label: '배경' },
      { ref: 'look.body', group: '색', label: '몸 색' },
      { ref: 'look.ink', group: '색', label: '선 색' },
      { ref: 'look.shade', group: '그림자', label: '몸 그늘' },
      { ref: 'look.shadeEdge', group: '그림자', label: '그늘 시작' },
      { ref: 'stage.tableShadow', group: '그림자', label: '식탁 그림자' },
    ],
  },
);

export const TUNED = SAUSAGE_TUNING.values;
