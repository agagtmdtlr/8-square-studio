import { cylinderGeometry, latheGeometry, mergeGeometries, roundedBoxGeometry } from '../../../../lib/geometry';
import { Material, Mesh, Node } from '../../../../lib/scene';
import { pbrCoatMaterial } from '../../../../lib/shading/wgsl';
import { BUTTON_X, CAP, PANEL_AT, PANEL_TILT } from '../../button';
import { DIAL } from '../../dial';
import { LEVER } from '../../lever';
import { PULL, pullLean } from '../../pull';
import { discGeometry, knobGeometry, marksGeometry, pointerGeometry } from './dialModel';
import { armsGeometry, framesGeometry, gripGeometry, headsGeometry, slotsGeometry } from './pullModel';

/** 버튼 받침과 머리 `hands.button`: 공용 PBR에 도장의 오돌토돌한 결과 얼룩을 물체 좌표로 입힌다 */
export const BUTTON_MATERIAL = pbrCoatMaterial({
  name: 'hands.button',
  params: [
    /** 결의 깊이 (미터)와 1미터에 든 결의 수 */
    { name: 'grain', type: 'f32', default: 0.00012 },
    { name: 'grainScale', type: 'f32', default: 900 },
  ],
  coat: /* wgsl */ `#import noise
fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  let p = input.localPosition;
  let fine = valueNoise3(p * material.grainScale);
  // 멀어져 결이 픽셀보다 촘촘해지면 편다
  let near = saturate(1.5 - length(fwidth(p)) * material.grainScale);
  let blotch = fbm3(p * 38.0);
  let base = surface.base * mix(0.93, 1.05, blotch);
  let rough = clamp(surface.roughness + (blotch - 0.5) * 0.16, 0.05, 1.0);
  return CoatSurface(base, rough, surface.metallic, surfaceBump(surface.normal, world, fine, material.grain * near));
}`,
});

const HALF = 0.078;
/** 상판의 왼쪽 끝과 오른쪽 끝 */
const LEFT = -0.36;
const RIGHT = 0.345;
const MIDDLE = (LEFT + RIGHT) / 2;
const THICK = 0.05;

/** 바닥에 선 기둥 위의 기운 상판, 당기는 레버, 빨간 머리, 레버, 다이얼 */
export class ButtonModel {
  readonly root = new Node('control panel');
  readonly cap = new Material(BUTTON_MATERIAL.name, { roughness: 0.3, grain: 0.00003, grainScale: 500 }, 'button cap');
  readonly body = new Material(BUTTON_MATERIAL.name, { roughness: 0.55 }, 'button body');
  private readonly metal = new Material(BUTTON_MATERIAL.name, { baseColor: [0.56, 0.56, 0.57], metallic: 1, roughness: 0.36, grain: 0.00002, grainScale: 1600 }, 'button metal');
  readonly grip = new Material(BUTTON_MATERIAL.name, { roughness: 0.62, grain: 0.00018, grainScale: 700 }, 'lever grip');
  private readonly dark = new Material(BUTTON_MATERIAL.name, { baseColor: [0.006, 0.006, 0.007], roughness: 0.9 }, 'lever slot');
  readonly knob = new Material(BUTTON_MATERIAL.name, { roughness: 0.48, grain: 0.00006, grainScale: 900 }, 'dial knob');
  private readonly paint = new Material(BUTTON_MATERIAL.name, { baseColor: [0.82, 0.81, 0.78], roughness: 0.6 }, 'dial pointer');
  readonly handle = new Material(BUTTON_MATERIAL.name, { roughness: 0.5, grain: 0.0001, grainScale: 700 }, 'pull grip');
  private readonly head: Mesh;
  private readonly pull = new Node('pull lever').setPosition(PULL.x, -PULL.sunk, 0);
  private readonly dial = new Node('dial').setPosition(DIAL.x, 0, 0);
  private readonly lever = new Node('lever').setPosition(LEVER.x, -LEVER.sunk, 0);

  constructor() {
    const panel = new Node('button panel').setPosition(...PANEL_AT).setRotation(PANEL_TILT, 0, 0);
    const housing = roundedBoxGeometry({ width: RIGHT - LEFT, height: THICK, depth: HALF * 2, segments: 6, radius: 0.012 }).translate(MIDDLE, -THICK / 2, 0);
    // 머리를 두른 쇠테
    const bezel = latheGeometry({ segments: 72, points: [[0.0495, -0.002], [0.0495, 0.0015], [0.0485, 0.005], [0.0455, 0.0078], [0.0405, 0.0088], [0.0383, 0.0083], [0.0375, 0.007], [0.0375, -0.004]] }).translate(BUTTON_X, 0, 0);
    const screws = [LEFT + 0.016, RIGHT - 0.016].flatMap((x) => [-1, 1].map((z) =>
      latheGeometry({ segments: 24, points: [[0.0046, -0.001], [0.0046, 0.0008], [0.0038, 0.0017], [0.0022, 0.0021], [0.002, 0.0009], [0, 0.0009]] }).translate(x, 0, z * (HALF - 0.016))));
    this.head = this.mesh(latheGeometry({ segments: 96, points: capProfile() }), this.cap, 'button cap').setPosition(BUTTON_X, 0, 0);
    panel.add(this.mesh(housing, this.body, 'button housing'), this.mesh(mergeGeometries([bezel, ...screws]), this.metal, 'button bezel'), this.head);

    // 레버: 쇠 틀 속 어두운 홈, 쇠 막대, 가로 손잡이
    const frame = roundedBoxGeometry({ width: 0.05, height: 0.008, depth: 0.092, segments: 5, radius: 0.0035 }).translate(LEVER.x, 0.001, 0);
    const slot = roundedBoxGeometry({ width: 0.02, height: 0.002, depth: 0.066, segments: 3, radius: 0.0009 }).translate(LEVER.x, 0.0046, 0);
    const { length, gripRadius: r, gripLength } = LEVER;
    const rod = cylinderGeometry({ radiusTop: 0.0062, radiusBottom: 0.0074, height: length, radialSegments: 40 }).translate(0, length / 2, 0);
    const collar = latheGeometry({ segments: 48, points: [[0.0066, length - 0.034], [0.0098, length - 0.032], [0.0105, length - 0.029], [0.0105, length - 0.01]] });
    const end = gripLength / 2;
    const bar = latheGeometry({ segments: 64, points: [[0, -end], [r * 0.55, -end], [r * 0.85, -end + 0.0015], [r, -end + 0.005], [r, end - 0.005], [r * 0.85, end - 0.0015], [r * 0.55, end], [0, end]] })
      .rotateZ(Math.PI / 2).translate(0, length, 0);
    this.lever.add(this.mesh(mergeGeometries([rod, collar]), this.metal, 'lever rod'), this.mesh(bar, this.grip, 'lever grip'));
    panel.add(this.mesh(frame, this.metal, 'lever frame'), this.mesh(slot, this.dark, 'lever slot'), this.lever);

    this.dial.add(this.mesh(knobGeometry(), this.knob, 'dial knob'), this.mesh(discGeometry(), this.metal, 'dial disc'), this.mesh(pointerGeometry(), this.paint, 'dial pointer'));
    panel.add(this.mesh(marksGeometry().translate(DIAL.x, 0, 0), this.dark, 'dial marks'), this.dial);

    this.pull.add(this.mesh(armsGeometry(), this.metal, 'pull arms'), this.mesh(headsGeometry(), this.metal, 'pull heads'), this.mesh(gripGeometry(), this.handle, 'pull grip'));
    panel.add(this.mesh(framesGeometry().translate(PULL.x, 0, 0), this.metal, 'pull frames'), this.mesh(slotsGeometry().translate(PULL.x, 0, 0), this.dark, 'pull slots'), this.pull);

    const top = PANEL_AT[1] - 0.03;
    const post = cylinderGeometry({ radiusTop: 0.021, radiusBottom: 0.021, height: top, radialSegments: 48 }).translate(0, top / 2, 0);
    const foot = latheGeometry({ segments: 72, points: [[0.15, 0], [0.15, 0.008], [0.146, 0.012], [0.05, 0.018], [0.03, 0.024], [0.021, 0.04]] });
    const stand = this.mesh(mergeGeometries([post, foot]), this.body, 'button stand').setPosition(PANEL_AT[0] + MIDDLE, 0, PANEL_AT[2] - 0.012);
    this.root.add(panel, stand);
  }

  /** 머리를 `depth`(미터)만큼 누르고 불을 켜고, 레버를 `lever`(-1 당김 ~ 1 밂)로 기울이고, 다이얼을 `dial`(라디안, +가 시계 방향)로 돌리고, 당기는 레버를 `pull`(0 쉼 ~ 1 당김)로 눕힌다 */
  sync(lever: number, dial: number, pull: number, depth: number, glow: number, color: readonly number[], light: number): void {
    this.lever.setRotation(-lever * LEVER.swing, 0, 0);
    this.dial.setRotation(0, -dial, 0);
    this.pull.setRotation(pullLean(pull), 0, 0);
    this.head.setPosition(BUTTON_X, -depth, 0);
    this.cap.set('baseColor', color).set('emissive', [color[0] * light * glow, color[1] * light * glow, color[2] * light * glow]);
  }

  private mesh(geometry: ConstructorParameters<typeof Mesh>[0], material: Material, name: string): Mesh {
    const mesh = new Mesh(geometry, material, name);
    mesh.castShadow = mesh.receiveShadow = true;
    return mesh;
  }
}

/** 머리의 옆모습: 곧은 옆, 둥근 모서리, 살짝 부푼 윗면 */
function capProfile(): [number, number][] {
  const { radius, height } = CAP;
  const round = 0.007;
  const dome = 0.0035;
  const points: [number, number][] = [[radius, -0.012], [radius, height - dome - round]];
  for (let i = 1; i <= 10; i++) {
    const a = (i / 10) * (Math.PI / 2) * 0.93;
    points.push([radius - round + Math.cos(a) * round, height - dome - round + Math.sin(a) * round]);
  }
  const [edge, from] = points[points.length - 1];
  for (let i = 1; i <= 12; i++) {
    const r = edge * (1 - i / 12);
    points.push([r, from + (height - from) * (1 - (r / edge) ** 2)]);
  }
  return points;
}
