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
      files: ['./graphics/gpu/pondMaterial.ts', './graphics/gpu/pondGpuScene.ts', './graphics/gpu/dripMaterial.ts', './graphics/gpu/fineRainMaterial.ts', './graphics/gpu/splashMaterial.ts'],
      params: {
        count: { type: 'int', default: 76, min: 4, max: 140, label: '못 위의 빗줄기 수', help: '안뜰의 나머지에도 같은 촘촘함으로 내린다. 많을수록 물결이 자주 생긴다 (물결이 남는 시간은 1.8~2.4초)' },
        fine: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: '채우는 빗줄기', help: '빗줄기 사이를 채우는 가늘고 옅은 비의 양. 물결은 일으키지 않는다' },
        fallSpeed: { type: 'number', default: 8, min: 2, max: 20, step: 0.1, label: '떨어지는 빠르기(m/s)' },
        wind: { type: 'number', default: 1.7, min: 0, max: 8, step: 0.05, label: '비를 미는 바람(m/s)', help: '빗줄기가 기우는 정도. 떨어지는 빠르기와의 비가 기울기이고, 세졌다 약해진다. 0이면 곧게 내린다' },
        eaves: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '처마의 낙숫물', help: '대문과 석등의 처마 끝에서 떨어지는 물의 양. 크면 물줄기가 길게 이어진다' },
        leafDrips: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '잎 끝의 물방울', help: '나무와 담쟁이의 처진 잎 끝에 맺혀 떨어지는 물방울의 수. 0이면 없다' },
        seep: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '담의 물', help: '담을 타고 흐르는 물과, 돌 틈과 돌 끝에서 떨어지는 물줄기의 양. 0이면 없다' },
        bounce: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '튀는 빗물', help: '돌, 나무, 기와에 부서져 튀는 물방울의 밝기와 수. 1보다 크면 밝기만 는다' },
        streakColor: { type: 'color', default: [0.9, 0.95, 1], space: 'linear', label: '빗줄기 색' },
        streakBrightness: { type: 'number', default: 1.25, min: 0, max: 4, step: 0.05, label: '빗줄기 밝기' },
        reach: { type: 'number', default: 1.0, min: 0.3, max: 3, step: 0.05, label: '물결이 퍼지는 거리', help: '가장 큰 물방울이 퍼지는 거리(m)' },
        chop: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: '잔물결', help: '고리가 지나간 자리에 이는 잔파도와 둘째 고리. 0이면 동그란 고리만 퍼진다' },
        strength: { type: 'number', default: 1, min: 0, max: 4, step: 0.05, label: '물결의 기울기', help: '크면 비침과 밑바닥이 더 많이 일그러진다' },
      },
    },
    water: {
      label: '물과 바닥',
      files: ['./graphics/gpu/pondMaterial.ts', './graphics/gpu/underwater.ts', './graphics/gpu/driftLeaves.ts', './graphics/gpu/marshMaterial.ts', './graphics/gpu/duckweed.ts', './objects/duckweed.ts', './objects/marsh.ts', './objects/waterPlants.ts', './objects/pondBed.ts'],
      params: {
        depth: { type: 'number', default: 0.95, min: 0.05, max: 2, step: 0.01, label: '가장 깊은 곳의 물 깊이', help: '얕은 여울도 같은 비로 함께 깊어진다(m)' },
        silt: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '바닥의 진흙', help: '자갈 사이를 메운 진흙의 양. 0이면 자갈만 남는다' },
        algae: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '바닥의 이끼', help: '자갈과 진흙에 앉은 이끼의 넓이. 색은 이끼 색이 정한다' },
        plants: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: '수초', help: '물속에서 자라는 풀의 양. 0이면 물 위의 풀과 연잎까지 없어지고 이끼 앉은 돌만 남는다' },
        weed: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '개구리밥', help: '물 표면에 떠서 모여 자란 작은 잎이 덮은 넓이. 0이면 없다' },
        brightness: { type: 'number', default: 0.62, min: 0.2, max: 2.5, step: 0.01, label: '바닥 밝기' },
        reflection: { type: 'number', default: 1, min: 0, max: 1.5, step: 0.01, label: '비침의 세기' },
        leaves: { type: 'int', default: 48, min: 0, max: 64, label: '물 위의 낙엽', help: '물결에 밀리며 떠다니는 잎의 수' },
        flow: { type: 'number', default: 1, min: 0, max: 4, step: 0.05, label: '낙엽이 흐르는 빠르기', help: '못을 천천히 도는 물의 빠르기. 0이면 빗방울에만 밀린다' },
        moss: { type: 'color', default: [0.08, 0.135, 0.022], space: 'linear', label: '이끼 색' },
      },
    },
    scenery: {
      label: '안뜰',
      files: ['./graphics/gpu/courtyardMaterial.ts', './graphics/gpu/groundMaterial.ts', './graphics/gpu/mossMaterial.ts', './objects/stoneMoss.ts', './objects/layout.ts', './objects/boughs.ts'],
      params: {
        sky: { type: 'number', default: 1, min: 0.2, max: 2, step: 0.01, label: '하늘 밝기', help: '흐린 하늘과 그 빛을 받는 담·잎의 밝기' },
        sun: { type: 'number', default: 0.35, min: 0, max: 3, step: 0.01, label: '구름 사이 햇빛', help: '나무와 담이 그림자를 드리우는 빛. 0이면 고르게 흐린 날' },
        wall: { type: 'color', default: [1.12, 1.12, 1.1], space: 'linear', label: '담의 색조', help: '스캔한 회벽 그림에 곱한다' },
        wet: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: '젖은 정도', help: '0이면 마른 안뜰, 1이면 비를 흠뻑 맞은 안뜰' },
        puddles: { type: 'number', default: 0.5, min: 0, max: 1, step: 0.01, label: '바닥에 고인 물', help: '클수록 웅덩이가 넓고 깊다' },
        moss: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '돌의 이끼', help: '돌 테두리와 바닥돌에 앉은 이끼의 넓이. 1보다 작으면 두께도 얇아진다. 0이면 없다' },
        cracks: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: '돌의 금', help: '금이 벌어진 폭. 0이면 성한 돌' },
        bump: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '담·돌·나무의 요철', help: '스캔 높이만큼 파이는 깊이와 그늘. 0이면 평평하다' },
        leafBump: { type: 'number', default: 1, min: 0, max: 2, step: 0.01, label: '잎의 요철', help: '잎마다의 기울기와 접힌 골, 잎맥의 세기' },
        glow: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: '잎에 비치는 빛', help: '얇은 잎을 지나 나오는 연둣빛. 빛을 마주 보고 올려다볼 때 가장 잘 보인다. 0이면 비치지 않는다' },
        drops: { type: 'number', default: 1, min: 0, max: 1.6, step: 0.01, label: '잎의 물방울', help: '젖은 잎에 맺힌 물방울의 수. 가까이 가야 보인다. 0이면 물막만 남는다' },
        leaf: { type: 'color', default: [0.05, 0.16, 0.035], space: 'linear', label: '나뭇잎 색' },
        wind: { type: 'number', default: 1, min: 0, max: 4, step: 0.05, label: '잎이 흔들리는 정도' },
        lamp: { type: 'number', default: 1, min: 0, max: 3, step: 0.05, label: '석등 밝기' },
      },
    },
    mood: {
      label: '비 오는 날의 빛',
      files: ['./graphics/gpu/rainMood.ts'],
      params: {
        strength: { type: 'number', default: 1, min: 0, max: 1, step: 0.01, label: '세기', help: '0이면 색과 밝기를 만지지 않은 화면' },
        exposure: { type: 'number', default: 0.62, min: 0.1, max: 2, step: 0.01, label: '노출', help: '작을수록 어둑하다' },
        contrast: { type: 'number', default: 1.28, min: 0.6, max: 2, step: 0.01, label: '대비', help: '클수록 땅과 그늘이 하늘보다 더 짙게 눌린다' },
        color: { type: 'number', default: 0.88, min: 0, max: 1.5, step: 0.01, label: '색의 진하기', help: '어두운 곳일수록 더 빠진다. 석등의 불빛은 남는다' },
        tint: { type: 'color', default: [0.52, 0.86, 1], space: 'linear', label: '색조', help: '흐린 하늘이 온 화면에 입히는 푸른 회색' },
        mist: { type: 'number', default: 0.5, min: 0, max: 4, step: 0.05, label: '빗발의 장막', help: '안뜰의 먼 곳이 빗발에 흐려지는 정도' },
      },
    },
    weather: {
      label: '비구름과 담 너머',
      files: ['./graphics/gpu/rainClouds.ts', './graphics/gpu/courtyardMaterial.ts', './objects/outland.ts'],
      params: {
        cover: { type: 'number', default: 0.6, min: 0, max: 1, step: 0.01, label: '구름의 양', help: '클수록 하늘이 빈틈없이 덮인다' },
        dark: { type: 'number', default: 1, min: 0.2, max: 2.5, step: 0.01, label: '구름의 짙기', help: '클수록 두껍고 어두운 먹구름' },
        drift: { type: 'number', default: 1, min: 0, max: 8, step: 0.05, label: '구름이 흐르는 빠르기' },
        haze: { type: 'number', default: 1, min: 0, max: 3, step: 0.01, label: '담 너머의 안개', help: '클수록 숲과 지붕이 가까이서부터 묻힌다' },
      },
    },
    sound: {
      label: '소리',
      files: ['./sound/pondSound.ts'],
      params: {
        master: { type: 'number', default: 0.5, min: 0, max: 1.5, step: 0.01, label: '빗소리 크기', help: '못에서 녹음한 빗소리의 전체 크기' },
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
