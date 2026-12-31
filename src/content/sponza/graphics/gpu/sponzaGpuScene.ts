import { Geometry, sphereGeometry } from '../../../../lib/geometry';
import { buildGltfScene, gltfTextures, parseGlb, readMaterials, type GltfDocument, type GltfMaterialInfo, type GltfTextureInfo, type ImageDecoder } from '../../../../lib/gltf';
import { SkyTable } from '../../../../lib/sky';
import { VoxelGi, voxelColor, VoxelScene } from '../../../../lib/gi';
import { isLowQuality } from '../../../../lib/gpu/quality';
import type { Vec3 } from '../../../../lib/math/math';
import { ShadowFeature, SkyOcclusionFeature, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Node, Scene, SceneLights } from '../../../../lib/scene';
import { installShading, PBR_CHANNELS } from '../../../../lib/shading/wgsl';
import type { ImageTexture, TextureImage } from '../../../../lib/texture';
import type { CameraView, FrameView } from '../../../../runtime/frame';
import { GI, GI_LOW, giEnabled, OCCLUSION_TILE, SHADOW_SIZE, skyDirections } from '../../look';
import type { SponzaStage } from '../../stages';
import { TUNED } from '../../tuning';
import { Shelter } from '../../objects/shelter';
import type { WeatherFrame } from '../../objects/weather';
import { sunAt } from '../../objects/daytime';
import { SPONZA_CLOTH, SponzaCloth, sponzaClothKind } from '../sponzaCloth';
import { RainParts } from './rainParts';
import { FLOOR_MATERIAL, MIRROR_MATERIAL, RAIN_TYPES, STONE_MATERIAL } from './rainTypes';
import { SKY_MATERIAL, SPONZA_TYPES } from './sponzaTypes';

/** 하늘 구 반지름 (미터). 카메라 먼 면(120m)보다 안쪽이어야 잘리지 않는다 */
const SKY_RADIUS = 100;
/** 그림을 올릴 때 비스듬히 읽는 정도 (WebGPU는 16까지) */
const ANISOTROPY = 16;

const mix = (a: number, b: number, t: number): number => a + (b - a) * t;
/** 비가 오지 않는 날씨 */
const CLEAR: WeatherFrame = { rain: 0, wet: 0, overcast: 0, time: 0 };
/** 1층 바닥(y = 0)으로 볼 메시: 이만큼 평평하고 이만큼 넓다 (m, m²) */
const FLOOR = { flatness: 0.05, area: 100 };
/** 바닥 밑에 깔린 판으로 볼 높이 (m). 거울상을 가리므로 물막을 그리는 동안 감춘다 */
const UNDER_FLOOR = -0.5;

/**
 * 모델 재질의 변형들 (그림·알파 자르기·양면). 모델(21MB)을 받는 동안 이 변형의 파이프라인을 미리 만든다.
 * 모델과 어긋나도 그 변형을 모델이 온 뒤에 만들 뿐이다
 */
const WARM_VARIANTS: readonly (readonly string[])[] = [['MAP', 'NORMAL_MAP', 'METAL_ROUGH_MAP'], ['MAP', 'NORMAL_MAP', 'METAL_ROUGH_MAP', 'ALPHA_TEST', 'DOUBLE_SIDED'], ['MAP']];
/** 미리 만드는 동안 그림자 보기를 켤 임시 경계 */
const WARM_BOUNDS = { center: [0, 6, 0] as Vec3, radius: 20 };

/** 월드 상자 */
interface Box {
  readonly min: Vec3;
  readonly max: Vec3;
}

export interface SponzaGpuOptions {
  /** 모델 바이트 (GLB) */
  readonly source: () => Promise<ArrayBuffer>;
  /** 그림 풀기. 없으면 그림을 쓰지 않는다 */
  readonly decode: ImageDecoder | null;
  /** 바람에 움직이는 천 (`?cloth=off`·움직임 줄이기면 끈다) */
  readonly cloth: boolean;
  /** 렌더링 단계 보기 (`?stage=`). 없으면 평소 장면 */
  readonly stage?: SponzaStage | null;
  readonly onError: (error: unknown) => void;
}

export { decodeImage } from '../../../../lib/gltf';

/**
 * Sponza의 gpu 길 장면 (docs/content/sponza.md "그리기 길", 포팅 단계 6). 모델·재질·빛·하늘을 짓는다:
 * three.js 없는 glTF 읽기(`lib/gltf`)로 모델을 scene 데이터로 짓고 공용 PBR(바탕·노멀·금속성 거칠기 그림, 알파 자르기)을 입힌다.
 * 햇빛 그림자는 `ShadowFeature`(해 방향이 바뀌거나 천이 움직일 때만 다시), 둘레 빛 가림은 `SkyOcclusionFeature`(처음 한 번)가 그린다.
 * 두 깊이 그림 모두 앞뒤 면을 다 그리고, 알파로 자르는 재질은 깊이에서도 자른다.
 */
export class SponzaGpuScene {
  readonly scene = new Scene('sponza');
  readonly ready: Promise<void>;
  /** 개발 콘솔용 수치 */
  readonly stats = { meshes: 0, triangles: 0, textures: 0 };
  readonly cloth: SponzaCloth | null;
  private readonly lights = new SceneLights();
  private readonly shadow = new ShadowFeature({ size: SHADOW_SIZE, depthBias: 0, slopeBias: 0, redraw: 'changed', cull: 'none' });
  private readonly occlusion = new SkyOcclusionFeature({ size: OCCLUSION_TILE, directions: skyDirections(), cull: 'none' });
  private readonly materials: Material[] = [];
  /** 거울상 재질 (젖은 바닥에 비칠 건물) */
  private readonly mirrors: Material[] = [];
  private readonly rain = new RainParts();
  /** 지금 그리는 해 방향과 그것을 옮긴 때 */
  private sunShown: Vec3 | null = null;
  private sunMovedAt = -Infinity;
  /** 해 높이로 정해지는 하늘빛. 해 색·둘레 빛·간접광이 모두 여기서 나온다 */
  private readonly atmosphere: SkyTable;
  /** 실시간 간접광. 꺼져 있으면 `null` */
  private readonly gi: VoxelGi | null;
  /** 1층 바닥 (모델에는 2cm 떨어진 두 겹이다): 마른 것(`dry`)과 물막이 덮인 것(`film`). 물막은 비가 올 때만 보인다 */
  private readonly floors: { readonly dry: Mesh; readonly film: Mesh }[] = [];
  /** 거울상을 그려도 되는 건물 안 (월드 상자) */
  private inside: Box | null = null;
  private readonly reflected = new Node('sponza reflection');
  private readonly underFloor: Mesh[] = [];
  /** 물막·거울상의 파이프라인이 다 준비됐다. 그 전에는 마른 바닥을 남겨 바닥이 비지 않게 한다 */
  private filmReady = false;
  private filmShown = false;
  /** 지붕 높이 격자 (소리가 읽는다). 모델을 읽기 전에는 없다 */
  shelter: Shelter | null = null;
  private readonly sky = new Material(SKY_MATERIAL.name, {}, 'sponza sky');
  private readonly skyMesh: Mesh;
  private bounds: { center: Vec3; radius: number } | null = null;
  /** 모델이 오기 전에 파이프라인을 만들게 하는, 점으로 접힌 메시들 */
  private readonly warmUp = new Node('sponza warm-up');
  private camera: CameraView | null = null;
  private clothShadowAt = Number.NEGATIVE_INFINITY;
  /** `advance`로 흐른 시간의 합 (초) */
  private elapsed = 0;
  private disposed = false;
  private readonly stage: SponzaStage | null;

  constructor(
    private readonly render: RenderContext,
    options: SponzaGpuOptions,
  ) {
    this.stage = options.stage ?? null;
    installShading(render);
    for (const type of [...SPONZA_TYPES, ...RAIN_TYPES]) render.materials.register(type);
    render.lights = this.lights;
    render.enable(this.shadow);
    render.enable(this.occlusion);
    this.atmosphere = new SkyTable(render.buffers);
    render.enable(this.atmosphere);
    this.gi = giEnabled() ? new VoxelGi(render.buffers, isLowQuality() ? GI_LOW : GI) : null;
    if (this.gi) render.enable(this.gi);
    this.cloth = options.cloth ? new SponzaCloth() : null;
    this.skyMesh = new Mesh(sphereGeometry({ radius: SKY_RADIUS, widthSegments: 48, heightSegments: 24 }), this.sky, 'sponza sky');
    this.skyMesh.frustumCulled = false;
    this.skyMesh.renderOrder = -8;
    this.scene.add(this.skyMesh);
    this.scene.add(this.rain.node);
    this.reflected.visible = false;
    this.scene.add(this.reflected);
    this.addWarmUp();
    render.addScene(this.scene);
    this.ready = options
      .source()
      .then((buffer) => this.load(parseGlb(buffer), options.decode))
      .catch((error: unknown) => options.onError(error));
  }

  private addWarmUp(): void {
    const geometry = new Geometry('sponza warm-up').setAttribute('position', new Float32Array(9), 3).setAttribute('normal', new Float32Array(9), 3).setAttribute('uv', new Float32Array(6), 2);
    for (const defines of WARM_VARIANTS) {
      const material = new Material(STONE_MATERIAL.name, { alphaTest: defines.includes('ALPHA_TEST') ? 0.5 : 0 }, 'sponza warm-up');
      for (const define of defines) material.define(define, true);
      const mesh = new Mesh(geometry, material, 'sponza warm-up');
      mesh.castShadow = mesh.receiveShadow = true;
      mesh.frustumCulled = false;
      this.warmUp.add(mesh);
    }
    this.scene.add(this.warmUp);
  }

  private async load(doc: GltfDocument, decode: ImageDecoder | null): Promise<void> {
    const infos = readMaterials(doc);
    const textures = await this.textures(doc, infos, decode);
    if (this.disposed) return;
    for (const info of infos) {
      this.materials.push(this.material(info, textures, STONE_MATERIAL.name));
      this.mirrors.push(this.material(info, textures, MIRROR_MATERIAL.name));
    }
    const fallback = new Material(STONE_MATERIAL.name, { roughness: 1, metallic: 1, exposure: TUNED.environment.exposure }, 'sponza default');
    const model = buildGltfScene(doc, (index) => this.materials[index] ?? fallback, 'sponza');
    const min = [Infinity, Infinity, Infinity];
    const max = [-Infinity, -Infinity, -Infinity];
    model.root.updateWorld();
    const boxes: Box[] = [];
    for (const { mesh, material } of model.parts) {
      mesh.castShadow = mesh.receiveShadow = true;
      // 경계: 메시 상자의 꼭짓점 여덟을 월드로 옮긴 상자 (three `Box3.setFromObject`)
      const box = mesh.geometry.boundingBox;
      const low: [number, number, number] = [Infinity, Infinity, Infinity];
      const high: [number, number, number] = [-Infinity, -Infinity, -Infinity];
      for (let corner = 0; corner < 8; corner++) {
        const p = mesh.worldMatrix.transformPoint([corner & 1 ? box.max.x : box.min.x, corner & 2 ? box.max.y : box.min.y, corner & 4 ? box.max.z : box.min.z]);
        for (let c = 0; c < 3; c++) {
          low[c] = Math.min(low[c], p[c]);
          high[c] = Math.max(high[c], p[c]);
        }
      }
      for (let c = 0; c < 3; c++) {
        min[c] = Math.min(min[c], low[c]);
        max[c] = Math.max(max[c], high[c]);
      }
      boxes.push({ min: low, max: high });
      const kind = sponzaClothKind(material);
      if (kind && this.cloth) this.addCloth(mesh, kind);
      this.stats.meshes++;
      this.stats.triangles += mesh.geometry.drawCount / 3;
    }
    const center: Vec3 = [(min[0] + max[0]) / 2, (min[1] + max[1]) / 2, (min[2] + max[2]) / 2];
    this.bounds = { center, radius: Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2 };
    this.occlusion.setArea(this.bounds);
    this.prepareRain(model.parts, boxes, { min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]] }, (index) => this.material(infos[index], textures, FLOOR_MATERIAL.name));
    this.prepareGi(model.parts, { min: [min[0], min[1], min[2]], max: [max[0], max[1], max[2]] }, infos, textures);
    this.scene.remove(this.warmUp);
    this.scene.add(model.root);
  }

  /** 간접광이 쓸 복셀 장면: 면마다 재질의 평균 색을 칸에 담는다. 알파로 자르는 잎은 성겨서 뺀다 */
  private prepareGi(parts: readonly { readonly mesh: Mesh; readonly material?: number }[], all: Box, infos: readonly GltfMaterialInfo[], textures: ReadonlyMap<number, ImageTexture>): void {
    if (!this.gi) return;
    const pad = GI.cell;
    const voxels = new VoxelScene([all.min[0] - pad, all.min[1] - pad, all.min[2] - pad], [all.max[0] + pad, all.max[1] + pad, all.max[2] + pad], GI.cell);
    const colors = infos.map((info) => {
      const picture = info.baseColorTexture && textures.get(info.baseColorTexture.image);
      const average = (picture && averageColor(picture.image)) ?? [0.5, 0.5, 0.5];
      return average.map((v, c) => v * info.baseColor[c]);
    });
    for (const { mesh, material } of parts) {
      if (material !== undefined && infos[material]?.alphaCutoff > 0) continue;
      const world = worldPositions(mesh);
      const { index, drawCount } = mesh.geometry;
      const color = material === undefined ? voxelColor([0.5, 0.5, 0.5]) : voxelColor(colors[material], sponzaClothKind(material) !== null);
      for (let k = 0; k + 2 < drawCount; k += 3) {
        const [a, b, c] = index ? [index[k], index[k + 1], index[k + 2]] : [k, k + 1, k + 2];
        voxels.addTriangle(world(a), world(b), world(c), color);
      }
    }
    this.gi.setScene(voxels);
  }

  /** 비에 쓸 것을 모델에서 고른다: 지붕 높이 격자, 물막을 덮을 1층 바닥, 거기 비칠 거울상, 거울상을 가리는 바닥 밑 판 */
  private prepareRain(parts: readonly { readonly mesh: Mesh; readonly material?: number }[], boxes: readonly Box[], all: Box, film: (material: number) => Material): void {
    const shelter = new Shelter([all.min[0], all.min[2]], [all.max[0], all.max[2]]);
    parts.forEach(({ mesh, material }, at) => {
      const box = boxes[at];
      const world = worldPositions(mesh);
      const index = mesh.geometry.index;
      const count = mesh.geometry.drawCount;
      const under: number[] = [];
      const rest: number[] = [];
      for (let k = 0; k + 2 < count; k += 3) {
        const [a, b, c] = index ? [index[k], index[k + 1], index[k + 2]] : [k, k + 1, k + 2];
        const [p, q, r] = [world(a), world(b), world(c)];
        shelter.addTriangle(p, q, r);
        (Math.max(p[1], q[1], r[1]) < UNDER_FLOOR ? under : rest).push(a, b, c);
      }
      const area = (box.max[0] - box.min[0]) * (box.max[2] - box.min[2]);
      const isFloor = Math.max(Math.abs(box.min[1]), Math.abs(box.max[1])) < FLOOR.flatness && area > FLOOR.area;
      if (isFloor && material !== undefined && this.materials[material]) {
        const wet = this.twin(mesh, film(material), 'sponza wet floor');
        wet.castShadow = wet.receiveShadow = true;
        wet.renderOrder = -4;
        wet.visible = false;
        this.floors.push({ dry: mesh, film: wet });
        return;
      }
      if (under.length > 0 && rest.length > 0) {
        const plate = new Geometry(`${mesh.geometry.label} under floor`);
        for (const [name, attribute] of mesh.geometry.attributes) plate.setAttribute(name, attribute);
        const below = this.twin(mesh, mesh.material, 'sponza under floor', plate.setIndex(under));
        below.castShadow = below.receiveShadow = true;
        this.underFloor.push(below);
        mesh.geometry.setIndex(rest);
      } else if (under.length > 0) this.underFloor.push(mesh);
      const mirror = material === undefined ? undefined : this.mirrors[material];
      if (mirror && box.max[1] > 0) {
        const twin = this.twin(mesh, mirror, 'sponza mirror', mesh.geometry, this.reflected);
        twin.receiveShadow = true;
        // 경계 구는 바닥 위 제자리 것이라 화면 고르기에 쓸 수 없다. 진짜 건물 뒤에 그려 가린 곳은 깊이로 거른다
        twin.frustumCulled = false;
        twin.renderOrder = 6;
      }
    });
    this.shelter = shelter;
    this.inside = all;
  }

  /** 같은 자리에 다른 재질로 한 번 더 그리는 메시 */
  private twin(mesh: Mesh, material: Material, name: string, geometry = mesh.geometry, parent: Node = this.scene): Mesh {
    const twin = new Mesh(geometry, material, name);
    twin.setLocalMatrix(mesh.worldMatrix.elements);
    parent.add(twin);
    return twin;
  }

  /** 재질이 쓰는 glTF 그림을 모두 풀어 텍스처로 */
  private async textures(doc: GltfDocument, infos: readonly GltfMaterialInfo[], decode: ImageDecoder | null): Promise<Map<number, ImageTexture>> {
    const out = await gltfTextures(doc, infos, decode, { anisotropy: ANISOTROPY, label: 'sponza' });
    this.stats.textures = out.size;
    return out;
  }

  /** glTF 재질을 같은 그림과 값을 쓰는 PBR 재질로 (`type`: 공용 PBR에 비의 막을 단 타입) */
  private material(info: GltfMaterialInfo, textures: ReadonlyMap<number, ImageTexture>, type: string): Material {
    const m = TUNED.material;
    const material = new Material(
      type,
      {
        baseColor: [info.baseColor[0], info.baseColor[1], info.baseColor[2]],
        metallic: info.metallic,
        roughness: info.roughness,
        alphaTest: info.alphaCutoff,
        normalScale: m.normalScale,
        exposure: TUNED.environment.exposure,
      },
      `sponza material ${info.index}`,
    );
    const slot = (name: string, define: string, texture: GltfTextureInfo | null) => {
      const found = texture && textures.get(texture.image);
      if (!found) return;
      material.setTexture(name, found);
      material.define(define, true);
    };
    slot('map', 'MAP', info.baseColorTexture);
    slot('normalMap', 'NORMAL_MAP', info.normalTexture);
    slot('metalRough', 'METAL_ROUGH_MAP', info.metallicRoughnessTexture);
    if (info.alphaCutoff > 0) material.define('ALPHA_TEST', true);
    if (info.doubleSided) material.define('DOUBLE_SIDED', true);
    return material;
  }

  /** 천 메시를 천 시뮬레이션에 넘긴다 (자리·법선을 제 배열로 떼어 낸다. 경계 구는 움직일 때마다 다시 잰다) */
  private addCloth(mesh: Mesh, kind: 'hanging' | 'draped'): void {
    const geometry = mesh.geometry;
    const position = geometry.getAttribute('position');
    const normal = geometry.getAttribute('normal');
    if (!position || !normal || position.itemSize !== 3 || normal.itemSize !== 3) return;
    const positions = Float32Array.from(position.array as ArrayLike<number>);
    const normals = Float32Array.from(normal.array as ArrayLike<number>);
    geometry.setAttribute('position', positions, 3);
    geometry.setAttribute('normal', normals, 3);
    this.cloth!.add({ positions, normals, world: mesh.worldMatrix.elements, written: () => geometry.markChanged() }, kind);
  }

  /** 장면 시각 (초): `advance`로 흐른 시간의 합 */
  get seconds(): number {
    return this.elapsed;
  }

  /** `dt`초만큼 장면 시각을 흘려 천을 바람에 움직인다 (콘텐츠 `update`가 프레임 시간을 넘긴다. 천은 누적 시각을 받는다) */
  advance(dt: number): void {
    this.elapsed += dt;
    if (this.bounds) this.cloth?.update(this.elapsed, this.camera);
  }

  /** 튜닝 값과 날씨를 빛·재질·하늘에 쓴다. 그리기 전에 부른다 (`hdr`: HDR 카메라로 볼지) */
  sync(view: FrameView, hdr: boolean, weather: WeatherFrame = CLEAR, sunNow: Vec3 = sunAt(TUNED.environment.startHour)): void {
    const clock = performance.now();
    if (!this.sunShown || clock - this.sunMovedAt >= SUN_INTERVAL) {
      if (this.sunShown?.some((v, i) => v !== sunNow[i]) !== false) this.sunMovedAt = clock;
      this.sunShown = sunNow;
    }
    const sun = this.sunShown;
    this.camera = view.camera;
    const e = TUNED.environment;
    const m = TUNED.material;
    const r = TUNED.rain;
    const cloudy = weather.overcast;
    const scale = (c: readonly number[], k: number): Vec3 => [c[0] * k, c[1] * k, c[2] * k];
    const daylight = this.atmosphere.update(sun, e.haze);
    // 비구름은 그 위에 닿은 빛만큼 밝다. 낮은 해에는 어둡고, 구름이 섞어 붉은 기는 반만 남는다
    const above = daylight.sun.map((v, c) => v * Math.max(sun[1], 0) + daylight.sky[c]);
    const level = luminance(above);
    const cloudLight = above.map((v) => (mix(1, v / level, 0.5) * level) / FULL_DAYLIGHT);
    const clouded = (c: readonly number[], k: number): Vec3 => [c[0] * cloudLight[0] * k, c[1] * cloudLight[1] * k, c[2] * cloudLight[2] * k];
    const { stage } = this;
    const sunLight = scale(daylight.sun, e.sunIntensity * mix(1, r.sunKeep, cloudy));
    const clearSky = scale(daylight.sky, e.sunIntensity * e.ambientIntensity);
    const skyLight = clearSky.map((v, c) => mix(v, clouded(r.skyColor, r.ambientIntensity)[c], cloudy)) as [number, number, number];
    // 간접광이 꺼졌거나 아직 준비되지 않았을 때의 고른 땅 빛
    const groundLight = skyLight.map((v, c) => (sunLight[c] * Math.max(sun[1], 0) + v) * PLAIN_BOUNCE) as [number, number, number];
    // 아침·저녁과 비에는 카메라를 연다: 마당이 받는 빛이 줄어든 만큼의 일부(`adapt`)를 되돌린다. 마당과 회랑의 밝기 비는 그대로다
    const outside = luminance(sunLight.map((v, c) => v * Math.max(sun[1], 0) + skyLight[c]));
    const exposure = e.exposure * (Math.max(1, (FULL_DAYLIGHT * e.sunIntensity) / Math.max(outside, 1e-3)) ** e.adapt);
    // 단계 보기는 빛을 끄기만 한다. 노출과 간접광 계산은 평소 빛을 그대로 쓴다
    this.lights.setSun(sun, stage?.sun === false ? DARK : sunLight);
    if (stage?.sky === false) this.lights.setAmbient(DARK, DARK);
    else this.lights.setAmbient(skyLight, groundLight);
    const b = this.bounds ?? WARM_BOUNDS;
    const shadow = { center: b.center, radius: b.radius, distance: b.radius * 2, range: [b.radius * 0.5, b.radius * 3.5] as const, bias: m.shadowBias, normalBias: m.shadowNormalBias, softness: 1.5 };
    if (stage?.shadow === false) this.lights.setShadow(null);
    else if (JSON.stringify(this.lights.sun.shadow) !== JSON.stringify(shadow)) this.lights.setShadow(shadow);
    this.gi?.setLighting({ sunDirection: sun, sun: sunLight, sky: skyLight, lift: TUNED.gi.lift, through: TUNED.gi.through });
    this.occlusion.setReading(m.occlusionBias, stage?.occlusion === false ? 0 : m.occlusionStrength);
    for (const material of [...this.materials, ...this.mirrors]) material.set('exposure', exposure).set('normalScale', m.normalScale);
    const film = this.showFilm(view.camera, weather);
    const films = this.floors.map((floor) => floor.film.material);
    for (const material of films) material.set('exposure', exposure).set('normalScale', m.normalScale);
    for (const material of [...this.materials, ...films]) {
      material
        .set('wet', weather.wet)
        .set('rain', weather.rain)
        .set('overcast', cloudy)
        // 물결 해시가 큰 수에서 흐려지지 않게 되감는다
        .set('rainTime', weather.time % 600)
        .set('darken', r.darken)
        .set('wetRoughness', r.wetRoughness)
        .set('puddle', r.puddle)
        .set('puddleScale', r.puddleScale)
        .set('ripple', r.ripple)
        .set('reflection', r.reflection)
        .set('edge', r.edge);
    }
    const { gi } = this;
    for (const material of [...this.materials, ...films, ...this.mirrors]) {
      if (gi) material.setBuffer('probes', gi.probes).set('giMin', [...gi.probeMin]).set('giSpacing', gi.spacing).set('giSize', [...gi.probeSize]);
      material.set('giStrength', gi?.ready && stage?.gi !== false ? TUNED.gi.strength : 0);
      if (stage?.channel) material.define('CHANNEL_VIEW', true).set('channel', PBR_CHANNELS[stage.channel]);
    }
    this.materials.forEach((material, index) => sponzaClothKind(index) && material.set('giThrough', TUNED.gi.through));
    this.rain.sync(weather, scale(skyLight, exposure));
    // 천이 움직이는 동안 햇빛 그림자를 `shadowInterval`마다 다시 그린다
    const now = performance.now();
    if (this.cloth?.changed && now - this.clothShadowAt >= SPONZA_CLOTH.shadowInterval * 1000) {
      this.shadow.invalidate();
      this.cloth.changed = false;
      this.clothShadowAt = now;
    }
    const radius = (e.sunDiscDegrees * Math.PI) / 180;
    this.skyMesh.setPosition(view.camera.position[0], view.camera.position[1], view.camera.position[2]);
    this.skyMesh.visible = stage?.sky !== false && !stage?.channel;
    this.sky
      .setBuffer('skyTable', this.atmosphere.table)
      .set('cloudZenith', clouded(r.skyZenith.map(linear), r.skyBrightness * exposure))
      .set('cloudHorizon', clouded(r.skyHorizon.map(linear), r.skyBrightness * exposure))
      .set('cloudy', cloudy)
      .set('mirror', film ? 1 : 0)
      .set('hdr', hdr ? 1 : 0)
      // 하늘도 재질과 같은 장면 밝기 배율(`exposure`)을 받는다. 그래야 하늘과 마당의 밝기 비가 노출과 상관없다.
      .set('brightness', e.sunIntensity * exposure)
      .set('sunDirection', sun)
      .set('sunColor', scale(daylight.sun, e.sunDisc * exposure * (1 - cloudy)))
      .set('sunInner', Math.cos(radius * 0.8))
      .set('sunOuter', Math.cos(radius * 1.25));
  }

  /**
   * 젖은 동안 1층 바닥을 물막으로 바꾸고 그 아래에 거울상을 그린다. 거울상은 바닥으로만 보여야 하므로 카메라가 건물 안 바닥 위에 있을 때만이다.
   * 처음 켤 때는 파이프라인이 다 준비될 때까지 마른 바닥을 함께 둔다.
   */
  private showFilm(camera: CameraView, weather: WeatherFrame): boolean {
    if (!this.inside || this.floors.length === 0) return false;
    const [x, y, z] = camera.position;
    const { min, max } = this.inside;
    const shown = weather.wet > 0 && y > FLOOR.flatness && x > min[0] && x < max[0] && z > min[2] && z < max[2];
    if (shown && this.filmShown && this.render.pendingDraws === 0) this.filmReady = true;
    this.filmShown = shown;
    const film = shown && this.filmReady;
    this.reflected.visible = shown;
    for (const floor of this.floors) {
      floor.film.visible = shown;
      floor.dry.visible = !film;
    }
    for (const mesh of this.underFloor) mesh.visible = !film;
    return film;
  }

  dispose(): void {
    this.disposed = true;
    this.render.removeScene(this.scene);
    this.render.disable(this.shadow.name);
    this.render.disable(this.occlusion.name);
    this.render.disable(this.atmosphere.name);
    if (this.gi) this.render.disable(this.gi.name);
  }
}

/** 메시 꼭짓점의 월드 자리를 읽는 함수 */
function worldPositions(mesh: Mesh): (vertex: number) => Vec3 {
  const position = mesh.geometry.attribute('position');
  const cache = new Map<number, Vec3>();
  return (vertex) => {
    let p = cache.get(vertex);
    if (!p) {
      const w = mesh.worldMatrix.transformPoint([position.get(vertex, 0), position.get(vertex, 1), position.get(vertex, 2)]);
      cache.set(vertex, (p = [w[0], w[1], w[2]]));
    }
    return p;
  };
}

/** 해를 끄는 동안 하늘과 그림자를 다시 만드는 간격 (밀리초). 프레임마다 하면 60fps를 놓친다 */
const SUN_INTERVAL = 33;
/** 처음 시각의 맑은 하늘 아래 평평한 땅이 받는 빛 (대기 밖 해 1): 비구름 색을 맞춘 밝기 */
const FULL_DAYLIGHT = 0.92;
/** 간접광 없이 그릴 때, 땅이 받은 빛 가운데 둘레로 고르게 되비친다고 보는 몫 */
const PLAIN_BOUNCE = 0.07;
const DARK: Vec3 = [0, 0, 0];
const luminance = (c: readonly number[]) => 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2];
/** sRGB 화면값 → 선형 */
const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

/** 그림의 평균 색 (선형). 작은 캔버스에 줄여 그려 읽는다. 캔버스가 없으면 `null` */
function averageColor(image: TextureImage): number[] | null {
  if (typeof OffscreenCanvas === 'undefined') return null;
  const size = 16;
  const context = new OffscreenCanvas(size, size).getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.imageSmoothingQuality = 'high';
  context.drawImage(image, 0, 0, size, size);
  const { data } = context.getImageData(0, 0, size, size);
  const sum = [0, 0, 0];
  let weight = 0;
  for (let i = 0; i < data.length; i += 4) {
    const alpha = data[i + 3] / 255;
    for (let c = 0; c < 3; c++) sum[c] += (data[i + c] / 255) ** 2.2 * alpha;
    weight += alpha;
  }
  return weight > 0 ? sum.map((v) => v / weight) : null;
}
