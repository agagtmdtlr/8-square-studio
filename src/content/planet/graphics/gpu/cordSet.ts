import { Geometry } from '../../../../lib/geometry';
import type { Vec3 } from '../../../../lib/math/math';
import { Material, Mesh, Node } from '../../../../lib/scene';
import { pbrCoatMaterial } from '../../../../lib/shading/wgsl';
import { buildCord, type CordRules, type CordShape } from '../../cord';
import type { TUNED } from '../../tuning';

/**
 * 꼰 실의 재질 (docs/content/planet/cord.md "질감"): 공용 PBR에 섬유 결 막을 단다. `uv`는 (가닥 둘레 각, 가닥 굵기를 1로 잰 길이)다.
 * 가닥은 가는 실 여러 올을 실과 반대로 꼰 것이라, 결이 가닥을 비스듬히 감는다.
 */
export const CORD_MATERIAL = pbrCoatMaterial({
  name: 'planet.cord',
  params: [
    /** 섬유 결의 깊이 배율 */
    { name: 'fiber', type: 'f32', default: 1 },
    /** 가닥 반지름 (월드) */
    { name: 'ply', type: 'f32', default: 0.025 },
  ],
  coat: /* wgsl */ `#import noise, surface
fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  // 결을 가로지르는 자리와 결을 따라가는 자리
  let q = input.uv.x + input.uv.y * 0.55;
  let along = input.uv.y - input.uv.x * 0.55;
  // 올이 고르지 않게 조금 헤맨다
  let wander = (valueNoise2(vec2f(q * 1.3, along * 0.45)) - 0.5) * 0.9;
  // 한두 픽셀보다 잔 결은 지운다
  let footprint = max(length(dpdx(input.uv)), length(dpdy(input.uv)));
  let yarn = 1.0 - abs(sin((q + wander * 0.35) * 3.5));
  let coarse = valueNoise2(vec2f((q + wander) * 9.0, along * 0.9));
  let fine = mix(0.5, valueNoise2(vec2f((q + wander * 0.5) * 26.0, along * 1.7 + 40.0)), 1.0 - smoothstep(0.02, 0.06, footprint));
  let height = (1.0 - yarn * yarn) * 0.45 + coarse * 0.3 + fine * 0.35;
  // 결 사이는 어둡고 붉게, 도드라진 섬유는 볕에 바래 밝다
  let deep = surface.base * vec3f(0.5, 0.42, 0.36);
  let pale = surface.base * vec3f(1.3, 1.32, 1.36);
  let base = mix(deep, pale, smoothstep(0.2, 0.95, height)) * (0.86 + 0.28 * valueNoise2(vec2f(along * 0.35, q * 2.0)));
  let n = surfaceBump(surface.normal, world, height, material.ply * 0.34 * material.fiber);
  return CoatSurface(mix(surface.base, base, min(material.fiber, 1.0)), surface.roughness, surface.metallic, n);
}`,
});

function geometry(shape: CordShape, label: string): Geometry {
  return new Geometry(label)
    .setAttribute('position', shape.position, 3)
    .setAttribute('normal', shape.normal, 3)
    .setAttribute('uv', shape.uv, 2)
    .setAttribute('color', shape.color, 3)
    .setIndex(shape.index);
}

/** 매단 꼰 실과 보풀 (행성의 실, 달의 실) */
export class CordSet {
  readonly node = new Node('planet-cord');
  private readonly twist = new Material(CORD_MATERIAL.name, { roughness: 0.95 }, 'planet cord');
  private readonly fuzz = new Material(CORD_MATERIAL.name, { roughness: 1, fiber: 0 }, 'planet cord fuzz');

  /** 굵기·보풀·땅이 바뀌었다: 새로 짓는다 */
  rebuild(look: CordRules, groundAt: (direction: Vec3) => number): void {
    for (const child of [...this.node.children]) this.node.remove(child);
    const shape = buildCord(look, groundAt);
    const twist = new Mesh(geometry(shape.twist, 'planet cord'), this.twist, 'planet-cord-twist');
    const fuzz = new Mesh(geometry(shape.fuzz, 'planet cord fuzz'), this.fuzz, 'planet-cord-fuzz');
    twist.castShadow = twist.receiveShadow = fuzz.receiveShadow = true;
    this.node.add(twist, fuzz);
  }

  /** 튜닝 값을 재질에 쓴다 */
  sync(look: (typeof TUNED)['cord']): void {
    this.node.visible = look.enabled;
    this.twist.set('baseColor', look.color).set('fiber', look.fiber).set('ply', look.thickness * 0.5);
    this.fuzz.set('baseColor', look.color.map((c) => Math.min(1, c * 1.25)) as unknown as Vec3);
  }
}
