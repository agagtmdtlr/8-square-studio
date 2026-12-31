import { assetUrl, type AssetId } from '../../../lib/assets/assetUrl';
import type { TechPage, TechShot, TechSource } from '../../../lib/techPage';
import gi from '../../../lib/gi/gi.wgsl.ts?raw';
import assembly from '../../../lib/render/shaderAssembly.ts?raw';
import bloom from '../../../lib/shading/post/gpu/bloom.ts?raw';
import hdrCamera from '../../../lib/shading/post/gpu/hdrCamera.ts?raw';
import color from '../../../lib/shading/wgsl/color.wgsl?raw';
import pbr from '../../../lib/shading/wgsl/pbr.wgsl?raw';
import pbrMaterial from '../../../lib/shading/wgsl/pbrMaterial.wgsl?raw';
import skyTable from '../../../lib/sky/skyTable.ts?raw';
import rainTypes from '../graphics/gpu/rainTypes.ts?raw';
import type { SponzaStageId } from '../stages';
import { AMANATIDES, DDGI, HILLAIRE, JARZYNSKI, JIMENEZ, KARIS, NARKOWICZ, SCHULER, THREE_AGX, WALTER } from './references';

/** 그림은 `tools/tech/capture.mjs`가 같은 단계 주소를 실제로 그려 찍은 것이다 */
const shot = (stage: SponzaStageId, label: string): TechShot => ({ stage, label, src: assetUrl(`tech/sponza/${stage}` as AssetId) });

const source = (path: string, text: string): TechSource => ({ path, text });
const GI = source('src/lib/gi/gi.wgsl.ts', gi);
const ASSEMBLY = source('src/lib/render/shaderAssembly.ts', assembly);
const BLOOM = source('src/lib/shading/post/gpu/bloom.ts', bloom);
const HDR_CAMERA = source('src/lib/shading/post/gpu/hdrCamera.ts', hdrCamera);
const COLOR = source('src/lib/shading/wgsl/color.wgsl', color);
const PBR = source('src/lib/shading/wgsl/pbr.wgsl', pbr);
const PBR_MATERIAL = source('src/lib/shading/wgsl/pbrMaterial.wgsl', pbrMaterial);
const SKY = source('src/lib/sky/skyTable.ts', skyTable);
const RAIN = source('src/content/sponza/graphics/gpu/rainTypes.ts', rainTypes);

const base = shot('base', '바탕색');
const sun = shot('sun', '그림자 없는 햇빛');
const shadow = shot('shadow', '그림자');
const sky = shot('sky', '하늘빛');
const occlusion = shot('occlusion', '하늘 가림');
const bounced = shot('gi', '간접광');
const camera = shot('camera', 'HDR 카메라');
const final = shot('bloom', '블룸');

export const sponzaTech: TechPage = {
  content: 'sponza',
  title: 'Sponza',
  intro: [
    '한 프레임을 열 단계로 나눠, 단계마다 셰이더와 그때까지의 화면을 보입니다. 그림은 모두 이 사이트의 WebGPU 렌더러에서 뒤 단계를 끄거나 중간 값을 꺼내 찍은 것입니다.',
    '1~7단계는 밝기 차이가 그대로 보이도록 노출을 고정하고 ACES 곡선으로 옮겼습니다. 자동 노출은 8단계에서 켜집니다.',
  ],
  cover: final,
  stages: [
    {
      id: 'base',
      title: '형태와 바탕색',
      text: [
        '모델을 그리고 재질의 바탕색 그림을 입힙니다. 아직 빛 계산이 없어 돌과 천이 어디서나 같은 밝기입니다.',
        '그림은 sRGB로 저장돼 있어서 셰이더가 선형 값으로 푼 뒤에 씁니다. 빛은 선형 값에서 더해야 맞기 때문입니다.',
      ],
      before: shot('geometry', '면 법선'),
      after: base,
      code: [{ source: PBR_MATERIAL, from: '  if (MAP) {', to: 'base *= texLinear;', note: '바탕색 그림을 읽어 선형으로 풉니다.' }],
    },
    {
      id: 'surface',
      title: '표면의 결',
      text: [
        '벽돌 줄눈과 기둥의 홈은 폴리곤이 아니라 노멀 맵입니다. 픽셀마다 법선을 조금씩 기울여 평평한 면이 울퉁불퉁하게 빛을 받게 합니다.',
        '정점에 접선을 담아 두지 않고, 이웃 픽셀과의 자리·UV 차이로 접선 틀을 그 자리에서 만듭니다. 거칠기와 금속성은 그림 한 장의 초록과 파랑 채널에서 읽습니다.',
      ],
      before: shot('geometry', '면 법선'),
      after: shot('normal', '노멀 맵을 더한 법선'),
      buffers: [shot('roughness', '거칠기 (흴수록 거칠다)')],
      code: [
        { source: PBR_MATERIAL, fn: 'perturbNormal', note: '화면 미분으로 접선 틀을 만들어 노멀 맵을 월드 방향으로 돌립니다.' },
        { source: PBR_MATERIAL, from: '  if (METAL_ROUGH_MAP) {', to: 'n = perturbNormal(n, world, input.uv, mapN);', note: '거칠기·금속성과 노멀 맵을 읽는 부분입니다.' },
      ],
      used: [SCHULER],
    },
    {
      id: 'sun',
      title: '해의 직사광',
      text: [
        '해가 비추는 쪽을 향한 면만 밝아집니다. 퍼지는 빛과 반사를 나눠 계산하는 Cook-Torrance 식이고, 거칠기가 반사의 크기를 정합니다.',
        '아직 무엇이 해를 가리는지 모르기 때문에 지붕 아래 회랑 바닥까지 햇빛이 듭니다.',
      ],
      before: base,
      after: sun,
      code: [{ source: PBR, fn: 'pbrDirect', note: 'GGX 분포, Smith-Schlick 가림, Schlick 프레넬을 곱한 직사광입니다.' }],
      used: [NARKOWICZ],
      related: [WALTER, KARIS],
    },
    {
      id: 'shadow',
      title: '햇빛 그림자',
      text: [
        '해 쪽에서 본 깊이를 4096×4096 그림에 먼저 그려 둡니다. 픽셀을 그릴 때 그 깊이와 견줘, 해와 픽셀 사이에 무엇이 있으면 직사광을 끕니다.',
        '이웃 아홉 칸을 비교해 평균하므로 가장자리가 조금 무릅니다. 깊이 그림은 해가 움직이거나 천이 흔들릴 때만 다시 그립니다.',
      ],
      before: sun,
      after: shadow,
      buffers: [shot('shadow-view', '햇빛이 닿는 몫')],
      code: [{ source: ASSEMBLY, fn: 'sunShadow', note: '픽셀을 해의 화면으로 옮겨 깊이를 3×3으로 비교합니다.' }],
    },
    {
      id: 'sky',
      title: '대기산란 하늘',
      text: [
        '하늘색은 정해 둔 색이 아니라 공기 분자, 먼지, 오존이 햇빛을 흩는 양을 푼 결과입니다. 해의 높이가 바뀌면 하늘색, 햇빛 색, 그늘에 드는 하늘빛이 함께 바뀝니다.',
        '해가 움직일 때만 CPU에서 32×20칸짜리 표를 다시 풀고, 셰이더는 표를 읽기만 합니다. 이 단계에서는 하늘빛이 막힘없이 들어와 회랑 안까지 푸릅니다.',
      ],
      before: shadow,
      after: sky,
      buffers: [shot('sky-view', '마당에서 올려다본 하늘')],
      code: [
        { source: SKY, fn: 'skyRadiance', note: '보는 방향을 표의 칸으로 바꿔 둘레 네 칸을 섞습니다. 색이 빨리 변하는 해 둘레와 지평선 쪽 칸이 더 촘촘합니다.' },
        { source: PBR, fn: 'pbrAmbient', note: '하늘과 땅에서 오는 빛을 면이 향한 쪽에 따라 섞습니다.' },
      ],
      used: [HILLAIRE],
    },
    {
      id: 'occlusion',
      title: '하늘 가림',
      text: [
        '지붕 아래에서는 하늘이 거의 보이지 않으니 하늘빛도 줄어야 합니다. 하늘 쪽 열여섯 방향에서 본 깊이를 512×512 그림으로 한 번 그려 두고, 픽셀마다 몇 방향이 트였는지 셉니다.',
        '회랑은 어두워지고 마당에는 하늘빛이 남습니다. 다만 벽과 바닥에서 튕겨 온 빛이 없어 그늘이 지나치게 검습니다.',
      ],
      before: sky,
      after: occlusion,
      buffers: [shot('occlusion-view', '하늘이 보이는 몫')],
      code: [{ source: ASSEMBLY, fn: 'skyVisibility', note: '방향마다 가렸는지 보고, 면이 향한 쪽에 무게를 더 줘 평균합니다.' }],
    },
    {
      id: 'gi',
      title: '실시간 간접광',
      text: [
        '햇빛을 받은 바닥과 커튼에서 튕긴 빛이 회랑을 채웁니다. 왼쪽 벽이 붉은 것은 빨간 커튼을 지나온 빛입니다.',
        '건물을 25cm 복셀로 바꿔 두고, 1m마다 놓은 프로브에서 광선을 32개씩 쏩니다. 닿은 자리의 햇빛, 하늘빛, 지난번에 튕긴 빛을 모아 방향별로 저장합니다. 해가 움직이면 다시 쏘고, 값이 가라앉으면 쉽니다.',
        '한계도 보입니다. 프로브는 빛의 방향을 네 숫자로만 기억해서, 햇빛이 강한 바닥 근처에서는 위를 향한 값이 0 아래로 내려가 잘립니다. 중간 값 그림의 바닥에 있는 검은 얼룩이 그것입니다.',
      ],
      before: occlusion,
      after: bounced,
      buffers: [shot('gi-view', '튕겨 온 빛만')],
      code: [
        { source: GI, fn: 'trace', note: '컴퓨트 셰이더: 광선이 복셀을 한 칸씩 건너며 처음 막히는 자리를 찾습니다. 천은 일부 빛을 물들여 통과시킵니다.' },
        { source: GI, fn: 'giLight', note: '재질: 둘레 여덟 프로브를 섞되 벽 너머에 있는 프로브는 무게를 줄여 빛이 새지 않게 합니다.' },
      ],
      related: [DDGI, AMANATIDES],
    },
    {
      id: 'camera',
      title: 'HDR 카메라',
      text: [
        '여기부터는 화면 전체에 거는 후처리입니다. 화면의 평균 밝기를 64×64에서 1×1까지 줄여 재고, 눈이 적응하듯 천천히 노출을 맞춥니다.',
        '가장자리는 렌즈처럼 조금 어두워지고, 마지막에 AgX 곡선이 넓은 밝기를 화면이 낼 수 있는 범위로 옮깁니다. 햇빛 받은 커튼의 빨강이 덜 타는 것이 ACES와 다른 점입니다.',
      ],
      before: bounced,
      after: camera,
      code: [
        { source: HDR_CAMERA, from: 'let ev = clamp(adaptedNearest', to: 'let mapped =', note: '적응한 밝기로 노출을 정하고 톤 곡선에 넘깁니다.' },
        { source: COLOR, fn: 'agxFilm', note: 'AgX 톤 매핑입니다.' },
      ],
      used: [THREE_AGX],
    },
    {
      id: 'bloom',
      title: '블룸',
      text: [
        '밝은 바닥 둘레로 빛이 옅게 번집니다. 화면을 여섯 번 줄였다가 다시 키우며 더한 그림을 10%만 섞습니다. 밝기 문턱을 두지 않아 모든 빛이 제 밝기만큼 번집니다.',
        '실제 프레임에서는 블룸이 HDR 카메라보다 먼저 돕니다. 여기서는 톤을 옮긴 화면끼리 견주려고 뒤에 두었습니다. 이 단계까지가 맑은 날의 완성 화면입니다.',
      ],
      before: camera,
      after: final,
      code: [{ source: BLOOM, from: 'let center = tap(uv, 0.0, 0.0);', to: 'return vec4f(center', note: '한 단계 줄일 때마다 열세 자리를 읽어 섞습니다. 작은 밝은 점이 깜박이지 않게 합니다.' }],
      related: [JIMENEZ],
    },
    {
      id: 'rain',
      title: '비와 젖은 바닥',
      text: [
        '비를 켜면 해가 구름에 가리고 돌이 젖습니다. 하늘 가림 그림 가운데 곧장 위를 본 것을 다시 써서, 지붕이 없는 자리만 젖게 합니다.',
        '젖은 돌은 어둡고 매끈해지고, 낮은 자리에는 물이 고여 빗방울 고리가 퍼집니다. 바닥에 비친 건물은 바닥 아래로 뒤집어 한 번 더 그린 것을 물결만큼 흔들어 읽은 것입니다.',
      ],
      before: shot('dry', '맑음'),
      after: shot('rain', '비'),
      buffers: [shot('rain-view', '젖은 뒤의 거칠기 (검을수록 매끈하다)')],
      code: [
        { source: RAIN, fn: 'wetSurface', note: '젖은 정도와 고인 정도로 바탕색, 거칠기, 법선을 바꿉니다.' },
        { source: RAIN, fn: 'rippleSlope', note: '칸마다 제때 한 방울이 떨어져 고리가 퍼지는 물결입니다.' },
        { source: RAIN, from: 'let tilt = s.normal - normal;', to: 'coatMirror =', note: '물결과 돌결이 기운 만큼 비친 그림을 흔들어 읽습니다.' },
      ],
      related: [JARZYNSKI],
    },
  ],
  credits: [
    {
      title: 'Sponza (Khronos glTF Sample Assets)',
      url: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Sponza',
      author: 'Frank Meinl, Crytek. 원래 모델 Marko Dabrovic',
      license: { name: 'CRYENGINE Limited License Agreement', url: 'https://www.cryengine.com/ce-terms' },
    },
  ],
};
