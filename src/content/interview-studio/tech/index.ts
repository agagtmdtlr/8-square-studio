import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { CHROMATIC_ADAPTATION, CIRCLE_OF_CONFUSION, DOF_SURVEY, KARIS, LEARN_SSAO, PCF, PCSS, PHYS_BLOOM, PLANCKIAN, SKELETAL, THREE_POINT, WALTER } from '../../../lib/techPage/references';
import assembly from '../../../lib/render/shaderAssembly.ts?raw';
import skinned from '../../../lib/scene/skinnedMesh.ts?raw';
import bloom from '../../../lib/shading/post/gpu/bloom.ts?raw';
import focusCommon from '../../../lib/shading/post/gpu/depthOfFieldSoftCommon.wgsl?raw';
import ssao from '../../../lib/shading/post/gpu/ssao.wgsl?raw';
import pbr from '../../../lib/shading/wgsl/pbr.wgsl?raw';
import scene from '../graphics/gpu/studioGpuScene.ts?raw';
import model from '../graphics/gpu/studioModel.ts?raw';
import content from '../index.ts?raw';
import lighting from '../lighting.ts?raw';
import setFiles from '../setFiles.ts?raw';
import shots from '../shots.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('interview-studio');
const DIR = 'src/content/interview-studio';
const ASSEMBLY = source('src/lib/render/shaderAssembly.ts', assembly);
const SKINNED = source('src/lib/scene/skinnedMesh.ts', skinned);
const BLOOM = source('src/lib/shading/post/gpu/bloom.ts', bloom);
const DOF_COMMON = source('src/lib/shading/post/gpu/depthOfFieldSoftCommon.wgsl', focusCommon);
const SSAO = source('src/lib/shading/post/gpu/ssao.wgsl', ssao);
const PBR = source('src/lib/shading/wgsl/pbr.wgsl', pbr);
const SCENE = source(`${DIR}/graphics/gpu/studioGpuScene.ts`, scene);
const MODEL = source(`${DIR}/graphics/gpu/studioModel.ts`, model);
const CONTENT = source(`${DIR}/index.ts`, content);
const LIGHTING = source(`${DIR}/lighting.ts`, lighting);
const FILES = source(`${DIR}/setFiles.ts`, setFiles);
const SHOTS = source(`${DIR}/shots.ts`, shots);
const tex = String.raw;

const key = shot('key', 'Key Light만, 그림자 없이');
const soft = shot('soft', '지름 0.9m의 등');
const lit = shot('lit', '등 넷');
const occlusion = shot('occlusion', 'SSAO까지');
const focus = shot('focus', 'Depth of Field까지');
const final = shot('final', '완성 화면');

const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라, 등 넷의 자리와 방향과 색, 둘레 빛' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: 'HDR 색. 표본 네 개' } as const;
const DEPTH_READ = { label: 'post depth', use: 'read', holds: '표본 하나로 푼 장면의 Depth' } as const;
const SHADOW_MAPS = { label: 'panel shadow maps', use: 'both', holds: 'Key Light와 Rim Light에서 본 Depth. 한 층씩' } as const;
const SHADOW_DATA = { label: 'panel shadow uniforms', use: 'read', holds: '등마다 View Projection 행렬, 지름, 화각, 치우침' } as const;

export const interviewStudioTech: TechPage = {
  content: 'interview-studio',
  title: '아홉 대의 카메라',
  intro: [
    '한 사람을 앉혀 두고 다큐 인터뷰의 카메라와 조명을 바꿔 보는 스튜디오입니다.',
    '등의 지름과 색온도, 렌즈의 초점 거리, 조리개를 촬영장에서 쓰는 단위 그대로 넣습니다. 이 페이지는 그 숫자가 어떤 식을 거쳐 그림이 되는지 보여 줍니다. 그림은 서재 배경에 기본 삼점 조명을 켠 첫 번째 카메라입니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '배경을 필요한 것부터 받아 올린다',
      where: 'CPU → GPU',
      when: '배경마다 한 번',
      text: ['배경은 파일 다섯으로 나뉘어 있습니다. 고른 배경을 먼저 받고, 나머지는 놀이가 시작된 뒤 하나씩 받습니다. 하나로 묶으면 종이 배경만 볼 사람도 10MB가 넘는 파일을 기다려야 합니다.'],
      fills: ['study props #0 vertices', 'study walls #0 vertices', 'study trim #0 vertices', 'lamp shade #0 vertices'],
      code: [
        { source: FILES, from: 'const name = FILED.find(', to: 'if (name) this.fetch(name);', note: '아직 받지 않은 배경을 하나 고릅니다 (TypeScript).' },
        { source: MODEL, from: 'const doc = parseGlb(bytes);', to: 'const named = readMaterials(doc)', note: '파일에는 모양과 재질 이름만 있고 재질은 코드가 입힙니다 (TypeScript).' },
      ],
    },
    {
      title: '청년 모델과 그림을 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['정점마다 Position, Normal, UV와 함께 뼈 번호 넷과 무게 넷이 들어 있습니다. 바탕색과 Normal Map 네 장은 Mipmap까지 만들어 둡니다.'],
      fills: ['Head #* vertices', 'Outfit #* vertices', 'Figure #* vertices', 'clay youth image *'],
    },
    {
      title: '뼈의 자세를 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['이번 시각의 자세를 뼈마다 4×4 행렬로 만들어 보냅니다. 정점은 다시 보내지 않습니다.'],
      fills: ['bone matrices', 'object uniforms'],
      code: [{ source: SKINNED, from: 'writeBoneMatrices(out', to: 'scratch.toArray(out', note: '뼈의 월드 행렬과 묶을 때의 역행렬을 곱합니다 (TypeScript).' }],
    },
    {
      title: '등과 카메라를 놓는다',
      where: 'CPU → GPU',
      when: '바뀐 값만',
      text: ['색온도와 밝기, 각도로 적은 등을 자리와 방향, 색으로 풀어 보냅니다. 조명을 바꾸면 두 설정 사이를 CPU가 섞어 등이 미끄러지듯 옮겨 갑니다. 멈춰 있으면 보낼 것이 거의 없습니다.'],
      fills: ['frame uniforms', 'panel shadow uniforms', 'frame uniforms panel shadow *'],
      code: [{ source: SCENE, from: 'const panels = [panel(', to: '.setPanels(panels);', note: '그림자를 만드는 등 둘을 앞에 둡니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'key',
      title: 'Key Light',
      text: ['얼굴의 모양을 만드는 첫 번째 등입니다. 카메라 반대쪽에 두어 카메라에 가까운 뺨에 그늘이 지게 했습니다. 양쪽이 고르게 밝으면 얼굴이 납작해 보입니다.'],
      before: shot('ambient', '둘레 빛과 스탠드'),
      after: key,
      buffers: [shot('base', 'Base Color')],
      why: [
        {
          title: '등을 옮겨도 얼굴 밝기가 그대로인 까닭',
          formula: [tex`E = L \, \frac{\cos \theta}{d^2 + s^2} , \quad L = P \, (d_{eye}^2 + s^2)`],
          symbols: [
            { tex: 'L', code: 'l.power * reach', means: '등의 세기' },
            { tex: 'P', code: 'l.power', means: '얼굴에 닿기를 바라는 밝기' },
            { tex: tex`d_{eye}^2 + s^2`, code: 'const reach', means: '눈까지 거리의 제곱과 등 크기의 제곱' },
            { tex: 'd^2', code: 'let d2', means: '비추는 점까지 거리의 제곱' },
          ],
          text: [
            '빛은 거리의 제곱으로 약해지므로 등을 가까이 끌면 얼굴이 하얗게 타 버립니다. 그래서 등의 세기가 아니라 얼굴에 닿는 밝기를 정하고, 세기는 거꾸로 풉니다. 등을 어디에 두든 얼굴은 같은 밝기이고, 그림자와 배경의 밝기만 달라집니다. 무엇이 바뀌었는지 견주기 쉽습니다.',
            '가까운 등일수록 배경이 더 어두워지는 것도 같은 식에서 나옵니다. 얼굴과 배경까지의 거리 비가 커지기 때문입니다.',
          ],
        },
      ],
      resources: [FRAME, { label: 'clay youth image *', use: 'read', holds: '청년의 Base Color와 Normal Map' }, { label: 'bone matrices', use: 'read', holds: '뼈마다 4×4 행렬' }, COLOR],
      code: [
        { source: PBR, fn: 'panelHit', note: 'Fragment Shader: 등에서 온 빛의 방향과 세기입니다.' },
        { source: LIGHTING, from: 'const size = l.size * 0.4;', to: 'return { position, normal: normalize(to)', note: '얼굴에 닿는 밝기에서 세기를 풉니다 (TypeScript).' },
      ],
      related: [KARIS, WALTER, SKELETAL],
    },
    {
      id: 'soft-shadow',
      title: 'Percentage-Closer Soft Shadows',
      text: ['같은 자리에서 등의 지름만 6cm와 90cm로 바꿨습니다. 목과 손 둘레를 보십시오. 큰 등은 맞닿은 곳만 또렷하고 멀어질수록 풀어지는 그림자를 만듭니다.'],
      before: shot('hard', '지름 6cm의 등'),
      after: soft,
      buffers: [shot('shadow-view', 'Key Light가 닿는 몫')],
      why: [
        {
          title: '그림자의 폭은 무엇으로 정해지나',
          formula: [tex`w = s \, \frac{d_{r} - d_{b}}{d_{b}}`],
          symbols: [
            { tex: 's', code: 'extent', means: '등의 크기. Shadow Map 화면에 견준 값' },
            { tex: 'd_r', code: 'away', means: '등에서 그림자를 받는 점까지' },
            { tex: 'd_b', code: 'let blocker', means: '등에서 막는 것까지의 평균' },
          ],
          text: [
            '크기가 있는 등은 가장자리의 점에서 보면 반만 가려집니다. 이 반그늘의 폭은 닮은 삼각형으로 구할 수 있습니다. 막는 것이 받는 면에 붙어 있으면 분자가 0이 되어 또렷하고, 떨어질수록 넓어집니다.',
            'Shadow Map은 등의 화면에서 읽으므로, 코드는 이 폭을 받는 점까지의 거리로 한 번 더 나눠 그 화면의 크기로 바꿉니다.',
          ],
        },
        {
          title: '두 번 읽는 까닭',
          text: ['막는 것까지의 거리를 모르면 폭을 정할 수 없습니다. 먼저 넓게 흩은 점에서 Depth를 읽어 앞을 막는 것만 평균합니다. 막는 것이 없으면 거기서 끝내고, 있으면 구한 폭으로 다시 흩어 견줍니다. 점은 황금각으로 도는 나선에 놓아 적은 수로도 원판을 고르게 덮습니다.'],
        },
      ],
      resources: [SHADOW_MAPS, SHADOW_DATA, { label: 'frame uniforms panel shadow *', use: 'read', holds: 'Shadow Map을 그릴 때 등에 놓은 카메라' }, COLOR],
      code: [{ source: ASSEMBLY, fn: 'panelShadowWide', note: 'Fragment Shader: 막는 것을 찾고, 그 거리로 번짐을 정합니다.' }],
      used: [PCSS],
      related: [PCF],
    },
    {
      id: 'three-point',
      title: 'Three-Point Lighting',
      text: ['Fill Light가 그늘을 메우고, Rim Light가 뒤에서 머리와 어깨의 테두리를 그어 사람을 배경에서 떼어 냅니다. 네 번째 등은 배경을 비춥니다. 서재에서는 스탠드가 그 일을 맡습니다.'],
      before: soft,
      after: lit,
      buffers: [shot('fill', 'Fill Light까지')],
      why: [
        {
          title: '분위기를 정하는 숫자 하나',
          formula: [tex`R = \frac{P_{key} + P_{fill} + \frac{1}{2} P_{ambient}}{P_{fill} + \frac{1}{2} P_{ambient}}`],
          symbols: [
            { tex: 'P_{key}', code: 'lamps.key.power', means: '얼굴에 닿는 Key Light의 밝기' },
            { tex: 'P_{fill}', code: 'lamps.fill.power', means: '얼굴에 닿는 Fill Light의 밝기' },
            { tex: 'P_{ambient}', code: 'ambient', means: '둘레 빛' },
          ],
          text: ['밝은 뺨에는 모든 빛이, 어두운 뺨에는 Fill Light와 둘레 빛만 닿습니다. 두 밝기의 비가 명암비입니다. 이 장면은 3.5 : 1쯤이라 차분하고, Fill Light를 끄면 비가 커져 심각한 분위기가 됩니다. 뒤쪽 등은 얼굴에 닿지 않으므로 세지 않습니다.'],
        },
      ],
      resources: [FRAME, SHADOW_MAPS, COLOR],
      code: [
        { source: PBR, from: 'let count = u32(frame.panelCount + 0.5);', to: 'sum += pbrDirect(', note: 'Fragment Shader: 등마다 구한 빛을 더합니다.' },
        { source: LIGHTING, from: 'export const contrastOf =', to: 'export const contrastOf =', note: '명암비를 어림합니다 (TypeScript).' },
      ],
      related: [THREE_POINT],
    },
    {
      id: 'white-balance',
      title: 'Color Temperature와 White Balance',
      text: ['등의 색을 색온도로 적고, 카메라의 White Balance로 나눠 화면의 색을 정합니다. 같은 등을 6500K에 맞춘 카메라와 4600K에 맞춘 카메라로 찍었습니다.'],
      before: shot('daylight', 'White Balance 6500K'),
      after: lit,
      why: [
        {
          title: '같은 등이 왜 다른 색으로 보이나',
          formula: [tex`c' = \frac{c(T)}{c(T_{wb})} , \quad c'' = \frac{c'}{Y(c')}`],
          symbols: [
            { tex: 'c(T)', code: 'linearOf(kelvin)', means: '색온도 T인 빛의 선형 RGB' },
            { tex: 'c(T_{wb})', code: 'linearOf(whiteBalance)', means: '카메라가 흰색으로 여기는 빛' },
            { tex: "Y(c')", code: 'const bright', means: '밝기. 색만 바꾸고 밝기는 지키려고 나눈다' },
          ],
          text: [
            '뜨거운 물체가 내는 빛의 색은 온도 하나로 정해집니다. 낮으면 촛불처럼 붉고 높으면 푸릅니다. 온도에서 색도를 얻는 3차식을 쓰고, 그것을 RGB로 바꿉니다.',
            '카메라는 정한 온도의 빛을 흰색으로 봅니다. 채널마다 그 색으로 나누면 같은 온도의 등은 (1, 1, 1)이 되고, 더 낮은 등은 노랗게, 더 높은 등은 푸르게 남습니다. 정확히는 눈의 원추세포에 맞춘 공간에서 나눠야 하지만, 여기서는 RGB에서 바로 나눈 어림입니다.',
          ],
        },
      ],
      resources: [FRAME],
      code: [
        { source: LIGHTING, from: 'function chromaticity(kelvin', to: 'return [x, y];', note: '색온도에서 색도를 구합니다 (TypeScript).' },
        { source: LIGHTING, from: 'const [c, white] = [linearOf(kelvin), linearOf(whiteBalance)];', to: 'return [seen[0] / bright', note: '카메라의 흰색으로 나눕니다 (TypeScript).' },
      ],
      used: [PLANCKIAN],
      related: [CHROMATIC_ADAPTATION],
    },
    {
      id: 'lens',
      title: 'Focal Length와 Projection',
      text: ['28mm로 다가선 그림과 85mm로 물러선 그림입니다. 얼굴 크기는 같은데 책장이 확 다가옵니다. 렌즈의 압축이라고 부르는 효과입니다.'],
      before: shot('short', '28mm, 1.3m쯤'),
      after: shot('long', '85mm, 3.9m쯤'),
      why: [
        {
          title: '초점 거리에서 화각으로',
          formula: [tex`\alpha = 2 \, \text{atan} \left( \frac{h}{2f} \right) , \quad \text{size} \propto \frac{f}{d}`],
          symbols: [
            { tex: 'h', code: 'SENSOR.height', means: '36mm 센서를 16:9로 자른 높이' },
            { tex: 'f', code: 'lens / 1000', means: '초점 거리' },
          ],
          text: [
            '화면에서의 크기는 초점 거리에 비례하고 거리에 반비례합니다. 렌즈를 세 배로 바꾸고 세 배 멀어지면 얼굴은 그대로입니다. 그러나 얼굴보다 뒤에 있는 책장까지의 거리는 세 배가 되지 않으므로, 책장은 커집니다.',
            '배경이 다가오게 만드는 것은 렌즈가 아니라 카메라가 물러선 거리입니다. 렌즈는 그만큼 잘라 확대할 뿐입니다.',
          ],
        },
        {
          title: '눈을 화면의 정한 자리에 두기',
          text: ['구도는 카메라의 각도가 아니라 눈이 화면 어디에 오는지로 적습니다. 화면의 한 점을 지나는 시선이 실제 눈을 향하도록 위아래 각과 좌우 각을 차례로 풉니다. 그래서 렌즈나 거리를 바꿔도 눈은 삼분할 선 위에 머뭅니다.'],
        },
      ],
      resources: [{ label: 'frame uniforms', use: 'read', holds: '카메라의 View Projection 행렬' }],
      code: [
        { source: SHOTS, from: 'export const lensFov =', to: 'export const lensFov =', note: '초점 거리를 화각으로 바꿉니다 (TypeScript).' },
        { source: SHOTS, from: 'const d = normalize(sub(at, eye));', to: 'return [Math.sin(heading) * Math.cos(pitch)', note: '눈이 정한 자리에 오도록 겨눌 방향을 풉니다 (TypeScript).' },
      ],
    },
    {
      id: 'occlusion',
      title: 'Screen Space Ambient Occlusion',
      text: ['책 사이, 옷깃 안쪽, 잔과 받침이 닿은 틈을 어둡게 합니다. 그림자를 만드는 것은 청년뿐이라, 소품이 놓인 자리는 이 단계가 눌러 줍니다.'],
      before: lit,
      after: occlusion,
      why: [
        {
          title: '좁은 곳을 어떻게 아나',
          formula: [tex`A = \left( 1 - \frac{1}{N} \sum_{i=1}^{N} \left[ \, z_i + b \le z_{scene} \, \right] \rho_i \right)^p`],
          symbols: [
            { tex: 'N', code: 'SAMPLES', means: '반구에 흩은 점의 수 16' },
            { tex: 'z_i', code: 's.z', means: '흩은 점의 뷰 공간 Depth' },
            { tex: 'z_{scene}', code: 'let sceneZ', means: '그 자리에 보이는 면의 Depth' },
            { tex: tex`\rho_i`, code: 'let range', means: '멀리 떨어진 물체를 덜 세는 무게' },
          ],
          text: ['면 앞의 반구에 점을 흩고, 장면의 면보다 뒤에 묻힌 점을 셉니다. 묻힌 점이 많으면 둘레가 막힌 구석입니다. 화면의 Depth만 쓰므로 책이 몇 권이든 비용이 같습니다.'],
        },
      ],
      resources: [
        DEPTH_READ,
        { label: 'ssao occlusion', use: 'write', holds: '막힌 정도와 Depth. 화면의 반 크기' },
        { label: 'ssao blurred', use: 'write', holds: '흐린 결과' },
        { label: 'post ssao', use: 'write', holds: '색에 곱한 결과' },
      ],
      code: [{ source: SSAO, from: 'var occluded = 0.0;', to: 'let seen = mix(', note: 'Fragment Shader: 반구의 점을 Depth와 견줍니다.' }],
      related: [LEARN_SSAO],
    },
    {
      id: 'focus',
      title: 'Aperture와 Depth of Field',
      text: ['눈에 초점을 맞추고 책장을 흐려 사람에게 눈이 가게 합니다. 흐림의 크기는 렌즈의 초점 거리와 조리개에서 나옵니다.'],
      before: occlusion,
      after: focus,
      why: [
        {
          title: '렌즈에서 흐림으로',
          formula: [tex`c = \frac{f^2}{2 N h} \, \left| \frac{1}{z} - \frac{1}{z_f} \right|`],
          symbols: [
            { tex: 'f', code: 'lens / 1000', means: '초점 거리' },
            { tex: 'N', code: 'stop', means: '조리개 값. F2' },
            { tex: 'h', code: 'SENSOR.height', means: '센서의 높이. 화면에 대한 몫으로 바꾼다' },
            { tex: tex`\frac{1}{z}`, code: 'let diopter', means: '거리의 역수' },
          ],
          text: [
            '렌즈가 받은 빛은 원뿔로 모이고, 초점이 맞지 않으면 센서에서 원으로 잘립니다. 원의 크기는 렌즈 구멍의 지름 f/N에 비례하고, 센서에 맺힌 확대율에도 f가 한 번 더 들어가 f의 제곱이 됩니다. 50mm를 100mm로 바꾸면 같은 거리 차이에서 네 배로 흐려집니다.',
            '눈 앞뒤 14cm는 통째로 또렷하게 두었습니다. F2의 렌즈로 가까이서 찍으면 실제로는 코와 귀가 함께 또렷하지 못하지만, 여기서는 얼굴 전체를 읽을 수 있는 쪽을 골랐습니다.',
          ],
        },
      ],
      resources: [
        DEPTH_READ,
        { label: 'post ssao', use: 'read', holds: '앞 단계의 색' },
        { label: 'depthOfField small', use: 'both', holds: '반으로 줄인 색과 번짐 크기(A)' },
        { label: 'depthOfField tiles', use: 'both', holds: '칸마다 앞쪽에서 가장 크게 번지는 크기' },
        { label: 'depthOfField blurred', use: 'both', holds: '원판으로 모은 색' },
      ],
      code: [
        { source: SHOTS, from: 'export const blurPerDioptre =', to: 'export const blurPerDioptre =', note: '렌즈와 조리개로 번짐의 크기를 구합니다 (TypeScript).' },
        { source: CONTENT, from: 'const depth = Math.max(0.3, to[0] * forward[0]', to: 'pass?.setApertureScale?.(', note: '초점을 눈까지의 거리에 둡니다 (TypeScript).' },
        { source: DOF_COMMON, fn: 'circleAt', note: 'Fragment Shader: 픽셀의 거리로 번짐을 정합니다.' },
      ],
      related: [CIRCLE_OF_CONFUSION, DOF_SURVEY],
    },
    {
      id: 'bloom',
      title: 'Bloom',
      text: ['스탠드 갓처럼 1보다 밝은 곳의 빛을 둘레로 번지게 합니다. 켜 둔 등이라는 것이 드러납니다.'],
      before: focus,
      after: final,
      why: [
        {
          title: '넓은 번짐을 싸게',
          formula: [tex`U_i = D_i + \text{tent}(U_{i+1})`],
          symbols: [
            { tex: 'D_i', code: 'baseAt(uv)', means: '반씩 줄여 온 그림의 i번째 단' },
            { tex: tex`\text{tent}(U_{i+1})`, code: 'tent / 16.0', means: '한 단 작은 그림을 3×3으로 키운 것' },
          ],
          text: ['반씩 줄인 그림에서는 이웃 픽셀 하나가 원래의 수십 픽셀입니다. 작은 필터로 단마다 키워 더하면 가운데는 진하고 멀리는 옅은 번짐이 됩니다.'],
        },
      ],
      resources: [{ label: 'bloom down *', use: 'both', holds: '반씩 줄인 그림' }, { label: 'bloom up *', use: 'both', holds: '키우며 더한 그림' }],
      code: [{ source: BLOOM, from: 'let tent = tap(uv, 0.0, 0.0) * 4.0', to: 'return vec4f(baseAt(uv)', note: 'Fragment Shader: 작은 단을 키워 더합니다.' }],
      related: [PHYS_BLOOM],
    },
  ],
  credits: [],
};
