import type { TechPage, TechReference } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { RAY_MARCHING, SCHLICK } from '../../../lib/techPage/references';
import duck from '../graphics/gpu/duck.wgsl.ts?raw';
import material from '../graphics/gpu/seaMaterial.ts?raw';
import runner from '../graphics/gpu/waterSim.ts?raw';
import view from '../graphics/gpu/simView.wgsl.ts?raw';
import water from '../graphics/gpu/waterSim.wgsl.ts?raw';
import type { STAGES } from '../stages';
import tank from '../tank.ts?raw';
import gpu from './gpu.json';
import { kernelFigure } from './kernelFigure';

const shot = techShots<keyof typeof STAGES.stages>('square-sea');
const WATER = source('src/content/square-sea/graphics/gpu/waterSim.wgsl.ts', water);
const VIEW = source('src/content/square-sea/graphics/gpu/simView.wgsl.ts', view);
const RUNNER = source('src/content/square-sea/graphics/gpu/waterSim.ts', runner);
const SEA = source('src/content/square-sea/graphics/gpu/seaMaterial.ts', material);
const DUCK = source('src/content/square-sea/graphics/gpu/duck.wgsl.ts', duck);
const TANK = source('src/content/square-sea/tank.ts', tank);
const tex = String.raw;

const MLS_MPM: TechReference = {
  title: 'A Moving Least Squares Material Point Method with Displacement Discontinuity and Two-Way Rigid Body Coupling',
  by: 'Yuanming Hu 외, SIGGRAPH 2018',
  url: 'https://yuanming.taichi.graphics/publication/2018-mlsmpm/',
  about: '압력을 격자의 운동량에 바로 더하는 식',
};
const APIC: TechReference = {
  title: 'The Affine Particle-In-Cell Method',
  by: 'Chenfanfu Jiang 외, SIGGRAPH 2015',
  url: 'https://disneyanimation.com/publications/the-affine-particle-in-cell-method/',
  about: '입자마다 둘레 속도의 기울기를 들고 격자를 오가는 방법',
};
const MPM_GUIDE: TechReference = {
  title: 'notes and examples for the material point method',
  by: 'nialltl',
  url: 'https://nialltl.neocities.org/articles/mpm_guide',
  about: '물의 압력과 끈끈함을 MLS-MPM에 넣는 방법',
};
const WEBGPU_FLUID: TechReference = {
  title: 'WebGPU Fluid Simulations: High Performance & Real-Time Rendering',
  by: 'matsuoka-601, Codrops 2025',
  url: 'https://tympanus.net/codrops/2025/02/26/webgpu-fluid-simulations-high-performance-real-time-rendering/',
  about: 'WebGPU에서 고정 소수점 Atomic 더하기로 격자에 뿌리기',
};
const WALLACE_CAUSTICS: TechReference = {
  title: 'Rendering Realtime Caustics in WebGL',
  by: 'Evan Wallace',
  url: 'https://medium.com/@evanwallace/rendering-realtime-caustics-in-webgl-2a99a29a0b2c',
  about: '수면에서 꺾인 빛으로 바닥의 Caustics를 만들기',
};
const BEER_LAMBERT: TechReference = {
  title: 'Beer–Lambert law',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Beer%E2%80%93Lambert_law',
  about: '지나온 두께에 따라 빛이 지수로 줄어드는 법칙',
};
const SNELL: TechReference = {
  title: "Snell's law",
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Snell%27s_law',
  about: 'Refraction의 각과 Total Internal Reflection의 조건',
};

const WGSL_LAYOUT: TechReference = {
  title: 'WebGPU Shading Language: Alignment and Size',
  by: 'W3C',
  url: 'https://www.w3.org/TR/WGSL/#alignment-and-size',
  about: 'vec3f와 mat3x3f가 버퍼에서 16 B마다 놓이는 규칙',
};
const WEBGPU_SYNC: TechReference = {
  title: 'WebGPU: Synchronization',
  by: 'W3C',
  url: 'https://www.w3.org/TR/webgpu/#programming-model-synchronization',
  about: 'Dispatch마다 Usage Scope가 나뉘어 앞의 쓰기를 뒤에서 읽을 수 있는 까닭',
};

const SMOOTH_MIN: TechReference = {
  title: 'smooth minimum',
  by: 'Inigo Quilez',
  url: 'https://iquilezles.org/articles/smin/',
  about: '거리 함수 둘을 매끈하게 잇는 여러 식',
};

const simParticles = shot('sim-particles', '입자');
const simMass = shot('sim-mass', '격자의 질량');
const simPressure = shot('sim-pressure', '압력');
const simVelocity = shot('sim-velocity', '격자의 속도');
const simSpin = shot('sim-spin', '회전');
const simCounts = shot('sim-counts', '센 그대로');
const simDensity = shot('sim-density', '번진 뒤');
const particles = shot('particles', '번지기 전');
const surface = shot('surface', '매끈한 수면');
const refraction = shot('refraction', 'Refraction');
const color = shot('color', '물빛');
const caustics = shot('caustics', 'Caustics');
const final = shot('final', '완성 화면');

const UNIFORMS = { label: 'water uniforms', use: 'read', holds: '물이 느끼는 힘, 젓는 막대, 단단함과 끈끈함, 해의 방향 (Compute)' } as const;
const GRID = { label: 'water grid', use: 'both', holds: '76×50×44칸. 걸음마다 비우고 다시 쓴다' } as const;
const MATERIAL = { label: 'material square sea', use: 'read', holds: '수조의 축과 자리, 해, 배경색, 물빛, 타일 색' } as const;
const FIELD = { label: 'water field', use: 'read', holds: '밀도 칸 144×92×80. 칸마다 x·y로 이웃한 네 값을 묶어 둔다 (vec4f)' } as const;
const TARGET = { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개. 끝나면 평균해 캔버스에 쓴다 (Resolve)' } as const;

export const squareSeaTech: TechPage = {
  content: 'square-sea',
  title: '네모난 바다',
  intro: [
    '물은 입자 158,760개입니다. Compute Shader가 입자를 굴리고, 입자가 모인 정도(밀도)에서 수면을 찾아 그립니다. 물의 모양을 정해 둔 메시나 애니메이션은 없습니다.',
    '그리는 것은 화면을 덮는 판 하나입니다. 픽셀마다 시선을 수조 안으로 보내 물에서 꺾고, 바닥 타일과 유리와 배경까지 식으로 그립니다. 텍스처도 모델도 쓰지 않습니다. 물에 뜬 고무 오리도 메시가 아니라 거리 함수입니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '물기둥을 세운다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['수조 왼쪽에 입자를 고른 간격으로 쌓고 조금씩 흩뜨려 올립니다. 시작하자마자 기둥이 무너지며 첫 물결을 만듭니다. 입자 하나는 80 B이고, 그 뒤로 입자는 GPU 안에서만 움직입니다.'],
      fills: ['water particles'],
      code: [{ source: TANK, from: 'const spacing = Math.cbrt(', to: 'return out;', note: '입자의 첫 자리입니다 (TypeScript).' }],
    },
    {
      title: '계산할 칸을 빈 채로 만든다',
      where: 'GPU',
      when: '한 번',
      text: ['힘을 푸는 격자, 밀도 칸, 바닥에 모인 빛은 모두 GPU만 쓰고 읽는 Storage Buffer입니다. CPU는 크기만 정하고 내용은 올리지 않습니다.'],
      fills: ['water grid', 'water counts', 'water blur *', 'water field', 'water light', 'water floor light'],
    },
    {
      title: '물이 느끼는 힘을 쓴다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: [
        '수조를 기울이거나 밀면 물 대신 힘의 방향을 바꿉니다. 시뮬레이션은 수조와 함께 움직이는 좌표에서 돌기 때문에, 수조가 오른쪽으로 빨라지면 물은 왼쪽으로 밀리는 힘을 느낍니다.',
        '수조가 늘 축에 나란한 상자로 남아 벽 처리가 단순해집니다. 기울기가 빠르게 변할 때 생기는 회전의 힘은 작아서 뺐습니다.',
      ],
      fills: ['water uniforms', 'material square sea', 'frame uniforms'],
      code: [{ source: TANK, from: 'const felt: Vec3', to: 'this.force = scale(', note: '중력과 수조의 가속도를 합쳐 수조 좌표로 옮깁니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'sim-particles',
      title: '입자: 물의 상태를 담은 배열',
      text: [
        '물의 상태는 모두 입자 158,760개에 들어 있습니다. 입자 하나가 자리와 속도, 둘레 속도의 기울기, 눌린 정도를 들고 다닙니다.',
        '한 걸음은 Compute Shader 다섯 개입니다. 입자의 질량과 운동량을 격자에 뿌리고(P2G), 격자에서 힘을 처리하고, 바뀐 속도를 입자로 되읽습니다(G2P). 한 걸음은 1/150초이고, 60FPS에서는 프레임마다 두세 걸음을 돕니다.',
        '그림은 입자 버퍼를 그대로 그린 디버그 뷰입니다. 밝을수록 빠릅니다. "직접 둘러보기"에서 시뮬레이션을 멈추고 한 걸음씩 넘길 수 있습니다.',
      ],
      after: simParticles,
      layouts: [
        {
          label: 'water particles',
          element: '입자 하나',
          count: 158760,
          index: 'particles[id.x]',
          fields: [
            { name: 'position.xyz', type: 'vec3f', bytes: 12, holds: '자리. 단위는 격자 칸이고 벽 밖 여유 두 칸을 더한 값이다' },
            { name: 'J', type: 'f32', bytes: 4, holds: '눌린 정도 (position.w). 1이면 쉬는 물' },
            { name: 'velocity.xyz', type: 'vec3f', bytes: 12, holds: '속도 (칸/시간 단위)' },
            { name: '빈 자리', type: 'f32', bytes: 4, holds: '쓰지 않는다 (velocity.w)', pad: true },
            ...['x', 'y', 'z'].flatMap((axis, i) => [
              { name: `C[${i}]`, type: 'vec3f', bytes: 12, holds: `속도가 ${axis} 방향으로 변하는 기울기 (affine의 ${i + 1}번째 열)` },
              { name: '빈 자리', type: 'f32', bytes: 4, holds: 'mat3x3f의 열은 16 B마다 놓인다', pad: true },
            ]),
          ],
          text: [
            '입자마다 값을 한데 묶은 Array of Structures입니다. 뿌릴 때와 되읽을 때 한 입자의 값을 거의 다 함께 쓰므로 메모리의 한곳에 모아 두는 편이 맞습니다.',
            'WGSL에서 vec3f는 12 B지만 16 B 경계에 놓입니다. 그래서 80 B 가운데 16 B는 비어 있고, 자리의 남는 칸 하나에는 J를 넣었습니다.',
          ],
        },
      ],
      tables: [
        {
          title: '물의 한 걸음을 이루는 Dispatch 다섯 개',
          heads: ['Dispatch', 'Workgroup 수', '읽기', '쓰기', '여러 스레드가 같은 곳에 쓰나'],
          rows: [
            ['clearGrid', '칸 64개씩 2,613', '', '격자를 0으로', '아니요'],
            ['scatterMass (P2G 1)', '입자 64개씩 2,481', '입자', '격자의 운동량과 질량', '예. Atomic 더하기'],
            ['scatterStress (P2G 2)', '입자 64개씩 2,481', '입자, 격자의 질량', '격자의 운동량, 입자의 J', '예. Atomic 더하기'],
            ['moveGrid', '칸 64개씩 2,613', '격자', '격자의 운동량을 속도로', '아니요'],
            ['gather (G2P)', '입자 64개씩 2,481', '격자의 속도', '입자', '아니요'],
          ],
          text: ['다섯 개가 Compute Pass 하나에서 차례로 돕니다. moveGrid와 gather 사이에는 고무 오리를 움직이는 작은 Dispatch 네 개가 더 돕니다 (뒤의 "고무 오리" 단계). WebGPU는 Dispatch마다 앞 Dispatch가 쓴 Storage Buffer를 다 볼 수 있게 보장하므로 Barrier를 따로 적지 않습니다. CPU는 걸음 수만 정하고, 시뮬레이션 값을 읽어 오지 않습니다.'],
        },
      ],
      why: [
        {
          title: '왜 입자와 격자를 함께 쓰나',
          text: [
            '입자끼리 직접 밀게 하면(SPH) 입자마다 이웃을 찾아야 하고, 그러려면 매번 입자를 칸별로 정렬하거나 이웃 목록을 만들어야 합니다. 격자를 거치면 이웃 찾기가 없어집니다. 입자는 제 자리에서 칸 번호를 바로 계산하고 정해진 27칸만 만집니다.',
            '격자만으로 풀면 물의 경계가 칸 크기로 뭉개집니다. 물의 양과 섞이는 모습은 입자가 간직하고, 격자는 한 걸음 안에서만 쓰고 지우는 계산판입니다.',
          ],
        },
      ],
      resources: [UNIFORMS, { label: 'water particles', use: 'both', holds: '입자의 상태. 걸음마다 제자리에서 고쳐 쓴다' }, GRID],
      code: [
        { source: RUNNER, from: 'for (let i = 0; i < steps; i++)', to: "run('gather'", note: '한 걸음의 차례입니다 (TypeScript).' },
        { source: WATER, from: 'struct Particle {', to: '}', note: '입자의 구조체입니다 (WGSL).' },
        { source: VIEW, from: 'let first = v.instanceIndex * 5u;', to: 'if (VIEW_SPIN)', note: '디버그 뷰의 Vertex Shader: 입자 버퍼를 바로 읽어 색을 정합니다.' },
      ],
      used: [MLS_MPM, WEBGPU_FLUID],
      related: [WGSL_LAYOUT, WEBGPU_SYNC],
    },
    {
      id: 'sim-mass',
      title: 'P2G: 입자를 격자에 뿌린다',
      text: [
        '입자마다 질량 1과 운동량을 둘레 27칸에 나눠 더합니다. 가까운 칸일수록 많이 받습니다.',
        '그림은 수조 가운데의 한 층을 자른 것입니다. 칸의 색은 그 칸에 쌓인 질량, 점은 그 층에 든 입자입니다. 입자가 없는 이웃 칸에도 푸른 질량이 번져 있고, 붉은 테두리는 벽 밖의 여유 칸입니다. 점은 이 격자를 읽고 한 걸음 옮긴 뒤의 자리입니다.',
      ],
      after: simMass,
      layouts: [
        {
          label: 'water grid',
          element: '격자 칸 하나',
          count: 167200,
          index: 'x + 76 * (y + 50 * z)',
          fields: [
            { name: '운동량 x', type: 'atomic<i32>', bytes: 4, holds: 'moveGrid 뒤에는 속도 x' },
            { name: '운동량 y', type: 'atomic<i32>', bytes: 4, holds: 'moveGrid 뒤에는 속도 y' },
            { name: '운동량 z', type: 'atomic<i32>', bytes: 4, holds: 'moveGrid 뒤에는 속도 z' },
            { name: '질량', type: 'atomic<i32>', bytes: 4, holds: '둘레 입자에게서 받은 몫의 합' },
          ],
          text: [
            '수조 안쪽은 72×46×40칸이고, 벽 곁의 입자도 27칸에 쓸 수 있게 사방에 두 칸을 더해 76×50×44칸입니다. 모든 칸을 한 줄로 편 Dense Grid입니다.',
            '물이 든 칸은 열에 넷쯤이라 나머지는 헛되이 지웁니다. 그래도 2.6 MB뿐이고, 칸을 찾을 때 Hash Table이나 정렬 없이 곱셈과 덧셈이면 됩니다.',
          ],
        },
      ],
      figure: kernelFigure,
      why: [
        {
          title: '무엇을 얼마나 나누나',
          formula: [tex`m_i = \sum_p w_{ip} , \quad m_i \mathbf{v}_i = \sum_p w_{ip} \left( \mathbf{v}_p + C_p (\mathbf{x}_i - \mathbf{x}_p) \right)`, tex`w(d) = \frac{1}{2} \left( \frac{1}{2} - d \right)^2 , \quad \frac{3}{4} - d^2 , \quad \frac{1}{2} \left( \frac{1}{2} + d \right)^2`],
          symbols: [
            { tex: tex`w_{ip}`, code: 'let weight', means: '입자가 칸에 나눠 주는 몫. 세 축의 몫을 곱한 것이고 27칸의 합이 1이다 (Quadratic B-Spline)' },
            { tex: 'd', code: 'let d = x - floor(x) - 0.5', means: '입자가 든 칸의 한가운데에서 벗어난 거리 (-0.5~0.5)' },
            { tex: 'C_p', code: 'p.affine', means: '입자 둘레에서 속도가 변하는 기울기' },
            { tex: tex`\mathbf{x}_i - \mathbf{x}_p`, code: 'let away', means: '입자에서 칸 한가운데까지' },
          ],
          text: ['가장 가까운 칸 하나에만 주면 입자가 칸 경계를 넘을 때마다 힘이 튑니다. Quadratic B-Spline은 몫과 그 기울기가 모두 이어져 힘이 매끈합니다. 몫의 합이 1이라 질량도 그대로입니다. 시작하고 3.6초 뒤에 격자의 질량을 모두 더해 보니 158,759.99로, 입자 수 158,760과 같았습니다.'],
        },
        {
          title: '왜 격자가 정수인가',
          formula: [tex`q = \text{round}(2^{20} \, x)`],
          symbols: [{ tex: '2^{20}', code: 'FIXED', means: '소수를 정수로 옮기는 배율 1,048,576' }],
          text: [
            '입자 158,760개가 27칸씩 쓰니 한 번 뿌릴 때 칸에 쓰는 일이 429만 번이고, 많은 스레드가 같은 칸에 한꺼번에 씁니다. 그냥 더하면 서로의 값을 덮어쓰므로 Atomic 더하기가 필요한데, WGSL의 Atomic은 정수뿐입니다. 그래서 2의 20제곱을 곱한 정수로 더하고 읽을 때 나눕니다.',
            '32비트 정수에 담기는 값은 ±2,048까지이고 가장 작은 눈금은 백만분의 1입니다. 재어 보니 칸의 질량은 6, 입자의 속도는 4.1을 넘지 않아, 둘을 곱한 운동량도 24쯤이라 넘칠 걱정이 없습니다. 정수는 더하는 순서가 바뀌어도 합이 같아, 스레드가 도는 차례가 결과를 바꾸지 않는다는 덤도 있습니다.',
          ],
        },
      ],
      resources: [UNIFORMS, { label: 'water particles', use: 'read', holds: '입자의 자리, 속도, 기울기' }, { label: 'water grid', use: 'write', holds: '칸마다 더한 운동량과 질량' }],
      code: [
        { source: WATER, fn: 'weights', note: '한 축의 세 칸에 나누는 몫입니다.' },
        { source: WATER, fn: 'cellIndex', note: '칸의 자리를 배열 번호로 바꿉니다.' },
        { source: WATER, fn: 'scatterMass', note: 'Compute Shader: 질량과 운동량을 둘레 27칸에 뿌립니다.' },
        { source: WATER, fn: 'addMomentum', note: '운동량을 고정 소수점으로 더합니다.' },
        { source: WATER, from: 'const FIXED = 1048576.0;', to: 'const FIXED = 1048576.0;', note: '고정 소수점의 배율입니다.' },
      ],
      used: [APIC, MLS_MPM, WEBGPU_FLUID],
    },
    {
      id: 'sim-pressure',
      title: '압력과 점성을 운동량에 더한다',
      text: [
        '격자의 질량을 되읽어 입자마다 둘레가 얼마나 붐비는지 잽니다. 붐비는 만큼 압력을 만들고, 그 힘을 다시 둘레 27칸의 운동량에 더합니다.',
        '그림의 색이 압력입니다. 수면은 어둡고 바닥으로 갈수록 밝아, 위에 쌓인 물의 무게가 그대로 보입니다. 입자마다 자글거리는 것은 잰 밀도의 얼룩이고, 격자에 뿌리면서 이웃끼리 평균되어 대부분 사라집니다.',
      ],
      before: simParticles,
      after: simPressure,
      why: [
        {
          title: '왜 두 번에 나눠 뿌리나',
          text: ['압력을 알려면 밀도가, 밀도를 알려면 모든 입자가 질량을 다 뿌린 격자가 필요합니다. 그래서 질량을 뿌리는 Dispatch와 압력을 뿌리는 Dispatch를 나눕니다. 뒤 Dispatch는 질량 칸은 읽기만 하고 운동량 칸에만 더하므로 둘이 섞이지 않습니다.'],
        },
        {
          title: '물은 왜 바닥에서 납작해지지 않나',
          formula: [tex`p = \max \left( -0.1, \, k (J^5 - 1) \right) , \quad J = \frac{\rho}{\rho_0}`, tex`\Delta (m \mathbf{v})_i = -\frac{4 \Delta t}{\rho} \left( \mu (C + C^T) - p \, \mathbf{I} \right) w_{ip} (\mathbf{x}_i - \mathbf{x}_p)`],
          symbols: [
            { tex: 'J', code: 'squeeze', means: '쉬는 물보다 얼마나 눌렸나. 1이면 쉬는 물' },
            { tex: tex`\rho_0`, code: 'REST', means: '쉬는 물의 밀도. 칸마다 입자 2.6개' },
            { tex: 'k', code: 'sim.stiffness', means: '단단함' },
            { tex: tex`\mu`, code: 'sim.viscosity', means: '끈끈함' },
            { tex: 'p', code: 'let pressure', means: '눌린 곳에서 바깥으로 미는 압력' },
            { tex: tex`4 \Delta t / \rho`, code: '-4.0 * DT / max(density, 1e-3)', means: '4는 Quadratic B-Spline에서 나오는 상수, 1/ρ는 입자가 차지한 부피' },
          ],
          text: [
            '물이 눌리면 압력이 J의 다섯제곱으로 커져 밀어냅니다. 압력의 연립방정식을 풀지 않고 밀도에서 바로 얻으니 한 걸음이 Dispatch 하나로 끝납니다. 그 대가로 물이 눌립니다. 3.6초 때 재어 보면 J는 평균 1.09, 바닥 세 칸에서는 1.15쯤입니다. 진짜 물이라면 1에서 거의 벗어나지 않습니다.',
            '단단함 k를 키우면 덜 눌리지만 물속의 압력파가 그만큼 빨라집니다. 압력파가 한 걸음에 한 칸을 넘으면 계산이 터지므로 걸음을 더 잘게 나눠야 합니다.',
            '늘어난 물이 당기는 힘은 −0.1에서 자릅니다. 그대로 두면 흩어진 물방울이 실처럼 서로 들러붙습니다.',
          ],
        },
        {
          title: '왜 잰 밀도를 10%만 섞나',
          formula: [tex`J \leftarrow J \, (1 - \Delta t \, \nabla \cdot \mathbf{v}) , \quad J \leftarrow 0.9 \, J + 0.1 \, \frac{\rho_{\text{grid}}}{\rho_0}`],
          symbols: [
            { tex: tex`\nabla \cdot \mathbf{v}`, code: 'affine[0][0] + affine[1][1] + affine[2][2]', means: '속도가 퍼지는 정도. 물이 모여들면 음수다 (gather에서 계산한다)' },
            { tex: '0.1', code: 'RELAX', means: '격자에서 잰 밀도를 섞는 몫' },
          ],
          text: ['격자에서 잰 밀도에는 입자가 놓인 무늬가 얼룩으로 남습니다. 그것을 그대로 압력으로 쓰면 가만히 둔 물이 스스로 끓습니다. 속도에서 이어 온 값은 매끈하지만 오차가 쌓입니다. 이어 온 값을 쓰면서 잰 값으로 조금씩 바로잡아 둘의 흠을 피합니다.'],
        },
      ],
      resources: [UNIFORMS, { label: 'water particles', use: 'both', holds: '자리와 기울기를 읽고 J를 고쳐 쓴다' }, { label: 'water grid', use: 'both', holds: '질량을 읽고 운동량에 더한다' }],
      code: [
        { source: WATER, fn: 'scatterStress', note: 'Compute Shader: 밀도를 재고 압력과 끈끈함을 뿌립니다.' },
        { source: WATER, from: 'particles[id.x].position = vec4f(next', to: 'particles[id.x].position = vec4f(next', note: 'Compute Shader (gather): 속도의 퍼짐으로 J를 이어 갑니다.' },
      ],
      used: [MLS_MPM, MPM_GUIDE],
    },
    {
      id: 'sim-velocity',
      title: '격자에서 힘과 벽을 처리한다',
      text: [
        '칸마다 운동량을 질량으로 나눠 속도를 얻고, 중력과 수조의 기울기와 젓는 막대를 더한 뒤 벽으로 나가는 속도를 없앱니다.',
        '그림은 가운데 한 층의 칸마다 속도를 화살표로 놓은 것입니다. 수면 가까이의 물이 오른쪽으로 빠르게 쏠리고, 벽에 닿은 물은 벽을 따라 미끄러집니다.',
      ],
      after: simVelocity,
      why: [
        {
          title: '힘을 왜 격자에서 더하나',
          formula: [tex`\mathbf{v}_i = \frac{(m \mathbf{v})_i}{m_i} + \Delta t \, \mathbf{g}`],
          symbols: [
            { tex: tex`(m \mathbf{v})_i`, code: 'let momentum', means: '두 번의 P2G가 쌓은 운동량' },
            { tex: 'm_i', code: 'let mass', means: '칸의 질량. 0이면 건너뛴다' },
            { tex: tex`\mathbf{g}`, code: 'sim.force', means: '중력과 수조의 가속도를 합친 것' },
          ],
          text: ['격자의 벽은 칸 번호만 보면 압니다. 입자마다 벽과 부딪혔는지 따지는 대신, 벽 곁의 칸에서 밖을 향하는 성분만 0으로 만들면 그 칸을 읽는 입자가 모두 벽을 압니다. 안쪽을 향하는 속도는 남겨 물이 벽에서 떨어질 수 있습니다.'],
        },
        {
          title: '같은 칸을 두 번 쓴다',
          text: [
            '계산한 속도는 운동량이 있던 자리에 덮어씁니다. 이 단계가 지나면 운동량은 쓸 일이 없으므로 버퍼 하나로 충분합니다. 스레드 하나가 칸 하나만 만지니 여기서는 Atomic 더하기가 필요 없고, 형이 atomic이라 읽고 쓰는 함수만 그대로 씁니다.',
            '속도는 한 걸음에 0.9칸을 넘지 않게 자릅니다. 시간 단위로 4.5칸, 실제 크기로는 초속 4.7 m입니다. 입자가 한 걸음에 둘레 칸을 건너뛰면 그 사이의 힘을 놓칩니다.',
          ],
        },
      ],
      resources: [UNIFORMS, { label: 'water grid', use: 'both', holds: '운동량과 질량을 읽고, 운동량 자리에 속도를 쓴다' }],
      code: [
        { source: WATER, fn: 'moveGrid', note: 'Compute Shader: 힘과 막대와 벽입니다.' },
        { source: VIEW, from: 'let cell = gridAt(c);', to: 'out.color = heat(', note: '디버그 뷰의 Vertex Shader: 격자 칸마다 화살표를 놓습니다.' },
      ],
      used: [MPM_GUIDE],
    },
    {
      id: 'sim-spin',
      title: 'G2P: 격자를 입자로 되읽는다',
      text: [
        '입자는 뿌릴 때와 같은 27칸에서 속도를 되읽고, 그 속도로 자리를 옮깁니다. 속도의 평균만이 아니라 둘레에서 속도가 어떻게 달라지는지, 곧 기울기 C도 함께 챙깁니다.',
        '그림은 C에서 회전만 뽑아 본 것입니다. 물결이 말리는 곳과 벽 곁에서 입자가 저마다 도는 정도를 들고 있습니다.',
      ],
      before: simParticles,
      after: simSpin,
      why: [
        {
          title: '왜 기울기까지 들고 다니나',
          formula: [tex`\mathbf{v}_p = \sum_i w_{ip} \mathbf{v}_i , \quad C_p = 4 \sum_i w_{ip} \mathbf{v}_i (\mathbf{x}_i - \mathbf{x}_p)^T , \quad \mathbf{x}_p \leftarrow \mathbf{x}_p + \Delta t \, \mathbf{v}_p`],
          symbols: [
            { tex: tex`\mathbf{v}_p`, code: 'velocity += v', means: '둘레 칸 속도의 무게 평균' },
            { tex: 'C_p', code: 'affine * 4.0', means: '속도의 기울기. 3×3 행렬이라 늘어남, 밀림, 회전이 모두 들어 있다' },
            { tex: tex`\Delta t`, code: 'velocity * DT', means: '한 걸음의 시간 0.2단위 (1/150초)' },
          ],
          text: [
            '평균 속도만 되읽으면(PIC) 칸보다 작은 소용돌이가 걸음마다 평균에 묻혀 물이 꿀처럼 둔해집니다. 기울기까지 옮기는 것이 APIC이고, 다음 P2G에서 그 기울기대로 칸마다 다른 속도를 뿌려 회전을 되살립니다. 저은 물이 한동안 도는 까닭입니다.',
            'MLS-MPM은 압력에 쓸 속도의 기울기로 이 C를 그대로 씁니다. B-Spline을 미분한 몫을 따로 계산하지 않으니 읽고 쓰는 일이 줄어듭니다.',
          ],
        },
        {
          title: '뿌리기보다 읽기가 쉬운 까닭',
          text: ['P2G는 많은 입자가 한 칸에 쓰는 일(Scatter)이라 Atomic이 필요합니다. G2P는 입자 하나가 여러 칸을 읽어 제 칸에만 쓰는 일(Gather)이라 부딪힐 일이 없습니다. 그래서 입자 버퍼는 사본 없이 제자리에서 고쳐 씁니다.'],
        },
      ],
      resources: [UNIFORMS, { label: 'water grid', use: 'read', holds: '칸마다 속도' }, { label: 'water particles', use: 'both', holds: '자리, 속도, 기울기, J를 새로 쓴다' }],
      code: [
        { source: WATER, fn: 'gather', note: 'Compute Shader: 속도와 기울기를 되읽고 입자를 옮깁니다.' },
        { source: VIEW, from: 'if (VIEW_SPIN)', to: 'if (VIEW_SPIN)', note: '디버그 뷰: C의 비대칭 부분이 회전(Curl)입니다.' },
      ],
      used: [APIC, MLS_MPM],
    },
    {
      id: 'duck',
      title: '고무 오리: 물과 물체가 서로 민다',
      text: [
        '오리는 정해 둔 길을 따라 움직이지 않습니다. 물이 오리를 밀고, 오리도 같은 크기로 물을 밉니다. 뜨는 힘(부력)도 식으로 따로 넣지 않았고, 격자에 쌓인 압력이 오리의 겉을 미는 데서 나옵니다.',
        '오리의 몸은 둥근 덩이 다섯 개를 매끈하게 이은 거리 함수(Signed Distance Function)입니다. 시뮬레이션과 그리기와 그림자가 같은 함수를 읽습니다. 날개와 부리와 눈은 그릴 때만 더합니다.',
      ],
      after: final,
      layouts: [
        {
          label: 'water duck',
          element: '오리의 값 하나',
          count: 6,
          index: 'duckBuffer[i]',
          fields: [
            { name: 'xyz', type: 'vec3f', bytes: 12, holds: '차례로 무게 중심, 자세(Quaternion), 속도, 회전, 이번 걸음에 푼 속도, 푼 회전' },
            { name: 'w', type: 'f32', bytes: 4, holds: '자세의 w. 나머지 다섯에서는 쓰지 않는다' },
          ],
          text: ['오리의 상태도 GPU에만 있습니다. CPU는 처음 자리를 한 번 쓰고 다시 읽지 않습니다.'],
        },
      ],
      tables: [
        {
          title: '오리를 움직이는 Dispatch 네 개',
          heads: ['Dispatch', 'Invocation 수', '하는 일'],
          rows: [
            ['pushDuck', '20×20×20칸', '오리 몸속에 든 격자점마다 연립 방정식에 제 몫을 더한다 (Atomic)'],
            ['solveDuck', '1', '6×6 연립 방정식을 풀어 부딪힌 뒤의 속도와 회전을 얻는다'],
            ['holdWater', '20×20×20칸', '그 격자점의 물을 새로 푼 오리에 맞춰 움직인다'],
            ['floatDuck', '1', '오리를 옮기고 돌린 뒤 벽과 바닥에서 튕긴다'],
          ],
        },
      ],
      why: [
        {
          title: '왜 연립 방정식을 푸나',
          formula: [tex`\left( M + \sum_i m_i J_i^T K_i J_i \right) \mathbf{u} = M \mathbf{u}_0 + \sum_i m_i J_i^T K_i \mathbf{v}_i`],
          symbols: [
            { tex: tex`\mathbf{u}`, code: 'var u: array<f32, 6>', means: '구하려는 오리의 속도 셋과 회전 셋' },
            { tex: tex`\mathbf{u}_0`, code: 'var speed', means: '물과 부딪히기 전의 속도와 회전. 중력을 더한 값' },
            { tex: 'M', code: 'sim.duckMass', means: '오리의 무게와 관성' },
            { tex: 'J_i', code: 'var columns', means: '오리의 속도와 회전을 그 격자점의 속도로 바꾸는 행렬' },
            { tex: 'K_i', code: 'fn held', means: '법선 쪽은 모두, 겉을 따라서는 12%만 막는다' },
          ],
          text: [
            '오리는 같은 부피의 물보다 훨씬 가볍습니다 (30%). 물이 준 힘을 모아 다음 걸음에 더하면 오리가 너무 크게 튀고, 그 오리가 물을 되밀어 걸음마다 더 크게 떨립니다.',
            '그래서 오리와 닿은 격자점들이 부딪힌 뒤 함께 움직일 속도를 한 번에 풉니다. 비탄성 충돌의 운동량 보존을 회전까지 넓힌 것입니다. 오리가 얻은 운동량은 물이 잃은 운동량과 같습니다.',
          ],
        },
        {
          title: '왜 저절로 바로 서나',
          text: ['무게 중심을 몸통의 한가운데보다 아래에 두었습니다. 바닥에 추를 넣은 것과 같아서, 기울면 물이 미는 힘과 무게가 어긋나 되돌리는 회전이 생깁니다.'],
        },
        {
          title: '오리 둘레에 틈이 보이지 않게',
          text: ['오리 몸속에는 입자가 없어서, 번진 밀도를 그대로 쓰면 오리 곁의 물이 성기게 세어져 물속의 오리가 공기 방울에 싸인 것처럼 보입니다. 밀도 칸을 만들 때 번지는 둘레가 오리 밖에 든 몫으로 나눠 물을 겉에 붙입니다.'],
        },
      ],
      resources: [
        UNIFORMS,
        GRID,
        { label: 'water duck', use: 'both', holds: '오리의 자리, 자세, 속도. Compute가 쓰고 Fragment Shader가 읽는다' },
        { label: 'water duck sums', use: 'both', holds: '연립 방정식의 합 27개 (atomic<i32>). 풀 때 다시 0으로 비운다' },
      ],
      code: [
        { source: WATER, fn: 'pushDuck', note: 'Compute Shader: 닿은 격자점의 몫을 더합니다. 대칭 행렬이라 위쪽 21개만 셉니다.' },
        { source: WATER, fn: 'held', note: '격자점이 막는 몫입니다.' },
        { source: WATER, fn: 'solveDuck', note: 'Compute Shader: 합을 모아 6×6 연립 방정식을 풉니다 (Gaussian Elimination).' },
        { source: WATER, fn: 'holdWater', note: 'Compute Shader: 물을 새 오리에 맞춥니다.' },
        { source: DUCK, fn: 'joined', note: '두 덩이를 매끈하게 잇는 식입니다 (Smooth Minimum).' },
        { source: SEA, fn: 'toDuck', note: 'Fragment Shader: 시선을 따라 오리를 찾습니다 (Sphere Tracing). 물에 꺾이고 되비친 시선도 같은 함수를 씁니다.' },
      ],
      related: [SMOOTH_MIN],
    },
    {
      id: 'sim-density',
      title: '입자를 그리기용 밀도 칸으로',
      text: [
        '시뮬레이션 격자는 그리기에 너무 거칩니다. 걸음이 끝나면 입자를 한 변이 절반인 칸 144×92×80에 다시 뿌리고, Gaussian Blur로 번지게 합니다. 이 버퍼는 계산에 쓰지 않고 그릴 때만 씁니다.',
        '왼쪽은 입자를 센 그대로, 오른쪽은 번진 뒤입니다. 흰 줄이 쉬는 물의 절반이 되는 곳, 곧 수면입니다.',
      ],
      before: simCounts,
      after: simDensity,
      layouts: [
        {
          label: 'water field',
          element: '밀도 칸 하나',
          count: 1059840,
          index: 'x + 144 * (y + 92 * z)',
          fields: [
            { name: '(x, y)', type: 'f32', bytes: 4, holds: '이 칸의 밀도. 쉬는 물이 1이다' },
            { name: '(x+1, y)', type: 'f32', bytes: 4, holds: '오른쪽 칸의 밀도' },
            { name: '(x, y+1)', type: 'f32', bytes: 4, holds: '위 칸의 밀도' },
            { name: '(x+1, y+1)', type: 'f32', bytes: 4, holds: '오른쪽 위 칸의 밀도' },
          ],
          text: ['같은 값을 네 번 겹쳐 담아 4 MB면 될 것이 16 MB가 됩니다. 대신 칸 사이를 고르게 이을 때(Trilinear Interpolation) 여덟 번 읽을 것을 두 번으로 줄입니다. 시선 하나가 밀도를 수십 번 읽으므로 메모리로 읽기를 산 셈입니다.'],
        },
      ],
      tables: [
        {
          title: '밀도 칸을 만드는 Dispatch 여섯 개',
          heads: ['Dispatch', 'Workgroup 수', '읽기', '쓰기'],
          rows: [
            ['clearCounts', '16,560', '', 'water counts'],
            ['splat', '2,481', 'water particles', 'water counts (Atomic 더하기)'],
            ['blurX', '16,560', 'water counts', 'water blur 1'],
            ['blurY', '16,560', 'water blur 1', 'water blur 2'],
            ['blurZ', '16,560', 'water blur 2', 'water blur 1'],
            ['pack', '16,560', 'water blur 1', 'water field'],
          ],
          text: ['번질 때는 이웃의 번지기 전 값이 필요해 제자리에서 고칠 수 없습니다. 버퍼 둘을 번갈아 읽고 쓰는 Ping-Pong입니다. 이 Pass는 걸음 수와 상관없이 프레임마다 한 번 돕니다.'],
        },
      ],
      why: [
        {
          title: '왜 세 축으로 나눠 번지나',
          formula: [tex`G(x, y, z) = g(x) \, g(y) \, g(z) , \quad g(i) = \frac{e^{-i^2 / 2 \sigma^2}}{\sum_j e^{-j^2 / 2 \sigma^2}}`],
          symbols: [
            { tex: tex`\sigma`, code: 'sim.smoothing', means: '번지는 폭. 밀도 칸 1.7개' },
            { tex: 'g', code: 'kernel', means: '한 축의 일곱 칸에 나누는 몫' },
          ],
          text: ['Gaussian은 축마다 따로 곱한 것과 같습니다. 한 번에 번지면 칸마다 7×7×7 = 343칸을 읽어야 하지만 세 번으로 나누면 21칸입니다. 벽 밖은 거울처럼 되접어 읽어, 물이 유리에서 움푹 들어가지 않고 붙어 있습니다.'],
        },
      ],
      resources: [
        UNIFORMS,
        { label: 'water particles', use: 'read', holds: '입자의 자리' },
        { label: 'water counts', use: 'both', holds: '칸마다 담긴 입자의 몫 (atomic<u32>, 배율 4,096)' },
        { label: 'water blur *', use: 'both', holds: '한 축씩 번질 때 번갈아 쓰는 버퍼 둘' },
        { label: 'water field', use: 'write', holds: '다 번진 밀도' },
      ],
      code: [
        { source: WATER, fn: 'splat', note: 'Compute Shader: 입자를 고운 칸에 나눠 담습니다.' },
        { source: WATER, fn: 'spread', note: 'Compute Shader: 한 축으로 나누는 몫입니다.' },
        { source: WATER, fn: 'blurZ', note: 'Compute Shader: 마지막 축입니다. x와 y도 같은 꼴입니다.' },
        { source: WATER, fn: 'fold', note: '벽 밖의 칸을 안으로 되접습니다.' },
        { source: WATER, fn: 'pack', note: 'Compute Shader: 이웃한 네 값을 한 칸에 묶습니다.' },
      ],
    },
    {
      id: 'surface',
      title: '밀도에서 수면을 찾는다',
      text: [
        '픽셀마다 시선을 따라 밀도 칸을 읽다가, 쉬는 물의 절반이 되는 곳을 수면으로 봅니다. 색은 Normal의 방향입니다.',
        '왼쪽은 거의 번지지 않은 밀도로 찾은 수면이라 알갱이가 드러나고, 오른쪽은 다 번진 밀도라 물결의 모양만 남습니다. 색이 칠해진 곳이 시선이 공기에서 만난 수면이고, 물이 유리에 바로 닿은 옆면은 수면을 거치지 않아 물속이 그대로 보입니다.',
      ],
      before: particles,
      after: surface,
      why: [
        {
          title: '수면은 어떻게 찾나',
          formula: [tex`\rho(\mathbf{p} + t \, \mathbf{d}) = 0.5 , \quad \mathbf{n} = -\frac{\nabla \rho}{|\nabla \rho|}`],
          symbols: [
            { tex: tex`\rho`, code: 'densityAt', means: '칸 사이를 이어 읽은 밀도. 쉬는 물이 1' },
            { tex: 't', code: 'let now', means: '시선을 따라간 거리' },
            { tex: '0.5', code: 'SURFACE', means: '수면으로 보는 밀도' },
            { tex: tex`\nabla \rho`, code: 'let g', means: '밀도가 줄어드는 쪽. 셰이더에서는 부호까지 넣어 구한다' },
          ],
          text: ['시선을 한 칸 남짓씩 따라가다(Ray Marching) 밀도가 0.5를 넘나들면 그 사이를 다섯 번 반으로 나눠 자리를 좁힙니다. 삼각형 메시를 만들지 않으니 물방울이 갈라지고 합쳐져도 따로 할 일이 없고, 뒤에서 시선을 꺾을 때도 같은 함수를 그대로 씁니다.'],
        },
      ],
      resources: [FIELD, MATERIAL, TARGET],
      code: [
        { source: WATER, fn: 'densityAt', note: '밀도 읽기: 두 번 읽어 여덟 칸 사이를 잇습니다.' },
        { source: WATER, fn: 'toSurface', note: 'Fragment Shader: 시선을 따라 수면을 찾습니다.' },
        { source: WATER, fn: 'surfaceNormal', note: 'Fragment Shader: 밀도의 기울기로 Normal을 구합니다.' },
      ],
      related: [RAY_MARCHING],
    },
    {
      id: 'refraction',
      title: 'Refraction과 Total Internal Reflection',
      text: ['수면을 만날 때마다 시선을 꺾어 다시 보냅니다. 물을 지나 바닥에 닿으면 타일을, 유리 밖으로 나가면 배경을 그립니다.', '아직 물에 색이 없어 맑은 유리처럼 보입니다. 수면 너머로 본 타일은 물결에 일그러지고, 수면 아래 주황빛은 물을 지나 뒤 유리로 보이는 배경입니다.'],
      before: surface,
      after: refraction,
      why: [
        {
          title: '왜 수면 밑이 거울이 되나',
          formula: [tex`\eta_1 \sin \theta_1 = \eta_2 \sin \theta_2 , \quad \sin \theta_1 > \frac{1}{1.333}`],
          symbols: [
            { tex: tex`\eta_1 / \eta_2`, code: 'let eta', means: '지나온 쪽과 들어갈 쪽의 굴절률 비. 물은 1.333' },
            { tex: tex`\theta_1`, code: 'dot(bent, bent) < 0.5', means: '각이 한계를 넘으면 refract가 0 벡터를 돌려준다' },
          ],
          text: ['Snell의 법칙에서 물속의 각이 약 48.6도를 넘으면 공기 쪽 각의 Sine이 1보다 커져 답이 없습니다. 그때 빛은 빠져나가지 못하고 모두 되비칩니다. 옆에서 본 수면 밑이 반짝이는 까닭입니다.'],
        },
        {
          title: '몇 번까지 꺾나',
          text: ['한 시선은 수면과 유리를 합쳐 여섯 번까지 만납니다. 말려 올라간 물결이나 물방울은 들어가고 나오기를 되풀이하므로 두 번으로는 모자랍니다. 여섯 번 뒤에 남은 빛은 그 방향의 배경으로 마무리합니다. 그리고 갈라지는 반사 쪽 시선은 따라가지 않고 배경만 읽어, 픽셀마다 시선을 하나로 유지합니다.'],
        },
      ],
      resources: [FIELD, MATERIAL, { label: 'frame uniforms', use: 'read', holds: '카메라 위치와 행렬' }, { label: 'sea screen vertices', use: 'read', holds: '화면을 덮는 판의 네 꼭짓점' }, TARGET],
      code: [
        { source: SEA, from: 'let eta = select(', to: 'start = FIELD_CELL', note: 'Fragment Shader: 수면에서 꺾거나 되비칩니다.' },
        { source: SEA, from: 'let bent = refract(d, -n, material.refraction);', to: 'd = bent;', note: 'Fragment Shader: 물이 닿은 유리를 지나 밖으로 나갑니다. 유리의 두께는 세지 않습니다.' },
        { source: SEA, fn: 'tiles', note: 'Fragment Shader: 타일 바닥입니다.' },
      ],
      related: [SNELL],
    },
    {
      id: 'color',
      title: '두께가 만드는 물빛',
      text: ['물속을 지나온 거리만큼 붉은빛을 삼키고, 물 자체의 푸른빛을 조금 더합니다.', '얕은 곳은 맑고 깊은 곳은 청록색입니다. 물에 색을 칠한 것이 아니라 두께가 드러난 것입니다.'],
      before: refraction,
      after: color,
      why: [
        {
          title: '왜 지수로 줄어드나',
          formula: [tex`T = e^{-\sigma_a \, s} , \quad L = L_0 \, T + S \, (1 - e^{-c \, s})`],
          symbols: [
            { tex: tex`\sigma_a`, code: 'material.absorption * material.depthTint', means: '1 m마다 삼키는 정도. 빨강이 파랑의 일곱 배가 넘는다' },
            { tex: 's', code: 'distance', means: '물속을 지나온 거리' },
            { tex: 'S', code: 'material.scatter', means: '탁한 물이 스스로 내는 것처럼 보이는 빛' },
            { tex: 'c', code: 'material.cloudiness', means: '탁한 정도' },
          ],
          text: ['같은 두께를 지날 때마다 같은 비율이 줄어드니 지수가 됩니다 (Beer–Lambert). 시선이 여러 번 꺾여도 구간마다 곱하면 되므로, 물방울은 거의 투명하고 수조 전체를 가로지른 시선은 짙습니다. 더하는 푸른빛은 물속에서 흩어진 빛(Scattering)을 상수 하나로 줄인 것입니다.'],
        },
      ],
      resources: [FIELD, MATERIAL, TARGET],
      code: [
        { source: SEA, fn: 'absorbed', note: 'Fragment Shader: 지난 거리만큼 삼킵니다.' },
        { source: SEA, from: 'let before = through;', to: 'color += before *', note: 'Fragment Shader: 물속 구간마다 한 번씩 셉니다.' },
      ],
      related: [BEER_LAMBERT],
    },
    {
      id: 'caustics',
      title: 'Caustics: 바닥에 모인 빛',
      text: ['해에서 빛줄기 184,320개를 쏘아 수면에서 꺾고, 바닥의 어느 칸에 떨어지는지 셉니다. 고무 오리에 막힌 빛줄기는 버리므로 오리의 그림자도 여기서 나옵니다. 물결이 렌즈처럼 빛을 모은 자리가 밝은 그물무늬가 됩니다.', '무늬는 그려 둔 그림이 아니라 지금 수면에서 나온 것이라, 물을 저으면 함께 흔들립니다.'],
      before: color,
      after: caustics,
      why: [
        {
          title: '밝기는 무엇인가',
          formula: [tex`E = \frac{N_{\text{hit}}}{N_0} , \quad N_0 = 4`],
          symbols: [
            { tex: tex`N_{\text{hit}}`, code: 'atomicAdd(&light', means: '칸에 떨어진 빛줄기의 수. 이웃 네 칸에 나눠 센다' },
            { tex: 'E', code: 'let light', means: '타일에 곱하는 햇빛의 세기. 1이면 물이 없을 때와 같다' },
          ],
          text: ['수면이 평평하면 빛줄기가 고르게 떨어져 칸마다 넷입니다. 물결이 빛을 모으면 그보다 많이, 흩으면 적게 떨어집니다. 빛을 만들거나 없애지 않고 옮기기만 하므로 밝은 줄 옆에는 반드시 어두운 곳이 생깁니다.'],
        },
        {
          title: '왜 지난 프레임과 섞나',
          formula: [tex`E_t = \frac{1}{2} E_{t-1} + \frac{1}{2} E_{\text{now}}`],
          symbols: [{ tex: tex`E_{\text{now}}`, code: 'now', means: '이번 프레임에 센 빛. 3×3칸으로 한 번 고른 값' }],
          text: ['칸마다 평균 네 줄뿐이라 세는 것만으로는 자글거립니다. 둘레와 지난 프레임을 섞으면 적은 빛줄기로도 고른 무늬가 됩니다. 절반씩이면 몇 프레임 만에 잊으므로 끌리는 자국은 보이지 않습니다.'],
        },
      ],
      resources: [
        UNIFORMS,
        { label: 'water field', use: 'read', holds: '빛줄기가 수면을 찾을 때와 픽셀의 시선이 수면을 찾을 때 (Compute, Fragment Shader)' },
        { label: 'water light', use: 'both', holds: '바닥 288×160칸에 떨어진 빛줄기의 수 (정수, Compute)' },
        { label: 'water floor light', use: 'both', holds: '고른 빛의 세기. Compute가 쓰고 Fragment Shader가 읽는다' },
        MATERIAL,
        TARGET,
      ],
      code: [
        { source: WATER, fn: 'castLight', note: 'Compute Shader: 빛줄기 하나를 수면에서 꺾어 바닥에 떨어뜨립니다.' },
        { source: WATER, from: 'floorLight[id.x] = vec4f(mix(', to: 'floorLight[id.x] = vec4f(mix(', note: 'Compute Shader: 지난 프레임과 섞습니다.' },
        { source: SEA, from: 'let light = mix(1.0, floorLightAt(p)', to: 'return base * (', note: 'Fragment Shader: 타일에 햇빛으로 곱합니다.' },
      ],
      used: [WALLACE_CAUSTICS],
    },
    {
      id: 'final',
      title: '물에 비친 조명',
      text: ['머리 위에 네모난 조명을 두고 수면에 비추면 완성입니다. 물결의 비탈마다 흰 조각이 맺혀 젖은 느낌이 납니다.'],
      before: caustics,
      after: final,
      why: [
        {
          title: '얼마나 비치나',
          formula: [tex`F = F_0 + (1 - F_0)(1 - \cos \theta)^5 , \quad F_0 = \left( \frac{\eta - 1}{\eta + 1} \right)^2 \approx 0.02`],
          symbols: [
            { tex: tex`\eta`, code: 'material.refraction', means: '물의 굴절률 1.333' },
            { tex: tex`\cos \theta`, code: 'c: f32', means: '공기 쪽에서 잰 각의 Cosine' },
            { tex: 'F', code: 'through *= 1.0 - f', means: '비친 몫만큼 꺾여 들어가는 빛이 줄어든다' },
          ],
          text: ['Schlick 근사식입니다. 곧장 내려다보면 2%만 비치고 눕혀 볼수록 거울에 가까워집니다. 2%라도 보이는 것은 조명이 배경보다 훨씬 밝기 때문입니다.'],
        },
        {
          title: '조명은 어디에 있나',
          text: ['조명은 물체가 아니라 방향의 함수입니다. 튕긴 시선을 머리 위의 판에 투영해 네모 안에 들면 빛을 더하고, 가운데에 어두운 창살을 넣어 네 조각으로 나눕니다. 비친 모양이 잘게 나뉘어야 물결의 굽은 정도가 읽힙니다. 카메라에 바로 보이는 배경에는 넣지 않습니다.'],
        },
      ],
      resources: [FIELD, { label: 'water floor light', use: 'read', holds: '바닥에 모인 빛' }, MATERIAL, TARGET],
      code: [
        { source: SEA, fn: 'backdrop', note: 'Fragment Shader: 배경과 조명과 해입니다.' },
        { source: SEA, fn: 'fresnel', note: 'Fragment Shader: 비치는 비율입니다.' },
        { source: SEA, from: 'let air = select(', to: 'through *= 1.0 - f;', note: 'Fragment Shader: 비친 빛을 더하고 나머지를 안으로 보냅니다.' },
      ],
      related: [SCHLICK],
    },
  ],
  credits: [],
};
