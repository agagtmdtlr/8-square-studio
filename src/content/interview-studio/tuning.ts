import { DEPTH_OF_FIELD_PARAMS } from '../../lib/shading/post/passes/depthOfField/params';
import { BLOOM_PARAMS } from '../../lib/shading/post/passes/bloom/params';
import { passChainParam, type PassModuleName } from '../../lib/shading/post/passes/modules';
import { SSAO_PARAMS } from '../../lib/shading/post/passes/ssao/params';
import { defineTuning } from '../../lib/tuning';
import type { ColorParam, NumberParam } from '../../lib/tuning/schema';
import { GELS, type GelColors, type GelName } from './color';
import { LAMP_TITLES, LAMPS, LIGHT_MODES, type LampName, type LampSetting, type LightSetting, type ModeName } from './lighting';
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

/** 조명 모드 한 벌의 페이지: 등마다 일곱 값 (`keyPower`, `keyKelvin`…)과 둘레 빛 */
const lightPage = (name: ModeName) => {
  const { title, setting } = LIGHT_MODES.find((m) => m.key === name)!;
  const params: Record<string, NumberParam> = {};
  for (const lamp of LAMPS) {
    const group = LAMP_TITLES[lamp];
    for (const [key, range] of Object.entries(LAMP_RANGES) as [keyof LampSetting, Omit<NumberParam, 'type' | 'default'>][])
      params[lampParam(lamp, key)] = { type: 'number', default: setting.lamps[lamp][key], ...range, group };
  }
  params.ambient = { type: 'number', default: setting.ambient, min: 0, max: 3, step: 0.01, label: '둘레 빛', group: '방' };
  params.ambientKelvin = { type: 'number', default: setting.ambientKelvin, min: 1700, max: 12000, step: 50, label: '둘레 빛 색온도(K)', group: '방' };
  return { label: `조명: ${title}`, files: ['lighting.ts'], params };
};

const lampParam = (lamp: LampName, key: keyof LampSetting): string => `${lamp}${key[0].toUpperCase()}${key.slice(1)}`;

const LAMP_RANGES: Readonly<Record<keyof LampSetting, Omit<NumberParam, 'type' | 'default'>>> = {
  power: { min: 0, max: 12, step: 0.05, label: '밝기', help: '비추는 곳에 닿는 밝기. 등을 옮겨도 그대로다. 0이면 끈다' },
  kelvin: { min: 1700, max: 12000, step: 50, label: '색온도(K)' },
  angle: { min: -180, max: 200, step: 1, label: '각도(도)', help: '0이 인물의 정면, +가 카메라들이 선 쪽' },
  height: { min: 0.1, max: 3.6, step: 0.05, label: '높이(m)' },
  distance: { min: 0.1, max: 4, step: 0.05, label: '거리(m)' },
  size: { min: 0.05, max: 2.5, step: 0.05, label: '크기(m)', help: '크면 그림자가 부드럽다' },
  beam: { min: 1, max: 20, step: 0.5, label: '모으기', help: '1은 넓게 퍼지고, 크면 좁은 스포트라이트' },
};

/** 조명 색(젤)의 페이지: 젤마다 색 넷 (`amberFace`, `amberShade`…) */
const GEL_PARTS: Readonly<Record<keyof GelColors, string>> = { face: '얼굴 (주광)', shade: '그늘 (보조광·둘레 빛)', rim: '가장자리 (뒷빛)', back: '배경 (배경등)' };
const gelParam = (name: GelName, part: keyof GelColors): string => `${name}${part[0].toUpperCase()}${part.slice(1)}`;
const gelParams = (): Record<string, ColorParam> => {
  const params: Record<string, ColorParam> = {};
  for (const { key, title, colors } of GELS)
    for (const [part, label] of Object.entries(GEL_PARTS) as [keyof GelColors, string][]) params[gelParam(key, part)] = { type: 'color', default: colors[part].map((v) => +v.toFixed(3)) as [number, number, number], space: 'srgb', label, group: title };
  return params;
};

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
    full: shotPage('full'),
    lens: {
      label: '렌즈와 움직임',
      files: ['shots.ts', 'director.ts'],
      params: {
        stop: { type: 'number', default: 2, min: 1.2, max: 11, step: 0.1, label: '조리개(f)', help: '작을수록 배경이 흐리다' },
        sharp: { type: 'number', default: 0.14, min: 0, max: 1, step: 0.01, label: '선명한 깊이(m)', help: '눈 앞뒤로 이만큼은 흐리지 않는다' },
        whiteBalance: { type: 'number', default: 4600, min: 2500, max: 9000, step: 50, label: '화이트 밸런스(K)', help: '이 색온도의 빛이 희게 보인다. 낮추면 화면이 푸르고 높이면 노랗다' },
        fade: { type: 'number', default: 1, min: 0.1, max: 4, step: 0.1, label: '조명이 바뀌는 시간(초)' },
        glide: { type: 'number', default: 1.3, min: 0.2, max: 4, step: 0.1, label: '옮겨 가는 시간(초)' },
      },
    },
    classic: lightPage('classic'),
    bright: lightPage('bright'),
    window: lightPage('window'),
    evening: lightPage('evening'),
    rembrandt: lightPage('rembrandt'),
    overhead: lightPage('overhead'),
    silhouette: lightPage('silhouette'),
    gels: { label: '조명 색 (젤)', files: ['color.ts'], params: gelParams() },
    room: {
      label: '배경 종이와 방',
      files: ['graphics/gpu/studioGpuScene.ts'],
      params: {
        stone: { type: 'color', default: [0.72, 0.66, 0.6], space: 'srgb', label: '종이 1: 따뜻한 회색' },
        cream: { type: 'color', default: [0.9, 0.82, 0.68], space: 'srgb', label: '종이 2: 크림' },
        sage: { type: 'color', default: [0.54, 0.64, 0.54], space: 'srgb', label: '종이 3: 세이지' },
        navy: { type: 'color', default: [0.21, 0.26, 0.36], space: 'srgb', label: '종이 4: 먹 남색' },
        brick: { type: 'color', default: [0.68, 0.36, 0.27], space: 'srgb', label: '종이 5: 벽돌' },
        teal: { type: 'color', default: [0.2, 0.33, 0.34], space: 'srgb', label: '종이 6: 청록' },
        blush: { type: 'color', default: [0.87, 0.64, 0.62], space: 'srgb', label: '종이 7: 연분홍' },
        plum: { type: 'color', default: [0.31, 0.23, 0.35], space: 'srgb', label: '종이 8: 자두' },
        forest: { type: 'color', default: [0.25, 0.32, 0.25], space: 'srgb', label: '종이 9: 숲' },
        clay: { type: 'color', default: [0.6, 0.39, 0.34], space: 'srgb', label: '종이 10: 흙빛 분홍' },
        bounce: { type: 'color', default: [0.62, 0.48, 0.37], space: 'linear', label: '바닥이 되비치는 색', help: '둘레 빛이 바닥에 튕겨 아래에서 올라오는 몫' },
        background: { type: 'color', default: [0.09, 0.075, 0.07], space: 'srgb', label: '벽 너머 색' },
        shadowBias: { type: 'number', default: 0.022, min: 0, max: 0.1, step: 0.001, label: '그림자 밀어 읽기' },
        prints: { type: 'number', default: 0.8, min: 0, max: 4, step: 0.05, label: '점토 손자국 깊이' },
      },
    },
    sets: {
      label: '배경: 검은 천, 서재, 창가 방, 빈 스튜디오',
      files: ['sets.ts', 'graphics/gpu/studioSets.ts'],
      params: {
        black: { type: 'color', default: [0.06, 0.055, 0.06], space: 'srgb', label: '검은 천' },
        study: { type: 'color', default: [0.42, 0.5, 0.45], space: 'srgb', label: '서재 벽', help: '종이 색을 바꾸면 벽도 그 색이 된다' },
        window: { type: 'color', default: [0.8, 0.71, 0.6], space: 'srgb', label: '창가 방 벽' },
        bare: { type: 'color', default: [0.66, 0.42, 0.33], space: 'srgb', label: '벽돌' },
        lamp: { type: 'number', default: 1, min: 0, max: 4, step: 0.05, label: '스탠드 갓 밝기', help: '조명 모드마다 정한 밝기에 곱한다' },
        sky: { type: 'number', default: 1, min: 0, max: 4, step: 0.05, label: '창밖 밝기' },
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
      { ref: 'classic.keyPower', group: '빛', label: '기본 삼점: 주광' },
      { ref: 'classic.fillPower', group: '빛', label: '기본 삼점: 보조광' },
      { ref: 'classic.rimPower', group: '빛', label: '기본 삼점: 뒷빛' },
      { ref: 'classic.ambient', group: '둘레 빛', label: '기본 삼점: 둘레 빛' },
      { ref: 'lens.whiteBalance', group: '색', label: '화이트 밸런스' },
      { ref: 'room.stone', group: '색', label: '첫 종이 색' },
      { ref: 'ssao.intensity', group: '그림자', label: '구석 그늘 (SSAO)' },
      { ref: 'lens.stop', group: '후처리', label: '조리개 (배경 흐림)' },
      { ref: 'bloom.intensity', group: '후처리', label: '블룸 세기' },
    ],
  },
);

export const TUNED = STUDIO_TUNING.values;

/** 조명 모드의 저장된 값 */
export function tunedLight(name: ModeName): LightSetting {
  const t: Readonly<Record<string, number>> = TUNED[name];
  const lamp = (l: LampName) => Object.fromEntries((Object.keys(LAMP_RANGES) as (keyof LampSetting)[]).map((key) => [key, t[lampParam(l, key)]])) as unknown as LampSetting;
  return { lamps: { key: lamp('key'), fill: lamp('fill'), rim: lamp('rim'), back: lamp('back') }, ambient: t.ambient, ambientKelvin: t.ambientKelvin };
}

/** 젤의 저장된 색 */
export function tunedGel(name: GelName): GelColors {
  const t = TUNED.gels as Readonly<Record<string, readonly number[]>>;
  const part = (p: keyof GelColors) => t[gelParam(name, p)] as unknown as GelColors['face'];
  return { face: part('face'), shade: part('shade'), rim: part('rim'), back: part('back') };
}
