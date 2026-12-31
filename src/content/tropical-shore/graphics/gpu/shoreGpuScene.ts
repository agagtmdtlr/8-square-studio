import { boxGeometry, capsuleGeometry, planeGeometry, sphereGeometry } from '../../../../lib/geometry';
import type { RenderContext } from '../../../../lib/render';
import { Material, Mesh, Node, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { TUNED } from '../../tuning';
import { PALM_COUNT, PALM_MATERIAL } from './palmMaterial';
import { palmGeometry } from './palmGeometry';
import { SHORE_MATERIAL } from './shoreMaterial';
import { shoreToWorld, walkerAt } from '../../world';

/** 사람 몸의 크기 (m, 배율 1) */
const BODY = { torso: 0.62, legs: 0.82, head: 0.12 } as const;

/**
 * 해변의 장면: 땅 판 하나(재질이 바다부터 숲까지 그린다)와 젖은 모래 위를 오가는 작은 사람.
 * 사람은 몸통·머리·다리 둘을 막대로 짜고, 걸음 박자로 다리를 흔든다.
 */
export class ShoreGpuScene {
  readonly scene = new Scene('tropical-shore');
  private readonly ground: Material;
  private readonly palms = new Material(PALM_MATERIAL.name, {}, 'palms');
  private readonly shirt = new Material('unlit', {}, 'walker shirt');
  private readonly trousers = new Material('unlit', {}, 'walker trousers');
  private readonly skin = new Material('unlit', { color: [0.78, 0.55, 0.38] }, 'walker skin');
  private readonly walker = new Node('walker');
  private readonly legs: [Node, Node] = [new Node('leg left'), new Node('leg right')];
  private clock = 0;

  constructor(render: RenderContext) {
    installShading(render);
    render.materials.register(SHORE_MATERIAL);
    this.ground = new Material(SHORE_MATERIAL.name, {}, 'shore ground');
    render.materials.register(PALM_MATERIAL);
    // 땅 판: 꼭짓점 셰이더가 언덕으로 들어 올리므로 1.5m 간격으로 잘게 나눈다 (카메라 앞 바다부터 뒤쪽 숲까지)
    const plane = planeGeometry({ width: 420, height: 360, widthSegments: 280, heightSegments: 240 }).rotateX(-Math.PI / 2).translate(0, 0, -100);
    plane.label = 'shore plane';
    const land = new Mesh(plane, this.ground, 'shore');
    land.frustumCulled = false;
    this.scene.add(land);
    // 야자숲: 한 그루 모양을 인스턴스 수만큼 겹쳐 그린다 (자리는 셰이더가 정한다)
    const palms = new Mesh(palmGeometry(), this.palms, 'palms');
    palms.instanceCount = PALM_COUNT;
    palms.frustumCulled = false;
    this.scene.add(palms);

    const torso = new Mesh(capsuleGeometry({ radius: 0.2, height: BODY.torso - 0.4, capSegments: 4, radialSegments: 10 }), this.shirt, 'torso');
    torso.setPosition(0, BODY.legs + BODY.torso / 2, 0);
    const head = new Mesh(sphereGeometry({ radius: BODY.head }), this.skin, 'head');
    head.setPosition(0, BODY.legs + BODY.torso + BODY.head * 0.9, 0);
    this.walker.add(torso, head);
    for (const [index, leg] of this.legs.entries()) {
      // 다리는 엉덩이를 축으로 흔들리게 아래로 늘인 상자를 자식으로 단다
      const bar = new Mesh(boxGeometry({ width: 0.13, height: BODY.legs, depth: 0.14 }), this.trousers, 'leg');
      bar.setPosition(0, -BODY.legs / 2, 0);
      leg.add(bar);
      leg.setPosition(index === 0 ? -0.075 : 0.075, BODY.legs, 0);
      this.walker.add(leg);
    }
    this.scene.add(this.walker);
    render.addScene(this.scene);
  }

  /** 시계를 `seconds`만큼 진행한다 */
  advance(seconds: number): void {
    this.clock += seconds;
  }

  /** 사람의 자리를 걸음으로 옮기고, 튜닝 값을 재질에 쓴다 */
  sync(): void {
    const { sea, land, walker } = TUNED;
    this.ground
      .set('clock', this.clock)
      .set('deep', sea.deep)
      .set('shallow', sea.shallow)
      .set('foam', sea.foam)
      .set('waveSpeed', sea.waveSpeed)
      .set('waveSize', sea.waveSize)
      .set('foamAmount', sea.foamAmount)
      .set('sand', land.sand)
      .set('wetSand', land.wetSand)
      .set('forest', land.forest)
      .set('frond', land.frond)
      .set('gold', land.gold)
      .set('canvas', land.canvas)
      .set('hill', land.hill);
    this.palms.set('hill', land.hill).set('forest', land.forest).set('frond', land.frond).set('gold', land.gold);
    this.shirt.set('color', walker.shirt);
    this.trousers.set('color', walker.trousers);

    const w = walkerAt(this.clock);
    const [x, z] = shoreToWorld(w.u, w.v);
    const swing = Math.sin(w.stride) * 0.38;
    this.legs[0].setRotation(swing, 0, 0);
    this.legs[1].setRotation(-swing, 0, 0);
    // 몸이 가는 쪽(해안선을 따라)을 본다: u가 커지는 쪽의 월드 방향은 (cos, -sin)
    const heading = Math.atan2(-Math.cos(0.38) * w.dir, Math.sin(0.38) * w.dir);
    this.walker.setRotation(0, heading, 0).setPosition(x, Math.abs(Math.sin(w.stride)) * 0.04 * walker.size, z).setScale(walker.size);
  }
}
