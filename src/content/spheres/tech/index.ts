import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { GRIBB_HARTMANN, INSTANCING, IQ_INTERSECTORS, KARIS, MIKKELSEN, PBD, SPATIAL_HASH, SPHERE_BOUNDS, WALTER, X_TOON } from '../../../lib/techPage/references';
import chunkGrid from '../../../lib/culling/chunkGrid.ts?raw';
import frustum from '../../../lib/math/frustum.ts?raw';
import fog from '../../../lib/shading/wgsl/fog.wgsl?raw';
import toon from '../../../lib/shading/wgsl/toon.wgsl?raw';
import pbr from '../../../lib/shading/wgsl/pbr.wgsl?raw';
import types from '../graphics/gpu/fieldTypes.ts?raw';
import scene from '../graphics/gpu/spheresGpuScene.ts?raw';
import grid from '../objects/bodyGrid.ts?raw';
import physics from '../objects/burstPhysics.ts?raw';
import thread from '../objects/burstThread.ts?raw';
import wake from '../objects/wake.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('spheres');
const DIR = 'src/content/spheres';
const CHUNKS = source('src/lib/culling/chunkGrid.ts', chunkGrid);
const FRUSTUM = source('src/lib/math/frustum.ts', frustum);
const FOG = source('src/lib/shading/wgsl/fog.wgsl', fog);
const TOON = source('src/lib/shading/wgsl/toon.wgsl', toon);
const PBR = source('src/lib/shading/wgsl/pbr.wgsl', pbr);
const TYPES = source(`${DIR}/graphics/gpu/fieldTypes.ts`, types);
const SCENE = source(`${DIR}/graphics/gpu/spheresGpuScene.ts`, scene);
const GRID = source(`${DIR}/objects/bodyGrid.ts`, grid);
const PHYSICS = source(`${DIR}/objects/burstPhysics.ts`, physics);
const THREAD = source(`${DIR}/objects/burstThread.ts`, thread);
const WAKE = source(`${DIR}/objects/wake.ts`, wake);
const tex = String.raw;

const impostors = shot('impostors', '구가 된 사각형');
const normal = shot('normal', '도형까지');
const base = shot('base', 'Base Color');
const lit = shot('lit', '조명까지');
const final = shot('final', '완성 화면');

const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라, 해, 둘레 빛, 안개의 거리' } as const;
const SPHERES = { label: 'spheres instances', use: 'read', holds: '구마다 24바이트. 가운데와 반지름, 색, 재질 번호' } as const;
const SHAPES = { label: 'cube instances', use: 'read', holds: '정육면체마다 40바이트. 자리와 크기, 자세, 색, 재질 번호. 다른 모양도 같은 꼴' } as const;
const MATERIAL = { label: 'material spheres', use: 'read', holds: 'Toon 단계, 시각, 포인터가 만든 물살' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: '화면 색. 표본 네 개' } as const;
const DEPTH = { label: 'scene depth', use: 'both', holds: '화면의 Depth. 표본 네 개' } as const;

export const spheresTech: TechPage = {
  content: 'spheres',
  title: '떠도는 조각들',
  intro: [
    '한 변 1,400의 공간에 구와 도형 30만 개가 떠 있습니다. 그 사이를 날아다니고, 포인터로 휘젓고, 클릭해 터뜨립니다.',
    '이 수를 다루는 길은 하나입니다. 보이지 않는 것은 보내지 않고, 보이는 것은 되도록 적은 정점으로 그립니다. 단계 그림의 카메라에서는 30만 개 가운데 약 3,300개만 그립니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '들판을 뿌리고 칸으로 묶는다',
      where: 'CPU',
      when: '한 번',
      text: ['30만 개의 자리와 크기와 재질을 난수로 정합니다. 그 다음 한 변 64의 격자 칸으로 나눠, 같은 칸의 개체가 배열에서 이어지게 다시 늘어놓습니다. 칸 하나가 통째로 보이면 그 구간을 한 번에 복사할 수 있습니다.'],
      code: [{ source: CHUNKS, from: 'for (let c = 0; c < total; c++) histogram[c + 1] += histogram[c];', to: 'this.spheres.set(spheres.subarray(', note: 'Counting Sort로 칸 순서에 맞춰 늘어놓습니다 (TypeScript).' }],
    },
    {
      title: '보이는 개체만 모아 올린다',
      where: 'CPU → GPU',
      when: '카메라나 개체가 움직일 때',
      text: ['Instance Buffer는 넉넉히 잡아 두고, 보이는 개체를 앞에서부터 채워 그만큼만 올립니다. 카메라가 멈춰 있고 터진 것도 없으면 아무것도 보내지 않습니다. 구는 구간째 복사하고, 도형은 여섯 모양의 버퍼로 나눠 담습니다.'],
      fills: ['spheres instances', 'cube instances', 'torus instances', 'cone instances', 'cylinder instances', 'octahedron instances', 'torusKnot instances'],
      code: [{ source: SCENE, from: 'const start = ranges.starts[r] * SPHERE_STRIDE;', to: 'offset += end - start;', note: '보이는 구간을 버퍼 앞쪽에 잇습니다 (TypeScript).' }],
    },
    {
      title: '물살을 토막으로 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['포인터가 지나간 길을 토막 16개로 나눠 Uniform Buffer에 담습니다. 개체마다 무엇을 할지는 보내지 않습니다. 각 개체가 얼마나 밀리는지는 Vertex Shader가 토막을 보고 구합니다.'],
      fills: ['material spheres', 'material shapes', 'frame uniforms'],
      code: [{ source: WAKE, from: 'const x = ages[i] / life;', to: 'segments[i * WAKE_STRIDE + 3] = up', note: '토막의 세기가 차올랐다 잦아듭니다 (TypeScript).' }],
    },
    {
      title: '충돌은 Worker가 푼다',
      where: 'Worker',
      when: '터진 동안',
      text: ['터진 개체의 충돌은 Worker에서 풉니다. 수만 개가 뒤엉켜 계산이 한 프레임을 넘겨도 화면과 조작은 끊기지 않습니다. 답이 오면 바뀐 개체의 자리만 받아 다음 프레임의 Instance Buffer에 넣습니다.'],
      code: [{ source: THREAD, from: 'for (let n = 0; n < reply.ids.length; n++) {', to: 'for (let k = 0; k < 4; k++) out[', note: '답에서 바뀐 자리만 옮깁니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'culling',
      title: 'Frustum Culling',
      text: ['들판을 밖에서 내려다본 그림입니다. 오른쪽은 시작 자리의 카메라가 볼 수 있는 것만 남긴 모습입니다. 시야의 모양대로 쐐기가 남습니다.'],
      before: shot('everything', '30만 개 모두'),
      after: shot('culled', '카메라에 보이는 것만'),
      why: [
        {
          title: '시야의 여섯 면을 어떻게 얻나',
          formula: [tex`-w \le x`, tex`(\mathbf{r}_4 + \mathbf{r}_1) \cdot \mathbf{p} \ge 0`],
          symbols: [
            { tex: tex`\mathbf{r}_4`, code: 'w * m[3]', means: 'View Projection 행렬의 넷째 행' },
            { tex: tex`\mathbf{r}_1`, code: 'm[row]', means: '첫째 행. 위아래는 둘째 행, 앞뒤는 셋째 행을 쓴다' },
          ],
          text: ['화면 안의 점은 Clip Space에서 x가 -w와 w 사이에 있습니다. x와 w는 행렬의 행과 점의 내적이므로, 부등식을 옮겨 적으면 그대로 평면의 식이 됩니다. 카메라의 각도를 따로 계산하지 않고 행을 더하고 빼는 것만으로 여섯 면이 나옵니다.'],
        },
        {
          title: '30만 개를 어떻게 다 재나',
          text: ['다 재지 않습니다. 칸을 감싼 상자를 먼저 재서 통째로 안이면 그 칸을 모두 넣고, 통째로 밖이면 건너뜁니다. 경계에 걸친 칸의 개체만 하나씩 잽니다. 상자를 잴 때도 꼭짓점 여덟 개를 다 보지 않고, 면의 안쪽으로 가장 먼 꼭짓점 하나가 밖이면 상자 전체가 밖이라고 판단합니다.'],
        },
      ],
      resources: [{ ...SPHERES, use: 'read', holds: '걸러 낸 뒤 남은 구' }, { ...SHAPES, holds: '걸러 낸 뒤 남은 정육면체' }],
      code: [
        { source: FRUSTUM, from: 'const nx = w * m[3] + sign * m[row];', to: 'const d = w * m[15]', note: '행렬에서 평면을 뽑습니다 (TypeScript).' },
        { source: CHUNKS, from: 'const result = frustum.containsBox(', to: 'if (frustum.intersectsSphere(', note: '칸을 먼저 보고, 걸친 칸만 하나씩 봅니다 (TypeScript).' },
      ],
      used: [GRIBB_HARTMANN],
    },
    {
      id: 'impostor',
      title: 'Sphere Impostor',
      text: ['구를 삼각형으로 만들지 않습니다. 카메라를 보는 사각형 하나를 놓고, 픽셀마다 Ray와 구가 만나는 자리를 계산합니다. 왼쪽 그림에서 구 둘레의 어두운 네모가 그 사각형입니다.'],
      before: shot('quads', '사각형'),
      after: impostors,
      why: [
        {
          title: '정점 여섯 개로 매끈한 구가 되는 까닭',
          formula: [tex`|\mathbf{o} + t \, \mathbf{d}|^2 = r^2`, tex`t = -b - \sqrt{b^2 - c}`],
          symbols: [
            { tex: tex`\mathbf{o}`, code: 'let oc', means: '구의 가운데에서 카메라까지' },
            { tex: tex`\mathbf{d}`, code: 'let dir', means: '픽셀을 지나는 Ray의 방향' },
            { tex: 'b', code: 'let b = dot(oc, dir)', means: '일차항의 반' },
            { tex: 'c', code: 'let c = dot(oc, oc)', means: '상수항' },
            { tex: 't', code: 'let t', means: '구까지의 거리' },
          ],
          text: [
            '구의 식에 Ray를 넣으면 이차방정식입니다. 근호 안이 음수면 Ray가 구를 비껴간 것이라 그 픽셀을 버리고, 아니면 가까운 근이 보이는 자리입니다. 아무리 다가가도 윤곽이 각지지 않습니다.',
            '사각형의 Depth는 평평하므로 만난 자리의 Depth를 직접 씁니다. 그래서 구끼리 겹쳐도 맞닿은 선이 바르게 나옵니다. 대신 Fragment Shader를 돌기 전에 가려진 픽셀을 거르는 Early Depth Test는 쓰지 못합니다.',
          ],
        },
        {
          title: '사각형은 얼마나 커야 하나',
          formula: [tex`s = \frac{r \, d}{\sqrt{d^2 - r^2}}`],
          symbols: [
            { tex: 's', code: 'let size', means: '사각형 한 변의 반' },
            { tex: 'd', code: 'let dist', means: '카메라에서 구의 가운데까지' },
          ],
          text: ['원근에서는 가까운 구일수록 반지름보다 크게 보입니다. 카메라에서 구에 그은 접선이 가운데 평면과 만나는 자리까지 키우면 윤곽이 잘리지 않고 빈자리도 적습니다.'],
        },
      ],
      resources: [{ label: 'spheres quad vertices', use: 'read', holds: '사각형 하나. 정점 여섯 개' }, SPHERES, FRAME, DEPTH],
      code: [
        { source: TYPES, from: 'let toCamera = frame.cameraPosition - center;', to: 'let world = center + (right * v.position.x', note: 'Vertex Shader: 사각형이 카메라를 보게 세웁니다.' },
        { source: TYPES, from: 'let dir = normalize(input.world - cameraPos);', to: 'let n = (hit - input.sphere.xyz)', note: 'Fragment Shader: Ray와 구가 만나는 자리를 구합니다.' },
      ],
      related: [IQ_INTERSECTORS, SPHERE_BOUNDS],
    },
    {
      id: 'instancing',
      title: 'Instanced Drawing',
      text: ['정육면체, 토러스, 원뿔, 원기둥, 팔면체, 토러스 매듭을 더합니다. 모양마다 Draw 한 번, 구까지 모두 일곱 번으로 화면이 끝납니다.'],
      before: impostors,
      after: normal,
      why: [
        {
          title: '수천 개가 저마다 어떻게 도나',
          formula: [tex`\mathbf{v}' = \mathbf{v} + 2 \, \mathbf{q} \times (\mathbf{q} \times \mathbf{v} + w \, \mathbf{v}) , \quad \theta = t \, (2s - 1) \, \omega`],
          symbols: [
            { tex: tex`\mathbf{q}, w`, code: 'q.xyz', means: '처음 자세를 담은 Quaternion' },
            { tex: tex`\theta`, code: 'let angle', means: '지금까지 돈 각' },
            { tex: 's', code: 'let spin', means: '개체마다 다른 빠르기' },
            { tex: tex`\omega`, code: 'material.spinMax', means: '가장 빠른 각속도' },
          ],
          text: ['돈 각은 시각에 빠르기를 곱한 값이라 매 프레임 자세를 보낼 까닭이 없습니다. 시각 하나만 바뀌고 나머지는 Vertex Shader가 구합니다. 행렬 대신 Quaternion을 써서 자세가 수 넷으로 끝나고, 재질 번호와 빠르기는 수 하나에 겹쳐 담아 개체 하나가 40바이트입니다.'],
        },
      ],
      resources: [SHAPES, { label: 'spheres torusKnot vertices', use: 'read', holds: '토러스 매듭 한 벌의 정점' }, { label: 'material shapes', use: 'read', holds: '시각과 가장 빠른 각속도' }, FRAME],
      code: [
        { source: TYPES, fn: 'rotateByQuat', note: 'Vertex Shader: Quaternion으로 돌립니다.' },
        { source: TYPES, from: 'let packed = u32(tag.y + 0.5);', to: 'let world = offset.xyz + fieldWake', note: 'Vertex Shader: 제 축으로 돈 뒤 처음 자세로 놓습니다.' },
      ],
      related: [INSTANCING],
    },
    {
      id: 'materials',
      title: 'Material Table',
      text: ['개체마다 Toon, 플라스틱, 금속, 크롬, 금, 나무, 돌, 흙 가운데 하나를 입힙니다. 재질이 아홉이어도 Shader는 하나라 Draw가 늘지 않습니다.'],
      before: normal,
      after: base,
      why: [
        {
          title: '재질을 바꾸지 않고 어떻게 다르게 칠하나',
          formula: [tex`C = \text{mix}(B_i, \, C_{cluster}, \, k_i) \, P_i(\mathbf{x})`],
          symbols: [
            { tex: 'B_i', code: 'bases[row]', means: '재질표에 적힌 본래 색' },
            { tex: 'k_i', code: 'params.w', means: '무리의 색을 섞는 몫' },
            { tex: 'P_i', code: 'pattern.tone', means: '나뭇결이나 돌 줄눈 같은 무늬' },
          ],
          text: ['Shader 안에 재질표를 상수 배열로 두고 개체의 번호로 한 줄을 읽습니다. 플라스틱은 무리의 색을 그대로 입고, 금과 나무는 제 색을 지키며 조금만 물듭니다. 무늬의 좌표를 개체의 자리만큼 옮겨 두어, 같은 나무 구라도 나뭇결이 다릅니다.'],
        },
      ],
      resources: [SPHERES, SHAPES, MATERIAL],
      code: [{ source: TYPES, from: 'let params = rows[row];', to: 'let base = mix(bases[row]', note: 'Fragment Shader: 번호로 재질을 읽습니다.' }],
    },
    {
      id: 'lighting',
      title: 'Toon Shading과 PBR',
      text: ['Toon 개체는 밝기를 세 단계로 끊고, 나머지는 PBR로 계산합니다. 만화 같은 것과 실제 같은 것이 한 화면에 섞입니다.'],
      before: base,
      after: lit,
      why: [
        {
          title: '두 가지 음영은 무엇이 다른가',
          formula: [tex`L_{toon} = C \left( L_a + L \, q(\mathbf{n} \cdot \mathbf{l}) \right) , \quad q \in \left[ 0.3, \, 0.62, \, 1 \right]`],
          symbols: [
            { tex: tex`\mathbf{n} \cdot \mathbf{l}`, code: 'let ndl', means: '면이 빛을 마주한 정도' },
            { tex: 'q', code: 'let shade', means: '세 단계로 끊은 밝기' },
            { tex: 'L_a', code: 'let ambient', means: '하늘과 땅의 둘레 빛' },
          ],
          text: [
            '실제 빛은 면이 기울수록 서서히 어두워집니다. Toon은 그 값을 문턱 둘로 끊어 손으로 칠한 듯한 면을 만들고, 가장자리에 밝은 띠를 둘러 윤곽을 세웁니다.',
            '나머지는 Roughness와 Metallic으로 Highlight의 크기와 색을 정합니다. 금속은 둘레를 비춰야 금속답지만 여기에는 비출 풍경이 없어, 하늘빛과 땅빛이 나뉘는 선이 반사를 대신합니다. 크롬 구의 가로 경계가 그것입니다.',
          ],
        },
      ],
      resources: [FRAME, MATERIAL, COLOR],
      code: [
        { source: TYPES, from: 'let isToon = params.z < -1.5;', to: 'return direct + ambient;', note: 'Fragment Shader: 재질에 따라 음영을 고릅니다.' },
        { source: TOON, fn: 'toonShade', note: 'Fragment Shader: 밝기를 세 단계로 끊습니다.' },
        { source: PBR, fn: 'pbrDirect', note: 'Fragment Shader: PBR의 직사광입니다.' },
      ],
      related: [X_TOON, KARIS, WALTER, MIKKELSEN],
    },
    {
      id: 'fog',
      title: 'Distance Fog',
      text: ['먼 개체가 배경색으로 스며듭니다. 앞의 무리가 또렷이 떠오르고, 시야의 끝에서 개체가 갑자기 나타나는 것도 가려집니다.'],
      before: lit,
      after: final,
      why: [
        {
          title: '안개의 끝은 무엇이 정하나',
          formula: [tex`f = \text{smoothstep}(60, \, 420, \, d) , \quad C' = \text{mix}(C, \, C_{bg}, \, f)`],
          symbols: [
            { tex: 'd', code: 'dist', means: '카메라에서 개체까지' },
            { tex: '60, 420', code: 'range.x, range.y', means: '안개가 시작되는 거리와 다 덮는 거리' },
          ],
          text: ['Culling은 450보다 먼 것을 모두 버립니다. 안개가 420에서 이미 배경색이 되므로 그 경계는 보이지 않습니다. 안개는 분위기이면서 그릴 양을 줄여 주는 장치입니다. 색은 Tone Mapping을 마친 화면 값에서 섞어, 완전히 덮인 개체가 배경과 정확히 같은 색이 됩니다.'],
        },
      ],
      resources: [FRAME, COLOR],
      code: [
        { source: FOG, fn: 'distanceFog', note: 'Fragment Shader: 거리로 안개의 짙기를 구합니다.' },
        { source: TYPES, fn: 'fieldFinish', note: 'Fragment Shader: Tone Mapping 뒤에 배경색과 섞습니다.' },
      ],
    },
    {
      id: 'wake',
      title: 'Vertex Displacement: 물살',
      text: ['포인터로 화면을 쓸면 개체가 그쪽으로 딸려 갔다 돌아옵니다. 오른쪽 그림은 왼쪽에서 오른쪽으로 쓴 직후입니다. 무리의 가운데가 오른쪽으로 밀렸습니다.'],
      before: final,
      after: shot('wake', '포인터로 쓴 뒤'),
      why: [
        {
          title: '밀리는 모양은 어디서 나오나',
          formula: [tex`\Delta = \mathbf{s} \, (1 - q^2)^2 \, (1 - 1.5 \, q^2) \, a \, k \, d`],
          symbols: [
            { tex: tex`\mathbf{s}`, code: 'let sweep', means: '포인터가 지나간 방향과 길이' },
            { tex: 'q', code: 'let q', means: '지나간 길에서 벗어난 정도. 1이면 물살의 가장자리' },
            { tex: 'a', code: 'head.w', means: '토막의 세기. 2초에 걸쳐 잦아든다' },
            { tex: 'd', code: 'let away', means: '눈에서 개체까지의 거리' },
          ],
          text: [
            '길 위에서는 포인터와 같은 쪽으로 크게 밀리고, 가장자리로 갈수록 약해집니다. 셋째 항이 바깥쪽에서 음수가 되어 살짝 거꾸로 흐릅니다. 물을 손으로 저으면 곁의 물이 되돌아 채우는 모습입니다.',
            '거리를 곱하는 까닭은 화면 때문입니다. 멀리 있는 것도 화면에서 같은 폭만큼 움직여야 손끝을 따라오는 느낌이 납니다. 개체마다 속도를 기억하지 않고 토막만 보고 자리를 구하므로, 토막이 사라지면 모두 저절로 제자리에 돌아옵니다.',
          ],
        },
      ],
      resources: [MATERIAL, SPHERES, SHAPES],
      code: [{ source: TYPES, fn: 'fieldWake', note: 'Vertex Shader: 개체의 가운데를 옮깁니다.' }],
    },
    {
      id: 'burst',
      title: 'Collision: 폭발',
      text: ['클릭한 자리에서 3,000개가 터져 나옵니다. 서로, 그리고 들판에 있던 것들과 부딪혀 밀려나다 멈추고 그대로 남습니다.'],
      before: final,
      after: shot('burst', '터지는 순간'),
      why: [
        {
          title: '부딪힌 둘은 어떻게 튀나',
          formula: [tex`j = \frac{(1 + e) \, v_n}{1/m_1 + 1/m_2} , \quad v_1' = v_1 - \frac{j}{m_1} \, \mathbf{n}`],
          symbols: [
            { tex: 'v_n', code: 'closing', means: '서로 다가가는 빠르기' },
            { tex: 'e', code: 'bounce', means: '되튀는 몫 0.35' },
            { tex: '1/m_1', code: 'inverseMass[i]', means: '무게의 역수. 무게는 반지름의 세제곱' },
            { tex: 'j', code: 'const push', means: 'Impulse' },
          ],
          text: ['두 물체의 운동량을 지키면서 다가가던 빠르기를 e만큼 되돌리는 충격량입니다. 무게의 역수를 쓰면 들판의 개체는 0으로 두어 꿈쩍하지 않는 벽이 됩니다. 이미 겹친 것은 속도를 건드리지 않고 자리만 밀어냅니다. 속도에 넣으면 빽빽한 가운데가 튀어 오릅니다.'],
        },
        {
          title: '30만 개 사이에서 부딪힌 짝을 어떻게 찾나',
          formula: [tex`h = (x \, p_1) \text{ xor } (y \, p_2) \text{ xor } (z \, p_3)`],
          symbols: [{ tex: 'p_1, p_2, p_3', code: '73856093', means: '서로 다른 큰 소수' }],
          text: ['공간을 칸으로 나누고 같은 칸과 옆 칸만 봅니다. 칸이 너무 많아 모두 배열로 둘 수 없으므로 칸 번호를 해시로 접어 작은 표에 넣습니다. 소수를 곱해 섞으면 이웃한 칸이 표의 흩어진 자리에 놓여 한곳에 몰리지 않습니다. 크기 차이가 커서 칸의 크기도 네 층으로 나눴습니다.'],
        },
      ],
      resources: [{ ...SPHERES, holds: '들판의 구 뒤에 터진 구를 이어 붙인다' }, { ...SHAPES, holds: '들판의 도형 뒤에 터진 도형을 이어 붙인다' }],
      code: [
        { source: PHYSICS, from: 'if (closing <= 0) continue;', to: 'velocity[vi + 2] -= nz * wi;', note: '다가가는 짝을 무게대로 튕깁니다 (TypeScript).' },
        { source: GRID, from: 'const h = Math.imul(x, 73856093)', to: 'return h ^ (h >>> 15);', note: '칸 번호를 해시로 접습니다 (TypeScript).' },
      ],
      used: [SPATIAL_HASH],
      related: [PBD],
    },
  ],
  credits: [],
};
