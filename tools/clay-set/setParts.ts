import { clayBall, clayBox, clayLeaf, clayRoll, clayStick, clayTurned, cutBelow, donut, knead, rod, rugCoil, sleepingCat, wallDots } from '../clay/shapes';
import { cylinderGeometry, type Geometry, latheGeometry, mergeGeometries, planeGeometry, sphereGeometry, torusGeometry } from '../../src/lib/geometry';
import { length, normalize, quatFromEuler, quatFromUnitVectors, type Vec3 } from '../../src/lib/math/math';
import { createRandom } from '../../src/lib/math/random';
import { Material, Mesh, Node } from '../../src/lib/scene';
import { lampJoints } from '../../src/content/clay-set/lamp';
import { DESK_Y, FILM_CAMERA, SET, WALL_Z, WINDOW } from '../../src/content/clay-set/layout';
import { LAMP_NODES, type SetMaterialName } from '../../src/content/clay-set/setLook';

/**
 * 점토 촬영장의 모양을 빚는다 (docs/content/claySet.md "세트 파일"). 결과를 `tools/clay-set/`이 파일(리소스 `clay-set/set`)로 굽고,
 * 씬은 그 파일을 받아 그린다: 이 코드는 사이트에 들어가지 않는다. 여기를 고치면 파일을 다시 구워 올려야 보인다.
 * 재질은 이름만 붙인다. 색과 거칠기는 `setLook.ts`에 있다. GPU·DOM을 모른다.
 */

const PLANKS = ['plank 1', 'plank 2', 'plank 3', 'plank 4'] as const;
const BOOKS = ['book 1', 'book 2', 'book 3'] as const;
const SPRINKLES = ['sprinkle 1', 'sprinkle 2', 'sprinkle 3', 'sprinkle 4'] as const;

const looks = new Map<SetMaterialName, Material>();
/** 이름만 있는 재질 (파일에 이름이 적힌다) */
function look(name: SetMaterialName): Material {
  let material = looks.get(name);
  if (!material) looks.set(name, (material = new Material('named', {}, name)));
  return material;
}

const mesh = (geometry: Geometry, material: Material, name: string, x = 0, y = 0, z = 0): Mesh => new Mesh(geometry, material, name).setPosition(x, y, z);

/** 세트, 책상, 작업등, 촬영 카메라, 남은 점토. 청년은 따로 받는 모델이다 */
export const buildSetParts = (): Node => new Node('clay set parts').add(createDesk(), createSet(), createLamp(), createFilmCamera(), createLeftovers());

// ---------- 책상과 세트 ----------

function createDesk(): Node {
  const wood = look('desk');
  const top = planeGeometry({ width: 26, height: 16 }).rotateX(-Math.PI / 2);
  return new Node('desk').add(mesh(top, wood, 'desk top', 0, DESK_Y, 1));
}

function createSet(): Node {
  const set = new Node('set');
  const random = createRandom(5);
  // 바닥: 받침 판 위에 한 줄씩 깐 점토 널
  set.add(mesh(clayBox(SET.width + 0.1, 0.1, 2.72, 0.03, 1), look('base'), 'base', 0, -0.108, 0.16));
  const planks = 9;
  const depth = 2.6 / planks;
  for (let i = 0; i < planks; i++) {
    const cut = (random() - 0.5) * 1.6;
    const z = WALL_Z + 0.1 + depth * (i + 0.5);
    for (const [from, to] of [[-SET.width / 2, cut - 0.006], [cut + 0.006, SET.width / 2]]) {
      const color = PLANKS[Math.floor(random() * PLANKS.length)];
      set.add(mesh(clayBox(to - from, 0.06, depth - 0.012, 0.018, 10 + i * 3 + (from < cut ? 0 : 1), 0.006, 0.16), look(color), 'plank', (from + to) / 2, -0.032 + (random() - 0.5) * 0.006, z));
    }
  }
  // 뒷벽과 붙인 무늬, 걸레받이
  const nearWindow = (x: number, y: number) => Math.abs(x - WINDOW.x) < WINDOW.width / 2 + 0.14 && Math.abs(y - WINDOW.y) < WINDOW.height / 2 + 0.16;
  const nearPicture = (x: number, y: number) => Math.abs(x - 0.92) < 0.36 && Math.abs(y - 1.62) < 0.42;
  set.add(
    mesh(clayBox(SET.width, SET.height, 0.12, 0.05, 2, 0.024, 0.2), look('wall'), 'wall', 0, SET.height / 2 - 0.02, WALL_Z),
    mesh(wallDots(SET.width - 0.1, SET.height, 0.29, (x, y) => y < 0.24 || nearWindow(x, y) || nearPicture(x, y)), look('dots'), 'wall dots', 0, 0, WALL_Z + 0.072),
    mesh(clayBox(SET.width, 0.17, 0.05, 0.02, 3, 0.007), look('skirting'), 'skirting', 0, 0.08, WALL_Z + 0.08),
  );
  // 벽 뒤를 받치는 나무 버팀대 (뒤로 돌아 보면 세트인 줄 안다)
  const pine = look('pine');
  for (const x of [-1.1, 1.1]) {
    const brace = mesh(clayBox(0.1, 1.9, 0.1, 0.01, 4, 0), pine, 'brace', x, 0.66, WALL_Z - 0.5);
    brace.setQuaternion(quatFromEuler(0.46, 0, 0));
    set.add(brace);
  }
  set.add(createWindow(), createPicture(), createRug(), createTable(), createPlant(), createCat());
  return set;
}

/** 벽에 붙인 창: 노을을 점토로 겹쳐 붙였다 */
function createWindow(): Node {
  const { x, y, width: w, height: h } = WINDOW;
  const node = new Node('window').setPosition(x, y, WALL_Z + 0.06);
  const hill = (points: readonly (readonly [number, number])[], seed: number) =>
    cutBelow(mergeGeometries(points.map(([px, r], i) => clayBall(r, [1.35, 0.8, 0.14], seed + i, 0.008).translate(px, -h / 2 + 0.05, 0))), -h / 2 + 0.01);
  const bar = (width: number, height: number, seed: number) => clayBox(width, height, 0.07, 0.022, seed, 0.006);
  const cream = look('frame');
  node.add(
    mesh(clayBox(w, h, 0.03, 0.01, 20, 0.006), look('dusk'), 'dusk', 0, 0, 0.006),
    mesh(clayBall(0.13, [1, 1, 0.2], 21, 0.006), look('sun'), 'sun', 0.17, 0.02, 0.026),
    mesh(hill([[-0.2, 0.26], [0.2, 0.2]], 22), look('hill'), 'far hill', 0, 0, 0.03),
    mesh(hill([[0.26, 0.17], [-0.05, 0.14]], 25), look('hillNear'), 'near hill', 0, 0, 0.046),
    mesh(clayRoll([[-0.36, 0.27, 0], [-0.26, 0.29, 0], [-0.13, 0.27, 0]], 0.03, 27), cream, 'cloud', 0, 0, 0.03),
    mesh(bar(w + 0.18, 0.1, 28), cream, 'frame top', 0, h / 2, 0.04),
    mesh(bar(0.1, h, 30), cream, 'frame left', -w / 2, 0, 0.04),
    mesh(bar(0.1, h, 31), cream, 'frame right', w / 2, 0, 0.04),
    mesh(bar(0.05, h, 32), cream, 'frame middle', 0, 0, 0.05),
    mesh(clayBox(w + 0.28, 0.08, 0.17, 0.025, 33, 0.006), cream, 'sill', 0, -h / 2 - 0.02, 0.08),
  );
  return node;
}

/** 삐뚜름하게 건 물고기 그림 */
function createPicture(): Node {
  const node = new Node('picture').setPosition(0.92, 1.62, WALL_Z + 0.075).setQuaternion(quatFromEuler(0, 0, -0.05));
  node.add(
    mesh(clayBox(0.52, 0.42, 0.05, 0.02, 40, 0.006), look('table'), 'picture frame'),
    mesh(clayBox(0.41, 0.31, 0.03, 0.01, 41, 0.004), look('sea'), 'picture sea', 0, 0, 0.018),
    mesh(clayBall(0.085, [1.3, 0.78, 0.25], 42, 0.004), look('rugA'), 'fish', 0.02, 0, 0.034),
    mesh(clayBall(0.045, [0.7, 1.3, 0.35], 43, 0.003), look('rugA'), 'fish tail', -0.105, 0, 0.034),
    mesh(clayBall(0.012, [1, 1, 0.8], 44, 0, 10), look('dark'), 'fish eye', 0.075, 0.018, 0.056),
  );
  return node;
}

function createRug(): Node {
  return new Node('rug').add(
    mesh(rugCoil(0, 6.4, 0.062, 45), look('rugA'), 'rug red', 0, 0.012, 0.12),
    mesh(rugCoil(1, 6.4, 0.062, 46), look('rugB'), 'rug cream', 0, 0.012, 0.12),
  );
}

/** 옆 탁자: 도넛 접시와 책 */
function createTable(): Node {
  const node = new Node('table').setPosition(1.02, 0, -0.3);
  const wood = look('table');
  const { dough, icing } = donut(0.075, 0.042, 47);
  const random = createRandom(9);
  node.add(
    mesh(clayTurned([[0, 0.585], [0.34, 0.585], [0.365, 0.605], [0.36, 0.64], [0, 0.645]], 48), wood, 'table top'),
    mesh(clayTurned([[0, 0], [0.2, 0], [0.19, 0.035], [0.06, 0.08], [0.045, 0.3], [0.06, 0.56], [0.12, 0.59]], 49), wood, 'table leg'),
    mesh(clayTurned([[0, 0], [0.1, 0], [0.165, 0.026], [0.16, 0.034], [0.095, 0.014], [0, 0.014]], 50, 0.003), look('plate'), 'plate', 0.1, 0.645, 0.1),
    mesh(dough, look('dough'), 'donut', 0.1, 0.7, 0.1),
    mesh(icing, look('icing'), 'icing', 0.1, 0.703, 0.1),
  );
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2 + random() * 0.3;
    const r = 0.075 + (random() - 0.5) * 0.045;
    const lift = Math.sqrt(Math.max(0, 0.046 ** 2 - (r - 0.075) ** 2));
    const bit = mesh(clayBall(0.0065, [2.1, 0.8, 0.8], 70, 0, 8), look(SPRINKLES[i % 4]), 'sprinkle', 0.1 + Math.cos(a) * r, 0.704 + lift, 0.1 + Math.sin(a) * r);
    bit.setQuaternion(quatFromEuler(0, random() * 6, 0));
    node.add(bit);
  }
  BOOKS.forEach((color, i) => {
    const book = mesh(clayBox(0.25 - i * 0.02, 0.045, 0.18, 0.012, 74 + i, 0.003), look(color), 'book', -0.14, 0.67 + i * 0.045, -0.1);
    book.setQuaternion(quatFromEuler(0, 0.5 - i * 0.28, 0));
    node.add(book);
  });
  return node;
}

function createPlant(): Node {
  const node = new Node('plant').setPosition(-1.2, 0, -0.4);
  node.add(
    mesh(clayTurned([[0, 0], [0.17, 0], [0.22, 0.3], [0.255, 0.31], [0.255, 0.38], [0.215, 0.385], [0.205, 0.33], [0, 0.33]], 80, 0.009), look('pot'), 'pot'),
    mesh(clayBall(0.2, [1, 0.2, 1], 81, 0.02), look('soil'), 'soil', 0, 0.33, 0),
  );
  const random = createRandom(31);
  for (let i = 0; i < 9; i++) {
    const turn = i * 2.4;
    const tilt = 0.3 + (i % 3) * 0.32;
    const stem = 0.42 - (i % 3) * 0.1 + random() * 0.08;
    const out = Math.sin(tilt) * stem;
    const up = Math.cos(tilt) * stem;
    const tip: Vec3 = [Math.sin(turn) * out, 0.34 + up, Math.cos(turn) * out];
    node.add(mesh(clayRoll([[0, 0.32, 0], [tip[0] * 0.4, 0.32 + up * 0.55, tip[2] * 0.4], tip], 0.014, 90 + i, 16, 8), look('leafDeep'), 'stem'));
    const leaf = mesh(clayLeaf(0.34 + random() * 0.08, 0.23, -0.35, 100 + i), look(i % 2 ? 'leaf' : 'leafDeep'), 'leaf', ...tip);
    leaf.setQuaternion(quatFromEuler(0, turn, 0));
    const lean = new Node('leaf lean').setPosition(...tip).setQuaternion(quatFromEuler(0, turn, 0));
    leaf.setPosition(0, 0, 0).setQuaternion(quatFromEuler(tilt + 0.35, 0, 0));
    node.add(lean.add(leaf));
  }
  return node;
}

function createCat(): Node {
  const { fur, cream, dark } = sleepingCat();
  return new Node('cat').setPosition(0.86, 0, 0.78).setQuaternion(quatFromEuler(0, -0.35, 0)).add(
    mesh(fur, look('cat'), 'cat'),
    mesh(cream, look('cream'), 'cat muzzle'),
    mesh(dark, look('dark'), 'cat face'),
  );
}

// ---------- 책상 위 도구 ----------

/** 관절 작업등. 팔과 갓은 `LAMP_NODES` 이름으로 씬이 찾아 움직인다 */
function createLamp(): Node {
  const enamel = look('enamel');
  const inside = look('enamel inside');
  const steel = look('steel');
  const part = (geometry: Geometry, material: Material, name: string) => mesh(geometry, material, name);
  const { shoulder } = lampJoints([0, 1, 2]);
  const base = new Node('lamp base').setPosition(shoulder[0], DESK_Y, shoulder[2]);
  const baseMesh = mesh(latheGeometry({ points: [[0, 0], [0.5, 0], [0.52, 0.03], [0.5, 0.075], [0.4, 0.1], [0.08, 0.12], [0.06, 0.18], [0.06, shoulder[1] - DESK_Y], [0, shoulder[1] - DESK_Y]], segments: 56 }), enamel, 'lamp base');
  base.add(baseMesh);
  const knob = () => part(cylinderGeometry({ radiusTop: 0.085, radiusBottom: 0.085, height: 0.15, radialSegments: 28 }).rotateX(Math.PI / 2), steel, 'joint');
  const twin = () => mergeGeometries([rod(0.022).translate(0, 0, 0.05), rod(0.022).translate(0, 0, -0.05)]);
  const arms = [new Node(LAMP_NODES.lower), new Node(LAMP_NODES.upper)].map((arm) => arm.add(part(twin(), steel, 'arm')));
  const elbow = new Node(LAMP_NODES.elbow).add(knob());
  // 갓: 입이 원점, 빛이 나가는 쪽이 -Y. 겉과 속을 따로 붙인다
  const outer: [number, number][] = [[0.36, -0.02], [0.35, 0.03], [0.3, 0.14], [0.2, 0.26], [0.13, 0.33], [0.115, 0.46], [0.09, 0.5], [0, 0.505]];
  const inner = outer.slice(0, 5).map(([r, y]): [number, number] => [r - 0.012, y]).concat([[0, 0.32]]).reverse();
  const head = new Node(LAMP_NODES.head).add(
    part(latheGeometry({ points: outer, segments: 56 }), enamel, 'shade'),
    part(latheGeometry({ points: inner, segments: 56 }), inside, 'shade inside'),
    part(torusGeometry({ radius: 0.355, tube: 0.013, radialSegments: 10, tubularSegments: 56 }).rotateX(Math.PI / 2).translate(0, -0.02, 0), look('lamp lip'), 'shade lip'),
    part(sphereGeometry({ radius: 0.13, widthSegments: 28, heightSegments: 18 }).translate(0, 0.1, 0), look('bulb'), 'bulb'),
    knob().setPosition(0, 0.5, 0),
  );
  const shoulderKnob = knob().setPosition(...shoulder);
  return new Node('lamp').add(base, shoulderKnob, ...arms, elbow, head);
}

function createFilmCamera(): Node {
  const [x, y, z] = FILM_CAMERA.position;
  const node = new Node('film camera').setPosition(x, y, z).setQuaternion(quatFromEuler(0, Math.atan2(-x, -z) + Math.PI, 0));
  const body = look('camera body');
  const steel = look('steel');
  const glass = look('lens');
  const top = FILM_CAMERA.height - 0.13;
  node.add(
    mesh(clayBox(0.22, 0.2, 0.3, 0.02, 1, 0), body, 'camera body', 0, top, 0),
    mesh(cylinderGeometry({ radiusTop: 0.075, radiusBottom: 0.07, height: 0.16, radialSegments: 32 }).rotateX(-Math.PI / 2), body, 'lens barrel', 0, top, -0.22),
    mesh(sphereGeometry({ radius: 0.062, widthSegments: 24, heightSegments: 14 }).scale(1, 1, 0.35), glass, 'lens', 0, top, -0.295),
    mesh(sphereGeometry({ radius: 0.03, widthSegments: 18, heightSegments: 12 }), look('tally'), 'tally', 0, top + 0.115, -0.1),
  );
  for (const side of [-0.06, 0.09])
    node.add(mesh(cylinderGeometry({ radiusTop: 0.085, radiusBottom: 0.085, height: 0.045, radialSegments: 32 }).rotateZ(Math.PI / 2), body, 'reel', 0, top + 0.165, side));
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2 + Math.PI;
    const foot: Vec3 = [Math.sin(a) * 0.24, -(top - 0.09), Math.cos(a) * 0.24];
    const leg = mesh(rod(0.014), steel, 'tripod leg', 0, top - 0.09, 0);
    leg.setQuaternion(quatFromUnitVectors([0, 1, 0], normalize(foot))).setScale(1, length(foot), 1);
    node.add(leg);
  }
  return node;
}

/** 쓰다 남은 점토와 조각칼 */
function createLeftovers(): Node {
  const node = new Node('leftovers').setPosition(-1.55, DESK_Y, 1.95);
  const stick = (color: SetMaterialName, x: number, y: number, z: number, turn: number, seed: number) => {
    const made = mesh(clayStick(0.62, seed), look(color), 'clay stick', x, y + 0.05, z);
    made.setQuaternion(quatFromEuler(0, turn, 0));
    return made;
  };
  const tool = new Node('tool').setPosition(0.62, 0.022, 0.32).setQuaternion(quatFromEuler(0, 0.5, Math.PI / 2));
  tool.add(
    mesh(rod(0.02).scale(1, 0.62, 1), look('pine'), 'tool handle'),
    mesh(knead(sphereGeometry({ radius: 0.03, widthSegments: 16, heightSegments: 12 }).scale(0.5, 2.6, 1), 7, 0, 0.1), look('steel'), 'tool blade', 0, 0.68, 0),
  );
  node.add(
    stick('wall', 0, 0, 0, 0.3, 110), stick('rugA', 0.05, 0, 0.2, 0.42, 111), stick('sun', 0.02, 0.1, 0.09, 0.16, 112),
    mesh(clayBall(0.13, [1, 0.9, 1], 113, 0.012), look('cat'), 'clay ball', 0.5, 0.115, -0.12),
    mesh(clayBall(0.075, [1.1, 0.8, 1], 114, 0.007), look('icing'), 'clay ball', 0.68, 0.058, 0.04),
    tool,
  );
  return node;
}
