import { SURFACE_KINDS } from '../../lib/shading/surfaceKinds';

/**
 * 세트 파일(리소스 `clay-set/set`)과 씬의 약속 (docs/content/claySet.md "세트 파일"): 파일에는 모양과 이 이름만 있고, 색과 거칠기는 여기서 입힌다.
 * 색을 바꾸는 데는 파일을 다시 굽지 않아도 된다. 이름을 바꾸면 다시 구워야 한다.
 */

/** 세트 1 = 청년의 1미터. 앉은 인형 키가 실제로 18cm쯤이라 책상·등의 결은 이만큼 작게 읽는다 */
const DESK_METERS = 0.13;

/** 점토(손자국 재질) 또는 공용 PBR의 값. 색은 sRGB 16진 */
export type SetLook =
  | { readonly clay: number }
  | { readonly color: number; readonly roughness?: number; readonly metallic?: number; readonly surface?: number; readonly metersPerUnit?: number };

const look = <const T extends Record<string, SetLook>>(table: T): Readonly<Record<keyof T, SetLook>> => table;

export const SET_MATERIALS = look({
  base: { clay: 0x8d7b6a }, wall: { clay: 0x4f8f8a }, dots: { clay: 0xe9d3a4 }, skirting: { clay: 0xf0dfc0 },
  'plank 1': { clay: 0xc98a4b }, 'plank 2': { clay: 0xbb7a3f }, 'plank 3': { clay: 0xd49a5a }, 'plank 4': { clay: 0xb06f3a },
  frame: { clay: 0xf3e3c6 }, dusk: { clay: 0xf2a65a }, sun: { clay: 0xf7dc7a }, hill: { clay: 0x6d5a86 }, hillNear: { clay: 0x4b4068 },
  sea: { clay: 0xbfe0dc }, rugA: { clay: 0xc9533c }, rugB: { clay: 0xf0d9ae },
  table: { clay: 0x8c4f34 }, plate: { clay: 0xf1e9da }, dough: { clay: 0xd9a05b }, icing: { clay: 0xea8fa3 },
  'sprinkle 1': { clay: 0xf7dc7a }, 'sprinkle 2': { clay: 0x6fb7c8 }, 'sprinkle 3': { clay: 0xffffff }, 'sprinkle 4': { clay: 0x8fbf5a },
  'book 1': { clay: 0x3f6c8f }, 'book 2': { clay: 0xd9a441 }, 'book 3': { clay: 0x9a4152 },
  pot: { clay: 0xc4643f }, soil: { clay: 0x4a3226 }, leaf: { clay: 0x5d9450 }, leafDeep: { clay: 0x3f7748 },
  cat: { clay: 0xe08a3c }, cream: { clay: 0xf6e6cc }, dark: { clay: 0x2b1d1a },
  desk: { color: 0x7a4c30, surface: SURFACE_KINDS.wood, metersPerUnit: DESK_METERS },
  pine: { color: 0xc79a63, surface: SURFACE_KINDS.wood, metersPerUnit: DESK_METERS },
  steel: { color: 0xb9b4ab, roughness: 0.34, metallic: 1 },
  enamel: { color: 0xb8321f, roughness: 0.32 },
  'enamel inside': { color: 0xf2ead8, roughness: 0.5 },
  // 전구와 갓 입에 번지는 빛, 촬영 중 불: 씬이 `emissive`를 바꾼다
  bulb: { color: 0x000000, roughness: 1 },
  'lamp lip': { color: 0xf2ead8, roughness: 0.5 },
  tally: { color: 0x5a1512, roughness: 0.4 },
  'camera body': { color: 0x24262b, roughness: 0.55 },
  lens: { color: 0x0b1220, roughness: 0.08 },
});
export type SetMaterialName = keyof typeof SET_MATERIALS;

/** 씬이 움직이는 작업등 노드의 이름 */
export const LAMP_NODES = { lower: 'lower arm', upper: 'upper arm', elbow: 'elbow', head: 'lamp head' } as const;

/** 그림자를 드리우지 않는 것: 빛이 갓 안에서 나와 갓과 팔이 제 빛을 막는다. 책상은 받기만 한다 */
export const SHADOWLESS: ReadonlySet<string> = new Set(['desk top', 'joint', 'arm', 'shade', 'shade inside', 'shade lip', 'bulb', 'tally']);
