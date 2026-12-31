import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { CRYSIS_VEGETATION, INSTANCING, IQ_FBM, KARIS, LEARN_SSAO, PCF, PHYS_BLOOM, WALTER } from '../../../lib/techPage/references';
import assembly from '../../../lib/render/shaderAssembly.ts?raw';
import bloom from '../../../lib/shading/post/gpu/bloom.ts?raw';
import ssao from '../../../lib/shading/post/gpu/ssao.wgsl?raw';
import pbr from '../../../lib/shading/wgsl/pbr.wgsl?raw';
import lcd from '../graphics/lcd.ts?raw';
import growth from '../graphics/gpu/growth.ts?raw';
import scene from '../graphics/gpu/overgrownGpuScene.ts?raw';
import types from '../graphics/gpu/overgrownTypes.ts?raw';
import shapes from '../graphics/gpu/shapes.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('overgrown');
const DIR = 'src/content/overgrown/graphics';
const ASSEMBLY = source('src/lib/render/shaderAssembly.ts', assembly);
const BLOOM = source('src/lib/shading/post/gpu/bloom.ts', bloom);
const SSAO = source('src/lib/shading/post/gpu/ssao.wgsl', ssao);
const PBR = source('src/lib/shading/wgsl/pbr.wgsl', pbr);
const LCD = source(`${DIR}/lcd.ts`, lcd);
const GROWTH = source(`${DIR}/gpu/growth.ts`, growth);
const SCENE = source(`${DIR}/gpu/overgrownGpuScene.ts`, scene);
const TYPES = source(`${DIR}/gpu/overgrownTypes.ts`, types);
const SHAPES = source(`${DIR}/gpu/shapes.ts`, shapes);
const tex = String.raw;

const bare = shot('shapes', '모양의 Normal');
const grown = shot('grown', '풀과 잎까지');
const base = shot('base', 'Base Color');
const sun = shot('sun', '해와 둘레 빛');
const shadow = shot('shadow', '그림자까지');
const occlusion = shot('occlusion', 'SSAO까지');
const final = shot('final', '완성 화면');

const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라와 해, 액정이 내는 빛' } as const;
const FOLIAGE = { label: 'material overgrown foliage', use: 'read', holds: '잎의 Roughness, 바람의 시각과 세기' } as const;
const TUFTS = { label: 'overgrown tuft instances', use: 'read', holds: '풀 4,200포기의 행렬과 색' } as const;
const LEAF = { label: 'leaf vertices', use: 'read', holds: '잎 모양 다섯. Position, Normal, 흔들리는 거리' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: 'HDR 색. 표본 네 개' } as const;

export const overgrownTech: TechPage = {
  content: 'overgrown',
  title: '숲이 된 게임기',
  intro: [
    '풀밭에 묻힌 게임기입니다. 돌, 통나무, 버섯, 풀잎까지 모델 파일을 쓰지 않고 코드로 지었습니다.',
    '모양은 단순합니다. 오래된 느낌은 겉면에 번지는 이끼, 촘촘한 풀, 그 사이에 지는 그림자가 만듭니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '모양을 지어 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['돌, 섬, 통나무, 버섯, 게임기의 정점을 코드로 계산해 올립니다. 난수의 씨앗이 정해져 있어 언제 열어도 같은 섬입니다.'],
      fills: ['icosahedron vertices', 'island vertices', 'merged vertices', 'lathe vertices', 'tube vertices', 'extrude vertices', 'case shell vertices'],
    },
    {
      title: '풀과 잎의 자리를 뿌린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['풀 4,200포기와 이끼, 덩굴잎, 덤불의 자리와 방향과 색을 정해 Instance Buffer에 담습니다. 게임기 둘레에는 풀을 더 길게 심어, 놓인 것이 아니라 묻힌 것처럼 보이게 합니다.'],
      fills: ['overgrown tuft instances', 'overgrown moss instances', 'overgrown leaf instances', 'overgrown broad instances', 'overgrown blade instances'],
      code: [{ source: SCENE, from: 'const near = Math.hypot(', to: 'const height = (0.06', note: '게임기에 가까울수록 긴 풀을 심습니다 (TypeScript).' }],
    },
    {
      title: '액정 그림을 다시 그린다',
      where: 'CPU → GPU',
      when: '화분이 바뀔 때',
      text: ['액정은 480×432 Canvas에 네 가지 초록으로 그린 그림입니다. 버튼을 눌러 화분이 자라면 Canvas를 다시 그려 Texture로 올립니다. 비스듬히 봐도 칸이 자글거리지 않게 Mipmap을 함께 만듭니다.'],
      fills: ['overgrown lcd'],
      code: [{ source: LCD, from: 'toy.cells().forEach(', to: 'g.fillRect((i % COLUMNS)', note: '칸마다 초록 하나를 칠합니다 (TypeScript).' }],
    },
    {
      title: '바람의 시각을 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['풀을 흔드는 데 보내는 것은 시각과 세기 두 수뿐입니다. 정점은 처음 올린 그대로이고, 흔들린 자리는 Vertex Shader가 구합니다.'],
      fills: ['material overgrown foliage', 'object uniforms'],
      code: [{ source: SCENE, from: 'this.windTime += seconds;', to: 'this.foliage.set(', note: '버튼을 누르면 일었던 돌풍이 서서히 잦아듭니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'shapes',
      title: 'Procedural Modeling',
      text: ['섬과 돌과 통나무를 식으로 빚습니다. 색은 면의 Normal입니다. 돌은 넓적한 면이 있으면서 모서리만 조금 닳아 있습니다.'],
      after: bare,
      why: [
        {
          title: '돌은 어떻게 깎나',
          formula: [tex`r(\mathbf{d}) = \left( 1 + \sum_{i=1}^{12} \max \left( 0, \frac{\mathbf{d} \cdot \mathbf{n}_i}{h_i} \right)^{70} \right)^{-1/70}`],
          symbols: [
            { tex: tex`\mathbf{d}`, code: 'd.dot(n)', means: '돌의 가운데에서 정점을 향한 방향' },
            { tex: tex`\mathbf{n}_i`, code: 'const { n, h } of planes', means: '깎는 평면이 향한 쪽' },
            { tex: 'r', code: 'const r = sum', means: '그 방향에서 돌의 반지름' },
          ],
          text: [
            '공을 평면 여럿으로 자르면 반지름은 방향마다 가장 가까운 평면이 정합니다. 그냥 최솟값을 쓰면 모서리가 칼날처럼 섭니다.',
            '큰 지수로 거듭제곱해 더한 뒤 되돌리면 최댓값과 거의 같지만, 값이 비슷한 두 평면이 만나는 곳에서만 부드럽게 이어집니다. 지수 70이 모서리가 닳은 정도입니다. 키우면 갓 깨진 돌, 줄이면 조약돌이 됩니다.',
          ],
        },
      ],
      resources: [{ label: 'icosahedron vertices', use: 'read', holds: '공에서 깎은 돌' }, { label: 'island vertices', use: 'read', holds: '섬의 윗면과 흙' }, FRAME],
      code: [{ source: SHAPES, from: 'for (const { n, h } of planes)', to: 'const r = sum', note: '정점마다 반지름을 구합니다 (TypeScript).' }],
    },
    {
      id: 'foliage',
      title: 'Foliage Instancing',
      text: ['잎 모양은 다섯 가지뿐이고 자리마다 되풀이해 그립니다. 풀 4,200포기가 Draw 한 번입니다. Normal을 보면 풀밭 전체가 비슷한 초록빛, 곧 위를 향하고 있습니다.'],
      before: bare,
      after: grown,
      why: [
        {
          title: '풀잎의 Normal은 왜 위를 보나',
          formula: [tex`\mathbf{n} = \text{normalize}(0.45 \, o_x, \, 1, \, 0.45 \, o_z)`],
          symbols: [{ tex: tex`o_x, o_z`, code: 'out.x * 0.45', means: '잎이 포기에서 벌어진 방향' }],
          text: ['잎의 진짜 Normal은 옆을 봅니다. 그대로 빛을 계산하면 잎마다 밝기가 제각각이라 풀밭이 지저분한 점으로 부서집니다. 땅과 비슷한 쪽을 보게 하면 풀밭이 한 덩어리로 밝아지고, 벌어진 만큼의 작은 차이만 남습니다. 실제와 다르지만 그림에는 더 낫습니다.'],
        },
      ],
      resources: [LEAF, TUFTS, { label: 'overgrown moss instances', use: 'read', holds: '이끼 포기의 행렬과 색' }, { label: 'overgrown leaf instances', use: 'read', holds: '덩굴과 덤불 잎의 행렬과 색' }, FRAME],
      code: [
        { source: SHAPES, from: 'n.set(out.x * 0.45', to: 'normals.push(n.x, n.y, n.z);', note: '풀잎의 Normal을 정합니다 (TypeScript).' },
        { source: GROWTH, from: 'leaves.forEach((leaf, i) => {', to: 'set.setColor(i', note: '잎마다 행렬과 색을 씁니다 (TypeScript).' },
      ],
      related: [INSTANCING],
    },
    {
      id: 'weather',
      title: 'Procedural Weathering',
      text: ['깨끗한 플라스틱에 이끼, 녹물, 흙때를 입힙니다. 텍스처 없이 Fragment Shader가 자리를 보고 칠합니다. 풀은 감췄습니다.'],
      before: shot('clean', '깨끗한 겉면'),
      after: shot('weathered', '이끼와 녹물'),
      why: [
        {
          title: '이끼가 앉을 자리를 어떻게 정하나',
          formula: [tex`m = \max(g, \, b, \, v, \, l) , \quad M = \text{smoothstep}(0.38, \, 0.62, \, m + 0.9 (N - 0.5))`],
          symbols: [
            { tex: 'g', code: 'let fromGround', means: '땅에 가까운 정도' },
            { tex: 'b', code: 'let bush', means: '덤불에 가까운 정도' },
            { tex: 'v', code: 'let vine', means: '덩굴이 붙은 모서리에 가까운 정도' },
            { tex: 'l', code: 'let ledge', means: '면이 위를 보는 정도' },
            { tex: 'N', code: 'let noise', means: 'fBm Noise' },
          ],
          text: [
            '이끼는 물기가 남는 곳에서 자랍니다. 땅 가까이, 식물 옆, 물이 고이는 윗면입니다. 자리마다 까닭을 0에서 1 사이의 값으로 적고 가장 큰 것을 고릅니다.',
            '이 값을 그대로 끊으면 경계가 매끈한 곡선이라 페인트처럼 보입니다. 끊기 전에 Noise를 더하면 경계가 들쭉날쭉해지고 앞서 나간 작은 섬도 생깁니다. 이끼가 번지는 모양은 여기서 나옵니다.',
          ],
        },
        {
          title: '녹물은 왜 세로줄인가',
          formula: [tex`s = N_2 \left( 42 \, (x + z), \, 2.2 \, y \right)`],
          symbols: [{ tex: 's', code: 'let streak', means: '녹물 줄기의 짙기' }],
          text: ['같은 Noise를 가로로는 촘촘히, 세로로는 느리게 읽으면 무늬가 세로로 열아홉 배 늘어납니다. 흘러내린 자국이 됩니다. 윗모서리와 버섯 아래에서만 보이게 가려, 물이 거기서 흘러온 것처럼 보입니다.'],
        },
      ],
      resources: [{ label: 'material overgrown stone', use: 'read', holds: '돌의 색과 이끼의 짙기' }, { label: 'material overgrown bark', use: 'read', holds: '통나무의 색과 이끼의 짙기' }, FRAME],
      code: [
        { source: TYPES, from: 'let noise = fbm3(p * 9.0);', to: 'base = mix(base, mossColor(p), moss);', note: 'Fragment Shader: 게임기 겉면입니다. p는 게임기 기준의 자리입니다.' },
        { source: TYPES, fn: 'ragged', note: 'Fragment Shader: 경계를 뜯어 냅니다.' },
      ],
      related: [IQ_FBM],
    },
    {
      id: 'wind',
      title: 'Vertex Animation: 바람',
      text: ['바람이 풀밭을 한쪽에서 다른 쪽으로 훑고 지나갑니다. 흔들림이 보이도록 오른쪽 그림은 바람을 평소의 다섯 배로 키웠습니다.'],
      before: shot('still', '바람 없음'),
      after: shot('windy', '다섯 배의 바람'),
      why: [
        {
          title: '왜 다 함께 흔들리지 않나',
          formula: [tex`g = \text{smoothstep} \left( -0.2, \, 1, \, \sin(\mathbf{k} \cdot \mathbf{x} - 1.5 \, t) \right) , \quad \Delta = \left( 0.9 \, g + f \, (0.25 \, g + 0.12) \right) w \, s`],
          symbols: [
            { tex: 'g', code: 'let gust', means: '지나가는 바람의 세기' },
            { tex: tex`\mathbf{k} \cdot \mathbf{x}`, code: 'let along', means: '바람이 가는 쪽으로 잰 자리' },
            { tex: 'f', code: 'let flutter', means: '잎마다 다른 빠른 떨림' },
            { tex: 's', code: 'let sway', means: '정점이 흔들리는 거리. 밑동 0, 끝이 가장 크다' },
            { tex: 'w', code: 'material.windStrength', means: '바람의 세기' },
          ],
          text: [
            'Sine의 위상에 자리를 넣으면 같은 순간에도 자리마다 다른 때를 삽니다. 시간이 흐르면 물결이 풀밭을 가로질러 갑니다. 빠른 떨림은 바람이 셀 때 더 커집니다.',
            '흔들리는 거리는 길이의 제곱에 비례합니다. 밑동은 움직이지 않고 끝으로 갈수록 휘어, 풀이 미끄러지지 않고 휘청입니다. 옆으로 간 만큼 끝을 조금 낮춰 길이가 늘어 보이지 않게 합니다.',
          ],
        },
      ],
      resources: [LEAF, TUFTS, FOLIAGE, FRAME],
      code: [{ source: TYPES, fn: 'pbrWorld', note: 'Vertex Shader: 정점의 자리를 옮깁니다.' }],
      related: [CRYSIS_VEGETATION],
    },
    {
      id: 'light',
      title: 'PBR과 Hemisphere Light',
      text: ['노르스름한 해와 푸른 하늘빛으로 비춥니다. 매끈한 버섯갓과 버튼에는 Highlight가 맺히고, 이끼 낀 곳은 빛이 고르게 퍼집니다.'],
      before: base,
      after: sun,
      why: [
        {
          title: '둘레 빛은 무엇으로 대신하나',
          formula: [tex`L_a = \text{mix} \left( L_{ground}, \, L_{sky}, \, \frac{\mathbf{n} \cdot \mathbf{u} + 1}{2} \right)`],
          symbols: [
            { tex: tex`\mathbf{n} \cdot \mathbf{u}`, code: 'let hemiN', means: '면이 위를 향한 정도' },
            { tex: 'L_{sky}', code: 'skyColor', means: '하늘빛. 푸르다' },
            { tex: 'L_{ground}', code: 'groundColor', means: '땅에서 되비친 빛. 풀빛이다' },
          ],
          text: ['해가 닿지 않는 곳도 하늘과 땅에서 온 빛으로 조금은 밝습니다. 모든 방향의 빛을 더하는 대신 위는 하늘색, 아래는 땅색이라 치고 Normal이 향한 비율로 섞습니다. 버섯갓의 밑면이 풀빛을 띠는 것이 이 때문입니다. 무엇이 가리는지는 모르므로 틈새를 어둡게 하는 일은 뒤의 SSAO가 맡습니다.'],
        },
      ],
      resources: [FRAME, FOLIAGE, { label: 'overgrown lcd', use: 'read', holds: '액정 그림. 빛을 받지 않고 그대로 낸다' }, COLOR],
      code: [
        { source: PBR, fn: 'pbrAmbient', note: 'Fragment Shader: 하늘과 땅의 빛입니다.' },
        { source: PBR, fn: 'pbrDirect', note: 'Fragment Shader: 해의 직사광입니다.' },
      ],
      related: [KARIS, WALTER],
    },
    {
      id: 'shadow',
      title: 'Shadow Map',
      text: ['해 쪽에서 본 Depth를 그려 두고 견줍니다. 게임기의 큰 그림자가 덩어리를 세우고, 풀잎 사이의 잔 그림자가 풀밭에 깊이를 줍니다.'],
      before: sun,
      after: shadow,
      buffers: [shot('shadow-view', '해가 닿는 몫')],
      why: [
        {
          title: '가장자리를 어떻게 부드럽게 하나',
          formula: [tex`V = \frac{1}{9} \sum_{x=-1}^{1} \sum_{y=-1}^{1} \left[ \, z - b \le \text{map}(\mathbf{u} + 1.5 \, (x, y) \, \epsilon) \, \right]`],
          symbols: [
            { tex: 'z - b', code: 'let depth', means: '해에서 본 이 점의 Depth에서 치우침을 뺀 값' },
            { tex: tex`\mathbf{u}`, code: 'let uv', means: 'Shadow Map에서 이 점의 자리' },
            { tex: tex`\epsilon`, code: 'params.w', means: 'Shadow Map 한 칸' },
          ],
          text: [
            'Depth를 흐리면 틀린 거리와 견주게 됩니다. 그래서 먼저 아홉 자리에서 견준 뒤 그 결과를 평균합니다(PCF). 반만 가려진 자리가 중간 밝기가 됩니다.',
            '그림자는 해나 물건이 움직일 때만 다시 그립니다. 바람에 흔들리는 잎의 그림자는 멈춰 있는데, 잔 그림자라 눈에 띄지 않고 매 프레임 Draw 99번을 아낍니다.',
          ],
        },
      ],
      resources: [{ label: 'sun shadow map', use: 'both', holds: '해에서 본 Depth 2048×2048' }, { label: 'sun shadow uniforms', use: 'read', holds: '해의 View Projection 행렬과 치우침' }, FRAME, COLOR],
      code: [{ source: ASSEMBLY, fn: 'sunShadow', note: 'Fragment Shader: 아홉 자리에서 견줍니다.' }],
      related: [PCF],
    },
    {
      id: 'occlusion',
      title: 'Screen Space Ambient Occlusion',
      text: ['풀의 밑동, 돌과 게임기가 만나는 틈, 버섯 사이를 어둡게 합니다. 하늘빛은 그림자가 없으므로 이 단계가 없으면 물건이 땅에 붙어 보이지 않습니다.'],
      before: shadow,
      after: occlusion,
      why: [
        {
          title: '좁은 틈인지 어떻게 아나',
          formula: [tex`A = \left( 1 - \frac{1}{N} \sum_{i=1}^{N} \left[ \, z_i + b \le z_{scene} \, \right] \rho_i \right)^p`],
          symbols: [
            { tex: 'N', code: 'SAMPLES', means: '반구에 흩은 점의 수 16' },
            { tex: 'z_i', code: 's.z', means: '흩은 점의 Depth' },
            { tex: 'z_{scene}', code: 'let sceneZ', means: '그 자리에 실제로 보이는 면의 Depth' },
            { tex: tex`\rho_i`, code: 'let range', means: '동떨어진 물체를 덜 세는 무게' },
          ],
          text: ['화면의 Depth에서 점의 자리를 되살리고, 그 둘레에 점 열여섯을 흩어 봅니다. 장면 속에 파묻힌 점이 많으면 하늘이 적게 보이는 틈입니다. 풀 4,200포기 사이의 틈을 정점으로 계산할 방법은 없지만, 화면에서는 픽셀 수만큼만 하면 됩니다.'],
        },
      ],
      resources: [
        { label: 'post depth', use: 'read', holds: '표본 하나로 푼 장면의 Depth' },
        { label: 'ssao occlusion', use: 'both', holds: '막힌 정도와 Depth. 화면의 반 크기' },
        { label: 'ssao blurred', use: 'both', holds: '4×4로 흐린 결과' },
        { label: 'post ssao', use: 'write', holds: '색에 곱한 결과' },
      ],
      code: [{ source: SSAO, from: 'var occluded = 0.0;', to: 'let seen = mix(', note: 'Fragment Shader: 반구의 점을 Depth와 견줍니다.' }],
      related: [LEARN_SSAO],
    },
    {
      id: 'bloom',
      title: 'Bloom',
      text: ['해를 받은 버섯과 밝은 풀 끝의 빛이 둘레로 옅게 번집니다. 세기를 0.25로 낮춰 있는 듯 없는 듯하게 두었습니다.'],
      before: occlusion,
      after: final,
      why: [
        {
          title: '어디부터 번지게 하나',
          formula: [tex`C_b = C \, \frac{\max(s, \, p - T)}{p} , \quad p = \max(C_r, C_g, C_b)`],
          symbols: [
            { tex: 'p', code: 'let peak', means: '세 색 가운데 가장 밝은 값' },
            { tex: 'T', code: 'params.threshold', means: '번지기 시작하는 밝기 0.75' },
            { tex: 's', code: 'soft', means: '문턱 둘레를 부드럽게 잇는 값' },
          ],
          text: ['문턱을 넘은 만큼만 남깁니다. 문턱에서 뚝 자르면 밝기가 조금 바뀔 때 번짐이 켜졌다 꺼졌다 하므로, 문턱 앞뒤를 이차식으로 잇습니다. 남긴 빛은 반씩 여러 번 줄였다가 키우며 더해 넓게 번지게 합니다.'],
        },
      ],
      resources: [{ label: 'post ssao', use: 'read', holds: '앞 단계의 색' }, { label: 'bloom down *', use: 'both', holds: '반씩 줄인 그림' }, { label: 'bloom up *', use: 'both', holds: '키우며 더한 그림' }],
      code: [{ source: BLOOM, from: 'let peak = max(c.r', to: 'return vec4f(c * max(soft', note: 'Fragment Shader: 문턱을 넘은 빛만 남깁니다.' }],
      related: [PHYS_BLOOM],
    },
  ],
  credits: [],
};
