import { defineTuning } from '../../lib/tuning';
import { BLOOM_PARAMS } from '../../lib/shading/post/passes/bloom/params';
import { FILM_LOOK_PARAMS } from '../../lib/shading/post/passes/filmLook/params';
import { passChainParam, type PassModuleName } from '../../lib/shading/post/passes/modules';
import saved from './tuning.json';

export const FACE_PASS_OPTIONS: readonly PassModuleName[] = ['bloom', 'filmLook'];

/** 얼굴의 튜닝 값 (docs/content/face.md). GPU와 DOM에 의존하지 않는다. */
export const FACE_TUNING = defineTuning(
  'face',
  'src/content/face/tuning.json',
  {
    environment: {
      label: '환경',
      params: {
        lightYaw: { type: 'number', default: 38, min: -110, max: 110, step: 1, label: '빛 좌우 (도)', help: '처음 자리. 배경을 끌면 여기서 옮겨 간다', group: '빛' },
        lightPitch: { type: 'number', default: 32, min: -40, max: 80, step: 1, label: '빛 높이 (도)', group: '빛' },
        lightColor: { type: 'color', default: [2.3, 2.25, 2.2], space: 'linear', label: '빛 색', group: '빛' },
        background: { type: 'color', default: [0.2, 0.205, 0.215], space: 'srgb', label: '배경 색', group: '배경' },
        backdropGlow: { type: 'number', default: 0.9, min: 0, max: 3, step: 0.01, label: '배경 밝은 자리', help: '머리 뒤 배경지가 밝아지는 몫', group: '배경' },
        fovDegrees: { type: 'number', default: 20, min: 8, max: 40, step: 0.5, label: '세로 시야각(도)', group: '카메라' },
      },
    },
    skin: {
      label: '피부',
      files: ['graphics/gpu/faceTypes.ts'],
      shared: ['environment.lightColor'],
      params: {
        scatter: { type: 'color', default: [0.34, 0.15, 0.08], space: 'linear', label: '살 속 번짐', help: '빛이 그늘로 넘어 들어가는 폭 (빨강이 가장 멀리)', group: '살빛' },
        ambientSky: { type: 'color', default: [0.42, 0.45, 0.5], space: 'linear', label: '둘레 빛 (위)', group: '살빛' },
        ambientGround: { type: 'color', default: [0.16, 0.13, 0.12], space: 'linear', label: '둘레 빛 (아래)', group: '살빛' },
        rim: { type: 'number', default: 0.55, min: 0, max: 3, step: 0.01, label: '뒷빛', group: '살빛' },
        shadowSoft: { type: 'number', default: 0.07, min: 0, max: 0.3, step: 0.005, label: '그림자 번짐', help: '조명이 넓을수록 크다', group: '살빛' },
        roughness: { type: 'number', default: 0.42, min: 0.1, max: 1, step: 0.01, label: '거칠기', group: '윤기' },
        specular: { type: 'number', default: 1, min: 0, max: 4, step: 0.01, label: '윤기 세기', group: '윤기' },
        detail: { type: 'number', default: 0.9, min: 0, max: 6, step: 0.05, label: '주름 깊이', help: '사진에서 잰 잔굴곡', group: '결' },
        poreScale: { type: 'number', default: 330, min: 50, max: 900, step: 1, label: '모공 촘촘함', group: '결' },
        poreDepth: { type: 'number', default: 0.0016, min: 0, max: 0.01, step: 0.0001, label: '모공 깊이', group: '결' },
      },
    },
    eyes: {
      label: '눈',
      files: ['graphics/gpu/faceTypes.ts'],
      params: {
        irisInner: { type: 'color', default: [0.1, 0.092, 0.062], space: 'linear', label: '홍채 안쪽', group: '홍채' },
        irisOuter: { type: 'color', default: [0.02, 0.022, 0.02], space: 'linear', label: '홍채 둘레', group: '홍채' },
        pupil: { type: 'number', default: 0.34, min: 0.1, max: 0.8, step: 0.01, label: '동공 크기', group: '홍채' },
        sclera: { type: 'color', default: [0.5, 0.44, 0.4], space: 'linear', label: '흰자위', group: '흰자위' },
        glint: { type: 'number', default: 2.2, min: 0, max: 10, step: 0.1, label: '눈빛', help: '눈에 비친 조명', group: '흰자위' },
      },
    },
    motion: {
      label: '움직임',
      files: ['motion.ts'],
      params: {
        headYaw: { type: 'number', default: 0.3, min: 0, max: 0.6, step: 0.01, label: '고개 좌우 끝', help: '정면 사진 한 장이라 크게 돌리면 볼 옆이 늘어나 보인다', group: '고개' },
        headPitch: { type: 'number', default: 0.13, min: 0, max: 0.4, step: 0.01, label: '고개 위아래 끝', group: '고개' },
        headSpeed: { type: 'number', default: 5, min: 1, max: 15, step: 0.1, label: '고개 빠르기', group: '고개' },
        gazeRange: { type: 'number', default: 0.62, min: 0, max: 1.2, step: 0.01, label: '시선 범위', group: '눈' },
        blinkEvery: { type: 'number', default: 4, min: 0.5, max: 12, step: 0.1, label: '깜빡임 사이 (초)', group: '눈' },
        pullRadius: { type: 'number', default: 0.2, min: 0.05, max: 0.6, step: 0.01, label: '잡히는 살 넓이', group: '살' },
        pullLimit: { type: 'number', default: 0.36, min: 0.05, max: 1, step: 0.01, label: '늘어나는 끝', group: '살' },
        pullStiffness: { type: 'number', default: 420, min: 50, max: 1500, step: 10, label: '살 탄력', group: '살' },
        pullDamping: { type: 'number', default: 7, min: 1, max: 40, step: 0.5, label: '출렁임 잦아들기', group: '살' },
      },
    },
    post: { label: '후처리 순서 (스크린 패스)', params: { chain: passChainParam(FACE_PASS_OPTIONS, ['filmLook']) } },
    bloom: { label: '블룸 (스크린 패스)', files: ['../../lib/shading/post/gpu/bloom.ts'], params: BLOOM_PARAMS },
    filmLook: { label: '필름 룩 (스크린 패스)', files: ['../../lib/shading/post/gpu/filmLook.ts'], params: FILM_LOOK_PARAMS },
  },
  saved,
  {
    look: [
      { ref: 'environment.lightColor', group: '빛', label: '빛 색' },
      { ref: 'environment.background', group: '색', label: '배경 색' },
      { ref: 'skin.scatter', group: '색', label: '살 속 번짐' },
      { ref: 'skin.specular', group: '빛', label: '윤기' },
      { ref: 'skin.detail', group: '색', label: '주름 깊이' },
      { ref: 'eyes.irisInner', group: '색', label: '눈동자 색' },
    ],
  },
);

export const TUNED = FACE_TUNING.values;
