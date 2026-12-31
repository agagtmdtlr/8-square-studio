import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { FIX_TIMESTEP, IQ_INTERSECTORS, JIMENEZ, KARIS, LEARN_SSAO, ORDERED_DITHERING, PBD, PCF, RAY_MARCHING, SCHULER, SHADOW_MASK, TETHERS, THREE_AGX, YIQ } from '../../../lib/techPage/references';
import cloth from '../../../lib/cloth/cloth.ts?raw';
import assembly from '../../../lib/render/shaderAssembly.ts?raw';
import shafts from '../../../lib/shading/post/gpu/lightShafts.ts?raw';
import retro from '../../../lib/shading/post/gpu/retro.wgsl?raw';
import titleCard from '../../../lib/shading/post/gpu/titleCard.ts?raw';
import color from '../../../lib/shading/wgsl/color.wgsl?raw';
import pbr from '../../../lib/shading/wgsl/pbr.wgsl?raw';
import pbrMaterial from '../../../lib/shading/wgsl/pbrMaterial.wgsl?raw';
import maskFeature from '../handheld/graphics/gpu/windowMaskFeature.ts?raw';
import screens from '../handheld/graphics/gpu/homeScreens.ts?raw';
import scene from '../handheld/graphics/gpu/homeGpuScene.ts?raw';
import curtain from '../handheld/look/curtain.ts?raw';
import dusk from '../handheld/look/duskEnvironment.ts?raw';
import windowMask from '../handheld/look/windowMask.ts?raw';
import paintWorker from '../handheld/paintWorker.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('home');
const HOME = 'src/content/home/handheld';
const CLOTH = source('src/lib/cloth/cloth.ts', cloth);
const ASSEMBLY = source('src/lib/render/shaderAssembly.ts', assembly);
const SHAFTS = source('src/lib/shading/post/gpu/lightShafts.ts', shafts);
const RETRO = source('src/lib/shading/post/gpu/retro.wgsl', retro);
const TITLE = source('src/lib/shading/post/gpu/titleCard.ts', titleCard);
const COLOR_WGSL = source('src/lib/shading/wgsl/color.wgsl', color);
const PBR = source('src/lib/shading/wgsl/pbr.wgsl', pbr);
const PBR_MATERIAL = source('src/lib/shading/wgsl/pbrMaterial.wgsl', pbrMaterial);
const MASK_FEATURE = source(`${HOME}/graphics/gpu/windowMaskFeature.ts`, maskFeature);
const SCREENS = source(`${HOME}/graphics/gpu/homeScreens.ts`, screens);
const SCENE = source(`${HOME}/graphics/gpu/homeGpuScene.ts`, scene);
const CURTAIN = source(`${HOME}/look/curtain.ts`, curtain);
const DUSK = source(`${HOME}/look/duskEnvironment.ts`, dusk);
const MASK = source(`${HOME}/look/windowMask.ts`, windowMask);
const WORKER = source(`${HOME}/paintWorker.ts`, paintWorker);
const tex = String.raw;

const lit = shot('lit', '모니터 빛까지');
const shaftsShot = shot('shafts', '빛줄기까지');
const title = shot('title', '로봇이 앞에서 가림');
const final = shot('final', '완성 화면');

const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라, 해, 판 광원 셋, 톤 매핑 값' } as const;
const MATERIALS = { label: 'material home', use: 'read', holds: '소품마다 색, Roughness, 해진 정도, 가림 그림의 행렬' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: 'HDR 색. 표본 네 개' } as const;

export const homeTech: TechPage = {
  content: 'home',
  title: '해 질 녘의 방',
  intro: [
    '해가 지는 방의 책상입니다. 빛은 셋입니다. 창으로 드는 노을, 모니터 두 대의 화면, 천장 등이 어두운 방을 나눠 밝힙니다.',
    '물건은 많지만 거의 움직이지 않습니다. 그래서 그림자와 창빛은 무언가 움직였을 때만 다시 그리고, 멈춘 소품은 한데 묶어 한 번에 그립니다.',
    '방 씬은 4:3 화면으로 봅니다. 아래 그림은 같은 장면을 화면 폭에 맞춰 넓게 찍었습니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '그림을 Worker에서 그린다',
      where: 'Worker → GPU',
      when: '한 번',
      text: [
        '해진 자국, 뜨개 무늬, 천의 결 같은 그림은 대부분 파일이 아니라 코드로 그립니다. 시간이 걸리는 것은 Worker 셋이 나눠 그리고, 한 번 그린 것은 브라우저에 저장해 다음 방문 때 바로 읽습니다.',
        '그린 픽셀은 복사하지 않고 소유권만 넘깁니다. 올릴 때 반씩 줄인 Mipmap도 함께 채웁니다.',
      ],
      fills: ['home wear', 'knit-argyle', 'knit-rib', 'curtainWeave'],
      code: [
        { source: WORKER, from: 'const pixels = runPaintJob(job)', to: 'self.postMessage(pixels', note: '그린 픽셀의 소유권을 넘깁니다 (TypeScript).' },
        { source: SCENE, from: 'const half = width >> 1;', to: 'next[(y * half + x) * 4 + c] =', note: '네 픽셀을 평균해 다음 단을 만듭니다 (TypeScript).' },
      ],
    },
    {
      title: '멈춘 소품을 한데 묶는다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['재질이 같고 움직이지 않는 소품은 정점을 월드 좌표로 옮겨 Vertex Buffer 하나로 합칩니다. 물건마다 하던 Draw가 묶음마다 한 번으로 줄어듭니다. 대신 정점이 두 벌이 되어 메모리를 더 씁니다.'],
      fills: ['batch home vertices', 'batch home indices', 'merged vertices'],
      code: [{ source: SCENE, from: 'render.addScene(this.scene, { batch: true });', to: 'render.addScene(this.scene, { batch: true });', note: '장면을 묶음 그리기로 넘깁니다 (TypeScript).' }],
    },
    {
      title: '커튼의 정점을 다시 올린다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['천은 약 6cm 간격의 성긴 격자로 움직임을 풀고, 그 결과를 주름진 고운 격자에 나눠 줍니다. 그렇게 옮긴 Position과 Normal을 프레임마다 올립니다.'],
      fills: ['geometry vertices'],
      code: [{ source: CURTAIN, from: 'positions[k * 3] = x;', to: 'positions[k * 3 + 2] = restZ[k] + dz;', note: '고운 격자의 자리를 채웁니다 (TypeScript).' }],
    },
    {
      title: '커튼과 잎의 그늘을 삼각형으로 보낸다',
      where: 'CPU → GPU',
      when: '움직였을 때',
      text: ['커튼과 나뭇잎의 점을 해 쪽으로 거슬러 창 면에 옮긴 2D 삼각형입니다. 초당 12번까지만 다시 셉니다.'],
      fills: ['window mask positions', 'window mask shades'],
      code: [{ source: MASK, from: 'const s = (WINDOW.wallX - point.x) / sun.x;', to: 'return [point.y + s * sun.y, point.z + s * sun.z];', note: '점 하나를 창 면으로 옮깁니다 (TypeScript).' }],
    },
    {
      title: '모니터 화면을 올린다',
      where: 'CPU → GPU',
      when: '화면이 바뀔 때',
      text: ['왼쪽 모니터의 밤비 내리는 창은 160×120 캔버스에 그린 픽셀 그림입니다. 장이 바뀔 때마다 올리고, 화면의 평균색을 재서 방을 비추는 빛의 색으로 씁니다.'],
      fills: ['crt pixels', 'crt screen', 'frame uniforms'],
      code: [{ source: SCENE, from: 'const average = this.screens.get(monitor.id)?.average ?? SCREEN_IDLE;', to: 'out.push({ position, normal, color: [average[0] * k', note: '화면의 평균색이 빛의 색이 됩니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'surface',
      title: '낡은 물건의 재질',
      text: ['빛을 받기 전의 Base Color와 Normal입니다. 오래 쓴 물건처럼 보이는 까닭은 색보다 Roughness에 있습니다. 손이 닿은 자리와 모서리만 매끈해서, 빛이 비스듬히 스칠 때 얼룩이 드러납니다.'],
      before: shot('normal', 'Normal'),
      after: shot('base', 'Base Color'),
      buffers: [shot('roughness', 'Roughness')],
      why: [
        {
          title: 'Tangent 없이 천의 결을 새기는 법',
          formula: [tex`\mathbf{T} = \frac{\partial u}{\partial x} \mathbf{a} + \frac{\partial u}{\partial y} \mathbf{b} , \quad \mathbf{B} = \frac{\partial v}{\partial x} \mathbf{a} + \frac{\partial v}{\partial y} \mathbf{b}`],
          symbols: [
            { tex: tex`\mathbf{a}`, code: 'q1perp', means: '화면 세로로 옮긴 자리와 Normal의 외적' },
            { tex: tex`\mathbf{b}`, code: 'q0perp', means: 'Normal과 화면 가로로 옮긴 자리의 외적' },
            { tex: 'u, v', code: 'st0', means: '그림 좌표. 화면 미분으로 기울기를 잰다' },
          ],
          text: [
            'Normal Map은 그림의 가로와 세로가 표면에서 어느 쪽인지 알아야 읽을 수 있습니다. 이웃한 픽셀끼리 자리와 그림 좌표가 얼마나 다른지 견주면 그 방향이 나옵니다. 정점에 Tangent를 담지 않아도 됩니다.',
            '커튼은 프레임마다 모양이 바뀝니다. 이 방법이면 Tangent를 다시 계산해 올릴 일이 없습니다.',
          ],
        },
      ],
      resources: [
        { label: 'batch home vertices', use: 'read', holds: '합친 소품의 Position, Normal, UV, 색' },
        MATERIALS,
        { label: 'home wear', use: 'read', holds: '모든 소품이 함께 쓰는 해진 자국. 채널마다 다른 흠집' },
        { label: 'curtainWeave', use: 'read', holds: '천의 결. 바탕색과 같은 높이에서 만든 Normal Map' },
      ],
      code: [
        { source: PBR_MATERIAL, fn: 'perturbNormal', note: 'Fragment Shader: 화면 미분으로 Tangent를 만듭니다.' },
        { source: PBR_MATERIAL, from: 'var wearSample: vec4f;', to: 'roughness = wearRoughness(', note: 'Fragment Shader: 해진 자국으로 Roughness를 바꿉니다.' },
      ],
      used: [SCHULER],
    },
    {
      id: 'room',
      title: '식으로 구운 Environment Map',
      text: ['해와 모니터를 끄고 방 안에 고루 퍼진 빛만 남겼습니다. 어두워서 노출을 네 배쯤 올려 보여 줍니다. 위아래로만 나눈 빛에서는 물건이 밋밋한데, 방을 담은 Environment Map에서는 창이 있는 쪽이 밝고 모서리에 창빛이 맺힙니다.'],
      before: shot('flat', '위아래 두 색의 빛'),
      after: shot('room', '방을 담은 빛'),
      why: [
        {
          title: '방을 그리지 않고 방을 담는 법',
          formula: [tex`t = \min_{i} \frac{B_i - o_i}{d_i} , \quad L(\mathbf{d}) = \text{color}(t \, \mathbf{d})`],
          symbols: [
            { tex: tex`\mathbf{d}`, code: 'd.x', means: '큐브의 한 픽셀이 보는 방향' },
            { tex: 'B_i', code: 'ROOM_MAX', means: '벽, 바닥, 천장의 자리. 방향의 부호에 맞는 쪽을 고른다' },
            { tex: 't', code: 'let tx', means: '벽까지의 거리. 셋 가운데 가장 짧은 것' },
          ],
          text: [
            '둘레의 빛을 담으려면 보통 장면을 여섯 번 그립니다. 이 방은 상자 하나에 창과 햇빛 자국만 있으면 충분하므로, 방향마다 어느 벽에 닿는지 식으로 풉니다. 여섯 면을 한 번만 굽고 다시 그리지 않습니다.',
            '거친 표면은 넓은 방향의 빛을 섞어 비춥니다. 미리 줄여 둔 Mipmap의 흐린 단을 Roughness에 맞춰 읽으면 같은 효과가 납니다. 정확한 적분은 아니지만 어두운 방에서는 차이가 드러나지 않습니다.',
          ],
        },
      ],
      resources: [
        { label: 'home room environment sky', use: 'read', holds: '창에 비칠 노을 하늘 그림' },
        { label: 'dusk room', use: 'both', holds: '방의 빛을 담은 Cube Map. 면 여섯, Mipmap 아홉 단' },
        MATERIALS,
      ],
      code: [
        { source: DUSK, from: 'let tx = select(ROOM_MIN.x / d.x', to: 'if (abs(d.z) > 1e-8 && tz < t)', note: 'Fragment Shader: 방향이 닿는 벽의 색을 고릅니다.' },
        { source: PBR_MATERIAL, from: 'let rough = clamp(roughness, 0.04, 1.0);', to: 'diffuseLight = textureSampleLevel(envTexture', note: 'Fragment Shader: Roughness에 맞는 단을 읽습니다.' },
      ],
      related: [IQ_INTERSECTORS, KARIS],
    },
    {
      id: 'sun',
      title: '창빛 가림 그림',
      text: ['노을이 창틀과 커튼, 나뭇잎 사이로 들어옵니다. 방 안의 물건이 지우는 그림자는 Shadow Map이 맡고, 창에서 가려지는 몫은 따로 그린 1024×1024 그림이 맡습니다. 둘을 곱하면 벽에 닿는 빛이 됩니다.'],
      before: shot('mask-view', '창이 가린 몫'),
      after: shot('sun', '노을까지'),
      buffers: [shot('shadow-view', '물건이 지운 그림자')],
      why: [
        {
          title: '해 쪽으로 거슬러 창 면을 읽는다',
          formula: [tex`s = \frac{x_w - p_x}{l_x} , \quad (y, z) = (p_y + s \, l_y, \, p_z + s \, l_z)`],
          symbols: [
            { tex: tex`x_w`, code: 'WINDOW.wallX', means: '창이 있는 벽의 자리' },
            { tex: 'p', code: 'point', means: '빛을 받는 점, 또는 커튼과 잎의 점' },
            { tex: 'l', code: 'sun', means: '해가 있는 쪽' },
          ],
          text: [
            '해는 멀어서 빛이 모두 나란합니다. 어느 점에서든 해 쪽으로 곧게 가면 창 면의 한 자리에 닿으므로, 창 면의 그림 한 장이면 온 방의 빛을 알 수 있습니다. 받는 쪽에서는 행렬 하나를 곱해 읽습니다.',
            'Shadow Map은 막히거나 뚫린 것만 압니다. 이 그림은 회색을 담을 수 있어, 커튼을 지난 옅은 빛과 겹친 잎의 그늘까지 나타냅니다. 넉넉히 흐려서 해의 크기 때문에 번지는 가장자리도 함께 얻습니다.',
          ],
        },
        {
          title: '가로 한 번, 세로 한 번',
          formula: [tex`G(x, y) = g(x) \, g(y)`],
          text: ['Gaussian은 가로와 세로로 나뉩니다. 한 번에 흐리면 읽는 횟수가 폭의 제곱이지만, 둘로 나누면 폭의 두 배로 줄어듭니다. 결과는 같습니다. 커튼과 잎이 움직였을 때만 다시 그립니다.'],
        },
      ],
      resources: [
        { label: 'window mask positions', use: 'read', holds: '커튼, 잎, 창짝의 삼각형' },
        { label: 'window mask layer', use: 'both', holds: '곱해서 겹친 그늘' },
        { label: 'window mask blur', use: 'both', holds: '가로로 흐린 그늘' },
        { label: 'window hole', use: 'read', holds: '창틀과 고정된 창짝. 한 번만 올린다' },
        { label: 'window mask', use: 'both', holds: '다 흐린 창빛. 재질과 빛줄기가 읽는다' },
        { label: 'sun shadow map', use: 'both', holds: '해에서 본 방 안 물건의 Depth' },
      ],
      code: [
        { source: MASK, from: 'export function toWindowPlane(', to: 'return [point.y + s * sun.y', note: '점을 해 쪽으로 거슬러 옮깁니다 (TypeScript).' },
        { source: MASK_FEATURE, from: 'var sum = textureSampleLevel(source', to: "${withHole ? 'sum *=", note: 'Fragment Shader: 한 방향으로 흐리고, 마지막에 창 구멍을 곱합니다.' },
        { source: PBR_MATERIAL, from: 'let maskUv = (material.lightMaskMatrix', to: 'lightColor *= sunMask;', note: 'Fragment Shader: 받는 점에서 그림을 읽습니다.' },
      ],
      related: [PCF],
    },
    {
      id: 'screens',
      title: '모니터가 비추는 빛',
      text: ['켜 둔 화면이 책상을 비춥니다. 화면 그림이 바뀌면 빛의 색도 따라 바뀝니다. 그림자가 없으면 화면 빛이 책상 밑까지 닿아, 물건이 책상에서 떠 보입니다.'],
      before: shot('open', '그림자 없음'),
      after: lit,
      buffers: [shot('panel-view', '첫째 모니터의 그림자')],
      why: [
        {
          title: '넓은 화면을 점 하나로',
          formula: [tex`E = L \, \frac{\max(-\mathbf{l} \cdot \mathbf{n}_p, 0)}{d^2 + r^2}`],
          symbols: [
            { tex: 'L', code: 'frame.panelColor[i].rgb', means: '화면의 평균색에 세기를 곱한 값' },
            { tex: tex`\mathbf{n}_p`, code: 'frame.panelNormal[i].xyz', means: '화면이 향한 쪽' },
            { tex: 'd^2', code: 'let d2', means: '화면까지 거리의 제곱' },
            { tex: 'r', code: 'let size', means: '화면의 크기' },
          ],
          text: ['점에서 나온 빛은 거리의 제곱으로 약해지고, 바로 앞에서는 끝없이 밝아집니다. 화면은 넓어서 가까이 가도 그렇지 않습니다. 분모에 크기의 제곱을 더하면 가까이에서는 완만하고 멀리서는 거리 제곱을 따릅니다.'],
        },
        {
          title: '아래로 기울인 그림자 카메라',
          text: ['화면마다 카메라를 하나씩 놓고 Depth를 그립니다. 화면은 앞쪽 180도를 비추지만 원근 카메라는 그만큼 넓게 볼 수 없습니다. 130도 카메라를 책상 쪽으로 45도 기울여, 그림자가 필요한 아래쪽을 모두 담았습니다. 놓치는 위쪽에는 그림자를 지울 물건이 거의 없습니다.'],
        },
      ],
      resources: [
        FRAME,
        { label: 'panel shadow maps', use: 'both', holds: '모니터 둘에서 본 Depth. 512×512 두 장' },
        { label: 'panel shadow uniforms', use: 'read', holds: '그림자 카메라의 행렬과 비교 여유' },
        COLOR,
      ],
      code: [
        { source: PBR, fn: 'panelHit', note: 'Fragment Shader: 화면 하나가 비추는 세기입니다.' },
        { source: PBR, fn: 'pbrPanels', note: 'Fragment Shader: 화면마다 그림자를 곱해 더합니다.' },
        { source: ASSEMBLY, from: 'let clip = panelShadowData.matrices[i]', to: 'let uv = ndc.xy * vec2f(0.5, -0.5) + vec2f(0.5);', note: 'Fragment Shader: 그림자 카메라의 화면 좌표로 옮깁니다.' },
      ],
      related: [KARIS, PCF],
    },
    {
      id: 'curtain',
      title: 'Cloth Simulation',
      text: ['오른쪽 창을 끌어 열면 바람이 들어 커튼이 부풉니다. 창이 열린 자리 앞에서 바람이 가장 셉니다. 책상에 진 커튼 그늘도 같은 천에서 나오므로 함께 흔들립니다.'],
      before: shot('curtain', '창을 닫음'),
      after: shot('wind', '창을 활짝 엶'),
      why: [
        {
          title: '힘이 아니라 자리를 고친다',
          formula: [
            tex`\mathbf{x}' = \mathbf{x} + k (\mathbf{x} - \mathbf{x}_{prev}) + \mathbf{a} \, \Delta t^2`,
            tex`\Delta \mathbf{x}_a = \frac{w_a}{w_a + w_b} \, \frac{d - d_0}{d} \, (\mathbf{x}_b - \mathbf{x}_a)`,
          ],
          symbols: [
            { tex: tex`\mathbf{x}_{prev}`, code: 'prevX', means: '지난 걸음의 자리. 둘의 차이가 빠르기다' },
            { tex: 'k', code: 'keep', means: '남는 빠르기의 몫' },
            { tex: 'd_0', code: 'const rest', means: '두 점의 제 길이' },
            { tex: 'w_a', code: 'const wa', means: '움직일 수 있으면 1, 봉에 걸린 점이면 0' },
          ],
          text: [
            '용수철로 천을 만들면, 늘어나지 않게 단단히 할수록 계산이 튀어 오릅니다. 자리를 직접 고치면 그럴 일이 없습니다. 이웃과의 거리가 어긋난 만큼 두 점을 서로 당기고, 이를 몇 번 되풀이합니다.',
            '되풀이가 모자라면 긴 천은 제 무게로 늘어집니다. 그래서 점마다 봉까지의 끈을 하나 더 둡니다. 끈보다 멀어진 점은 바로 끌어올립니다.',
          ],
        },
        {
          title: '성긴 천에 고운 주름을 얹는다',
          text: ['주름까지 시뮬레이션하려면 점이 수십 배로 늘어납니다. 움직임은 성긴 격자로 풀고, 미리 만든 주름을 그 위에 얹습니다. 천이 옆으로 모인 자리는 주름을 깊게 해서 천의 길이가 남는 것처럼 보이게 합니다.'],
        },
      ],
      resources: [
        { label: 'geometry vertices', use: 'read', holds: '주름진 커튼의 Position, Normal, UV. 프레임마다 다시 올린다' },
        { label: 'curtain mask', use: 'read', holds: '커튼 뒤가 창인지 벽인지. 창이면 노을이 천에 배어 나온다' },
      ],
      code: [
        { source: CLOTH, from: 'const vx = (x[k] - prevX[k]) * keep;', to: 'z[k] += vz + az * dt2;', note: '바람과 무게로 점을 옮깁니다 (TypeScript).' },
        { source: CLOTH, from: 'const rest = pairLength[p];', to: 'z[b] -= dz * cb;', note: '이웃과의 거리를 되돌립니다 (TypeScript).' },
      ],
      related: [PBD, TETHERS, FIX_TIMESTEP],
    },
    {
      id: 'crt',
      title: 'CRT 화면',
      text: ['화면 그림에 브라운관의 흔적을 입혔습니다. 가까이 보면 가로로는 주사선, 세로로는 빨강, 초록, 파랑의 무늬가 있습니다. 유리의 볼록한 면에는 방의 빛이 비스듬히 비칩니다.'],
      before: shot('screen', '화면 그림'),
      after: shot('crt', 'CRT'),
      why: [
        {
          title: '주사선과 형광체',
          formula: [tex`C' = 1.15 \, C \, (0.78 + 0.22 \sin(240 \cdot 2 \pi v)) \, M(x)`],
          symbols: [
            { tex: 'v', code: 'uv.y', means: '화면의 세로 자리' },
            { tex: 'M(x)', code: 'let mask', means: '세로줄마다 한 색만 온전히 남기는 무늬' },
          ],
          text: [
            'CRT는 전자빔이 가로줄을 하나씩 그으며 그림을 만듭니다. 줄과 줄 사이는 덜 밝아서 어두운 틈이 남습니다. 한 픽셀은 세 색의 형광체로 나뉘어 있으므로, 세로줄마다 한 색을 남기고 나머지를 조금 낮춥니다.',
            '무늬를 곱하면 화면이 어두워집니다. 1.15를 곱해 잃은 밝기의 일부를 되돌립니다. 밝은 곳은 이웃 네 점을 더해 살짝 번지게 했습니다.',
          ],
        },
      ],
      resources: [
        { label: 'crt pixels', use: 'read', holds: '왼쪽 모니터의 픽셀 그림' },
        { label: 'crt screen', use: 'read', holds: '오른쪽 모니터의 작품 미리 보기' },
        { label: 'material crt screen', use: 'read', holds: '그림의 크기, 시각, 화면이 펴진 정도' },
      ],
      code: [{ source: SCREENS, from: 'let glow = screenAt(uv + vec2f(texel.x', to: 'color += vec3f(0.55, 0.62, 0.8)', note: 'Fragment Shader: 번짐, 주사선, 형광체, 유리의 광택을 차례로 입힙니다.' }],
      related: [SHADOW_MASK],
    },
    {
      id: 'tone',
      title: 'AgX Tone Mapping',
      text: ['같은 빛을 두 가지로 옮겼습니다. 왼쪽은 HDR 값을 그대로 잘라 낸 것이고, 오른쪽은 AgX를 거친 것입니다. 노출을 낮추고 대비와 채도를 올려 그늘은 가라앉고 노을빛은 짙어집니다.'],
      before: shot('clip', '그대로 자름'),
      after: lit,
      why: [
        {
          title: 'Log에 담고 곡선으로 누른다',
          formula: [tex`c = \text{sat} \left( \frac{\log_2(\mathbf{M} \, \mathbf{x}) - E_{min}}{E_{max} - E_{min}} \right) , \quad c' = p \left( \frac{S(c)}{p} \right)^{k}`],
          symbols: [
            { tex: tex`\mathbf{M}`, code: 'let inset', means: '세 색을 조금씩 섞는 행렬' },
            { tex: tex`E_{min}`, code: 'let minEv', means: '담을 가장 어두운 밝기' },
            { tex: 'p', code: 'AGX_CONTRAST_PIVOT', means: '대비를 올려도 그대로인 밝기 0.6' },
            { tex: 'k', code: 'contrast', means: '대비 1.3' },
          ],
          text: [
            '색을 채널마다 따로 자르면 밝은 주황이 노랑으로 바뀝니다. 빨강이 먼저 끝에 닿고 초록만 계속 커지기 때문입니다. AgX는 자르기 전에 세 색을 섞어, 밝아질수록 색이 바뀌는 대신 옅어지게 합니다.',
            '원래의 AgX는 그늘을 밝게 살립니다. 해 질 녘의 방에서는 그늘이 떠 보여서, 기준점보다 어두운 쪽만 내려가도록 거듭제곱을 한 번 더했습니다.',
          ],
        },
      ],
      resources: [FRAME, COLOR],
      code: [{ source: COLOR_WGSL, fn: 'agxFilm', note: 'Fragment Shader: 선형 색을 받아 0과 1 사이로 옮깁니다.' }],
      used: [THREE_AGX],
    },
    {
      id: 'shafts',
      title: 'Volumetric Light',
      text: ['SSAO로 구석을 어둡게 한 다음, 창으로 든 빛이 공기에 비치게 합니다. 앞에서 만든 창빛 가림 그림을 다시 읽으므로, 빛줄기도 창틀과 커튼의 모양을 따릅니다.'],
      before: shot('occlusion', 'SSAO까지'),
      after: shaftsShot,
      why: [
        {
          title: '시선을 따라 걸으며 더한다',
          formula: [tex`L = \sigma \, L_{sun} \sum_{i=1}^{40} M(\mathbf{x}_i) \, f(\mathbf{x}_i) \, \Delta s`],
          symbols: [
            { tex: tex`\sigma \, L_{sun}`, code: 'params.color', means: '해의 색에 공기의 짙기를 곱한 값' },
            { tex: 'M', code: 'maskAt', means: '그 자리에 창빛이 드는지' },
            { tex: 'f', code: 'fade', means: '상자의 가장자리에서 옅어지는 몫' },
            { tex: tex`\Delta s`, code: 'stepLength', means: '한 걸음의 길이' },
          ],
          text: [
            '공기 중의 먼지는 닿은 빛의 일부를 눈 쪽으로 보냅니다. 시선 위의 점마다 창빛이 드는지 묻고, 든 곳만 더하면 빛줄기가 됩니다. 물건에 닿으면 멈추므로 물건 앞의 공기만 빛납니다.',
            '40걸음이면 층이 보입니다. 픽셀마다 첫걸음을 조금씩 어긋나게 하면 층이 고운 잡음으로 바뀝니다. 뒤에 입히는 필름 그레인에 묻혀 눈에 띄지 않습니다. 절반 해상도로 계산해 값도 4분의 1입니다.',
          ],
        },
      ],
      resources: [
        { label: 'post depth', use: 'read', holds: '표본 하나로 푼 Depth. 걸음을 멈출 자리' },
        { label: 'window mask', use: 'read', holds: '창빛 가림 그림' },
        { label: 'lightShafts light', use: 'both', holds: '절반 해상도의 빛줄기' },
        { label: 'post ssao', use: 'read', holds: 'SSAO를 곱한 장면' },
        { label: 'scene color', use: 'write', holds: '빛줄기를 더한 장면' },
      ],
      code: [{ source: SHAFTS, from: 'let stepLength = (exit - enter) / f32(STEPS);', to: 'out = vec4f(params.color * lit * stepLength, 1.0);', note: 'Fragment Shader: 상자 안을 40걸음으로 나눠 더합니다.' }],
      used: [JIMENEZ],
      related: [RAY_MARCHING, LEARN_SSAO],
    },
    {
      id: 'title',
      title: '제목 앞에 선 로봇',
      text: ['제목은 화면에 얹은 2D 그림입니다. 그대로 얹으면 모든 것의 앞에 놓입니다. 로봇만 따로 Depth를 그려 두고 그 자리의 글자를 지우면, 글자가 로봇 뒤로 들어갑니다.'],
      before: shot('uncut', '그대로 얹음'),
      after: title,
      why: [
        {
          title: '지우는 데 쓰는 Depth',
          formula: [tex`a = t_a \, o \, (1 - m)`],
          symbols: [
            { tex: 't_a', code: 't.a', means: '글자 그림의 Alpha' },
            { tex: 'o', code: 'params.opacity', means: '제목의 불투명도' },
            { tex: 'm', code: 'let m', means: '로봇이 그려진 자리면 1' },
          ],
          text: [
            '장면의 Depth로는 글자가 어디쯤 있는지 정해야 하고, 벽보다 뒤에 두면 글자가 사라집니다. 여기서 필요한 답은 로봇이 있는지 없는지뿐입니다. 그래서 로봇만 그린 Depth에 무엇이든 적혀 있으면 지웁니다.',
            '글자의 밝기는 뒤 장면을 조금 따라갑니다. 어두운 곳의 글자는 덜 밝아서 방의 빛 속에 있는 것처럼 보입니다.',
          ],
        },
      ],
      resources: [
        { label: 'home title mask', use: 'both', holds: '로봇만 그린 Depth' },
        { label: 'home title card', use: 'read', holds: '캔버스에 그린 제목' },
        { label: 'titleCard (depth mask) params', use: 'read', holds: '제목의 자리와 크기, 불투명도' },
        { label: 'post ssao', use: 'write', holds: '제목을 얹은 장면. 앞 단계의 Render Target을 다시 쓴다' },
      ],
      code: [{ source: TITLE, from: 'let t = textureSampleLevel(titleTexture', to: 'out = vec4f(mix(scene.rgb, color, a), scene.a);', note: 'Fragment Shader: 가린 자리를 빼고 글자를 섞습니다.' }],
    },
    {
      id: 'retro',
      title: 'Retro Filter',
      text: ['옛 비디오 게임기를 TV에 이은 화면처럼 만듭니다. 색이 오른쪽으로 번지고, 색 단계가 32개로 줄고, 그 사이를 점무늬가 메웁니다. 끝으로 그레인과 주사선, 비네트를 입힙니다.'],
      before: title,
      after: final,
      why: [
        {
          title: '색만 번지게 하는 YIQ',
          formula: [tex`I'(x) = 0.4 \, I(x) + 0.3 \, I(x - b) + 0.2 \, I(x - 2b) + 0.1 \, I(x - 3b)`],
          symbols: [
            { tex: 'I', code: 'chroma', means: '밝기를 뺀 색의 두 축' },
            { tex: 'b', code: 'let b', means: '번지는 간격 1.5픽셀' },
          ],
          text: ['아날로그 방송은 밝기와 색을 나누고 색에 좁은 대역을 주었습니다. 색을 왼쪽에서만 끌어오므로 오른쪽으로만 번집니다. 밝기는 그대로여서 글자는 여전히 읽힙니다.'],
        },
        {
          title: '32단계로 매끄럽게 보이는 까닭',
          formula: [tex`c' = \frac{1}{31} \, \text{floor} \left( 31 \, c + \frac{1}{2} + \left( B(x, y) - \frac{1}{2} \right) \right)`],
          symbols: [
            { tex: '31', code: 'let steps', means: '단계의 수에서 1을 뺀 값' },
            { tex: 'B(x, y)', code: 'bayer4', means: '4×4 칸마다 정해진 문턱' },
          ],
          text: ['색을 32단계로 자르기만 하면 하늘에 띠가 생깁니다. 자르기 전에 칸마다 다른 문턱을 더하면, 중간 밝기는 밝은 점과 어두운 점이 알맞은 비율로 섞입니다. 눈이 이를 평균해 매끄러운 색으로 봅니다.'],
        },
      ],
      resources: [
        { label: 'retro params', use: 'read', holds: '번짐, 색 단계, 떨림, 시각' },
        { label: 'post ssao', use: 'read', holds: '제목까지 얹은 장면' },
        { label: 'scene color', use: 'both', holds: 'Retro Filter의 결과. 필름 단계가 읽는다' },
        { label: 'filmLook params', use: 'read', holds: '그레인, 주사선, 비네트의 세기' },
      ],
      code: [
        { source: RETRO, from: 'let b = params.bleed * dx;', to: 'yiq.z = chroma.y;', note: 'Fragment Shader: 왼쪽의 색을 끌어옵니다.' },
        { source: RETRO, from: 'let steps = params.dither.x - 1.0;', to: 'color = clamp(floor(color * steps', note: 'Fragment Shader: 문턱을 더하고 자릅니다.' },
      ],
      related: [YIQ, ORDERED_DITHERING],
    },
  ],
  credits: [
    {
      title: 'Wired Earphones - Handsfree - Low Poly 3D',
      url: 'https://skfb.ly/oZwIZ',
      author: 'Ethereal Grace',
      license: { name: 'CC BY 4.0', url: 'https://creativecommons.org/licenses/by/4.0/' },
    },
    {
      title: 'Planks037A (ambientCG)',
      url: 'https://ambientcg.com/view?id=Planks037A',
      author: 'ambientCG. 바닥의 Normal과 Roughness',
      license: { name: 'CC0 1.0', url: 'https://creativecommons.org/publicdomain/zero/1.0/' },
    },
    {
      title: 'Fraunces',
      url: 'https://github.com/undercasetype/Fraunces',
      author: 'The Fraunces Project Authors',
      license: { name: 'SIL Open Font License 1.1', url: 'https://openfontlicense.org' },
    },
  ],
};
