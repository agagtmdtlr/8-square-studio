import { DEPTH_OF_FIELD_PARAMS } from '../../lib/shading/post/passes/depthOfField/params';
import { BLOOM_PARAMS } from '../../lib/shading/post/passes/bloom/params';
import { passChainParam, type PassModuleName } from '../../lib/shading/post/passes/modules';
import { SSAO_PARAMS } from '../../lib/shading/post/passes/ssao/params';
import { defineTuning } from '../../lib/tuning';
import { LIMITS, SHOTS, type ShotName } from './shots';
import saved from './tuning.json';

const BLOOM = { ...BLOOM_PARAMS, intensity: { ...BLOOM_PARAMS.intensity, default: 0.3 }, threshold: { ...BLOOM_PARAMS.threshold, default: 1 } };
// 흐림의 세기는 렌즈와 조리개 값에서 셈한다 (`blurPerDioptre`). 여기 조리개는 그 위에 곱하는 배율이다
const DEPTH_OF_FIELD = {
  ...DEPTH_OF_FIELD_PARAMS,
  aperture: { ...DEPTH_OF_FIELD_PARAMS.aperture, default: 1, label: '흐림 배율', help: '렌즈와 조리개로 셈한 흐림에 곱한다. 1이 실제 렌즈' },
  maxRadius: { ...DEPTH_OF_FIELD_PARAMS.maxRadius, default: 0.03 },
};

export const STUDIO_PASS_OPTIONS: readonly PassModuleName[] = ['ssao', 'depthOfField', 'bloom'];

/** 카메라 한 대의 구도 페이지 */
const shotPage = (name: ShotName) => {
  const at = SHOTS.findIndex((s) => s.key === name);
  const { title, shot } = SHOTS[at];
  return {
    label: `카메라 ${at + 1}: ${title}`,
    files: ['shots.ts'],
    params: {
      angle: { type: 'number', default: shot.angle, min: LIMITS.angle[0], max: LIMITS.angle[1], step: 1, label: '각도(도)', help: '0이 인물의 정면. +면 오른쪽(+X)으로 돈다. 0보다 작으면 180도 선을 넘는다' },
      lens: { type: 'number', default: shot.lens, min: LIMITS.lens[0], max: LIMITS.lens[1], step: 1, label: '렌즈(mm)' },
      distance: { type: 'number', default: shot.distance, min: LIMITS.distance[0], max: LIMITS.distance[1], step: 0.05, label: '거리(m)' },
      rise: { type: 'number', default: shot.rise, min: LIMITS.rise[0], max: LIMITS.rise[1], step: 0.01, label: '높이(m)', help: '눈높이에서 위아래로' },
      x: { type: 'number', default: shot.x, min: -LIMITS.place, max: LIMITS.place, step: 0.01, label: '인물 자리: 가로', help: '눈이 놓이는 화면 자리. 0이 가운데, ±0.33이 삼분할 선' },
      y: { type: 'number', default: shot.y, min: -LIMITS.place, max: LIMITS.place, step: 0.01, label: '인물 자리: 세로' },
    },
  } as const;
};

const lightParams = (d: { angle: number; height: number; distance: number; strength: number; color: readonly [number, number, number] }) =>
  ({
    strength: { type: 'number', default: d.strength, min: 0, max: 60, step: 0.5, label: '세기' },
    color: { type: 'color', default: d.color, space: 'linear', label: '색' },
    angle: { type: 'number', default: d.angle, min: -180, max: 180, step: 1, label: '각도(도)', help: '0이 인물의 정면, +가 카메라들이 선 쪽' },
    height: { type: 'number', default: d.height, min: 0.2, max: 3.5, step: 0.05, label: '높이(m)' },
    distance: { type: 'number', default: d.distance, min: 0.6, max: 4, step: 0.05, label: '거리(m)' },
  }) as const;

/** 인터뷰 스튜디오의 튜닝 값 (docs/content/interviewStudio.md). GPU와 DOM에 의존하지 않는다 */
export const STUDIO_TUNING = defineTuning(
  'interview-studio',
  'src/content/interview-studio/tuning.json',
  {
    quarter: shotPage('quarter'),
    side: shotPage('side'),
    direct: shotPage('direct'),
    profile: shotPage('profile'),
    wide: shotPage('wide'),
    shoulder: shotPage('shoulder'),
    closeUp: shotPage('closeUp'),
    detail: shotPage('detail'),
    lens: {
      label: '렌즈와 움직임',
      files: ['shots.ts', 'director.ts'],
      params: {
        stop: { type: 'number', default: 2, min: 1.2, max: 11, step: 0.1, label: '조리개(f)', help: '작을수록 배경이 흐리다' },
        sharp: { type: 'number', default: 0.14, min: 0, max: 1, step: 0.01, label: '선명한 깊이(m)', help: '눈 앞뒤로 이만큼은 흐리지 않는다' },
        glide: { type: 'number', default: 1.3, min: 0.2, max: 4, step: 0.1, label: '옮겨 가는 시간(초)' },
      },
    },
    key: { label: '주광 (큰 소프트박스)', params: lightParams({ angle: -48, height: 1.95, distance: 1.9, strength: 10.5, color: [1, 0.86, 0.7] }) },
    fill: { label: '보조광', params: lightParams({ angle: -8, height: 2.05, distance: 3.2, strength: 9, color: [0.92, 0.94, 1] }) },
    rim: { label: '뒷빛', params: lightParams({ angle: 158, height: 2.3, distance: 1.7, strength: 5.5, color: [1, 0.9, 0.76] }) },
    room: {
      label: '배경 종이와 둘레 빛',
      files: ['graphics/gpu/studioGpuScene.ts'],
      params: {
        stone: { type: 'color', default: [0.72, 0.66, 0.6], space: 'srgb', label: '종이 1: 따뜻한 회색' },
        cream: { type: 'color', default: [0.9, 0.82, 0.68], space: 'srgb', label: '종이 2: 크림' },
        sage: { type: 'color', default: [0.54, 0.64, 0.54], space: 'srgb', label: '종이 3: 세이지' },
        navy: { type: 'color', default: [0.21, 0.26, 0.36], space: 'srgb', label: '종이 4: 먹 남색' },
        brick: { type: 'color', default: [0.68, 0.36, 0.27], space: 'srgb', label: '종이 5: 벽돌' },
        sky: { type: 'color', default: [0.34, 0.33, 0.36], space: 'linear', label: '위에서 오는 둘레 빛' },
        ground: { type: 'color', default: [0.26, 0.2, 0.15], space: 'linear', label: '바닥에서 되비친 빛' },
        ambient: { type: 'number', default: 0.5, min: 0, max: 3, step: 0.02, label: '둘레 빛 세기' },
        background: { type: 'color', default: [0.09, 0.075, 0.07], space: 'srgb', label: '벽 너머 색' },
        shadowBias: { type: 'number', default: 0.012, min: 0, max: 0.1, step: 0.001, label: '그림자 밀어 읽기' },
        prints: { type: 'number', default: 0.8, min: 0, max: 4, step: 0.05, label: '점토 손자국 깊이' },
      },
    },
    post: { label: '후처리 순서 (스크린 패스)', params: { chain: passChainParam(STUDIO_PASS_OPTIONS, ['ssao', 'depthOfField', 'bloom']) } },
    ssao: { label: '둘레 빛 가림 (스크린 패스)', files: ['../../lib/shading/post/gpu/ssao.ts'], params: SSAO_PARAMS },
    depthOfField: { label: '피사계 심도 (스크린 패스)', files: ['../../lib/shading/post/gpu/depthOfFieldSoft.ts'], params: DEPTH_OF_FIELD },
    bloom: { label: '블룸 (스크린 패스)', files: ['../../lib/shading/post/gpu/bloom.ts'], params: BLOOM },
  },
  saved,
  {
    look: [
      { ref: 'key.strength', group: '빛', label: '주광 세기' },
      { ref: 'key.color', group: '빛', label: '주광 색' },
      { ref: 'fill.strength', group: '빛', label: '보조광 세기' },
      { ref: 'rim.strength', group: '빛', label: '뒷빛 세기' },
      { ref: 'room.ambient', group: '둘레 빛', label: '둘레 빛 세기' },
      { ref: 'room.stone', group: '색', label: '첫 종이 색' },
      { ref: 'ssao.intensity', group: '그림자', label: '구석 그늘 (SSAO)' },
      { ref: 'lens.stop', group: '후처리', label: '조리개 (배경 흐림)' },
      { ref: 'bloom.intensity', group: '후처리', label: '블룸 세기' },
    ],
  },
);

export const TUNED = STUDIO_TUNING.values;

export const PAPERS = ['stone', 'cream', 'sage', 'navy', 'brick'] as const;
export const LIGHTS = ['key', 'fill', 'rim'] as const;
