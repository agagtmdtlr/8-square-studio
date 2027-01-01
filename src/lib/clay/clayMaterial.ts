import { linearHex } from '../math';
import type { RenderContext } from '../render';
import { Material } from '../scene';
import { SURFACE_KINDS } from '../shading/surfaceKinds';
import { pbrCoatMaterial } from '../shading/wgsl';

/** 엄지 자국의 높이 (WGSL). 두 점토 재질이 함께 쓴다 */
const THUMB_PRINTS = /* wgsl */ `const PRINT_CELL = 0.21;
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
}`;

/**
 * 손자국이 남은 점토 `clay` (docs/lib/clay.md "재질"): 공용 PBR에 막을 단다.
 * 물체 자체 좌표를 칸으로 나눠 칸마다 엄지 자국을 하나쯤 찍는다: 살짝 눌린 타원과 그 안의 지문 결. 색은 두고 요철만 바꾼다.
 */
export const CLAY_MATERIAL = pbrCoatMaterial({
  name: 'clay',
  params: [
    /** 자국 깊이 배율 */
    { name: 'prints', type: 'f32', default: 1 },
  ],
  coat: /* wgsl */ `#import hash, noise, surface
${THUMB_PRINTS}

fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  let print = thumbPrint(surfacePlane(input.localPosition, normalize(input.localNormal)), 2.0, max(length(dpdx(world)), length(dpdy(world))));
  let n = surfaceBump(surface.normal, world, print.x * 0.8 + print.y * 0.13, 0.0042 * material.prints);
  return CoatSurface(surface.base, surface.roughness, surface.metallic, n);
}`,
});

/**
 * 손으로 주물러 빚은 둥근 덩이 `kneaded-clay` (작은 행성의 구름): 엄지 자국에 주무른 굴곡과 옅은 손때를 더한다.
 * 노이즈를 여러 번 읽으므로, `clay`로 화면을 채우는 점토 촬영장이 쓰지 않는 계산을 물지 않게 따로 둔다.
 * 객체 행렬을 읽으므로 인스턴스로 그리는 물체에는 쓰지 않는다.
 */
export const KNEADED_CLAY_MATERIAL = pbrCoatMaterial({
  name: 'kneaded-clay',
  params: [
    /** 자국 깊이 배율 */
    { name: 'prints', type: 'f32', default: 1 },
    /** 물체 좌표 1이 월드에서 차지하는 길이 */
    { name: 'unit', type: 'f32', default: 1 },
    /** 주무른 굴곡과 손때의 세기 */
    { name: 'kneaded', type: 'f32', default: 1 },
  ],
  coat: /* wgsl */ `#import hash, noise, surface
${THUMB_PRINTS}

/// 주무른 결의 높이(0~1): 손바닥으로 눌러 생긴 굵은 굴곡과 손가락 굵기의 잔 굴곡
fn kneadHeight(p: vec3f) -> f32 {
  return valueNoise3(p * 7.0) * 0.68 + valueNoise3(p * 15.0 + vec3f(3.7, 1.9, 8.3)) * 0.32;
}

fn printHeight(print: vec2f) -> f32 {
  return print.x * 0.8 + print.y * 0.13;
}

/// 손으로 주물러 빚은 둥근 덩이. 화면 미분은 깊은 골에서 부호가 뒤집혀 점이 튀므로, 높이의 기울기를 물체 좌표에서 직접 잰다
fn kneadedClay(surface: CoatSurface, p: vec3f, normal: vec3f, footprint: f32) -> CoatSurface {
  let knead = kneadHeight(p);
  let step = 0.012;
  var slope = vec3f(
    kneadHeight(p + vec3f(step, 0.0, 0.0)) - knead,
    kneadHeight(p + vec3f(0.0, step, 0.0)) - knead,
    kneadHeight(p + vec3f(0.0, 0.0, step)) - knead,
  ) / step * (0.03 * material.kneaded);

  // 자국을 찍는 평면(surfacePlane)이 바뀌는 경계에서는 자국을 지운다
  let a = abs(normal);
  let top = max(a.x, max(a.y, a.z));
  let second = a.x + a.y + a.z - top - min(a.x, min(a.y, a.z));
  let mask = smoothstep(0.02, 0.16, top - second);
  let q = surfacePlane(p, normal);
  let fine = 0.0015;
  let print = thumbPrint(q, 2.0, footprint);
  let across = vec2f(
    printHeight(thumbPrint(q + vec2f(fine, 0.0), 2.0, footprint)) - printHeight(print),
    printHeight(thumbPrint(q + vec2f(0.0, fine), 2.0, footprint)) - printHeight(print),
  ) / fine * (0.0042 * material.prints * mask);
  slope += select(select(vec3f(across, 0.0), vec3f(0.0, across.y, across.x), a.x >= a.z), vec3f(across.x, 0.0, across.y), a.y >= a.x && a.y >= a.z);

  slope -= normal * dot(slope, normal);
  slope *= min(1.0, 0.7 / max(length(slope), 1e-4));
  let turned = normalize(object.world[0].xyz) * slope.x + normalize(object.world[1].xyz) * slope.y + normalize(object.world[2].xyz) * slope.z;
  // 눌린 자국과 골에는 손때가 옅게 낀다
  let tone = 1.0 + ((knead - 0.5) * 0.08 + print.x * mask * 0.03) * material.kneaded;
  return CoatSurface(surface.base * tone, surface.roughness, surface.metallic, normalize(surface.normal - turned));
}

fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  // localPosition에는 물체 크기가 곱해져 있다: unit으로 나눠 자국이 물체에 견준 크기를 지키게 한다
  let footprint = max(length(dpdx(world)), length(dpdy(world))) / material.unit;
  return kneadedClay(surface, input.localPosition / material.unit, normalize(input.localNormal), footprint);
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
