import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { CRYSIS_VEGETATION, IQ_FBM, IQ_WARP } from '../../../lib/techPage/references';
import palmGeometry from '../graphics/gpu/palmGeometry.ts?raw';
import palm from '../graphics/gpu/palmMaterial.ts?raw';
import scene from '../graphics/gpu/shoreGpuScene.ts?raw';
import shore from '../graphics/gpu/shoreMaterial.ts?raw';
import terrain from '../graphics/gpu/terrain.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('tropical-shore');
const DIR = 'src/content/tropical-shore/graphics/gpu';
const SHORE = source(`${DIR}/shoreMaterial.ts`, shore);
const TERRAIN = source(`${DIR}/terrain.ts`, terrain);
const PALM = source(`${DIR}/palmMaterial.ts`, palm);
const TREE = source(`${DIR}/palmGeometry.ts`, palmGeometry);
const SCENE = source(`${DIR}/shoreGpuScene.ts`, scene);
const tex = String.raw;

const coords = shot('coords', '해안선 좌표');
const normal = shot('normal', '언덕의 Normal');
const base = shot('base', '바탕색');
const waves = shot('waves', '파도의 면');
const painted = shot('painted', '거품까지');
const palms = shot('palms', '야자숲');
const final = shot('final', '완성 화면');

const PLANE = { label: 'shore plane vertices', use: 'read', holds: '1.5m 간격의 판. Position만 있다' } as const;
const GROUND = { label: 'material shore ground', use: 'read', holds: '시각, 파도의 간격과 빠르기, 색 여덟 가지' } as const;
const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라의 View Projection 행렬' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: '화면 색. 표본 네 개' } as const;
const DEPTH = { label: 'scene depth', use: 'both', holds: '언덕과 야자가 서로 가리게 하는 Depth' } as const;

export const tropicalShoreTech: TechPage = {
  content: 'tropical-shore',
  title: '유화 속 해변',
  intro: [
    '숲 위에서 파도가 부서지는 해변을 내려다보는 그림입니다. 바다, 거품, 모래, 언덕이 모두 판 하나이고, 색은 Fragment Shader가 자리를 보고 칠합니다.',
    '빛을 계산해 색을 얻는 대신 화가처럼 색을 정해 두고 얹습니다. 그래서 물리적인 물이 아니라 그림에 가깝고, 텍스처는 한 장도 쓰지 않습니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '판을 잘게 나눠 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['420m × 360m의 판을 1.5m 간격으로 나눈 정점 6만 7천 개입니다. 언덕의 높이는 담지 않습니다. 높이는 Vertex Shader가 식으로 구하므로, 언덕을 바꿔도 다시 올릴 것이 없습니다.'],
      fills: ['shore plane vertices', 'shore plane indices'],
      code: [{ source: SCENE, from: 'const plane = planeGeometry(', to: 'const plane = planeGeometry(', note: '판을 만듭니다 (TypeScript).' }],
    },
    {
      title: '야자 한 그루를 짓는다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['줄기와 처진 잎 열두 장을 코드로 짓습니다. 정점의 Color 자리에는 색이 아니라 부위, 잎의 방위, 잎을 따라간 길이, 가로 자리를 적습니다. Fragment Shader가 이 값으로 잎을 가르고 칠합니다.'],
      fills: ['palm vertices', 'palm indices'],
      code: [{ source: TREE, from: 'const rise = length *', to: 'colors.push(azimuth', note: '솟았다가 처지는 잎의 리본입니다 (TypeScript).' }],
    },
    {
      title: '시각을 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['파도를 움직이는 것은 시각 4 B뿐입니다. 걷는 사람은 CPU가 자리와 다리의 각을 구해 물체의 행렬로 보냅니다.'],
      fills: ['material shore ground', 'object uniforms'],
    },
  ],
  stages: [
    {
      id: 'coords',
      title: 'Shoreline Coordinates',
      text: ['가장 먼저 월드의 자리를 해안선에 맞춘 좌표로 바꿉니다. u는 해안선을 따라간 길이, v는 바다에서 뭍으로 들어간 거리입니다. 흰 선이 v = 0인 물가이고 칸은 10m입니다. 이 그림만 언덕을 낮췄습니다.'],
      after: coords,
      why: [
        {
          title: '왜 좌표부터 돌리나',
          formula: [tex`u = x \cos \alpha - z \sin \alpha , \quad v = z \cos \alpha + x \sin \alpha + v_0`],
          symbols: [
            { tex: tex`\cos \alpha`, code: 'SH_COS', means: '해안선이 기운 각의 Cosine' },
            { tex: tex`x`, code: 'p.x', means: '월드의 가로 자리' },
          ],
          text: ['파도는 물가에서의 거리로, 젖은 모래는 물이 닿는 선에서의 거리로 정해집니다. 처음에 한 번 돌려 두면 뒤의 모든 식이 v 하나를 비교하는 일이 됩니다. 땅과 야자가 같은 함수를 쓰므로 야자가 물에 심기는 일도 없습니다.'],
        },
      ],
      resources: [PLANE, FRAME, COLOR],
      code: [{ source: TERRAIN, fn: 'rsCoords', note: '월드 자리를 해안선 좌표로 바꿉니다.' }],
    },
    {
      id: 'terrain',
      title: 'Procedural Terrain',
      text: ['Vertex Shader가 판을 들어 올려 숲 언덕을 만듭니다. 해변은 높이 0이고, 가운데가 V자로 열려 모래길이 숲으로 이어집니다. 색은 Normal입니다.'],
      before: coords,
      after: normal,
      why: [
        {
          title: '언덕의 높이는 어떻게 짜나',
          formula: [tex`h = r \left( 2 + 4 \, N_1 + 1.5 \, N_2 + 14 \sum_i a_i \, e^{-\left( \frac{u - u_i}{w_i} \right)^2 - \left( \frac{v - v_i}{d_i} \right)^2} + \ldots \right)`],
          symbols: [
            { tex: 'r', code: 'rise', means: '숲 가장자리에서 0, 30m 안쪽에서 1' },
            { tex: 'N_1', code: 'mound', means: '크게 굽이치는 fBm Noise' },
            { tex: 'N_2', code: 'knoll', means: '작은 굴곡의 fBm Noise' },
            { tex: '14', code: '14.0 * domes', means: '손으로 자리를 정한 Gaussian 둔덕 다섯' },
          ],
          text: ['Noise만으로는 언덕이 어디에 설지 고를 수 없습니다. 구도에 필요한 큰 둔덕은 Gaussian으로 자리를 정해 놓고, Noise는 그 위의 자연스러운 굴곡만 맡습니다. Gaussian은 끝이 0으로 부드럽게 사라져 이음매가 생기지 않습니다.'],
        },
        {
          title: 'Normal은 어떻게 구하나',
          formula: [tex`\mathbf{n} \propto \left( h(x - e) - h(x + e), \, 2e, \, h(z - e) - h(z + e) \right)`],
          symbols: [{ tex: 'e', code: 'let e', means: '높이를 견주는 간격 0.7m' }],
          text: ['식이 길어 미분을 손으로 풀기 어렵습니다. 양옆의 높이를 재서 빼면(Central Difference) 식이 바뀌어도 그대로 쓸 수 있습니다. 정점마다 높이를 네 번 더 계산하지만 픽셀이 아니라 정점이라 부담이 작습니다.'],
        },
      ],
      resources: [PLANE, GROUND, FRAME, COLOR, DEPTH],
      code: [
        { source: TERRAIN, fn: 'rsHeight', note: 'Vertex Shader: 언덕의 높이입니다.' },
        { source: TERRAIN, fn: 'rsNormal', note: 'Vertex Shader: 이웃 높이의 차이로 Normal을 구합니다.' },
      ],
      related: [IQ_FBM],
    },
    {
      id: 'base',
      title: 'Base Colors',
      text: ['바다는 물가에서 멀어질수록 짙은 남색이 되고, 물이 막 빠진 자리에는 주황빛 젖은 모래가 남습니다. 숲 바닥은 해를 받는 정도와 Noise로 잎 뭉치처럼 얼룩지게 칠합니다.'],
      before: normal,
      after: base,
      why: [
        {
          title: '물가는 왜 직선이 아닌가',
          formula: [tex`f(u, t) = 2.4 + 1.5 \sin(0.5 t + 0.12 u) + 0.8 \sin(0.93 t + 0.31 u + 1.3) + 2 (N - 0.5)`],
          symbols: [
            { tex: 'f', code: 'fn rsSwash', means: '밀려온 물이 닿는 v' },
            { tex: 'N', code: 'fbm3', means: '천천히 변하는 fBm Noise' },
          ],
          text: ['박자가 맞아떨어지지 않는 두 Sine을 더하면(0.5와 0.93) 되풀이가 눈에 띄지 않습니다. u를 위상에 넣어 물이 해변을 따라 비스듬히 차오릅니다. 바다와 뭍은 이 선 하나로 갈리고, 젖은 모래 띠도 이 선을 따라다닙니다.'],
        },
      ],
      resources: [GROUND, COLOR],
      code: [
        { source: SHORE, fn: 'rsSwash', note: 'Fragment Shader: 물이 닿는 선입니다.' },
        { source: SHORE, from: 'let band = smoothstep(front + 0.1', to: 'col = mix(sand, wetCol', note: 'Fragment Shader: 젖은 모래 띠입니다.' },
      ],
    },
    {
      id: 'waves',
      title: 'Wave Bands',
      text: ['큰 파도 둘이 엇갈려 밀려옵니다. 물은 끝까지 평평한 판이고, 마루 앞의 어두운 면과 햇빛이 비치는 얇은 청록 띠를 칠해 솟은 것처럼 보이게 합니다.'],
      before: base,
      after: waves,
      why: [
        {
          title: '파도 하나는 어떻게 태어나고 사라지나',
          formula: [tex`s = \text{fract}(0.045 \, t + 0.5 \, k) , \quad x = d - \text{mix}(4.8 L, \, 0.35 L, \, s) - \delta(u)`],
          symbols: [
            { tex: 's', code: 'let s', means: '파도 하나의 삶 0~1' },
            { tex: 'd', code: 'd - (crestD', means: '물가에서 바다로 나간 거리' },
            { tex: 'L', code: 'size * 4.8', means: '파도의 간격 13m' },
            { tex: tex`\delta(u)`, code: 'let slant', means: '마루를 비스듬히 휘는 값' },
            { tex: 'x', code: 'let x', means: '마루에서 잰 거리. 이 값 하나로 면, 마루, 거품이 정해진다' },
          ],
          text: [
            'fract로 0에서 1을 되풀이하면 파도 둘이 끝없이 이어집니다. 다시 0으로 돌아가는 순간이 보이지 않게, 처음과 끝에서 세기(amp)를 0으로 줄입니다.',
            '정점을 들어 올리는 진짜 파도 대신 칠만 한 것은, 높은 데서 내려다보는 고정 시점이라 솟은 높이가 거의 보이지 않기 때문입니다. 눈에 읽히는 것은 마루 앞의 그늘과 하얀 거품입니다.',
          ],
        },
      ],
      resources: [GROUND, COLOR],
      code: [{ source: SHORE, from: 'let s = fract(t * 0.045', to: 'ridge +=', note: 'Fragment Shader: 마루의 자리와 면의 밝기입니다.' }],
    },
    {
      id: 'foam',
      title: 'Ridged Noise Foam',
      text: ['마루에는 두꺼운 거품이 말려 부서지고, 뒤로는 그물처럼 갈라진 거품이 해변까지 퍼집니다. 물가에는 얇은 물막의 거품 줄이 겹쳐 밀려옵니다.'],
      before: waves,
      after: painted,
      buffers: [shot('foam', '거품의 양')],
      why: [
        {
          title: '그물 무늬는 어디서 나오나',
          formula: [tex`r = 1 - |2N - 1| , \quad \text{web} = \text{smoothstep}(0.8, \, 0.95, \, r)`],
          symbols: [
            { tex: 'r', code: 'let r1', means: '능선 값. N이 0.5인 곳에서 1' },
            { tex: tex`\text{web}`, code: 'let web', means: '거품 줄' },
          ],
          text: ['부드러운 Noise에서 값이 정확히 0.5인 곳은 지도의 등고선처럼 구불구불 이어진 선입니다. 절댓값으로 접으면 그 선이 뾰족한 능선이 되고, 꼭대기만 남기면 서로 이어진 가는 줄이 됩니다. 거품이 갈라지며 남기는 모양과 닮았습니다. 크기가 다른 두 겹을 더해 굵은 줄 사이에 잔 줄을 넣습니다.'],
        },
      ],
      resources: [GROUND, COLOR],
      code: [
        { source: SHORE, from: 'let r1 = 1.0', to: 'foam += band * web', note: 'Fragment Shader: 그물처럼 갈라진 거품입니다.' },
        { source: SHORE, from: 'let crack = smoothstep(', to: 'foam += smoothstep(crestW', note: 'Fragment Shader: 부서지는 마루입니다.' },
      ],
      related: [IQ_WARP],
    },
    {
      id: 'palms',
      title: 'Hash Instancing',
      text: ['야자 한 그루를 2,520번 그립니다. 자리도 키도 방향도 CPU가 정하지 않고, Vertex Shader가 Instance 번호로 만든 난수로 정합니다. 잎은 넓은 리본이고, Fragment Shader가 빗살처럼 파냅니다.'],
      before: painted,
      after: palms,
      buffers: [shot('ribbons', '파내기 전의 리본')],
      why: [
        {
          title: '자리를 왜 버퍼에 담지 않나',
          formula: [tex`u_c = u_0 + 2.2 \, (c + 0.1 + 0.8 \, a_x) , \quad v_c = v_0 + 2.2 \, (r + 0.1 + 0.8 \, a_y)`],
          symbols: [
            { tex: 'c', code: 'let ci', means: '격자의 가로 칸. 번호를 70으로 나눈 나머지' },
            { tex: 'r', code: 'let ri', means: '격자의 세로 칸' },
            { tex: 'a', code: 'let a', means: '칸마다 다른 Hash 값 셋' },
          ],
          text: [
            '완전히 무작위로 뿌리면 뭉친 곳과 빈 곳이 생깁니다. 격자의 칸마다 하나씩 두고 칸 안에서만 흔들면(Jittered Grid) 고르면서도 줄이 보이지 않습니다.',
            '물이나 길 위에 걸린 나무는 정점을 모두 화면 밖의 한 점으로 보냅니다. 넓이가 0인 삼각형은 Rasterizer가 버리므로, 몇 그루를 그릴지 CPU가 몰라도 됩니다.',
          ],
        },
      ],
      resources: [{ label: 'palm vertices', use: 'read', holds: 'Position과 부위 표시(Color 자리)' }, { label: 'palm indices', use: 'read', holds: '줄기와 잎을 잇는 삼각형' }, { label: 'material palms', use: 'read', holds: '언덕의 높이와 잎 색' }, FRAME, COLOR, DEPTH],
      code: [
        { source: PALM, from: 'let id = v.instanceIndex;', to: 'if (!ok) {', note: 'Vertex Shader: 번호로 자리를 정하고 심을 수 있는지 봅니다.' },
        { source: PALM, from: 'let tooth = fract(', to: 'if (ka > 0.1', note: 'Fragment Shader: 잎을 빗살로 가릅니다.' },
      ],
      related: [CRYSIS_VEGETATION],
    },
    {
      id: 'final',
      title: 'Canvas Grain',
      text: ['화면의 픽셀 자리를 기준으로 천의 짜임, 알갱이, 가로로 끌린 붓 자국을 곱하고 채도를 조금 낮춥니다. 바다와 모래에 붓질의 결이 생깁니다. 야자에는 입히지 않습니다.'],
      before: palms,
      after: final,
      why: [
        {
          title: '붓 자국은 왜 가로로 길어지나',
          formula: [tex`b = N(0.012 \, x, \, 0.16 \, y) - 0.5 , \quad C' = C \, (1 + 0.16 \, b + 0.03 \, \sin(1.9x) \sin(1.9y) + \ldots)`],
          symbols: [
            { tex: 'b', code: 'let stroke', means: '붓 자국의 세기' },
            { tex: tex`x, y`, code: 'px.x', means: '화면의 픽셀 자리' },
            { tex: tex`C'`, code: 'col *= canvas', means: '결을 입힌 색' },
          ],
          text: ['같은 Noise를 가로로는 천천히, 세로로는 열세 배 빠르게 읽으면 무늬가 가로로 늘어납니다. 월드가 아니라 화면 자리로 읽는 까닭은 캔버스가 장면이 아니라 그림의 것이기 때문입니다. 시점이 고정되어 있어 결이 미끄러지는 문제도 없습니다.'],
        },
      ],
      resources: [GROUND, COLOR],
      code: [{ source: SHORE, from: 'let weave = sin(', to: 'col = mix(vec3f(gray)', note: 'Fragment Shader의 마지막 부분입니다.' }],
    },
  ],
  credits: [],
};
