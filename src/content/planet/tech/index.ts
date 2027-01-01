import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { CUBE_SPHERE, DOF_SURVEY, INSTANCING, IQ_FBM, IQ_VORONOI_EDGES, JARZYNSKI, JIMENEZ, KARIS, MIKKELSEN, PCF, WORLEY } from '../../../lib/techPage/references';
import cubeSphere from '../../../lib/heightField/cubeSphere.ts?raw';
import heightField from '../../../lib/heightField/sphereHeightField.ts?raw';
import terrainData from '../../../lib/heightField/terrainData.ts?raw';
import assembly from '../../../lib/render/shaderAssembly.ts?raw';
import brushMap from '../../../lib/shading/brushStrokeMap.ts?raw';
import focusSoft from '../../../lib/shading/post/gpu/depthOfFieldSoft.ts?raw';
import focusCommon from '../../../lib/shading/post/gpu/depthOfFieldSoftCommon.wgsl?raw';
import voronoi from '../../../lib/shading/wgsl/voronoi.wgsl?raw';
import focus from '../focus.ts?raw';
import moon from '../moon.ts?raw';
import swing from '../swing.ts?raw';
import forest from '../forest.ts?raw';
import scene from '../graphics/gpu/planetGpuScene.ts?raw';
import types from '../graphics/gpu/planetTypes.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('planet');
const DIR = 'src/content/planet';
const CUBE = source('src/lib/heightField/cubeSphere.ts', cubeSphere);
const HEIGHT = source('src/lib/heightField/sphereHeightField.ts', heightField);
const TERRAIN = source('src/lib/heightField/terrainData.ts', terrainData);
const ASSEMBLY = source('src/lib/render/shaderAssembly.ts', assembly);
const BRUSH = source('src/lib/shading/brushStrokeMap.ts', brushMap);
const DOF = source('src/lib/shading/post/gpu/depthOfFieldSoft.ts', focusSoft);
const DOF_COMMON = source('src/lib/shading/post/gpu/depthOfFieldSoftCommon.wgsl', focusCommon);
const VORONOI = source('src/lib/shading/wgsl/voronoi.wgsl', voronoi);
const FOCUS = source(`${DIR}/focus.ts`, focus);
const MOON = source(`${DIR}/moon.ts`, moon);
const SWING = source(`${DIR}/swing.ts`, swing);
const FOREST = source(`${DIR}/forest.ts`, forest);
const SCENE = source(`${DIR}/graphics/gpu/planetGpuScene.ts`, scene);
const TYPES = source(`${DIR}/graphics/gpu/planetTypes.ts`, types);
const tex = String.raw;

const shape = shot('shape', '땅의 Normal');
const bands = shot('bands', '높이로 칠한 땅');
const sea = shot('sea', '바다까지');
const painted = shot('painted', '붓칠한 색');
const grown = shot('grown', '숲과 마을까지');
const shadow = shot('shadow', '그림자까지');
const final = shot('final', '완성 화면');

const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라, 도는 해의 방향과 색, 둘레 빛' } as const;
const GROUND = { label: 'material planet ground', use: 'read', holds: '땅의 색 다섯과 띠의 높이, 붓칠 값' } as const;
const SEA = { label: 'material planet sea', use: 'read', holds: '바다의 색, 거품, 물결의 시각, 붓칠 값' } as const;
const HEIGHTS = { label: 'heights', use: 'read', holds: '방향마다 땅의 높이. 지구본을 편 그림' } as const;
const STROKES = { label: 'brush strokes', use: 'read', holds: '붓결의 짙기(R)와 물감 두께의 기울기(GB)' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: 'HDR 색. 표본 네 개' } as const;

export const planetTech: TechPage = {
  content: 'planet',
  title: '손바닥 행성',
  intro: [
    '물감으로 칠한 작은 행성입니다. 끌어서 돌려 보고, 땅을 누르면 그 자리에 집이 섭니다.',
    '붓자국은 화면에 씌운 효과가 아니라 땅에 붙은 색입니다. 행성을 돌리면 붓자국도 함께 돕니다. 얕은 초점이 이 행성을 손바닥만 하게 보이게 합니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '땅의 정점을 만든다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['저장된 땅 파일에는 방향마다 높이 하나가 들어 있습니다. 정육면체를 부풀린 구의 격자에 이 높이를 더해 정점 약 10만 개를 만들고, 이웃한 삼각형의 방향을 모아 Normal을 구합니다.'],
      fills: ['sphere terrain vertices', 'sphere terrain indices', 'sphere vertices'],
      code: [{ source: HEIGHT, from: 'const r = radius + heights[k];', to: 'positions[k * 3 + 2] = d[k * 3 + 2] * r;', note: '방향에 반지름을 곱해 정점의 자리를 냅니다 (TypeScript).' }],
    },
    {
      title: '높이를 그림으로 한 번 더 굽는다',
      where: 'CPU → GPU',
      when: '한 번, 땅을 고칠 때',
      text: ['바다의 Shader는 바로 아래 땅이 얼마나 깊은지 알아야 합니다. 정점에서는 다른 물체의 높이를 읽을 수 없으므로, 같은 높이를 1024×512 Texture로 구워 어느 방향이든 물어볼 수 있게 합니다.'],
      fills: ['heights'],
      code: [{ source: TERRAIN, from: 'equirectHeights(this.field', to: 'this.texture.needsUpdate();', note: '경위도로 펴고 16비트 실수로 줄여 올립니다 (TypeScript).' }],
    },
    {
      title: '붓결을 그려 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['붓털이 지나간 자국을 512×512 그림으로 그립니다. R에는 물감의 짙기를, G와 B에는 물감 두께의 기울기를 담습니다. 색과 Normal을 Texture 한 번으로 함께 읽습니다.'],
      fills: ['brush strokes'],
      code: [{ source: BRUSH, from: 'const slope = (difference: number)', to: 'pixels.set([', note: '짙기와 기울기를 한 픽셀에 담습니다 (TypeScript).' }],
    },
    {
      title: '숲을 뿌린다',
      where: 'CPU → GPU',
      when: '한 번, 집을 지을 때',
      text: ['나무가 설 자리를 골라 행렬과 잎의 색을 Instance Buffer에 담습니다. 집을 지으면 둘레의 나무를 솎아 다시 올립니다.'],
      fills: ['forest-pine-crown instances', 'forest-pine-trunk instances', 'forest-roundTree-crown instances', 'forest-roundTree-trunk instances'],
    },
    {
      title: '달에 분화구를 판다',
      where: 'CPU → GPU',
      when: '한 번, 씬을 열 때',
      text: ['고르게 나눈 구의 정점을 분화구까지의 각으로 밀고 당깁니다. 바닥은 낮추고 테두리는 살짝 올리며, 낮은 곳의 정점 색을 어둡게 합니다. 행성과 달을 매단 실은 짧은 원기둥을 이어 만들어, 건드리면 휩니다.'],
      fills: ['icosahedron vertices', 'icosahedron indices'],
      code: [{ source: MOON, from: 'for (const { at, reach } of CRATERS)', to: 'shade *= 1 - 0.36', note: '분화구의 바닥과 테두리입니다 (TypeScript).' }],
    },
    {
      title: '구름과 배를 움직인다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['구름은 행렬만 바꾸고, 배는 앞의 물이 트였는지 CPU가 살펴 뱃머리를 돌립니다. 지나간 자리에 남는 물결도 인스턴스로 보냅니다. 땅과 숲은 다시 보내지 않습니다.'],
      fills: ['object uniforms', 'boat-hull instances', 'boat-sails instances', 'boat-ripples instances', 'frame uniforms'],
      code: [{ source: SCENE, from: 'const seconds = now / 1000;', to: 'for (const { node, cloud, base } of this.clouds)', note: '구름을 축 둘레로 돌립니다 (TypeScript).' }],
    },
    {
      title: '줄을 건드리면 흔든다',
      where: 'CPU → GPU',
      when: '흔들리는 동안 매 프레임',
      text: ['커서가 줄을 스치면 감쇠 진동 셋(추처럼 오가기, 갸웃하기, 줄의 떨림)에 빠르기를 더합니다. 매번 정확한 풀이로 나아가므로 프레임 간격이 달라도 같은 자리로 갑니다. 땅의 색과 그림자는 행성 가운데를 원점으로 계산하기 때문에, 행성을 옮기는 대신 카메라와 달과 줄을 거꾸로 옮깁니다. 땅은 한 정점도 다시 보내지 않습니다.'],
      fills: ['planet-cord instances', 'planet-moon-cord instances'],
      code: [{ source: SWING, from: 'const go = (at: number, v: number)', to: '};', note: '감쇠 진동을 한 걸음 나아갑니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'shape',
      title: 'Height Field와 Cube Sphere',
      text: ['구의 표면에서 방향마다 높이를 하나씩 더해 산과 골짜기를 만듭니다. 색은 면의 Normal입니다.'],
      after: shape,
      why: [
        {
          title: '왜 정육면체에서 시작하나',
          formula: [tex`\mathbf{d} = \text{normalize} \left( \mathbf{n} + \tan \left( \frac{\pi}{4} s \right) \mathbf{u} + \tan \left( \frac{\pi}{4} t \right) \mathbf{v} \right)`],
          symbols: [
            { tex: 's, t', code: 's * QUARTER', means: '정육면체 한 면 위의 자리. -1에서 1' },
            { tex: tex`\mathbf{n}`, code: 'n[0]', means: '그 면이 향한 쪽' },
            { tex: tex`\mathbf{u}`, code: 'u[0]', means: '면 위의 가로 축' },
          ],
          text: ['지구본처럼 경도와 위도로 나누면 극에서 정점이 한 점에 몰려 삼각형이 바늘처럼 가늘어집니다. 정육면체를 부풀리면 그런 자리가 없습니다. 다만 그냥 부풀리면 면의 가운데 칸이 모서리 칸보다 커지므로, 각도로 고르게 나누도록 tan을 씌웁니다.'],
        },
      ],
      resources: [{ label: 'sphere terrain vertices', use: 'read', holds: '땅의 Position과 Normal' }, { label: 'sphere terrain indices', use: 'read', holds: '삼각형 약 20만 개' }, FRAME],
      code: [{ source: CUBE, from: 'const a = Math.tan(s * QUARTER);', to: 'out[2] = z / length;', note: '면 위의 자리를 방향으로 바꿉니다 (TypeScript).' }],
      related: [CUBE_SPHERE],
    },
    {
      id: 'bands',
      title: 'Height와 Slope로 칠하기',
      text: ['해수면부터 모래, 풀, 짙은 풀, 바위, 눈 차례로 칠합니다. 가파른 곳은 높이와 상관없이 바위가 드러납니다.'],
      before: shape,
      after: bands,
      why: [
        {
          title: '색은 무엇으로 정하나',
          formula: [tex`b(h, e) = \text{smoothstep}(e - w, \, e + w, \, h) , \quad s = \mathbf{n} \cdot \mathbf{u}`],
          symbols: [
            { tex: 'h', code: 'height', means: '가운데에서 잰 높이. Noise로 조금 흔든다' },
            { tex: 'e', code: 'edge', means: '띠가 바뀌는 높이' },
            { tex: 'w', code: 'material.blend', means: '섞이는 폭' },
            { tex: 's', code: 'slope', means: '평평한 정도. 1이면 평지' },
          ],
          text: [
            '흙은 가파른 곳에 붙어 있지 못하고, 눈은 평평한 곳에 먼저 쌓입니다. 높이와 기울기 두 값만으로 이 두 가지가 모두 나옵니다. 그림을 땅에 입히지 않으므로 땅을 고치면 색도 저절로 따라옵니다.',
            '경계의 높이를 Noise로 흔들지 않으면 등고선처럼 반듯한 띠가 됩니다.',
          ],
        },
      ],
      resources: [GROUND, HEIGHTS],
      code: [
        { source: TYPES, fn: 'band', note: 'Fragment Shader: 띠 하나의 경계입니다.' },
        { source: TYPES, fn: 'bandColor', note: 'Fragment Shader: 낮은 곳부터 차례로 덮어 칠합니다.' },
      ],
      related: [IQ_FBM],
    },
    {
      id: 'sea',
      title: 'Depth로 칠하는 바다',
      text: ['해수면 높이의 구를 하나 더 씌웁니다. 얕은 곳은 청록, 깊은 곳은 파랑이고 물가에는 거품이 밀려옵니다.'],
      before: bands,
      after: sea,
      why: [
        {
          title: '거품이 물가로 밀려오는 까닭',
          formula: [tex`d = \max(h_{sea} - h(\mathbf{x}), \, 0) , \quad \phi = \text{fract} \left( \frac{d}{1.5 \, w} + 0.18 \, t \right)`],
          symbols: [
            { tex: 'd', code: 'let depth', means: '바로 아래 땅까지의 깊이' },
            { tex: 'w', code: 'let width', means: '거품 띠의 폭' },
            { tex: tex`\phi`, code: 'let phase', means: '거품 줄의 위상' },
            { tex: 't', code: 'let t', means: '시각' },
          ],
          text: [
            '깊이가 같은 곳을 이으면 해안을 따라가는 선이 됩니다. 깊이를 위상으로 삼아 줄을 그으면 해안의 모양을 따로 알 필요 없이 물가와 나란한 줄이 나옵니다.',
            '시간이 흐르면 같은 위상이 더 얕은 곳으로 옮겨 가므로 줄이 물가로 밀려옵니다. Noise로 군데군데 끊어 이어진 선이 아니라 거품처럼 보이게 합니다.',
          ],
        },
      ],
      resources: [SEA, HEIGHTS, { label: 'sphere vertices', use: 'read', holds: '바다가 되는 구' }],
      code: [
        { source: TYPES, fn: 'equirectUv', note: 'Fragment Shader: 방향을 높이 그림의 좌표로 바꿉니다.' },
        { source: TYPES, from: 'let depth = max(material.seaLevel - groundHeight(world), 0.0);', to: 'let foam = max(shore', note: 'Fragment Shader: 깊이로 색과 거품을 정합니다.' },
      ],
    },
    {
      id: 'paint',
      title: 'Voronoi Brush Stroke',
      text: ['땅과 바다를 붓칠 하나만 한 칸으로 나누고 칸마다 색을 하나씩 줍니다. 가까이 당겨 본 그림입니다. 붓은 산허리를 따라 눕습니다.'],
      before: shot('smooth', '고르게 칠한 색'),
      after: painted,
      why: [
        {
          title: '칸을 어떻게 붓자국처럼 늘이나',
          formula: [tex`d^2 = |\delta|^2 + (\delta \cdot \mathbf{f})^2 \left( \frac{1}{k^2} - 1 \right)`],
          symbols: [
            { tex: tex`\delta`, code: 'let delta', means: '칸의 점까지' },
            { tex: tex`\mathbf{f}`, code: 'let f = normalize(flow)', means: '붓이 가는 방향. 산허리를 따라간다' },
            { tex: 'k', code: 'stretch', means: '늘이는 배수 2.4' },
          ],
          text: ['Voronoi는 공간을 가장 가까운 점의 칸으로 나눕니다. 거리를 잴 때 붓 방향의 길이만 줄여 재면, 그 방향으로는 더 멀리 있어도 가깝다고 여겨 칸이 길쭉해집니다. 방향을 가로 등고선에 맞추면 화가가 산의 결을 따라 칠한 것처럼 됩니다.'],
        },
        {
          title: '칸마다 색을 다르게',
          text: ['칸의 번호를 Hash로 바꿔 난수 셋을 얻고 색조, 밝기, 채도를 조금씩 흔듭니다. 같은 바다라도 붓칠마다 푸른 기가 다릅니다. 경계에서는 가장 가까운 두 점의 거리가 비슷해지므로, 그 차이가 작을수록 두 색을 반까지 섞어 물감이 번진 듯 잇습니다.'],
        },
      ],
      resources: [GROUND, SEA, HEIGHTS, STROKES],
      code: [
        { source: VORONOI, fn: 'voronoi3', note: 'Fragment Shader: 둘레 27칸에서 가장 가까운 두 점을 찾습니다.' },
        { source: TYPES, fn: 'cellColor', note: 'Fragment Shader: 칸마다 색을 흔들고 붓결을 입힙니다.' },
      ],
      related: [WORLEY, IQ_VORONOI_EDGES, JARZYNSKI],
    },
    {
      id: 'relief',
      title: 'Brush Normal',
      text: ['물감이 쌓인 두께로 Normal을 기울입니다. 바다에 둥글게 맺히던 햇빛이 붓자국을 따라 조각납니다.'],
      before: shot('matte', '매끈한 표면'),
      after: shot('relief', '붓결의 Normal'),
      why: [
        {
          title: '기울기에서 Normal로',
          formula: [tex`\mathbf{n}' = \text{normalize} \left( \mathbf{n} - g_u \, \mathbf{a} - g_v \, \mathbf{c} \right)`],
          symbols: [
            { tex: tex`\mathbf{a}`, code: 'cells.along', means: '붓이 간 방향' },
            { tex: tex`\mathbf{c}`, code: 'cells.across', means: '붓을 가로지르는 방향' },
            { tex: 'g_u, g_v', code: 'let slope', means: '물감 두께의 기울기에 붓을 누른 쪽을 더한 값' },
          ],
          text: ['오르막은 뒤로 눕습니다. 높아지는 쪽의 반대로 Normal을 눕히면 털 자국 하나하나가 빛을 달리 받습니다. 여기에 칸마다 다른 기울기를 하나 더해, 붓칠 한 번이 통째로 다른 쪽을 보게 했습니다. 정점은 그대로이므로 옆모습은 매끈합니다.'],
        },
      ],
      resources: [STROKES, GROUND, SEA, FRAME, COLOR],
      code: [{ source: TYPES, fn: 'paintNormal', note: 'Fragment Shader: 붓결의 기울기로 Normal을 눕힙니다.' }],
      related: [MIKKELSEN, KARIS],
    },
    {
      id: 'forest',
      title: 'Forest Scattering',
      text: ['나무 약 1,700그루와 집, 배, 구름을 올립니다. 숲은 물가와 산꼭대기를 피해 군데군데 뭉쳐 자랍니다.'],
      before: shot('land', '땅과 바다'),
      after: grown,
      why: [
        {
          title: '구 위에 고르게 흩는 법',
          formula: [tex`y_i = 1 - \frac{2i + 1}{N} , \quad \theta_i = i \, \pi (3 - \sqrt{5})`],
          symbols: [
            { tex: 'y_i', code: 'const y = 1', means: '후보의 높이. 위에서 아래로 고르게' },
            { tex: tex`\theta_i`, code: 'i * GOLDEN_ANGLE', means: '후보가 도는 각' },
            { tex: 'N', code: 'count', means: '후보의 수 14,000' },
          ],
          text: [
            '구에서 높이를 고르게 나누면 띠마다 넓이가 같습니다. 황금각만큼 돌며 내려오면 해바라기 씨처럼 어디서도 줄이 맞지 않고 고르게 퍼집니다. 자리마다 조금 흔들어 규칙이 보이지 않게 합니다.',
            '그 다음 높이, 기울기, Noise로 만든 확률보다 운이 나쁜 후보를 버립니다. 후보마다 쓰는 난수의 수를 같게 해, 한 곳의 규칙을 바꿔도 다른 곳의 나무는 그대로입니다.',
          ],
        },
      ],
      resources: [
        { label: 'forest-roundTree-crown instances', use: 'read', holds: '둥근 나무의 행렬과 잎 색' },
        { label: 'forest-pine-crown instances', use: 'read', holds: '뾰족한 나무의 행렬과 잎 색' },
        { label: 'boat-ripples instances', use: 'read', holds: '배가 남긴 물결의 행렬과 나이' },
        { label: 'object uniforms', use: 'read', holds: '집과 구름의 월드 행렬' },
      ],
      code: [
        { source: FOREST, from: 'const y = 1 - (2 * (i + 0.5)) / count;', to: 'let d: Vec3 =', note: '후보의 자리입니다 (TypeScript).' },
        { source: FOREST, from: 'const edge = 1 - smoothstep(', to: 'if (luck >= chance) continue;', note: '운이 확률에 못 미치면 버립니다 (TypeScript).' },
      ],
      related: [INSTANCING],
    },
    {
      id: 'shadow',
      title: 'Shadow Map',
      text: ['해가 낮게 비추어 나무와 산이 그림자를 드리웁니다. 떠가는 구름의 그림자가 땅 위를 지나가면서 구름이 떠 있다는 것도 드러납니다.'],
      before: grown,
      after: shadow,
      buffers: [shot('shadow-view', '해가 닿는 몫')],
      why: [
        {
          title: '4096 그림을 매 프레임 그리지 않는 법',
          text: ['행성 전체를 나무까지 또렷하게 담으려면 4096×4096이 필요하고, 매 프레임 다시 그리기에는 무겁습니다. 해와 구름은 천천히 움직이므로 1초에 여섯 번만 다시 그립니다. 밝고 어두운 면은 해를 매 프레임 따라가고, 그림자만 조금 늦게 옵니다.'],
        },
        {
          title: '낮과 밤의 경계에서 생기는 얼룩',
          formula: [tex`\mathbf{x}' = \mathbf{x} + b_n \, \mathbf{n} , \quad z' = z - b`],
          symbols: [
            { tex: 'b_n', code: 'params.z', means: 'Normal 쪽으로 옮기는 거리' },
            { tex: 'b', code: 'params.y', means: 'Depth에서 빼는 값' },
          ],
          text: ['빛이 스치는 자리에서는 Shadow Map 한 칸 안에서도 Depth가 크게 달라 면이 제 그림자에 얼룩집니다. 구에는 이런 자리가 둘레 전체에 있습니다. 견줄 점을 Normal 쪽으로 조금 띄우면 기울어진 면일수록 많이 떨어져 얼룩이 사라집니다.'],
        },
      ],
      resources: [{ label: 'sun shadow map', use: 'both', holds: '해에서 본 Depth 4096×4096' }, { label: 'sun shadow uniforms', use: 'read', holds: '해의 View Projection 행렬과 치우침' }, FRAME, COLOR],
      code: [{ source: ASSEMBLY, fn: 'sunShadow', note: 'Fragment Shader: 띄운 자리의 Depth를 아홉 번 견줍니다.' }],
      related: [PCF],
    },
    {
      id: 'focus',
      title: 'Depth of Field',
      text: ['화면 가운데의 땅에 초점을 맞추고 앞뒤로 벗어난 곳을 흐립니다. 행성이 손에 쥘 만한 모형으로 보입니다.'],
      before: shadow,
      after: final,
      why: [
        {
          title: '흐림의 크기',
          formula: [tex`w = A \left( \max \left( \frac{1}{z_{far}} - \frac{1}{z}, 0 \right) + \max \left( \frac{1}{z} - \frac{1}{z_{near}}, 0 \right) \right) + E(\mathbf{u})`],
          symbols: [
            { tex: tex`\frac{1}{z}`, code: 'let diopter', means: '거리의 역수' },
            { tex: tex`\frac{1}{z_{far}}`, code: 'params.focus.x', means: '또렷한 구간의 먼 끝' },
            { tex: 'A', code: 'params.aperture', means: '조리개' },
            { tex: tex`E(\mathbf{u})`, code: 'edgeShare(uv)', means: '화면 가장자리에서 더하는 흐림' },
          ],
          text: ['렌즈의 흐림은 거리의 역수의 차이에 비례합니다. 손바닥만 한 물건을 가까이서 볼 때만 앞뒤가 크게 흐려지므로, 눈은 이 흐림을 보고 작다고 느낍니다. 땅에 다가가면 화면 가장자리도 거리와 상관없이 더 흐립니다. 렌즈를 기울여 풍경을 모형처럼 찍는 Tilt-Shift 사진의 모습입니다. 행성이 다 보이는 거리에서는 쓰지 않습니다. 가장자리에 놓인 얇은 실이 굵은 띠로 번지기 때문입니다.'],
        },
        {
          title: '초점은 무엇을 따라가나',
          text: ['화면 가운데의 땅이나 수면입니다. 앞을 지나는 구름에는 맞추지 않아 구름은 흐리게 지나갑니다. 산에서 바다로 넘어가면 초점의 높이가 0.25초에 걸쳐 따라가 눈이 초점을 다시 잡는 느낌이 납니다. 조리개도 거리를 따라 바꿔, 다가가도 물러나도 비슷하게 흐려집니다.'],
        },
      ],
      resources: [
        { label: 'post depth', use: 'read', holds: '표본 하나로 푼 장면의 Depth' },
        { label: 'scene color', use: 'read', holds: '앞 단계의 색' },
        { label: 'depthOfField small', use: 'both', holds: '반으로 줄인 색과 번짐 크기(A)' },
        { label: 'depthOfField tiles', use: 'both', holds: '칸마다 가장 크게 번지는 크기' },
        { label: 'depthOfField blurred', use: 'both', holds: '원판으로 모은 색' },
      ],
      code: [
        { source: DOF_COMMON, fn: 'circleAt', note: 'Fragment Shader: 번짐의 크기입니다.' },
        { source: DOF, from: 'let spread = select(', to: 'total += w;', note: 'Fragment Shader: 원판에서 색을 모으는 무게입니다.' },
        { source: FOCUS, from: 'const follow = rules.focusEase > 0', to: 'const distance = Math.hypot(...eye) - this.radius;', note: '초점의 높이를 천천히 옮깁니다 (TypeScript).' },
      ],
      related: [DOF_SURVEY, JIMENEZ],
    },
  ],
  credits: [],
};
