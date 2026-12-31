import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { CRYSIS_VEGETATION, GRASS_GEMS, INSTANCING, INVERSE_KINEMATICS, IQ_FOG, IQ_SMIN, IQ_WARP, JARZYNSKI, LAW_OF_COSINES, MIKKELSEN, SURFACE_NETS, TSUSHIMA_GRASS, VHS } from '../../../lib/techPage/references';
import lens from '../../../lib/shading/post/gpu/lensDistortion.wgsl?raw';
import wetLens from '../../../lib/shading/post/gpu/wetLens.ts?raw';
import airShader from '../graphics/gpu/airShader.ts?raw';
import landTypes from '../graphics/gpu/landTypes.ts?raw';
import scene from '../graphics/gpu/meadowGpuScene.ts?raw';
import types from '../graphics/gpu/meadowTypes.ts?raw';
import tapePass from '../graphics/gpu/tapePass.ts?raw';
import terrain from '../graphics/gpu/terrainShader.ts?raw';
import look from '../graphics/look.ts?raw';
import worker from '../graphics/shapesWorker.ts?raw';
import giants from '../objects/giants.ts?raw';
import lightning from '../objects/lightning.ts?raw';
import type { STAGES } from '../stages';
import world from '../world.ts?raw';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('meadow');
const DIR = 'src/content/meadow';
const AIR = source(`${DIR}/graphics/gpu/airShader.ts`, airShader);
const LAND = source(`${DIR}/graphics/gpu/landTypes.ts`, landTypes);
const SCENE = source(`${DIR}/graphics/gpu/meadowGpuScene.ts`, scene);
const TYPES = source(`${DIR}/graphics/gpu/meadowTypes.ts`, types);
const TAPE = source(`${DIR}/graphics/gpu/tapePass.ts`, tapePass);
const TERRAIN = source(`${DIR}/graphics/gpu/terrainShader.ts`, terrain);
const LOOK = source(`${DIR}/graphics/look.ts`, look);
const WORKER = source(`${DIR}/graphics/shapesWorker.ts`, worker);
const GIANTS = source(`${DIR}/objects/giants.ts`, giants);
const LIGHTNING = source(`${DIR}/objects/lightning.ts`, lightning);
const WORLD = source(`${DIR}/world.ts`, world);
const LENS = source('src/lib/shading/post/gpu/lensDistortion.wgsl', lens);
const WET = source('src/lib/shading/post/gpu/wetLens.ts', wetLens);
const tex = String.raw;

const ground = shot('ground', '칠한 땅');
const clear = shot('clear', '안개 없이');
const air = shot('air', '안개까지');
const rain = shot('rain', '비까지');
const lensed = shot('lens', '렌즈를 지난 그림');
const final = shot('final', '완성 화면');

const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라, 빛의 방향과 색, 하늘색, 안개 길이' } as const;
const GROUND = { label: 'material meadow ground', use: 'read', holds: '땅 색, 바람, 거인의 발 자리, 가까운 텔레비전 여섯의 빛' } as const;
const GRASS = { label: 'material meadow grass *', use: 'read', holds: '격자의 크기와 간격, 잎의 키와 색, 바람' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: 'HDR 색. 표본 네 개' } as const;

export const meadowTech: TechPage = {
  content: 'meadow',
  title: '거인이 걷는 초원',
  intro: [
    '비 오는 초원을 옛날 캠코더로 찍은 장면입니다. 땅은 한쪽에서 머리 위로 말려 올라가고, 안개 속으로 키 300이 넘는 거인이 지나갑니다.',
    '풀잎 약 35만 가닥과 빗줄기 3만 개에는 정점 자료가 없습니다. GPU가 번호만 받아 자리와 모양을 계산합니다. 그래서 매 프레임 CPU가 보내는 것은 텔레비전의 자리와 몇 KB의 값뿐입니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '땅과 거인을 Worker에서 빚는다',
      where: 'Worker → GPU',
      when: '한 번',
      text: [
        '땅의 정점은 말려 올라가는 식으로 계산하고, 거인의 몸은 뼈와 근육 덩어리를 이은 Signed Distance Field를 메시로 떠서 만듭니다. 모델 파일은 없습니다.',
        '둘 다 오래 걸리는 계산이라 다른 스레드에 맡깁니다. 그동안 화면은 멈추지 않고 Pipeline을 준비합니다. 끝난 배열은 복사하지 않고 통째로 넘겨받습니다.',
      ],
      fills: ['meadow ground vertices', 'meadow ground indices', 'meadow-giant vertices', 'meadow-giant indices'],
      code: [
        { source: WORKER, from: 'const shapes = buildMeadowShapes();', to: '(self as unknown as', note: '계산한 배열의 소유권을 넘깁니다 (TypeScript).' },
        { source: LOOK, from: 'const normal = normalize(cross(sub(meadowPoint(x, z + e)', to: 'lands.set([x, z], k * 2);', note: '땅의 정점 하나를 채웁니다 (TypeScript).' },
      ],
    },
    {
      title: '풀잎 한 가닥만 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['가까운 잎은 다섯 마디, 먼 잎은 두 마디짜리 띠입니다. 격자마다 잎 하나의 모양만 올리고, 몇 번 그릴지는 숫자로만 알려 줍니다. 잎마다 행렬을 보냈다면 20MB가 넘었을 것입니다.'],
      fills: ['meadow grass blade vertices', 'meadow grass blade indices', 'meadow rain streak vertices'],
      code: [{ source: SCENE, from: 'mesh.instanceCount = ring.size * ring.size;', to: 'mesh.instanceCount = ring.size * ring.size;', note: 'Instance Buffer 없이 칸 수만큼 그립니다 (TypeScript).' }],
    },
    {
      title: '텔레비전의 자리를 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['플레이어 둘레의 텔레비전마다 자리, 크기, 회전, 지금 내는 빛을 담습니다. 본체, 줄, 빛 번짐이 저마다 필요한 것만 추려 따로 올립니다.'],
      fills: ['meadow-sky-tv instances', 'meadow-sky-tv-string instances', 'meadow-sky-tv-glow instances'],
      code: [{ source: SCENE, from: 'data.set([position[0], position[1], position[2], scale], at + d);', to: 'data.set(signal, at + c);', note: '텔레비전 하나의 값을 채웁니다 (TypeScript).' }],
    },
    {
      title: '거인의 관절 각을 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['거인마다 네 칸짜리 값 일곱 줄입니다. 자리와 키, 회전, 두 다리의 각, 허리의 각이 들어갑니다. 뼈 행렬을 만들지 않고 각만 보내면 Vertex Shader가 몸을 굽힙니다.'],
      fills: ['material meadow giant', 'material meadow giant depth', 'material meadow ground'],
      code: [{ source: SCENE, from: 'const pose = input.giants.flatMap((g) => [', to: "this.body.set('pose', pose);", note: '거인마다 일곱 줄을 이어 담습니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'land',
      title: 'Folded Terrain',
      text: ['완만하게 이어지던 땅이 어느 줄을 넘으면 원호를 따라 말려 올라가 머리 위까지 덮습니다. 왼쪽은 Normal, 오른쪽은 얼룩과 길을 칠한 땅입니다. 검은 얼룩은 거인이 디딜 자리의 그늘입니다.'],
      before: shot('land', '땅의 Normal'),
      after: ground,
      why: [
        {
          title: '평평한 땅을 원호로 마는 식',
          formula: [
            tex`\alpha = \min \left( \alpha_0 + \frac{s}{R}, \, \alpha_1 \right)`,
            tex`x' = R (\sin \alpha - \sin \alpha_0) - h \sin \alpha , \quad y' = R (\cos \alpha_0 - \cos \alpha) + h \cos \alpha`,
          ],
          symbols: [
            { tex: 's', code: 'let s = u', means: '접히는 줄을 넘어 걸어간 거리' },
            { tex: 'R', code: 'let R = mix', means: '원호의 반지름. 양옆으로 갈수록 벌어진다' },
            { tex: tex`\alpha`, code: 'let a = min', means: '땅이 일어선 각' },
            { tex: 'h', code: 'let h = landRelief', means: '언덕의 높이' },
          ],
          text: [
            '종이를 말아도 종이 위에서 잰 길이는 그대로입니다. 걸어간 거리를 반지름으로 나눈 만큼 각이 돌면 길이가 지켜지므로, 무늬와 길이 늘어나지 않고 벽을 타고 올라갑니다.',
            '언덕의 높이는 말린 면에 수직으로 세웁니다. 위로만 더하면 땅이 섰을 때 언덕이 옆으로 삐져나옵니다.',
          ],
        },
      ],
      resources: [{ label: 'meadow ground vertices', use: 'read', holds: 'Position, Normal, 펼친 땅의 좌표(UV)' }, GROUND, FRAME, COLOR],
      code: [
        { source: TERRAIN, fn: 'landPoint', note: 'Vertex Shader: 풀이 뿌리내릴 자리입니다. 땅의 정점도 같은 식의 TypeScript판으로 만듭니다.' },
        { source: LAND, fn: 'giantShade', note: 'Fragment Shader: 거인의 발밑을 어둡게 합니다.' },
      ],
    },
    {
      id: 'grass',
      title: 'Procedural Grass',
      text: ['카메라 둘레에 격자 셋을 겹쳐 풀을 심습니다. 빨간 격자는 8.5cm마다 한 가닥, 노란 격자는 27cm, 파란 격자는 85cm입니다. 멀수록 성기게 심고 잎을 넓혀 빈틈을 메웁니다.'],
      before: shot('rings', '격자마다 다른 색'),
      after: shot('grass', '풀밭'),
      why: [
        {
          title: '번호 하나로 잎을 만드는 법',
          formula: [tex`\mathbf{c} = \mathbf{c}_{0} + \left( i \, \text{mod} \, n, \, \text{floor} \left( \frac{i}{n} \right) \right) , \quad \mathbf{p} = (\mathbf{c} + \mathbf{r}) \, d`],
          symbols: [
            { tex: 'i', code: 'v.instanceIndex', means: '잎의 번호' },
            { tex: 'n', code: 'material.ringSize', means: '격자 한 줄의 칸 수' },
            { tex: tex`\mathbf{c}`, code: 'let cell', means: '월드에 고정된 칸' },
            { tex: tex`\mathbf{r}`, code: 'r0', means: '칸 번호를 Hash한 난수' },
            { tex: 'd', code: 'material.spacing', means: '칸의 간격' },
          ],
          text: [
            '격자는 카메라를 따라 한 칸씩 옮겨 갑니다. 난수를 잎의 번호가 아니라 월드의 칸 번호에서 얻으므로, 격자가 움직여도 같은 자리에는 늘 같은 잎이 섭니다. 걸어도 풀이 튀거나 흘러가지 않습니다.',
            '이웃한 격자는 거리에 따라 서로 몫을 나눕니다. 잎마다 가진 난수가 몫보다 크면 그리지 않는 방식이라, 한 줄로 딱 잘리지 않고 성글게 섞이며 바뀝니다.',
          ],
        },
        {
          title: '잎을 어떻게 휘게 하나',
          formula: [tex`\mathbf{q}(t) = \mathbf{p} + H \left( \frac{\sin(m t)}{m} \, \mathbf{u} + \frac{1 - \cos(m t)}{m} \, \mathbf{b} \right)`],
          symbols: [
            { tex: 't', code: 'let t', means: '밑동 0에서 잎 끝 1까지' },
            { tex: 'm', code: 'let m', means: '휜 정도 (라디안)' },
            { tex: tex`\mathbf{b}`, code: 'bendDir', means: '눕는 쪽' },
            { tex: 'H', code: 'height', means: '잎의 길이' },
          ],
          text: ['정점을 옆으로 밀기만 하면 바람이 셀수록 잎이 길어집니다. 원호를 따라 휘면 아무리 누워도 길이가 그대로입니다. 접선을 바로 알 수 있어 Normal도 식에서 나옵니다.'],
        },
      ],
      resources: [GRASS, { label: 'meadow grass blade vertices', use: 'read', holds: '잎 한 가닥의 폭과 높이' }, FRAME, COLOR],
      code: [
        { source: LAND, from: 'let size = i32(material.ringSize + 0.5);', to: 'if (dot(fromCamera, material.cameraForward)', note: 'Vertex Shader: 번호에서 자리를 얻고, 그리지 않을 잎을 고릅니다.' },
        { source: LAND, from: 'let m = min(length(bend), MAX_BEND);', to: 'let world = spine + side', note: 'Vertex Shader: 원호를 따라 휩니다.' },
      ],
      related: [TSUSHIMA_GRASS, GRASS_GEMS, JARZYNSKI],
    },
    {
      id: 'wind',
      title: 'Gust Wave',
      text: ['바람이 멎은 풀밭과 가장 센 풀밭입니다. 돌풍은 띠를 이루어 지나가고, 띠가 닿은 풀은 누우면서 밝아집니다. 먼 땅의 색도 같은 띠를 따라 밝아져, 풀이 없는 먼 곳까지 바람이 이어집니다.'],
      before: shot('calm', '바람 없음'),
      after: shot('windy', '가장 센 바람'),
      buffers: [shot('gust-view', '돌풍의 세기')],
      why: [
        {
          title: '바람에 밀려가는 띠',
          formula: [tex`w = \sin(0.11 a + 1.6 \sin(0.045 c)) + \frac{1}{2} \sin(0.23 a + 0.07 c)`, tex`g = \text{smoothstep}(0.1, \, 1.3, \, w) \, W`],
          symbols: [
            { tex: 'a', code: 'let along', means: '바람 방향으로 잰 자리에서 바람이 나아간 거리를 뺀 값' },
            { tex: 'c', code: 'let across', means: '바람을 가로지르는 방향으로 잰 자리' },
            { tex: 'W', code: 'material.windStrength', means: '지금 바람의 세기' },
          ],
          text: [
            '바람이 나아간 거리를 빼면 무늬가 통째로 바람과 함께 움직입니다. 옆 방향으로 한 번 더 굽힌 Sine을 넣어 곧은 줄이 아니라 굽이치는 띠가 됩니다.',
            '거리는 매 프레임 더해서 쌓습니다. 시간에 빠르기를 곱하면, 바람의 빠르기가 바뀌는 순간 띠가 멀리 건너뜁니다.',
          ],
        },
      ],
      resources: [GRASS, GROUND],
      code: [
        { source: LAND, fn: 'landGust', note: 'Vertex·Fragment Shader: 돌풍의 세기입니다. 풀과 땅이 같이 씁니다.' },
        { source: LAND, from: 'let gust = landGust(xz, seed);', to: 'var bend = windDir * lean', note: 'Vertex Shader: 돌풍으로 눕고, 잎마다 다른 박자로 떱니다.' },
      ],
      related: [CRYSIS_VEGETATION],
    },
    {
      id: 'televisions',
      title: 'Instancing: 하늘의 텔레비전',
      text: ['하늘을 칸으로 나눠 플레이어 둘레의 칸에만 텔레비전을 매답니다. 수백 대이지만 Draw는 본체, 줄, 빛 번짐의 세 번입니다. 가까운 여섯 대는 풀과 땅을 비춥니다.'],
      before: ground,
      after: clear,
      why: [
        {
          title: '텔레비전이 비추는 빛',
          formula: [tex`E = \sum_{i=1}^{6} L_i \, \frac{s_i^2}{r_i^2 + s_i^2} \left( 0.8 \max(-\mathbf{l} \cdot \mathbf{f}_i, 0) + 0.2 \right)`],
          symbols: [
            { tex: 's_i^2', code: 'let size2', means: '화면 크기의 제곱' },
            { tex: 'r_i^2', code: 'let r2', means: '화면까지 거리의 제곱' },
            { tex: tex`\mathbf{f}_i`, code: 'material.tvFacing[i].xyz', means: '화면이 향한 쪽' },
          ],
          text: ['크기의 제곱을 나눠 가지면 바로 앞에서도 1을 넘지 않고, 큰 화면일수록 멀리까지 비춥니다. 화면 앞쪽은 밝고 뒤쪽에도 조금은 새어 나옵니다. 순위에서 밀려나는 텔레비전은 꼴찌에 가까울수록 옅어지게 해, 여섯 대가 바뀌는 순간이 보이지 않습니다.'],
        },
      ],
      resources: [
        { label: 'meadow-sky-tv instances', use: 'read', holds: '자리와 크기, 회전, 색 몫, 지금 내는 빛' },
        { label: 'merged vertices', use: 'read', holds: '부품을 합친 텔레비전 하나. UV1에 부품 번호' },
        { label: 'material meadow sky tv', use: 'read', holds: '부품마다의 색, 시각' },
        GROUND,
        GRASS,
      ],
      code: [
        { source: LAND, fn: 'landTvLight', note: 'Vertex·Fragment Shader: 가까운 여섯 대의 빛을 더합니다.' },
        { source: TYPES, fn: 'skyTvInstance', note: 'Vertex Shader: 인스턴스 값을 읽습니다.' },
      ],
      related: [INSTANCING],
    },
    {
      id: 'air',
      title: 'Fog가 하늘색인 까닭',
      text: ['같은 장면에 공기를 채웠습니다. 먼 땅과 거인이 뒤의 하늘로 녹으면서 크기가 살아납니다. 높이 말려 올라간 땅은 구름에 잠겨 끝이 보이지 않습니다.'],
      before: clear,
      after: air,
      why: [
        {
          title: '세 겹의 안개',
          formula: [tex`F = 1 - e^{-d / D} \, \left( 1 - m \, (1 - e^{-d / 60}) \, e^{-y / 5.5} \right) (1 - C(y))`],
          symbols: [
            { tex: 'd', code: 'let d', means: '카메라까지의 거리' },
            { tex: 'D', code: 'frame.fog.y', means: '안개의 길이 620' },
            { tex: 'm', code: 'material.airMist', means: '낮은 곳에 고인 물안개의 짙기' },
            { tex: 'C(y)', code: 'let cover', means: '높은 곳을 삼키는 구름' },
          ],
          text: [
            '빛은 지나온 거리마다 일정한 비율로 흩어지므로 지수로 줄어듭니다. 여기에 낮은 곳의 물안개와 높은 곳의 구름을 곱합니다. 곱셈이라 무엇을 켜고 꺼도 0과 1 사이를 벗어나지 않습니다.',
            '섞는 색은 한 가지가 아니라 그 방향의 하늘색입니다. 안개를 한 색으로 칠하면 먼 땅이 하늘과 다른 색의 판으로 남습니다. 뒤에 있을 하늘색으로 섞어야 윤곽이 사라집니다.',
          ],
        },
        {
          title: '구름의 결',
          text: ['Noise의 자리를 다른 Noise로 비튼 뒤 읽으면 연기처럼 감긴 무늬가 됩니다. 방향을 높이로 나눠 평면에 펴면 지평선 쪽 결이 촘촘해져 구름이 머리 위에서 멀리까지 덮인 것처럼 보입니다.'],
        },
      ],
      resources: [FRAME, { label: 'material meadow sky', use: 'read', holds: '지평선의 빛, 물안개, 구름의 높이와 시각' }, COLOR],
      code: [
        { source: AIR, fn: 'airFog', note: 'Fragment Shader: 안개가 가린 몫입니다.' },
        { source: AIR, fn: 'airSky', note: 'Fragment Shader: 한 방향의 하늘색입니다. 하늘과 안개가 같이 씁니다.' },
        { source: AIR, fn: 'airCloud', note: 'Fragment Shader: 구름의 짙고 옅음입니다.' },
      ],
      related: [IQ_FOG, IQ_WARP],
    },
    {
      id: 'giant',
      title: 'Inverse Kinematics로 걷는 거인',
      text: ['거인의 발은 땅의 한 자리에 박혀 있고, 다리는 그 발에 맞춰 굽습니다. 살갗의 결은 Fragment Shader가 새깁니다. 어깨 위는 뒤의 하늘이 비쳐 사라집니다.'],
      before: shot('body', '비치지 않는 몸'),
      after: shot('giant', '공기에 녹는 몸'),
      why: [
        {
          title: '발의 자리에서 무릎의 각으로',
          formula: [tex`\cos \theta_{knee} = \frac{d^2 - a^2 - b^2}{2ab} , \quad \theta_{hip} = \text{atan2}(z, y) + \text{asin} \left( \frac{b \sin \theta_{knee}}{d} \right)`],
          symbols: [
            { tex: 'a', code: 'THIGH', means: '넓적다리의 길이' },
            { tex: 'b', code: 'SHIN', means: '정강이의 길이' },
            { tex: 'd', code: 'const length', means: '엉덩이에서 발목까지의 거리' },
          ],
          text: [
            '엉덩이, 무릎, 발목은 세 변의 길이를 아는 삼각형입니다. 코사인 법칙이면 무릎의 각이 한 번에 나옵니다. 되풀이해서 찾을 필요가 없습니다.',
            '흔한 걷기 애니메이션은 다리를 흔들고 몸을 옮겨 발이 땅에서 미끄러집니다. 키가 300이 넘으면 조금만 미끄러져도 무게가 사라지므로, 발을 먼저 놓고 골반과 다리를 거꾸로 풀었습니다.',
          ],
        },
        {
          title: '비치는데 겹쳐 보이지 않게',
          text: ['반투명한 몸을 그대로 그리면 팔 너머로 갈비와 등까지 겹쳐 보입니다. 먼저 Depth만 적고, 같은 Depth인 면에만 색을 칠합니다. 맨 앞의 면 하나만 남아 몸 전체가 한 겹의 안개처럼 비칩니다. 두 번 그린 정점이 조금도 어긋나지 않게 자리 계산에 invariant를 붙였습니다.'],
        },
      ],
      resources: [
        { label: 'meadow-giant vertices', use: 'read', holds: '쉬는 자세의 몸. Position과 Normal' },
        { label: 'material meadow giant', use: 'read', holds: '거인 일곱의 자세, 색, 사라지는 높이' },
        { label: 'material meadow giant depth', use: 'read', holds: 'Depth만 그릴 때 읽는 같은 자세' },
        { label: 'scene depth', use: 'both', holds: '먼저 적은 몸의 Depth와 견준다' },
        COLOR,
      ],
      code: [
        { source: GIANTS, from: 'const down = Math.sqrt(Math.max(1e-6', to: 'const hip = Math.atan2(tz, down)', note: '두 마디 다리를 풉니다 (TypeScript).' },
        { source: TYPES, fn: 'giantPosed', note: 'Vertex Shader: 받은 각으로 관절마다 굽힙니다.' },
        { source: TYPES, fn: 'giantRelief', note: 'Fragment Shader: 갈비와 힘줄의 높낮이입니다.' },
      ],
      used: [MIKKELSEN],
      related: [INVERSE_KINEMATICS, LAW_OF_COSINES, SURFACE_NETS, IQ_SMIN],
    },
    {
      id: 'rain',
      title: 'Procedural Rain',
      text: ['빗줄기 3만 개가 카메라 둘레의 상자 안에만 내립니다. 상자를 벗어난 줄기는 반대쪽에서 다시 나타나므로, 넓은 초원 어디를 걸어도 비가 내립니다.'],
      before: air,
      after: rain,
      why: [
        {
          title: '상자 하나로 온 하늘의 비를',
          formula: [tex`\mathbf{x} = \mathbf{o} + \left( \mathbf{r} \, \mathbf{S} + \mathbf{D}(t) - \mathbf{o} \right) \, \text{mod} \, \mathbf{S}`],
          symbols: [
            { tex: tex`\mathbf{o}`, code: 'let origin', means: '카메라를 따라다니는 상자의 모서리' },
            { tex: tex`\mathbf{r}`, code: 'let seed', means: '줄기 번호를 Hash한 난수' },
            { tex: tex`\mathbf{S}`, code: 'material.boxSize', means: '상자의 크기' },
            { tex: tex`\mathbf{D}(t)`, code: 'material.drift', means: '바람에 밀리고 떨어진 거리' },
          ],
          text: [
            '줄기의 자리를 월드에서 정하고 상자 크기로 나눈 나머지만 씁니다. 카메라가 움직여도 이미 보이던 줄기는 월드에서 제자리를 지키고, 상자 끝을 넘은 것만 반대편으로 갑니다. 끝에서는 투명하게 해 바뀌는 순간을 감춥니다.',
            '줄기의 길이는 셔터가 열린 동안 떨어진 거리입니다. 정적이 오면 셔터 시간을 0으로 줄여, 줄이 짧아지며 허공에 멈춘 방울이 됩니다.',
          ],
        },
      ],
      resources: [{ label: 'material meadow rain', use: 'read', holds: '상자, 밀린 거리, 빠르기, 줄기의 폭' }, { label: 'meadow rain streak vertices', use: 'read', holds: '줄기 하나의 네 모서리' }, FRAME],
      code: [{ source: TYPES, from: 'let seed = vec3f(pcg3d(vec3u(id, id * 7u + 3u, 1898u)))', to: 'var world = mix(head, tail, corner.y);', note: 'Vertex Shader: 번호에서 줄기의 머리와 꼬리를 얻습니다.' }],
      related: [JARZYNSKI],
    },
    {
      id: 'lightning',
      title: 'Lightning',
      text: ['번개가 치기 직전과 친 순간입니다. 줄기만 그리는 것이 아니라 장면의 빛 전체가 함께 바뀝니다. 빛의 방향이 번개 쪽으로 기울고 하늘과 안개도 밝아집니다.'],
      before: shot('dark', '치기 직전'),
      after: shot('flash', '친 순간'),
      why: [
        {
          title: '번쩍임의 모양',
          formula: [tex`f(t) = \max_k \, s_k \, e^{-(t - t_k) / 0.07}`],
          symbols: [
            { tex: 't_k', code: 'offset', means: 'k번째 번쩍임이 시작한 때' },
            { tex: 's_k', code: 'strength', means: '그 번쩍임의 세기' },
            { tex: '0.07', code: 'LIGHTNING.pulseDecay', means: '잦아드는 시간 (초)' },
          ],
          text: [
            '번개는 한 번에 여러 차례 깜빡입니다. 순식간에 밝아졌다가 지수로 사그라드는 번쩍임을 둘에서 넷 겹치면 그 떨림이 나옵니다.',
            '빛은 Shader에서 등을 하나 더 셈하지 않고 장면의 해를 잠깐 빌립니다. 해의 방향을 번개 쪽으로 옮기고 세기를 더하면 풀, 텔레비전, 거인이 모두 같은 쪽에서 밝아집니다. 비용은 늘지 않습니다.',
          ],
        },
      ],
      resources: [
        FRAME,
        { label: 'meadow bolt vertices', use: 'read', holds: '줄기와 곁가지의 마디. 번개가 칠 때만 다시 올린다' },
        { label: 'material meadow bolt', use: 'read', holds: '밝기와 줄기의 폭' },
      ],
      code: [
        { source: LIGHTNING, from: 'for (const { offset, strength } of strike.pulses) {', to: 'if (age >= offset) flash', note: '번쩍임 가운데 가장 밝은 것을 고릅니다 (TypeScript).' },
        { source: WORLD, from: 'const pull = Math.min(1, flash) * directionPull;', to: 'background: [Math.min(1, sky[0])', note: '장면의 빛을 번개로 바꿉니다 (TypeScript).' },
      ],
    },
    {
      id: 'lens',
      title: 'Lens Distortion과 Wet Lens',
      text: ['싸구려 광각 렌즈처럼 가장자리를 휘고 색을 가릅니다. 젖은 렌즈라 전체가 조금 흐리고, 맺힌 방울 속만 또렷합니다.'],
      before: rain,
      after: lensed,
      why: [
        {
          title: '가장자리에서만 색이 갈라지는 까닭',
          formula: [tex`\mathbf{q}' = \mathbf{q} \, \frac{1 + e \, r^4}{1 + e} , \quad \mathbf{q}_{R} = \mathbf{q}' (1 + c \, r^2) , \quad \mathbf{q}_{B} = \mathbf{q}' (1 - c \, r^2)`],
          symbols: [
            { tex: 'r^2', code: 'let r2', means: '화면 가운데에서 잰 거리의 제곱' },
            { tex: 'e', code: 'params.edge', means: '휘는 정도' },
            { tex: 'c', code: 'params.chroma', means: '색이 갈라지는 정도' },
          ],
          text: ['유리는 색마다 조금씩 다르게 굴절합니다. 렌즈 가운데로 들어온 빛은 거의 꺾이지 않아 색이 맞고, 가장자리로 갈수록 어긋납니다. 빨강은 조금 바깥, 파랑은 조금 안쪽을 읽어 이를 흉내 냅니다.'],
        },
        {
          title: '흐림은 Mipmap에서',
          text: ['넓게 흐리려고 여러 번 읽는 대신, 화면을 반씩 줄인 Mipmap의 작은 단을 한 번 읽습니다. 방울 안에서는 방울의 Normal만큼 비껴 원래 크기의 그림을 읽습니다. 굴절을 정확히 계산하지 않아도 뒤집힌 풍경이 맺힌 것처럼 보입니다.'],
        },
      ],
      resources: [
        { label: 'scene color', use: 'both', holds: '표본을 푼 장면의 색. 젖은 렌즈의 결과를 다시 쓴다' },
        { label: 'post lensDistortion', use: 'both', holds: '휜 그림과 Mipmap 열한 단' },
        { label: 'wetLens noise', use: 'read', holds: '방울이 맺힐 자리를 정하는 난수' },
      ],
      code: [
        { source: LENS, fn: 'fs', note: 'Fragment Shader: 휘고 색을 가릅니다.' },
        { source: WET, from: 'let q = u * x * TAU', to: 'color = inputAtLod(u - v.xy', note: 'Fragment Shader: 방울 속에서 비껴 읽습니다.' },
      ],
    },
    {
      id: 'tape',
      title: 'Videotape',
      text: ['HUD를 얹은 다음 테이프에 녹화한 것처럼 무르게 만듭니다. 색이 옆으로 번지고 줄이 떨리며, 맨 아래에는 헤드가 바뀌는 자국이 남습니다. 끝으로 그레인과 주사선, 비네트를 입힙니다.'],
      before: lensed,
      after: final,
      buffers: [shot('tape', 'HUD와 테이프까지')],
      why: [
        {
          title: '밝기는 또렷한데 색만 번지는 까닭',
          formula: [tex`Y(x) = \sum_i w_i \, Y_0(x + 0.8 i) , \quad C(x) = \sum_j v_j \, C_0 \left( x + \frac{7}{4} j - 3.2 \right)`],
          symbols: [
            { tex: 'Y', code: 'luma', means: '밝기. 좁게 섞는다' },
            { tex: 'C', code: 'chroma', means: '색. 아홉 자리를 넓게 섞는다' },
            { tex: '0.8', code: 'let narrow', means: '밝기를 섞는 간격. 640픽셀 폭으로 친 값' },
            { tex: tex`\frac{7}{4}`, code: 'let wide', means: '색을 섞는 간격' },
          ],
          text: [
            '비디오테이프는 밝기와 색을 따로 적고, 색에는 훨씬 좁은 대역만 줍니다. 눈이 색의 해상도에 둔하기 때문입니다. 그래서 윤곽은 남아 있는데 색만 옆으로 흐릅니다. 두 값을 나눠 다른 폭으로 섞으면 이 모습이 그대로 나옵니다.',
            'HUD는 테이프보다 앞에서 얹습니다. 카메라가 화면에 찍어 넣은 글자이니 영상과 함께 번져야 합니다.',
          ],
        },
      ],
      resources: [
        { label: 'post camcorderHud', use: 'both', holds: 'HUD를 얹은 그림' },
        { label: 'meadow hud atlas', use: 'read', holds: 'HUD의 글자. 시각이 바뀔 때 다시 올린다' },
        { label: 'meadow tape params', use: 'read', holds: '번짐, 떨림, 잡음의 세기와 시각' },
        { label: 'scene color', use: 'write', holds: '테이프를 지난 그림' },
      ],
      code: [{ source: TAPE, from: 'let narrow = params.softness / 640.0;', to: 'chroma = chroma + (vec3f(hash(', note: 'Fragment Shader: 밝기와 색을 다른 폭으로 섞습니다.' }],
      related: [VHS],
    },
  ],
  credits: [
    {
      title: 'Rain drops on screen',
      url: 'https://www.shadertoy.com/view/ldSBWW',
      author: 'Élie Michel, 2017. 젖은 렌즈의 맺힌 방울을 옮겨 고쳤습니다',
      license: { name: 'CC BY 3.0', url: 'https://creativecommons.org/licenses/by/3.0/' },
    },
  ],
};
