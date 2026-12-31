import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { CURL_NOISE, IQ_SDF, IQ_SHADOWS, IQ_SMIN, JIMENEZ, THREE_AGX } from '../../../lib/techPage/references';
import streak from '../../../lib/particles/streakMaterial.ts?raw';
import step from '../../../lib/particles/particles.wgsl.ts?raw';
import flows from '../../../lib/vectorField/shapes.ts?raw';
import surface from '../../../lib/vectorField/surface.ts?raw';
import field from '../../../lib/vectorField/vectorField.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('flow-field');
const STEP = source('src/lib/particles/particles.wgsl.ts', step);
const STREAK = source('src/lib/particles/streakMaterial.ts', streak);
const FLOWS = source('src/lib/vectorField/shapes.ts', flows);
const SURFACE = source('src/lib/vectorField/surface.ts', surface);
const FIELD = source('src/lib/vectorField/vectorField.ts', field);
const tex = String.raw;

const arrows = shot('arrows', 'Vector Field의 가운데 단면');
const advect = shot('advect', '흐르는 파티클');
const visible = shot('visible', '가린 파티클을 끈 뒤');
const lit = shot('lit', '명암');
const loose = shot('loose', '자유도 0.4');
const final = shot('final', '완성 화면');

const FIELD_READ = { label: 'vector field', use: 'read', holds: '격자점마다 vec4f: xyz는 벡터, w는 표면까지의 거리' } as const;
const STEP_READ = { label: 'field particles step', use: 'read', holds: '걸음의 시간, 필드 상자, 자유도, 붓, 눈의 위치' } as const;
const STATE = { label: 'field particles state', use: 'both', holds: '파티클마다 Position과 나이, Velocity와 수명 (32 B)' } as const;
const FACES = { label: 'field particles surface', holds: '파티클마다 표면의 방향과 보이는 정도 (16 B)' } as const;
const MATERIAL = { label: 'material particle streaks', use: 'read', holds: '색 셋, 폭, 꼬리 길이, 명암' } as const;
const TARGET = { label: 'scene msaa color', use: 'write', holds: '빛줄기를 더하기로 쌓은 색. 표본 네 개' } as const;

export const flowFieldTech: TechPage = {
  content: 'flow-field',
  title: '흐르는 빛',
  intro: [
    '빛줄기 16만 개가 보이지 않는 흐름을 타고 움직이며 주전자, 토끼, 얼굴을 그립니다. 화면에는 메시로 된 물체가 하나도 없습니다.',
    '모양은 공간에 심은 벡터에 담겨 있습니다. 파티클은 제자리의 벡터를 읽어 따라갈 뿐이고, 움직임과 명암은 모두 GPU가 계산합니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '모양을 Vector Field로 굽는다',
      where: 'CPU',
      when: '모양마다 한 번, 프레임마다 2ms씩 나눠서',
      text: [
        '주전자의 격자점은 129 × 73 × 89, 약 84만 개입니다. 점마다 표면까지의 거리를 재면 1~3초가 걸려 화면이 멈추므로, Generator 함수로 짜서 프레임마다 정한 시간만큼만 이어서 굽습니다. 한 모양을 보이는 동안 다음 모양을 미리 굽습니다.',
        '네 칸 간격으로 성기게 먼저 재고, 표면에서 먼 칸은 그 값을 섞어 채웁니다. 정확한 거리는 표면 가까이에서만 필요하기 때문입니다.',
      ],
      code: [{ source: SURFACE, from: 'step(milliseconds: number)', to: 'return this.finished;', note: '정한 시간만큼만 굽고 돌아옵니다 (TypeScript).' }],
    },
    {
      title: '구운 필드를 Storage Buffer로 올린다',
      where: 'CPU → GPU',
      when: '모양이 바뀔 때 한 번',
      text: ['Float32Array의 칸 배치를 WGSL의 array<vec4f>와 같게 맞춰 두어 변환 없이 그대로 씁니다. 3D Texture 대신 버퍼를 쓰고, 셰이더가 여덟 점을 직접 섞습니다. 흐르는 필드와 다음 필드만 GPU에 두고 지나간 것은 지웁니다.'],
      fills: ['vector field'],
    },
    {
      title: '빈 파티클 버퍼를 만든다',
      where: 'GPU',
      when: '한 번',
      text: ['CPU에서 자리를 뽑아 올리지 않습니다. 새 버퍼는 0으로 차 있고, 셰이더는 수명이 0인 파티클을 보면 그 자리에서 새로 태어나게 합니다. 처음 보일 때 60걸음을 미리 돌려 흐름의 모양이 바로 보이게 합니다.'],
      fills: ['field particles state', 'field particles surface'],
    },
    {
      title: '사각형 하나를 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['정점은 여섯 개뿐입니다. Instancing으로 16만 번 그리고, Vertex Shader가 Instance 번호로 파티클 버퍼를 읽어 자리와 방향을 정합니다.'],
      fills: ['streak quad vertices'],
    },
    {
      title: '걸음의 값을 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['지난 시간, 두 필드를 섞는 비율, 자유도, 마우스 붓, 카메라 위치입니다. 바뀐 부분만 쓰므로 파티클이 몇 개든 프레임마다 보내는 양은 208 B를 넘지 않습니다.'],
      fills: ['field particles step'],
    },
  ],
  stages: [
    {
      id: 'field',
      title: 'SDF에서 Vector Field로',
      text: ['주전자의 표면까지의 거리(SDF)로 공간의 벡터를 정합니다. 표면 밖에서는 안쪽으로, 안에서는 바깥으로 끌고, 표면에서는 따라 흐르게 합니다.', '그림은 필드의 가운데 단면입니다. 화살표가 모두 주전자의 윤곽을 향합니다.'],
      after: arrows,
      buffers: [shot('tornado', '회오리: 표면 없이 공간을 채우는 흐름'), shot('attractor', '끌개: 자리의 Sine으로 정한 흐름')],
      why: [
        {
          title: '왜 거리의 기울기를 쓰나',
          formula: [tex`\mathbf{n} = \frac{\nabla d}{|\nabla d|} , \quad \mathbf{v} = \left( \mathbf{g} - (\mathbf{g} \cdot \mathbf{n}) \, \mathbf{n} \right) - \text{clamp}(2.4 \, d, \, -1.7, \, 1.7) \, \mathbf{n}`],
          symbols: [
            { tex: 'd', code: 'distance', means: '표면까지의 거리. 안쪽이 음수다' },
            { tex: tex`\mathbf{g}`, code: 'guide(p, n)', means: '흐르고 싶은 쪽. 몸통은 감아 돌고 주둥이는 솟는다' },
            { tex: '2.4', code: 'pull', means: '표면으로 끌어당기는 세기' },
            { tex: '1.7', code: 'reach', means: '끌어당기는 빠르기의 끝' },
          ],
          text: [
            '거리가 가장 빨리 느는 방향이 곧 표면의 Normal입니다. 거리에 비례해 그 반대로 끌면, 가까워질수록 느려져 표면을 지나치지 않고 내려앉습니다.',
            '원하는 방향 g에서 Normal 쪽 성분을 빼면 표면에 나란한 몫만 남습니다. 그래서 흐르는 방향은 대강 적어도 파티클이 표면을 벗어나지 않습니다.',
          ],
        },
        {
          title: '공간을 채우는 흐름에는 왜 Curl을 쓰나',
          formula: [tex`\mathbf{v} = \nabla \times \mathbf{\psi} , \quad \nabla \cdot (\nabla \times \mathbf{\psi}) = 0`],
          symbols: [{ tex: tex`\mathbf{\psi}`, code: 'potentials', means: '부드러운 Noise 셋을 묶은 벡터' }],
          text: ['Noise를 그대로 속도로 쓰면 어떤 곳은 흐름이 모이고 어떤 곳은 비어, 곧 파티클이 몇 군데에 뭉칩니다. Curl을 취하면 발산이 언제나 0이라 들어온 만큼 나갑니다. 고르게 퍼진 채 소용돌이치므로, 모양이 바뀔 때 흩어지는 흐름으로도 씁니다.'],
        },
      ],
      resources: [{ label: 'vector field', use: 'write', holds: 'CPU가 구워 올린 격자. 벡터와 거리' }],
      code: [
        { source: SURFACE, from: 'private flow(o: number', to: 'for (let k = 0; k < 3; k++) data[o + k]', note: '격자점 하나의 벡터입니다 (TypeScript).' },
        { source: FLOWS, from: 'export function curlNoise(', to: 'return [slope(c, q, 1)', note: 'Noise 셋의 기울기로 Curl을 구합니다 (TypeScript).' },
      ],
      related: [IQ_SDF, IQ_SMIN, CURL_NOISE],
    },
    {
      id: 'advect',
      title: 'GPU Particle Advection',
      text: ['Compute Shader가 파티클마다 제자리의 벡터를 읽어 옮깁니다. 표면에서 태어나 1초 남짓 흐르다 사라지고 다른 자리에서 다시 태어납니다. 색은 빠르기입니다.'],
      before: arrows,
      after: advect,
      why: [
        {
          title: '왜 반걸음 앞의 벡터를 읽나',
          formula: [tex`\mathbf{w} = s \, \mathbf{v} \left( \mathbf{x} + \mathbf{u} \, \frac{\Delta t}{2} \right) , \quad \mathbf{u}^{\text{new}} = \mathbf{w} + (\mathbf{u} - \mathbf{w}) \, e^{-\Delta t / \tau}`],
          symbols: [
            { tex: tex`\mathbf{x} + \mathbf{u} \, \frac{\Delta t}{2}`, code: 'let middle', means: '반걸음 앞의 자리' },
            { tex: tex`\mathbf{w}`, code: 'let wish', means: '필드가 바라는 속도' },
            { tex: tex`\tau`, code: 'stepData.response', means: '관성. 속도를 따라잡는 데 걸리는 시간 (표면에서 0.05초)' },
          ],
          text: [
            '지금 자리의 벡터로 한 걸음을 가면 원을 돌 때마다 접선 쪽으로 조금씩 밀려 바깥으로 새어 나갑니다. 가운데 자리의 벡터를 쓰면(Midpoint Method) 필드를 읽는 횟수는 그대로인데 오차가 크게 줄어 고리와 손잡이의 굽은 모양이 유지됩니다.',
            '속도는 바로 바꾸지 않고 지수적으로 따라가게 합니다. e의 거듭제곱을 쓰면 프레임이 60이든 144이든 같은 시간에 같은 만큼 따라가고, 간격이 길어져도 튀지 않습니다.',
          ],
        },
      ],
      resources: [STEP_READ, FIELD_READ, STATE],
      code: [
        { source: STEP, from: '// 반 걸음 앞의 필드를 읽는다', to: 'p.position += p.velocity * dt;', note: 'Compute Shader: 한 걸음입니다.' },
        { source: FIELD, from: 'export const sampleFieldWgsl', to: 'let g = clamp(', note: 'Compute Shader: 자리를 격자 좌표로 바꿔 둘레 여덟 점을 섞습니다.' },
        { source: STEP, fn: 'surfacePlace', note: 'Compute Shader: 아무 데나 뽑은 자리를 SDF를 따라 표면으로 옮깁니다.' },
      ],
    },
    {
      id: 'occlusion',
      title: 'SDF Occlusion',
      text: ['빛을 더하기로 쌓으면 뒷면의 파티클도 비쳐 보여 속이 빈 유리 같습니다. 파티클마다 눈까지 길을 걸어 보아 모양에 가리면 끕니다. 주전자의 가운데가 어두워지고 앞면만 남습니다.'],
      before: advect,
      after: visible,
      buffers: [shot('open', '보이는 정도')],
      why: [
        {
          title: '왜 Depth Buffer로 가리지 않나',
          formula: [tex`o = \min_{i} \, \text{smoothstep}\left( -0.12, \, 0.06, \, d(\mathbf{p} + t_i \, \mathbf{e}) \right) , \quad t_{i+1} = t_i + 0.9 \, |d|`],
          symbols: [
            { tex: tex`\mathbf{e}`, code: 'toEye', means: '눈을 향한 방향' },
            { tex: 'o', code: 'open', means: '트인 정도. 1이면 다 보인다' },
            { tex: 't_i', code: 't +=', means: '걸어간 거리. 표면이 먼 만큼 크게 걷는다' },
          ],
          text: [
            'Depth에 쓸 면이 없습니다. 모양은 메시가 아니라 필드 안의 거리로만 있기 때문입니다. 대신 그 거리를 다시 씁니다. 표면까지 d만큼 남았다면 어느 쪽으로든 d까지는 부딪히지 않으므로, 그만큼 건너뛰며 걸으면(Sphere Tracing) 14걸음 안에 눈까지 닿습니다.',
            '파티클마다 한 번만 재서 버퍼에 적어 둡니다. 픽셀마다 재는 것보다 훨씬 쌉니다.',
          ],
        },
      ],
      resources: [STEP_READ, FIELD_READ, { ...STATE, use: 'read' }, { ...FACES, use: 'write' }],
      code: [{ source: STEP, fn: 'surfaceOf', note: 'Compute Shader: 표면의 방향, 가림, 파인 곳의 어두움을 구합니다.' }],
      related: [IQ_SHADOWS],
    },
    {
      id: 'streak',
      title: 'Streak과 Surface Shading',
      text: ['파티클마다 카메라를 보는 띠를 지나온 쪽으로 늘여 그립니다. 띠에는 두께도 면도 없지만, 붙어 있는 표면의 Normal로 빛을 계산해 주전자가 둥글게 보입니다.'],
      before: visible,
      after: lit,
      why: [
        {
          title: '빛줄기에 어떻게 명암을 주나',
          formula: [tex`C = c \, (0.5 + 0.6 \, (1 - \mathbf{n} \cdot \mathbf{e})^3) + 3.4 \, L^2 \, \text{mix}(c, \, c_{\text{lit}}, \, 0.9 L) , \quad L = \max(\mathbf{n} \cdot \mathbf{l}, 0)`],
          symbols: [
            { tex: tex`\mathbf{n}`, code: 'surface.xyz', means: 'Compute Shader가 적어 둔 표면의 Normal' },
            { tex: '0.5', code: 'material.ambient', means: '빛을 등진 곳의 밝기' },
            { tex: '3.4', code: 'material.key', means: '빛 받은 곳의 밝기' },
            { tex: tex`c_{\text{lit}}`, code: 'material.lit', means: '빛 받은 곳에 섞는 주황' },
          ],
          text: ['L을 제곱해 밝은 쪽과 어두운 쪽을 뚜렷이 가릅니다. 비스듬한 면은 화면에서 파티클이 촘촘해져 더하기로 하얗게 타므로, 시선과 이루는 각만큼 덜어 줍니다. 색을 푸른 그늘과 주황 빛으로 나눈 것은 형태를 읽히게 하려는 연출입니다.'],
        },
        {
          title: '가는 선은 왜 깜빡이지 않나',
          formula: [tex`w' = \max(w, \, w_{\text{px}}) , \quad C' = C \, \frac{w}{w'}`],
          symbols: [
            { tex: tex`w_{\text{px}}`, code: 'let pixel', means: '이 거리에서 한 픽셀의 폭' },
            { tex: tex`w'`, code: 'let width', means: '실제로 그리는 폭' },
          ],
          text: ['한 픽셀보다 가는 띠는 표본에 걸렸다 말았다 하며 반짝입니다. 폭을 한 픽셀로 넓히고 넓힌 만큼 어둡게 하면, 화면에 더하는 빛의 양은 같고 깜빡임만 사라집니다.'],
        },
      ],
      resources: [{ ...STATE, use: 'read' }, { ...FACES, use: 'read' }, { label: 'streak quad vertices', use: 'read', holds: '사각형 하나의 꼭짓점' }, MATERIAL, { label: 'frame uniforms', use: 'read', holds: '카메라 위치와 행렬, 화면 크기' }, TARGET],
      code: [
        { source: STREAK, from: 'let pixel = 2.0', to: 'let world = head.xyz', note: 'Vertex Shader: 사각형을 빛줄기로 늘입니다.' },
        { source: STREAK, from: 'let surface = surfacesBuffer', to: 'out.color = mix(tint, shaded', note: 'Vertex Shader: 표면의 Normal로 명암을 줍니다.' },
      ],
    },
    {
      id: 'loose',
      title: 'Freedom',
      text: ['표면에 꼭 붙은 흐름은 정확하지만 딱딱합니다. 붙드는 힘을 풀고 파티클마다 다른 소용돌이를 섞어, 윤곽에서 빛이 흩날리게 합니다.'],
      before: lit,
      after: loose,
      why: [
        {
          title: '붙드는 힘만 어떻게 푸나',
          formula: [tex`\mathbf{v}^{\text{new}} = \mathbf{v} - \mathbf{n} \, (\mathbf{v} \cdot \mathbf{n}) \left( 1 - (1 - f)^2 \right)`],
          symbols: [
            { tex: 'f', code: 'freedom', means: '자유도 0~1' },
            { tex: tex`\mathbf{n}`, code: 'let n', means: '표면의 Normal' },
          ],
          text: ['필드의 벡터를 Normal 쪽과 표면 쪽으로 나눠 Normal 쪽만 줄입니다. 표면을 따라 도는 결은 그대로여서 모양이 남은 채 가장자리만 느슨해집니다. 필드를 다시 굽지 않고 셰이더에서 바꾸므로 값을 돌리면 바로 달라집니다.'],
        },
      ],
      resources: [STEP_READ, FIELD_READ, STATE],
      code: [{ source: STEP, fn: 'loosened', note: 'Compute Shader: Normal 쪽 몫을 줄이고 소용돌이를 더합니다.' }],
    },
    {
      id: 'final',
      title: 'Bloom과 AgX',
      text: ['빛이 많이 쌓인 곳에서 빛이 번지고, 1을 넘는 밝기를 AgX로 화면 범위에 담습니다. 앞 단계의 그림에도 AgX는 들어 있고, 여기서 더한 것은 Bloom입니다.'],
      before: loose,
      after: final,
      buffers: [shot('bunny', '토끼'), shot('face', '얼굴')],
      why: [
        {
          title: '왜 더하기로 쌓고 마지막에 줄이나',
          text: ['Additive Blending은 순서를 가리지 않아 16만 개를 정렬할 필요가 없습니다. 대신 겹친 곳의 값이 1을 훌쩍 넘습니다. rgba16float에 그대로 쌓아 두고, 채널마다 잘라 내는 대신 AgX로 밝기를 눌러 주황이 노랑으로 변하지 않고 흰빛으로 바래게 합니다.'],
        },
      ],
      resources: [
        { label: 'scene color', use: 'read', holds: '표본을 평균한 HDR 화면' },
        { label: 'bloom down *', use: 'both', holds: '절반씩 줄인 화면' },
        { label: 'bloom up *', use: 'both', holds: '키우며 더한 화면' },
        { label: 'post bloom', use: 'both', holds: 'Bloom을 더한 HDR 화면' },
      ],
      code: [{ source: STREAK, fn: 'fs', note: 'Fragment Shader: 가운데와 머리 쪽이 밝은 띠입니다. 결과를 화면에 더합니다.' }],
      related: [JIMENEZ, THREE_AGX],
    },
  ],
  credits: [
    {
      title: 'Utah Teapot',
      url: 'https://graphics.cs.utah.edu/teapot/',
      author: 'University of Utah, Martin Newell, 1975',
      license: { name: '자유롭게 이용, 출처 표기 부탁', url: 'https://graphics.cs.utah.edu/teapot/' },
    },
  ],
};
