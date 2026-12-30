import { type Geometry, boxGeometry, circleGeometry, cylinderGeometry, planeGeometry, Shape, shapeGeometry } from '../../../../lib/geometry';
import { linearHex } from '../../../../lib/math';
import { quatFromAxisAngle, type Vec3 } from '../../../../lib/math/math';
import { FieldParticles, STREAK_MATERIAL, streakMesh } from '../../../../lib/particles';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, Node, Scene, SceneLights } from '../../../../lib/scene';
import { installShading, PBR_MATERIAL } from '../../../../lib/shading/wgsl';
import { VectorField } from '../../../../lib/vectorField';
import { isLowQuality } from '../../../../lib/gpu';
import { CORNER, DESK_HEIGHT, DESK_SPOT, GLASS_LENGTH, MAN_SPOT, PLANTS, ROOM_HEIGHT, STREET_Y } from '../../layout';
import { TUNED } from '../../tuning';
import { LEAF_LOOKS, LOOKS, POT_LOOK, type Look } from '../../winterLook';
import { chairParts, deskParts, lampPostParts, manParts, vanParts, walkerParts, type Part } from '../../shapes/parts';
import { plantGeometry, potGeometry, soilGeometry } from '../../shapes/plants';
import { GLOW_MATERIAL, STREET_MATERIAL } from './streetMaterial';

/** 눈이 내리는 상자 (유리 바깥): 아래 면이 길바닥 높이다 */
const SNOW_BOX = { min: [-16, STREET_Y, -34], max: [16, 9, -5.6] } as const;

const SQRT_HALF = Math.SQRT1_2;
const GLASS_YAW = Math.PI / 4;

/**
 * 겨울 유리 방의 장면 (docs/content/winterWindow.md): 유리 두 면이 만나는 모서리 방, 안쪽의 노트북 하는 남자와 화분,
 * 유리 밖의 눈 내리는 밤거리. 바깥 풍경 대부분은 한 재질(`winter.street`)이 방향만으로 그리고, 승합차·가로등·가까운 눈은 입체다.
 */
export class WinterGpuScene {
  readonly scene = new Scene('winter window');
  readonly snow: FieldParticles;
  private readonly snowMesh: Mesh;
  private readonly street: Material;
  private readonly lights = new SceneLights();
  private readonly materials = new Map<string, Material>();
  private readonly glows: { material: Material; base: Vec3; intensity: number }[] = [];
  private readonly screen: Material;

  constructor(private readonly render: RenderContext) {
    installShading(render);
    render.materials.register(STREET_MATERIAL);
    render.materials.register(GLOW_MATERIAL);
    render.materials.register(STREAK_MATERIAL);
    render.lights = this.lights;
    const low = isLowQuality();

    this.street = new Material(STREET_MATERIAL.name, {}, 'winter street');
    const dome = cylinderGeometry({ radiusTop: 90, radiusBottom: 90, height: 140, radialSegments: 48, openEnded: true }).translate(0, 30, 0);
    dome.label = 'street cylinder';
    const backdrop = new Mesh(dome, this.street, 'street backdrop');
    backdrop.frustumCulled = false;
    this.scene.add(backdrop);

    this.buildRoom();
    this.place(this.group('man', MAN_SPOT, manParts()));
    this.place(this.group('chair', [MAN_SPOT[0], 0, MAN_SPOT[2] + 0.02], chairParts()));
    this.place(this.group('desk', DESK_SPOT, deskParts(DESK_HEIGHT)));
    this.screen = this.material('screen');
    this.buildPlants(low ? 0.55 : 1);
    this.buildStreet();

    const field = new VectorField({ size: [2, 2, 2], min: [...SNOW_BOX.min], max: [...SNOW_BOX.max] }).fill(() => [TUNED.snow.drift, -1, 0.05]);
    this.snow = new FieldParticles(render.buffers, {
      field,
      motion: { speed: TUNED.snow.fallSpeed, response: 0.05, life: [1000, 1000], spawn: 0.98 },
      count: low ? Math.min(TUNED.snow.count, 1800) : TUNED.snow.count,
      warmup: 60,
    });
    render.enable(this.snow);
    this.snowMesh = streakMesh(this.snow, 'snow flakes');
    this.scene.add(this.snowMesh);
    render.addScene(this.scene);
  }

  /** 눈송이를 `seconds`만큼 떨어뜨린다 */
  advance(seconds: number): void {
    this.snow.advance(seconds);
  }

  /** 튜닝 값을 재질·빛·눈에 쓴다 */
  sync(): void {
    const { snow, street, room } = TUNED;
    const low = isLowQuality();
    this.snow.count = this.snowMesh.instanceCount = low ? Math.min(snow.count, 1800) : snow.count;
    this.snow.motion = { speed: snow.fallSpeed, response: 0.05, life: [1000, 1000], spawn: 0.98 };
    for (const name of ['slow', 'mid', 'fast'] as const) this.snowMesh.material.set(name, snow.color);
    this.snowMesh.material.set('speedRange', [0, 4]).set('brightness', snow.brightness).set('width', snow.size).set('trail', 0.02).set('fade', 0.4);
    this.street
      .set('brightness', street.brightness)
      .set('neon', street.neon)
      .set('windows', street.windows)
      .set('bokeh', street.bokeh)
      .set('wet', street.wet)
      .set('flakes', snow.far)
      .set('groundY', STREET_Y)
      .set('skyTop', street.skyTop)
      .set('skyHorizon', street.skyHorizon);
    // 빛: 어둑한 푸른 하늘빛, 노트북 화면, 길의 주황 네온과 붉은 차 불빛이 유리를 넘어 스민다
    this.lights
      .setSun([0.2, 0.9, -0.4], [0.012 * room.ambient, 0.02 * room.ambient, 0.05 * room.ambient])
      .setAmbient([0.012 * room.ambient, 0.02 * room.ambient, 0.045 * room.ambient], [0.004, 0.004, 0.006])
      .setPanels(
        [
          { position: [DESK_SPOT[0] - 0.04, DESK_HEIGHT + 0.14, DESK_SPOT[2] - 0.12], normal: [0, 0.15, 1], color: [0.5 * room.laptop, 0.62 * room.laptop, 0.9 * room.laptop], beam: 1 },
          { position: [-3.2, 1.6, -5.8], normal: [0.55, -0.1, 0.83], color: [1.0 * room.spill, 0.5 * room.spill, 0.16 * room.spill], size: 1.2 },
          { position: [4.2, 1.1, -6.2], normal: [-0.4, 0, 0.9], color: [0.9 * room.spill, 0.09 * room.spill, 0.06 * room.spill], size: 1 },
          { position: [1.8, 3.1, -6.0], normal: [0, -0.5, 0.85], color: [0.35 * room.spill, 0.5 * room.spill, 0.9 * room.spill], size: 1.5 },
        ],
        0.3,
      );
    this.screen.set('emissive', [0.62 * (0.7 + 0.3 * room.laptop), 0.74 * (0.7 + 0.3 * room.laptop), 0.95 * (0.7 + 0.3 * room.laptop)]);
    for (const glow of this.glows) glow.material.set('intensity', glow.intensity * (street.neon * 0.5 + 0.5));
  }

  dispose(): void {
    this.render.removeScene(this.scene);
    this.render.disable(this.snow.name);
  }

  /** 이름으로 재질을 받는다. 같은 이름은 하나를 함께 쓴다 */
  private material(name: string): Material {
    let material = this.materials.get(name);
    if (material) return material;
    const look: Look | undefined = LOOKS[name];
    if (!look) throw new Error(`winter-window: 재질 ${name}이 표에 없습니다 (winterLook.ts)`);
    material = new Material(PBR_MATERIAL.name, { baseColor: linearHex(parseInt(look.color.slice(1), 16)), roughness: look.roughness ?? 0.7, metallic: look.metallic ?? 0, emissive: look.emissive ?? [0, 0, 0], opacity: look.opacity ?? 1 }, `winter ${name}`);
    if (look.double) material.define('DOUBLE_SIDED', true);
    this.materials.set(name, material);
    return material;
  }

  private place(node: Node): void {
    this.scene.add(node);
  }

  /** 모양 조각들을 한 노드에 모아 `at`에 놓는다 */
  private group(name: string, at: readonly number[], parts: readonly Part[], yaw = 0): Node {
    const node = new Node(name);
    node.setPosition(at[0], at[1], at[2]);
    if (yaw) node.setQuaternion(quatFromAxisAngle([0, 1, 0], yaw));
    for (const part of parts) {
      const mesh = new Mesh(part.geometry, this.material(part.material), `${name} ${part.name}`);
      mesh.setPosition(...part.position);
      if (part.quaternion) mesh.setQuaternion(part.quaternion);
      if (part.scale) mesh.setScale(...part.scale);
      mesh.castShadow = false;
      node.add(mesh);
    }
    return node;
  }

  private mesh(name: string, geometry: Geometry, material: string, at: Vec3, yaw = 0): Mesh {
    const mesh = new Mesh(geometry, this.material(material), name);
    mesh.setPosition(...at);
    if (yaw) mesh.setQuaternion(quatFromAxisAngle([0, 1, 0], yaw));
    this.scene.add(mesh);
    return mesh;
  }

  /** 바닥·천장·유리 두 면과 모서리 이음새 */
  private buildRoom(): void {
    const [cx, , cz] = CORNER;
    // 삼각 바닥: 모서리에서 카메라 쪽으로 벌어진다 (모양 평면 y → 월드 −z)
    const floorShape = new Shape();
    floorShape.moveTo(cx, -cz).lineTo(cx - 16, -cz - 16).lineTo(cx + 16, -cz - 16).lineTo(cx, -cz);
    const floor = shapeGeometry(floorShape).rotateX(-Math.PI / 2);
    this.mesh('floor', floor, 'floor', [0, 0, 0]);
    const ceilingShape = new Shape();
    ceilingShape.moveTo(cx, cz).lineTo(cx - 16, cz + 16).lineTo(cx + 16, cz + 16).lineTo(cx, cz);
    this.mesh('ceiling', shapeGeometry(ceilingShape).rotateX(Math.PI / 2), 'ceiling', [0, ROOM_HEIGHT, 0]);
    this.mesh('ceiling light', circleGeometry({ radius: 0.07, segments: 20 }).rotateX(Math.PI / 2), 'fixture', [0.7, ROOM_HEIGHT - 0.003, -4.2]);

    for (const side of [-1, 1]) {
      // 유리 한 면: 모서리에서 (side, +1) 방향으로 GLASS_LENGTH
      const dirX = side * SQRT_HALF;
      const dirZ = SQRT_HALF;
      const yaw = -side * GLASS_YAW;
      const pane = planeGeometry({ width: GLASS_LENGTH, height: ROOM_HEIGHT });
      const mid: Vec3 = [cx + (dirX * GLASS_LENGTH) / 2, ROOM_HEIGHT / 2, cz + (dirZ * GLASS_LENGTH) / 2];
      this.mesh(`glass ${side}`, pane, 'glass', mid, yaw);
      // 아래·위 틀과 중간 기둥
      for (const y of [0.025, ROOM_HEIGHT - 0.03]) {
        this.mesh(`rail ${side}`, boxGeometry({ width: GLASS_LENGTH, height: 0.05, depth: 0.07 }), 'frame', [mid[0], y, mid[2]], yaw);
      }
      for (const t of [3.2, 6.2, GLASS_LENGTH - 0.02]) {
        this.mesh(`post ${side}`, boxGeometry({ width: 0.05, height: ROOM_HEIGHT, depth: 0.07 }), 'frame', [cx + dirX * t, ROOM_HEIGHT / 2, cz + dirZ * t], yaw);
      }
    }
    // 모서리 이음선: 가는 세로 줄
    this.mesh('corner seam', boxGeometry({ width: 0.035, height: ROOM_HEIGHT, depth: 0.035 }), 'frame', [cx, ROOM_HEIGHT / 2, cz + 0.01], GLASS_YAW);
  }

  /** 화분과 식물: 한 식물 = 화분 + 흙 + 합친 잎 지오메트리 (그리기 셋) */
  private buildPlants(detail: number): void {
    PLANTS.forEach((spot, i) => {
      const group = new Node(`plant ${i}`);
      group.setPosition(spot.at[0], 0, spot.at[1]);
      const pot = potGeometry(spot.pot, spot.potStyle);
      const potHeight = spot.pot * (spot.potStyle === 'stone' ? 1.5 : 1.25);
      group.add(new Mesh(pot, this.material(POT_LOOK[spot.potStyle]), `pot ${i}`));
      group.add(new Mesh(soilGeometry(spot.pot, potHeight), this.material('soil'), `soil ${i}`));
      const leaves = new Mesh(plantGeometry(spot, detail), this.material(LEAF_LOOKS[spot.seed % LEAF_LOOKS.length]), `leaves ${i}`);
      leaves.setPosition(0, potHeight * 0.95, 0);
      group.add(leaves);
      this.scene.add(group);
    });
  }

  /** 바깥의 입체 물건: 가로등, 신호등, 승합차, 행인과 번진 빛 */
  private buildStreet(): void {
    const y = STREET_Y;
    // 승합차: 옆면이 카메라 쪽, 앞이 왼쪽
    this.scene.add(this.group('van', [4.6, y, -11.5], vanParts(), 0.02));
    this.addGlow([2.85, y + 0.88, -11.0], [1, 0.9, 0.7], 0.8, 1.4);
    this.addGlow([2.85, y + 0.88, -12.0], [1, 0.9, 0.7], 0.8, 1.4);
    this.addGlow([6.35, y + 0.95, -11.0], [1, 0.12, 0.06], 0.6, 1.2);
    this.addGlow([6.35, y + 0.95, -12.0], [1, 0.12, 0.06], 0.6, 1.2);
    // 차 밑 그림자 (땅에 붙어 보이게)
    this.shade([4.6, y + 0.004, -11.5], 2.3, 1.2);
    // 가로등
    this.scene.add(this.group('lamp post near', [-3.2, y, -8.0], lampPostParts(4.4, 0.9)));
    this.addGlow([-2.3, y + 4.48, -8.0], [1, 0.62, 0.26], 2.6, 1.6);
    this.scene.add(this.group('lamp post far', [7.8, y, -9.2], lampPostParts(5.2, -1.0)));
    this.addGlow([6.8, y + 5.28, -9.2], [1, 0.7, 0.3], 2.4, 1.5);
    // 신호등: 주황으로 번진 불 둘
    this.scene.add(this.group('signal pole', [2.7, y, -9.6], lampPostParts(3.6, 0)));
    this.addGlow([2.7, y + 3.5, -9.45], [1, 0.42, 0.1], 1.3, 1.8);
    this.addGlow([2.7, y + 3.1, -9.45], [0.3, 1, 0.5], 0.5, 1.0);
    this.addGlow([4.6, y + 3.05, -22], [1, 0.35, 0.08], 1.4, 1.6);
    // 건물 앞 간판 불빛 (왼쪽 거리)
    this.addGlow([-9.0, y + 3.2, -22.0], [1, 0.36, 0.08], 3.0, 1.6);
    this.addGlow([-13.0, y + 2.4, -20.0], [1, 0.8, 0.2], 2.6, 1.3);
    // 길 건너는 두 사람 (멀리, 어두운 외투)
    this.scene.add(this.group('walker a', [8.6, y, -10.6], walkerParts(1.7)));
    this.scene.add(this.group('walker b', [9.1, y, -10.9], walkerParts(1.6)));
  }

  /** 땅에 붙어 보이게 하는 어두운 타원 그림자 */
  private shade(at: Vec3, radiusX: number, radiusZ: number): void {
    const material = this.material('shade');
    const mesh = new Mesh(circleGeometry({ radius: 1, segments: 32 }).rotateX(-Math.PI / 2), material, 'contact shade');
    mesh.setPosition(...at).setScale(radiusX, 1, radiusZ);
    this.scene.add(mesh);
  }

  private addGlow(at: Vec3, color: Vec3, size: number, intensity: number): void {
    const material = new Material(GLOW_MATERIAL.name, { color, size, intensity }, 'winter glow');
    const mesh = new Mesh(planeGeometry({ width: 2, height: 2 }), material, 'glow');
    mesh.setPosition(...at);
    mesh.frustumCulled = false;
    this.scene.add(mesh);
    this.glows.push({ material, base: color, intensity });
  }
}
