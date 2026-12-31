import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { DOF_SURVEY, JIMENEZ, KARIS, LEARN_SSAO, MIKKELSEN, PCF, PHYS_BLOOM, SKELETAL, WALTER } from '../../../lib/techPage/references';
import clay from '../../../lib/clay/clayMaterial.ts?raw';
import youth from '../../../lib/clay/clayYouth.ts?raw';
import assembly from '../../../lib/render/shaderAssembly.ts?raw';
import skinned from '../../../lib/scene/skinnedMesh.ts?raw';
import bloom from '../../../lib/shading/post/gpu/bloom.ts?raw';
import focusSoft from '../../../lib/shading/post/gpu/depthOfFieldSoft.ts?raw';
import focusCommon from '../../../lib/shading/post/gpu/depthOfFieldSoftCommon.wgsl?raw';
import ssao from '../../../lib/shading/post/gpu/ssao.wgsl?raw';
import pbr from '../../../lib/shading/wgsl/pbr.wgsl?raw';
import surface from '../../../lib/shading/wgsl/surface.wgsl?raw';
import type { STAGES } from '../stages';
import scene from '../graphics/gpu/claySetGpuScene.ts?raw';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('clay-set');
const CLAY = source('src/lib/clay/clayMaterial.ts', clay);
const YOUTH = source('src/lib/clay/clayYouth.ts', youth);
const ASSEMBLY = source('src/lib/render/shaderAssembly.ts', assembly);
const SKINNED = source('src/lib/scene/skinnedMesh.ts', skinned);
const BLOOM = source('src/lib/shading/post/gpu/bloom.ts', bloom);
const FOCUS = source('src/lib/shading/post/gpu/depthOfFieldSoft.ts', focusSoft);
const FOCUS_COMMON = source('src/lib/shading/post/gpu/depthOfFieldSoftCommon.wgsl', focusCommon);
const SSAO = source('src/lib/shading/post/gpu/ssao.wgsl', ssao);
const PBR = source('src/lib/shading/wgsl/pbr.wgsl', pbr);
const SURFACE = source('src/lib/shading/wgsl/surface.wgsl', surface);
const SCENE = source('src/content/clay-set/graphics/gpu/claySetGpuScene.ts', scene);
const tex = String.raw;

const faces = shot('faces', '면의 Normal');
const base = shot('base', 'Base Color');
const lamp = shot('lamp', '작업등의 빛');
const shadow = shot('shadow', '그림자까지');
const occlusion = shot('occlusion', 'SSAO까지');
const focus = shot('focus', 'Depth of Field까지');
const final = shot('final', '완성 화면');

const CLAYS = { label: 'material clay *', use: 'read', holds: '점토 색마다 하나씩. 색, Roughness, 손자국 깊이' } as const;
const OBJECTS = { label: 'object uniforms', use: 'read', holds: '물체마다 월드 행렬과 뼈 행렬이 시작하는 자리' } as const;
const FRAME = { label: 'frame uniforms', use: 'read', holds: '카메라와 작업등의 자리, 방향, 색' } as const;
const COLOR = { label: 'scene msaa color', use: 'write', holds: 'HDR 색. 표본 네 개' } as const;
const DEPTH_READ = { label: 'post depth', use: 'read', holds: '표본 하나로 푼 장면의 Depth' } as const;

export const claySetTech: TechPage = {
  content: 'clay-set',
  title: '점토 청년의 커피 시간',
  intro: [
    '책상 위 점토 세트를 작업등 하나로 비추는 장면입니다. 등을 끌면 빛과 그림자가 매 프레임 다시 계산됩니다.',
    '작은 물건을 가까이서 찍은 사진처럼 보이게 하는 것이 목표입니다. 손자국이 남은 표면, 한쪽에서 오는 센 빛, 얕은 초점이 그 일을 나눠 맡습니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '세트 모델을 받아 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['벽, 창틀, 화분, 책 같은 소품은 미리 빚어 GLB 파일로 구워 둔 것입니다. 파일에는 모양과 재질 이름만 있습니다. 색은 코드의 표에서 이름으로 찾아 입히므로 색을 바꿀 때 파일을 다시 만들지 않습니다.'],
      fills: ['wall #0 vertices', 'plank #0 vertices', 'cat #0 vertices', 'material clay *'],
      code: [{ source: SCENE, from: 'const doc = parseGlb(bytes);', to: 'mesh.receiveShadow = true;', note: '모델을 읽고 이름으로 재질을 입힙니다 (TypeScript).' }],
    },
    {
      title: '청년 모델과 그림을 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['청년의 정점에는 Position과 Normal 말고도 뼈 번호 넷과 무게 넷이 들어 있습니다. 바탕색과 Normal Map은 1024×1024 그림 네 장이고, 멀리서 자글거리지 않게 Mipmap까지 만듭니다.'],
      fills: ['Head #* vertices', 'Outfit #* vertices', 'Figure #* vertices', 'clay youth image *'],
      code: [{ source: YOUTH, from: 'const textures = await gltfTextures(', to: 'const model = buildGltfScene(', note: '그림을 풀고 모델을 만듭니다 (TypeScript).' }],
    },
    {
      title: '뼈의 자세를 계산해 보낸다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['애니메이션의 이번 시각에 맞는 뼈의 회전을 CPU가 구하고, 뼈마다 4×4 행렬로 만들어 보냅니다. 정점은 한 번 올린 뒤 다시 보내지 않습니다. 행렬만 바꿔도 온몸이 움직입니다.'],
      fills: ['bone matrices', 'object uniforms'],
      code: [{ source: SKINNED, from: 'writeBoneMatrices(out', to: 'scratch.toArray(out', note: '뼈마다 월드 행렬과 묶을 때의 역행렬을 곱합니다 (TypeScript).' }],
    },
    {
      title: '작업등의 자리를 보낸다',
      where: 'CPU → GPU',
      when: '등이나 청년이 움직일 때',
      text: ['갓의 자리와 방향을 빛으로도, 그림자를 그릴 카메라로도 씁니다. 두 값이 같은 데서 나오므로 빛과 그림자가 어긋나지 않습니다.'],
      fills: ['frame uniforms', 'frame uniforms panel shadow 0', 'panel shadow uniforms'],
      code: [{ source: SCENE, from: '.setPanels([{ position: head', to: 'this.shadow.setPanel(0', note: '빛과 그림자 카메라를 함께 놓습니다 (TypeScript).' }],
    },
  ],
  stages: [
    {
      id: 'skinning',
      title: 'Linear Blend Skinning',
      text: ['Vertex Shader가 정점마다 가까운 뼈 네 개의 행렬을 무게로 섞어 청년의 자세를 만듭니다. 세트는 물체의 행렬 하나로 놓습니다. 색은 면의 Normal입니다.'],
      after: faces,
      why: [
        {
          title: '정점은 어떻게 뼈를 따라가나',
          formula: [tex`\mathbf{p}' = \sum_{i=1}^{4} w_i \, \mathbf{B}_i \, \mathbf{p} , \quad \sum_i w_i = 1`],
          symbols: [
            { tex: tex`\mathbf{B}_i`, code: 'bones[base + index.x]', means: '뼈가 묶을 때의 자세에서 지금까지 움직인 만큼의 행렬' },
            { tex: 'w_i', code: 'weight.x', means: '그 뼈를 따르는 무게' },
          ],
          text: [
            '행렬에는 묶을 때의 역행렬이 미리 곱해져 있습니다. 정점을 먼저 뼈 기준의 자리로 되돌린 뒤 지금 뼈의 자리로 옮기는 셈입니다.',
            '팔꿈치처럼 뼈가 만나는 곳의 정점은 두 뼈의 무게를 나눠 가집니다. 그래서 관절이 꺾여도 살이 끊어지지 않습니다. 섞는 식이 선형이라 많이 비틀면 부피가 줄지만, 앉아서 컵을 드는 동작에서는 드러나지 않습니다.',
          ],
        },
      ],
      resources: [
        { label: 'Outfit #* vertices', use: 'read', holds: 'Position, Normal, UV, 뼈 번호 넷, 무게 넷' },
        { label: 'bone matrices', use: 'read', holds: '뼈마다 4×4 행렬 하나' },
        OBJECTS,
        FRAME,
      ],
      code: [{ source: ASSEMBLY, fn: 'skinMatrix', note: 'Vertex Shader: 뼈 행렬 넷을 섞습니다.' }],
      related: [SKELETAL],
    },
    {
      id: 'prints',
      title: 'Procedural Bump: 손자국',
      text: ['점토마다 엄지로 누른 자국과 지문을 Fragment Shader가 그립니다. 텍스처도 정점도 늘리지 않고 Normal만 기울입니다. 손자국을 끈 것과 켠 것을 견줘 보십시오.'],
      before: faces,
      after: shot('prints', '손자국을 넣은 Normal'),
      buffers: [shot('smooth', '손자국 없음'), shot('printed', '손자국 있음')],
      why: [
        {
          title: '지문의 결은 어떻게 그리나',
          formula: [tex`h_r = \sin \left( \frac{2 \pi \, \ell}{0.0088} \right)`],
          symbols: [
            { tex: tex`\ell`, code: 'let swirl', means: '자국의 가운데에서 잰, Noise로 조금 비튼 거리' },
            { tex: '0.0088', code: 'RIDGE_GAP', means: '지문 줄 사이의 간격' },
          ],
          text: [
            '한 점에서의 거리에 Sine을 씌우면 동심원이 됩니다. 거리를 한쪽으로 늘이고 Noise를 조금 더하면 소용돌이가 찌그러져 지문처럼 보입니다.',
            '표면을 칸으로 나누고 칸마다 난수로 찍을지, 어디에, 어느 쪽으로 돌려 찍을지 정합니다. 열 칸 가운데 세 칸쯤만 찍습니다. 모두 찍으면 자국이 아니라 무늬가 되기 때문입니다.',
          ],
        },
        {
          title: '높이에서 어떻게 Normal이 나오나',
          formula: [tex`\mathbf{n}' = \text{normalize} \left( |d| \, \mathbf{n} - s \, \text{sign}(d) \left( \mathbf{r}_1 \frac{\partial h}{\partial x} + \mathbf{r}_2 \frac{\partial h}{\partial y} \right) \right)`],
          symbols: [
            { tex: tex`\mathbf{r}_1`, code: 'let r1', means: '표면 위에서 화면 가로 변화에 대응하는 축' },
            { tex: tex`\frac{\partial h}{\partial x}`, code: 'let dhx', means: '이웃 픽셀과의 높이 차이' },
            { tex: 's', code: 'strength', means: '자국의 깊이' },
          ],
          text: ['높이가 올라가는 쪽의 반대로 Normal을 기울이면, 면은 평평해도 빛은 파인 것처럼 맺힙니다. 화면 미분으로 기울기를 얻으므로 UV나 Tangent가 필요 없습니다. 지문이 두세 픽셀보다 잘아지는 거리에서는 결을 지웁니다. 지우지 않으면 멀리서 반짝거립니다.'],
        },
      ],
      resources: [CLAYS, FRAME],
      code: [
        { source: CLAY, fn: 'thumbPrint', note: 'Fragment Shader: 자국의 높이입니다.' },
        { source: SURFACE, fn: 'surfaceBump', note: 'Fragment Shader: 높이로 Normal을 기울입니다.' },
      ],
      related: [MIKKELSEN],
    },
    {
      id: 'light',
      title: 'Area Light와 PBR',
      text: ['작업등 하나가 장면을 비춥니다. 가까운 곳은 밝고 멀어질수록 빠르게 어두워져, 등이 세트 바로 옆에 있다는 것이 보입니다. 푸른 뒷빛과 옅은 둘레 빛은 어두운 쪽의 윤곽만 살립니다.'],
      before: base,
      after: lamp,
      why: [
        {
          title: '빛은 거리에 따라 얼마나 줄어드나',
          formula: [tex`E = L \, \frac{\max(\mathbf{n}_L \cdot (-\mathbf{l}), 0)}{d^2 + s^2}`],
          symbols: [
            { tex: 'd^2', code: 'let d2', means: '등까지 거리의 제곱' },
            { tex: 's', code: 'let size', means: '빛을 내는 판의 크기 0.25' },
            { tex: tex`\mathbf{n}_L`, code: 'frame.panelNormal[i].xyz', means: '갓이 향한 쪽' },
            { tex: 'L', code: 'frame.panelColor[i].rgb', means: '전구의 색과 세기' },
          ],
          text: ['점에서 나온 빛은 거리의 제곱으로 퍼집니다. 그대로 쓰면 등에 닿을 듯한 곳에서 무한히 밝아집니다. 전구에는 크기가 있어 실제로는 그렇게 되지 않으므로, 크기의 제곱을 더해 위끝을 만듭니다. 넓은 판을 정확히 적분하지 않고 한 점으로 어림한 식입니다.'],
        },
        {
          title: '표면은 빛을 어떻게 되돌려 보내나',
          formula: [tex`L_o = \left( (1 - F)(1 - m) \frac{c}{\pi} + \frac{D \, G \, F}{4 \, (n \cdot v)(n \cdot l)} \right) \pi \, E \, (n \cdot l)`],
          symbols: [
            { tex: 'D', code: 'let D', means: 'GGX. 미세한 면이 반사하는 쪽을 향한 정도' },
            { tex: 'G', code: 'let G', means: '미세한 면끼리 가리는 정도' },
            { tex: 'F', code: 'let Fr', means: 'Fresnel. 비스듬할수록 커지는 반사율' },
            { tex: 'c', code: 'base', means: 'Base Color' },
          ],
          text: ['점토는 Roughness가 커서 반짝임이 넓고 흐리게 퍼지고, 갓과 쇠 팔은 작아서 좁고 또렷합니다. 같은 식 하나로 두 재질이 갈립니다. 끝에 π를 곱한 것은 세기 1인 빛이 정면에서 Base Color를 그대로 보이게 하려는 단위의 약속입니다.'],
        },
      ],
      resources: [CLAYS, FRAME, { label: 'clay youth image *', use: 'read', holds: '청년의 Base Color와 Normal Map' }, COLOR],
      code: [
        { source: PBR, fn: 'panelHit', note: 'Fragment Shader: 등에서 온 빛의 방향과 세기입니다.' },
        { source: PBR, fn: 'pbrDirect', note: 'Fragment Shader: Cook-Torrance 식입니다.' },
      ],
      related: [KARIS, WALTER],
    },
    {
      id: 'shadow',
      title: 'Perspective Shadow Map',
      text: ['작업등 자리에 카메라를 놓고 장면을 한 번 더 그려 Depth만 남깁니다. 화면을 칠할 때 그 Depth보다 멀리 있는 점은 무언가에 가려진 것이므로 등의 빛을 뺍니다.'],
      before: lamp,
      after: shadow,
      buffers: [shot('shadow-view', '등의 빛이 닿는 몫')],
      why: [
        {
          title: '가려졌는지 어떻게 아나',
          formula: [tex`V = \frac{1}{4} \sum_{k=1}^{4} \left[ \, z - b \le \text{map}(\mathbf{u} + \mathbf{o}_k) \, \right]`],
          symbols: [
            { tex: 'z - b', code: 'let depth', means: '등에서 본 이 점의 Depth에서 치우침을 뺀 값' },
            { tex: tex`\mathbf{u}`, code: 'let uv', means: '등의 화면에서 이 점의 자리' },
            { tex: tex`\text{map}`, code: 'panelShadowMap', means: '등에서 본 가장 가까운 Depth' },
          ],
          text: [
            '해와 달리 등은 가까이 있어 빛이 부챗살처럼 퍼집니다. 그래서 Orthographic이 아니라 화각 105°의 Perspective로 그립니다. 등을 가까이 끌면 그림자가 커지는 것도 여기서 나옵니다.',
            '비교한 결과 넷을 평균하면(PCF) 계단진 가장자리가 부드러워집니다. 견주기 전에 점을 Normal 쪽으로 조금 밀어, 면이 저 자신을 가리는 줄무늬를 막습니다.',
          ],
        },
      ],
      resources: [
        { label: 'panel shadow maps', use: 'both', holds: '작업등에서 본 Depth' },
        { label: 'panel shadow uniforms', use: 'read', holds: '작업등의 View Projection 행렬과 치우침' },
        { label: 'frame uniforms panel shadow 0', use: 'read', holds: 'Shadow Map을 그릴 때의 카메라' },
        { label: 'bone matrices', use: 'read', holds: '그림자도 같은 자세로 그린다' },
        COLOR,
      ],
      code: [{ source: ASSEMBLY, fn: 'panelShadow', note: 'Fragment Shader: Depth 넷과 견줍니다.' }],
      related: [PCF],
    },
    {
      id: 'occlusion',
      title: 'Screen Space Ambient Occlusion',
      text: ['물건이 바닥에 닿은 틈, 책 사이, 옷 주름처럼 좁은 곳을 조금 어둡게 합니다. 작은 그늘이 생기면 물건이 떠 보이지 않고 제자리에 놓여 보입니다.'],
      before: shadow,
      after: occlusion,
      buffers: [shot('occlusion-view', 'SSAO만')],
      why: [
        {
          title: '얼마나 막혔는지 어떻게 재나',
          formula: [tex`A = \left( 1 - \frac{1}{N} \sum_{i=1}^{N} \left[ \, z_i + b \le z_{scene} \, \right] \rho_i \right)^p`],
          symbols: [
            { tex: 'N', code: 'SAMPLES', means: '반구에 흩은 점의 수 16' },
            { tex: 'z_i', code: 's.z', means: '흩은 점의 뷰 공간 Depth' },
            { tex: 'z_{scene}', code: 'let sceneZ', means: '그 자리에 실제로 보이는 면의 Depth' },
            { tex: tex`\rho_i`, code: 'let range', means: '멀리 떨어진 다른 물체를 덜 세는 무게' },
            { tex: 'p', code: 'params.power', means: '어두운 곳을 더 눌러 주는 지수' },
          ],
          text: [
            'Depth에서 이 점의 자리와 Normal을 되살리고, Normal 쪽 반구 안에 점 열여섯을 흩습니다. 그 점이 장면의 면보다 뒤에 있으면 무언가에 파묻힌 것이니 막힌 것으로 셉니다. 막힌 점이 많을수록 구석입니다.',
            '열여섯은 적어서 무늬가 생깁니다. 4×4 픽셀마다 점들을 다른 각도로 돌리고, 다음 Pass가 같은 4×4로 흐려 무늬를 지웁니다. 흐릴 때 Depth가 다른 이웃은 덜 섞어 물체의 가장자리를 지킵니다.',
            '화면에 보이는 Depth만 쓰므로 가려진 물체는 알지 못합니다. 대신 장면이 아무리 복잡해도 비용이 같습니다.',
          ],
        },
      ],
      resources: [
        DEPTH_READ,
        { label: 'ssao.gather params', use: 'read', holds: '투영 행렬, 반지름, 치우침, 지수' },
        { label: 'ssao occlusion', use: 'write', holds: '막힌 정도(R)와 Depth(GB). 화면의 반 크기' },
        { label: 'ssao blurred', use: 'write', holds: '흐린 결과' },
        { label: 'post ssao', use: 'write', holds: '색에 곱한 결과' },
      ],
      code: [{ source: SSAO, from: 'var occluded = 0.0;', to: 'let seen = mix(', note: 'Fragment Shader: 반구의 점을 Depth와 견줍니다.' }],
      related: [LEARN_SSAO],
    },
    {
      id: 'focus',
      title: 'Depth of Field',
      text: ['청년이 있는 거리에 초점을 맞추고 앞뒤를 흐립니다. 뒤쪽 책상과 앞쪽 작업등이 뭉개지면서, 작은 물건을 가까이서 찍은 사진처럼 보입니다.'],
      before: occlusion,
      after: focus,
      why: [
        {
          title: '왜 흐려지면 작아 보이나',
          formula: [tex`w = A \left( \max \left( \frac{1}{z_{far}} - \frac{1}{z}, 0 \right) + \max \left( \frac{1}{z} - \frac{1}{z_{near}}, 0 \right) \right) , \quad c = c_{max} \left( 1 - e^{-w / c_{max}} \right)`],
          symbols: [
            { tex: tex`\frac{1}{z}`, code: 'let diopter', means: '거리의 역수' },
            { tex: tex`\frac{1}{z_{far}}`, code: 'params.focus.x', means: '초점이 맞는 구간의 먼 끝' },
            { tex: 'A', code: 'params.aperture', means: '조리개. 클수록 더 흐려진다' },
            { tex: 'c', code: 'let radius', means: 'Circle of Confusion의 반지름' },
          ],
          text: [
            '렌즈에서 한 점이 번지는 크기는 거리의 차이가 아니라 거리의 역수의 차이에 비례합니다. 산처럼 먼 것끼리는 역수가 거의 같아 모두 또렷하고, 손바닥만 한 물건은 몇 cm 차이로도 크게 흐려집니다. 눈은 이 경험으로 크기를 짐작하므로, 흐림을 크게 주면 장면이 미니어처로 읽힙니다.',
            '흐림이 최대치에서 뚝 멈추면 그 자리에 테가 보입니다. 지수로 부드럽게 다가가게 했습니다.',
          ],
        },
        {
          title: '흐린 것이 또렷한 것을 물들이지 않게',
          text: ['픽셀 둘레의 원판에서 색을 모으되, 각 표본이 자기 번짐 원의 넓이만큼 빛을 나눠 준다고 보고 무게를 줍니다. 뒤에 있는 흐린 색은 앞의 또렷한 것 위로 넘어오지 못합니다. 반 크기로 줄여 모은 뒤 원래 화면과 섞어 비용을 줄입니다.'],
        },
      ],
      resources: [
        DEPTH_READ,
        { label: 'post ssao', use: 'read', holds: '앞 단계의 색' },
        { label: 'depthOfField small', use: 'both', holds: '반으로 줄인 색과 번짐 크기(A)' },
        { label: 'depthOfField tiles', use: 'both', holds: '칸마다 앞쪽에서 가장 크게 번지는 크기' },
        { label: 'depthOfField blurred', use: 'both', holds: '원판으로 모은 색' },
        { label: 'scene color', use: 'write', holds: '또렷한 색과 흐린 색을 섞은 결과' },
      ],
      code: [
        { source: FOCUS_COMMON, fn: 'circleAt', note: 'Fragment Shader: 번짐의 크기입니다.' },
        { source: FOCUS, from: 'let spread = select(', to: 'total += w;', note: 'Fragment Shader: 원판에서 색을 모으는 무게입니다.' },
      ],
      related: [DOF_SURVEY, JIMENEZ],
    },
    {
      id: 'bloom',
      title: 'Bloom',
      text: ['전구가 비추는 갓의 테두리와 하얀 창틀처럼 아주 밝은 곳의 빛을 둘레로 번지게 합니다. 화면의 밝기에는 위끝이 있어, 번짐이 있어야 그보다 밝다는 느낌이 납니다.'],
      before: focus,
      after: final,
      why: [
        {
          title: '넓은 번짐을 어떻게 싸게 만드나',
          formula: [tex`U_i = D_i + \text{tent}(U_{i+1}) , \quad C' = C + \frac{k}{n} \, U_0`],
          symbols: [
            { tex: 'D_i', code: 'baseAt(uv)', means: '반씩 줄여 온 그림의 i번째 단' },
            { tex: tex`\text{tent}(U_{i+1})`, code: 'tent / 16.0', means: '한 단 작은 그림을 3×3 Tent Filter로 키운 것' },
          ],
          text: ['화면 폭의 10분의 1을 번지게 하려면 픽셀마다 수백 번을 읽어야 합니다. 반씩 여러 번 줄인 그림에서는 이웃 픽셀 하나가 원래의 수십 픽셀이므로, 작은 필터만으로 넓게 번집니다. 작은 단부터 키우며 더하면 가운데는 진하고 멀리는 옅은 번짐이 됩니다.'],
        },
      ],
      resources: [
        { label: 'scene color', use: 'read', holds: '앞 단계의 색' },
        { label: 'bloom down *', use: 'both', holds: '반씩 줄인 그림 다섯 단' },
        { label: 'bloom up *', use: 'both', holds: '키우며 더한 그림' },
      ],
      code: [{ source: BLOOM, from: 'let tent = tap(uv, 0.0, 0.0) * 4.0', to: 'return vec4f(baseAt(uv)', note: 'Fragment Shader: 작은 단을 키워 더합니다.' }],
      related: [PHYS_BLOOM, JIMENEZ],
    },
  ],
  credits: [],
};
