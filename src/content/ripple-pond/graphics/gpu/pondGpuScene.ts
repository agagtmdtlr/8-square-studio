import { planeGeometry, sphereGeometry, type Geometry } from '../../../../lib/geometry';
import { FieldParticles, STREAK_MATERIAL, streakMesh } from '../../../../lib/particles';
import { ShadowFeature, SkyOcclusionFeature, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene, SceneLights } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { DataTexture } from '../../../../lib/texture';
import { VectorField } from '../../../../lib/vectorField';
import { driftGeometry, MAX_DRIFT } from '../../objects/driftLeaves';
import { courtyardGeometry } from '../../objects/courtyard';
import { dripGeometry } from '../../objects/eaves';
import { hardTops } from '../../objects/hardTops';
import { KEY, POOL, WALL, YARD_SHARE } from '../../objects/layout';
import { groundGeometry, puddleGeometry } from '../../objects/pavement';
import { WEED_COLUMNS, WEED_ROWS, weedMap } from '../../objects/duckweed';
import { BED_COLUMNS, BED_ROWS, bedMap } from '../../objects/pondBed';
import { gustAt, WIND_TOWARD } from '../../objects/rainWind';
import { outlandGeometry } from '../../objects/outland';
import { leafDripGeometry } from '../../objects/leafDrips';
import { pondPlants } from '../../objects/plants';
import { plantScans } from '../../objects/scanPlants';
import { marsh } from '../../objects/marsh';
import { mossCushions, mossTufts } from '../../objects/stoneMoss';
import { waterPlants } from '../../objects/waterPlants';
import { SEEP_ROWS, SEEP_WIDTH, wallWater } from '../../objects/wallWater';
import { TUNED } from '../../tuning';
import { COURTYARD_MATERIALS, LEAF_MATERIAL, SKY_MATERIAL, SOLID_MATERIAL } from './courtyardMaterial';
import { DRIFT_MATERIAL, DriftLeaves } from './driftLeaves';
import { DRIP_MATERIAL } from './dripMaterial';
import { FINE_RAIN, FINE_RAIN_MATERIAL, fineRainGeometry } from './fineRainMaterial';
import { GROUND_MATERIAL, PUDDLE_MATERIAL } from './groundMaterial';
import { gritTexture } from './grit';
import { LEAF_DRIP_MATERIAL } from './leafDripMaterial';
import { MARSH_MATERIAL } from './marshMaterial';
import { CUSHION_MATERIAL, MOSS_MATERIAL } from './mossMaterial';
import { PLANT_MATERIAL } from './plantMaterial';
import { POND_MATERIAL } from './pondMaterial';
import { HIT_SLOTS, MAX_RAIN, RainSplashes } from './rainSplashes';
import { RainClouds } from './rainClouds';
import { BURST_MATERIAL, splashGeometry } from './splashMaterial';
import { Underwater } from './underwater';
import { loadPlants, loadSkins, SKINS, type SkinName } from './skins';

/** 빗줄기가 내리는 상자: 안뜰 전체. 바닥(y = 0)이 물과 바닥돌의 높이다 */
const RAIN_BOX = { min: [WALL.minX, 0, WALL.minZ], max: [WALL.maxX, 6.5, WALL.maxZ] } as const;
const rainCount = () => Math.min(Math.round(TUNED.rain.count * YARD_SHARE), MAX_RAIN);
/** 상자에 든 타원체보다 넓게 뿌려 못 모서리에도 떨어지게 한다 (상자 밖은 다시 난다) */
const RAIN_SPREAD = 1.2;

/** 그림자와 하늘 가림을 그리는 둘레 */
const YARD = { center: [(WALL.minX + WALL.maxX) / 2, 1.5, (WALL.minZ + WALL.maxZ) / 2] as [number, number, number], radius: 13.5 };
/** 하늘을 고르게 나눈 아홉 쪽 (위를 보는 면의 밝기에 맞춰 위쪽이 조금 더 촘촘하다) */
const SKY_DIRECTIONS = Array.from({ length: 9 }, (_, i): [number, number, number] => {
  const y = Math.sqrt((i + 0.5) / 9) * 0.88 + 0.1;
  const r = Math.sqrt(1 - Math.min(1, y * y));
  return [Math.cos(i * 2.39996) * r, y, Math.sin(i * 2.39996) * r];
});

/** 스캔 그림의 색조와 노멀의 세기 */
const TINT: Readonly<Record<SkinName, readonly [number, number, number]>> = { wall: [1, 1, 1], paving: [1.25, 1.6, 2.2], stone: [0.75, 0.82, 0.85], soil: [1, 1, 1], pebble: [1, 1, 1], wood: [1.9, 1.75, 1.6], bark: [1, 1, 1], cap: [1, 1, 1] };
const BUMP: Readonly<Record<SkinName, number>> = { wall: 2.1, paving: 2.2, stone: 1.7, soil: 1.8, pebble: 1.5, wood: 1.9, bark: 1.8, cap: 1.3 };
/** 그림의 높이만큼 실제로 파이는 깊이 (m) */
const RELIEF: Readonly<Record<SkinName, number>> = { wall: 0.035, paving: 0.016, stone: 0.02, soil: 0.03, pebble: 0.04, wood: 0.02, bark: 0.04, cap: 0.006 };

/**
 * 못의 장면: 물 판, 둘레의 안뜰(담·화단·나무·하늘), 빗줄기 파티클. 안뜰은 한 번 더 뒤집어 물 밑에 그리고 물 재질이 그 그림을 읽는다.
 * 파티클(`lib/particles`)은 바람만큼 기운 균일한 벡터 필드를 타고 떨어지고,
 * 물에 닿은 자리를 `RainSplashes`가 모아 재질이 그 자리에서 물결을 퍼뜨린다.
 */
export class PondGpuScene {
  readonly scene = new Scene('ripple-pond');
  readonly particles: FieldParticles;
  readonly splashes: RainSplashes;
  /** 스캔 재질의 그림을 다 받았다 */
  readonly loaded: Promise<void>;
  private readonly clouds: RainClouds;
  private readonly water: Material;
  private readonly ground: Material;
  private readonly puddle: Material;
  private readonly moss: readonly Material[];
  private readonly marsh: Mesh[] = [];
  private readonly courtyard: Material[] = [];
  private readonly foliage: Material[] = [];
  private readonly worn: { material: Material; skin: SkinName }[] = [];
  /** 빗줄기가 타는 흐름. 바람이 바뀌면 다시 채운다 */
  private readonly fall = new VectorField({ size: [2, 2, 2], min: [...RAIN_BOX.min], max: [...RAIN_BOX.max] }).fill(() => [0, -1, 0]);
  private readonly streaks: Mesh;
  private readonly fineRain: Mesh;
  private readonly drift: DriftLeaves;
  private readonly afloat: Mesh;
  private readonly underwater: Underwater;
  private readonly walls: Material[] = [];
  private readonly drips: Material;
  private readonly falls: Material;
  private readonly leafDrips: Material;
  private readonly bursts: Material;
  /** 안뜰은 움직이지 않으니 그림자와 하늘 가림의 깊이 그림은 처음 한 번만 그린다 */
  private readonly shadow = new ShadowFeature({ size: 2048, redraw: 'changed', cull: 'none' });
  private readonly occlusion = new SkyOcclusionFeature({ size: 384, directions: SKY_DIRECTIONS });
  private clock = 0;
  /** 구름이 흘러온 시간. 튜닝의 빠르기가 바뀌어도 구름이 건너뛰지 않게 따로 쌓는다 */
  private blown = 0;

  constructor(render: RenderContext) {
    installShading(render);
    render.lights = new SceneLights().setSun([...KEY], [1, 1, 1]).setShadow({ center: YARD.center, radius: YARD.radius, normalBias: 0.02, bias: 0.0008 });
    render.enable(this.shadow);
    render.enable(this.occlusion.setArea(YARD).setReading(0.05, 1));
    render.materials.register(POND_MATERIAL);
    render.materials.register(STREAK_MATERIAL);
    this.water = new Material(POND_MATERIAL.name, {}, 'pond water').setBuffer('splashes', null).setBuffer('leaves', null);
    // 물 판은 테두리 돌 밑으로 조금 들어가 틈이 벌어지지 않는다
    const LAP = 0.03;
    const plane = planeGeometry({ width: POOL.maxX - POOL.minX + LAP * 2, height: POOL.maxZ - POOL.minZ + LAP * 2 }).rotateX(-Math.PI / 2);
    plane.label = 'pond plane';
    const pond = new Mesh(plane, this.water, 'pond').setPosition((POOL.minX + POOL.maxX) / 2, 0, (POOL.minZ + POOL.maxZ) / 2);
    // 낙엽과 빗줄기(같은 반투명 통)보다 먼저 덮는다
    pond.renderOrder = -2;
    this.scene.add(pond);

    this.clouds = new RainClouds(render.buffers);
    render.enable(this.clouds);
    for (const type of COURTYARD_MATERIALS) render.materials.register(type);
    render.materials.register(PLANT_MATERIAL);
    render.materials.register(GROUND_MATERIAL);
    render.materials.register(PUDDLE_MATERIAL);
    const { skins, leaves, drift, loaded } = loadSkins();
    // 잎 사진이 와야 그림자에 잎 모양 구멍이 난다
    const grit = gritTexture();
    this.water.setTexture('map', skins.stone.color).setTexture('grit', grit).setTexture('surface', skins.stone.surface).setTexture('leaf', drift.color);
    this.underwater = new Underwater(render.textures);
    render.enable(this.underwater);
    this.water
      .setTexture('pebble', skins.pebble.color)
      .setTexture('pebbleRelief', skins.pebble.surface)
      .setTexture('soil', skins.soil.color)
      .setTexture('bed', new DataTexture(bedMap(waterPlants().clumps), BED_COLUMNS, BED_ROWS, 'rgba8unorm', { label: 'pond bed' }))
      .setTexture('plants', this.underwater.picture)
      .setTexture('weed', new DataTexture(weedMap(), WEED_COLUMNS, WEED_ROWS, 'rgba8unorm', { label: 'pond duckweed' }));
    const wear = (material: Material, skin: SkinName) => material.setTexture('map', skins[skin].color).setTexture('surface', skins[skin].surface).setTexture('grit', grit).set('scale', SKINS[skin].scale);
    const scans = loadPlants();
    const add = (name: string, geometry: Geometry, type: { name: string }, mirror: number, skin?: SkinName, outland = 0) => {
      const material = new Material(type.name, {}, name).set('mirror', mirror).set('outland', outland);
      if (type === SKY_MATERIAL) material.setBuffer('clouds', this.clouds.map);
      if (skin) {
        wear(material, skin).set('vary', skin === 'wall' || skin === 'stone' || skin === 'cap' ? 1 : skin === 'wood' ? 0.45 : 0);
        this.worn.push({ material, skin });
        if (skin === 'wall') this.walls.push(material.setTexture('seep', streams));
      }
      if (type === LEAF_MATERIAL) this.foliage.push(material.setTexture('map', leaves.color).setTexture('surface', leaves.surface));
      if (type === PLANT_MATERIAL) this.foliage.push(material.setTexture('map', scans.skin.color).setTexture('surface', scans.skin.surface));
      const mesh = new Mesh(geometry, material, name);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = mirror === 0 && !outland && type !== SKY_MATERIAL;
      if (type === LEAF_MATERIAL || type === PLANT_MATERIAL) material.define('CUTOUT', true);
      // 안뜰에 가려지는 담 너머와 하늘은 나중에 그려 헛되이 칠하지 않는다
      mesh.renderOrder = type === SKY_MATERIAL ? 9 : outland;
      this.courtyard.push(material);
      this.scene.add(mesh);
    };
    const plants = pondPlants();
    const fixed = courtyardGeometry();
    const beyond = outlandGeometry();
    const seep = wallWater();
    const streams = new DataTexture(seep.map, SEEP_WIDTH, SEEP_ROWS * 4, 'rgba8unorm', { mipmaps: true, label: 'wall streams' });
    for (const mirror of [0, 1]) {
      const label = mirror ? ' mirror' : '';
      for (const part of ['wall', 'stone', 'soil', 'wood', 'cap'] as const) add(`courtyard ${part}${label}`, fixed[part], SOLID_MATERIAL, mirror, part);
      add(`limbs${label}`, plants.limbs, SOLID_MATERIAL, mirror, 'bark');
      add(`leaves${label}`, plants.leaves, LEAF_MATERIAL, mirror);
      add(`outland roofs${label}`, beyond.roofs, SOLID_MATERIAL, mirror, 'stone', 1);
      add(`outland limbs${label}`, beyond.limbs, SOLID_MATERIAL, mirror, 'bark', 1);
      add(`outland leaves${label}`, beyond.leaves, LEAF_MATERIAL, mirror, undefined, 1);
      if (!mirror) add('outland woods', beyond.woods, LEAF_MATERIAL, 0, undefined, 1);
    }
    const planted = scans.models.then(
      (models) => {
        const geometry = plantScans(models, plants.scans);
        for (const mirror of [0, 1]) add(`scanned plants${mirror ? ' mirror' : ''}`, geometry, PLANT_MATERIAL, mirror);
      },
      (reason: unknown) => console.warn('ripple-pond: 식물을 받지 못했습니다', reason),
    );
    this.loaded = Promise.all([loaded, planted]).then(() => {
      this.shadow.invalidate();
      this.occlusion.invalidate();
    });
    add('sky', sphereGeometry({ radius: 1, widthSegments: 32, heightSegments: 16 }), SKY_MATERIAL, 0);

    render.materials.register(MOSS_MATERIAL);
    render.materials.register(CUSHION_MATERIAL);
    const cushions = mossCushions(fixed.stone);
    this.moss = ([[cushions, new Material(CUSHION_MATERIAL.name, {}, 'moss cushions').setTexture('grit', grit)], [mossTufts(cushions), new Material(MOSS_MATERIAL.name, {}, 'moss tufts')]] as const).map(([geometry, material]) => {
      const mesh = new Mesh(geometry, material, material.label);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = false;
      this.scene.add(mesh);
      return material;
    });
    this.courtyard.push(...this.moss);

    render.materials.register(MARSH_MATERIAL);
    for (const mirror of [0, 1]) {
      const material = new Material(MARSH_MATERIAL.name, {}, `marsh${mirror ? ' mirror' : ''}`).set('mirror', mirror).setTexture('grit', grit);
      const mesh = new Mesh(marsh().above, material, material.label);
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.castShadow = mirror === 0;
      this.marsh.push(mesh);
      this.scene.add(mesh);
      this.courtyard.push(material);
    }

    // 바닥돌은 못처럼 비친 안뜰을 읽어 웅덩이에 비춘다
    this.ground = wear(new Material(GROUND_MATERIAL.name, {}, 'courtyard ground'), 'paving');
    this.puddle = wear(new Material(PUDDLE_MATERIAL.name, {}, 'courtyard puddle').setBuffer('splashes', null), 'paving');
    const ground = new Mesh(groundGeometry(), this.ground, 'courtyard ground');
    const puddle = new Mesh(puddleGeometry(), this.puddle, 'courtyard puddle');
    // 물부터 그려, 잠긴 바닥돌은 칠하지 않는다
    puddle.renderOrder = -3;
    ground.renderOrder = -2;
    for (const mesh of [ground, puddle]) {
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      this.scene.add(mesh);
    }
    this.courtyard.push(this.ground, this.puddle);

    this.particles = new FieldParticles(render.buffers, {
      field: this.fall,
      motion: { speed: TUNED.rain.fallSpeed, response: 0.05, life: [1000, 1000], spawn: RAIN_SPREAD },
      count: rainCount(),
      warmup: 40,
    });
    this.splashes = new RainSplashes(render.buffers, this.particles, hardTops([fixed.stone, fixed.wood, fixed.cap, marsh().above], [fixed.soil]));
    // 물결을 모으는 기능이 파티클 걸음보다 먼저 돈다
    render.enable(this.splashes);
    render.enable(this.particles);
    for (const material of [this.water, this.puddle]) material.setBuffer('splashes', this.splashes.nearby);
    this.drift = new DriftLeaves(render.buffers, this.splashes);
    render.enable(this.drift);
    render.materials.register(DRIFT_MATERIAL);
    this.water.setBuffer('leaves', this.drift.leaves);
    const wet = new Material(DRIFT_MATERIAL.name, {}, 'drift leaves').setTexture('map', drift.color).setTexture('surface', drift.surface).setBuffer('splashes', this.splashes.nearby).setBuffer('leaves', this.drift.leaves);
    this.afloat = new Mesh(driftGeometry(), wet, 'drift leaves');
    this.afloat.frustumCulled = false;
    this.afloat.receiveShadow = true;
    this.afloat.renderOrder = -1;
    this.scene.add(this.afloat);
    this.courtyard.push(wet);
    this.streaks = streakMesh(this.particles, 'rain streaks');
    this.scene.add(this.streaks);
    render.materials.register(FINE_RAIN_MATERIAL);
    this.fineRain = new Mesh(fineRainGeometry(), new Material(FINE_RAIN_MATERIAL.name, {}, 'fine rain').setBuffer('tops', this.splashes.groundMap), 'fine rain');
    this.fineRain.frustumCulled = false;
    this.scene.add(this.fineRain);
    render.materials.register(DRIP_MATERIAL);
    this.drips = new Material(DRIP_MATERIAL.name, {}, 'eave drips');
    const drips = new Mesh(dripGeometry(), this.drips, 'eave drips');
    drips.frustumCulled = false;
    this.scene.add(drips);
    this.falls = new Material(DRIP_MATERIAL.name, {}, 'wall falls');
    const falls = new Mesh(dripGeometry(seep.spouts, 'wall falls'), this.falls, 'wall falls');
    falls.frustumCulled = false;
    this.scene.add(falls);
    render.materials.register(LEAF_DRIP_MATERIAL);
    this.leafDrips = new Material(LEAF_DRIP_MATERIAL.name, {}, 'leaf drips');
    const beads = new Mesh(leafDripGeometry(), this.leafDrips, 'leaf drips');
    beads.frustumCulled = false;
    this.scene.add(beads);
    render.materials.register(BURST_MATERIAL);
    this.bursts = new Material(BURST_MATERIAL.name, {}, 'rain bursts').setBuffer('hits', this.splashes.hits);
    const bursts = new Mesh(splashGeometry(), this.bursts, 'rain bursts');
    bursts.frustumCulled = false;
    bursts.instanceCount = HIT_SLOTS;
    this.scene.add(bursts);
    render.addScene(this.scene);
  }

  /** 시계와 파티클을 `seconds`만큼 진행한다 */
  advance(seconds: number): void {
    this.clock += seconds;
    this.blown += seconds * TUNED.weather.drift;
    this.clouds.clock = this.blown;
    this.splashes.clock = this.clock;
    const lean = (TUNED.rain.wind * gustAt(this.clock)) / TUNED.rain.fallSpeed;
    this.fall.fill(() => [WIND_TOWARD[0] * lean, -1, WIND_TOWARD[1] * lean]);
    this.particles.advance(seconds);
    this.splashes.advance(seconds);
    this.drift.clock = this.clock;
    this.drift.advance(seconds);
  }

  /** 튜닝 값을 재질과 파티클에 쓴다 */
  sync(): void {
    const { rain, water, scenery, weather } = TUNED;
    this.clouds.cover = weather.cover;
    this.clouds.dark = weather.dark;
    const count = rainCount();
    this.splashes.reach = rain.reach;
    this.splashes.drips = rain.eaves;
    this.splashes.leaks = rain.seep;
    this.splashes.foliage = rain.leafDrips;
    this.leafDrips.set('clock', this.clock).set('amount', rain.leafDrips).set('wind', scenery.wind).set('brightness', rain.streakBrightness).set('tint', rain.streakColor);
    for (const material of this.walls) material.set('seep', rain.seep);
    for (const [material, amount, bright] of [[this.drips, rain.eaves, 1], [this.falls, rain.seep, 1.5]] as const) material.set('clock', this.clock).set('amount', amount).set('brightness', rain.streakBrightness * bright).set('tint', rain.streakColor);
    this.fineRain.instanceCount = Math.max(1, Math.round(FINE_RAIN * rain.fine));
    this.fineRain.material.set('clock', this.clock).set('speed', rain.fallSpeed).set('wind', rain.wind).set('brightness', rain.fine > 0 ? rain.streakBrightness : 0).set('tint', rain.streakColor);
    this.splashes.fine = rain.bounce;
    this.bursts.set('clock', this.clock).set('amount', rain.bounce).set('brightness', rain.streakBrightness).set('tint', rain.streakColor);
    this.particles.count = this.streaks.instanceCount = count;
    this.particles.motion = { speed: rain.fallSpeed, response: 0.05, life: [1000, 1000], spawn: RAIN_SPREAD };
    for (const name of ['slow', 'mid', 'fast'] as const) this.streaks.material.set(name, rain.streakColor);
    this.streaks.material
      .set('speedRange', [0, 10])
      .set('brightness', rain.streakBrightness)
      .set('width', 0.012)
      .set('trail', 0.07)
      .set('fade', 0.05);
    const leaves = Math.min(water.leaves, MAX_DRIFT);
    this.drift.count = leaves;
    this.drift.flow = water.flow;
    this.afloat.visible = leaves > 0;
    this.afloat.instanceCount = Math.max(1, leaves);
    this.afloat.material.set('leafBump', scenery.leafBump).set('drops', scenery.drops).set('reach', rain.reach).set('chop', rain.chop);
    this.water
      .set('leafCount', leaves)
      .set('clock', this.clock)
      .set('reach', rain.reach)
      .set('strength', rain.strength)
      .set('chop', rain.chop)
      .set('depth', water.depth)
      .set('silt', water.silt)
      .set('algae', water.algae)
      .set('plants', Math.min(water.plants, 1))
      .set('weed', water.weed)
      .set('cracks', scenery.cracks)
      .set('brightness', water.brightness)
      .set('reflection', water.reflection)
      .set('moss', water.moss)
      .set('stoneScale', SKINS.stone.scale)
      .set('stoneBump', BUMP.stone * scenery.bump)
      .set('stoneTint', TINT.stone)
      .set('sky', scenery.sky)
      .set('sun', scenery.sun);
    this.underwater.clock = this.clock;
    this.underwater.depth = water.depth;
    this.underwater.plants = water.plants;
    this.underwater.moss = water.moss;
    this.underwater.sky = scenery.sky;
    this.underwater.sun = scenery.sun;
    for (const material of this.courtyard) {
      material.set('clock', this.clock).set('sky', scenery.sky).set('wind', scenery.wind).set('sun', scenery.sun).set('lamp', scenery.lamp).set('wall', scenery.wall).set('leaf', scenery.leaf).set('wet', scenery.wet).set('haze', weather.haze);
    }
    for (const material of this.moss) material.set('moss', scenery.moss);
    for (const mesh of this.marsh) {
      mesh.visible = water.plants > 0;
      mesh.material.set('glow', scenery.glow).set('drops', scenery.drops);
    }
    for (const { material } of this.worn) material.set('moss', scenery.moss).set('cracks', scenery.cracks);
    for (const { material, skin } of this.worn) material.set('tint', skin === 'wall' ? scenery.wall : TINT[skin]).set('bump', BUMP[skin] * scenery.bump).set('relief', RELIEF[skin] * scenery.bump);
    for (const material of this.foliage) material.set('leafBump', scenery.leafBump).set('glow', scenery.glow).set('drops', scenery.drops);
    for (const material of [this.ground, this.puddle]) material.set('bump', BUMP.paving * scenery.bump).set('relief', RELIEF.paving * scenery.bump).set('tint', TINT.paving).set('puddles', scenery.puddles).set('moss', scenery.moss);
    this.puddle.set('reach', rain.reach).set('chop', rain.chop);
  }
}
