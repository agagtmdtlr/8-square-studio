import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { CRYSIS_VEGETATION, GRASS_GEMS, IQ_FOG, IQ_WARP, JARZYNSKI } from '../../../lib/techPage/references';
import material from '../graphics/gpu/forestMaterial.ts?raw';
import scene from '../graphics/gpu/forestGpuScene.ts?raw';
import plants from '../objects/plants.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('rainforest');
const FOREST = source('src/content/rainforest/graphics/gpu/forestMaterial.ts', material);
const SCENE = source('src/content/rainforest/graphics/gpu/forestGpuScene.ts', scene);
const PLANTS = source('src/content/rainforest/objects/plants.ts', plants);
const tex = String.raw;

const wood = shot('wood', '줄기와 가지');
const cores = shot('cores', '안쪽 덩이');
const cards = shot('cards', 'Leaf Card의 사각형');
const leaves = shot('leaves', 'Alpha Test로 자른 잎');
const lit = shot('lit', '미리 구한 빛');
const haze = shot('haze', 'Haze');
const mirror = shot('mirror', '뒤집어 그린 숲');
const final = shot('final', '고요한 물');
const weather = shot('weather', '완성 화면');

const PLANT = { label: 'rainforest plants', use: 'read', holds: '식물마다 밑동, 키, 줄기 굵기, 머리 크기, 색, 난수 (48 B)' } as const;
const CARD = { label: 'rainforest cards', use: 'read', holds: '잎 카드마다 자리와 크기, 바깥 방향, 잎 모양, 색, 해와 하늘이 보이는 몫 (48 B)' } as const;
const LOBE = { label: 'rainforest lobes', use: 'read', holds: '잎 뭉치마다 가운데, 크기, 색, 속한 나무, 가지가 나는 높이 (48 B)' } as const;
const VINE = { label: 'rainforest vines', use: 'read', holds: '덩굴마다 꼭대기 자리, 길이, 너비, 빛 (32 B)' } as const;
const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라 위치와 View Projection 행렬' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: '화면 색. HDR 후처리가 없어 8비트 sRGB로 바로 그린다' } as const;
const DEPTH = { label: 'scene depth', use: 'both', holds: '가까운 것이 먼 것을 가리게 하는 Depth' } as const;

export const rainforestTech: TechPage = {
  content: 'rainforest',
  title: '우림 앞의 한 사람',
  intro: [
    '물 건너에 40m 높이의 숲이 벽처럼 서 있습니다. 식물은 수백 그루이고, 잎은 8만 5천 장의 카드입니다. 모델 파일도 텍스처도 없이 배치표 네 개와 셰이더로만 그립니다.',
    'Shadow Map도 후처리도 쓰지 않습니다. 층과 층 사이의 어둠은 배치할 때 미리 계산해 카드에 적어 두고, 화면은 Render Pass 하나로 끝납니다.',
  ],
  cover: weather,
  gpu,
  prepare: [
    {
      title: '숲을 심는다',
      where: 'Worker',
      when: '한 번',
      text: ['키가 다른 일곱 층을 관중석처럼 뒤로 갈수록 높게 심고, 그 앞에 큰 나무와 야자를 세웁니다. 난수의 씨앗을 정해 두어 언제 열어도 같은 숲입니다. 계산이 길어 Web Worker에서 하고, 그동안 화면은 셰이더를 컴파일합니다.'],
      code: [{ source: PLANTS, from: 'export function hull(', to: 'return (37.5', note: '숲 전체의 윤곽 높이입니다 (TypeScript).' }],
    },
    {
      title: '보이지 않을 잎을 버린다',
      where: 'Worker',
      when: '한 번',
      text: ['잎마다 카메라가 갈 수 있는 범위의 세 시점으로 광선을 쏩니다. 어디서 보아도 다른 나무의 머리에 가리는 카드는 버퍼에 넣지 않습니다. 카메라의 범위가 정해진 장면이라 할 수 있는 일입니다.'],
      code: [{ source: PLANTS, from: 'if (VIEWPOINTS.every(', to: '})) continue;', note: '세 시점에서 모두 가리면 버립니다 (TypeScript).' }],
    },
    {
      title: '해와 하늘이 보이는 몫을 구한다',
      where: 'Worker',
      when: '한 번',
      text: ['남은 카드마다 해 쪽으로 셋, 하늘 쪽으로 넷의 광선을 쏘아 막히지 않은 비율을 적습니다. 숲도 해도 움직이지 않으므로 한 번만 구하면 됩니다.'],
    },
    {
      title: '앞에서 뒤로 정렬해 올린다',
      where: 'Worker → GPU',
      when: '한 번',
      text: ['가까운 카드부터 그리면 뒤의 카드는 Depth Test에서 걸러져 겹쳐 칠하는 일이 줄어듭니다. 배열은 복사하지 않고 소유권만 넘겨(Transferable) 받아 Storage Buffer 넷에 씁니다.'],
      fills: ['rainforest plants', 'rainforest cards', 'rainforest vines', 'rainforest lobes'],
      code: [{ source: SCENE, from: 'for (const key of [', to: 'this.made.push(buffer);', note: '배열 넷을 그대로 올립니다 (TypeScript).' }],
    },
    {
      title: '기본 도형만 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['원통, 판, 구 몇 개가 정점의 전부입니다. 줄기의 굽음, 뿌리, 가지, 잎의 휨은 모두 Vertex Shader가 배치표의 값으로 짓습니다.'],
      fills: ['cylinder vertices', 'cylinder indices', 'plane vertices', 'plane indices', 'sphere vertices', 'sphere indices'],
    },
    {
      title: '시각을 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['바람과 물결을 움직이는 시각 하나만 재질마다 새로 씁니다. 배치표는 다시 건드리지 않습니다.'],
      fills: ['material leaves', 'material fronds', 'material water'],
    },
  ],
  stages: [
    {
      id: 'wood',
      title: 'Instanced Trunks와 Branches',
      text: ['원통 하나를 Instance 번호마다 다르게 휘고 부풀려 줄기를 만듭니다. 밑동은 판자처럼 뻗은 뿌리로 퍼지고, 가지는 위로 솟았다가 제가 받칠 잎 뭉치의 가운데까지 휘어 들어갑니다. 이 단계부터는 빛을 고르게 두고 모양만 봅니다.'],
      after: wood,
      why: [
        {
          title: '가지는 어떻게 고르게 퍼지나',
          formula: [tex`\theta_k = 2.39996 \, k + 6.28 \, s , \quad \mathbf{P}(u) = (1-u)^2 \, \mathbf{a} + 2u(1-u) \, \mathbf{b} + u^2 \, \mathbf{c}`],
          symbols: [
            { tex: tex`\theta_k`, code: 'const turn', means: 'k번째 가지가 뻗는 방향' },
            { tex: '2.39996', code: '2.39996', means: 'Golden Angle (137.5°)' },
            { tex: 's', code: 'p.seed', means: '나무마다 다른 난수' },
            { tex: tex`\mathbf{b}`, code: 'let b', means: '위로 솟게 당기는 제어점' },
          ],
          text: ['Golden Angle씩 돌리면 몇 개를 놓든 앞의 가지와 겹치지 않고 빈 곳을 메웁니다. 실제 식물의 잎차례에서 보이는 각이기도 합니다. 가지의 휨은 2차 Bézier 곡선 하나면 충분하고, 미분한 접선 둘레로 원을 세워 원통을 두릅니다.'],
        },
      ],
      resources: [PLANT, LOBE, { label: 'cylinder vertices', use: 'read', holds: '원통의 정점. 줄기와 가지가 함께 쓴다' }, FRAME, COLOR, DEPTH],
      code: [
        { source: FOREST, from: 'fn plantAt(', to: 'return p;', note: 'Vertex Shader: 배치표에서 식물 하나를 읽습니다.' },
        { source: PLANTS, from: 'const turn = k * 2.39996', to: 'const reachOut =', note: 'k번째 잎 뭉치가 놓이는 쪽입니다 (TypeScript, Worker).' },
        { source: FOREST, from: 'let a = trunkLine(p, l.start);', to: 'let tangent = normalize((b - a)', note: 'Vertex Shader: 잎 뭉치까지 가는 가지의 중심선입니다.' },
        { source: FOREST, fn: 'bark', note: 'Fragment Shader: 마디 고리, 갈라진 껍질, 이끼를 Noise로 그립니다.' },
      ],
      related: [JARZYNSKI, IQ_WARP],
    },
    {
      id: 'cores',
      title: 'Crown Cores',
      text: ['잎을 붙이기 전에 나무 머리를 크기가 다른 뭉치 열 개 남짓으로 나누고, 뭉치마다 어두운 타원체를 하나씩 채웁니다. 뭉치 사이가 패여 머리에 굴곡이 생기고, 잎 틈으로 뒤쪽 하늘이 새지 않고, 그늘진 속 잎이 보이는 것처럼 됩니다.'],
      before: wood,
      after: cores,
      why: [
        {
          title: '왜 잎만으로 채우지 않나',
          formula: [tex`\mathbf{w} = \mathbf{c} + 0.74 \, b \, (\mathbf{d} \circ \mathbf{r}) , \quad \mathbf{n} \propto \frac{\mathbf{d}}{\mathbf{r}}`],
          symbols: [
            { tex: tex`\mathbf{d}`, code: 'let d', means: '구 위의 방향' },
            { tex: '0.74', code: 'CORE', means: '잎 뭉치에 대한 덩이의 크기' },
            { tex: 'b', code: 'bump', means: '겉을 울퉁불퉁하게 하는 값' },
          ],
          text: ['속이 꽉 차 보일 만큼 카드를 겹치면 같은 픽셀을 수십 번 칠하게 됩니다. 불투명한 덩이 하나가 그 일을 대신하고, 먼저 Depth를 채워 뒤쪽 카드까지 걸러 줍니다. 타원체의 Normal은 방향을 반지름으로 나눠 얻습니다. 곱하면 납작한 쪽이 옆을 보게 되어 틀립니다.'],
        },
      ],
      resources: [LOBE, { label: 'sphere vertices', use: 'read', holds: '낮은 단계로 나눈 구' }, COLOR, DEPTH],
      code: [{ source: FOREST, from: 'let d = normalize(v.position);', to: 'out.n = d /', note: 'Vertex Shader: 구를 잎 뭉치의 속으로 만듭니다.' }],
    },
    {
      id: 'cards',
      title: 'Leaf Cards',
      text: ['잎 뭉치의 겉면에 사각형을 뿌립니다. 셋 중 하나는 안쪽에 들여 두 겹으로 보이고, 몇은 밖으로 삐져나와 윤곽을 흐트러뜨립니다. 카드 한 장이 잎 하나가 아니라 잔가지 하나의 몫입니다. 그림은 자르기 전의 사각형입니다.'],
      before: cores,
      after: cards,
      why: [
        {
          title: '왜 카메라를 똑바로 보게 하지 않나',
          formula: [tex`\mathbf{n} = \text{normalize}\left( 0.75 \, \mathbf{v} + 0.55 \, \mathbf{o} + 0.75 \, \mathbf{r} \right)`],
          symbols: [
            { tex: tex`\mathbf{v}`, code: 'toCam', means: '카메라 쪽 방향' },
            { tex: tex`\mathbf{o}`, code: 'c1.xyz', means: '나무 머리의 바깥 방향' },
            { tex: tex`\mathbf{r}`, code: '(r * 2.0 - 1.0)', means: '카드마다 다른 난수' },
          ],
          text: ['모두 카메라를 보면 납작한 스티커처럼 보이고 고개를 돌릴 때 잎이 함께 돕니다. 모두 바깥을 보면 옆을 향한 카드가 가는 선으로 줄어 머리의 가장자리가 비어 보입니다. 셋을 섞으면 넓게 덮으면서도 각이 흩어집니다.'],
        },
      ],
      resources: [CARD, { label: 'plane vertices', use: 'read', holds: '사각형 한 장. Instancing으로 8만 번 넘게 그린다' }, { label: 'material leaves', use: 'read', holds: '시각, 바람, 잎 색' }, COLOR, DEPTH],
      code: [{ source: FOREST, from: 'let c0 = cardsBuffer', to: 'let world = pos +', note: 'Vertex Shader: 카드의 방향, 기울기, 바람입니다.' }],
      related: [GRASS_GEMS, CRYSIS_VEGETATION],
    },
    {
      id: 'leaves',
      title: 'Procedural Alpha Test',
      text: ['Fragment Shader가 카드 안에 잎을 식으로 그리고 바깥 픽셀을 버립니다. 모양은 겹잎, 모여 난 잎, 잔잎, 갈라진 넓은 잎, 잔가지의 다섯 가지입니다. 야자 잎과 덩굴도 같은 방법으로 자릅니다.'],
      before: cards,
      after: leaves,
      why: [
        {
          title: '잎 여러 장을 어떻게 한 번에 그리나',
          formula: [tex`\Delta \theta = \theta - \frac{2 \pi}{n} \, \text{round}\left( \frac{n \, \theta}{2 \pi} \right) , \quad \left( \frac{q_x - 0.54 \, \ell}{0.46 \, \ell} \right)^2 + \left( \frac{q_y}{0.17} \right)^2 \le 1`],
          symbols: [
            { tex: tex`\Delta \theta`, code: 'let da', means: '가장 가까운 잎의 축에서 벗어난 각' },
            { tex: 'n', code: 'let n', means: '둘러 난 잎의 수 6~8' },
            { tex: tex`\ell`, code: 'let len', means: '그 잎의 길이' },
          ],
          text: ['여덟 장을 하나씩 검사하는 대신, 각도를 접어 픽셀을 가장 가까운 잎 한 장의 좌표로 옮깁니다(Domain Repetition). 그러면 타원 하나를 검사하는 값으로 모든 잎이 그려집니다. 텍스처가 없으니 다가가도 흐려지지 않습니다.'],
        },
        {
          title: '왜 반투명이 아니라 버리기인가',
          text: ['Alpha Blending은 뒤에서 앞으로 정렬해야 하고 Depth에 남길 수 없습니다. 픽셀을 버리면(discard) 순서와 상관없이 Depth가 맞고, 앞에서 뒤로 그리는 이점도 살아 있습니다. 대신 가장자리는 픽셀 단위로 잘립니다.'],
        },
      ],
      resources: [CARD, VINE, PLANT, COLOR, DEPTH],
      code: [
        { source: FOREST, from: '// 가지 끝에 모여 난 넓은 잎', to: 'return vec3f(step(e, 1.0), smoothstep(0.045', note: 'Fragment Shader: 모여 난 잎입니다.' },
        { source: FOREST, from: 'let count = 9.0', to: 'if (finger <', note: 'Fragment Shader: 야자의 작은잎을 가릅니다.' },
      ],
    },
    {
      id: 'light',
      title: 'Precomputed Sun과 Sky Visibility',
      text: ['Worker가 카드에 적어 둔 두 값으로 빛을 나눕니다. 위층의 나무가 아래층에 드리우는 그늘이 생기면서 납작하던 숲이 층으로 갈라집니다.'],
      before: leaves,
      after: lit,
      buffers: [shot('sun', '해가 보이는 몫'), shot('sky', '하늘이 보이는 몫')],
      why: [
        {
          title: '두 값을 어떻게 쓰나',
          formula: [tex`L = 0.42 \, \left( 0.45 + 0.55 \, h \right) \left( 0.28 + 0.72 \, V_{\text{sky}} \right) + 1.1 \, S \, V_{\text{sun}}`],
          symbols: [
            { tex: tex`V_{\text{sun}}`, code: 'light.x', means: '해 쪽 광선 셋 가운데 막히지 않은 비율' },
            { tex: tex`V_{\text{sky}}`, code: 'light.y', means: '하늘 쪽 광선 넷 가운데 막히지 않은 비율' },
            { tex: 'S', code: 'let sun', means: '해를 향한 정도. 0.25를 더해 등진 잎도 조금 밝다' },
            { tex: 'h', code: 'nn.y * 0.5 + 0.5', means: '위를 볼수록 1' },
          ],
          text: [
            '앞의 항은 사방의 하늘빛, 뒤의 항은 해의 직사광입니다. Ambient Occlusion과 그림자를 따로 가진 셈이라, 그늘에서도 하늘이 트인 곳은 덜 어둡습니다.',
            '카드 전체가 값 하나를 쓰므로 그림자의 경계는 카드 크기만큼 거칩니다. 나뭇잎 그림자에서는 그 거친 경계가 자연스럽고, Shadow Map을 그리는 비용과 가장자리의 떨림이 모두 사라집니다.',
          ],
        },
        {
          title: '왜 어두운 곳의 색을 바꾸나',
          text: ['초록에 밝기만 곱하면 그늘이 검게 죽습니다. 종류마다 어두운 색과 밝은 색을 따로 정해 섞어서, 그늘은 차고 짙은 초록, 볕은 따뜻한 연두가 됩니다.'],
        },
      ],
      resources: [CARD, VINE, PLANT, COLOR],
      code: [
        { source: PLANTS, from: 'const sunAt =', to: 'return seen / 4;', note: '막히지 않은 광선의 비율입니다 (TypeScript, Worker).' },
        { source: FOREST, fn: 'lightOf', note: 'Vertex Shader가 넘긴 두 값으로 빛을 구합니다.' },
        { source: FOREST, fn: 'foliage', note: '그늘과 볕의 색을 섞습니다.' },
      ],
    },
    {
      id: 'haze',
      title: 'Haze',
      text: ['숲의 안쪽과 낮은 곳에 옅은 공기를 섞고, 물 건너에 우림을 한 겹 더, 그 너머에 안개 낀 산을 둡니다. 물 건너의 우림은 앞 숲의 배치표를 옆으로 밀어 다시 그린 것이라 버퍼가 늘지 않습니다. 작게 보이니 잎은 네 장에 한 장만 크게 그리고, 안개를 더 짙게 입힙니다.'],
      before: lit,
      after: haze,
      why: [
        {
          title: '안개의 양은 어떻게 정하나',
          formula: [tex`a = 0.015 + 0.1 \, \text{clamp}\left( \frac{-44 - z}{20}, \, 0, \, 1 \right) \left( 0.45 + 0.55 \, e^{-y / 9} \right)`],
          symbols: [
            { tex: 'z', code: 'world.z', means: '월드의 깊이. 숲은 -44에서 시작한다' },
            { tex: tex`e^{-y / 9}`, code: 'let low', means: '높이 9m마다 옅어지는 정도' },
          ],
          text: ['공기는 원래 거리에 따라 지수로 쌓입니다. 하지만 숲의 두께가 20m뿐이라 실제 비율로는 차이가 보이지 않습니다. 숲의 앞면을 0으로 두고 뒷면까지의 깊이로 다시 잰, 과장한 안개입니다.'],
        },
      ],
      resources: [CARD, FRAME, COLOR],
      code: [{ source: FOREST, fn: 'finish', note: '모든 재질이 마지막에 부르는 함수입니다.' }],
      related: [IQ_FOG],
    },
    {
      id: 'mirror',
      title: 'Planar Reflection',
      text: ['같은 숲과 땅을 위아래로 뒤집어 물 밑에 한 번 더 그립니다. 뒤집은 숲은 진짜 정점이라 시선을 옮겨도 정확한 자리에 비칩니다.'],
      before: haze,
      after: mirror,
      why: [
        {
          title: '왜 뒤집기만 하면 되나',
          formula: [tex`\mathbf{w}' = (w_x + \delta, \, -w_y, \, w_z)`],
          symbols: [
            { tex: tex`-w_y`, code: 'p.y = -w.y', means: '물 높이가 0이므로 부호만 바꾼다' },
            { tex: tex`\delta`, code: 'let wob', means: '물결에 일렁이는 가로 이동' },
          ],
          text: [
            '거울에 비친 점은 거울 면의 반대쪽 같은 거리에 있는 것처럼 보입니다. 물이 평평하므로 y의 부호만 바꾸면 됩니다. 텍스처에 따로 그리지 않아 해상도를 잃지 않고 Render Pass도 늘지 않습니다. 대신 그리는 정점이 두 배이므로, 물 밑의 카드는 절반만 25% 크게 그립니다.',
          ],
        },
        {
          title: '물가에 틈이 생기지 않게 하려면',
          formula: [tex`\delta = A(y, t) \, \text{smoothstep}(0.1, \, 5, \, w_y)`],
          symbols: [
            { tex: 'A(y, t)', code: 'let wob', means: '높이와 시각에 따라 바뀌는 일렁임' },
            { tex: tex`\text{smoothstep}`, code: 'smoothstep(0.1, 5.0, w.y)', means: '물 높이에서 0, 5m 위에서 1' },
          ],
          text: ['비친 그림을 통째로 흔들면 땅과 비친 땅이 물 높이에서 어긋나 틈이 벌어집니다. 실제 물에서도 물가에 닿은 것은 제자리에 비치고, 물에서 먼 것일수록 크게 흔들립니다. 높이에 따라 흔들림을 키우면 두 그림이 만나는 선은 늘 붙어 있습니다.'],
        },
      ],
      resources: [CARD, PLANT, VINE, { label: 'material leaves mirror', use: 'read', holds: '같은 재질에 mirror = 1, 두 장에 한 장만' }, COLOR, DEPTH],
      code: [{ source: FOREST, fn: 'finishWorld', note: 'Vertex Shader: 물 밑으로 뒤집습니다.' }],
    },
    {
      id: 'final',
      title: 'Water Surface',
      text: ['뒤집힌 숲 위에 반투명한 물 판을 덮습니다. 비스듬히 보는 먼 물은 거울처럼 비치고, 발밑으로 올수록 물빛이 섞입니다. 앞쪽에 가로로 긴 잔물결이 반짝입니다.'],
      before: mirror,
      after: final,
      why: [
        {
          title: '물이 덮는 비율은',
          formula: [tex`\alpha = \text{mix}\left( 0.3, \, 0.04, \, (1 - c)^2 \right)`],
          symbols: [
            { tex: 'c', code: 'let c', means: '시선이 물을 내려다보는 정도. 물결만큼 흔든다' },
            { tex: tex`\alpha`, code: 'alpha', means: '물빛이 비침을 덮는 비율' },
          ],
          text: ['Fresnel을 거꾸로 쓴 셈입니다. 비친 그림이 이미 아래에 그려져 있으니, 반사가 강한 각에서는 물 판을 투명하게 합니다. 실제 물은 똑바로 내려다보면 2%만 반사하지만, 여기서는 가장 많이 덮어도 30%입니다. 고요한 거울 같은 물을 원해 고른 값입니다.'],
        },
        {
          title: '먼 물결은 왜 자글거리지 않나',
          formula: [tex`f = \text{smoothstep}\left( 0.6, \, 0.12, \, \frac{|\mathbf{k}|}{2 \pi} \, w_{\text{px}} \right)`],
          symbols: [
            { tex: tex`|\mathbf{k}|`, code: 'length(k)', means: '물결이 촘촘한 정도 (Wave Number)' },
            { tex: tex`w_{\text{px}}`, code: 'foot', means: '픽셀 하나가 물 위에서 덮는 길이' },
          ],
          text: ['파장이 픽셀 두 개보다 짧아지면 표본이 물결을 따라가지 못해 엉뚱한 무늬가 생깁니다(Aliasing). 그 전에 물결 겹마다 세기를 줄여 0으로 만듭니다.'],
        },
      ],
      resources: [{ label: 'material water', use: 'read', holds: '시각, 비침과 물결의 세기' }, { label: 'scene msaa color', use: 'both', holds: '이미 그린 비침 위에 Alpha Blending으로 덮는다' }, { label: 'scene depth', use: 'read', holds: '물 앞의 풀밭과 사람을 가리지 않게 검사만 한다' }],
      code: [
        { source: FOREST, fn: 'rippleSlope', note: 'Fragment Shader: Sine 다섯 겹의 기울기입니다.' },
        { source: FOREST, from: 'let c = clamp(-v.y', to: 'alpha = max(alpha, glint', note: 'Fragment Shader: 덮는 비율과 반짝임입니다.' },
      ],
    },
    {
      id: 'weather',
      title: 'Rain, Ripples와 Mist',
      text: ['고요한 장면에 빗줄기와 튀는 물방울, 퍼지는 물결, 흐르는 물안개를 얹습니다. 물리를 푸는 것이 아니라 비 오는 느낌만 내는 이펙트입니다. 사람이 받쳐 든 잎 아래로는 비가 떨어지지 않습니다.'],
      before: final,
      after: weather,
      why: [
        {
          title: '빗방울을 어떻게 기억하지 않고 떨어뜨리나',
          formula: [tex`f = \text{fract}\left( \frac{t \, v}{H} + r \right) , \quad y = H \, (1 - f)`],
          symbols: [
            { tex: 'f', code: 'let fall', means: '떨어진 정도 0~1' },
            { tex: 'H', code: 'let height', means: '빗줄기가 시작하는 높이. 멀수록 높다' },
            { tex: 't', code: 'material.clock', means: '시각' },
          ],
          text: ['방울의 자리와 속도는 Instance 번호의 Hash에서 나오고, 시각을 높이로 나눈 나머지가 지금 높이입니다. 저장하고 갱신할 상태가 없어 Compute Pass도 버퍼도 필요 없습니다.'],
        },
        {
          title: '물결은 어떻게 퍼지나',
          formula: [tex`g = \sum_i \frac{\mathbf{d}_i}{|\mathbf{d}_i|} \, \sin(52 \, o_i) \, e^{-190 \, o_i^2} \, (1 - a_i)^2 , \quad o_i = \frac{|\mathbf{d}_i| - 0.95 \, a_i \, s}{s}`],
          symbols: [
            { tex: tex`\mathbf{d}_i`, code: 'let d', means: '방울이 떨어진 자리에서 픽셀까지' },
            { tex: 'a_i', code: 'let age', means: '떨어진 뒤 지난 정도 0~1' },
            { tex: 'o_i', code: 'let off', means: '퍼지는 고리에서 벗어난 거리' },
            { tex: 's', code: 'size', means: '격자 한 칸의 크기' },
          ],
          text: ['물을 격자로 나눠 칸마다 방울 하나를 떨어뜨립니다. 픽셀은 이웃한 아홉 칸만 보면 되고, 고리는 커지면서 옅어집니다. 크기가 다른 격자 둘을 겹쳐 줄 맞춘 자국을 지웁니다.'],
        },
      ],
      resources: [{ label: 'material water', use: 'read', holds: '시각, 비와 물결과 안개의 세기' }, FRAME, COLOR, { label: 'scene depth', use: 'read', holds: '숲과 사람 뒤로 가는 빗줄기를 거른다' }],
      code: [
        { source: FOREST, from: '// 시작 자리에서 숲 앞까지, 멀수록', to: 'if (distance(foot.xz, CANOPY.xz)', note: 'Vertex Shader: 빗줄기의 자리입니다.' },
        { source: FOREST, fn: 'rainRings', note: 'Fragment Shader: 퍼지는 고리의 기울기입니다.' },
        { source: FOREST, fn: 'mistAt', note: 'Fragment Shader: 옆으로 흐르는 안개의 짙기입니다.' },
      ],
      related: [IQ_WARP],
    },
  ],
  credits: [],
};
