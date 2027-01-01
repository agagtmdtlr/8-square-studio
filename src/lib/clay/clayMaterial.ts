import { linearHex } from '../math';
import type { RenderContext } from '../render';
import { Material } from '../scene';
import { SURFACE_KINDS } from '../shading/surfaceKinds';
import { pbrCoatMaterial } from '../shading/wgsl';

/**
 * 손자국이 남은 점토 `clay` (docs/lib/clay.md "재질"): 공용 PBR에 막을 단다.
 * 물체 자체 좌표를 칸으로 나눠 칸마다 엄지 자국을 하나쯤 찍는다: 살짝 눌린 타원과 그 안의 지문 결. 색은 두고 요철만 바꾼다.
 */
export const CLAY_MATERIAL = pbrCoatMaterial({
  name: 'clay',
  params: [
    /** 자국 깊이 배율 */
    { name: 'prints', type: 'f32', default: 1 },
    /** 1이면 무늬를 비추는 축이 바뀌는 자리에서 자국을 지운다 (둥근 큰 모양에서 이음매가 점선으로 보이지 않게) */
    { name: 'seamless', type: 'f32', default: 0 },
  ],
  coat: /* wgsl */ `#import hash, noise, surface
const PRINT_CELL = 0.21;
const PRINT_SIZE = vec2f(0.052, 0.074);
const RIDGE_GAP = 0.0088;

/// 자국 높이: x 눌린 깊이(0~-1), y 지문 결(-1~1, 자국 밖은 0)
fn thumbPrint(p: vec2f, salt: f32, footprint: f32) -> vec2f {
  let cell = floor(p / PRINT_CELL);
  let r = vec4f(hash3(vec3f(cell, salt)), hash3(vec3f(cell, salt + 1.7)), hash3(vec3f(cell, salt + 3.1)), hash3(vec3f(cell, salt + 5.3)));
  if (r.x > 0.3) {
    return vec2f(0.0);
  }
  let center = (cell + 0.5 + (r.yz - 0.5) * 0.28) * PRINT_CELL;
  let turn = r.w * 6.2832;
  let d = p - center;
  let q = vec2f(d.x * cos(turn) + d.y * sin(turn), d.y * cos(turn) - d.x * sin(turn));
  let inside = 1.0 - smoothstep(0.45, 1.0, length(q / PRINT_SIZE));
  // 지문: 아래로 치우친 소용돌이를 노이즈로 조금 비튼다
  let swirl = length((q + vec2f(0.0, 0.016)) * vec2f(1.25, 0.85)) + (valueNoise2(q * 46.0 + r.yz * 9.0) - 0.5) * 0.009;
  // 결이 두세 픽셀보다 잘아지는 거리에서는 자글거리지 않게 지운다
  let fine = 1.0 - smoothstep(0.2, 0.36, footprint / RIDGE_GAP);
  return vec2f(-inside, sin(swirl / RIDGE_GAP * 6.2832) * smoothstep(0.1, 0.6, inside) * fine);
}

fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  let facing = abs(normalize(input.localNormal));
  let most = max(facing.x, max(facing.y, facing.z));
  let second = facing.x + facing.y + facing.z - most - min(facing.x, min(facing.y, facing.z));
  let keep = mix(1.0, smoothstep(0.03, 0.2, most - second), material.seamless);
  let print = keep * thumbPrint(surfacePlane(input.localPosition, normalize(input.localNormal)), 2.0, max(length(dpdx(world)), length(dpdy(world))));
  let n = surfaceBump(surface.normal, world, print.x * 0.8 + print.y * 0.13, 0.0042 * material.prints);
  return CoatSurface(surface.base, surface.roughness, surface.metallic, n);
}`,
});

/** 점토 색마다 재질 하나 (콘텐츠가 하나 만들어 나눠 쓴다). 만들 때 재질 타입을 등록한다: 공용 셰이더(`installShading`)를 먼저 넣어 둔다 */
export class ClayMaterials {
  private readonly byColor = new Map<number, Material>();

  constructor(render: RenderContext) {
    render.materials.register(CLAY_MATERIAL);
  }

  /** 점토 한 색 (sRGB 16진) */
  get(hex: number): Material {
    let material = this.byColor.get(hex);
    if (!material) {
      material = new Material(CLAY_MATERIAL.name, { baseColor: linearHex(hex), surface: SURFACE_KINDS.clay, metersPerUnit: 0.9 }, `clay ${hex}`).define('SURFACE', true);
      this.byColor.set(hex, material);
    }
    return material;
  }

  /** 모든 색의 손자국 깊이 (1이 보통) */
  setPrints(depth: number): void {
    for (const material of this.byColor.values()) material.set('prints', depth);
  }
}
