import { assetUrl, type AssetId } from '../../../lib/assets/assetUrl';
import type { TechPage, TechShot, TechSource } from '../../../lib/techPage';
import gi from '../../../lib/gi/gi.wgsl.ts?raw';
import assembly from '../../../lib/render/shaderAssembly.ts?raw';
import bloom from '../../../lib/shading/post/gpu/bloom.ts?raw';
import hdrCamera from '../../../lib/shading/post/gpu/hdrCamera.ts?raw';
import color from '../../../lib/shading/wgsl/color.wgsl?raw';
import pbr from '../../../lib/shading/wgsl/pbr.wgsl?raw';
import pbrMaterial from '../../../lib/shading/wgsl/pbrMaterial.wgsl?raw';
import atmosphere from '../../../lib/sky/atmosphere.ts?raw';
import skyTable from '../../../lib/sky/skyTable.ts?raw';
import geometry from '../../../lib/geometry/geometry.ts?raw';
import voxelScene from '../../../lib/gi/voxelScene.ts?raw';
import imageTexture from '../../../lib/gpu/imageTexture.ts?raw';
import rainTypes from '../graphics/gpu/rainTypes.ts?raw';
import sponzaScene from '../graphics/gpu/sponzaGpuScene.ts?raw';
import type { SponzaStageId } from '../stages';
import gpu from './gpu.json';
import { AMANATIDES, DDGI, HILLAIRE, JARZYNSKI, JIMENEZ, KARIS, LAGARDE, NARKOWICZ, PCF, RAMAMOORTHI, SCHULER, THREE_AGX, WALTER } from './references';

/** 그림은 `tools/tech/capture.mjs`가 같은 단계 주소를 실제로 그려 찍은 것이다 */
const shot = (stage: SponzaStageId, label: string): TechShot => ({ stage, label, src: assetUrl(`tech/sponza/${stage}` as AssetId) });

const source = (path: string, text: string): TechSource => ({ path, text });
const GI = source('src/lib/gi/gi.wgsl.ts', gi);
const ASSEMBLY = source('src/lib/render/shaderAssembly.ts', assembly);
const BLOOM = source('src/lib/shading/post/gpu/bloom.ts', bloom);
const HDR_CAMERA = source('src/lib/shading/post/gpu/hdrCamera.ts', hdrCamera);
const COLOR = source('src/lib/shading/wgsl/color.wgsl', color);
const PBR = source('src/lib/shading/wgsl/pbr.wgsl', pbr);
const PBR_MATERIAL = source('src/lib/shading/wgsl/pbrMaterial.wgsl', pbrMaterial);
const ATMOSPHERE = source('src/lib/sky/atmosphere.ts', atmosphere);
const SKY = source('src/lib/sky/skyTable.ts', skyTable);
const GEOMETRY = source('src/lib/geometry/geometry.ts', geometry);
const IMAGE_TEXTURE = source('src/lib/gpu/imageTexture.ts', imageTexture);
const VOXELS = source('src/lib/gi/voxelScene.ts', voxelScene);
const SCENE = source('src/content/sponza/graphics/gpu/sponzaGpuScene.ts', sponzaScene);
const RAIN = source('src/content/sponza/graphics/gpu/rainTypes.ts', rainTypes);

const base = shot('base', 'Base Color');
const sun = shot('sun', 'Shadow 없는 Direct Light');
const shadow = shot('shadow', 'Shadow Map');
const sky = shot('sky', 'Sky Light');
const occlusion = shot('occlusion', 'Sky Visibility');
const bounced = shot('gi', 'Realtime GI');
const camera = shot('camera', 'HDR Camera');
const final = shot('bloom', 'Bloom');
const tex = String.raw;

export const sponzaTech: TechPage = {
  content: 'sponza',
  title: 'Sponza',
  intro: [
    '한 프레임을 열 단계로 나눠, 단계마다 그때까지의 화면과 셰이더, 그 식을 쓰면 왜 그런 화면이 나오는지를 보입니다. 그림은 모두 이 사이트의 WebGPU 렌더러에서 뒤 단계를 끄거나 중간 버퍼를 꺼내 찍은 것입니다.',
    '1~7단계는 밝기 차이가 그대로 보이도록 Exposure를 고정하고 ACES로 Tone Mapping했습니다. Auto Exposure는 8단계에서 켜집니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: 'Pipeline을 먼저 맡긴다',
      where: 'CPU → GPU',
      when: '모델을 받는 동안 한 번',
      text: [
        'WGSL을 GPU 명령으로 컴파일하는 일은 오래 걸립니다. 모델(21 MB)을 내려받는 동안, 점으로 접은 삼각형에 앞으로 쓸 재질 변형 세 가지를 입혀 장면에 넣어 둡니다. createRenderPipelineAsync가 기다리는 동안 뒤에서 컴파일하므로 화면이 멈추지 않습니다. GI의 Compute Pipeline도 이때 맡깁니다.',
      ],
      code: [{ source: SCENE, from: 'for (const defines of WARM_VARIANTS)', to: 'this.warmUp.add(mesh);', note: '모델이 오기 전에 Pipeline을 만들게 하는 메시입니다 (TypeScript).' }],
    },
    {
      title: 'GLB를 읽어 정점을 한 줄로 끼워 넣는다',
      where: 'CPU → GPU',
      when: '한 번. 천만 움직일 때마다',
      text: [
        'GLB의 바이너리 덩어리에서 Position, Normal, UV를 배열로 꺼내고, 정점마다 세 값을 붙여 32 B씩 늘어놓습니다. 정점 하나에 필요한 값이 메모리에 붙어 있어 GPU가 한 번에 읽습니다.',
        '바람에 흔들리는 천은 CPU에서 풉니다. 움직인 천의 정점과 Normal을 다시 쓰고, 그 메시의 Vertex Buffer와 Index Buffer를 통째로 다시 올립니다. 위의 프레임당 양은 거의 다 이 천입니다.',
      ],
      fills: ['mesh * #* vertices', 'mesh * #* indices'],
      code: [{ source: GEOMETRY, from: 'const data = new ctor(count * strideElements);', to: 'return { attributes: layout', note: '속성을 정점마다 끼워 넣습니다 (TypeScript).' }],
    },
    {
      title: '텍스처를 풀고 Mip을 만들어 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: [
        'createImageBitmap으로 GLB 안의 그림 파일을 픽셀로 풀고 copyExternalImageToTexture로 올립니다. Mip은 2D 캔버스에서 반씩 줄여 단계마다 올립니다. 압축을 푼 RGBA라 파일보다 훨씬 커지고, 올리는 양의 대부분이 여기서 나옵니다.',
        'Base Color도 rgba8unorm으로 올리고 셰이더에서 Linear로 풉니다. Normal과 Roughness는 색이 아니라 수라서 풀지 않습니다.',
      ],
      fills: ['sponza image *'],
      code: [{ source: IMAGE_TEXTURE, from: 'private upload(): void {', to: '  }', note: '그림과 Mip을 올립니다 (TypeScript).' }],
    },
    {
      title: '건물을 Voxel로 바꾼다',
      where: 'CPU → GPU',
      when: '모델을 읽은 뒤 한 번',
      text: [
        '삼각형마다 칸의 절반보다 촘촘하게 점을 찍어 지나는 25cm 칸을 채웁니다. 칸에는 그 재질의 평균 색을 8비트씩 담고, 남는 8비트로 벽과 천을 나눕니다. 칸 하나가 4 B라 건물 전체가 2 MB 안에 들어갑니다. 잎은 성겨서 뺍니다.',
        'Probe 버퍼는 CPU가 채우지 않습니다. 빈 채로 만들고 Compute Shader가 첫 프레임들에서 네 번씩, 모두 32번 갱신해 채웁니다.',
      ],
      fills: ['gi voxels', 'gi probes', 'gi probes next'],
      code: [{ source: VOXELS, from: 'addTriangle(a: Vec3', to: '  }', note: '삼각형이 지나는 칸을 채웁니다 (TypeScript).' }],
    },
    {
      title: '하늘 LUT를 푼다',
      where: 'CPU → GPU',
      when: '해가 움직일 때',
      text: ['32×20칸마다 대기를 걸으며 하늘의 밝기를 구해 Storage Buffer에 씁니다. 같은 표에서 해의 색과 Sky Light도 나와 frame uniforms로 갑니다. 640칸뿐이라 CPU로 충분합니다.'],
      fills: ['sky table'],
    },
    {
      title: '움직이지 않는 Depth를 그려 둔다',
      where: 'GPU',
      when: '하늘 가림은 처음에, Shadow Map은 해나 천이 움직일 때',
      text: ['CPU가 올린 정점으로 GPU가 16방향의 Depth와 해의 Depth를 그립니다. 천이 흔들리는 동안에도 Shadow Map은 0.1초에 한 번만 다시 그립니다.'],
      fills: ['sky occlusion maps', 'sun shadow map'],
    },
    {
      title: '프레임마다 Uniform을 쓴다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['카메라 행렬과 빛, 재질 값은 지난번에 쓴 값과 비교해 바뀐 자리만 올립니다. 물체의 월드 행렬은 화면에 보이는 물체 것만 모아 프레임마다 다시 씁니다.'],
      fills: ['frame uniforms', 'object uniforms', 'material sponza material *'],
    },
  ],
  stages: [
    {
      id: 'base',
      title: 'Geometry와 Base Color',
      text: ['메시를 그리고 Base Color 텍스처를 입힙니다. 아직 라이팅이 없어 돌과 천이 어디서나 같은 밝기입니다.'],
      before: shot('geometry', 'Geometry Normal'),
      after: base,
      why: [
        {
          title: '왜 텍스처를 Linear로 풀어서 쓰나',
          formula: [tex`C_{\text{linear}} = \left( \frac{C + 0.055}{1.055} \right)^{2.4}`],
          symbols: [{ tex: 'C', code: 'c', means: '텍스처에 저장된 sRGB 값. 0.04045보다 어두우면 12.92로 나누기만 한다' }],
          text: [
            '눈은 어두운 쪽의 차이에 더 민감합니다. 그래서 sRGB는 8비트를 어두운 톤에 더 많이 나눠 줍니다. 저장된 0.5는 실제 빛의 양으로는 약 0.21입니다.',
            '빛은 양을 더하고 곱해야 맞습니다. sRGB 값을 그대로 쓰면 빛을 두 배로 해도 화면은 두 배보다 훨씬 밝아지고, 뒤 단계의 라이팅이 모두 어긋납니다. 그래서 읽자마자 Linear로 풀고, 화면에 낼 때만 sRGB로 되돌립니다.',
          ],
        },
      ],
      resources: [
        { label: 'mesh * #* vertices', use: 'read', holds: '정점마다 Position, Normal, UV (32 B)를 한 버퍼에 끼워 넣은 것' },
        { label: 'mesh * #* indices', use: 'read', holds: '삼각형을 이루는 정점 번호' },
        { label: 'object uniforms', use: 'read', holds: '물체마다 월드 행렬. Draw마다 256 B씩 자리를 옮겨 읽는다 (Dynamic Offset)' },
        { label: 'frame uniforms', use: 'read', holds: '카메라 행렬, 해 방향과 색, Sky Light, 시각' },
        { label: 'material sponza material *', use: 'read', holds: '재질마다 Base Color, Roughness, 젖은 정도, Probe 격자 자리' },
        { label: 'sponza image *', use: 'read', holds: 'Base Color, Normal, Metallic-Roughness 텍스처' },
        { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개를 담는 HDR 색' },
        { label: 'scene depth', use: 'both', holds: '가까운 면만 남기는 Depth Test' },
        { label: 'scene color', use: 'write', holds: 'MSAA 표본 네 개를 평균한 화면 (Resolve)' },
      ],
      code: [
        { source: PBR_MATERIAL, from: '  if (MAP) {', to: 'base *= texLinear;', note: 'Base Color 텍스처를 읽어 Linear로 풉니다.' },
        { source: COLOR, fn: 'srgbToLinear', note: 'sRGB를 Linear로 바꾸는 함수입니다.' },
      ],
    },
    {
      id: 'surface',
      title: 'Normal Map과 Roughness',
      text: [
        '벽돌 줄눈과 기둥의 홈은 폴리곤이 아니라 Normal Map입니다. 픽셀마다 Normal을 조금씩 기울여 평평한 면이 울퉁불퉁하게 빛을 받게 합니다.',
        'Roughness와 Metallic은 텍스처 한 장의 G, B 채널에서 읽습니다.',
      ],
      before: shot('geometry', 'Geometry Normal'),
      after: shot('normal', 'Normal Map 적용'),
      buffers: [shot('roughness', 'Roughness (흴수록 거칠다)')],
      why: [
        {
          title: '왜 화면 미분으로 Tangent를 만드나',
          formula: [
            tex`\mathbf{T} = (\mathbf{q}_1 \times \mathbf{N}) \, \Delta u_0 + (\mathbf{N} \times \mathbf{q}_0) \, \Delta u_1`,
            tex`\mathbf{B} = (\mathbf{q}_1 \times \mathbf{N}) \, \Delta v_0 + (\mathbf{N} \times \mathbf{q}_0) \, \Delta v_1`,
          ],
          symbols: [
            { tex: tex`\mathbf{q}_0`, code: 'dpdx(pos)', means: '오른쪽 픽셀까지 월드 위치가 변한 양' },
            { tex: tex`\mathbf{q}_1`, code: 'dpdy(pos)', means: '아래쪽 픽셀까지 월드 위치가 변한 양' },
            { tex: tex`\Delta u_0, \Delta v_0`, code: 'st0', means: '오른쪽 픽셀까지 UV가 변한 양. 아래쪽은 st1' },
            { tex: tex`\mathbf{N}`, code: 'n', means: '보간한 정점 Normal' },
          ],
          text: [
            'Normal Map의 값은 "텍스처의 u, v 방향으로 얼마나 기울었나"입니다. 월드에서 쓰려면 u가 커지는 방향 T와 v가 커지는 방향 B를 알아야 합니다.',
            '이웃 픽셀로 갈 때 위치와 UV가 각각 얼마나 변하는지 알면 거꾸로 T와 B를 풀 수 있습니다. 위 식의 T는 표면을 따라 움직였을 때 u의 변화와 정확히 비례하는 벡터입니다. T를 q₀, q₁과 내적하면 같은 배율의 Δu₀, Δu₁이 나옵니다.',
            '이렇게 하면 정점에 Tangent를 저장하지 않아도 됩니다. 대신 픽셀마다 외적과 미분을 더 계산합니다. 결과 그림에서 평평하던 벽에 벽돌 한 장 한 장의 기울기가 색 차이로 나타납니다.',
          ],
        },
      ],
      resources: [
        { label: 'sponza image *', use: 'read', holds: 'Base Color, Normal, Metallic-Roughness 텍스처' },
        { label: 'mesh * #* vertices', use: 'read', holds: '정점마다 Position, Normal, UV (32 B)를 한 버퍼에 끼워 넣은 것' },
        { label: 'material sponza material *', use: 'read', holds: '재질마다 Base Color, Roughness, 젖은 정도, Probe 격자 자리' },
        { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개를 담는 HDR 색' },
      ],
      code: [
        { source: PBR_MATERIAL, fn: 'perturbNormal', note: 'Cotangent Frame을 만들어 Normal Map을 월드 방향으로 돌립니다.' },
        { source: PBR_MATERIAL, from: '  if (METAL_ROUGH_MAP) {', to: 'n = perturbNormal(n, world, input.uv, mapN);', note: 'Roughness, Metallic, Normal Map을 읽는 부분입니다.' },
      ],
      used: [SCHULER],
    },
    {
      id: 'sun',
      title: 'Direct Light (Cook-Torrance BRDF)',
      text: [
        '해를 향한 면만 밝아집니다. Diffuse와 Specular를 나눠 계산하고, Roughness가 하이라이트의 크기를 정합니다.',
        '아직 무엇이 해를 가리는지 모르기 때문에 지붕 아래 회랑 바닥까지 햇빛이 듭니다.',
      ],
      before: base,
      after: sun,
      why: [
        {
          title: '왜 Cook-Torrance인가',
          formula: [
            tex`L = \left( (1-F)(1-m) \frac{c}{\pi} + \frac{D \, G \, F}{4 (\mathbf{n} \cdot \mathbf{v}) (\mathbf{n} \cdot \mathbf{l})} \right) \pi \, E \, (\mathbf{n} \cdot \mathbf{l})`,
          ],
          symbols: [
            { tex: 'c, m', code: 'base, metallic', means: 'Base Color와 Metallic' },
            { tex: 'D', code: 'let D', means: 'Normal Distribution: 해를 눈 쪽으로 반사할 각도로 놓인 미세면의 밀도' },
            { tex: 'G', code: 'let G', means: 'Geometry: 이웃 미세면에 가리지 않는 비율' },
            { tex: 'F', code: 'Fr', means: 'Fresnel: 흡수되지 않고 표면에서 바로 반사되는 비율' },
            { tex: 'E', code: 'lightColor', means: '햇빛의 색과 세기' },
          ],
          text: [
            '표면을 아주 작은 거울의 모음으로 보는 Microfacet 모델입니다. 거울 하나는 한 방향으로만 반사하므로, 눈에 보이는 반사는 "딱 맞게 기운 거울이 얼마나 있나(D)", "가리지 않았나(G)", "얼마나 반사하나(F)"의 곱이 됩니다.',
            '화면에서 가장 크게 보이는 것은 끝의 n·l입니다. 같은 빛도 비스듬히 받으면 넓은 면에 퍼져 옅어지므로, 바닥은 하얗고 해를 등진 면은 0이 되어 검습니다. F로 반사된 만큼을 Diffuse에서 빼기 때문에 받은 것보다 많은 빛이 나가지 않게 억제됩니다.',
            'π를 곱한 것은 세기 1인 빛이 정면에서 비출 때 Base Color가 그대로 보이게 하는 이 렌더러의 단위입니다.',
          ],
        },
        {
          title: '왜 GGX이고, Roughness가 무엇을 바꾸나',
          formula: [
            tex`D = \frac{\alpha^2}{\pi \left( (\mathbf{n} \cdot \mathbf{h})^2 (\alpha^2 - 1) + 1 \right)^2} , \quad \alpha = \text{roughness}^2`,
            tex`F = F_0 + (1 - F_0) (1 - \mathbf{v} \cdot \mathbf{h})^5`,
          ],
          symbols: [
            { tex: tex`\mathbf{h}`, code: 'normalize(l + v)', means: '해와 눈의 가운데 방향. 미세면이 이쪽을 보면 해가 눈에 비친다' },
            { tex: tex`\alpha^2`, code: 'a2', means: 'Roughness의 네제곱' },
            { tex: 'F_0', code: 'F0', means: '정면 반사율. 돌과 천은 4%, 금속은 Base Color' },
          ],
          text: [
            '미세면이 정확히 h를 보는 자리에서 D는 1/(πα²)입니다. Roughness를 반으로 줄이면 하이라이트의 정점이 16배 밝아지고 그만큼 좁아집니다. Sponza의 돌과 천은 거칠어서 하이라이트가 넓고 옅게 퍼지고, 거의 Diffuse만 보입니다.',
            'GGX는 정점에서 멀어져도 값이 천천히 줄어, 하이라이트 둘레에 옅은 빛무리가 남습니다. 제곱과 나눗셈만으로 계산되는 것도 실시간에 알맞은 점입니다. 이 차이는 돌이 젖어 매끈해지는 10단계에서 크게 드러납니다.',
          ],
        },
      ],
      resources: [
        { label: 'frame uniforms', use: 'read', holds: '카메라 행렬, 해 방향과 색, Sky Light, 시각' },
        { label: 'material sponza material *', use: 'read', holds: '재질마다 Base Color, Roughness, 젖은 정도, Probe 격자 자리' },
        { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개를 담는 HDR 색' },
      ],
      code: [{ source: PBR, fn: 'pbrDirect', note: 'GGX, Smith-Schlick Geometry, Schlick Fresnel로 계산하는 Direct Light입니다.' }],
      used: [NARKOWICZ],
      related: [WALTER, KARIS],
    },
    {
      id: 'shadow',
      title: 'Shadow Map',
      text: [
        '해 쪽에서 본 Depth를 4096×4096 텍스처에 먼저 그려 둡니다. 픽셀을 그릴 때 그 Depth와 비교해, 해와 픽셀 사이에 무엇이 있으면 Direct Light를 끕니다.',
        'Shadow Map은 해가 움직이거나 천이 흔들릴 때만 다시 그립니다.',
      ],
      before: sun,
      after: shadow,
      buffers: [shot('shadow-view', 'Shadow Factor (흰 곳에 해가 닿는다)')],
      why: [
        {
          title: '왜 Depth 비교로 그림자가 나오나',
          text: [
            '해의 자리에서 장면을 보면, 보이는 면이 곧 햇빛이 닿는 면입니다. Shadow Map에는 방향마다 가장 먼저 닿은 면까지의 거리가 들어 있으니, 내 거리가 그보다 멀면 앞에 무언가 있다는 뜻입니다.',
            '픽셀마다 해까지 Ray를 쏘는 대신 장면을 한 번 더 그려 두고 텍스처만 읽으면 됩니다. 그 대가로 그림자의 정밀도가 텍스처 해상도에 묶입니다.',
          ],
        },
        {
          title: '왜 3×3 PCF와 Bias가 필요한가',
          formula: [tex`\text{lit} = \frac{1}{9} \sum_{x=-1}^{1} \sum_{y=-1}^{1} \left[ z - b \le \text{shadowMap}(\mathbf{uv} + s \, (x, y)) \right]`],
          symbols: [
            { tex: 'z', code: 'ndc.z', means: '해에서 본 이 픽셀의 Depth' },
            { tex: 'b', code: 'params.y', means: 'Depth Bias' },
            { tex: 's', code: 'params.w', means: '샘플 간격. 여기서는 1.5 텍셀' },
          ],
          text: [
            '대괄호는 비교가 맞으면 1, 아니면 0입니다. Depth를 먼저 평균하면 기둥과 바닥의 중간이라는, 아무 데도 없는 거리와 비교하게 됩니다. 그래서 비교를 먼저 하고 결과를 평균합니다. 이것이 Percentage-Closer Filtering이고, 계단 모양이던 경계가 부드러워집니다.',
            '텍셀 하나는 바닥의 작은 네모를 거리 하나로 대표합니다. 비스듬한 면에서는 자기 자신이 자기를 가린다고 잘못 판단해 줄무늬(Shadow Acne)가 생깁니다. 비교할 자리를 Normal 쪽으로 3cm 밀고(params.z) Bias를 조금 빼서 막습니다.',
            '번지는 폭이 어디서나 같다는 한계가 있습니다. 실제 그림자는 가리는 물체에서 멀수록 더 흐려집니다.',
          ],
        },
      ],
      resources: [
        { label: 'mesh * #* vertices', use: 'read', holds: '정점마다 Position, Normal, UV (32 B)를 한 버퍼에 끼워 넣은 것' },
        { label: 'mesh * #* indices', use: 'read', holds: '삼각형을 이루는 정점 번호' },
        { label: 'sponza image *', use: 'read', holds: 'Base Color, Normal, Metallic-Roughness 텍스처' },
        { label: 'sun shadow map', use: 'both', holds: '해에서 본 Depth. Shadow Pass가 쓰고 Scene Pass가 비교 Sampler로 읽는다' },
        { label: 'sun shadow uniforms', use: 'read', holds: '월드에서 해의 Clip Space로 가는 행렬, Bias, 텍셀 크기' },
        { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개를 담는 HDR 색' },
      ],
      code: [{ source: ASSEMBLY, fn: 'sunShadow', note: '픽셀을 해의 Clip Space로 옮겨 Depth를 3×3으로 비교합니다.' }],
      related: [PCF],
    },
    {
      id: 'sky',
      title: 'Atmospheric Scattering',
      text: [
        '하늘색은 정해 둔 색이 아니라 공기 분자, 먼지, 오존이 햇빛을 산란하고 흡수하는 양을 푼 결과입니다. 해의 높이가 바뀌면 하늘색, 햇빛 색, Sky Light가 함께 바뀝니다.',
        '이 단계에서는 Sky Light가 막힘없이 들어와 회랑 안까지 푸릅니다.',
      ],
      before: shadow,
      after: sky,
      buffers: [shot('sky-view', '마당에서 올려다본 하늘')],
      why: [
        {
          title: '왜 하늘은 파랗고 저녁 해는 붉은가',
          formula: [tex`\beta_R \propto \frac{1}{\lambda^4} , \quad \beta_R = (5.8, \, 13.6, \, 33.1) \times 10^{-3} \, \text{km}^{-1}`],
          text: [
            '공기 분자의 Rayleigh Scattering은 파장이 짧을수록 훨씬 강합니다. 계산에 쓰는 R, G, B 계수를 보면 파랑이 빨강보다 약 5.7배 많이 산란됩니다.',
            '하늘을 볼 때 눈에 들어오는 것은 옆으로 산란된 빛이라 파랗습니다. 반대로 해에서 곧장 오는 빛은 파랑을 잃고 남은 빛입니다. 해가 낮으면 공기를 훨씬 길게 지나므로 파랑이 거의 다 빠져 붉어집니다. 하늘색과 햇빛 색을 따로 정하지 않아도 같은 식에서 함께 나옵니다.',
          ],
        },
        {
          title: '빛을 어떻게 모으나',
          formula: [
            tex`\Delta L = T \, S \, \frac{1 - e^{-\sigma \Delta t}}{\sigma} , \quad T \leftarrow T \, e^{-\sigma \Delta t}`,
            tex`S = T_{\text{sun}} (\sigma_R \, p_R + \sigma_M \, p_M) + \Psi_{ms} (\sigma_R + \sigma_M)`,
          ],
          symbols: [
            { tex: tex`\sigma`, code: 'ext', means: 'Extinction: 1km를 지날 때 산란·흡수로 잃는 정도' },
            { tex: 'T', code: 'through[c]', means: '눈까지 살아서 오는 비율 (Transmittance)' },
            { tex: tex`T_{\text{sun}}`, code: 'lit[c]', means: '해에서 이 자리까지 살아서 오는 비율' },
            { tex: tex`\sigma_R, \sigma_M`, code: 'scatterR', means: '공기 분자와 먼지(scatterM)의 산란 계수' },
            { tex: 'p_R, p_M', code: 'rayleighPhase', means: 'Phase Function: 해와 이루는 각에 따라 어느 쪽으로 산란하나. 먼지는 miePhase' },
            { tex: tex`\Psi_{ms}`, code: 'ms[c]', means: 'Multiple Scattering: 두 번 이상 산란한 빛' },
          ],
          text: [
            '보는 방향으로 대기를 14구간으로 나눠 걸으며(Ray Marching), 구간마다 산란되어 들어온 빛을 더하고 지나온 만큼 T를 줄입니다. S에 구간 길이만 곱하지 않고 구간 안에서 줄어드는 것까지 적분한 값을 곱하기 때문에, 구간이 14개뿐이어도 밝기가 크게 어긋나지 않습니다.',
            '여러 번 산란한 빛을 끝까지 쫓으면 너무 느립니다. Hillaire의 방법은 한 번 더 산란할 때 돌아오는 비율 f를 구해 1 + f + f² + … = 1/(1 − f)로 한 번에 더합니다. 이 항이 없으면 지평선 쪽 하늘과 저녁 하늘이 실제보다 어둡습니다.',
          ],
        },
        {
          title: '왜 LUT에 담고, 어떻게 Sky Light가 되나',
          formula: [tex`E(\mathbf{n}) = \text{ground} \, (1 - w) + \text{sky} \, w , \quad w = \frac{\mathbf{n} \cdot \mathbf{up} + 1}{2}`],
          symbols: [{ tex: 'w', code: 'hemiN', means: '면이 향한 반구에서 하늘이 차지하는 비율 (Cosine 가중)' }],
          text: [
            '하늘은 해가 움직일 때만 바뀌므로, 그때만 CPU에서 32×20 LUT를 다시 풀고 셰이더는 읽기만 합니다. 칸 번호에 제곱근을 써서, 색이 급하게 변하는 해 둘레와 지평선에 칸을 몰아 줍니다.',
            '면이 받는 빛은 하늘과 땅을 두 색으로 보는 Hemisphere Ambient입니다. 밝기가 고른 하늘 아래에서 기울어진 면이 받는 비율을 적분하면 정확히 (1 + cosθ)/2라서, 위를 보는 바닥은 하늘색을 다 받고 벽은 반만 받습니다. 가리는 건물은 계산에 없어 회랑 안까지 푸르고, 이것을 다음 단계가 고칩니다.',
          ],
        },
      ],
      resources: [
        { label: 'sky table', use: 'read', holds: '32×20 LUT. 칸마다 하늘의 밝기 (vec4f)' },
        { label: 'material sponza sky', use: 'read', holds: '구름 색과 구름이 덮은 정도' },
        { label: 'sphere vertices', use: 'read', holds: '하늘을 칠할 구' },
        { label: 'sphere indices', use: 'read', holds: '구의 삼각형' },
        { label: 'frame uniforms', use: 'read', holds: '카메라 행렬, 해 방향과 색, Sky Light, 시각' },
        { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개를 담는 HDR 색' },
      ],
      code: [
        { source: ATMOSPHERE, from: 'const ext = extinction(m, c);', to: 'through[c] *= step;', note: 'LUT를 채우는 CPU 코드(TypeScript)에서 한 구간의 빛을 모으는 부분입니다.' },
        { source: SKY, fn: 'skyRadiance', note: '보는 방향을 LUT 좌표로 바꿔 둘레 네 칸을 Bilinear로 섞습니다.' },
        { source: PBR, fn: 'pbrAmbient', note: 'Hemisphere Ambient입니다.' },
      ],
      used: [HILLAIRE],
    },
    {
      id: 'occlusion',
      title: 'Sky Visibility',
      text: [
        '지붕 아래에서는 하늘이 거의 보이지 않으니 Sky Light도 줄어야 합니다. 하늘 쪽 16방향에서 본 Depth를 512×512 텍스처로 한 번 그려 두고, 픽셀마다 몇 방향이 트였는지 봅니다.',
        '회랑은 어두워지고 마당에는 Sky Light가 남습니다. 다만 벽과 바닥에서 튕겨 온 빛이 없어 그늘이 지나치게 검습니다.',
      ],
      before: sky,
      after: occlusion,
      buffers: [shot('occlusion-view', 'Sky Visibility')],
      why: [
        {
          title: '왜 방향마다 Cosine을 곱해 평균하나',
          formula: [tex`V(\mathbf{n}) = \frac{\sum_{i=1}^{16} s_i \, \max(\mathbf{n} \cdot \mathbf{\omega}_i, 0)}{\sum_{i=1}^{16} \max(\mathbf{n} \cdot \mathbf{\omega}_i, 0)}`],
          symbols: [
            { tex: 's_i', code: 'seen', means: 'i번째 방향으로 하늘이 보이면 1, 막히면 0' },
            { tex: tex`\mathbf{\omega}_i`, code: 'occlusionData.directions[i]', means: 'i번째 하늘 방향' },
            { tex: tex`\max(\mathbf{n} \cdot \mathbf{\omega}_i, 0)`, code: 'let w', means: '그 방향의 빛이 이 면을 밝히는 정도' },
          ],
          text: [
            '3단계의 n·l과 같은 이유입니다. 바닥에는 머리 위 하늘이 지평선 쪽 하늘보다 큰 몫을 하므로, 단순히 트인 방향의 수를 세면 틀립니다. Cosine으로 가중하면 Sky Light에 곱할 비율이 됩니다.',
            '16방향을 모두 비추는 Shadow Map이라고 볼 수 있습니다. 건물이 움직이지 않아 처음 한 번만 그리면 되고, 화면에 보이는 것만 아는 SSAO와 달리 화면 밖의 지붕이 가리는 것도 압니다.',
            '방향이 16개뿐이라 값이 뚝뚝 끊길 수 있습니다. 하늘빛은 넓은 곳에서 오는 부드러운 빛이라 햇빛 그림자보다 덜 거슬리지만, 천 틈처럼 좁은 곳에서는 얼룩이 생깁니다.',
          ],
        },
      ],
      resources: [
        { label: 'mesh * #* vertices', use: 'read', holds: '정점마다 Position, Normal, UV (32 B)를 한 버퍼에 끼워 넣은 것' },
        { label: 'mesh * #* indices', use: 'read', holds: '삼각형을 이루는 정점 번호' },
        { label: 'sky occlusion maps', use: 'both', holds: '하늘 16방향에서 본 Depth. 층마다 한 방향이다' },
        { label: 'sky occlusion uniforms', use: 'read', holds: '방향마다의 행렬과 방향 벡터' },
        { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개를 담는 HDR 색' },
      ],
      code: [{ source: ASSEMBLY, fn: 'skyVisibility', note: '방향마다 가렸는지 보고 Cosine 가중 평균을 냅니다.' }],
    },
    {
      id: 'gi',
      title: 'Realtime GI',
      text: [
        '햇빛을 받은 바닥과 커튼에서 튕긴 빛이 회랑을 채웁니다. 왼쪽 벽이 붉은 것은 빨간 커튼을 지나온 빛입니다.',
        '건물을 25cm Voxel로 바꿔 두고, 1m마다 놓은 Probe에서 Ray를 32개씩 쏩니다. 해가 움직이면 다시 쏘고, 값이 가라앉으면 쉽니다.',
      ],
      before: occlusion,
      after: bounced,
      buffers: [shot('gi-view', '튕겨 온 빛만 (Indirect Diffuse)')],
      why: [
        {
          title: '한 번에 한 번만 튕기는데 왜 회랑 깊숙이까지 밝아지나',
          formula: [tex`L_{\text{new}} = \rho \, (E_{\text{sun}} + E_{\text{sky}} + E_{\text{before}})`, tex`P \leftarrow P + (L_{\text{new}} - P) \, k`],
          symbols: [
            { tex: tex`\rho`, code: 'hit.color', means: 'Ray가 닿은 면의 색' },
            { tex: tex`E_{\text{sun}}`, code: 'gi.sunLight * toward', means: '닿은 자리에서 해로 Ray를 한 번 더 쏴, 보이면 더하는 햇빛' },
            { tex: tex`E_{\text{before}}`, code: 'around_.bounce', means: '지난번 Probe가 담고 있던 빛' },
            { tex: 'k', code: 'gi.blend', means: '새 값을 섞는 비율' },
          ],
          text: [
            '지난번 결과를 다시 빛으로 쓰는 것이 핵심입니다. 첫 번째 갱신에는 한 번 튕긴 빛, 두 번째에는 두 번 튕긴 빛이 들어가, 반복할수록 여러 번 튕긴 빛이 쌓입니다. 튕길 때마다 ρ가 곱해져 줄어드니 끝없이 밝아지지 않고 한 값으로 가라앉습니다.',
            '빨간 커튼에서 튕긴 빛에는 커튼 색이 곱해지므로 그 빛을 받은 벽도 붉어집니다. 이 Color Bleeding은 따로 만든 효과가 아니라 식의 결과입니다.',
            'Ray 32개로는 잡음이 많습니다. 갱신할 때마다 방향을 돌려 쏘고 k를 줄여 가며 평균해, 최대 96번이면 Probe 하나가 약 3,000개의 Ray를 본 셈이 됩니다. 눈에 띄는 밝기를 위해 튕길 때의 면 색을 2.5배 밝히고(gi.lift) 결과를 1.6배 하는 것은 실제와 다른 조정입니다. 모델 텍스처의 돌이 실제 석회암보다 어둡기 때문입니다.',
          ],
        },
        {
          title: '왜 Voxel DDA로 Ray를 쏘나',
          formula: [tex`t_{\text{next}} = \min(t_x, t_y, t_z) , \quad t_a \leftarrow t_a + \frac{1}{|d_a|}`],
          symbols: [
            { tex: 't_x, t_y, t_z', code: 'next', means: '축마다 다음 Voxel 경계까지의 거리' },
            { tex: tex`\frac{1}{|d_a|}`, code: 'each', means: '그 축으로 한 칸 가는 데 드는 거리' },
          ],
          text: [
            '세 축 가운데 가장 가까운 경계로 넘어가기를 되풀이합니다. Ray가 지나는 Voxel을 빠짐없이 한 번씩만 들르므로, 일정한 간격으로 걸을 때처럼 얇은 벽을 건너뛰어 빛이 새지 않습니다.',
            '삼각형 대신 Voxel을 쓰면 하드웨어 Ray Tracing 없이 Compute Shader만으로 됩니다. 대신 25cm보다 작은 모양은 빛에 나타나지 않습니다.',
          ],
        },
        {
          title: '왜 네 숫자로 방향을 기억하고, 왜 검은 얼룩이 생기나',
          formula: [tex`E(\mathbf{n}) = \max(c_0 + 2 \, \mathbf{c}_1 \cdot \mathbf{n}, \, 0)`],
          symbols: [
            { tex: tex`c_0, \mathbf{c}_1`, code: 'red', means: '모든 방향 빛의 평균, 빛 × 방향의 평균. 색마다 네 숫자 (Spherical Harmonics L1)' },
            { tex: tex`(1, \, 2 \mathbf{n})`, code: 'vec4f(1.0, 2.0 * n)', means: 'Cosine 가중 적분을 L1으로 푼 계수' },
          ],
          text: [
            'Diffuse 면은 반구 전체의 빛을 넓게 섞어 받으므로 세밀한 방향 정보가 거의 쓰이지 않습니다. 그래서 평균 하나와 기울기 하나만 담아도 부드러운 GI에는 대체로 충분하고, 읽을 때는 내적 한 번이면 됩니다.',
            '한계는 빛이 한쪽에서만 몰려올 때 나타납니다. 모든 빛이 바로 아래에서 온다면 c₁의 길이가 c₀와 같아져, 위를 보는 면의 값이 c₀ − 2c₀ = −c₀이 됩니다. 실제로는 0이어야 할 자리가 음수가 되는 것입니다. 햇빛이 강한 바닥 바로 위의 Probe가 이런 경우라서, 0으로 자른 자리가 버퍼 그림 바닥의 검은 얼룩으로 보입니다.',
          ],
        },
      ],
      resources: [
        { label: 'gi voxels', use: 'read', holds: '25cm 칸마다 u32 하나. 아래 24비트는 면의 색, 위 8비트는 벽인지 천인지 (Compute)' },
        { label: 'gi step *', use: 'read', holds: '이번 갱신의 해, 하늘빛, Ray 방향을 돌릴 번호 (Compute)' },
        { label: 'gi probes', use: 'both', holds: 'Probe마다 SH L1 계수. Compute가 지난 값을 읽고, Fragment Shader가 여덟 Probe를 섞는다' },
        { label: 'gi probes next', use: 'write', holds: '새로 잰 Probe. 다 쓰면 gi probes로 복사한다' },
        { label: 'material sponza material *', use: 'read', holds: '재질마다 Base Color, Roughness, 젖은 정도, Probe 격자 자리' },
        { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개를 담는 HDR 색' },
      ],
      code: [
        { source: GI, fn: 'trace', note: 'Compute Shader: Ray가 Voxel을 한 칸씩 건너며 처음 막히는 자리를 찾습니다. 천은 일부 빛을 물들여 통과시킵니다.' },
        { source: GI, from: 'let toward = max(dot(hit.normal', to: 'light = (light + around_.bounce', note: 'Compute Shader: 닿은 자리의 빛을 모읍니다.' },
        { source: GI, from: 'after[at] = mix(', to: 'after[at + 3u] = mix(', note: 'Compute Shader: 새로 잰 값을 지난 값에 조금씩 섞습니다.' },
        { source: GI, fn: 'giLight', note: 'Fragment Shader: 둘레 여덟 Probe를 섞되, 벽 너머에 있는 Probe는 가중치를 줄여 Light Leaking을 막습니다.' },
      ],
      related: [DDGI, AMANATIDES, RAMAMOORTHI],
    },
    {
      id: 'camera',
      title: 'HDR Camera (Auto Exposure, AgX)',
      text: [
        '여기부터는 Post Processing입니다. 화면의 평균 밝기를 재서 눈이 적응하듯 천천히 Exposure를 맞춥니다.',
        '가장자리는 렌즈처럼 조금 어두워지고(Vignette), 마지막에 AgX가 넓은 밝기를 화면이 낼 수 있는 범위로 옮깁니다.',
      ],
      before: bounced,
      after: camera,
      why: [
        {
          title: '왜 밝기의 log를 평균하나',
          formula: [tex`\text{EV} = \frac{\sum w \, \log_2 Y}{\sum w} , \quad \text{exposure} = 0.18 \times 2^{-\text{EV}} \times 2^{-1}`],
          symbols: [
            { tex: 'Y', code: 'let y', means: '픽셀의 휘도' },
            { tex: 'w', code: 'weight', means: '화면 가운데일수록 큰 가중치' },
            { tex: '0.18', code: 'params.key', means: '평균 밝기를 맞출 중간 회색' },
            { tex: '2^{-1}', code: 'params.compensation', means: 'Exposure Compensation −1 EV' },
          ],
          text: [
            '햇빛 받은 바닥은 회랑보다 훨씬 밝습니다. 값을 그냥 평균하면 조금만 보여도 바닥이 결과를 끌고 가 회랑이 새까매집니다. log를 평균하면 "몇 배 밝은가"를 재는 셈이라, 밝은 곳과 어두운 곳이 고르게 반영됩니다. 눈도 밝기를 차이보다 비율에 가깝게 느낍니다.',
            '−1 EV는 그늘까지 중간 회색으로 끌어올리면 화면이 너무 밝아서 넣은 보정입니다.',
          ],
        },
        {
          title: '왜 노출이 천천히 따라오나',
          formula: [tex`x \leftarrow x + (m - x)(1 - e^{-r \, \Delta t})`],
          symbols: [
            { tex: 'x', code: 'last', means: '지금 적응한 밝기 (EV)' },
            { tex: 'm', code: 'measured', means: '방금 잰 밝기' },
            { tex: 'r', code: 'rate', means: '빠르기. 밝은 곳으로 나갈 때 3, 어두운 곳으로 들어갈 때 1.2' },
          ],
          text: [
            '남은 차이를 매초 같은 비율로 줄이는 식입니다. 처음에는 빠르고 갈수록 느려져 눈의 적응처럼 보입니다. Δt가 지수 안에 있어서 30 FPS든 144 FPS든 같은 시간에 같은 만큼 따라옵니다.',
          ],
        },
        {
          title: '왜 AgX인가',
          formula: [tex`C_{\text{out}} = M_{\text{outset}} \, S \left( \frac{\log_2(M_{\text{inset}} \, C) + 12.47}{16.5} \right)`],
          symbols: [
            { tex: tex`M_{\text{inset}}`, code: 'let inset', means: 'R, G, B를 서로 조금 섞는 행렬' },
            { tex: 'S', code: '15.5 * x4 * x2', means: '어두운 쪽과 밝은 쪽을 눕히는 S자 곡선 (6차 다항식)' },
            { tex: tex`M_{\text{outset}}`, code: 'let outset', means: '섞은 색을 되돌리는 행렬' },
          ],
          text: [
            '화면은 1보다 밝은 색을 낼 수 없습니다. 16.5 EV의 넓은 범위를 log로 눌러 담고 S자 곡선으로 양 끝을 눕히면, 밝은 바닥이 하얗게 잘리지 않고 결이 남습니다.',
            '식에서 Rec.2020 변환, Saturation 조절, 마지막의 2.2 제곱은 줄여 적었습니다. 앞 단계의 ACES 근사식은 채널마다 따로 누릅니다. AgX는 먼저 색을 섞으므로, 빨강이 아주 밝아지면 다른 채널도 함께 올라가 흰색 쪽으로 옅어집니다. 필름의 반응과 비슷한 방식입니다. 같은 빨강 (0.6, 0.03, 0.03)을 두 식에 넣으면 화면 값이 ACES는 (214, 38, 38), AgX는 (201, 80, 70)입니다. 햇빛 받은 커튼이 형광처럼 타지 않는 이유입니다.',
          ],
        },
      ],
      resources: [
        { label: 'post bloom', use: 'read', holds: 'Bloom까지 섞은 HDR 화면' },
        { label: 'hdrCamera meter', use: 'both', holds: '화면을 줄여 잰 log 휘도와 가중치' },
        { label: 'hdrCamera reduce *', use: 'both', holds: '16×16, 4×4, 1×1로 줄인 평균' },
        { label: 'hdrCamera adapt *', use: 'both', holds: '지금 적응한 밝기. 두 장을 번갈아 하나는 읽고 하나는 쓴다' },
        { label: 'hdrCamera.adapt params', use: 'read', holds: '지난 프레임부터 흐른 시간과 적응 빠르기' },
        { label: 'hdrCamera.finish params', use: 'read', holds: '중간 회색, Exposure Compensation, Vignette' },
      ],
      code: [
        { source: HDR_CAMERA, from: 'for (var j = 0; j < 4; j++)', to: 'return vec4f(sum / 16.0 * weight', note: '화면을 64×64로 줄이며 log 휘도를 잽니다. 이것을 1×1까지 줄입니다.' },
        { source: HDR_CAMERA, from: 'let measured = clamp(', to: 'let next = last', note: '지난 값에서 잰 값으로 적응합니다.' },
        { source: HDR_CAMERA, from: 'let ev = clamp(adaptedNearest', to: 'let mapped =', note: '적응한 밝기로 Exposure를 정하고, Vignette를 곱해 Tone Mapping에 넘깁니다.' },
        { source: COLOR, fn: 'agxFilm', note: 'AgX Tone Mapping입니다.' },
      ],
      used: [THREE_AGX],
    },
    {
      id: 'bloom',
      title: 'Bloom',
      text: [
        '밝은 바닥 둘레로 빛이 옅게 번집니다. 화면을 여섯 번 줄였다가(Downsample) 다시 키우며(Upsample) 더한 그림을 섞습니다.',
        '실제 프레임에서는 Bloom이 HDR Camera보다 먼저 돕니다. 여기서는 Tone Mapping한 화면끼리 비교하려고 뒤에 두었습니다. 이 단계까지가 맑은 날의 완성 화면입니다.',
      ],
      before: camera,
      after: final,
      why: [
        {
          title: '왜 여러 크기로 줄였다가 더하나',
          formula: [tex`C_{\text{out}} = C + \frac{0.1}{6} \sum_{i=1}^{6} \text{blur}_i(C)`],
          symbols: [
            { tex: tex`\frac{0.1}{6}`, code: 'values.intensity / levels', means: '전체 세기 10%를 단계 수로 나눈 값' },
            { tex: tex`\text{blur}_i`, code: 'baseAt(uv).rgb + tent', means: '아래 단계를 키워 이 단계에 더하기를 되풀이한 것' },
          ],
          text: [
            '렌즈 안에서 번지는 빛은 가운데가 진하고 멀리까지 옅게 이어집니다. 폭이 하나인 Blur로는 이 모양이 나오지 않습니다. 한 단계 줄일 때마다 번지는 폭이 두 배가 되므로, 여섯 단계를 더하면 좁고 진한 빛과 넓고 옅은 빛이 겹칩니다.',
            '비용도 적습니다. 화면을 가로세로 반씩 줄이면 픽셀은 1/4, 1/16, …이 되어, 모든 단계를 합쳐도 원래 화면의 1/3쯤입니다. 큰 화면에서 같은 폭을 한 번에 흐리려면 픽셀마다 훨씬 여러 번 읽어야 합니다.',
          ],
        },
        {
          title: '왜 13탭이고, 왜 Threshold가 0인가',
          text: [
            '네 픽셀만 평균하며 줄이면 아주 작고 밝은 점이 픽셀 경계를 넘을 때마다 번짐이 깜박입니다. 13자리를 겹쳐 읽으면 점이 움직여도 결과가 부드럽게 이어집니다. 가중치를 모두 더하면 1이라 줄여도 전체 밝기는 그대로입니다.',
            '렌즈는 밝은 빛만 골라 번지게 하지 않습니다. Threshold를 0으로 두면 모든 빛이 같은 비율로 번지고, 주위보다 훨씬 밝은 바닥과 하늘 둘레만 저절로 눈에 띕니다.',
          ],
        },
      ],
      resources: [
        { label: 'scene color', use: 'read', holds: 'MSAA를 푼 HDR 화면' },
        { label: 'bloom down *', use: 'both', holds: '절반씩 줄인 화면 여섯 장' },
        { label: 'bloom up *', use: 'both', holds: '아래 단계를 키워 더한 화면 다섯 장' },
        { label: 'bloom.down params', use: 'read', holds: '읽는 단계의 텍셀 크기' },
        { label: 'bloom.up params', use: 'read', holds: '읽는 단계의 텍셀 크기' },
        { label: 'bloom.composite params', use: 'read', holds: '섞는 세기' },
        { label: 'post bloom', use: 'write', holds: '원래 화면에 번짐을 섞은 결과' },
      ],
      code: [
        { source: BLOOM, from: 'let center = tap(uv, 0.0, 0.0);', to: 'return vec4f(center', note: 'Downsample 한 단계 (13탭)입니다.' },
        { source: BLOOM, from: 'let tent = tap(', to: 'return vec4f(baseAt', note: 'Upsample 한 단계입니다. 아래 단계를 Tent Filter로 키워 더합니다.' },
        { source: BLOOM, from: 'const k = values.intensity / levels', to: 'program: COMPOSITE', note: '마지막에 원래 화면에 섞습니다.' },
      ],
      related: [JIMENEZ],
    },
    {
      id: 'rain',
      title: 'Rain과 Wet Surface',
      text: [
        '비를 켜면 해가 구름에 가리고 돌이 젖습니다. Sky Visibility의 16방향 가운데 곧장 위를 본 Depth를 다시 써서, 지붕이 없는 자리만 젖게 합니다.',
        '바닥에 비친 건물은 Planar Reflection입니다.',
      ],
      before: shot('dry', '맑음'),
      after: shot('rain', '비'),
      buffers: [shot('rain-view', '젖은 뒤의 Roughness (검을수록 매끈하다)')],
      why: [
        {
          title: '왜 색과 Roughness만 바꿔도 젖어 보이나',
          formula: [
            tex`c_{\text{wet}} = c \times \text{mix}(1, \, 0.3, \, s)`,
            tex`r_{\text{wet}} = \text{mix}(\text{mix}(r, \, \min(r, 0.28), \, s), \, 0.04, \, p)`,
          ],
          symbols: [
            { tex: 's', code: 'w.soak', means: '돌이 물을 머금은 정도 0~1' },
            { tex: 'p', code: 'w.puddle', means: '물이 고인 정도 0~1' },
            { tex: '0.3', code: 'material.darken', means: '다 젖은 돌의 밝기 비율' },
            { tex: '0.28', code: 'material.wetRoughness', means: '젖은 돌의 Roughness 상한' },
          ],
          text: [
            '돌이 젖으면 표면 안에서 산란한 빛이 물막에 다시 반사되어 돌로 돌아갑니다. 돌에 더 여러 번 부딪히며 흡수되니 어둡고 색이 진해집니다. 여기서는 그 과정을 계산하지 않고 Base Color에 비율을 곱해 흉내 냅니다.',
            '물은 돌의 오톨도톨한 틈을 메웁니다. Roughness를 낮추면 3단계의 D가 좁고 높아져 넓게 퍼지던 반사가 또렷해집니다. 어두워진 Diffuse와 또렷한 Specular의 대비를 눈은 젖었다고 읽습니다.',
          ],
        },
        {
          title: '빗방울 고리는 어떤 식인가',
          formula: [tex`h = \sin(\phi) \, e^{-0.09 \, \phi^2} (1 - a)^2 , \quad \phi = 38 \, (d - 0.3 \, a)`],
          symbols: [
            { tex: 'a', code: 'age', means: '방울이 떨어진 뒤 지난 정도 0~1' },
            { tex: 'd', code: 'dist', means: '방울이 떨어진 자리까지의 거리 (칸 크기 1)' },
            { tex: tex`\phi`, code: 'behind', means: '물결의 위상. 고리가 있는 곳에서 0' },
          ],
          text: [
            'φ가 0인 곳, 곧 d = 0.3a인 원이 시간이 지나며 커집니다. sin이 물결을 만들고, 지수 항이 고리 둘레 몇 줄만 남기며, (1 − a)²이 퍼질수록 잦아들게 합니다.',
            '물을 시뮬레이션한 것이 아니라 모양을 흉내 낸 식입니다. 시각과 위치만 넣으면 답이 나와 지난 프레임을 저장할 필요가 없고, 칸마다 Hash로 시작 시각과 자리를 어긋나게 해 규칙이 눈에 띄지 않습니다.',
          ],
        },
        {
          title: '왜 건물을 뒤집어 그리면 반사가 되나',
          formula: [tex`(x, y, z) \rightarrow (x, -y, z)`],
          text: [
            '평평한 거울에 비친 모습은 거울 아래에 뒤집힌 물체가 있는 것과 똑같이 보입니다. 바닥이 평평하므로 건물을 y = 0에서 뒤집어 한 번 더 그리면 정확한 반사 그림이 나옵니다. 화면에 있는 것만 비추는 SSR과 달리 화면 밖의 기둥도 비칩니다. 대신 건물을 두 번 그리는 비용이 들어, 바닥이 젖었을 때만 그립니다.',
            '그 그림을 물결의 Normal이 기운 만큼 옆에서 읽어 흔들고, Roughness만큼 흐린 Mip을 읽습니다. 비스듬히 볼수록 강해지는 것은 Fresnel을 간단히 흉내 낸 것입니다. 반사는 눈에 잘 띄도록 실제보다 6배 강하게 했습니다.',
          ],
        },
      ],
      resources: [
        { label: 'sky occlusion maps', use: 'read', holds: '곧장 위를 본 층. 지붕이 있으면 젖지 않는다' },
        { label: 'material sponza material *', use: 'read', holds: '재질마다 Base Color, Roughness, 젖은 정도, Probe 격자 자리' },
        { label: 'scene backdrop', use: 'both', holds: '바닥을 그리기 전까지의 화면. 뒤집힌 건물이 들어 있고, Mip이 흐린 반사를 맡는다' },
        { label: 'sponza rain streaks vertices', use: 'read', holds: '빗줄기 하나의 사각형. 자리는 정점 셰이더가 번호로 만든다' },
        { label: 'material sponza rain streaks', use: 'read', holds: '비의 세기와 시각' },
        { label: 'material sponza rain splashes', use: 'read', holds: '튀는 물방울의 세기와 시각' },
        { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개를 담는 HDR 색' },
      ],
      code: [
        { source: RAIN, fn: 'wetSurface', note: '젖은 정도와 고인 정도로 Base Color, Roughness, Normal을 바꿉니다.' },
        { source: RAIN, fn: 'rippleSlope', note: '칸마다 한 방울이 떨어져 고리가 퍼지는 Ripple입니다.' },
        { source: RAIN, from: 'let tilt = s.normal - normal;', to: 'coatMirror =', note: '물결과 돌결이 기운 만큼 Reflection을 흔들어 읽습니다.' },
      ],
      related: [LAGARDE, JARZYNSKI],
    },
  ],
  credits: [
    {
      title: 'Sponza (Khronos glTF Sample Assets)',
      url: 'https://github.com/KhronosGroup/glTF-Sample-Assets/tree/main/Models/Sponza',
      author: 'Frank Meinl, Crytek. 원래 모델 Marko Dabrovic',
      license: { name: 'CRYENGINE Limited License Agreement', url: 'https://www.cryengine.com/ce-terms' },
    },
  ],
};
