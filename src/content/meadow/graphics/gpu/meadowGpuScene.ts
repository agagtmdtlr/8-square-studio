import { boxGeometry, cylinderGeometry, Geometry, mergeGeometries, sphereGeometry } from '../../../../lib/geometry';
import { Matrix4 } from '../../../../lib/math';
import { quatFromUnitVectors, normalize, quatRotateVec3, sub, type Vec3 } from '../../../../lib/math/math';
import type { RenderContext } from '../../../../lib/render';
import { InstanceSet, Material, Mesh, Node, Scene, type InstanceSemantic } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { createTvParts } from '../../../../lib/tv/tvParts';
import type { FrameView } from '../../../../runtime/frame';
import { GIANTS, type GiantPose } from '../../objects/giants';
import { LIGHTNING, type LightningStrike } from '../../objects/lightning';
import { createPoles, poleWires } from '../../objects/poleLine';
import { RAIN } from '../../objects/rain';
import { growScale, tvBob, tvFacing, tvSignal, type SkyTv } from '../../objects/skyTvs';
import type { WindFrame } from '../../objects/wind';
import { TUNED } from '../../tuning';
import {
  bladeArrays,
  boltArrays,
  CABINET_CENTER_Y,
  cameraForward,
  CLOUD_CORNERS,
  GLOW_CORNERS,
  GRASS_BLADE,
  GRASS_RINGS,
  grassGridCenter,
  pixelSize,
  RAIN_CORNERS,
  RainMotion,
  skyTvPartColors,
  stringCorners,
  toSrgb,
  wireArrays,
} from '../look';
import { buildMeadowShapes, type MeadowShapes } from '../shapes';
import {
  BOLT_MATERIAL,
  CLOUD_GLOW_MATERIAL,
  GIANT_DEPTH_MATERIAL,
  GIANT_MATERIAL,
  GRASS_MATERIAL,
  GROUND_MATERIAL,
  MEADOW_TYPES,
  POLE_MATERIAL,
  RAIN_MATERIAL,
  SKY_MATERIAL,
  SKY_TV_GLOW_MATERIAL,
  SKY_TV_MATERIAL,
  SKY_TV_STRING_MATERIAL,
  WIRE_MATERIAL,
} from './meadowTypes';
import { setAir } from './airShader';
import { TV_LIGHTS } from './landTypes';

/** 이번 프레임에 초원 그림이 받는 값 (`MeadowWorld`가 낸다) */
export interface MeadowFrameInput {
  /** 씬 시간 */
  readonly time: number;
  /** 정적 (0 보통 ~ 1 다 멈춤, `objects/hush.ts`) */
  readonly hush: number;
  readonly wind: WindFrame;
  /** 잔디를 밀어내는 몸 */
  readonly pusher: { readonly center: Vec3; readonly radius: number };
  readonly strike: LightningStrike | undefined;
  /** 번개 밝기 */
  readonly flash: number;
  readonly tvs: readonly SkyTv[];
  readonly giants: readonly GiantPose[];
}

/** 프레임마다 값을 받는 그림 조각 하나 */
interface MeadowPart {
  readonly node: Node;
  update(input: MeadowFrameInput, view: FrameView, drawHeight: number, shared: Shared): void;
}

/** 2성분 자리 하나뿐인 지오메트리 (사각형 모서리·칸 번호) */
function cornerGeometry(corners: Float32Array, label: string): Geometry {
  return new Geometry(label).setAttribute('position', corners, 2);
}

/** 이번 프레임의 텔레비전 하나: 자리(둥실거림까지), 크기, 회전, 내는 빛 */
interface TvPose {
  readonly tv: SkyTv;
  readonly position: Vec3;
  readonly scale: number;
  readonly rotation: readonly number[];
  readonly signal: Vec3;
}

function poseTvs(input: MeadowFrameInput): TvPose[] {
  const { time, hush, wind, pusher } = input;
  return input.tvs.map((tv) => {
    const scale = tv.size * growScale(time - tv.spawnedAt);
    const [x, y, z] = tv.position;
    // 바람 시간은 정적에 멈추므로 둥실거림도 함께 선다
    return { tv, position: [x, y + tvBob(tv, wind.time), z], scale, rotation: tvFacing(tv, pusher.center, wind.time, hush), signal: tvSignal(tv, time, hush) };
  });
}

/** 땅과 풀을 비추는 텔레비전의 재질 값: 몸 가까운 것부터, 클수록 먼저 */
interface TvLightValues {
  readonly position: number[];
  readonly facing: number[];
  readonly color: number[];
}

function tvLights(poses: readonly TvPose[], center: Vec3): TvLightValues {
  const ranked = poses
    .filter(({ tv, position }) => position[1] - center[1] < 60 && (!tv.dead || tv.fallen))
    .map((pose) => ({ pose, near: Math.hypot(pose.position[0] - center[0], pose.position[1] - center[1], pose.position[2] - center[2]) / pose.scale }))
    .sort((a, b) => a.near - b.near)
    .slice(0, TV_LIGHTS);
  const values: TvLightValues = { position: new Array(TV_LIGHTS * 4).fill(0), facing: new Array(TV_LIGHTS * 4).fill(0), color: new Array(TV_LIGHTS * 4).fill(0) };
  const last = ranked[TV_LIGHTS - 1]?.near ?? Infinity;
  ranked.forEach(({ pose, near }, i) => {
    // 순위 밖으로 밀려날 때 튀지 않게, 꼴찌에 가까울수록 옅다
    const gain = TUNED.skyTv.landLight * Math.min(1, Math.max(0, (last * 1.02 - near) / (last * 0.35)));
    const front = quatRotateVec3(pose.rotation as [number, number, number, number], [0, 0, 1]);
    values.position.splice(i * 4, 4, ...pose.position, pose.scale);
    values.facing.splice(i * 4, 4, ...front, 0);
    values.color.splice(i * 4, 4, pose.signal[0] * gain, pose.signal[1] * gain, pose.signal[2] * gain, 0);
  });
  return values;
}

/** 이번 프레임에 그림 조각들이 함께 읽는 값 */
interface Shared {
  readonly poses: readonly TvPose[];
  readonly lights: TvLightValues;
}

/** 땅과 풀이 같이 쓰는 재질 값 */
function setLand(material: Material, input: MeadowFrameInput, shared: Shared, albedo: Vec3): Material {
  const { wind } = input;
  return material
    .set('albedo', albedo)
    .set('saturation', GRASS_BLADE.saturation)
    .set('windDir', wind.direction)
    .set('windStrength', wind.strength)
    .set('gustTravel', wind.gustTravel)
    .set('tvPosition', shared.lights.position)
    .set('tvFacing', shared.lights.facing)
    .set('tvColor', shared.lights.color);
}

/** 카메라를 감싼 하늘. 불투명한 것이 다 그려진 뒤 남은 자리만 칠한다 */
class SkyPart implements MeadowPart {
  private readonly material = new Material(SKY_MATERIAL.name, {}, 'meadow sky');
  readonly node = new Mesh(sphereGeometry({ radius: 1, widthSegments: 24, heightSegments: 16 }), this.material, 'meadow-sky');

  constructor() {
    this.node.frustumCulled = false;
    this.node.renderOrder = 100;
  }

  update(input: MeadowFrameInput): void {
    setAir(this.material, input.time);
  }
}

/** 아직 모양이 없는 메시: 점 하나로 접힌 세모. 모양을 셈하는 동안 같은 꼴의 파이프라인을 미리 만든다 */
const blank = (label: string): Geometry => new Geometry(label).setAttribute('position', new Float32Array(9), 3).setAttribute('normal', new Float32Array(9), 3);

/** 휜 땅 */
class GroundPart implements MeadowPart {
  readonly material = new Material(GROUND_MATERIAL.name, {}, 'meadow ground');
  readonly node: Mesh;

  constructor(private readonly albedo: Vec3) {
    this.node = new Mesh(blank('meadow ground').setAttribute('uv', new Float32Array(6), 2), this.material, 'meadow-ground');
    this.node.frustumCulled = false;
    // 풀에 가린 땅을 칠하지 않게 다른 불투명한 것 다음에 그린다
    this.node.renderOrder = 50;
  }

  setShape({ positions, normals, lands, indices }: MeadowShapes['ground']): void {
    this.node.geometry = new Geometry('meadow ground').setAttribute('position', positions, 3).setAttribute('normal', normals, 3).setAttribute('uv', lands, 2).setIndex(indices);
  }

  update(input: MeadowFrameInput, _view: FrameView, _drawHeight: number, shared: Shared): void {
    setAir(setLand(this.material, input, shared, this.albedo), input.time);
    const feet = input.giants.flatMap(({ legs }) => legs.flatMap(({ ground, contact }) => [...ground, contact]));
    this.material
      .set('giantFeet', feet)
      .set('footSize', 0.05 * GIANTS.height[1])
      .set('footShade', TUNED.giant.footShade);
  }
}

/** 두 점 사이에 선 막대 (전봇대 기둥과 가로대) */
function rodBetween(from: Vec3, to: Vec3, radius: number, tip = radius): Geometry {
  const axis = sub(to, from);
  const q = quatFromUnitVectors([0, 1, 0], normalize(axis));
  const middle: Vec3 = [(from[0] + to[0]) / 2, (from[1] + to[1]) / 2, (from[2] + to[2]) / 2];
  return cylinderGeometry({ radiusTop: tip, radiusBottom: radius, height: Math.hypot(...axis), radialSegments: 7 }).applyMatrix4(new Matrix4().compose(middle, q, [1, 1, 1]));
}

/** 길가의 전봇대와 전선. 움직이지 않으므로 한 번만 짓는다 */
class PolePart implements MeadowPart {
  readonly node = new Node('meadow-poles');
  private readonly wood = new Material(POLE_MATERIAL.name, {}, 'meadow pole');
  private readonly wire = new Material(WIRE_MATERIAL.name, {}, 'meadow wire');

  constructor() {
    const poles = createPoles();
    const rods = poles.flatMap(({ base, top, arms }) => [rodBetween(base, top, 0.17, 0.11), rodBetween(arms[0], arms[1], 0.075)]);
    const { start, end, corner } = wireArrays(poleWires(poles));
    const wires = new Mesh(new Geometry('meadow wires').setAttribute('position', start, 3).setAttribute('normal', end, 3).setAttribute('uv', corner, 2), this.wire, 'meadow-wires');
    const posts = new Mesh(mergeGeometries(rods), this.wood, 'meadow-poles');
    for (const mesh of [posts, wires]) mesh.frustumCulled = false;
    this.node.add(posts, wires);
  }

  update(input: MeadowFrameInput, view: FrameView, drawHeight: number): void {
    const { color, wireWidth } = TUNED.poles;
    setAir(this.wood, input.time).set('albedo', color);
    setAir(this.wire, input.time).set('albedo', color).set('width', wireWidth).set('pixelSize', pixelSize(view.camera.fovY, drawHeight));
  }
}

/** 잔디 격자 셋: 인스턴스 버퍼 없이 칸 수만큼 그린다 */
class GrassPart implements MeadowPart {
  readonly node = new Node('meadow-grass');
  private readonly rings: Material[];

  constructor(private readonly groundColor: Vec3) {
    this.rings = GRASS_RINGS.map((ring, i) => {
      const { positions, indices } = bladeArrays(ring.segments);
      const blade = new Geometry('meadow grass blade').setAttribute('position', positions, 3).setIndex(indices);
      const material = new Material(GRASS_MATERIAL.name, { ringSize: ring.size, spacing: ring.spacing, widthScale: ring.widthScale, band: [...ring.band] }, `meadow grass ${i}`);
      const mesh = new Mesh(blade, material, `meadow-grass-${i}`);
      mesh.frustumCulled = false;
      mesh.instanceCount = ring.size * ring.size;
      this.node.add(mesh);
      return material;
    });
  }

  update(input: MeadowFrameInput, view: FrameView, _drawHeight: number, shared: Shared): void {
    const { camera } = view;
    const forward = cameraForward(camera.position, camera.target);
    const blade = GRASS_BLADE;
    const { wind, pusher } = input;
    GRASS_RINGS.forEach((ring, i) => {
      setAir(setLand(this.rings[i], input, shared, this.groundColor), input.time)
        .set('cameraForward', forward)
        .set('gridCenter', grassGridCenter(ring, camera.position, forward))
        .set('height', [blade.height[0], blade.height[1], blade.tallHeight[0], blade.tallHeight[1]])
        .set('flowers', blade.flowers)
        .set('tallChance', blade.tallChance)
        .set('width', blade.width)
        .set('pushReach', blade.pushReach)
        .set('rootColor', blade.rootColor)
        .set('tipColor', blade.tipColor)
        .set('colorFade', blade.colorFade)
        .set('time', wind.time)
        .set('pusher', [pusher.center[0], pusher.center[1], pusher.center[2], pusher.radius]);
    });
  }
}

/**
 * 원경의 거인: 한 번 뜬 몸 메시를 거인마다 한 번씩, 자세는 정점 셰이더가 굽힌다.
 * 윗몸이 뒤의 하늘로 비쳐 사라지므로 하늘까지 그린 뒤에 두 번 그린다: 깊이만 → 겹치지 않는 맨 앞 면의 색.
 */
class GiantPart implements MeadowPart {
  readonly node = new Node('meadow-giants');
  private readonly depth = new Material(GIANT_DEPTH_MATERIAL.name, {}, 'meadow giant depth');
  private readonly body = new Material(GIANT_MATERIAL.name, {}, 'meadow giant');
  private readonly meshes: Mesh[];

  constructor() {
    const geometry = blank('meadow-giant');
    this.meshes = [this.depth, this.body].map((material, i) => {
      const mesh = new Mesh(geometry, material, `meadow-giants-${i}`);
      mesh.instanceCount = GIANTS.count;
      mesh.frustumCulled = false;
      mesh.renderOrder = i - 2;
      this.node.add(mesh);
      return mesh;
    });
  }

  setShape({ positions, normals, indices }: MeadowShapes['giant']): void {
    const geometry = new Geometry('meadow-giant').setAttribute('position', positions, 3).setAttribute('normal', normals, 3).setIndex(indices);
    for (const mesh of this.meshes) mesh.geometry = geometry;
  }

  update(input: MeadowFrameInput): void {
    const tuned = TUNED.giant;
    setAir(this.body, input.time)
      .set('albedo', tuned.color)
      .set('clarity', tuned.clarity)
      .set('fade', tuned.fade)
      .set('wisps', tuned.wisps)
      .set('relief', tuned.relief)
      .set('reveal', Math.min(1, input.flash) * tuned.reveal);
    // 거인마다 네 칸짜리 줄 `GIANT_ROWS`개 (셰이더 `giantPosed`와 같은 차례)
    const pose = input.giants.flatMap((g) => [
      ...g.base, g.height,
      ...g.rotation,
      ...g.legs.flatMap((l) => [l.hip, l.spread, l.knee, l.arm, l.footPitch, l.footRoll, l.footYaw, l.toe]),
      g.lean, g.tilt, g.twist, g.seed,
    ]);
    this.depth.set('pose', pose);
    this.body.set('pose', pose);
  }
}

const SKY_TV_INSTANCE: readonly InstanceSemantic[] = ['instanceData', 'instanceData1', 'instanceTag', 'instanceColor'];

/** 텔레비전 부품을 합친 지오메트리: 자리·법선과 `uv1.x` 부품 번호 (0 몸통, 1 테·손잡이, 2 조작판, 3 화면). 몸통 가운데가 원점이다.
 * 공용 모양(`lib/tv`)에 뒤로 튀어나온 브라운관 통과 토끼 귀 안테나를 더한다 */
function skyTvGeometry(): Geometry {
  const parts = createTvParts({ legs: false });
  const bare = (g: Geometry): Geometry => {
    g.deleteAttribute('uv');
    return g.index ? g.toNonIndexed() : g;
  };
  // 네모뿔대: 네 면 원기둥을 45도 돌려 눕힌다
  const hump = bare(cylinderGeometry({ radiusTop: 0.34, radiusBottom: 0.6, height: 0.36, radialSegments: 4 }).rotateY(Math.PI / 4).rotateX(-Math.PI / 2)).translate(0, 0.12, -0.6);
  const cap = bare(boxGeometry({ width: 0.3, height: 0.24, depth: 0.12 })).translate(0, 0.12, -0.8);
  const rod = (tilt: number) => bare(cylinderGeometry({ radiusTop: 0.004, radiusBottom: 0.008, height: 0.72, radialSegments: 6 })).translate(0, 0.36, 0).rotateZ(tilt).rotateX(-0.12).translate(0.1, 0.52, -0.1);
  const base = bare(cylinderGeometry({ radiusTop: 0.05, radiusBottom: 0.08, height: 0.05, radialSegments: 12 })).translate(0.1, 0.52, -0.1);
  const wood = mergeGeometries([parts.wood, hump, cap]);
  const trim = mergeGeometries([parts.trim, base, rod(0.62), rod(-0.38)]);
  const numbered = [wood, trim, parts.dark, parts.screen].map((g, part) => {
    const count = g.attribute('position').count;
    const tag = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) tag[i * 2] = part;
    return g.setAttribute('uv1', tag, 2);
  });
  return mergeGeometries(numbered).translate(0, -CABINET_CENTER_Y, 0);
}

/** 하늘 텔레비전: 본체·줄·빛 번짐 셋이 같은 인스턴스 값을 쓴다 */
class SkyTvPart implements MeadowPart {
  readonly node = new Node('meadow-sky-tvs');
  private readonly tv = new Material(SKY_TV_MATERIAL.name, {}, 'meadow sky tv');
  private readonly glow = new Material(SKY_TV_GLOW_MATERIAL.name, {}, 'meadow sky tv glow');
  private readonly string = new Material(SKY_TV_STRING_MATERIAL.name, {}, 'meadow sky tv string');
  /** 셋이 담는 텔레비전이 다르다: 줄은 매달린 것만, 번짐은 켜진 것만 */
  private readonly sets: { readonly set: InstanceSet; readonly takes: (pose: TvPose) => boolean }[];

  constructor() {
    const tv = new InstanceSet(skyTvGeometry(), this.tv, SKY_TV_INSTANCE, 512, 'meadow-sky-tv');
    const string = new InstanceSet(cornerGeometry(stringCorners(), 'meadow sky tv string'), this.string, SKY_TV_INSTANCE, 512, 'meadow-sky-tv-string');
    const glow = new InstanceSet(cornerGeometry(GLOW_CORNERS, 'meadow sky tv glow'), this.glow, SKY_TV_INSTANCE, 512, 'meadow-sky-tv-glow');
    // 반투명 차례: 빛 번짐 → 줄 (뒤의 번개·비보다 먼저)
    glow.renderOrder = 0;
    string.renderOrder = 1;
    this.sets = [
      { set: tv, takes: () => true },
      { set: string, takes: ({ tv: t }) => !t.fallen },
      { set: glow, takes: ({ signal }) => Math.max(...signal) > 0.01 },
    ];
    this.node.add(tv, string, glow);
  }

  update(input: MeadowFrameInput, view: FrameView, drawHeight: number, { poses }: Shared): void {
    for (const material of [this.tv, this.glow, this.string]) setAir(material, input.time);
    const tuned = TUNED.skyTv;
    const strings = TUNED.skyTvString;
    const [body, trim, dark, screen] = skyTvPartColors();
    this.tv
      .set('time', input.time)
      .set('hush', input.hush)
      .set('bodyColor', body)
      .set('trimColor', trim)
      .set('darkColor', dark)
      .set('screenColor', screen)
      .set('saturation', tuned.saturation)
      .set('screenGlow', tuned.screenGlow)
      .set('spill', tuned.spill);
    this.glow.set('glow', TUNED.skyTvGlow.glow);
    this.string
      .set('stringColor', strings.color)
      .set('stringLength', strings.length)
      .set('stringWidth', strings.width)
      .set('stringMinPixels', strings.minPixels)
      .set('pixelSize', pixelSize(view.camera.fovY, drawHeight));

    for (const { set, takes } of this.sets) {
      const shown = poses.filter(takes);
      set.setCount(shown.length);
      const { stride, data } = set;
      const d = set.offsetOf('instanceData');
      const r = set.offsetOf('instanceData1');
      const t = set.offsetOf('instanceTag');
      const c = set.offsetOf('instanceColor');
      shown.forEach(({ tv, position, scale, rotation, signal }, i) => {
        const at = i * stride;
        data.set([position[0], position[1], position[2], scale], at + d);
        data.set(rotation, at + r);
        data.set([tv.tint, tv.phase], at + t);
        data.set(signal, at + c);
      });
      set.markChanged();
    }
  }
}

/** 카메라 둘레에 내리는 비: 인스턴스 번호의 해시로 자리를 정한다 */
class RainPart implements MeadowPart {
  private readonly material = new Material(RAIN_MATERIAL.name, {}, 'meadow rain');
  readonly node = new Mesh(cornerGeometry(RAIN_CORNERS, 'meadow rain streak'), this.material, 'meadow-rain');
  private readonly motion = new RainMotion();

  constructor() {
    this.node.frustumCulled = false;
    // 반투명 차례: 텔레비전 → 번개 → 비
    this.node.renderOrder = 4;
  }

  update(input: MeadowFrameInput, view: FrameView): void {
    const motion = this.motion;
    motion.advance(input.wind);
    const size = RAIN.radius * 2;
    const height = RAIN.below + RAIN.above;
    this.node.instanceCount = RAIN.count;
    setAir(this.material, input.time)
      .set('boxMin', [-RAIN.radius, -RAIN.below, -RAIN.radius])
      .set('boxSize', [size, height, size])
      .set('fallJitter', RAIN.fallJitter)
      .set('streakSeconds', RAIN.streakSeconds * (1 - input.hush))
      .set('width', RAIN.width * (1 + input.hush))
      .set('opacity', RAIN.opacity)
      .set('fall', motion.fall)
      .set('drift', motion.drift)
      .set('velocity', motion.velocity)
      .set('color', RainMotion.color(view.environment.background));
  }
}

/** 번개 줄기와 구름 속 번쩍임. 번개가 바뀔 때만 줄기 지오메트리를 새로 짓는다 */
class LightningPart implements MeadowPart {
  readonly node = new Node('meadow-lightning');
  private readonly material = new Material(BOLT_MATERIAL.name, {}, 'meadow bolt');
  private readonly cloudMaterial = new Material(CLOUD_GLOW_MATERIAL.name, {}, 'meadow cloud glow');
  private readonly bolt = new Mesh(new Geometry('meadow bolt'), this.material, 'meadow-bolt');
  private readonly cloud = new Mesh(cornerGeometry(CLOUD_CORNERS, 'meadow cloud glow'), this.cloudMaterial, 'meadow-cloud-glow');
  private shown: LightningStrike | undefined;

  constructor() {
    for (const mesh of [this.bolt, this.cloud]) mesh.frustumCulled = false;
    this.bolt.renderOrder = 2;
    this.cloud.renderOrder = 3;
    this.node.add(this.cloud, this.bolt);
    this.node.visible = false;
  }

  update(input: MeadowFrameInput): void {
    const strike = input.strike;
    this.node.visible = !!strike && input.flash > 0.002;
    if (!strike || !this.node.visible) return;
    if (strike !== this.shown) {
      this.shown = strike;
      const { start, end, corner, weight, glow } = boltArrays(strike);
      const tag = new Float32Array(weight.length * 2);
      for (let i = 0; i < weight.length; i++) {
        tag[i * 2] = weight[i];
        tag[i * 2 + 1] = glow[i];
      }
      this.bolt.geometry = new Geometry('meadow bolt').setAttribute('position', start, 3).setAttribute('normal', end, 3).setAttribute('uv', corner, 2).setAttribute('uv1', tag, 2);
      this.bolt.visible = strike.bolt.length > 0;
    }
    const tuned = TUNED.lightning;
    // 제곱근으로 줄기가 장면 빛보다 조금 더 오래 남아 눈에 걸린다
    for (const material of [this.material, this.cloudMaterial]) {
      setAir(material, input.time)
        .set('flash', Math.sqrt(input.flash) * tuned.flashGain)
        .set('width', tuned.boltWidth)
        .set('color', toSrgb(LIGHTNING.color))
        .set('center', strike.cloud)
        .set('size', tuned.cloudGlowSize)
        .set('glow', tuned.cloudGlow);
    }
  }
}

/**
 * 초원의 장면 (docs/content/meadow.md "그리기 길"). 땅·거인·텔레비전·잔디·번개·비를
 * scene 데이터와 초원 재질 타입(`meadowTypes.ts`)으로 짓는다. 그림 조각마다 `MeadowPart` 하나다.
 * 캠코더 HUD는 후처리 체인 끝의 덧입히기 모듈이다 (`camcorderHud.ts`).
 */
export class MeadowGpuScene {
  readonly scene = new Scene('meadow');
  private readonly parts: MeadowPart[];
  private readonly ground: GroundPart;
  private readonly giants = new GiantPart();

  /**
   * @param groundColor 땅 색 (선형 RGB, 편집기가 같은 배열을 고친다)
   * @param shapes 땅과 거인의 메시. `null`이면 나중에 `setShapes`로 준다
   */
  constructor(
    private readonly render: RenderContext,
    groundColor: Vec3,
    shapes: MeadowShapes | null = buildMeadowShapes(),
  ) {
    installShading(render);
    for (const type of MEADOW_TYPES) render.materials.register(type);
    this.ground = new GroundPart(groundColor);
    this.parts = [new SkyPart(), this.ground, new PolePart(), this.giants, new SkyTvPart(), new GrassPart(groundColor), new LightningPart(), new RainPart()];
    for (const part of this.parts) this.scene.add(part.node);
    render.addScene(this.scene);
    if (shapes) this.setShapes(shapes);
  }

  setShapes(shapes: MeadowShapes): void {
    this.ground.setShape(shapes.ground);
    this.giants.setShape(shapes.giant);
  }

  /** 이번 프레임의 값을 재질·인스턴스로 옮긴다 (그리기 전에 부른다). `drawHeight`는 그리기 버퍼 높이 (줄의 최소 픽셀 폭) */
  sync(input: MeadowFrameInput, view: FrameView, drawHeight: number): void {
    const poses = poseTvs(input);
    const shared: Shared = { poses, lights: tvLights(poses, input.pusher.center) };
    for (const part of this.parts) part.update(input, view, drawHeight, shared);
  }

  dispose(): void {
    this.render.removeScene(this.scene);
  }
}
