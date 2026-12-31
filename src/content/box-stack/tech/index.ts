import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { FIX_TIMESTEP, INSTANCING, RAPIER_DOCS, SOLVER_2D, X_TOON } from '../../../lib/techPage/references';
import physics from '../../../lib/rapier/index.ts?raw';
import toonMaterial from '../../../lib/shading/wgsl/toonMaterial.wgsl?raw';
import toon from '../../../lib/shading/wgsl/toon.wgsl?raw';
import type { STAGES } from '../stages';
import scene from '../graphics/gpu/boxStackGpuScene.ts?raw';
import world from '../world.ts?raw';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('box-stack');
const PHYSICS = source('src/lib/rapier/index.ts', physics);
const TOON_MATERIAL = source('src/lib/shading/wgsl/toonMaterial.wgsl', toonMaterial);
const TOON = source('src/lib/shading/wgsl/toon.wgsl', toon);
const SCENE = source('src/content/box-stack/graphics/gpu/boxStackGpuScene.ts', scene);
const WORLD = source('src/content/box-stack/world.ts', world);
const tex = String.raw;

const flat = shot('flat', '무너지는 순간');
const instances = shot('instances', 'Instance 번호');
const lambert = shot('lambert', 'Lambert');
const bands = shot('bands', '세 단계 밝기');
const final = shot('final', '완성 화면');

const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라와 해의 방향' } as const;
const BODY = { label: 'material box-stack toon body', use: 'read', holds: '밝기를 끊는 경계 둘과 세 단계의 밝기, Rim의 세기' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: '화면 색. 표본 네 개' } as const;

export const boxStackTech: TechPage = {
  content: 'box-stack',
  title: '무너지는 상자들',
  intro: [
    '쌓인 상자에 공을 던져 무너뜨립니다. 물리는 CPU가 계산하고 GPU는 그 자세를 받아 그리기만 합니다.',
    '그리는 일은 아주 가볍습니다. Pass 하나, Draw 세 번이고 그림자도 후처리도 없습니다. 상자마다 움직이는 자세를 GPU에 어떻게 넘기는지가 이 작품의 핵심입니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '모양 셋을 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['상자, 공, 바닥의 정점을 하나씩만 올립니다. 상자가 백 개가 넘어도 정점은 한 상자 것뿐입니다.'],
      fills: ['box-stack cube vertices', 'box-stack cube indices', 'box-stack sphere vertices', 'box-stack sphere indices', 'box-stack ground vertices', 'box-stack ground indices'],
    },
    {
      title: '물리를 한 걸음 나아간다',
      where: 'CPU',
      when: '1초에 60번',
      text: [
        '중력, 부딪힘, 마찰을 물리 엔진 Rapier가 풀어 물체마다 새 자리와 회전을 냅니다. 화면이 초당 몇 장이든 물리의 간격은 늘 1/60초입니다.',
        '걸음이 끝나면 지난 자세와 새 자세를 둘 다 남겨 둡니다.',
      ],
      code: [{ source: PHYSICS, from: 'step(dt: number): void {', to: 'read(this.bodies[i]', note: '지난 자세를 남기고 한 걸음 나아갑니다 (TypeScript).' }],
    },
    {
      title: '자세를 행렬로 바꿔 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['두 자세 사이를 보간한 뒤 4×4 행렬과 색으로 바꿔 Instance Buffer 하나에 이어 씁니다. 상자 하나에 76 B(행렬 64 B + 색 12 B)입니다.'],
      fills: ['boxes instances', 'balls instances'],
      code: [{ source: SCENE, from: 'const boxes = this.boxes.setCount(', to: 'boxes.setMatrix(', note: '상자마다 행렬과 색을 씁니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'physics',
      title: 'Rigid Body Simulation',
      text: ['그림을 그리기 전에 CPU가 물체마다 자리와 회전을 구합니다. 왼쪽은 처음 쌓은 모양, 오른쪽은 공 네 개를 던지고 난 순간입니다. 빛 없이 색만 칠했습니다.'],
      before: shot('stacked', '처음 쌓은 모양'),
      after: flat,
      why: [
        {
          title: '상자는 왜 서로 파고들지 않나',
          formula: [tex`v_n \ge 0 , \quad j_n \ge 0 , \quad |j_t| \le \mu \, j_n`],
          symbols: [{ tex: tex`\mu`, code: 'const FRICTION = 0.7;', means: '마찰 계수. 클수록 덜 미끄러진다' }],
          text: [
            '맞닿은 점마다 서로 파고드는 빠르기(v)가 남지 않도록 충격량(j)을 줍니다. 충격량은 미는 쪽으로만 줄 수 있고, 옆으로 버티는 마찰은 누르는 힘에 비례하는 만큼만 버팁니다. 그 한계를 넘으면 상자가 미끄러집니다.',
            '상자 하나를 밀면 옆 상자의 답도 바뀝니다. 그래서 모든 접촉을 여러 번 돌며 조금씩 맞춥니다. 공은 상자보다 열두 배 무거운 재질로 만들어, 튕겨 나오지 않고 더미를 뚫습니다.',
          ],
        },
        {
          title: '물리의 간격은 왜 화면과 따로 가나',
          formula: [tex`\mathbf{x} = (1 - \alpha) \, \mathbf{x}_{k-1} + \alpha \, \mathbf{x}_k`],
          text: ['간격이 들쭉날쭉하면 같은 공을 던져도 결과가 달라지고, 긴 간격에서는 물체가 서로 뚫고 지나갑니다. 물리는 1/60초로 고정하고, 화면을 그릴 때는 지난 걸음과 이번 걸음 사이의 자세를 보간합니다. 144Hz 화면에서도 움직임이 끊기지 않습니다.'],
        },
      ],
      resources: [{ label: 'boxes instances', use: 'read', holds: '상자마다 행렬 하나와 색' }, { label: 'balls instances', use: 'read', holds: '던진 공마다 행렬 하나와 색' }],
      code: [
        { source: WORLD, from: 'const BALL_DENSITY = 12;', to: 'const FRICTION = 0.7;', note: '물리 재질입니다 (TypeScript).' },
        { source: WORLD, from: 'const boxes = stackLayout(spec);', to: 'this.boxCount = boxes.length;', note: '상자마다 Rigid Body와 Collider를 만듭니다 (TypeScript).' },
      ],
      used: [RAPIER_DOCS],
      related: [SOLVER_2D, FIX_TIMESTEP],
    },
    {
      id: 'instancing',
      title: 'Geometry Instancing',
      text: ['상자 111개를 Draw 한 번으로 그립니다. GPU는 같은 정점을 111번 되풀이해 읽으면서, 되풀이할 때마다 Instance Buffer의 다음 칸에서 행렬과 색을 꺼냅니다. 그림은 번호마다 다른 색을 칠한 것입니다.'],
      before: flat,
      after: instances,
      why: [
        {
          title: '왜 하나씩 그리지 않나',
          formula: [tex`\mathbf{p}_{clip} = \mathbf{VP} \, \mathbf{M}_i \, \mathbf{p}`],
          symbols: [
            { tex: tex`\mathbf{VP}`, code: 'frame.viewProjection', means: '카메라의 View Projection 행렬' },
            { tex: tex`\mathbf{M}_i`, code: 'modelMatrix(v)', means: 'i번째 상자의 행렬. Instance Buffer에서 온다' },
            { tex: tex`\mathbf{p}`, code: 'v.position', means: '한 변이 1인 상자의 정점' },
          ],
          text: ['상자마다 Draw를 부르면 CPU가 111번 준비하고 명령을 씁니다. GPU에게 정점 24개는 너무 작은 일이라 명령을 받는 시간이 더 걸립니다. 다른 것이 행렬과 색뿐이라면 그것만 배열로 넘기고 한 번에 맡기는 편이 낫습니다.'],
        },
      ],
      resources: [
        { label: 'box-stack cube vertices', use: 'read', holds: '상자 하나의 Position과 Normal' },
        { label: 'boxes instances', use: 'read', holds: '상자마다 행렬 하나와 색' },
        { label: 'balls instances', use: 'read', holds: '공마다 행렬 하나와 색' },
        FRAME,
        { label: 'scene depth', use: 'both', holds: '상자끼리 가리게 하는 Depth' },
        COLOR,
      ],
      code: [{ source: TOON_MATERIAL, fn: 'vs', note: 'Vertex Shader 전체입니다.' }],
      related: [INSTANCING],
    },
    {
      id: 'light',
      title: 'Lambert Term',
      text: ['면이 해를 얼마나 마주 보는지 구합니다. 상자는 면마다 밝기가 하나이고, 공은 둥글게 이어집니다. 보기 좋게 색을 곱해 둔 그림입니다.'],
      before: instances,
      after: lambert,
      why: [
        {
          title: '마주 볼수록 왜 밝은가',
          formula: [tex`q = \mathbf{n} \cdot \mathbf{l} = \cos \theta`],
          symbols: [
            { tex: 'q', code: 'let ndl', means: '빛을 받는 양' },
            { tex: tex`\mathbf{n}`, code: 'let n', means: '면의 Normal' },
            { tex: tex`\mathbf{l}`, code: 'frame.lightDirection', means: '해를 향한 방향' },
          ],
          text: ['같은 굵기의 빛다발이 비스듬한 면에 닿으면 더 넓은 자리에 퍼집니다. 퍼진 만큼 한 점이 받는 빛이 줄고, 그 비가 정확히 Cosine입니다.'],
        },
      ],
      resources: [FRAME, COLOR],
      code: [{ source: TOON_MATERIAL, from: 'let n = normalize(input.normal);', to: 'let ndl =', note: 'Fragment Shader의 앞부분입니다.' }],
    },
    {
      id: 'bands',
      title: 'Toon Shading',
      text: ['이어지는 밝기를 경계 둘에서 끊어 밝음, 중간, 어두움 셋만 남깁니다. 공을 보면 둥근 그러데이션이 색종이처럼 갈라집니다.'],
      before: lambert,
      after: bands,
      why: [
        {
          title: '끊으면 왜 그림처럼 보이나',
          formula: [tex`T(q) = 1.0 \, (q > 0.55) , \quad 0.8 \, (0.15 < q \le 0.55) , \quad 0.62 \, (q \le 0.15)`],
          symbols: [
            { tex: 'T', code: 'fn toonShade', means: '바탕색에 곱하는 밝기' },
            { tex: '0.55', code: 'edges.x', means: '밝음이 시작하는 경계' },
            { tex: '0.15', code: 'edges.y', means: '중간이 시작하는 경계' },
          ],
          text: ['만화에서는 색을 몇 가지만 정해 면을 채웁니다. 셰이더도 밝기를 세 값으로 줄이면 같은 인상이 납니다. 가장 어두운 값도 0.62라 그늘에서 색이 죽지 않습니다. 해를 등진 면도 0 아래로 내려가지 않고 이 값에 머뭅니다.'],
        },
      ],
      resources: [BODY, FRAME, COLOR],
      code: [{ source: TOON, fn: 'toonShade', note: 'Fragment Shader: 밝기를 세 단계로 끊습니다.' }],
      related: [X_TOON],
    },
    {
      id: 'rim',
      title: 'Rim Light',
      text: ['해 쪽 가장자리에 얇고 밝은 띠를 얹습니다. 거의 옆으로 누운 윗면도 띠에 들어가 조금 밝아집니다.'],
      before: bands,
      after: final,
      why: [
        {
          title: '가장자리는 어떻게 찾나',
          formula: [tex`r = \left[ \, 1 - \mathbf{n} \cdot \mathbf{v} \ge 0.72 \, \right] \left[ \, q \ge 0.2 \, \right]`],
          symbols: [
            { tex: tex`\mathbf{n} \cdot \mathbf{v}`, code: 'dot(n, toCamera)', means: '면이 카메라를 마주 보는 정도' },
            { tex: '0.72', code: 'edge', means: '띠가 시작하는 자리' },
            { tex: 'q', code: 'ndl', means: '빛을 받는 양' },
          ],
          text: ['둥근 것의 가장자리에서는 면이 시선과 거의 나란해져 내적이 0에 가까워집니다. 윤곽을 따로 찾지 않아도 이 값 하나로 알 수 있습니다. 해를 받는 쪽만 남기려고 두 번째 조건을 곱합니다.'],
        },
      ],
      resources: [BODY, FRAME, COLOR],
      code: [{ source: TOON, fn: 'toonRim', note: 'Fragment Shader: 빛 쪽 가장자리의 띠입니다.' }],
      related: [X_TOON],
    },
  ],
  credits: [],
};
