import type { TechPage } from '../../../lib/techPage';
import { source, techShots } from '../../../lib/techPage/kit';
import { EFFECTIVE_WATER, IQ_FBM, JARZYNSKI, SCHLICK, TRANSLUCENCY } from '../../../lib/techPage/references';
import particles from '../../../lib/particles/particles.wgsl.ts?raw';
import streak from '../../../lib/particles/streakMaterial.ts?raw';
import scene from '../graphics/gpu/pondGpuScene.ts?raw';
import courtyard from '../graphics/gpu/courtyardMaterial.ts?raw';
import wetLeaf from '../graphics/gpu/wetLeaf.ts?raw';
import ground from '../graphics/gpu/groundMaterial.ts?raw';
import material from '../graphics/gpu/pondMaterial.ts?raw';
import skins from '../graphics/gpu/skins.ts?raw';
import splashes from '../graphics/gpu/rainSplashes.ts?raw';
import clouds from '../graphics/gpu/rainClouds.ts?raw';
import drip from '../graphics/gpu/dripMaterial.ts?raw';
import fineRain from '../graphics/gpu/fineRainMaterial.ts?raw';
import burst from '../graphics/gpu/splashMaterial.ts?raw';
import driftLeaves from '../graphics/gpu/driftLeaves.ts?raw';
import rainMood from '../graphics/gpu/rainMood.ts?raw';
import treeForms from '../objects/treeForms.ts?raw';
import wallWater from '../objects/wallWater.ts?raw';
import leafDrip from '../graphics/gpu/leafDripMaterial.ts?raw';
import grit from '../graphics/gpu/grit.ts?raw';
import stoneMoss from '../objects/stoneMoss.ts?raw';
import underwater from '../graphics/gpu/underwater.ts?raw';
import duckweed from '../graphics/gpu/duckweed.ts?raw';
import plants from '../objects/plants.ts?raw';
import type { STAGES } from '../stages';
import gpu from './gpu.json';

const shot = techShots<keyof typeof STAGES.stages>('ripple-pond');
const POND = source('src/content/ripple-pond/graphics/gpu/pondMaterial.ts', material);
const SPLASHES = source('src/content/ripple-pond/graphics/gpu/rainSplashes.ts', splashes);
const SCENE = source('src/content/ripple-pond/graphics/gpu/pondGpuScene.ts', scene);
const COURTYARD = source('src/content/ripple-pond/graphics/gpu/courtyardMaterial.ts', courtyard);
const WET_LEAF = source('src/content/ripple-pond/graphics/gpu/wetLeaf.ts', wetLeaf);
const CLOUDS = source('src/content/ripple-pond/graphics/gpu/rainClouds.ts', clouds);
const DRIP = source('src/content/ripple-pond/graphics/gpu/dripMaterial.ts', drip);
const BURST = source('src/content/ripple-pond/graphics/gpu/splashMaterial.ts', burst);
const FINE_RAIN = source('src/content/ripple-pond/graphics/gpu/fineRainMaterial.ts', fineRain);
const GROUND = source('src/content/ripple-pond/graphics/gpu/groundMaterial.ts', ground);
const SKIN = source('src/content/ripple-pond/graphics/gpu/skins.ts', skins);
const DRIFT = source('src/content/ripple-pond/graphics/gpu/driftLeaves.ts', driftLeaves);
const MOOD = source('src/content/ripple-pond/graphics/gpu/rainMood.ts', rainMood);
const TREE_FORMS = source('src/content/ripple-pond/objects/treeForms.ts', treeForms);
const WALL_WATER = source('src/content/ripple-pond/objects/wallWater.ts', wallWater);
const DUCKWEED = source('src/content/ripple-pond/graphics/gpu/duckweed.ts', duckweed);
const PLANTS = source('src/content/ripple-pond/objects/plants.ts', plants);
const LEAF_DRIP = source('src/content/ripple-pond/graphics/gpu/leafDripMaterial.ts', leafDrip);
const GRIT = source('src/content/ripple-pond/graphics/gpu/grit.ts', grit);
const STONE_MOSS = source('src/content/ripple-pond/objects/stoneMoss.ts', stoneMoss);
const UNDERWATER = source('src/content/ripple-pond/graphics/gpu/underwater.ts', underwater);
const PARTICLES = source('src/lib/particles/particles.wgsl.ts', particles);
const STREAK = source('src/lib/particles/streakMaterial.ts', streak);
const CC0 = { name: 'CC0 1.0 Universal', url: 'https://creativecommons.org/publicdomain/zero/1.0/' } as const;
const tex = String.raw;

const rain = shot('rain', '빗줄기');
const height = shot('height', '물결 높이');
const normal = shot('normal', 'Normal');
const still = shot('still', '잔잔한 물');
const below = shot('below', 'Refraction');
const above = shot('above', 'Reflection');
const mixed = shot('mixed', 'Fresnel로 섞기');
const plain = shot('plain', '색을 입히기 전');
const final = shot('final', '완성 화면');

const MATERIAL = { label: 'material pond water', use: 'read', holds: '물 깊이, 진흙과 이끼의 양, 색, 잔물결 세기, 물결의 시계' } as const;
const TARGET = { label: 'scene msaa color', use: 'write', holds: '픽셀마다 표본 네 개. 끝나면 평균해 scene color에 쓴다 (Resolve)' } as const;
const BACKDROP = { label: 'scene backdrop', use: 'read', holds: '물을 그리기 전까지의 화면과 밉. 물 밑에 뒤집어 그린 안뜰이 들어 있다' } as const;
const SPLASH_READ = { label: 'rain splashes nearby', use: 'read', holds: '1m 칸마다 추린, 그 칸에 닿은 물결의 자리와 시각. 픽셀은 제 칸만 읽는다' } as const;

export const ripplePondTech: TechPage = {
  content: 'ripple-pond',
  title: '번지는 빗방울',
  intro: [
    '물은 정점 네 개짜리 판 하나입니다. 물결은 Fragment Shader의 식으로 만들고, 바닥의 자갈은 같은 Shader가 시선을 따라 걸어 찾고, 물에 비친 모습은 둘레의 안뜰을 뒤집어 그린 그림에서 읽습니다.',
    '빗방울만 진짜로 떨어집니다. GPU 파티클이 물에 닿은 자리를 버퍼에 남기면, 물의 셰이더가 그 자리마다 물결을 펼칩니다.',
  ],
  cover: final,
  gpu,
  prepare: [
    {
      title: '파티클이 탈 흐름을 만든다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['빗방울은 Vector Field를 따라 움직이는 파티클입니다. 비는 어디서나 같은 쪽으로 떨어지므로 2×2×2칸이면 충분하고, 모든 칸에 아래를 보는 벡터를 바람만큼 기울여 넣습니다. 바람이 세졌다 약해지므로 프레임마다 다시 채웁니다. 여덟 칸 × vec4f 16 B라 128 B입니다.'],
      fills: ['vector field'],
      code: [
        { source: SCENE, from: 'const lean = ', to: 'this.fall.fill(', note: '바람을 떨어지는 빠르기로 나눈 만큼 기울입니다 (TypeScript).' },
        { source: SCENE, from: 'this.particles = new FieldParticles(', to: 'warmup: 40,', note: '비가 내리는 상자와 파티클의 설정입니다 (TypeScript).' },
      ],
    },
    {
      title: 'GPU만 쓰는 버퍼는 빈 채로 만든다',
      where: 'GPU',
      when: '한 번',
      text: [
        '파티클의 위치와 속도, 물에 닿은 자리는 CPU가 올리지 않습니다. 0으로 찬 Storage Buffer를 만들면 첫 Compute Pass가 수명이 0인 파티클을 새로 태어나게 합니다. 화면이 열렸을 때 이미 비가 오고 있도록 처음에 40걸음을 미리 돌립니다.',
      ],
      fills: ['field particles state', 'field particles surface', 'rain splashes', 'rain splashes nearby', 'hard tops', 'rain hits'],
    },
    {
      title: '안뜰을 짓는다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['담은 4.5cm 간격의 그물을 밀어 회벽의 굴곡과 그 밑에 드러난 속돌을 만들고, 돌 테두리는 이가 빠진 덩이를 하나씩 놓은 것입니다. 저마다 다르게 자란 나무 다섯 그루는 손으로 적은 몇 점을 Catmull-Rom 곡선으로 잇고, 곡선을 따라 둘레의 그물을 돌려 줄기를 만듭니다. 고리마다 앞 고리의 축을 새 방향에 맞춰 눕혀 이어받으므로 그물이 비틀리지 않습니다. 곧게 선 두 그루는 가지 끝마다 잎 카드를 공 모양 속까지 흩뿌리고, 카드마다 머리 겉에서 얼마나 깊은지를 재어 하늘이 보이는 몫으로 적어 둡니다. 카드는 가운데가 골이 되게 접히고 끝이 뒤로 휩니다.', '그다음 안뜰을 16cm 칸으로 나눠 칸마다 잎의 빽빽함을 쌓고, 카드마다 해 쪽과 하늘 여러 쪽으로 걸으며 막힌 만큼 빛을 줄입니다. 그래서 Shadow Map 없이도 잎이 잎에 그늘을 드리웁니다.'],
      fills: ['courtyard wall vertices', 'courtyard stone vertices', 'courtyard ground vertices', 'courtyard puddle vertices', 'outland roofs vertices', 'outland leaves vertices', 'pond limbs vertices', 'pond leaves vertices'],
      code: [{ source: PLANTS, from: 'let depth = k;', to: 'const open = Math.min(', note: '머리 안쪽일수록 하늘이 덜 보이게 합니다 (TypeScript).' }, { source: TREE_FORMS, from: 'side = unit(add(side, along', to: 'return { side', note: '앞 고리의 축에서 새 방향의 몫을 빼, 줄기에 수직인 축을 이어 갑니다 (TypeScript).' }, { source: PLANTS, from: 'const through = (at: V3, d: V3): number => {', to: 'return Math.exp(', note: '빛 쪽으로 걸으며 잎의 빽빽함을 더합니다 (TypeScript).' }],
    },
    {
      title: '스캔한 재질을 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: [
        '담, 바닥돌, 돌, 흙, 나무, 껍질, 못 바닥의 강자갈은 실제 표면을 찍어 만든 Texture입니다. 재질마다 두 장을 씁니다. 하나는 색이고, 하나는 R·G에 Normal의 기울기, B에 높이를 담은 것입니다. 높이는 물이 어디부터 고이는지를 정하는 데 씁니다. 잎은 잎 사진 여러 장을 가지 모양으로 짜 맞춘 것이고, 같은 자리에 잎마다의 기울기와 잎맥, 위에 얹힌 잎의 그늘을 담은 한 장이 더 있습니다. 기와 끝의 연꽃무늬는 미술관이 공개한 한국 막새의 사진에서 왔습니다. 솟은 곳은 닳아 회색이고 파인 곳은 흙이 끼어 갈색이라, 그 빛깔의 차이로 높이를 뽑았습니다. 화단의 식물은 실제 식물을 스캔한 모형 여섯 종이고, 여섯 종의 Texture를 한 장에 모아 한 번의 Draw로 그립니다.',
        '거칠기 Texture는 쓰지 않습니다. 비에 젖은 표면은 돌의 거칠기보다 그 위의 물막이 윤기를 정하기 때문입니다.',
      ],
      fills: ['courtyard paving color', 'courtyard paving surface', 'courtyard pebble color', 'courtyard pebble surface', 'courtyard leaves color', 'courtyard leaves surface', 'courtyard plants color', 'courtyard plants surface', 'scanned plants vertices', 'drift leaves color', 'drift leaves surface'],
      code: [{ source: SKIN, from: 'export const SKINS = {', to: '} as const;', note: '재질마다 Texture 한 장이 덮는 크기와 평균색입니다 (TypeScript).' }],
    },
    {
      title: '담을 타고 흐를 물길을 찾는다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['담의 물은 시뮬레이션이 아니라 미리 찾아 둔 길입니다. 갓돌 밑과 돌 틈에서 물을 내보내고, 1cm 내려갈 때마다 조금 아래의 굴곡을 보고 더 파인 쪽으로 비켜 가게 합니다. 지나간 자리를 네 담을 펼친 Texture에 칠하면, Fragment Shader가 그 두께 위로 아래로 흐르는 잡음을 겹쳐 물이 내려가는 것처럼 보입니다. 튀어나온 돌 끝에서는 물이 벽을 떠나, 낙숫물과 같은 띠로 떨어집니다.'],
      fills: ['wall streams', 'wall falls vertices', 'wall falls indices'],
      code: [{ source: WALL_WATER, from: 'const ahead = y - 0.03;', to: 's += slide * STEP;', note: '물 한 줄기의 한 걸음입니다 (TypeScript).' }],
    },
    {
      title: '못의 바닥과 이끼를 정한다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['못 바닥은 5cm 칸의 그림 한 장이 정합니다. 칸마다 진흙의 깊이, 이끼의 양, 수초가 드리운 그늘, 솟은 높이를 네 채널에 담습니다. 수초와 연잎, 물속의 돌은 진짜 모형입니다.', '돌의 이끼는 꼭짓점마다 몫을 적은 뒤, 몫이 짙은 면을 떼어 3cm쯤으로 나누고 둥근 덩이 모양으로 밀어 올립니다. 긴 모서리만 반으로 나누고 나눌지를 모서리의 길이만으로 정하므로, 이웃한 삼각형과 틈이 벌어지지 않습니다. 그 위에 삼각형 하나짜리 잔 잎을 심습니다.', '이끼와 금의 무늬에는 Noise가 픽셀마다 수십 번 필요합니다. 매번 셈하는 대신 고르지 않은 수를 256×256 Texture에 한 번 구워 두고 읽습니다.'],
      fills: ['pond bed', 'pond duckweed', 'pond grit', 'water plants position', 'water plants normal', 'water plants color', 'water plants uv', 'water plants index', 'moss cushions vertices', 'moss cushions indices', 'moss tufts vertices', 'moss tufts indices', 'marsh vertices', 'marsh indices'],
      code: [{ source: STONE_MOSS, from: 'if (cuts === 0)', to: 'else next.push(a, x, d, x, y, d, x, b, y);', note: '나뉜 모서리의 수에 따라 삼각형을 하나에서 넷으로 나눕니다 (TypeScript).' }, { source: GRIT, from: 'export function gritMap', to: 'return out;', note: 'G에 같은 수를 (37, 17)칸 밀어 담습니다 (TypeScript).' }],
    },
    {
      title: '판과 띠를 올린다',
      where: 'CPU → GPU',
      when: '한 번',
      text: ['물이 될 못 크기의 판(정점 4개)과 빗줄기 하나를 그릴 사각형(정점 6개)입니다. 빗줄기마다 정점을 만들지 않고 같은 사각형을 파티클 수만큼 Instancing합니다. 물에 뜬 낙엽도 잎 하나의 그물을 잎 수만큼 Instancing하고, 처음 자리만 CPU가 정해 올립니다.'],
      fills: ['pond plane vertices', 'pond plane indices', 'streak quad vertices', 'eave drips vertices', 'leaf drips vertices', 'leaf drips indices', 'drift leaves vertices', 'drift leaves indices', 'drift leaves'],
    },
    {
      title: '시각과 카메라를 쓴다',
      where: 'CPU → GPU',
      when: '매 프레임',
      text: ['CPU가 프레임마다 보내는 것은 비의 방향과 흐른 시간, 물결의 시계, 카메라뿐입니다. 빗방울의 자리는 GPU에서 GPU로만 흐르고 CPU로 돌아오지 않습니다.'],
      fills: ['pond underwater uniforms', 'field particles step', 'rain splashes uniforms', 'drift leaves uniforms', 'material drift leaves', 'material pond water', 'rainMood params', 'post.depthResolve params', 'frame uniforms'],
    },
  ],
  stages: [
    {
      id: 'rain',
      title: 'Compute Particle로 떨어지는 비',
      text: ['Compute Shader가 빗방울을 한 걸음 옮기고, 정점 셰이더가 그 버퍼를 바로 읽어 카메라를 보는 띠로 그립니다.', '배경만 있는 화면에 빗줄기 126개를 그린 것입니다. 안뜰 전체에 고르게 내리고, 그중 못에 떨어지는 것이 쉰 개 남짓입니다. 한순간에 보이는 것은 몇 개뿐입니다.'],
      after: rain,
      why: [
        {
          title: '왜 속도를 지수로 따라가게 하나',
          formula: [tex`\mathbf{v} \leftarrow \mathbf{w} + (\mathbf{v} - \mathbf{w}) \, e^{-\Delta t / \tau}`, tex`\mathbf{x} \leftarrow \mathbf{x} + \mathbf{v} \, \Delta t`],
          symbols: [
            { tex: tex`\mathbf{w}`, code: 'wish', means: '그 자리의 Vector Field가 바라는 속도' },
            { tex: tex`\tau`, code: 'stepData.response', means: '따라가는 데 걸리는 시간. 비는 0.05초' },
            { tex: tex`\Delta t`, code: 'dt', means: '한 걸음의 시간' },
          ],
          text: [
            '속도와 바라는 속도의 차이가 시간에 비례해 줄어든다는 미분방정식의 정확한 해입니다. 차이에 상수를 곱해 더하는 방식은 Δt가 길어지면 목표를 지나쳐 떨지만, 지수는 0과 1 사이에 머물러 프레임이 느려져도 안정적입니다.',
          ],
        },
        {
          title: '왜 가는 띠를 어둡게 하나',
          formula: [tex`w = \max(w_0, \, w_{\text{pixel}}) , \quad C = C_0 \, \frac{w_0}{w}`],
          symbols: [
            { tex: 'w_0', code: 'material.width', means: '빗줄기의 폭 1.2cm' },
            { tex: tex`w_{\text{pixel}}`, code: 'pixel', means: '이 거리에서 한 픽셀이 덮는 폭' },
          ],
          text: ['먼 빗줄기는 한 픽셀보다 가늘어, 그대로 그리면 픽셀 중심에 걸릴 때만 보여 깜박입니다. 폭을 한 픽셀로 넓히고 넓힌 만큼 어둡게 하면 화면에 더하는 빛의 총량이 그대로라 깜박임 없이 옅어집니다.'],
        },
        {
          title: '빗줄기 사이는 무엇으로 채우는가',
          text: ['파티클마다 물결을 일으키므로 파티클을 늘리면 물이 온통 물결로 뒤덮입니다. 그래서 물결 없는 가는 비를 따로 그립니다. 줄기마다 시계에 제 빠르기를 곱한 값의 소수 부분이 떨어진 거리이고, 정수 부분이 바뀔 때마다 새 자리를 뽑습니다. 저장하는 상태가 없어 수를 늘려도 Compute가 할 일이 없습니다.', '바람에 기우는 길은 닿을 자리에서 거꾸로 긋습니다. 떠난 때의 바람을 제 빠르기로 나눈 만큼 기운 직선이라, 느린 빗방울이 더 많이 기웁니다.'],
        },
        {
          title: '잎 끝의 물방울은 언제 떨어지나',
          text: ['나무와 담쟁이를 지을 때 아래로 처진 잎의 끝을 모아 두고, 위에서 본 칸마다 가장 낮은 끝을 골라 군데군데 물방울을 답니다. 방울마다 제 박자가 있어, 시계에 박자를 곱한 값의 소수 부분이 커지는 동안 부풀고 정수가 바뀌는 순간 떨어집니다. Vertex Shader가 잎을 흔드는 식을 똑같이 계산하므로 방울은 흔들리는 잎 끝에 붙어 있습니다.'],
        },
        {
          title: '처마의 낙숫물은 왜 파티클이 아닌가',
          formula: [tex`y(\tau) = y_0 - \frac{1}{2} g \tau^2 , \quad s = t - \tau`],
          symbols: [
            { tex: tex`\tau`, code: 'tau', means: '이 물이 처마를 떠난 지 지난 시간' },
            { tex: 's', code: 'left', means: '이 물이 처마를 떠난 때. 방울의 무늬는 이것으로만 정한다' },
          ],
          text: ['떨어지는 자리가 정해져 있으니 상태를 저장할 까닭이 없습니다. 처마에서 바닥까지 띠 하나를 세우고, 띠의 점마다 처마를 떠난 때를 셈해 그때로 방울을 가릅니다. 같은 때에 떠난 물은 같은 무늬를 갖고 내려가므로, 방울이 저절로 중력만큼 빨라지며 늘어납니다. 위쪽은 이어진 물줄기, 아래쪽은 끊긴 방울입니다.'],
        },
      ],
      resources: [
        { label: 'field particles step', use: 'read', holds: '걸음의 시간, 비가 내리는 상자, 파티클 수 (Compute)' },
        { label: 'vector field', use: 'read', holds: '칸마다 흐름의 방향 (Compute)' },
        { label: 'field particles state', use: 'both', holds: '파티클마다 위치·나이, 속도·수명 (32 B). Compute가 고치고 정점 셰이더가 읽는다' },
        { label: 'streak quad vertices', use: 'read', holds: '띠 하나의 사각형' },
        { label: 'hard tops', use: 'read', holds: '가는 비가 멈출 높이 (위에서 본 5cm 칸)' },
        { label: 'material rain streaks', use: 'read', holds: '띠의 폭과 길이, 색' },
        TARGET,
      ],
      code: [
        { source: FINE_RAIN, from: 'let turn = material.clock', to: 'let head =', note: 'Vertex Shader: 시계만으로 가는 비의 자리와 높이를 정합니다.' },
        { source: LEAF_DRIP, from: 'let full = fract(beat);', to: 'world = swayed(', note: 'Vertex Shader: 맺힌 방울이 부풀다 길게 처집니다.' },
        { source: DRIP, from: 'let tau = input.at.y;', to: 'light = edge * max(whole', note: 'Fragment Shader: 처마를 떠난 때로 물줄기와 방울을 가릅니다.' },
        { source: PARTICLES, from: 'let middle = p.position', to: 'p.age = age;', note: 'Compute Shader: 파티클 한 걸음입니다.' },
        { source: STREAK, from: 'let pixel = 2.0', to: 'let world = head.xyz', note: 'Vertex Shader: 지나온 쪽으로 늘인 띠를 카메라 쪽으로 세웁니다.' },
        { source: STREAK, from: 'out.color = mix(', to: 'out.color = mix(', note: 'Vertex Shader: 넓힌 만큼 어둡게 합니다.' },
      ],
    },
    {
      id: 'height',
      title: '물결 높이',
      text: ['물에 닿은 빗방울마다 고리가 퍼집니다. 회색이 잔잔한 물 높이이고, 밝은 곳은 솟고 어두운 곳은 꺼진 곳입니다.', '정점은 움직이지 않습니다. 물결은 판 위에서 높이를 계산한 값일 뿐입니다.'],
      before: rain,
      after: height,
      why: [
        {
          title: '고리 하나는 어떤 식인가',
          formula: [tex`h = a \, S(b) \, e^{-3.2 \, b} \sin \phi(b) , \quad \phi(b) = f \left( 0.62 \, b + 0.16 \, (1 - e^{-b / 0.16}) \right) , \quad b = \frac{t \, R}{T} - d`],
          symbols: [
            { tex: 'b', code: 'behind', means: '퍼져 나가는 맨 앞에서 안쪽으로 들어온 거리' },
            { tex: 'd', code: 'dist', means: '빗방울이 닿은 자리까지의 거리' },
            { tex: 'R, T', code: 'reach / life', means: '고리가 퍼지는 거리와 남는 시간' },
            { tex: 'S', code: 'sm', means: '맨 앞 1.2cm를 부드럽게 켜는 Smoothstep' },
            { tex: 'f', code: 'freq', means: '물결의 촘촘함. 작은 방울일수록 촘촘하다' },
            { tex: tex`\phi`, code: 'let phase', means: '맨 앞은 촘촘하고 안쪽은 성긴 위상' },
            { tex: 'a', code: 'let a', means: '높이. 시간이 지나면 (1 − t/T)²으로 잦아든다' },
          ],
          text: [
            'b가 0인 원이 일정한 빠르기로 커지고, 그 바깥은 아직 물결이 닿지 않아 0입니다. 안쪽으로 갈수록 지수로 약해져, 맨 앞의 몇 줄만 또렷한 고리가 됩니다. 물 위의 아주 짧은 물결은 표면장력 때문에 파장이 짧을수록 빨라서, 고리의 맨 앞이 가장 촘촘합니다.',
            '물의 파동방정식을 푼 것이 아니라 고리의 모양을 흉내 낸 식입니다. 대신 지난 프레임의 물 높이를 저장할 격자가 필요 없고, 못 어디에서나 픽셀 단위로 또렷합니다. 물결끼리는 그냥 더해지므로 만나는 곳의 무늬는 저절로 생깁니다.',
          ],
        },
        {
          title: '왜 파티클마다 제 칸을 두나',
          formula: [tex`\text{slot} = i + 340 \, g , \quad 0 \le g < 12`],
          symbols: [
            { tex: 'i', code: 'id.x', means: '파티클 번호 (최대 340)' },
            { tex: 'g', code: 'g', means: '파티클마다 가진 열두 칸 가운데 하나. 물결이 다 사라진 첫 칸을 고른다' },
          ],
          text: ['칸마다 쓰는 파티클이 정해져 있어 두 파티클이 다투지 않습니다. 그래서 Atomic 카운터 없이 병렬로 쓸 수 있습니다. 물결은 길게는 2.4초 남는데, 낮은 데서 다시 난 빗방울은 곧바로 또 닿습니다. 시각만으로 칸을 돌려쓰면 한창 퍼지는 물결이 덮여 갑자기 사라지므로, 다 사라진 물결의 칸에만 씁니다.'],
        },
        {
          title: '픽셀이 모든 물결을 훑지 않는 까닭',
          text: ['비는 안뜰 전체에 내려 살아 있는 물결이 수백 개지만, 한 자리에 닿는 것은 몇 개뿐입니다. 그래서 프레임마다 Compute Shader가 안뜰을 1m 칸으로 나누고, 칸마다 고리의 맨 앞이 닿은 물결만 추려 적습니다. 픽셀은 제 칸의 목록만 더합니다. 화면을 나눠 빛을 추리는 Tiled Light Culling과 같은 생각입니다. 2560×1440에서 물이 가득한 화면의 GPU 시간이 27ms에서 7ms로 줄었습니다.'],
        },
        {
          title: '낙엽은 어떻게 물결을 타나',
          formula: [tex`\mathbf{v} \leftarrow \mathbf{u} + (\mathbf{v} - \mathbf{u}) \, e^{-1.5 \Delta t} + \mathbf{a} \, \Delta t`],
          symbols: [
            { tex: tex`\mathbf{u}`, code: 'water', means: '그 자리의 물이 흐르는 속도. 천천히 도는 소용돌이 몇 개의 합' },
            { tex: tex`\mathbf{a}`, code: 'push', means: '지나가는 고리, 이웃한 잎, 돌 테두리가 미는 힘' },
          ],
          text: ['낙엽의 자리는 CPU가 모릅니다. Compute Shader가 빗방울이 적어 둔 같은 버퍼를 읽어, 고리의 맨 앞이 지나가는 잎을 바깥으로 밀고 비껴 맞은 만큼 돌립니다. 정점 셰이더는 잎의 그물을 물과 같은 식의 높이와 기울기로 휘므로 잎이 물에서 뜨거나 잠기지 않습니다. 물의 픽셀 셰이더도 이 버퍼를 읽어 바닥에 잎의 그림자를 드리웁니다.'],
        },
        {
          title: '딱딱한 면에서는 어떻게 튀는가',
          formula: [tex`y_t > h(x, z) \ge y_t + v \, \Delta t`],
          symbols: [
            { tex: 'h', code: 'top', means: '위에서 본 가장 높은 딱딱한 면의 높이' },
            { tex: 'y_t', code: 'head.y', means: '이번 걸음 전 빗방울의 높이' },
          ],
          text: ['안뜰을 위에서 내려다본 높이 지도를 처음 한 번 만들어 둡니다. 빗방울이 이번 걸음에 그 높이를 지나면 그 자리와 시각만 적고, 물막과 잔방울은 Vertex Shader가 지난 시간으로 셈해 그립니다. 줄기로 보이지 않는 가는 비는 딱딱한 면의 아무 자리나 골라 작게 튀깁니다.'],
        },
      ],
      resources: [
        { label: 'field particles state', use: 'read', holds: '물 높이 아래로 내려온 파티클을 찾는다 (Compute)' },
        { label: 'rain splashes uniforms', use: 'read', holds: '파티클 수, 시각, 줄 번호, 물 높이 (Compute)' },
        { label: 'rain splashes', use: 'both', holds: '칸마다 닿은 x, z, 시각 (vec4f). 첫 Compute Pass가 쓰고 둘째가 읽는다' },
        { label: 'hard tops', use: 'read', holds: '위에서 본 5cm 칸마다 딱딱한 면의 높이. 물은 0, 흙은 -1 (Compute)' },
        { label: 'rain hits', use: 'both', holds: '딱딱한 면에서 튄 자리 x, y, z와 시각 (vec4f). Compute가 쓰고 Vertex Shader가 읽는다' },
        { label: 'rain splashes nearby', use: 'both', holds: '안뜰을 나눈 1m 칸마다 닿아 있는 물결만 추린 것. Compute가 쓰고 Fragment Shader가 읽는다' },
        MATERIAL,
        TARGET,
      ],
      code: [
        { source: DRIFT, from: 'let front = (d - age * 0.55) / 0.09;', to: 'var velocity = mix(water, motion.xy, keep)', note: '고리의 앞과 이웃한 잎, 테두리가 낙엽을 밀고, 물이 제 속도로 데려갑니다 (WGSL).' },
        { source: SPLASHES, fn: 'main', note: 'Compute Shader: 물에 닿은 파티클의 자리와 시각을 적습니다.' },
        { source: SPLASHES, from: 'let front = min(', to: 'used++;', note: 'Compute Shader: 이 칸에 닿은 물결만 추립니다.' },
        { source: BURST, from: 'let land = speed.y', to: 'let along =', note: 'Vertex Shader: 잔방울은 지난 시간만으로 포물선을 그립니다.' },
        { source: POND, fn: 'rwTrain', note: 'Fragment Shader: 고리 하나의 단면입니다.' },
        { source: POND, fn: 'rwSplashes', note: 'Fragment Shader: 닿은 자리마다 고리를 더하고 기울기도 함께 구합니다.' },
      ],
      related: [EFFECTIVE_WATER],
    },
    {
      id: 'normal',
      title: '기울기에서 Normal로',
      text: ['높이는 보이지 않아도 기울기는 보입니다. 물결의 기울기만큼 Normal을 눕히면 평평한 판이 출렁이는 물처럼 빛을 꺾습니다.', '색은 Normal의 방향입니다. 파란 곳은 곧장 위를 보고, 고리에서만 기울어집니다.'],
      before: height,
      after: normal,
      why: [
        {
          title: '왜 식을 직접 미분하나',
          formula: [tex`\nabla h = -\frac{\partial h}{\partial b} \, \frac{\mathbf{p} - \mathbf{s}}{d} , \quad \mathbf{n} = \frac{(-h_x, \, 1, \, -h_z)}{|(-h_x, \, 1, \, -h_z)|}`],
          symbols: [
            { tex: tex`\frac{\partial h}{\partial b}`, code: 'let dh', means: '고리 단면의 기울기. 곱의 미분으로 구한다' },
            { tex: tex`\mathbf{p} - \mathbf{s}`, code: 'delta', means: '닿은 자리에서 이 픽셀로 가는 벡터' },
          ],
          text: ['높이를 이웃 자리에서 세 번 구해 빼도 기울기가 나오지만, 주변의 물결을 세 번씩 더해야 하고 간격에 따라 뭉개집니다. 식을 미분해 두면 한 번에 정확한 값이 나옵니다. b는 바깥으로 갈수록 줄어드니 부호가 음수입니다.'],
        },
        {
          title: '잔물결은 어디서 나오나',
          formula: [tex`\nabla h_{\text{chop}} = \left( 0.008 + 0.095 \, (1 - e^{-1.1 \, E}) \right) \sum_{i=0}^{5} w_i \, \mathbf{d}_i \cos(f_i \, \mathbf{d}_i \cdot \mathbf{q} - \omega_i t)`],
          symbols: [
            { tex: 'E', code: 'stir', means: '고리가 지나간 자리에 남은 기운. 고리마다 더한다' },
            { tex: tex`\mathbf{d}_i`, code: 'dir', means: '잔파도 여섯 줄의 방향' },
            { tex: tex`\mathbf{q}`, code: 'let q', means: 'Noise로 휘게 한 자리. 줄무늬가 반듯해 보이지 않게 한다' },
          ],
          text: ['동그란 고리만 더하면 컴퍼스로 그린 듯 보입니다. 실제로는 고리끼리 부딪치고 튀어 오른 물이 다시 떨어지며 물이 잘게 일렁입니다. 그 일을 하나하나 셈하는 대신, 고리가 지나간 기운만큼 방향이 다른 잔파도를 일으킵니다. 둘째 고리와 고리의 찌그러짐도 같은 세기 값을 따릅니다.'],
        },
        {
          title: '왜 먼 곳의 물결을 지우나',
          formula: [tex`\text{fade} = 1 - \text{smoothstep} \left( 0.15, \, 0.55, \, \frac{54}{2 \pi} \, |\text{fwidth}(\mathbf{p})| \right)`],
          symbols: [{ tex: tex`|\text{fwidth}(\mathbf{p})|`, code: 'fp', means: '이 픽셀이 덮는 물 위의 거리' }],
          text: ['괄호 안은 한 픽셀에 물결이 몇 번 들어가는가입니다. 0.5번을 넘으면 픽셀 하나로는 파도를 나타낼 수 없어 엉뚱한 무늬가 생깁니다(Nyquist). 그 전에 높이를 0으로 줄이면 멀리서는 잔잔한 물로 이어집니다.'],
        },
      ],
      resources: [SPLASH_READ, MATERIAL, { label: 'frame uniforms', use: 'read', holds: '카메라 위치와 행렬' }, TARGET],
      code: [
        { source: POND, from: 'var ring = rwTrain(', to: 'out += vec4f(', note: '높이와 기울기를 함께 더합니다.' },
        { source: POND, fn: 'rwChop', note: '고리가 지나간 자리의 잔물결입니다.' },
        { source: POND, from: 'let delta = p - s.xy;', to: 'let dist =', note: '닿은 자리에서 이 픽셀까지입니다.' },
        { source: POND, from: 'let fp = length(', to: 'let n = normalize(', note: '먼 물결을 줄이고 Normal을 만듭니다.' },
      ],
      related: [EFFECTIVE_WATER],
    },
    {
      id: 'below',
      title: 'Refraction: 물 밑의 자갈과 수초',
      text: ['시선을 물에서 꺾어 바닥까지 내려 보내고, 먼저 닿는 자갈이나 진흙을 그립니다.', '물결이 있으면 꺾이는 방향이 픽셀마다 달라 자갈과 수초가 일그러집니다. 바닥보다 못의 옆면에 먼저 닿는 시선은 테두리 돌이 물속으로 이어진 벽을 그립니다.'],
      before: still,
      after: below,
      why: [
        {
          title: '바닥의 어느 자리가 보이나',
          formula: [tex`\eta_1 \sin \theta_1 = \eta_2 \sin \theta_2 , \quad \mathbf{q} = \mathbf{p} + \mathbf{r} \, \frac{D}{-r_y}`],
          symbols: [
            { tex: tex`\mathbf{r}`, code: 'refr', means: '물속으로 꺾인 시선. 0.75는 공기와 물의 굴절률 비 1/1.33이다' },
            { tex: 'D', code: 'material.depth', means: '그 자리의 물 깊이. 얕은 여울은 12cm, 가장 깊은 골은 95cm' },
            { tex: tex`\mathbf{q}`, code: 'hit', means: '바닥에 닿는 자리' },
          ],
          text: ['Snell의 법칙으로 꺾은 시선을 깊이 D만큼 내려가도록 늘입니다. 바닥이 평평하면 이 나눗셈 한 번으로 끝나지만 바닥은 여울에서 골로 비스듬히 내려가고 자갈도 솟아 있습니다. 그래서 먼저 자갈을 덮은 매끈한 면까지 Sphere Tracing처럼 남은 높이에 맞춰 나아갑니다. 비탈이 45도보다 완만해 이 걸음은 면을 지나치지 않습니다. 거기서 자갈의 켜를 아홉 걸음으로 나눠 내려가며 높이를 견주고, 처음 파묻힌 걸음과 그 앞 걸음을 이은 직선에서 닿은 자리를 구합니다. Normal이 조금만 기울어도 닿는 자리가 깊이에 비례해 밀려, 물이 깊을수록 더 일렁입니다.'],
        },
        {
          title: '자갈과 진흙은 어떻게 섞이나',
          text: ['색을 반씩 섞으면 반투명한 진흙이 됩니다. 대신 진흙의 높이와 스캔한 자갈의 높이를 견줘 더 높은 쪽을 그립니다. 진흙이 깊어지면 작은 자갈부터 묻히고 큰 자갈의 등만 남습니다. 낙엽은 바닥을 칸으로 나눠 칸마다 Hash로 있고 없음과 방향을 정하고, 이끼는 크기가 다른 Noise를 겹친 fBm으로 번지게 합니다.'],
        },
        {
          title: '수초는 왜 따로 그리나',
          text: ['수초는 가는 잎이 겹쳐 있어 시선을 따라 걷는 방법으로는 그릴 수 없습니다. 그래서 삼각형으로 짓고 Texture 한 장에 먼저 그립니다. 물이 잔잔하면 물속의 한 점이 수면의 어디로 보이는지 Snell의 법칙으로 정해지므로, Vertex Shader가 점마다 그 자리를 찾아 옮깁니다. 물의 Fragment Shader는 물결 때문에 시선이 더 밀린 만큼만 비켜서 이 Texture를 읽습니다.', '물 위로 자란 풀과 연잎은 같은 모형을 두 번 그립니다. 물 밑의 몫은 이 Texture에 꺾어 그리고, 물 위의 몫은 안뜰과 함께 그립니다. 물낯에 가까울수록 꺾여 밀리는 거리가 0이 되므로 둘은 물낯에서 만납니다.'],
        },
        {
          title: '물속 벽은 어떻게 위의 돌과 이어지나',
          text: ['테두리 돌과 같은 Texture를 같은 World 좌표로 읽으므로 물 높이에서 무늬가 끊기지 않습니다. 돌 사이의 이음매와 돌마다의 밝기도, 테두리를 쌓을 때 쓴 값을 Shader의 상수로 옮겨 그대로 씁니다. 물은 붉은 빛을 먼저 흡수하므로, 깊이에 지수로 줄어드는 세 색의 값을 곱합니다.'],
        },
      ],
      resources: [MATERIAL, SPLASH_READ, { label: 'pond bed', use: 'read', holds: '5cm 칸마다 진흙, 이끼, 수초의 그늘, 바닥의 높이' }, { label: 'pond duckweed', use: 'read', holds: '10cm 칸마다 개구리밥이 덮은 몫' }, { label: 'courtyard pebble surface', use: 'read', holds: '강자갈의 Normal 기울기와 높이' }, { label: 'pond underwater', use: 'read', holds: '꺾여 보이는 자리에 미리 그린 수초와 돌. A는 덮은 몫' }, { label: 'pond plane vertices', use: 'read', holds: '물 판의 네 꼭짓점' }, TARGET],
      code: [
        { source: POND, from: 'let refr = refract(', to: 'let below =', note: '시선을 물속으로 꺾습니다.' },
        { source: POND, fn: 'rwBelow', note: '꺾인 시선이 바닥이나 옆면에 닿는 자리를 구합니다.' },
        { source: POND, fn: 'rwFloor', note: '자갈, 진흙, 낙엽, 이끼를 겹칩니다.' },
        { source: POND, fn: 'bedHeight', note: '자갈과 진흙 가운데 높은 쪽이 바닥의 높이입니다.' },
        { source: POND, fn: 'rwPlants', note: '미리 그린 수초를 물결만큼 비켜 읽습니다.' },
        { source: UNDERWATER, fn: 'vs', note: 'Vertex Shader: 물속의 점이 수면의 어디로 보이는지 찾습니다.' },
        { source: POND, fn: 'rwSide', note: '테두리 돌과 이어지는 물속 벽입니다.' },
        { source: POND, fn: 'rwHash', note: '낙엽이 놓일 칸의 번호를 고르지 않은 수 세 개로 바꿉니다.' },
      ],
      related: [IQ_FBM, JARZYNSKI],
    },
    {
      id: 'above',
      title: 'Reflection: 뒤집어 그린 안뜰',
      text: ['물에는 실제로 서 있는 담과 나무와 석등이 비칩니다. 안뜰을 위아래로 뒤집어 물 밑에 한 번 더 그려 두고, 물이 그 화면을 물결만큼 밀어 읽습니다.'],
      before: below,
      after: above,
      why: [
        {
          title: '왜 뒤집어 그리면 거울이 되나',
          formula: [tex`\mathbf{r} = \mathbf{v} - 2 (\mathbf{v} \cdot \mathbf{n}) \, \mathbf{n} , \quad M(x, y, z) = (x, -y, z)`],
          symbols: [
            { tex: tex`\mathbf{r}`, code: 'let refl', means: '물에서 튕긴 시선' },
            { tex: 'M', code: 'mirrored', means: '물 높이(y = 0)를 거울로 삼은 뒤집기' },
          ],
          text: ['잔잔한 물에서 튕긴 시선이 만나는 점은, 시선을 꺾지 않고 곧장 물 밑으로 보냈을 때 만나는 뒤집힌 점과 화면의 같은 자리에 있습니다. 그래서 카메라를 따로 두지 않고 같은 화면에 한 번 더 그리면 됩니다. 물 밖으로 삐져나온 뒤집힌 모습은 바닥돌과 테두리가 덮어 가립니다.'],
        },
        {
          title: '비구름은 어떻게 두께를 가지나',
          formula: [tex`L = \sum_i T_i \left( 1 - e^{-\sigma \rho_i \Delta t} \right) S_i , \quad T_{i+1} = T_i \, e^{-\sigma \rho_i \Delta t}`],
          symbols: [
            { tex: tex`\rho`, code: 'dense', means: '그 자리의 물방울의 짙기. 3D Noise를 겹쳐 정한다' },
            { tex: 'T', code: 'through', means: '여기까지 오며 가려지지 않고 남은 빛' },
            { tex: 'S', code: 'light', means: '그 자리에서 눈 쪽으로 흩어지는 빛' },
            { tex: tex`\Delta t`, code: 'stride', means: '한 걸음의 길이' },
          ],
          text: [
            'Volumetric Ray Marching입니다. 시선을 320 m에서 1050 m 높이의 구름 층에 쏘아 서른네 걸음으로 나누고, 걸음마다 해 쪽으로 다시 네 걸음을 나가 빛이 지나온 구름의 두께를 잽니다. 그래서 얇은 가장자리는 희게 빛나고 두꺼운 배는 어둡습니다.',
            '구름은 아주 멀어 안뜰을 걸어도 모습이 바뀌지 않습니다. 그래서 화면의 픽셀마다 쏘지 않고, 하늘 반구를 담은 640 × 640 그림에 프레임마다 16분의 1씩 나눠 그립니다. 화면이 커져도 비용이 같고, 하늘과 물에 비친 하늘이 같은 그림을 읽습니다.',
          ],
        },
        {
          title: '잎에는 어떻게 빛이 비치나',
          formula: [tex`L_t = \rho \, e^{-\sigma t} \left( E_{\text{back}} + k \, (\mathbf{v} \cdot \mathbf{h})^3 E \right)`],
          symbols: [
            { tex: 't', code: 'thick', means: '잎의 두께. 잎 모양마다 다르고 잎맥과 접힌 골에서 두껍다' },
            { tex: tex`e^{-\sigma t}`, code: 'leafThrough', means: '잎을 지나며 남는 빛. 노란빛이 더 남아 연둣빛이 된다' },
            { tex: tex`(\mathbf{v} \cdot \mathbf{h})^3`, code: 'toward', means: '빛을 마주 보는 만큼. 앞으로 흩어진 빛이 눈에 바로 든다' },
            { tex: 'E', code: 'seep', means: '잎 뒷면에 닿는 빛. 그림자 속에서도 겹친 잎을 지나 조금 스민다' },
          ],
          text: ['Subsurface Scattering을 얇은 판으로 줄인 것입니다. 피부처럼 두꺼운 물체는 빛이 옆으로 번져 나오지만, 잎은 아주 얇아 들어간 자리의 바로 뒤로 나옵니다. 그래서 화면을 흐리는 단계 없이, 잎의 반대쪽 면이 받은 햇빛과 하늘빛에 두께만큼의 감쇠를 곱해 더합니다.', '그 위에 물막 한 겹을 얹습니다. 물막은 잎맥의 골을 메워 잎보다 매끈하므로 따로 눅인 Normal로 하늘과 담을 비추고, 물방울은 볼록한 면의 기울기로 Normal을 바꿔 칸마다 그립니다.'],
        },
        {
          title: '담과 돌은 어떻게 평평한 면에서 튀어나와 보이나',
          formula: [tex`\mathbf{u}(d) = \mathbf{u}_0 - \frac{\mathbf{v}_{uv}}{\mathbf{v} \cdot \mathbf{n}} \, R \, d , \quad d = 1 - H(\mathbf{u}(d))`],
          symbols: [
            { tex: 'R', code: 'carve', means: '높이 0에서 1까지의 실제 깊이. 담은 3.5cm' },
            { tex: 'H', code: 'surfaceTexture', means: '스캔한 높이' },
            { tex: 'd', code: 'depth', means: '시선이 면 안으로 들어간 깊이' },
            { tex: tex`\mathbf{v}_{uv}`, code: 'slide', means: '시선에서 면을 따라 가는 몫' },
          ],
          text: [
            'Parallax Occlusion Mapping입니다. 시선을 면 안으로 조금씩 밀어 넣다가 처음으로 스캔한 높이 밑에 드는 자리의 색을 읽습니다. 솟은 돌이 뒤의 틈을 가려, 움직이면 깊이가 보입니다. 거기서 다시 빛 쪽으로 여섯 걸음 나가며 솟은 데에 걸리면 어둡게 합니다.',
            '흐린 하늘은 어느 쪽이나 밝아서 요철에 그늘이 지지 않습니다. 그래서 구름 사이로 드는 빛을 하나 두었습니다. 나무와 담쟁이가 그 빛을 가린 그림자는 Shadow Map으로, 구석과 덤불 밑의 그늘은 아홉 방향에서 내려다본 깊이로 구합니다. 안뜰은 움직이지 않으니 둘 다 처음 한 번만 그립니다. 실루엣은 여전히 곧은 것이 이 방법의 한계라, 돌과 나무의 모서리는 실제로 둥글게 깎은 모형입니다.',
          ],
        },
        {
          title: '웅덩이의 물과 바닥돌은 따로 된 두 면이다',
          formula: [tex`D = -\left( B(\mathbf{p}) + (H(\mathbf{p}) - 0.5) \, R \right)`, tex`\mathbf{q} = \mathbf{p} + D \, \mathbf{l}`],
          symbols: [
            { tex: 'D', code: 'deep', means: '그 자리의 물의 깊이. 0보다 작으면 돌이 물 위로 솟아 물을 그리지 않는다' },
            { tex: 'B', code: 'broad', means: '바닥의 넓은 기복. 모형의 높이와 같은 값이다' },
            { tex: 'H', code: 'textureSampleGrad', means: '스캔한 바닥돌의 높이. 이음매가 가장 낮다' },
            { tex: 'R', code: 'STONE_RISE', means: '돌의 높이 차. 4.6 cm다' },
            { tex: tex`\mathbf{l}`, code: 'lean', means: '물에서 꺾인 시선이 1 m 내려가는 동안 옆으로 가는 거리' },
          ],
          text: [
            '바닥돌은 3.5 cm 간격의 그물을 스캔한 높이만큼 밀어 올린 모형이고, 물은 그 위에 놓은 평평한 판입니다. 돌이 판보다 높은 자리에서는 물을 버리므로, 돌의 생김새가 그대로 물가가 됩니다.',
            '물의 셰이더는 수면에서 꺾인 시선이 바닥돌에 닿는 자리를 두 번 고쳐 찾고, 그 돌의 색을 물을 지난 길이만큼 흐리게 합니다. 그래서 물결이 일면 비친 것과 물속의 돌이 서로 다르게 흔들립니다.',
            '물의 판이 못의 물과 같은 높이라, 못을 위해 뒤집어 그린 안뜰이 웅덩이에도 그대로 들어맞는 거울상입니다. 물결도 못과 같은 버퍼에서 와서, 빗줄기가 닿은 바로 그 자리에서 퍼집니다.',
          ],
        },
        {
          title: '물결은 비친 모습을 얼마나 미나',
          formula: [tex`\mathbf{q} = \mathbf{p} + L \, M(\mathbf{r}) , \quad \text{uv} = \text{project}(\mathbf{q})`],
          symbols: [
            { tex: 'L', code: 'material.distance', means: '비치는 것까지의 거리. 7 m로 둔다' },
            { tex: tex`\mathbf{q}`, code: 'let q', means: '튕긴 시선이 닿을 뒤집힌 점' },
          ],
          text: [
            '기울어진 물에서 튕긴 시선을 7 m 따라간 점을 화면에 투영하면, 어느 픽셀을 읽을지 나옵니다. 물이 잔잔하면 제자리이고 기울수록 멀리 밀립니다. 실제 거리는 나무마다 다르지만 일렁이는 물에서는 차이가 보이지 않습니다.',
            '이웃 픽셀끼리 읽는 자리가 많이 벌어지는 먼 곳에서는 흐린 Mip을 읽어 지글거림을 막습니다. 화면 밖에 있는 것은 읽을 수 없어 화면 가장자리의 색으로 메우는 것이 이 방법의 한계입니다.',
          ],
        },
      ],
      resources: [{ label: 'rain cloud map', use: 'both', holds: '하늘 반구의 구름: 빛깔 rgb와 뒤가 비쳐 보이는 몫. Compute가 쓰고 하늘의 Fragment Shader가 읽는다' }, MATERIAL, SPLASH_READ, BACKDROP, { label: 'frame uniforms', use: 'read', holds: '카메라 위치와 행렬' }, TARGET],
      related: [TRANSLUCENCY],
      code: [
        { source: COURTYARD, fn: 'mirrored', note: 'Vertex Shader: 안뜰을 물 밑으로 뒤집습니다.' },
        { source: POND, fn: 'rwAbove', note: 'Fragment Shader: 튕긴 시선이 닿을 화면 자리를 읽습니다.' },
        { source: POND, from: 'let refl = reflect(', to: 'let above =', note: '물결의 Normal로 시선을 튕깁니다.' },
        { source: CLOUDS, from: 'let dense = density(p, true);', to: 'through *= pass_;', note: 'Compute Shader: 구름 속을 한 걸음씩 나가며 빛을 쌓습니다.' },
        { source: COURTYARD, from: 'let thick = body', to: 'color += (base +', note: 'Fragment Shader: 잎의 두께와 보는 방향으로 잎을 지나온 빛을 구합니다.' },
        { source: WET_LEAF, from: 'let life = fract(', to: 'return vec4f(d / radius', note: 'Fragment Shader: 잎에 맺힌 물방울 하나의 수명과 볼록한 면의 기울기입니다.' },
        { source: COURTYARD, from: 'let slide = -vec2f(', to: 'uv += slide * depth;', note: 'Fragment Shader: 시선이 스캔한 높이와 만나는 자리를 찾습니다.' },
        { source: GROUND, from: 'let down = refract(', to: 'let bed = vec3f(', note: 'Fragment Shader: 수면에서 꺾인 시선이 물속 바닥돌에 닿는 자리를 찾습니다.' },
      ],
    },
    {
      id: 'fresnel',
      title: 'Fresnel',
      text: ['곧장 내려다보는 앞쪽은 바닥이, 비스듬히 보는 먼 쪽은 비친 담과 나무가 보이도록 두 그림을 섞습니다.'],
      before: above,
      after: mixed,
      buffers: [shot('fresnel', 'Reflection의 비율 (흴수록 많이 비친다)')],
      why: [
        {
          title: '왜 5제곱이 아니라 1.7제곱인가',
          formula: [tex`F = F_0 + (1 - F_0)(1 - \cos \theta)^{1.7} , \quad F_0 = 0.03`],
          symbols: [
            { tex: tex`\cos \theta`, code: 'let c', means: 'Normal과 시선이 이루는 각의 Cosine' },
            { tex: 'F', code: 'fresnel', means: '반사의 비율' },
          ],
          text: ['Schlick 근사식의 꼴이고, 원래 지수는 5입니다. 실제 물에서는 거의 눕혀 볼 때만 반사가 강해집니다. 여기서는 지수를 1.7로 낮춰 45도쯤 내려다보는 시작 시점에서도 담과 나무가 비치게 했습니다. 실제보다 거울에 가까운, 일부러 고른 값입니다.'],
        },
      ],
      resources: [MATERIAL, SPLASH_READ, TARGET],
      code: [{ source: POND, from: 'let c = clamp(dot(n, -v)', to: 'var color = mix(', note: '보는 각으로 두 그림을 섞습니다.' }],
      related: [SCHLICK],
    },
    {
      id: 'final',
      title: '개구리밥, Glint와 빗줄기',
      text: ['물결의 비탈이 하늘의 밝은 쪽을 비추는 자리에 흰 반짝임을 더하고, 빗줄기를 더하기로 겹칩니다. 고리의 테두리가 또렷해집니다.', '벽 쪽과 연잎 둘레에는 개구리밥이 물빛을 덮습니다. 물결의 기울기만큼 밀리고, 빗방울이 막 지나간 자리는 잠깐 벌어집니다.'],
      before: mixed,
      after: final,
      why: [
        {
          title: '왜 기울어진 곳에서만 반짝이게 하나',
          formula: [tex`G = \max(\mathbf{r} \cdot \mathbf{s}, 0)^{24} \, \text{smoothstep}(0.05, \, 0.35, \, |\nabla h|)`],
          symbols: [
            { tex: tex`\mathbf{s}`, code: 'let sun', means: '밝은 하늘이 있는 방향' },
            { tex: tex`|\nabla h|`, code: 'length(slope)', means: '물결의 기울기' },
          ],
          text: ['앞의 거듭제곱은 튕긴 시선이 밝은 쪽을 향할수록 급하게 커지는 Phong Specular입니다. 그것만 쓰면 잔잔한 물에도 넓은 얼룩이 생깁니다. 비 오는 흐린 하늘에는 해가 없으니, 기울기를 곱해 물결의 마루에만 남깁니다. 물리가 아니라 고리를 읽히게 하려는 연출입니다.'],
        },
        {
          title: '왜 개구리밥을 Mesh로 만들지 않았나',
          text: ['잎 하나가 1cm도 안 되고 못에 수십만 장이 떠 있습니다. Mesh나 Instance로 두면 대부분이 픽셀보다 작아 지글거립니다. 대신 물의 Fragment Shader가 1.7cm 칸마다 둥근 잎 두셋을 식으로 놓고, 둘레 아홉 칸에서 가장 위의 잎을 고릅니다. 칸이 픽셀보다 작아지는 먼 곳은 평균색과 덮은 비율로 바꿉니다.'],
        },
      ],
      resources: [
        MATERIAL,
        { label: 'field particles state', use: 'read', holds: '빗줄기의 자리와 속도 (Vertex Shader)' },
        { label: 'scene depth', use: 'both', holds: '빗줄기가 물 아래로 비치지 않게 하는 Depth Test' },
        TARGET,
      ],
      code: [
        { source: POND, from: 'let sun = normalize(', to: 'color += vec3f(', note: '물결 마루의 반짝임입니다.' },
        { source: DUCKWEED, from: 'for (var k = 0; k < lobes; k++)', to: 'out.cover = ', note: '한 포기의 둥근 잎 가운데 맨 위의 것을 고릅니다.' },
      ],
    },
    {
      id: 'mood',
      title: '비 오는 날의 빛',
      text: ['마지막으로 화면 전체에 어둑한 푸른 회색을 입힙니다. 그늘은 더 짙게 눌리고, 석등의 불빛만 따뜻하게 남습니다.'],
      before: plain,
      after: final,
      why: [
        {
          title: '왜 재질이 아니라 마지막 화면에서 하나',
          formula: [tex`L' = 0.18 \left( \frac{L}{0.18} \right)^{\gamma}`],
          symbols: [
            { tex: tex`L`, code: 'let light', means: '노출을 곱한 픽셀의 밝기 (Luminance)' },
            { tex: tex`\gamma`, code: 'params.contrast', means: '대비. 1보다 크면 가운데 회색 0.18보다 어두운 곳이 더 눌린다' },
          ],
          text: ['물은 뒤집어 그린 안뜰을 화면에서 다시 읽습니다. 재질에서 색을 누르면 물에 비친 담은 두 번 눌립니다. 그래서 재질은 빛의 색만 맡고, 대비와 색조는 모두 그린 뒤 한 번 합니다. 값은 비 오는 풍경 그림의 밝기와 색을 재어 맞춘 것이고, 물리에서 나온 식은 아닙니다.'],
        },
      ],
      resources: [
        { label: 'scene color', use: 'read', holds: '다 그린 장면. Half-float 선형이라 밝은 하늘도 잘리지 않았다' },
        { label: 'post depth', use: 'read', holds: '픽셀까지의 깊이. 멀수록 빗발에 흐려진다' },
        { label: 'rainMood params', use: 'read', holds: '노출, 대비, 색조, 카메라의 가까운 끝과 먼 끝' },
      ],
      code: [{ source: MOOD, from: 'let light = max(dot(c, weigh)', to: 'toned = select(', note: '가운데 회색을 두고 그늘을 누릅니다 (WGSL).' }],
    },
  ],
  credits: [
    { title: 'Worn Mossy Plasterwall', url: 'https://polyhaven.com/a/worn_mossy_plasterwall', author: 'Amal Kumar', license: CC0 },
    { title: 'Precast Stone Paving', url: 'https://polyhaven.com/a/precast_stone_paving', author: 'Dimitrios Savva', license: CC0 },
    { title: 'Gravel Embedded Concrete', url: 'https://polyhaven.com/a/gravel_embedded_concrete', author: 'Charlotte Baglioni', license: CC0 },
    { title: 'Ganges River Pebbles', url: 'https://polyhaven.com/a/ganges_river_pebbles', author: 'Amal Kumar', license: CC0 },
    { title: 'Brown Mud 02', url: 'https://polyhaven.com/a/brown_mud_02', author: 'Rob Tuytel', license: CC0 },
    { title: 'Weathered Planks', url: 'https://polyhaven.com/a/weathered_planks', author: 'Dimitrios Savva, Dario Barresi', license: CC0 },
    { title: 'Roof End Tile (Korea, 8th–9th century)', url: 'https://www.metmuseum.org/art/collection/search/42264', author: 'The Metropolitan Museum of Art', license: CC0 },
    { title: 'Bark Willow 02', url: 'https://polyhaven.com/a/bark_willow_02', author: 'Charlotte Baglioni', license: CC0 },
    { title: 'Leaf Set 027', url: 'https://ambientcg.com/a/LeafSet027', author: 'ambientCG', license: CC0 },
    { title: 'Leaf Set 015', url: 'https://ambientcg.com/a/LeafSet015', author: 'ambientCG', license: CC0 },
    { title: 'Leaf Set 007', url: 'https://ambientcg.com/a/LeafSet007', author: 'ambientCG', license: CC0 },
    { title: 'Leaf Set 024', url: 'https://ambientcg.com/a/LeafSet024', author: 'ambientCG', license: CC0 },
    { title: 'Leaf Set 017', url: 'https://ambientcg.com/a/LeafSet017', author: 'ambientCG', license: CC0 },
    { title: 'Anthurium Botany 01', url: 'https://polyhaven.com/a/anthurium_botany_01', author: 'Rob Tuytel, Rico Cilliers', license: CC0 },
    { title: 'Calathea Orbifolia 01', url: 'https://polyhaven.com/a/calathea_orbifolia_01', author: 'Rob Tuytel, Rico Cilliers', license: CC0 },
    { title: 'Fern 02', url: 'https://polyhaven.com/a/fern_02', author: 'Rob Tuytel, Rico Cilliers', license: CC0 },
    { title: 'Weed Plant 02', url: 'https://polyhaven.com/a/weed_plant_02', author: 'Rob Tuytel, Rico Cilliers', license: CC0 },
    { title: 'Nettle Plant', url: 'https://polyhaven.com/a/nettle_plant', author: 'Rob Tuytel, Rico Cilliers', license: CC0 },
    { title: 'Shrub Sorrel 01', url: 'https://polyhaven.com/a/shrub_sorrel_01', author: 'Rico Cilliers', license: CC0 },
  ],
};
