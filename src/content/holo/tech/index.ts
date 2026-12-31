import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { BELCOUR, CHAPMAN, JIMENEZ, MIKKELSEN, PBD, TEN_MINUTE, VIVACE } from '../../../lib/techPage/references';
import flareWgsl from '../../../lib/shading/post/gpu/lensFlare.wgsl?raw';
import surface from '../../../lib/shading/wgsl/surface.wgsl?raw';
import sim from '../graphics/gpu/clothSim.ts?raw';
import simWgsl from '../graphics/gpu/clothSim.wgsl.ts?raw';
import types from '../graphics/gpu/holoTypes.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('holo');
const SIM = source('src/content/holo/graphics/gpu/clothSim.wgsl.ts', simWgsl);
const CLOTH = source('src/content/holo/graphics/gpu/clothSim.ts', sim);
const TYPES = source('src/content/holo/graphics/gpu/holoTypes.ts', types);
const SURFACE = source('src/lib/shading/wgsl/surface.wgsl', surface);
const FLARE = source('src/lib/shading/post/gpu/lensFlare.wgsl', flareWgsl);
const tex = String.raw;

const flat = shot('flat', '구기기 전');
const shape = shot('shape', '구긴 뒤');
const normal = shot('normal', 'Ripple과 Weave');
const film = shot('film', '무지개빛');
const reflect = shot('reflect', 'Studio Reflection');
const lit = shot('lit', 'Diffuse와 Specular');
const sparkle = shot('sparkle', 'Sparkle');
const final = shot('final', '완성 화면');

const SURFACE_READ = { label: 'holo cloth surface', use: 'read', holds: '정점마다 Position과 Normal (vec4f 둘). Vertex Shader가 번호로 읽는다' } as const;
const MATERIAL = { label: 'material holo cloth', use: 'read', holds: '물결, 무지개빛, 반짝임의 값과 시각' } as const;
const TARGET = { label: 'scene msaa color', use: 'write', holds: 'Tone Mapping까지 끝낸 색. 표본 네 개' } as const;

export const holoTech: TechPage = {
  content: 'holo',
  title: '구겨진 무지개',
  intro: [
    '바닥에 깔린 홀로그램 천을 손으로 구기고 폅니다. 천은 GPU에서 시뮬레이션하고, 정점의 자리가 CPU를 거치지 않고 바로 화면으로 갑니다.',
    '무지개빛은 텍스처가 아니라 보는 각, 접힌 비탈, 흐르는 물결로 정하는 색입니다. 단계 그림은 정해 둔 손동작으로 천을 똑같이 구긴 뒤 멈춘 것입니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '천을 평평하게 깔아 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: [
        '88×88개의 점을 5cm 간격으로 놓은 배열을 만들어 지금 자리(points)와 지난 자리(previous)에 똑같이 씁니다. 두 자리가 같으면 속도가 0입니다. 굽힘을 지키는 길이(lengths)도 펼친 천의 길이로 채웁니다.',
      ],
      fills: ['holo cloth points', 'holo cloth previous', 'holo cloth lengths'],
    },
    {
      title: '제약 묶음을 Uniform에 적어 둔다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['거리 제약을 열여섯 묶음으로 나누고, 묶음마다 어느 점과 어느 점을 잇는지 256 B 간격으로 적습니다. 256 B는 WebGPU가 Uniform의 시작 자리에 요구하는 간격입니다. 풀 때는 Bind Group만 바꿔 끼우면 되니 같은 셰이더로 모든 묶음을 풉니다.'],
      fills: ['holo cloth ties'],
      code: [{ source: SIM, from: 'export const CLOTH_TIES: readonly', to: '];', note: '묶음 열여섯 개입니다 (TypeScript).' }],
    },
    {
      title: '정점에는 번호만 담는다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['Vertex Buffer의 Position 자리에 좌표가 아니라 (정점 번호, u, v)를 넣습니다. 진짜 자리는 Vertex Shader가 그 번호로 Storage Buffer에서 읽으므로, 천이 움직여도 정점을 다시 올리지 않습니다.'],
      fills: ['holo cloth vertices', 'holo cloth indices'],
    },
    {
      title: 'Compute Pipeline 여덟 개를 만든다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['한 셰이더 안의 시작 함수마다 Pipeline을 하나씩 만듭니다. 비동기로 만들고, 다 될 때까지는 시뮬레이션을 시작하지 않습니다.'],
      code: [{ source: CLOTH, from: 'const ENTRIES = [', to: 'const ENTRIES = [', note: '한 걸음을 이루는 Compute 함수들입니다 (TypeScript).' }],
    },
    {
      title: '손의 자리를 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['1/120초 걸음마다 손의 자리, 옮긴 거리, 구기기인지 펴기인지를 씁니다. 한 프레임에 네 걸음까지 한꺼번에 적고 Compute Pass 하나에서 모두 풉니다.'],
      fills: ['holo cloth steps'],
    },
    {
      title: '점의 자리를 거꾸로 읽어 온다',
      where: 'GPU → CPU',
      when: '천이 움직이는 동안 몇 프레임마다',
      text: ['마우스가 천의 어디를 눌렀는지는 CPU가 알아야 합니다. points를 MAP_READ 버퍼로 복사하고 mapAsync로 기다렸다가 읽습니다. 기다리는 동안 그리기를 멈추지 않으므로 몇 프레임 늦은 모양을 쓰게 되지만, 누른 자리를 찾는 데는 충분합니다.'],
      fills: ['holo cloth read'],
      code: [{ source: CLOTH, from: 'private stepRead(frame', to: '.catch(() => {});', note: 'GPU에서 CPU로 읽어 옵니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'cloth',
      title: 'Compute Cloth Simulation',
      text: ['점 7,744개를 거리 제약으로 묶고, 손이 끌면 주름이 솟게 합니다. 색은 면의 Normal입니다. 초록은 위를 보는 평평한 면이고, 접힌 비탈에서 색이 바뀝니다.', '한 걸음은 움직이기, 제약 풀기, 천끼리 밀어내기, 바닥 마찰, 주름 기억하기의 차례입니다.'],
      before: flat,
      after: shape,
      why: [
        {
          title: '왜 힘 대신 위치를 고치나',
          formula: [tex`\mathbf{x} \leftarrow \mathbf{x} + 0.986 \, (\mathbf{x} - \mathbf{x}_{\text{prev}}) + \mathbf{g} \, \Delta t^2`, tex`\Delta \mathbf{x} = \frac{s}{2} \, \frac{|\mathbf{d}| - L}{|\mathbf{d}|} \, \mathbf{d}`],
          symbols: [
            { tex: tex`\mathbf{x}_{\text{prev}}`, code: 'previous[k].xyz', means: '지난 걸음의 자리. 속도를 따로 저장하지 않는다 (Verlet)' },
            { tex: tex`\mathbf{d}`, code: 'let d', means: '묶인 두 점을 잇는 벡터' },
            { tex: 'L', code: 'goal', means: '지켜야 할 길이' },
            { tex: 's', code: 'ties.stiffness', means: '단단함. 이웃은 1, 대각은 0.3' },
          ],
          text: [
            '용수철의 힘으로 풀면 천이 뻣뻣할수록 시간 간격을 잘게 쪼개지 않는 한 터집니다. Position Based Dynamics는 늘어난 만큼 두 점을 바로 당겨 제자리에 놓으므로, 값이 커져서 터지는 일이 없습니다. 손으로 마구 끌어도 버텨야 하는 놀이에 맞습니다.',
            '이웃끼리는 단단히, 대각은 느슨하게 묶어 비스듬히도 접힙니다. 네 칸 건너의 점도 묶어서 잔주름 대신 넓고 둥근 접힘이 섭니다.',
          ],
        },
        {
          title: '왜 제약을 열여섯 묶음으로 나누나',
          text: [
            'GPU에서 모든 제약을 한꺼번에 풀면, 한 점을 두 제약이 동시에 고쳐 써서 값이 섞입니다. 점을 나눠 쓰지 않는 제약끼리 묶으면(Graph Coloring) 묶음 안은 순서 없이 병렬로 풀 수 있습니다. 격자에서는 짝수 칸과 홀수 칸으로 가르면 되므로 여덟 방향 × 2 = 16묶음입니다.',
            '앞 묶음의 결과를 다음 묶음이 바로 이어 쓰는 Gauss-Seidel이라, 모두 따로 계산해 평균하는 Jacobi보다 적은 반복으로 모양이 잡힙니다. 한 걸음에 여섯 번 되풀이합니다.',
          ],
        },
        {
          title: '접힌 천끼리는 어떻게 뚫지 않나',
          formula: [tex`\text{hash}(\mathbf{c}) = (c_x \, p_1 \oplus c_y \, p_2 \oplus c_z \, p_3) \, \text{mod} \, 16384`],
          symbols: [
            { tex: tex`\mathbf{c}`, code: 'vec3i(floor(p / REACH))', means: '점이 든 칸의 번호. 칸 크기가 곧 밀어내는 거리다' },
            { tex: 'p_1', code: '92837111', means: '큰 수. 이웃한 칸이 서로 다른 자리로 흩어지게 한다' },
          ],
          text: ['모든 점의 쌍은 3천만 개가 넘습니다. Spatial Hash에 점을 담아 두면 둘레 27칸만 보면 됩니다. 칸에 점을 담는 차례는 실행할 때마다 달라지는데, 소수는 더하는 차례에 따라 끝자리가 바뀝니다. 그래서 밀어낼 거리를 정수로 바꿔 더해 늘 같은 결과가 나오게 했습니다.'],
        },
      ],
      resources: [
        { label: 'holo cloth steps', use: 'read', holds: '손의 자리와 할 일, 걸음의 시간' },
        { label: 'holo cloth ties', use: 'read', holds: '제약 묶음마다 이을 점, 색, 단단함' },
        { label: 'holo cloth points', use: 'both', holds: '점의 지금 자리' },
        { label: 'holo cloth previous', use: 'both', holds: '점의 지난 자리' },
        { label: 'holo cloth lengths', use: 'both', holds: '굽힘이 지키는 길이 넷. 접힌 채로 두면 조금씩 줄어 주름을 기억한다' },
        { label: 'holo cloth pushes', use: 'both', holds: '천끼리 밀어낼 거리' },
        { label: 'holo cloth hash counts', use: 'both', holds: 'Spatial Hash 칸마다 담긴 점의 수 (Atomic)' },
        { label: 'holo cloth hash ids', use: 'both', holds: '칸마다 점 번호 여덟 개까지' },
        { label: 'holo cloth surface', use: 'write', holds: '그릴 면' },
      ],
      code: [
        { source: SIM, fn: 'solve', note: 'Compute Shader: 묶음 하나의 거리 제약을 풉니다.' },
        { source: SIM, from: 'let before = points[k].xyz;', to: 'p.y -=', note: 'Compute Shader: 지난 자리와의 차이로 움직입니다.' },
        { source: SIM, from: 'fn hashCellOf(', to: '(HASH_CELLS - 1u);', note: 'Compute Shader: 점이 들어갈 칸입니다.' },
        { source: SIM, fn: 'separate', note: 'Compute Shader: 가까운 천끼리 밀어냅니다.' },
      ],
      related: [PBD, VIVACE, TEN_MINUTE],
    },
    {
      id: 'surface',
      title: 'B-Spline Surface와 Bump',
      text: ['88×88점을 그대로 그리면 각이 보입니다. 점을 조종점으로 삼은 매끄러운 면을 세 배 촘촘하게 만들고, 그 위에 녹아 흐르는 물결과 가는 실의 결을 Normal에만 새깁니다.'],
      before: shape,
      after: normal,
      why: [
        {
          title: '왜 3차 B-Spline인가',
          formula: [tex`\mathbf{P}(t) = \frac{(1-t)^3 \mathbf{p}_0 + (3t^3 - 6t^2 + 4) \mathbf{p}_1 + (-3t^3 + 3t^2 + 3t + 1) \mathbf{p}_2 + t^3 \mathbf{p}_3}{6}`],
          symbols: [
            { tex: 't', code: 't: f32', means: '두 점 사이의 자리 0~1' },
            { tex: tex`(1-t)^3`, code: 'u * u * u', means: '첫 점의 몫. 넷을 더하면 늘 1이다' },
          ],
          text: ['이어지는 곳에서 자리, 기울기, 휘어짐까지 끊기지 않아 반사가 꺾여 보이지 않습니다. 점을 정확히 지나지 않고 조금 안쪽으로 부드럽게 깎이는 성질도 천에는 이롭습니다. 식을 미분하면 두 방향의 접선이 나오고, 둘을 외적하면 Normal입니다.'],
        },
        {
          title: '물결은 왜 화면 미분으로 새기나',
          formula: [tex`\nabla h = \frac{(\mathbf{p}_y \times \mathbf{n}) \, h_x + (\mathbf{n} \times \mathbf{p}_x) \, h_y}{\mathbf{p}_x \cdot (\mathbf{p}_y \times \mathbf{n})} , \quad \mathbf{n}^{\text{new}} \propto \mathbf{n} - k \, \nabla h`],
          symbols: [
            { tex: tex`\mathbf{p}_x`, code: 'dpx', means: '오른쪽 픽셀까지 월드 자리가 변한 양. 아래쪽은 dpy' },
            { tex: 'h_x', code: 'dhx', means: '오른쪽 픽셀까지 높이가 변한 양' },
            { tex: 'k', code: 'strength', means: '요철의 깊이' },
          ],
          text: ['천은 계속 늘고 접혀 표면의 접선을 미리 저장할 수 없습니다. 이 방법은 이웃 픽셀과의 차이만으로 면을 따라가는 높이의 기울기를 구합니다. 결이 픽셀보다 잘아지면 미분이 엉뚱해지므로 fwidth로 크기를 재서 서서히 뺍니다.'],
        },
      ],
      resources: [{ label: 'holo cloth points', use: 'read', holds: '조종점. 정점마다 둘레 16점을 읽는다 (Compute)' }, { ...SURFACE_READ, use: 'both' }, { label: 'holo cloth vertices', use: 'read', holds: '정점 번호와 UV' }, { label: 'holo cloth indices', use: 'read', holds: '262×262 정점을 잇는 삼각형' }, MATERIAL, TARGET],
      code: [
        { source: SIM, fn: 'splineWeight', note: 'Compute Shader: 네 점의 몫입니다.' },
        { source: SURFACE, fn: 'surfaceBump', note: 'Fragment Shader: 높이로 Normal을 기울입니다.' },
        { source: TYPES, fn: 'holoRipple', note: 'Fragment Shader: Sine으로 자리를 두 번 비틀어 녹아 흐르는 물결을 만듭니다.' },
      ],
      related: [MIKKELSEN],
    },
    {
      id: 'film',
      title: 'Iridescence',
      text: ['보는 각, 접힌 기울기, 자리, 물결, 시간을 더한 값 하나가 분홍, 보라, 하늘, 민트, 연노랑으로 도는 색 고리의 자리를 정합니다. 접힌 비탈마다 다른 색이 돋습니다.'],
      before: normal,
      after: film,
      why: [
        {
          title: '왜 보는 각에 따라 색이 바뀌나',
          formula: [tex`\phi = 1.6 \, (1 - \mathbf{n} \cdot \mathbf{v}) + 2.5 \, (1 - |\mathbf{N} \cdot \mathbf{up}|) + \ldots`],
          symbols: [
            { tex: tex`\phi`, code: 'phase', means: '색 고리의 자리. 1이 한 바퀴' },
            { tex: '1.6', code: 'material.filmAngle', means: '보는 각이 색을 돌리는 세기' },
            { tex: '2.5', code: 'material.filmFold', means: '접힌 기울기가 색을 돌리는 세기' },
          ],
          text: [
            '실제 홀로그램 호일은 표면의 가는 홈에서 회절한 빛이 각도마다 다른 파장으로 겹쳐 색을 냅니다. 핵심은 색이 표면에 칠해진 것이 아니라 빛과 눈이 이루는 각에 달렸다는 점입니다.',
            '여기서는 파장을 계산하지 않고 각을 색 고리의 자리로 바로 바꿉니다. 실제 회절에는 없는 "접힌 기울기" 항을 크게 넣어, 구기면 비탈마다 색이 돋고 펴면 한 빛으로 돌아오게 했습니다. 물리보다 놀이의 반응을 앞세운 선택입니다.',
          ],
        },
      ],
      resources: [SURFACE_READ, MATERIAL, { label: 'frame uniforms', use: 'read', holds: '카메라 위치와 행렬, 해 방향과 색' }, TARGET],
      code: [
        { source: TYPES, from: 'let tilt = 1.0 - abs(', to: 'let film = mix(', note: '색 고리의 자리를 정합니다.' },
        { source: TYPES, fn: 'holoHue', note: '다섯 색을 잇는 고리입니다.' },
      ],
      related: [BELCOUR],
    },
    {
      id: 'reflect',
      title: 'Procedural Studio Reflection',
      text: ['금속 호일은 스스로의 색보다 비친 것으로 보입니다. 장면에는 비칠 것이 없으므로, 반사한 방향을 넣으면 밝기가 나오는 가상의 스튜디오를 둡니다. 접힌 곳에 검은 띠와 밝은 띠가 생겨 금속처럼 보입니다.'],
      before: film,
      after: reflect,
      why: [
        {
          title: '왜 띠 모양 조명인가',
          formula: [tex`I(\mathbf{r}) = 1.1 \left( \frac{\sin(3 \, r_y + 1.7 \, r_x + 0.6 \, r_z) + 1}{2} \right)^6 + 0.03 + \ldots`],
          symbols: [
            { tex: tex`\mathbf{r}`, code: 'r: vec3f', means: '시선이 표면에서 튕긴 방향' },
            { tex: '3', code: 'material.envStripes', means: '띠의 촘촘함' },
          ],
          text: ['제품 사진에서 금속 앞에 긴 조명을 세우는 것과 같은 까닭입니다. 고르게 밝은 곳을 비추면 어디나 같은 밝기라 굴곡이 읽히지 않습니다. 6제곱이 밝은 띠를 좁히고 사이를 어둡게 해, Normal이 조금만 돌아도 밝기가 크게 바뀝니다. Cube Map을 읽지 않고 식만으로 끝납니다.'],
        },
      ],
      resources: [SURFACE_READ, MATERIAL, TARGET],
      code: [
        { source: TYPES, fn: 'holoStudio', note: '반사한 방향의 밝기입니다.' },
        { source: TYPES, from: 'let r = reflect(-v, n);', to: 'var color =', note: '무지개빛에 반사와 Fresnel을 곱합니다.' },
      ],
    },
    {
      id: 'lit',
      title: 'Wrapped Diffuse, Sheen, Shadow',
      text: ['거울 같기만 하던 호일에 빛을 조금 퍼뜨려 천의 느낌을 섞습니다. 검게 비던 골이 색을 되찾습니다.', 'Shadow Map도 여기서 읽습니다. 이만큼 구겨서는 비탈이 햇빛보다 완만해 그림자가 거의 지지 않고, 크게 접으면 겹 아래가 어두워집니다.'],
      before: reflect,
      after: lit,
      why: [
        {
          title: '왜 빛을 등진 면까지 밝히나',
          formula: [tex`D = \max \left( \frac{\mathbf{n} \cdot \mathbf{l} + 0.4}{1.4}, \, 0 \right) , \quad S = (1 - \mathbf{n} \cdot \mathbf{v})^3`],
          symbols: [
            { tex: 'D', code: 'wrapped', means: '비탈 너머로 감아 도는 Diffuse' },
            { tex: 'S', code: 'fuzz', means: '비스듬히 본 가장자리의 옅은 빛 (Sheen)' },
          ],
          text: ['Lambert는 빛과 직각을 넘는 순간 0이 되어 얇은 천에는 딱딱합니다. 실제 천은 빛이 섬유 사이로 스며 조금 뒤까지 번집니다. 0.4를 더해 경계를 뒤로 밀고 1.4로 나눠 가장 밝은 곳은 그대로 둡니다. 산란을 계산한 것이 아니라 모양을 흉내 낸 식입니다.'],
        },
      ],
      resources: [SURFACE_READ, MATERIAL, { label: 'sun shadow map', use: 'read', holds: '해에서 본 천의 Depth. 천이 움직이므로 다시 그린다' }, { label: 'sun shadow uniforms', use: 'read', holds: '해의 Clip Space 행렬과 Bias' }, TARGET],
      code: [{ source: TYPES, from: 'let wrapped = max(', to: 'color += mix(vec3f(1.0), film, 0.25)', note: 'Diffuse, Sheen, Specular를 더합니다.' }],
    },
    {
      id: 'sparkle',
      title: 'Sparkle',
      text: ['천을 아주 잘게 나눈 칸 가운데 200칸에 하나를 골라, 보는 각과 시간에 따라 저마다 반짝이게 합니다. 작은 흰 점이라 잘 보이지 않지만, 다음 단계의 Lens Flare가 이 점을 씨앗으로 씁니다.'],
      before: lit,
      after: sparkle,
      why: [
        {
          title: '왜 24제곱을 하나',
          formula: [tex`g = \max(\sin(\omega \, t + 40 \, p + 18 \, \mathbf{v} \cdot \mathbf{h}), \, 0)^{24}`],
          symbols: [
            { tex: 'p', code: 'pick', means: '칸마다 다른 Hash 값' },
            { tex: tex`\omega`, code: '(1.2 + beat * 2.5)', means: '칸마다 다른 박자' },
            { tex: 'g', code: 'let glint', means: '반짝이는 정도 0~1' },
          ],
          text: ['Sine을 높이 거듭제곱하면 거의 늘 0이다가 꼭대기에서만 잠깐 1이 됩니다. 조각 하나가 눈과 딱 맞는 각이 될 때만 번쩍하는 모습입니다. 보는 방향 v가 들어 있어 카메라가 조금만 흔들려도 다른 점이 켜집니다.'],
        },
      ],
      resources: [MATERIAL, TARGET, { label: 'scene color', use: 'write', holds: '표본을 평균한 화면. 후처리의 입력이 된다' }],
      code: [{ source: TYPES, from: 'let su = input.uv', to: 'color += mix(vec3f(1.0), film, 0.15)', note: '칸마다 하나씩 반짝이는 점입니다.' }],
    },
    {
      id: 'final',
      title: 'Lens Flare와 Bloom',
      text: ['가장 밝은 점만 골라 별빛 줄기, Ghost, Halo로 늘이고, 마지막에 Bloom으로 번지게 합니다. 반짝이던 점이 십자 별이 됩니다.'],
      before: sparkle,
      after: final,
      buffers: [shot('flare', 'Bloom 없이 Lens Flare만')],
      why: [
        {
          title: '별빛 줄기는 어떻게 나오나',
          formula: [tex`R(\mathbf{u}) = \frac{3}{24} \sum_{k=1}^{4} \sum_{i=1}^{24} (1 - s_i)^3 \, B(\mathbf{u} - \mathbf{d}_k \, s_i) , \quad s_i = \frac{i}{24}`],
          symbols: [
            { tex: 'B', code: 'brightAtLod', means: 'Threshold를 넘은 밝은 점만 남긴 절반 크기 화면' },
            { tex: tex`\mathbf{d}_k`, code: 'let dir', means: '줄기의 방향과 길이' },
            { tex: 's_i', code: 'let s', means: '줄기를 따라간 정도 0~1' },
          ],
          text: ['빛을 뿌리는 대신, 픽셀마다 줄기를 거슬러 올라가며 밝은 점이 있는지 모읍니다. GPU는 여러 곳에 쓰기보다 여러 곳에서 읽기를 훨씬 잘하기 때문입니다. (1 − s)³이 끝을 가늘게 빼고, 끝으로 갈수록 무지개를 섞어 빛이 갈라지는 느낌을 냅니다.'],
        },
        {
          title: '왜 화면을 뒤집어 읽으면 Ghost가 되나',
          text: ['렌즈 알 사이에서 두 번 튕긴 빛은 화면 중심의 반대쪽에 맺힙니다. UV를 1 − uv로 뒤집고 중심을 지나는 선 위의 여러 자리에서 밝은 화면을 읽으면 그 상이 나옵니다. 흐린 Mip을 읽어 초점이 맞지 않은 둥근 얼룩으로 만듭니다.'],
        },
      ],
      resources: [
        { label: 'scene color', use: 'read', holds: '반짝이까지 그린 화면' },
        { label: 'lensFlare bright', use: 'both', holds: '밝은 점만 남긴 화면과 그 Mip' },
        { label: 'lensFlare flare', use: 'both', holds: '줄기, 번짐, Ghost, Halo를 모은 빛. 다 쓰면 Bloom의 첫 단계가 이 텍스처를 물려받아 다시 쓴다' },
        { label: 'post lensFlare', use: 'both', holds: 'Lens Flare를 더한 화면' },
        { label: 'bloom down *', use: 'both', holds: '절반씩 줄인 화면' },
        { label: 'bloom up *', use: 'both', holds: '키우며 더한 화면' },
      ],
      code: [
        { source: FLARE, from: '// 별빛 줄기', to: 'color += raySum', note: '줄기를 거슬러 올라가며 밝은 점을 모읍니다.' },
        { source: FLARE, from: '// 고스트: 화면', to: 'color += ghosts', note: '뒤집은 화면에서 Ghost를 읽습니다.' },
      ],
      related: [CHAPMAN, JIMENEZ],
    },
  ],
  credits: [],
};
