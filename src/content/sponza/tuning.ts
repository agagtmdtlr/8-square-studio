import { defineTuning } from '../../lib/tuning';
import { BLOOM_PARAMS } from '../../lib/shading/post/passes/bloom/params';
import { FILM_LOOK_PARAMS } from '../../lib/shading/post/passes/filmLook/params';
import { HDR_CAMERA_PARAMS } from '../../lib/shading/post/passes/hdrCamera/params';
import { LENS_DISTORTION_PARAMS } from '../../lib/shading/post/passes/lensDistortion/params';
import { passChainParam, type PassModuleName } from '../../lib/shading/post/passes/modules';
import saved from './tuning.json';

/**
 * Sponza 체인에 넣을 수 있는 스크린 패스. 모두 튜닝 값만으로 돈다.
 * 처음 순서는 블룸 → HDR 카메라다 (2026-12-17 사용자 요청: HDR 밝기 톤 조정으로 사실적인 카메라 효과).
 * 블룸은 노출 전 밝기에서 번지게 해야 렌즈 안에서 빛이 퍼지는 것처럼 노출과 상관없이 같은 몫이 번진다.
 */
export const SPONZA_PASS_OPTIONS: readonly PassModuleName[] = ['bloom', 'hdrCamera', 'lensDistortion', 'filmLook'];

/**
 * Sponza 씬의 튜닝 값 (docs/content/sponza.md, docs/tools/editor.md). 셰이더마다 한 페이지이고, 넣은 순서가 편집기에서 넘기는 순서다.
 * 값은 `tuning.json`에 두고, 이 파일은 종류·범위·기본값을 둔다. GPU와 DOM에 의존하지 않는다.
 */
export const SPONZA_TUNING = defineTuning(
  'sponza',
  'src/content/sponza/tuning.json',
  {
    environment: {
      label: '환경',
      params: {
        startHour: { type: 'number', default: 11.43, min: 6.25, max: 17.75, step: 0.01, label: '처음 시각(시)', help: '씬을 열 때의 시각. 보는 사람이 막대로 바꾼다', group: '해' },
        sunTilt: { type: 'number', default: 11.3, min: -60, max: 60, step: 0.1, label: '한낮 해의 기울기(도)', help: '한낮의 해가 천정에서 옆 회랑 쪽으로 기운 각도', group: '해' },
        sunIntensity: { type: 'number', default: 6.5, min: 0, max: 20, step: 0.1, label: '햇빛 세기', help: '대기에 들기 전의 세기. 땅에 닿는 색과 세기, 하늘색은 대기산란이 해 높이로 정한다', group: '해' },
        haze: { type: 'number', default: 1, min: 0, max: 8, step: 0.1, label: '공기의 먼지', help: '1이 맑은 날. 클수록 하늘이 희고 해 둘레가 뿌옇다', group: '하늘' },
        ambientIntensity: { type: 'number', default: 1, min: 0, max: 5, step: 0.05, label: '하늘빛 세기', help: '하늘이 면을 비추는 세기. 1이 실제 비율', group: '하늘' },
        sunDisc: { type: 'number', default: 400, min: 0, max: 5000, step: 10, label: '해 원반 밝기 (HDR)', help: '하늘에 보이는 해의 밝기 (햇빛 색에 곱한다). 0이면 해를 그리지 않는다', group: '하늘' },
        sunDiscDegrees: { type: 'number', default: 0.6, min: 0.1, max: 3, step: 0.05, label: '해 원반 크기(도)', help: '반지름 각도. 실제 해는 0.27도', group: '하늘' },
        exposure: {
          type: 'number',
          default: 0.8,
          min: 0.1,
          max: 4,
          step: 0.01,
          label: '장면 밝기 배율',
          help: '재질과 하늘의 밝기에 곱한다. HDR 카메라가 켜져 있으면 화면 밝기는 HDR 카메라 노출이 정한다',
          group: '카메라',
        },
        adapt: { type: 'number', default: 1.9, min: 0, max: 3, step: 0.05, label: '어두운 때 카메라 열기', help: '아침·저녁과 비에 마당이 어두워진 만큼 되돌리는 몫. 0이면 한낮 노출 그대로, 1이면 마당에 닿는 빛이 한낮만큼 보인다. 1을 넘기면 회랑이 더 밝아지고 마당은 자동 노출이 도로 맞춘다', group: '카메라' },
        fovDegrees: { type: 'number', default: 65, min: 30, max: 110, step: 1, label: '세로 시야각(도)', group: '카메라' },
      },
    },
    material: {
      label: 'PBR 재질',
      files: ['../../lib/shading/wgsl/pbrMaterial.wgsl'],
      params: {
        normalScale: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: '노멀 맵 세기' },
        occlusionStrength: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: '하늘 가림 세기', help: '회랑 안·기둥 뒤처럼 하늘이 덜 보이는 곳의 둘레 빛을 줄인다' },
        occlusionBias: { type: 'number', default: 0.06, min: 0, max: 0.5, step: 0.005, label: '하늘 가림 밀기', help: '법선 쪽으로 밀어 읽는 거리(m). 작으면 얼룩, 크면 구석이 밝다' },
        shadowBias: { type: 'number', default: 0.0004, min: 0, max: 0.01, step: 0.0001, label: '그림자 깊이 치우침' },
        shadowNormalBias: { type: 'number', default: 0.03, min: 0, max: 0.3, step: 0.005, label: '그림자 법선 밀기', help: '법선 쪽으로 밀어 읽는 거리(m)' },
      },
    },
    gi: {
      label: '간접광 (GI)',
      params: {
        strength: { type: 'number', default: 1.6, min: 0, max: 4, step: 0.05, label: '튕긴 빛 세기', help: '1이 실제 세기. 0이면 끄고 고른 땅 빛을 쓴다' },
        through: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: '천을 지나는 빛', help: '아치에 걸린 천에 닿은 빛 가운데 천 색으로 물들어 회랑으로 드는 몫' },
        lift: { type: 'number', default: 2.5, min: 1, max: 5, step: 0.05, label: '되비치는 색 밝히기', help: '빛이 튕길 때만 면 색에 곱한다. 모델 그림의 돌이 실제 석회암보다 어두워서 올린다' },
      },
    },
    rain: {
      label: '비',
      files: ['graphics/gpu/rainTypes.ts'],
      params: {
        changeSeconds: { type: 'number', default: 3, min: 0.1, max: 20, step: 0.1, label: '날씨가 바뀌는 시간(초)', group: '때' },
        soakSeconds: { type: 'number', default: 9, min: 0.5, max: 60, step: 0.5, label: '젖는 시간(초)', help: '센 비일수록 이보다 빠르다', group: '때' },
        drySeconds: { type: 'number', default: 40, min: 1, max: 300, step: 1, label: '마르는 시간(초)', group: '때' },
        sunKeep: { type: 'number', default: 0, min: 0, max: 1, step: 0.01, label: '흐릴 때 남는 햇빛', group: '하늘' },
        skyZenith: { type: 'color', default: [0.5, 0.55, 0.61], space: 'srgb', label: '비구름 꼭대기 색', group: '하늘' },
        skyHorizon: { type: 'color', default: [0.66, 0.7, 0.74], space: 'srgb', label: '비구름 지평선 색', group: '하늘' },
        skyBrightness: { type: 'number', default: 1.3, min: 0.1, max: 10, step: 0.05, label: '비구름 밝기 (HDR)', group: '하늘' },
        skyColor: { type: 'color', default: [0.5, 0.56, 0.64], space: 'linear', label: '흐린 하늘 빛', group: '하늘' },
        groundColor: { type: 'color', default: [0.2, 0.2, 0.2], space: 'linear', label: '흐릴 때 되비친 빛', group: '하늘' },
        ambientIntensity: { type: 'number', default: 3.2, min: 0, max: 5, step: 0.05, label: '흐릴 때 둘레 빛 세기', group: '하늘' },
        count: { type: 'number', default: 18000, min: 0, max: 40000, step: 100, label: '빗줄기 수', help: '폭우일 때의 수. 비의 세기만큼 줄어든다', group: '빗줄기' },
        radius: { type: 'number', default: 10, min: 2, max: 30, step: 0.5, label: '빗줄기 반지름(m)', help: '카메라 둘레 이 안에만 그린다', group: '빗줄기' },
        above: { type: 'number', default: 8, min: 1, max: 20, step: 0.5, label: '카메라 위로(m)', group: '빗줄기' },
        below: { type: 'number', default: 5, min: 1, max: 20, step: 0.5, label: '카메라 아래로(m)', group: '빗줄기' },
        fallSpeed: { type: 'number', default: 8, min: 1, max: 20, step: 0.1, label: '떨어지는 빠르기(m/초)', group: '빗줄기' },
        fallJitter: { type: 'number', default: 0.25, min: 0, max: 0.8, step: 0.01, label: '빠르기 차이 몫', group: '빗줄기' },
        streakSeconds: { type: 'number', default: 0.045, min: 0.005, max: 0.2, step: 0.005, label: '줄기 길이(초)', help: '이 시간 동안 떨어지는 거리만큼 늘어난다', group: '빗줄기' },
        slant: { type: 'vec2', default: [0.05, 0.03], min: -0.5, max: 0.5, label: '기울기', group: '빗줄기' },
        width: { type: 'number', default: 0.0025, min: 0.001, max: 0.03, step: 0.0005, label: '줄기 폭(m)', group: '빗줄기' },
        opacity: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: '줄기 진하기', group: '빗줄기' },
        brightness: { type: 'number', default: 1.2, min: 0, max: 5, step: 0.05, label: '물방울 밝기', group: '빗줄기' },
        splashes: { type: 'number', default: 2600, min: 0, max: 10000, step: 50, label: '튀는 물 수', group: '튀는 물' },
        splashRadius: { type: 'number', default: 8, min: 1, max: 20, step: 0.5, label: '튀는 물 반지름(m)', group: '튀는 물' },
        splashSize: { type: 'number', default: 0.03, min: 0.01, max: 0.3, step: 0.005, label: '튀는 크기(m)', group: '튀는 물' },
        splashOpacity: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: '튀는 물 진하기', group: '튀는 물' },
        darken: { type: 'number', default: 0.3, min: 0.1, max: 1, step: 0.01, label: '젖은 돌 밝기', help: '마른 바탕색에 곱한다', group: '젖은 바닥' },
        wetRoughness: { type: 'number', default: 0.28, min: 0.04, max: 1, step: 0.01, label: '젖은 돌 거칠기', group: '젖은 바닥' },
        puddle: { type: 'number', default: 0.52, min: 0, max: 1, step: 0.01, label: '물이 고이는 몫', group: '젖은 바닥' },
        puddleScale: { type: 'number', default: 0.7, min: 0.1, max: 4, step: 0.05, label: '웅덩이 잔 정도', help: '클수록 작고 많은 웅덩이', group: '젖은 바닥' },
        ripple: { type: 'number', default: 0.25, min: 0, max: 1, step: 0.01, label: '빗방울 물결', group: '젖은 바닥' },
        reflection: { type: 'number', default: 6, min: 0, max: 6, step: 0.05, label: '비친 그림 세기', group: '젖은 바닥' },
        edge: { type: 'number', default: 0.4, min: 0, max: 1, step: 0.01, label: '젖은 가장자리 폭(m)', help: '처마 끝 아래에서 젖은 곳과 마른 곳이 섞이는 폭', group: '젖은 바닥' },
      },
    },
    sound: {
      label: '빗소리',
      params: {
        master: { type: 'number', default: 0.8, min: 0, max: 2, step: 0.01, label: '전체 크기', group: '소리' },
        wash: { type: 'number', default: 0.32, min: 0, max: 2, step: 0.01, label: '쏴 하는 빗소리', group: '소리' },
        patter: { type: 'number', default: 0.35, min: 0, max: 2, step: 0.01, label: '돌바닥 빗방울', group: '소리' },
        body: { type: 'number', default: 0.5, min: 0, max: 2, step: 0.01, label: '폭우의 낮은 울림', group: '소리' },
        roof: { type: 'number', default: 0.2, min: 0, max: 2, step: 0.01, label: '지붕 두드리는 소리', group: '소리' },
        drips: { type: 'number', default: 0.9, min: 0, max: 2, step: 0.01, label: '처마에서 듣는 물', group: '소리' },
        hall: { type: 'number', default: 0.35, min: 0, max: 2, step: 0.01, label: '회랑의 울림', group: '소리' },
        shelterQuiet: { type: 'number', default: 0.45, min: 0, max: 1, step: 0.01, label: '지붕 아래에서 줄어드는 몫', group: '소리' },
        shelterCutoff: { type: 'number', default: 1100, min: 200, max: 9000, step: 50, label: '지붕 아래의 먹먹함(Hz)', help: '이 위의 소리가 깎인다. 낮을수록 먹먹하다', group: '소리' },
      },
    },
    post: {
      label: '후처리 순서 (스크린 패스)',
      params: {
        chain: passChainParam(SPONZA_PASS_OPTIONS, ['bloom', 'hdrCamera']),
      },
    },
    hdrCamera: {
      label: 'HDR 카메라 (스크린 패스)',
      files: ['../../lib/shading/post/gpu/hdrCamera.ts'],
      params: HDR_CAMERA_PARAMS,
    },
    bloom: {
      label: '블룸 (스크린 패스)',
      files: ['../../lib/shading/post/gpu/bloom.ts'],
      params: BLOOM_PARAMS,
    },
    lensDistortion: {
      label: '렌즈 왜곡 (스크린 패스)',
      files: ['../../lib/shading/post/gpu/lensDistortion.ts'],
      params: LENS_DISTORTION_PARAMS,
    },
    filmLook: {
      label: '필름 룩 (스크린 패스)',
      files: ['../../lib/shading/post/gpu/filmLook.ts'],
      params: FILM_LOOK_PARAMS,
    },
  },
  saved,
  {
    // 핵심 룩 (배포 사이트 룩 패널, docs/tools/lookPanel.md): Sponza 햇빛과 HDR 카메라
    look: [
      { ref: 'environment.startHour', group: '빛', label: '해의 시각' },
      { ref: 'environment.haze', group: '빛', label: '공기의 먼지' },
      { ref: 'environment.sunIntensity', group: '빛', label: '햇빛 세기' },
      { ref: 'gi.strength', group: '둘레 빛', label: '튕긴 빛 세기' },
      { ref: 'environment.ambientIntensity', group: '둘레 빛', label: '하늘빛 세기' },
      { ref: 'environment.exposure', group: '색', label: '장면 밝기' },
      { ref: 'hdrCamera.compensation', group: '색', label: '노출 보정' },
      { ref: 'hdrCamera.contrast', group: '색', label: '대비' },
      { ref: 'material.occlusionStrength', group: '그림자', label: '하늘 가림 세기' },
      { ref: 'bloom.intensity', group: '후처리', label: '블룸 세기' },
    ],
  },
);

export const TUNED = SPONZA_TUNING.values;
