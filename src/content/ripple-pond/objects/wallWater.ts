import { landing, spoutFrom, type Spout } from './eaves';
import { noise, pick } from './heap';
import { BEDS, WALL } from './layout';
import { WALL_SIDES, wallGrid, type WallGrid } from './masonry';
import { soilHeight } from './soil';

/**
 * 담을 타고 흐르는 물의 길 (docs/content/ripplePond.md "담의 물"). 갓돌 밑과 돌 틈에서 나온 물을 담의 실제 굴곡 위로 한 걸음씩 내려보내
 * 솟은 돌을 비켜 가는 길을 얻고, 지나간 자리를 네 담을 펼친 그림 한 장에 칠한다. 돌 끝에 걸린 물은 벽을 떠나 떨어진다.
 * GPU와 DOM에 의존하지 않는다.
 */
/** 그림 한 칸 (m) */
export const SEEP_CELL = 0.0125;
export const SEEP_WIDTH = Math.round((WALL.maxZ - WALL.minZ) / SEEP_CELL);
/** 담 하나의 줄 수. 네 담을 위아래로 잇는다 (`WALL_SIDES` 차례) */
export const SEEP_ROWS = Math.round(WALL.height / SEEP_CELL);

/** 담에서 떨어지는 물줄기의 수 (담 하나에) */
const FALLS_EACH = 8;
/** 물줄기 사이의 거리 (m) */
const FALLS_APART = 0.7;
const STEP = 0.01;

export interface WallWater {
  /** RGBA: 물의 두께, 물길마다 다른 수, 둘레가 젖은 정도, 1 */
  readonly map: Uint8Array;
  readonly spouts: readonly Spout[];
  /** 그 가운데 고인 물 위로 떨어져 물결을 일으키는 것 */
  readonly rippling: readonly Spout[];
}

/** 그물 사이를 이은 담의 깊이 (안쪽으로 나온 만큼, m) */
function depthAt(grid: WallGrid, s: number, y: number): number {
  const u = Math.min(grid.columns - 1e-6, Math.max(0, (s / grid.length) * grid.columns));
  const v = Math.min(grid.rows - 1e-6, Math.max(0, (y / WALL.height) * grid.rows));
  const i = Math.floor(u);
  const j = Math.floor(v);
  const at = i + j * (grid.columns + 1);
  const d = grid.depth;
  const low = d[at] + (d[at + 1] - d[at]) * (u - i);
  const high = d[at + grid.columns + 1] + (d[at + grid.columns + 2] - d[at + grid.columns + 1]) * (u - i);
  return low + (high - low) * (v - j);
}

interface Lip {
  readonly s: number;
  readonly y: number;
  readonly drop: number;
  readonly flow: number;
}

let made: WallWater | null = null;
/** 담의 물길과 떨어지는 물줄기. 담이 바뀌지 않으므로 한 번만 셈한다 */
export function wallWater(): WallWater {
  if (made) return made;
  const map = new Uint8Array(SEEP_WIDTH * SEEP_ROWS * WALL_SIDES.length * 4);
  for (let i = 3; i < map.length; i += 4) map[i] = 255;
  const spouts: Spout[] = [];
  const rippling: Spout[] = [];
  wallGrid().forEach((grid, side) => {
    const lips: Lip[] = [];
    /** 둥근 붓 하나: 가운데가 두껍다 */
    const stamp = (s: number, y: number, radius: number, channel: number, strength: number, id: number) => {
      const r = radius / SEEP_CELL;
      const cx = s / SEEP_CELL - 0.5;
      const cy = y / SEEP_CELL - 0.5;
      for (let j = Math.max(0, Math.ceil(cy - r)); j <= Math.min(SEEP_ROWS - 1, cy + r); j++) {
        for (let i = Math.max(0, Math.ceil(cx - r)); i <= Math.min(SEEP_WIDTH - 1, cx + r); i++) {
          const k = 1 - ((i - cx) ** 2 + (j - cy) ** 2) / (r * r);
          if (k <= 0) continue;
          const at = (i + (j + side * SEEP_ROWS) * SEEP_WIDTH) * 4;
          const value = Math.round(255 * strength * (channel === 2 ? k : Math.sqrt(k)));
          if (value <= map[at + channel]) continue;
          map[at + channel] = value;
          if (channel === 0) map[at + 1] = id;
        }
      }
    };
    // 문과 처마 밑은 마른다
    const dry = (s: number) => side === 1 && Math.abs(s + WALL.minX) < 1.95;
    const run = (s: number, y: number, flow: number, seed: number, split: number): void => {
      const id = Math.floor(pick(seed, side, 3) * 255);
      let slide = 0;
      for (let n = 0; y > 0 && !dry(s); n++) {
        // 조금 아래의 굴곡을 보고 더 파인 쪽으로 비켜 간다
        const ahead = y - 0.03;
        const lean = depthAt(grid, s + 0.035, ahead) - depthAt(grid, s - 0.035, ahead);
        slide = slide * 0.82 - lean * 4.2 + 0.16 * (noise(y * 9, seed * 7.1, side) - 0.5);
        slide = Math.min(1.5, Math.max(-1.5, slide));
        s += slide * STEP;
        y -= STEP / (1 + Math.abs(slide) * 0.6);
        if (s < 0.05 || s > grid.length - 0.05) return;
        const wide = (0.012 + 0.034 * flow) * (0.5 + 1.0 * noise(y * 5, seed * 3.3, side + 7));
        stamp(s, y, wide, 0, 0.45 + 0.55 * flow, id);
        if (n % 4 === 0) stamp(s, y, 0.08 + 0.13 * flow, 2, 0.5 + 0.5 * flow, id);
        const drop = depthAt(grid, s, y) - depthAt(grid, s, y - 0.06);
        if (drop > 0.018 && y > 1.1) lips.push({ s, y, drop, flow });
        // 솟은 데에 부딪히면 둘로 갈라지기도 한다
        if (split > 0 && Math.abs(lean) > 0.01 && flow > 0.3 && pick(seed, n, side) < 0.07) {
          run(s - Math.sign(slide) * 0.02, y, flow * 0.6, seed + 0.37, split - 1);
          flow *= 0.7;
        }
      }
    };
    // 갓돌 밑으로 스며 내려온 물: 군데군데 모인다
    for (let s = 0.2, i = 0; s < grid.length; s += 0.3, i++) {
      if (noise(s * 0.7, side * 5.3, 2) < 0.42) continue;
      run(s + 0.2 * (pick(i, side, 1) - 0.5), WALL.height - 0.02, 0.1 + 0.4 * pick(i, side, 2), i + 1, 1);
    }
    // 담 가운데의 돌 틈에서 새어 나온 물: 둘레에서 가장 깊은 틈을 찾는다
    for (let s = 0.6, i = 0; s < grid.length - 0.4; s += 1.15, i++) {
      let best = { s, y: 1.4 + 1.5 * pick(i, side, 11), deep: Infinity };
      const from = { s: s + 0.6 * (pick(i, side, 12) - 0.5), y: best.y };
      for (let a = -6; a <= 6; a++) {
        for (let b = -6; b <= 6; b++) {
          const deep = depthAt(grid, from.s + a * 0.05, from.y + b * 0.05);
          if (deep < best.deep) best = { s: from.s + a * 0.05, y: from.y + b * 0.05, deep };
        }
      }
      run(best.s, best.y, 0.55 + 0.45 * pick(i, side, 13), 100 + i, 2);
    }
    // 가장 많이 튀어나온 돌 끝부터 물줄기를 떨어뜨린다
    const taken: Lip[] = [];
    const worth = (l: Lip) => Math.min(l.drop, 0.05) * (0.4 + l.flow) * (l.y - 0.6);
    for (const lip of lips.sort((a, b) => worth(b) - worth(a))) {
      if (taken.length >= FALLS_EACH) break;
      if (taken.some((t) => Math.abs(t.s - lip.s) < FALLS_APART)) continue;
      taken.push(lip);
    }
    const { from, to, inward } = WALL_SIDES[side];
    for (const lip of taken) {
      const out = 0.05 + 0.07 * pick(lip.s, lip.y, side);
      const edge = depthAt(grid, lip.s, lip.y) + 0.01;
      const along = lip.s / grid.length;
      const place = (d: number): [number, number] => [from[0] + (to[0] - from[0]) * along + inward[0] * d, from[1] + (to[1] - from[1]) * along + inward[1] * d];
      const [x, z] = place(edge);
      // 밑의 돌이 더 나와 있으면 거기에 부딪힌다
      const [gx, gz] = place(edge + 0.08);
      const bed = BEDS.some((b) => gx > b.minX && gx < b.maxX && gz > b.minZ && gz < b.maxZ);
      let ground = bed ? soilHeight(gx, gz) : 0;
      for (let y = lip.y - 0.1; y > ground; y -= 0.02) {
        if (depthAt(grid, lip.s, y) > edge + out * Math.sqrt((lip.y - y) / 4.9)) ground = y;
      }
      if (lip.y - ground < 0.5) continue;
      const spout = spoutFrom(x, lip.y, z, [inward[0] * out, inward[1] * out], ground, 0.45 + 0.55 * lip.flow);
      spouts.push(spout);
      // 돌 끝의 몇 군데에서 가닥이 나란히 떨어진다
      for (const [k, side2] of [[1, -1], [2, 1], [3, 1.9]]) {
        const slip = side2 * (0.022 + 0.03 * pick(lip.s, k, side));
        spouts.push(spoutFrom(x + inward[1] * slip, lip.y - 0.07 * pick(lip.s, k, 21), z + inward[0] * slip, [inward[0] * out * 0.9, inward[1] * out * 0.9], ground, (0.2 + 0.6 * pick(lip.s, k, 9)) * (0.4 + 0.6 * lip.flow)));
      }
      if (ground === 0 && landing(spout)[1] > 4.1) rippling.push(spout);
    }
  });
  return (made = { map, spouts, rippling });
}
