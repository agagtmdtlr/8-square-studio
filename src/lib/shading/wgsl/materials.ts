import type { MaterialType } from '../../render';
import { SAMPLERS } from '../../gpu';
import type { Material } from '../../scene';
import { PBR_DEFAULTS } from '../styles/pbr/pbrDefaults';
import { TOON_DEFAULTS } from '../styles/toon/toonMaterial';
import outlineSource from './outlineMaterial.wgsl?raw';
import pbrSource from './pbrMaterial.wgsl?raw';
import toonSource from './toonMaterial.wgsl?raw';

/**
 * 공용 재질 타입 (gpu 길, docs/lib/shading/wgsl.md). three 길의 공용 스타일(`styles/toon`·`styles/outline`·`styles/pbr`)과 같은 옵션 이름·식이다.
 * 콘텐츠는 `installShading(render)`로 조각과 함께 등록하고 scene `Material`에 이 이름과 값을 준다. 게임·씬마다 셰이더를 따로 만들지 않고 먼저 이것을 쓴다.
 */

/**
 * 툰: sRGB 바탕색, 세 단계 밝기, 밝은 띠, 바래기·번쩍임. 인스턴스 색이 있으면 `color` 대신 그 색.
 * 앞뒤를 모두 그리려면 `DOUBLE_SIDED` 변형을 켠다 (컬링만 끈다: TSL판 `side: DoubleSide`처럼 뒷면도 지오메트리 법선 그대로 음영을 진다).
 */
export const TOON_MATERIAL: MaterialType = {
  name: 'toon',
  params: [
    { name: 'color', type: 'vec3f', default: [1, 1, 1] },
    /** 밝음 시작, 중간 시작 (N·L) */
    { name: 'shadeEdges', type: 'vec2f', default: TOON_DEFAULTS.shadeEdges },
    { name: 'rim', type: 'f32', default: TOON_DEFAULTS.rim },
    /** 밝음, 중간, 어두움 */
    { name: 'shadeLevels', type: 'vec3f', default: TOON_DEFAULTS.shadeLevels },
    { name: 'fade', type: 'f32', default: 0 },
    /** `fade`가 다가가는 종이색 (sRGB) */
    { name: 'paper', type: 'vec3f', default: TOON_DEFAULTS.paper },
    { name: 'flash', type: 'f32', default: 0 },
  ],
  vertex: ['position'],
  optionalVertex: ['normal'],
  /** VIEW_*는 기술 페이지의 단계 보기 (docs/content/tech.md): 고른 색, 법선, 인스턴스 번호, 끊기 전의 빛 */
  defines: ['DOUBLE_SIDED', 'VIEW_FLAT', 'VIEW_NORMAL', 'VIEW_INSTANCE', 'VIEW_LAMBERT'],
  state: (material) => (doubleSided(material) ? { cull: 'none' } : {}),
  shader: toonSource,
};

/** 외곽선: 뒷면 껍데기를 화면에서 `thickness` 픽셀 밀어낸 잉크 (sRGB). 그림자를 드리우지 않는다 */
export const OUTLINE_MATERIAL: MaterialType = {
  name: 'outline',
  params: [
    { name: 'ink', type: 'vec3f', default: [0.05, 0.05, 0.08] },
    /** 테두리 두께 (그리는 타깃 픽셀) */
    { name: 'thickness', type: 'f32', default: 2 },
    /** RECEDE를 켰을 때 껍데기를 카메라 뒤로 물리는 거리 (월드) */
    { name: 'recede', type: 'f32', default: 0 },
  ],
  vertex: ['position'],
  optionalVertex: ['normal'],
  defines: ['RECEDE'],
  state: { cull: 'front', castShadow: false },
  shader: outlineSource,
};

const d = PBR_DEFAULTS;

/**
 * 채널 보기의 번호 (`channel` 값, 셰이더 `channelColor`). CHANNEL_VIEW 변형을 켠 재질은 음영 대신 이 중간 값 하나를 그린다
 * (기술 페이지와 디버그용, docs/content/tech.md). 변형이라 켜지 않은 재질에는 비용이 없다.
 */
export const PBR_CHANNELS = { base: 1, faceNormal: 2, normal: 3, roughness: 4, metallic: 5, shadow: 6, sky: 7, bounce: 8, panelShadow: 9, lightMask: 10 } as const;
export type PbrChannel = keyof typeof PBR_CHANNELS;

const doubleSided = (material: Material) => material.defines().some(([name, value]) => name === 'DOUBLE_SIDED' && value !== false);

/**
 * PBR: 금속성·거칠기, 해(그림자 받기)·판 광원·반구 앰비언트, 노출, 프레임 톤 매핑. 값 이름은 three 길 `PbrOptions`와 같다.
 * `opacity` < 1이면 반투명 통·미리 곱한 알파로 그리고 그림자를 드리우지 않는다. 앞뒤를 모두 그리려면 `DOUBLE_SIDED` 변형을 켠다 (컬링을 끄고 뒷면은 법선을 뒤집는다).
 */
/** PBR 템플릿에서 콘텐츠 막 함수가 들어갈 자리 */
const COAT_MARK = '//#coat';

/** 막 없는 PBR의 `pbrCoat`: 그대로 돌려준다 */
const NO_COAT = /* wgsl */ `fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  return surface;
}`;

/** PBR 템플릿에서 꼭짓점 막 함수가 들어갈 자리 */
const WORLD_MARK = '//#world';

/** 꼭짓점 막 없는 PBR의 `pbrWorld`: 모델 행렬(인스턴스 포함)로 옮긴다 */
const PLAIN_WORLD = /* wgsl */ `fn pbrWorld(v: VertexIn) -> vec4f {
  return modelMatrix(v) * vec4f(v.position, 1.0);
}`;

/** PBR 템플릿에서 보는 자리 함수가 들어갈 자리 */
const VIEW_MARK = '//#view';

/** 거울상이 아닌 PBR: 월드 자리를 그대로 그린다 */
const PLAIN_VIEW = /* wgsl */ `const PBR_FLIPPED = false;
fn pbrView(world: vec4f) -> vec4f {
  return world;
}`;

/** 월드 y = 0 평면의 거울상: 화면 자리만 뒤집고 빛·그림자는 제자리 값으로 계산한다 (앞뒤 면이 바뀐다) */
const MIRROR_VIEW = /* wgsl */ `const PBR_FLIPPED = true;
fn pbrView(world: vec4f) -> vec4f {
  return vec4f(world.x, -world.y, world.zw);
}`;

const pbrShader = (coat: string, world: string, view = PLAIN_VIEW): string => pbrSource.replace(COAT_MARK, coat).replace(WORLD_MARK, world).replace(VIEW_MARK, view);

export const PBR_MATERIAL: MaterialType = {
  name: 'pbr',
  params: [
    { name: 'baseColor', type: 'vec3f', default: d.baseColor },
    { name: 'metallic', type: 'f32', default: d.metallic },
    { name: 'emissive', type: 'vec3f', default: d.emissive },
    { name: 'roughness', type: 'f32', default: d.roughness },
    { name: 'sheen', type: 'vec3f', default: d.sheen },
    { name: 'opacity', type: 'f32', default: d.opacity },
    { name: 'translucency', type: 'vec3f', default: d.translucency },
    { name: 'exposure', type: 'f32', default: d.exposure },
    /** 해짐 채널 넷의 무게 */
    { name: 'wearWeights', type: 'vec4f', default: [0, 0, 0, 0] },
    { name: 'sheenRoughness', type: 'f32', default: d.sheenRoughness },
    /** 무늬 번호 (`SURFACE_KINDS`, -1 끔). SURFACE 변형을 켜야 읽는다 */
    { name: 'surface', type: 'f32', default: d.surface },
    /** 월드 1 = 몇 미터 (무늬·요철의 잣대) */
    { name: 'metersPerUnit', type: 'f32', default: d.metersPerUnit },
    { name: 'mapBump', type: 'f32', default: d.mapBump },
    { name: 'normalScale', type: 'f32', default: d.normalScale },
    { name: 'alphaTest', type: 'f32', default: d.alphaTest },
    { name: 'wearEdge', type: 'f32', default: 0 },
    { name: 'wearStrength', type: 'f32', default: d.wearStrength },
    /** 해짐 그림 한 칸의 크기 (미터) */
    { name: 'wearTile', type: 'f32', default: d.wearTile },
    /** 0보다 크면 해짐 그림을 세 축 대신 uv × 이 값으로 읽는다 (정점이 옮겨 다니는 천: 흔적이 천에 붙어 다닌다, three 길 `wear.uvScale`) */
    { name: 'wearUvScale', type: 'f32', default: 0 },
    /** 해를 받는 배율 (해 색에 곱한다, three 길 `lightColor` 덮어쓰기) */
    { name: 'lightScale', type: 'f32', default: 1 },
    /** 환경 맵 세기와 가장 흐린 밉 단계. ENV_MAP 변형을 켜야 읽는다 */
    { name: 'envIntensity', type: 'f32', default: 1 },
    { name: 'envMaxLod', type: 'f32', default: 8 },
    /** 직사광 가림 그림의 자리 (월드 → 그림 uv). LIGHT_MASK 변형을 켜야 읽는다 */
    { name: 'lightMaskMatrix', type: 'mat4x4f', default: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] },
    /** 보여 줄 중간 값 (`PBR_CHANNELS`). CHANNEL_VIEW 변형을 켜야 읽는다 */
    { name: 'channel', type: 'f32', default: 0 },
  ],
  textures: [{ name: 'map' }, { name: 'metalRough' }, { name: 'normalMap' }, { name: 'wear' }, { name: 'env', dimension: 'cube' }, { name: 'lightMask', sampler: SAMPLERS.linearClamp }],
  vertex: ['position'],
  optionalVertex: ['normal', 'uv', 'color', 'localPosition', 'localNormal'],
  batch: true,
  defines: ['MAP', 'MAP_BUMP', 'METAL_ROUGH_MAP', 'NORMAL_MAP', 'SURFACE', 'WEAR', 'SHEEN', 'TRANSLUCENCY', 'ALPHA_TEST', 'DOUBLE_SIDED', 'ENV_MAP', 'LIGHT_MASK', 'CHANNEL_VIEW'],
  state: (material) => {
    const opacity = material.get('opacity');
    const cull: GPUCullMode = doubleSided(material) ? 'none' : 'back';
    return typeof opacity === 'number' && opacity < 1 ? { bucket: 'transparent', blend: 'premultiplied', depthWrite: false, cull } : { cull };
  },
  shader: pbrShader(NO_COAT, PLAIN_WORLD),
  depthFragment: { entry: 'fsDepth', when: 'ALPHA_TEST' },
};

/** 콘텐츠 막을 단 PBR 타입 (`pbrCoatMaterial`) */
export interface PbrCoatOptions {
  /** 재질 타입 이름 (`<콘텐츠>.<이름>`) */
  readonly name: string;
  /**
   * 막 함수와 그것이 쓰는 것 (WGSL). `fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface`를 둔다.
   * `normal`은 요철을 넣지 않은 면 법선, `surface.normal`은 음영 법선(고치지 않으면 그대로 넘긴다), `input`은 PBR 정점 출력(`uv`·`localPosition`·`localNormal`·`color`)이다. `#import`로 공용 조각을 부를 수 있다.
   */
  readonly coat?: string;
  /**
   * 꼭짓점 막 (WGSL): `fn pbrWorld(v: VertexIn) -> vec4f`가 꼭짓점의 월드 자리를 낸다 (TSL판 `PbrOptions.position`). 인스턴스 행렬은
   * `instanceTransform(v)`, 객체 행렬은 `object.world`로 읽는다. 깊이 맛(`DEPTH_PASS`)에서도 같은 함수를 부른다.
   */
  readonly world?: string;
  /** 월드 y = 0 평면의 거울상으로 그린다 (바닥 물막에 비칠 장면). 앞뒤 면이 바뀌므로 면 고르기도 뒤집고 그림자는 드리우지 않는다 */
  readonly mirror?: boolean;
  /** 막이 읽는 재질 값 (PBR 값 뒤에 붙는다) */
  readonly params?: MaterialType['params'];
  /** 막이 읽는 텍스처 자리 (PBR 자리 뒤에 붙는다) */
  readonly textures?: MaterialType['textures'];
  /** 막이 읽는 저장 버퍼 자리 (`BufferRef`를 꽂는다. 예: GI 프로브) */
  readonly buffers?: MaterialType['buffers'];
}

/**
 * 공용 PBR에 콘텐츠 막을 단 재질 타입을 만든다 (TSL판 `PbrOptions.coat`, docs/lib/shading/wgsl.md "콘텐츠 막"). 빛·그림자·톤 매핑·변형은 공용 PBR 그대로이고,
 * 막 함수가 빛을 받기 전 바탕색·거칠기·금속성·음영 법선을 고친다 (행성 땅 색처럼 높이·기울기로 칠하는 재질).
 */
export function pbrCoatMaterial(options: PbrCoatOptions): MaterialType {
  return {
    ...PBR_MATERIAL,
    name: options.name,
    params: [...PBR_MATERIAL.params, ...(options.params ?? [])],
    textures: [...(PBR_MATERIAL.textures ?? []), ...(options.textures ?? [])],
    ...(options.buffers ? { buffers: options.buffers } : {}),
    shader: pbrShader(options.coat ?? NO_COAT, options.world ?? PLAIN_WORLD, options.mirror ? MIRROR_VIEW : PLAIN_VIEW),
    ...(options.mirror ? { state: (material: Material) => ({ cull: doubleSided(material) ? ('none' as const) : ('front' as const), castShadow: false }) } : {}),
    // 막은 객체 행렬·인스턴스로 무엇을 하는지 몰라 묶지 않는다 (필요하면 콘텐츠가 따로 켠다)
    batch: false,
  };
}

/** 공용 재질 타입 전부 (등록 차례) */
export const SHARED_MATERIALS: readonly MaterialType[] = [TOON_MATERIAL, OUTLINE_MATERIAL, PBR_MATERIAL];
