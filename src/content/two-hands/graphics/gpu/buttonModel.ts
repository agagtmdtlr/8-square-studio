import { cylinderGeometry, latheGeometry, mergeGeometries, roundedBoxGeometry } from '../../../../lib/geometry';
import { Material, Mesh, Node } from '../../../../lib/scene';
import { pbrCoatMaterial } from '../../../../lib/shading/wgsl';
import { CAP, PANEL_AT, PANEL_TILT } from '../../button';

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
const THICK = 0.05;

/** 바닥에 선 기둥 위의 기운 상판과 빨간 머리 */
export class ButtonModel {
  readonly root = new Node('red button');
  readonly cap = new Material(BUTTON_MATERIAL.name, { roughness: 0.3, grain: 0.00003, grainScale: 500 }, 'button cap');
  readonly body = new Material(BUTTON_MATERIAL.name, { roughness: 0.55 }, 'button body');
  private readonly metal = new Material(BUTTON_MATERIAL.name, { baseColor: [0.56, 0.56, 0.57], metallic: 1, roughness: 0.36, grain: 0.00002, grainScale: 1600 }, 'button metal');
  private readonly head: Mesh;

  constructor() {
    const panel = new Node('button panel').setPosition(...PANEL_AT).setRotation(PANEL_TILT, 0, 0);
    const housing = roundedBoxGeometry({ width: HALF * 2, height: THICK, depth: HALF * 2, segments: 6, radius: 0.012 }).translate(0, -THICK / 2, 0);
    // 머리를 두른 쇠테
    const bezel = latheGeometry({ segments: 72, points: [[0.0495, -0.002], [0.0495, 0.0015], [0.0485, 0.005], [0.0455, 0.0078], [0.0405, 0.0088], [0.0383, 0.0083], [0.0375, 0.007], [0.0375, -0.004]] });
    const screws = [-1, 1].flatMap((x) => [-1, 1].map((z) =>
      latheGeometry({ segments: 24, points: [[0.0046, -0.001], [0.0046, 0.0008], [0.0038, 0.0017], [0.0022, 0.0021], [0.002, 0.0009], [0, 0.0009]] }).translate(x * (HALF - 0.016), 0, z * (HALF - 0.016))));
    this.head = this.mesh(latheGeometry({ segments: 96, points: capProfile() }), this.cap, 'button cap');
    panel.add(this.mesh(housing, this.body, 'button housing'), this.mesh(mergeGeometries([bezel, ...screws]), this.metal, 'button bezel'), this.head);

    const top = PANEL_AT[1] - 0.03;
    const post = cylinderGeometry({ radiusTop: 0.021, radiusBottom: 0.021, height: top, radialSegments: 48 }).translate(0, top / 2, 0);
    const foot = latheGeometry({ segments: 72, points: [[0.15, 0], [0.15, 0.008], [0.146, 0.012], [0.05, 0.018], [0.03, 0.024], [0.021, 0.04]] });
    const stand = this.mesh(mergeGeometries([post, foot]), this.body, 'button stand').setPosition(PANEL_AT[0], 0, PANEL_AT[2] - 0.012);
    this.root.add(panel, stand);
  }

  /** 머리를 `depth`(미터)만큼 누르고 불을 켠다 */
  sync(depth: number, glow: number, color: readonly number[], light: number): void {
    this.head.setPosition(0, -depth, 0);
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
