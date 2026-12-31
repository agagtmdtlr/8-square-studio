import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { BLEND_SHAPES, SKELETAL, X_TOON } from '../../../lib/techPage/references';
import morph from '../../../lib/geometry/morph.ts?raw';
import assembly from '../../../lib/render/shaderAssembly.ts?raw';
import outline from '../../../lib/shading/wgsl/outlineMaterial.wgsl?raw';
import actor from '../actor.ts?raw';
import look from '../look.ts?raw';
import type { STAGES } from '../stages';
import scene from '../graphics/gpu/sausageGpuScene.ts?raw';
import types from '../graphics/gpu/sausageTypes.ts?raw';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('sausage');
const MORPH = source('src/lib/geometry/morph.ts', morph);
const ASSEMBLY = source('src/lib/render/shaderAssembly.ts', assembly);
const OUTLINE = source('src/lib/shading/wgsl/outlineMaterial.wgsl', outline);
const ACTOR = source('src/content/sausage/actor.ts', actor);
const LOOK = source('src/content/sausage/look.ts', look);
const SCENE = source('src/content/sausage/graphics/gpu/sausageGpuScene.ts', scene);
const CASING = source('src/content/sausage/graphics/gpu/sausageTypes.ts', types);
const tex = String.raw;

const posed = shot('posed', '몸짓을 준 자세');
const face = shot('face', '웃으며 벌린 입');
const flat = shot('flat', '정한 색');
const shade = shot('shade', '그늘까지');
const highlight = shot('highlight', 'Highlight까지');
const final = shot('final', '완성 화면');

const BODY = { label: 'SausageBody #* vertices', use: 'read', holds: '몸통의 Position, Normal, 기본 자세의 높이, 뼈 번호 넷, 무게 넷' } as const;
const BONES = { label: 'bone matrices', use: 'read', holds: '뼈마다 4×4 행렬 하나' } as const;
const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라와 빛의 방향, 화면 크기' } as const;
const CASING_VALUES = { label: 'material sausage casing', use: 'read', holds: '밝은 쪽, 그늘, Highlight의 색과 경계' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: '화면 색. 표본 네 개' } as const;
const DEPTH = { label: 'scene depth', use: 'both', holds: '앞뒤를 가리는 Depth' } as const;

export const sausageTech: TechPage = {
  content: 'sausage',
  title: '의자 위의 소시지',
  intro: [
    '그림으로 그린 캐릭터 시트를 3D로 옮긴 작품입니다. 어느 쪽에서 봐도 손으로 그린 한 장처럼 보이는 것이 목표입니다.',
    '그래서 빛을 정확히 계산하지 않습니다. 색은 시트에서 고른 것만 쓰고, 그늘과 Highlight의 자리도 시트의 규칙을 따릅니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '모델 둘을 받아 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['캐릭터와 의자를 GLB 파일로 받습니다. 재질은 파일 속 이름으로 찾아 잇습니다. 모르는 이름이 있으면 멈추고 알려, 색 없는 부위가 그대로 나가지 않게 합니다.'],
      fills: ['SausageBody #* vertices', 'SausageLimbs #* vertices', 'SausageDecals #* vertices', 'SausageEyes #0 vertices', 'SausageMouth #* vertices'],
      code: [{ source: SCENE, from: 'Body_Pink: skin,', to: 'Line_Dark: this.flat(', note: '재질을 이름으로 잇습니다 (TypeScript).' }],
    },
    {
      title: '몸짓을 계산한다',
      where: 'CPU',
      when: '매 프레임',
      text: ['인사, 춤, 점프는 녹화한 애니메이션이 아니라 시간의 함수입니다. 몸짓마다 뼈의 목표 각을 정하고, 지금 각이 목표를 부드럽게 따라갑니다. 그래서 아무 때나 몸짓을 바꿔도 튀지 않습니다.'],
      code: [{ source: ACTOR, from: 'const follow = 1 - Math.exp(', to: 'this.bones[bone] =', note: '지금 각이 목표를 따라갑니다 (TypeScript).' }],
    },
    {
      title: '뼈 행렬을 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['구한 각을 뼈의 회전에 넣고 행렬로 바꿔 보냅니다. 몸통, 팔다리, 띠, 얼굴이 모두 같은 뼈를 읽습니다.'],
      fills: ['bone matrices', 'object uniforms'],
    },
    {
      title: '표정을 섞어 정점을 다시 올린다',
      where: 'CPU → GPU',
      when: '표정이 바뀌는 프레임',
      text: ['눈과 입의 모양은 CPU가 정점에 직접 섞어 넣습니다. 몸통에도 표정의 변화가 들어 있어 몸통, 눈, 입의 버퍼를 통째로 다시 올립니다. 약 2.2 MB로 이 작품에서 가장 큰 전송입니다. 표정이 그대로면 올리지 않습니다.'],
      fills: ['SausageBody #* vertices', 'SausageEyes #0 vertices', 'SausageMouth #* vertices'],
    },
  ],
  stages: [
    {
      id: 'pose',
      title: 'Skinning',
      text: ['팔을 벌리고 선 기본 자세에서 뼈를 돌려, 앉아서 손을 흔드는 자세로 바꿉니다. 색은 면의 Normal이고 의자는 감췄습니다.'],
      before: shot('bind', '기본 자세'),
      after: posed,
      why: [
        {
          title: '몸통은 왜 마디 없이 휘나',
          formula: [tex`\mathbf{p}' = \sum_{i=1}^{4} w_i \, \mathbf{B}_i \, \mathbf{p}`],
          symbols: [
            { tex: tex`\mathbf{B}_i`, code: 'bones[base + index.x]', means: '기본 자세에서 지금까지 뼈가 움직인 만큼의 행렬' },
            { tex: 'w_i', code: 'weight.x', means: '그 뼈를 따르는 무게' },
          ],
          text: ['몸통에는 척추를 따라 뼈가 다섯 개 있습니다. 정점의 무게는 높이에 따라 이웃한 두 뼈 사이에서 곧게 넘어갑니다. 네 뼈에 같은 각을 나눠 주면 각이 조금씩 쌓여, 꺾인 자리 없이 활처럼 휩니다. 얼굴과 띠도 같은 무게를 써서 몸에 붙어 다닙니다.'],
        },
        {
          title: '말랑한 느낌은 어디서 오나',
          formula: [tex`a = -k \, x - c \, v`],
          symbols: [
            { tex: 'k', code: 'this.stiffness', means: '되돌아오려는 힘' },
            { tex: 'c', code: 'this.damping', means: '흔들림을 멎게 하는 힘' },
            { tex: 'x', code: 'this.value', means: '눌린 정도' },
          ],
          text: ['누르면 용수철에 속도를 줍니다. 멎게 하는 힘을 약하게 두어 몇 번 출렁인 뒤 멈춥니다. 세로로 s배 눌리면 가로를 1/√s배로 키워 부피를 지킵니다. 부피가 그대로여야 고무가 아니라 속이 찬 소시지로 보입니다.'],
        },
      ],
      resources: [BODY, BONES, FRAME, DEPTH],
      code: [
        { source: ASSEMBLY, fn: 'skinMatrix', note: 'Vertex Shader: 뼈 행렬 넷을 섞습니다.' },
        { source: ACTOR, from: 'this.velocity += (-this.stiffness', to: 'this.value += this.velocity', note: '눌림과 휘청임의 용수철입니다 (TypeScript).' },
      ],
      related: [SKELETAL],
    },
    {
      id: 'morph',
      title: 'Morph Targets',
      text: ['입을 벌리고 눈웃음을 짓게 합니다. 표정은 뼈로 만들기 어려워, 모양이 다른 얼굴을 미리 만들어 두고 섞습니다.'],
      before: shot('neutral', '섞기 전의 얼굴'),
      after: face,
      why: [
        {
          title: '얼굴을 어떻게 섞나',
          formula: [tex`\mathbf{p} = \mathbf{p}_0 + \sum_k w_k \, \Delta \mathbf{p}_k`],
          symbols: [
            { tex: tex`\mathbf{p}_0`, code: 'this.basePosition', means: '표정이 없는 얼굴' },
            { tex: tex`\Delta \mathbf{p}_k`, code: 'target.position', means: '표정 k에서 정점이 움직이는 양' },
            { tex: 'w_k', code: 'const w', means: '표정 k의 세기 0~1' },
          ],
          text: [
            '얼굴 전체가 아니라 기본 얼굴과의 차이만 담아 두면 여러 표정을 더할 수 있습니다. 웃는 눈과 "아" 입을 함께 켜면 웃으며 말하는 얼굴이 됩니다. Normal도 같은 식으로 섞어 음영이 따라옵니다.',
            '이 계산은 GPU로 옮길 수도 있습니다. 표정이 바뀔 때만 일어나고 캐릭터가 하나라 CPU에 두었습니다. 결과는 외곽선 껍데기도 함께 씁니다.',
          ],
        },
      ],
      resources: [BODY, { label: 'SausageEyes #0 vertices', use: 'read', holds: '눈의 정점' }, { label: 'SausageMouth #* vertices', use: 'read', holds: '입속과 혀의 정점' }, COLOR],
      code: [{ source: MORPH, from: 'this.position.set(this.basePosition);', to: 'if (n && this.normal)', note: '표정의 차이를 무게로 더합니다 (TypeScript).' }],
      related: [BLEND_SHAPES],
    },
    {
      id: 'shade',
      title: '정한 그늘 색의 Toon Shading',
      text: ['빛을 등진 쪽을 시트에서 고른 그늘 색으로 칠합니다. 바탕색에 밝기를 곱해 어둡게 하지 않는 것이 여느 Toon Shading과 다릅니다.'],
      before: flat,
      after: shade,
      why: [
        {
          title: '왜 곱하지 않고 색을 바꾸나',
          formula: [tex`C = \text{mix} \left( C_{shade}, \, C_{body}, \, \text{smoothstep}(e - 0.01, \, e + 0.01, \, \mathbf{n} \cdot \mathbf{l}) \right)`],
          symbols: [
            { tex: 'C_{shade}', code: 'material.shade', means: '그늘 색' },
            { tex: 'C_{body}', code: 'material.body', means: '밝은 쪽 색' },
            { tex: 'e', code: 'material.shadeEdge', means: '그늘이 시작하는 경계 0.1' },
            { tex: tex`\mathbf{n} \cdot \mathbf{l}`, code: 'let ndl', means: '면이 빛을 마주 보는 정도' },
          ],
          text: [
            '분홍에 0.8을 곱하면 탁한 분홍이 됩니다. 그림을 그리는 사람은 그늘에서 색상을 붉은 쪽으로 옮기고 채도를 올립니다. 두 색을 따로 정하면 그 선택을 그대로 옮길 수 있습니다.',
            '경계의 폭은 0.02입니다. 0이면 계단이 지고 넓으면 그러데이션이 됩니다. 빛은 카메라와 함께 돌아, 어느 쪽에서 봐도 시트처럼 오른쪽 아래에 그늘이 집니다.',
          ],
        },
      ],
      resources: [CASING_VALUES, FRAME, COLOR],
      code: [{ source: CASING, from: 'let ndl = dot(n, frame.lightDirection);', to: 'var color = mix(material.shade', note: 'Fragment Shader: 두 색 가운데 하나를 고릅니다.' }],
      related: [X_TOON],
    },
    {
      id: 'highlight',
      title: 'View-space Highlight',
      text: ['머리 왼쪽 위에 동그란 하이라이트를 얹습니다. 캐릭터를 돌려 봐도 늘 화면의 왼쪽 위에 붙어 있습니다.'],
      before: shade,
      after: highlight,
      why: [
        {
          title: '동그라미는 어떻게 그리나',
          formula: [tex`d = 1 - \mathbf{n}_v \cdot \mathbf{h} , \quad S = \left( 1 - \text{smoothstep}(0.9 r, \, r, \, d) \right) \left[ \, y_0 \ge 1.044 \, \right]`],
          symbols: [
            { tex: tex`\mathbf{n}_v`, code: 'let viewNormal', means: '카메라 기준으로 돌린 Normal' },
            { tex: tex`\mathbf{h}`, code: 'HIGHLIGHT_DIRECTION', means: '화면의 왼쪽 위 앞을 가리키는 고정된 방향' },
            { tex: 'r', code: 'material.highlightSize', means: '동그라미의 크기' },
            { tex: 'y_0', code: 'input.restHeight', means: '기본 자세에서의 높이' },
          ],
          text: [
            '둥근 머리에서 Normal이 h와 비슷한 점들은 작은 원 안에 모입니다. 그 각을 재서 끊으면 동그라미가 됩니다. 빛의 반사가 아니라 그림의 약속이라 월드가 아닌 카메라 기준으로 잽니다.',
            '배나 다리에도 같은 방향을 보는 자리가 있어 그대로 두면 동그라미가 여럿 생깁니다. 정점마다 기본 자세의 높이를 적어 두고 머리 높이에서만 그립니다. 지금 높이로 재면 몸을 숙일 때 사라지기 때문입니다.',
          ],
        },
      ],
      resources: [CASING_VALUES, BODY, FRAME, COLOR],
      code: [
        { source: CASING, from: 'let viewNormal = normalize(', to: 'color = mix(color, material.highlight', note: 'Fragment Shader: 동그라미를 그립니다.' },
        { source: SCENE, from: 'function keepRestHeight(', to: "geometry.setAttribute('uv1'", note: '정점마다 기본 자세의 높이를 적어 둡니다 (TypeScript).' },
      ],
    },
    {
      id: 'outline',
      title: 'Inverted Hull Outline',
      text: ['몸을 조금 부풀린 잉크색 껍데기를 하나 더 그립니다. 껍데기는 뒷면만 그리므로 몸에 가려지고, 몸 밖으로 비어져 나온 테두리만 선으로 남습니다.'],
      before: highlight,
      after: final,
      buffers: [shot('hull', '껍데기만')],
      why: [
        {
          title: '선의 굵기를 어떻게 고르게 하나',
          formula: [tex`\mathbf{c}'_{xy} = \mathbf{c}_{xy} + \mathbf{n}_{xy} \, \frac{2 \, t}{\mathbf{R}} \, c_w`],
          symbols: [
            { tex: 't', code: 'material.thickness', means: '선의 굵기 (픽셀)' },
            { tex: tex`\mathbf{R}`, code: 'frame.resolution', means: '화면 크기 (픽셀)' },
            { tex: 'c_w', code: 'clip.w', means: '원근으로 나눌 값' },
            { tex: tex`\mathbf{n}_{xy}`, code: 'let dir', means: '화면에서 Normal이 향하는 쪽' },
          ],
          text: [
            '월드에서 부풀리면 가까운 팔은 선이 굵고 먼 팔은 가늘어집니다. 투영한 뒤 화면의 픽셀 단위로 밀면 한 캐릭터 안에서 굵기가 고릅니다. 나중에 w로 나뉠 것이므로 미리 w를 곱해 둡니다.',
            '겨드랑이처럼 접힌 곳에서는 껍데기가 앞의 몸을 뚫고 나와 잉크 조각이 비칩니다. 화면의 자리는 그대로 두고 Depth만 12mm 뒤로 물려 막았습니다. 다가가면 캐릭터가 선 거리에 맞춰 t도 커져, 그림을 확대한 것처럼 비율이 그대로입니다.',
          ],
        },
      ],
      resources: [BODY, BONES, { label: 'material sausage look ink', use: 'read', holds: '잉크 색, 굵기, 물리는 거리' }, FRAME, DEPTH, COLOR],
      code: [
        { source: OUTLINE, fn: 'vs', note: 'Vertex Shader 전체입니다.' },
        { source: LOOK, from: 'export function inkPixels(', to: 'return (widthMeters', note: '캐릭터까지의 거리로 굵기를 정합니다 (TypeScript).' },
      ],
    },
  ],
  credits: [],
};
