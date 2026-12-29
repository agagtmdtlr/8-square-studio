import { add, clamp, dot, length, scale, sub, type Vec3 } from '../../lib/math/math';
import { gelTint } from './color';
import { type Backdrop, backdropPoint, paperLine, ROOM, STILL } from './layout';
import { LAMPS, lampPosition, WHITE_TINT, type LampName, type LampSet, type LampSetting, type LightSetting, type ModeName } from './lighting';

/**
 * 직접 옮겨 보기 (docs/content/interviewStudio.md "직접 옮기기"): 프리셋 위에 얹는 손본 값. GPU와 DOM을 모른다.
 * 손본 등은 조명 모드마다 따로 기억하고, 배경은 하나다. 카메라의 손본 구도는 `Director`가 든다.
 */

/** 고를 수 있는 것: 등 넷, 배경, 지금 카메라 */
export type Piece = LampName | 'backdrop' | 'camera';

/** 등 하나의 손본 값. `color`는 젤 색(sRGB)이고 색 무드의 젤을 덮는다 */
export type LampEdit = Partial<LampSetting> & { readonly color?: Vec3 };

/** 손으로 바꿀 수 있는 범위 */
export const LAMP_LIMITS: Readonly<Record<keyof LampSetting, readonly [min: number, max: number]>> = {
  power: [0, 6], kelvin: [2000, 9000], angle: [-180, 180], height: [0.2, 3.4], distance: [0.3, 4], size: [0.1, 2], beam: [1, 12],
};
export const BACKDROP_LIMITS = { x: [-0.8, 0.9], z: [-0.8, 0.9], turn: [-20, 20] } as const;

/** 등이 설 수 있는 바닥 (벽 안쪽) */
const FLOOR = { minX: ROOM.side + 0.25, maxX: ROOM.right - 0.25, minZ: ROOM.back + 0.25, maxZ: ROOM.front - 0.25 } as const;

const wrap = (degrees: number): number => ((((degrees + 180) % 360) + 360) % 360) - 180;

/** 바닥 자리 → 인물 둘레의 각도와 거리 */
export function lampSpot(x: number, z: number, eye: Vec3): Pick<LampSetting, 'angle' | 'distance'> {
  const [dx, dz] = [clamp(x, FLOOR.minX, FLOOR.maxX) - eye[0], clamp(z, FLOOR.minZ, FLOOR.maxZ) - eye[2]];
  return { angle: (Math.atan2(dx, dz) * 180) / Math.PI, distance: clamp(Math.hypot(dx, dz), ...LAMP_LIMITS.distance) };
}

export class Bench {
  private readonly lamps = new Map<ModeName, Partial<Record<LampName, LampEdit>>>();
  private stand: Backdrop = STILL;
  /** 손으로 고른 배경 색 (sRGB). 없으면 고른 종이 색 */
  paper: Vec3 | null = null;

  get backdrop(): Backdrop {
    return this.stand;
  }

  get backdropEdited(): boolean {
    return this.stand !== STILL || this.paper !== null;
  }

  lampsEdited(mode: ModeName): boolean {
    return this.lamps.has(mode);
  }

  /** 이 모드의 등에 손본 값. 바꿀 때마다 새 것이다 */
  lampEdits(mode: ModeName): unknown {
    return this.lamps.get(mode);
  }

  editLamp(mode: ModeName, name: LampName, edit: LampEdit): void {
    const before = this.lamps.get(mode) ?? {};
    const next: Record<string, unknown> = { ...before[name] };
    for (const [key, value] of Object.entries(edit)) {
      const limit = LAMP_LIMITS[key as keyof LampSetting];
      next[key] = limit ? clamp(key === 'angle' ? wrap(value as number) : (value as number), limit[0], limit[1]) : value;
    }
    this.lamps.set(mode, { ...before, [name]: next as LampEdit });
  }

  editBackdrop(edit: Partial<Backdrop>): void {
    const next = { ...this.stand, ...edit };
    const { x, z, turn } = BACKDROP_LIMITS;
    this.stand = { x: clamp(next.x, x[0], x[1]), z: clamp(next.z, z[0], z[1]), turn: clamp(next.turn, turn[0], turn[1]) };
  }

  /** 새 색 무드나 젤을 고르면 손으로 고른 등 색은 비킨다 */
  clearColors(mode: ModeName): void {
    const edits = this.lamps.get(mode);
    if (!edits) return;
    const kept = Object.entries(edits).map(([name, { color: _, ...edit }]) => [name, edit] as const).filter(([, edit]) => Object.keys(edit).length > 0);
    if (kept.length > 0) this.lamps.set(mode, Object.fromEntries(kept));
    else this.lamps.delete(mode);
  }

  /** 손으로 고른 등 색 (sRGB) */
  lampColor(mode: ModeName, name: LampName): Vec3 | null {
    return this.lamps.get(mode)?.[name]?.color ?? null;
  }

  /** 프리셋으로: 이 모드의 등과 배경 */
  reset(mode: ModeName): void {
    this.lamps.delete(mode);
    this.stand = STILL;
    this.paper = null;
  }

  /** 프리셋 조명에 손본 값을 얹는다. 손대지 않은 값은 프리셋과 색 무드를 그대로 따른다 */
  dress(mode: ModeName, setting: LightSetting): LightSetting {
    const edits = this.lamps.get(mode);
    if (!edits) return setting;
    const tint = { ...(setting.tint ?? WHITE_TINT) };
    const lamps = Object.fromEntries(
      LAMPS.map((name) => {
        const { color, ...edit } = edits[name] ?? {};
        if (color) tint[name] = gelTint(color);
        return [name, { ...setting.lamps[name], ...edit }];
      }),
    ) as unknown as LampSet;
    return { ...setting, lamps, tint };
  }
}

/** 평면도에서 잡을 수 있는 거리 (m) */
const REACH = { lamp: 0.36, camera: 0.36, paper: 0.3 } as const;

/** 평면도에서 (x, z)를 누르면 무엇을 잡나. 등과 카메라가 겹치면 가까운 것, 둘 다 아니면 배경 종이 */
export function pieceAt(x: number, z: number, setting: LightSetting, eye: Vec3, camera: Vec3 | null, backdrop: Backdrop): Piece | null {
  let best: Piece | null = null;
  let near = Infinity;
  const offer = (piece: Piece, at: Vec3, reach: number) => {
    const d = Math.hypot(at[0] - x, at[2] - z);
    if (d < reach && d < near) [best, near] = [piece, d];
  };
  for (const name of LAMPS) offer(name, lampPosition(setting.lamps[name], eye), REACH.lamp);
  if (camera) offer('camera', camera, REACH.camera);
  if (best) return best;
  for (let i = 0; i <= 60; i++) {
    const [px, pz] = paperLine(i / 60);
    offer('backdrop', backdropPoint([px, 0, pz], backdrop), REACH.paper);
  }
  return best;
}

/** 화면에서 보이는 등의 머리 가운데 (시선이 닿는 가장 가까운 것). 끈 등은 보이지 않으니 잡지 않는다 */
export function lampOnRay(origin: Vec3, ray: Vec3, setting: LightSetting, eye: Vec3): LampName | null {
  let best: LampName | null = null;
  let near = Infinity;
  for (const name of LAMPS) {
    const lamp = setting.lamps[name];
    if (lamp.power <= 0.02) continue;
    const to = sub(lampPosition(lamp, eye), origin);
    const along = dot(to, ray);
    const miss = length(sub(to, scale(ray, along)));
    if (along > 0 && along < near && miss < Math.max(0.16, lamp.size * 0.55)) [best, near] = [name, along];
  }
  return best;
}

/** 시선이 높이 `y`인 수평면과 만나는 자리. 거의 나란하거나 너무 멀면 `null` */
export function onLevel(origin: Vec3, ray: Vec3, y: number): Vec3 | null {
  const t = (y - origin[1]) / ray[1];
  return Math.abs(ray[1]) > 0.04 && t > 0 && t < 14 ? add(origin, scale(ray, t)) : null;
}
