import type { TechPage, TechReference } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { RAY_MARCHING, SCHLICK } from '../../../lib/techPage/references';
import material from '../graphics/gpu/seaMaterial.ts?raw';
import runner from '../graphics/gpu/waterSim.ts?raw';
import water from '../graphics/gpu/waterSim.wgsl.ts?raw';
import type { STAGES } from '../stages';
import tank from '../tank.ts?raw';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('square-sea');
const WATER = source('src/content/square-sea/graphics/gpu/waterSim.wgsl.ts', water);
const RUNNER = source('src/content/square-sea/graphics/gpu/waterSim.ts', runner);
const SEA = source('src/content/square-sea/graphics/gpu/seaMaterial.ts', material);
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

const particles = shot('particles', '번지기 전');
const surface = shot('surface', '매끈한 수면');
const refraction = shot('refraction', 'Refraction');
const color = shot('color', '물빛');
const caustics = shot('caustics', 'Caustics');
const final = shot('final', '완성 화면');

const UNIFORMS = { label: 'water uniforms', use: 'read', holds: '물이 느끼는 힘, 젓는 막대, 단단함과 끈끈함, 해의 방향 (Compute)' } as const;
const MATERIAL = { label: 'material square sea', use: 'read', holds: '수조의 축과 자리, 해, 배경색, 물빛, 타일 색' } as const;
const FIELD = { label: 'water field', use: 'read', holds: '밀도 칸 144×92×80. 칸마다 x·y로 이웃한 네 값을 묶어 둔다 (vec4f)' } as const;
const TARGET = { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개. 끝나면 평균해 캔버스에 쓴다 (Resolve)' } as const;

export const squareSeaTech: TechPage = {
  content: 'square-sea',
  title: '네모난 바다',
  intro: [
    '물은 입자 158,760개입니다. Compute Shader가 입자를 굴리고, 입자가 모인 정도(밀도)에서 수면을 찾아 그립니다. 물의 모양을 정해 둔 메시나 애니메이션은 없습니다.',
    '그리는 것은 화면을 덮는 판 하나입니다. 픽셀마다 시선을 수조 안으로 보내 물에서 꺾고, 바닥 타일과 유리와 배경까지 식으로 그립니다. 텍스처도 모델도 쓰지 않습니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '물기둥을 세운다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['수조 왼쪽에 입자를 고른 간격으로 쌓고 조금씩 흩뜨려 올립니다. 시작하자마자 기둥이 무너지며 첫 물결을 만듭니다. 입자 하나는 자리, 속도, 둘레 속도의 기울기로 80 B이고, 그 뒤로 입자는 GPU 안에서만 움직입니다.'],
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
      id: 'particles',
      title: 'MLS-MPM으로 움직이는 입자',
      text: [
        '입자가 물을 나르고 격자가 힘을 풉니다. 입자의 질량과 운동량을 격자에 뿌리고, 격자에서 압력과 중력과 벽을 처리한 다음, 바뀐 속도를 입자로 되읽습니다. 60FPS에서 프레임마다 이 일을 두세 번 되풀이합니다.',
        '그림은 입자를 거의 번지지 않은 채 수면으로 삼은 것이고, 색은 Normal의 방향입니다. 알갱이가 그대로 울퉁불퉁하게 드러납니다.',
      ],
      after: particles,
      why: [
        {
          title: '왜 입자와 격자를 함께 쓰나',
          formula: [tex`m_i = \sum_p w_{ip} , \quad m_i \mathbf{v}_i = \sum_p w_{ip} \left( \mathbf{v}_p + C_p (\mathbf{x}_i - \mathbf{x}_p) \right)`],
          symbols: [
            { tex: tex`w_{ip}`, code: 'let weight', means: '입자가 칸에 나눠 주는 몫. 둘레 27칸의 합이 1이다 (Quadratic B-Spline)' },
            { tex: 'C_p', code: 'p.affine', means: '입자 둘레에서 속도가 변하는 기울기' },
            { tex: tex`\mathbf{x}_i - \mathbf{x}_p`, code: 'let away', means: '입자에서 칸 한가운데까지' },
          ],
          text: [
            '입자끼리 직접 밀게 하면 입자마다 이웃을 찾아야 합니다. 격자를 거치면 이웃 찾기가 없어지고, 입자마다 정해진 27칸만 만집니다. 대신 물이 섞이고 부서지는 모습은 입자가 그대로 간직합니다.',
            '속도만 옮기면 칸 안의 소용돌이가 평균에 묻혀 물이 꿀처럼 둔해집니다. 기울기 C까지 함께 옮기는 것이 APIC이고, 그래서 저은 물이 한동안 돕니다.',
          ],
        },
        {
          title: '물은 왜 바닥에서 납작해지지 않나',
          formula: [tex`p = \max \left( -0.1, \, k (J^5 - 1) \right) , \quad J = \frac{\rho}{\rho_0}`, tex`\Delta (m \mathbf{v})_i = -\frac{4 \Delta t}{\rho} \left( \mu (C + C^T) - p \, \mathbf{I} \right) w_{ip} (\mathbf{x}_i - \mathbf{x}_p)`],
          symbols: [
            { tex: 'J', code: 'squeeze', means: '쉬는 물보다 얼마나 눌렸나. 1이면 쉬는 물' },
            { tex: 'k', code: 'sim.stiffness', means: '단단함' },
            { tex: tex`\mu`, code: 'sim.viscosity', means: '끈끈함' },
            { tex: 'p', code: 'let pressure', means: '눌린 곳에서 바깥으로 미는 압력' },
          ],
          text: [
            '물이 눌리면 압력이 다섯제곱으로 커져 밀어냅니다. 압력의 방정식을 풀지 않고 밀도에서 바로 얻으니 한 걸음이 짧게 끝나지만, 물이 아주 조금은 눌립니다. 단단하게 할수록 덜 눌리는 대신 걸음을 더 잘게 나눠야 합니다.',
            '늘어난 물이 당기는 힘은 −0.1에서 자릅니다. 그대로 두면 흩어진 물방울이 실처럼 서로 들러붙습니다.',
          ],
        },
        {
          title: '왜 잰 밀도를 10%만 섞나',
          formula: [tex`J \leftarrow J \, (1 - \Delta t \, \nabla \cdot \mathbf{v}) , \quad J \leftarrow 0.9 \, J + 0.1 \, \frac{\rho_{\text{grid}}}{\rho_0}`],
          symbols: [
            { tex: tex`\nabla \cdot \mathbf{v}`, code: 'affine[0][0] + affine[1][1] + affine[2][2]', means: '속도가 퍼지는 정도. 물이 모여들면 음수다' },
            { tex: '0.1', code: 'RELAX', means: '격자에서 잰 밀도를 섞는 몫' },
          ],
          text: ['격자에서 잰 밀도에는 입자가 놓인 무늬가 얼룩으로 남습니다. 그것을 그대로 압력으로 쓰면 가만히 둔 물이 스스로 끓습니다. 속도에서 이어 온 값은 매끈하지만 오차가 쌓입니다. 이어 온 값을 쓰면서 잰 값으로 조금씩 바로잡아 둘의 흠을 피합니다.'],
        },
        {
          title: '왜 격자가 정수인가',
          formula: [tex`q = \text{round}(2^{20} \, x)`],
          symbols: [{ tex: '2^{20}', code: 'FIXED', means: '소수를 정수로 옮기는 배율 1,048,576' }],
          text: ['여러 입자가 같은 칸에 한꺼번에 더하므로 Atomic 더하기가 필요한데, WebGPU의 Atomic은 정수뿐입니다. 2의 20제곱을 곱해 정수로 더하고 읽을 때 나눕니다. 정수 더하기는 순서가 바뀌어도 결과가 같다는 덤도 있습니다.'],
        },
      ],
      resources: [
        UNIFORMS,
        { label: 'water particles', use: 'both', holds: '입자마다 자리와 눌린 정도, 속도, 속도의 기울기 (80 B)' },
        { label: 'water grid', use: 'both', holds: '76×50×44칸. 칸마다 운동량 x·y·z와 질량 (정수 넷, 16 B)' },
      ],
      code: [
        { source: RUNNER, from: 'for (let i = 0; i < steps; i++)', to: "run('gather'", note: '한 걸음의 차례입니다 (TypeScript).' },
        { source: WATER, fn: 'scatterMass', note: 'Compute Shader: 질량과 운동량을 둘레 27칸에 뿌립니다.' },
        { source: WATER, fn: 'addMomentum', note: '운동량을 고정 소수점으로 더합니다.' },
        { source: WATER, fn: 'scatterStress', note: 'Compute Shader: 밀도를 재고 압력과 끈끈함을 뿌립니다.' },
        { source: WATER, fn: 'moveGrid', note: 'Compute Shader: 힘과 막대와 벽입니다. 벽에서는 밖으로 나가는 속도만 없앱니다.' },
        { source: WATER, fn: 'gather', note: 'Compute Shader: 속도와 기울기를 되읽고 입자를 옮깁니다.' },
      ],
      used: [MLS_MPM, APIC, MPM_GUIDE, WEBGPU_FLUID],
    },
    {
      id: 'surface',
      title: '입자에서 매끈한 수면으로',
      text: ['입자를 두 배 고운 칸에 담고 Gaussian Blur로 번지게 한 뒤, 쉬는 물의 절반이 되는 밀도를 수면으로 봅니다.', '알갱이는 사라지고 물결의 모양만 남습니다. 색이 칠해진 곳이 시선이 공기에서 만난 수면이고, 물이 유리에 바로 닿은 옆면은 수면을 거치지 않아 물속이 그대로 보입니다.'],
      before: particles,
      after: surface,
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
      resources: [
        UNIFORMS,
        { label: 'water particles', use: 'read', holds: '입자의 자리 (Compute)' },
        { label: 'water counts', use: 'both', holds: '칸마다 담긴 입자의 몫 (정수, Compute)' },
        { label: 'water blur *', use: 'both', holds: '한 축씩 번질 때 번갈아 쓰는 버퍼 둘 (Compute)' },
        { label: 'water field', use: 'both', holds: '다 번진 밀도. Compute가 쓰고 Fragment Shader가 읽는다' },
        TARGET,
      ],
      code: [
        { source: WATER, fn: 'spread', note: 'Compute Shader: 한 축으로 나누는 몫입니다.' },
        { source: WATER, fn: 'blurZ', note: 'Compute Shader: 마지막 축입니다. x와 y도 같은 꼴입니다.' },
        { source: WATER, fn: 'fold', note: '벽 밖의 칸을 안으로 되접습니다.' },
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
      text: ['해에서 빛줄기 184,320개를 쏘아 수면에서 꺾고, 바닥의 어느 칸에 떨어지는지 셉니다. 물결이 렌즈처럼 빛을 모은 자리가 밝은 그물무늬가 됩니다.', '무늬는 그려 둔 그림이 아니라 지금 수면에서 나온 것이라, 물을 저으면 함께 흔들립니다.'],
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
