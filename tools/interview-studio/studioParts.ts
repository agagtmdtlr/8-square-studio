import { clayBall, clayBox, clayRoll, clayTurned, knead, rod } from '../clay/shapes';
import { cylinderGeometry, type Geometry, mergeGeometries, planeGeometry, sphereGeometry } from '../../src/lib/geometry';
import type { Vec3 } from '../../src/lib/math/math';
import { Material, Mesh, Node } from '../../src/lib/scene';
import { PAPER, paperLine, ROOM } from '../../src/content/interview-studio/layout';
import * as pieces from './setPieces';
import type { BaseGroup, FiledSet, SetGroup, StudioMaterial, ViewLayer } from '../../src/content/interview-studio/studioLook';

/**
 * 인터뷰 스튜디오의 모양을 빚는다 (docs/content/interviewStudio.md "스튜디오 파일"). 결과를 `tools/interview-studio/`가 파일 다섯(리소스 `interview-studio/*`)으로 굽고,
 * 씬은 그 파일을 받아 그린다: 이 코드와 `setPieces.ts`는 사이트에 들어가지 않는다. 여기를 고치면 파일을 다시 구워 올려야 보인다.
 * 파일은 무리(`BASE_GROUPS`, `SET_GROUPS`) 아래에 메시를 단 두 층이고, 재질은 이름만 붙인다. GPU·DOM을 모른다.
 */

const looks = new Map<StudioMaterial, Material>();
/** 이름만 있는 재질 (파일에 이름이 적힌다) */
function look(name: StudioMaterial): Material {
  let material = looks.get(name);
  if (!material) looks.set(name, (material = new Material('named', {}, name)));
  return material;
}

const mesh = (geometry: Geometry, material: StudioMaterial, name: string, x = 0, y = 0, z = 0): Mesh => new Mesh(geometry, look(material), name).setPosition(x, y, z);
const group = (name: BaseGroup | SetGroup, ...meshes: Mesh[]): Node => new Node(name).add(...meshes);

/** 처음부터 있는 것: 방, 종이 배경, 인터뷰어, 조명과 카메라 하나씩 */
export const buildStudioBase = (): Node =>
  new Node('studio base').add(
    room(), backdrop(), interviewer(),
    lampHead('key lamp', 1, 0.76), lampHead('lamp', 1, 1), group('lamp pole', mesh(rod(0.016), 'steel', 'pole', 0, 0, 0.13)), lampFoot(),
    cameraHead(), group('camera legs', mesh(tripodLegs(), 'gear', 'camera legs')),
  );

/** 배경 하나: 벽(늘 보인다), 소품, 장비 */
export function buildStudioSet(name: FiledSet): Node {
  const root = new Node(`studio ${name}`);
  if (name === 'black') return root.add(group('walls', mesh(pieces.drape(), 'cloth', 'black cloth')));
  if (name === 'study')
    return root.add(
      group('walls', mesh(pieces.walls(false), 'plaster', 'study walls'), mesh(pieces.studyStructure(), 'painted', 'study trim')),
      group('props', mesh(pieces.studyProps(), 'painted', 'study props'), mesh(pieces.lampShade(), 'shade', 'lamp shade')),
    );
  if (name === 'window') {
    const views = Object.entries(pieces.views()) as [ViewLayer, Geometry][];
    return root.add(
      group('walls', mesh(pieces.walls(true), 'plaster', 'window walls'), mesh(pieces.windowStructure(), 'painted', 'window frames'), ...views.map(([layer, view]) => mesh(view, `outside ${layer}`, `outside ${layer}`))),
      group('props', mesh(pieces.curtains(), 'curtain', 'curtains'), mesh(pieces.windowProps(), 'painted', 'window props')),
    );
  }
  return root.add(
    group('walls', mesh(pieces.brickWalls(), 'brick', 'bricks'), mesh(pieces.mortar(), 'painted', 'mortar')),
    group('props', mesh(pieces.bareProps(), 'painted', 'bare props')),
    group('gear', mesh(pieces.bareGear(), 'painted', 'bare gear')),
  );
}

// ---------- 방과 종이 배경 ----------

function room(): Node {
  const [w, d] = [ROOM.right - ROOM.side, ROOM.front - ROOM.back];
  const [cx, cz] = [(ROOM.right + ROOM.side) / 2, (ROOM.front + ROOM.back) / 2];
  return group(
    'room',
    mesh(planeGeometry({ width: w, height: d }).rotateX(-Math.PI / 2), 'floor', 'floor', cx, -0.004, cz),
    mesh(planeGeometry({ width: w, height: ROOM.height }), 'wall', 'back wall', cx, ROOM.height / 2, ROOM.back),
    mesh(planeGeometry({ width: d, height: ROOM.height }).rotateY(Math.PI / 2), 'wall', 'side wall', ROOM.side, ROOM.height / 2, cz),
  );
}

/** 종이: 위에서 늘어뜨려 바닥으로 둥글게 이어 깐다 */
function backdrop(): Node {
  const top: [number, number, number][] = Array.from({ length: 25 }, (_, i) => {
    const [x, z, nx, nz] = paperLine(i / 24);
    return [x - nx * 0.03, PAPER.height + 0.01, z - nz * 0.03];
  });
  const stands = [0.012, 0.5, 0.988].map((t) => {
    const [x, z, nx, nz] = paperLine(t);
    return mesh(rod(0.022).scale(1, PAPER.height, 1), 'gear', 'paper stand', x - nx * 0.09, 0, z - nz * 0.09);
  });
  return group('backdrop', mesh(paperSheet(), 'paper', 'paper'), mesh(clayRoll(top, 0.04, 3, 120), 'kraft', 'paper roll'), ...stands);
}

/** 종이 한 장: 위 끝에서 내려와 바닥 앞까지. 앞면이 인물 쪽이다 */
function paperSheet(): Geometry {
  const { height, sweep, floor } = PAPER;
  const g = planeGeometry({ width: 1, height: 1, widthSegments: 110, heightSegments: 48 });
  const p = g.attribute('position').array;
  const straight = height - sweep;
  const arc = (Math.PI / 2) * sweep;
  const total = straight + arc + (floor - sweep);
  for (let i = 0; i < p.length; i += 3) {
    const [x, z, nx, nz] = paperLine(1 - (p[i] + 0.5));
    const at = (0.5 - p[i + 1]) * total;
    let y = height - at;
    let out = 0;
    if (at > straight + arc) [y, out] = [0, sweep + (at - straight - arc)];
    else if (at > straight) {
      const a = (at - straight) / sweep;
      [y, out] = [sweep - Math.sin(a) * sweep, sweep - Math.cos(a) * sweep];
    }
    p[i] = x + nx * out;
    p[i + 1] = y + 0.002;
    p[i + 2] = z + nz * out;
  }
  // 늘어뜨린 종이의 느슨한 물결
  return knead(g, 7, 0.005, 0.7);
}

// ---------- 인터뷰어 ----------

/** 어깨 너머로 보이는 점토 인터뷰어. 등을 보이고 앉아 인물 쪽(-Z)을 본다. 원점은 의자 밑 가운데 */
function interviewer(): Node {
  const limb = (points: readonly Vec3[], radius: number, seed: number) => clayRoll(points, radius, seed);
  const both = (make: (side: number) => Geometry) => mergeGeometries([make(-1), make(1)]);
  return group(
    'interviewer',
    mesh(clayTurned([[0, 0.42], [0.2, 0.42], [0.215, 0.44], [0.2, 0.47], [0, 0.475]], 201), 'stool', 'stool'),
    mesh(mergeGeometries([0, 1, 2, 3].map((i) => limb([[0.13 * (i & 1 ? 1 : -1), 0.43, 0.13 * (i & 2 ? 1 : -1)], [0.17 * (i & 1 ? 1 : -1), 0.02, 0.17 * (i & 2 ? 1 : -1)]], 0.018, 202 + i))), 'stool', 'stool legs'),
    mesh(both((s) => limb([[s * 0.09, 0.54, 0.02], [s * 0.11, 0.55, -0.36], [s * 0.115, 0.46, -0.43], [s * 0.115, 0.1, -0.4]], 0.075, 210 + s)), 'trousers', 'legs'),
    mesh(both((s) => clayBall(0.06, [1, 0.7, 1.7], 214 + s, 0.004).translate(s * 0.115, 0.045, -0.45)), 'shoe', 'shoes'),
    mesh(mergeGeometries([clayBall(0.2, [0.98, 1.5, 0.72], 220, 0.01, 40).translate(0, 0.78, 0), limb([[-0.17, 0.985, 0], [0, 1.02, 0.005], [0.17, 0.985, 0]], 0.072, 221)]), 'sweater', 'body'),
    mesh(both((s) => limb([[s * 0.2, 0.975, 0], [s * 0.265, 0.78, -0.02], [s * 0.2, 0.68, -0.2], [s * 0.08, 0.7, -0.31]], 0.056, 224 + s)), 'sweater', 'arms'),
    mesh(both((s) => clayBall(0.045, [1, 0.8, 1.2], 228 + s, 0.003).translate(s * 0.065, 0.7, -0.34)), 'skin', 'hands'),
    mesh(mergeGeometries([limb([[0, 1.0, 0.005], [0, 1.12, -0.005]], 0.05, 230), clayBall(0.118, [0.92, 1.12, 1], 231, 0.004, 40).translate(0, 1.225, -0.015), both((s) => clayBall(0.026, [0.5, 1.1, 0.8], 232 + s, 0.001, 14).translate(s * 0.108, 1.215, 0))]), 'skin', 'head'),
    mesh(knead(mergeGeometries([clayBall(0.128, [0.97, 0.98, 0.95], 236, 0.012, 40).translate(0, 1.265, 0.022), clayBall(0.05, [1.1, 1, 1], 237, 0.006).translate(0.01, 1.39, 0.055)]), 238, 0.006, 0.03), 'hair', 'hair'),
    mesh(both((s) => clayBall(0.0125, [0.85, 1.25, 0.7], 242 + s, 0, 14).translate(s * 0.04, 1.232, -0.128)), 'hair', 'eyes'),
    mesh(clayBall(0.017, [0.85, 0.9, 1], 245, 0.001, 14).translate(0, 1.203, -0.134), 'skin', 'nose'),
    mesh(clayRoll([[-0.02, 1.168, -0.119], [0, 1.162, -0.124], [0.02, 1.168, -0.119]], 0.004, 246), 'mouth', 'mouth'),
    mesh(clayBox(0.17, 0.018, 0.23, 0.008, 240, 0.002).rotateX(0.35).translate(0, 0.7, -0.4), 'note', 'notebook'),
  );
}

// ---------- 장비 ----------

/** 등의 갓. 빛나는 면이 -Z를 보게 뒤로 돌린 판이고, 상자는 그 뒤에 선다 */
const lampHead = (name: BaseGroup, width: number, height: number): Node =>
  group(
    name,
    mesh(clayBox(width + 0.05, height + 0.05, 0.14, 0.04, 300, 0.004), 'gear', 'lamp box', 0, 0, 0.085),
    mesh(planeGeometry({ width: width * 0.94, height: height * 0.94 }).rotateY(Math.PI), 'lamp face', 'lamp face', 0, 0, 0.006),
  );

function lampFoot(): Node {
  const legs = [0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2;
    return clayRoll([[0, 0.24, 0.13], [Math.sin(a) * 0.3, 0.015, 0.13 + Math.cos(a) * 0.3]], 0.012, 310 + i);
  });
  return group('lamp foot', mesh(mergeGeometries(legs), 'steel', 'lamp foot'));
}

function cameraHead(): Node {
  const body = mergeGeometries([
    clayBox(0.13, 0.13, 0.22, 0.025, 320, 0.003).translate(0, 0, 0.06),
    clayRoll([[0, 0.06, 0.14], [0, 0.115, 0.1], [0, 0.115, 0.0], [0, 0.06, -0.03]], 0.014, 321),
  ]);
  return group(
    'camera head',
    mesh(body, 'camera body', 'camera body'),
    mesh(cylinderGeometry({ radiusTop: 0.052, radiusBottom: 0.046, height: 0.13, radialSegments: 24 }).rotateX(-Math.PI / 2), 'gear', 'camera barrel', 0, 0, -0.11),
    mesh(sphereGeometry({ radius: 0.042, widthSegments: 20, heightSegments: 12 }).scale(1, 1, 0.35), 'lens', 'camera lens', 0, 0, -0.172),
  );
}

/** 높이 1인 세 다리 (세로로만 늘인다) */
const tripodLegs = (): Geometry =>
  mergeGeometries([0, 1, 2].map((i) => {
    const a = (i / 3) * Math.PI * 2;
    return clayRoll([[0, 1, 0], [Math.sin(a) * 0.27, 0.01, Math.cos(a) * 0.27]], 0.014, 330 + i);
  }));
