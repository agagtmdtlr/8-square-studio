import { describe, expect, it } from 'vitest';
import { POND_MATERIAL, RIPPLES } from './graphics/gpu/pondMaterial';
import { createRainMood } from './graphics/gpu/rainMood';
import { DRIPS_ALIVE, MAX_RAIN, NEARBY_COLUMNS, NEARBY_ROWS, NEARBY_STRIDE, RIPPLING, SPLASH_SECONDS, SPLASH_SLOTS, SPLASHES_EACH } from './graphics/gpu/rainSplashes';
import { courtyardGeometry, CURB_SINK, poolBlocks } from './objects/courtyard';
import { BED, BEDS, CAMERA_BOX, CURB, insideCourtyard, POOL, TREES, WALL, YARD_SHARE } from './objects/layout';
import { floorRise, groundGeometry, puddleGeometry } from './objects/pavement';
import { DRIP_RATE, dripGeometry, landing, YARD_SPOUTS } from './objects/eaves';
import { outlandGeometry, outside } from './objects/outland';
import { DRIFT_COLUMNS, DRIFT_ROWS, DRIFT_SIZES, driftStart, MAX_DRIFT } from './objects/driftLeaves';
import { DRIP_TIP, EAVE } from './objects/gateEave';
import { hardTops, TOPS, TOPS_COLUMNS, TOPS_MIN } from './objects/hardTops';
import { pondPlants } from './objects/plants';
import { plantScans, SPECIES } from './objects/scanPlants';
import { gustAt, WIND_TOWARD } from './objects/rainWind';
import { soilGeometry, soilHeight } from './objects/soil';
import { pondMix, rainLoop } from './sound/pondSound';
import { SEEP_CELL, SEEP_ROWS, SEEP_WIDTH, wallWater } from './objects/wallWater';
import { KIND } from './objects/kinds';
import { WEED_COLUMNS, WEED_ROWS, weedMap, weedShare } from './objects/duckweed';
import { sampleBough } from './objects/boughs';
import { marsh } from './objects/marsh';
import { leafDrips } from './objects/leafDrips';
import { BED_COLUMNS, BED_DEPTH, BED_RISE, BED_ROWS, bedMap, bedRise, toSide } from './objects/pondBed';
import { MOSS_SHARE, mossCushions, mossTufts } from './objects/stoneMoss';
import { waterPlants } from './objects/waterPlants';
import { POND_TUNING, TUNED } from './tuning';
import { startCamera } from './index';

describe('빗방울 못', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(POND_TUNING.problems).toEqual([]);
  });

  it('재질 값 이름이 튜닝과 겹치지 않고 모두 기본값이 있다', () => {
    const names = POND_MATERIAL.params!.map((p) => p.name);
    expect(new Set(names).size).toBe(names.length);
    expect(TUNED.rain.count).toBeGreaterThan(0);
    expect(TUNED.rain.count).toBeLessThanOrEqual(MAX_RAIN);
  });

  it('시작 카메라는 물 위에서 아래를 본다', () => {
    const camera = startCamera();
    expect(camera.pitch).toBeLessThan(0);
  });

  it('카메라는 담·바닥·물을 뚫지 않는 상자에 머문다', () => {
    expect(insideCourtyard([100, -50, 100])).toEqual([CAMERA_BOX.max[0], CAMERA_BOX.min[1], CAMERA_BOX.max[2]]);
    expect(insideCourtyard([-100, 50, -100])).toEqual([CAMERA_BOX.min[0], CAMERA_BOX.max[1], CAMERA_BOX.min[2]]);
    const start = startCamera().position;
    expect(insideCourtyard(start)).toEqual([...start]);
    expect(CAMERA_BOX.min[1]).toBeGreaterThan(CURB.height + 0.1);
    expect(CAMERA_BOX.max[1]).toBeLessThan(WALL.height);
  });

  it('붙박이가 못을 빈틈없이 두르고 물 위로는 들어오지 않는다', () => {
    const fixed = Object.values(courtyardGeometry()).map((g) => g.boundingBox);
    const min = { x: Math.min(...fixed.map((b) => b.min.x)), y: Math.min(...fixed.map((b) => b.min.y)) };
    const max = { z: Math.max(...fixed.map((b) => b.max.z)) };
    expect(min.x).toBeLessThan(WALL.minX);
    expect(max.z).toBeGreaterThan(WALL.maxZ);
    expect(min.y).toBeGreaterThan(-CURB_SINK - 0.02);
    for (const tree of TREES) expect(tree.x > POOL.minX - CURB.width && tree.x < POOL.maxX + CURB.width && tree.z > POOL.minZ - CURB.width && tree.z < POOL.maxZ + CURB.width).toBe(false);
  });

  it('웅덩이의 물은 못과 같은 높이의 판이고, 바닥돌은 그 위아래로 굴곡지며, 둘 다 못 위로 들어오지 않는다', () => {
    const inPond = (at: ArrayLike<number>) => {
      let count = 0;
      for (let i = 0; i < at.length; i += 3) if (at[i] > POOL.minX && at[i] < POOL.maxX && at[i + 2] > POOL.minZ && at[i + 2] < POOL.maxZ) count++;
      return count;
    };
    const water = puddleGeometry().attribute('position').array;
    const floor = groundGeometry().attribute('position').array;
    expect(inPond(water) + inPond(floor)).toBe(0);
    let under = 0;
    let highest = -Infinity;
    for (let i = 0; i < floor.length; i += 3) {
      if (floor[i + 1] < 0) under++;
      highest = Math.max(highest, floor[i + 1]);
    }
    // 물에 잠긴 데와 마른 데가 고루 있고, 솟은 돌도 못의 테두리보다 낮다
    expect(under / (floor.length / 3)).toBeGreaterThan(0.25);
    expect(under / (floor.length / 3)).toBeLessThan(0.75);
    expect(highest + 0.02).toBeLessThan(CURB.height);
    for (let i = 1; i < water.length; i += 3) if (water[i] !== 0) throw new Error(`물이 y = 0이 아니다: ${water[i]}`);
    expect(floorRise(0, 6.6)).toBeGreaterThan(0);
  });

  it('빗줄기를 가장 많이 두어도 안뜰 전체의 몫이 물결 칸에 든다', () => {
    const { max } = POND_TUNING.page('rain').params.count as { max: number };
    expect(Math.round(max * YARD_SHARE)).toBeLessThanOrEqual(MAX_RAIN);
  });

  it('나뭇잎이 머리 속까지 차고 어느 잎도 검게 두지 않는다', () => {
    const { leaves, cards } = pondPlants();
    expect(cards).toBeGreaterThan(20000);
    expect(cards).toBeLessThan(75000);
    const color = leaves.attribute('color').array;
    let darkest = 1;
    for (let i = 3; i < color.length; i += 4) darkest = Math.min(darkest, color[i]);
    expect(darkest).toBeGreaterThanOrEqual(0.299);
  });

  it('잎 카드마다 해 쪽 그늘을 32단계로 적고, 길이 칸(0~1)과 섞이지 않는다', () => {
    const uv = pondPlants().leaves.attribute('uv').array;
    const steps = new Set<number>();
    let farthest = 0;
    for (let i = 1; i < uv.length; i += 2) {
      const step = Math.floor(uv[i] / 2);
      farthest = Math.max(farthest, uv[i] - step * 2);
      steps.add(step);
    }
    expect(farthest).toBeLessThanOrEqual(1);
    expect(Math.max(...steps)).toBeLessThanOrEqual(31);
    expect(steps.size).toBeGreaterThan(16);
  });

  it('화단의 흙은 돌 테두리를 넘지 않으면서 울퉁불퉁하고, 식물은 그 위에 선다', () => {
    const heights: number[] = [];
    for (const b of BEDS) {
      for (let x = b.minX; x <= b.maxX; x += 0.05) {
        heights.push(soilHeight(x, b.minZ), soilHeight(x, b.maxZ));
        for (let z = b.minZ + 0.3; z <= b.maxZ - 0.3; z += 0.05) heights.push(soilHeight(x, z));
      }
      // 돌 테두리 곁에서는 테두리보다 낮아 흙이 넘치지 않는다
      for (let z = b.minZ; z <= b.maxZ; z += 0.05) expect(Math.max(soilHeight(b.minX, z), soilHeight(b.maxX, z))).toBeLessThan(BED.rim);
    }
    expect(Math.max(...heights) - Math.min(...heights)).toBeGreaterThan(0.15);
    const { soil, pebbles } = soilGeometry({ soil: 1, pebble: 2 });
    for (const g of [soil, pebbles]) expect(Array.from(g.attribute('position').array).every(Number.isFinite)).toBe(true);
  });

  it('담과 돌은 굴곡이 있는 촘촘한 그물이고, 법선은 모두 길이가 1이다', () => {
    const { wall, stone } = courtyardGeometry();
    const at = wall.attribute('position').array;
    let out = -Infinity;
    let deep = Infinity;
    for (let i = 0; i < at.length; i += 3) {
      // 뒤쪽 담의 겉면만 (속을 채운 상자는 그보다 뒤에 있다)
      if (Math.abs(at[i + 2] - WALL.minZ) > 0.13 || Math.abs(at[i]) > 7) continue;
      out = Math.max(out, at[i + 2] - WALL.minZ);
      deep = Math.min(deep, at[i + 2] - WALL.minZ);
    }
    expect(out).toBeGreaterThan(0.02);
    expect(deep).toBeLessThan(-0.06);
    for (const g of [wall, stone]) {
      const n = g.attribute('normal').array;
      let worst = 0;
      for (let i = 0; i < n.length; i += 3) worst = Math.max(worst, Math.abs(Math.hypot(n[i], n[i + 1], n[i + 2]) - 1));
      expect(worst).toBeLessThan(1e-3);
    }
  });

  it('담 너머의 풍경은 담 밖에만 있고, 담 위로 보이는 잎만 짓는다', () => {
    const { roofs, limbs, leaves, woods } = outlandGeometry();
    for (const g of [roofs, limbs, leaves, woods]) {
      const at = g.attribute('position').array;
      let nearest = Infinity;
      let highest = 0;
      for (let i = 0; i < at.length; i += 3) {
        nearest = Math.min(nearest, outside(at[i], at[i + 2]));
        highest = Math.max(highest, at[i + 1]);
      }
      // 담의 두께(0.3)와 갓돌보다 바깥
      expect(nearest).toBeGreaterThan(0.3);
      expect(highest).toBeGreaterThan(WALL.height + 2);
    }
    const y = leaves.attribute('position').array;
    let low = Infinity;
    for (let i = 1; i < y.length; i += 3) low = Math.min(low, y[i]);
    expect(low).toBeGreaterThan(WALL.height - 2.5);
    expect(leaves.vertexCount).toBeLessThan(250_000);
    expect(woods.vertexCount).toBeLessThan(300_000);
    expect(roofs.vertexCount + limbs.vertexCount).toBeLessThan(200_000);
  });

  it('낙숫물은 처마 밑 바닥에 떨어지고, 물결이 칸에 넘치지 않는다', () => {
    expect(YARD_SPOUTS.length).toBe(21);
    for (const s of YARD_SPOUTS) {
      const [x, z] = landing(s);
      // 못과 담 사이의 바닥
      expect(x > WALL.minX && x < WALL.maxX && z > POOL.maxZ && z < WALL.maxZ).toBe(true);
      // 중력으로 떨어지는 시간
      expect(4.9 * s.fall ** 2).toBeCloseTo(s.at[1], 5);
      expect(s.flow).toBeGreaterThanOrEqual(0);
      expect(s.flow).toBeLessThanOrEqual(1);
    }
    expect(DRIPS_ALIVE).toBeGreaterThanOrEqual(SPLASH_SECONDS * DRIP_RATE);
    // 모두 한 칸에 모여도 빗방울의 물결이 들 자리가 남는다
    expect(RIPPLING.length * DRIPS_ALIVE).toBeLessThan(NEARBY_STRIDE / 2);
    const drips = dripGeometry();
    expect(drips.vertexCount).toBeLessThan(5000);
    for (const v of drips.attribute('position').array) expect(Number.isFinite(v)).toBe(true);
  });

  it('물결의 칸은 가장 큰 물결이 사라질 때까지 덮이지 않는다', () => {
    // 셰이더의 수명 식이 바뀌면 칸을 지키는 시간도 같이 바꿔야 한다
    expect(RIPPLES).toContain('let size = 0.65 + 0.7 * h.x;');
    expect(RIPPLES).toContain('let life = 1.2 + 0.9 * size;');
    expect(SPLASH_SECONDS).toBeGreaterThanOrEqual(1.2 + 0.9 * (0.65 + 0.7));
    expect(SPLASH_SLOTS).toBe(MAX_RAIN * SPLASHES_EACH);
  });

  it('물결을 추리는 1m 칸이 안뜰을 모두 덮는다', () => {
    expect(NEARBY_COLUMNS).toBeGreaterThanOrEqual(WALL.maxX - WALL.minX);
    expect(NEARBY_ROWS).toBeGreaterThanOrEqual(WALL.maxZ - WALL.minZ);
  });

  it('물에 가까울수록 빗소리가 크고 또렷하며, 비가 없으면 조용하다', () => {
    const low = pondMix({ height: CAMERA_BOX.min[1], rain: 1 });
    const high = pondMix({ height: CAMERA_BOX.max[1], rain: 1 });
    expect(low.level).toBeGreaterThan(high.level);
    expect(low.cutoff).toBeGreaterThan(high.cutoff);
    expect(pondMix({ height: 1, rain: 0 }).level).toBe(0);
  });

  it('빗소리 녹음의 끝과 처음이 이어진다', () => {
    const rate = 100;
    const ramp = Float32Array.from({ length: 38 * rate }, (_, i) => i / rate);
    const loop = rainLoop(ramp, rate);
    expect(loop.length).toBe(30 * rate);
    // 마지막 값 바로 뒤의 원래 값(31초)으로 되풀이가 시작한다
    expect(loop[0]).toBeCloseTo(31, 1);
    expect(loop.at(-1)).toBeCloseTo(31, 1);
  });

  it('스캔한 식물을 화단과 화분에 심고, 모형의 종에 맞춰 한 지오메트리로 굳힌다', () => {
    const { scans } = pondPlants();
    expect(new Set(scans.map((s) => s.species)).size).toBe(Object.keys(SPECIES).length);
    expect(scans.length).toBeGreaterThan(300);
    expect(scans.length).toBeLessThan(1200);
    const leaf = (species: number) => ({ species, position: [0, 0, 0, 0.1, 0.2, 0, 0, 0.2, 0.1], normal: [0, 1, 0, 0, 1, 0, 0, 1, 0], uv: [0, 0, 0.1, 0, 0, 0.1], index: [0, 1, 2] });
    const two = scans.filter((s) => s.species === SPECIES.fern).slice(0, 2);
    const geometry = plantScans([leaf(SPECIES.fern), leaf(SPECIES.dock)], [...two, ...scans.filter((s) => s.species === SPECIES.nettle).slice(0, 1)]);
    // 모형이 없는 종은 건너뛴다
    expect(geometry.vertexCount).toBe(6);
    expect([...geometry.index!]).toEqual([0, 1, 2, 3, 4, 5]);
    const at = geometry.attribute('position').array;
    for (let k = 0; k < 3; k++) expect(at[9 + k]).toBeCloseTo(two[1].at[k], 4);
    // 그림의 위아래를 엔진에 맞춰 뒤집는다
    expect(geometry.attribute('uv').array[1]).toBe(1);
    expect(geometry.attribute('color').array[1]).toBe(0);
  });

  it('빗방울이 위에서 처음 만나는 면의 지도: 돌·나무·기와는 높이, 물은 0, 흙은 -1', () => {
    const { stone, wood, soil } = courtyardGeometry();
    const tops = hardTops([stone, wood], [soil]);
    const at = (x: number, z: number) => tops[Math.floor((x - TOPS_MIN[0]) / TOPS.cell) + Math.floor((z - TOPS_MIN[1]) / TOPS.cell) * TOPS_COLUMNS];
    expect(at(0, 0)).toBe(0);
    // 재질은 이 지도를 vec4f로 읽는다
    expect(tops.length % 4).toBe(0);
    // 못의 테두리, 긴 의자, 문의 기와, 석등의 꼭대기, 갓돌
    expect(at(5.2, 0)).toBeGreaterThan(0.08);
    expect(at(5.2, 0)).toBeLessThan(0.16);
    expect(at(3, 6.1)).toBeCloseTo(0.53, 1);
    expect(at(0.5, 6.5)).toBeGreaterThan(2.9);
    expect(at(-5.95, 4.9)).toBeGreaterThan(1.4);
    expect(at(-8.1, 0)).toBeGreaterThan(3.6);
    // 화단의 흙에서는 튀지 않는다 (자갈이 놓인 칸은 뺀다)
    const bed = Array.from({ length: 60 }, (_, i) => at(-7.8 + (i % 6) * 0.2, -8 + Math.floor(i / 6) * 0.9));
    expect(bed.filter((v) => v === -1).length).toBeGreaterThan(40);
  });

  it('대문의 막새는 그림 칸의 가운데에 놓이고, 낙숫물은 암막새의 끝에서 떨어진다', () => {
    const { cap } = courtyardGeometry();
    const middle = (v: number) => Math.abs((((v / EAVE.pitch) % 1) + 1) % 1);
    expect(middle(EAVE.capY)).toBeCloseTo(0.5, 5);
    expect(middle(-1.65)).toBeCloseTo(0.5, 5);
    const p = cap.attribute('position').array;
    let low = Infinity;
    for (let i = 1; i < p.length; i += 3) low = Math.min(low, p[i]);
    expect(low).toBeCloseTo(DRIP_TIP, 3);
    for (const s of YARD_SPOUTS.slice(0, 15)) expect(s.at[1]).toBe(DRIP_TIP);
  });

  it('물 위의 낙엽은 못 안에서 시작하고, 1m 칸이 못을 모두 덮는다', () => {
    const leaves = driftStart();
    expect(leaves.length).toBe(MAX_DRIFT * 8);
    const cells = new Set<number>();
    for (let i = 0; i < MAX_DRIFT; i++) {
      const [x, z, , size, , , , cell] = leaves.subarray(i * 8, i * 8 + 8);
      expect(x - size / 2).toBeGreaterThanOrEqual(POOL.minX - 1e-5);
      expect(x + size / 2).toBeLessThanOrEqual(POOL.maxX + 1e-5);
      expect(z - size / 2).toBeGreaterThanOrEqual(POOL.minZ - 1e-5);
      expect(z + size / 2).toBeLessThanOrEqual(POOL.maxZ + 1e-5);
      cells.add(cell);
    }
    expect(cells.size).toBe(DRIFT_SIZES.length);
    expect(POOL.minX + DRIFT_COLUMNS).toBeGreaterThanOrEqual(POOL.maxX);
    expect(POOL.minZ + DRIFT_ROWS).toBeGreaterThanOrEqual(POOL.maxZ);
  });

  it('비 오는 날의 빛은 세기가 0이면 후처리를 끈다', () => {
    const values = { ...TUNED.mood, strength: 1 };
    const mood = createRainMood(values);
    expect(mood.enabled).toBe(true);
    values.strength = 0;
    expect(mood.enabled).toBe(false);
  });

  it('담의 물은 문을 비켜 흐르고, 담에서 떠난 물줄기는 안뜰 안에 떨어진다', () => {
    const { map, spouts, rippling } = wallWater();
    expect(map.length).toBe(SEEP_WIDTH * SEEP_ROWS * 4 * 4);
    // 담마다 물길이 있고, 물길은 담 길이를 넘지 않는다
    for (let side = 0; side < 4; side++) {
      const length = side < 2 ? WALL.maxX - WALL.minX : WALL.maxZ - WALL.minZ;
      let wet = 0;
      let out = 0;
      let door = 0;
      for (let j = 0; j < SEEP_ROWS; j++) {
        for (let i = 0; i < SEEP_WIDTH; i++) {
          if (map[(i + (j + side * SEEP_ROWS) * SEEP_WIDTH) * 4] === 0) continue;
          wet++;
          const s = (i + 0.5) * SEEP_CELL;
          if (s > length) out++;
          if (side === 1 && Math.abs(s + WALL.minX) < 1.8) door++;
        }
      }
      expect(wet).toBeGreaterThan(2000);
      expect(out).toBe(0);
      expect(door).toBe(0);
    }
    expect(spouts.length).toBeGreaterThan(40);
    for (const s of spouts) {
      const [x, z] = landing(s);
      // 회가 떨어져 꺼진 자리는 담의 안쪽 면보다 조금 들어가 있다
      const dent = 0.1;
      expect(x > WALL.minX - dent && x < WALL.maxX + dent && z > WALL.minZ - dent && z < WALL.maxZ + dent).toBe(true);
      expect(s.at[1]).toBeGreaterThan(1);
      expect(s.at[1] - 4.9 * s.fall ** 2).toBeGreaterThan(-1e-6);
    }
    expect(rippling.length).toBeGreaterThan(0);
  });

  it('물속 벽의 덩이는 테두리 돌의 덩이이고, 못의 네 변을 빈틈없이 덮는다', () => {
    const sides = poolBlocks();
    expect(sides.length).toBe(4);
    sides.forEach((blocks, side) => {
      const [from, to] = side < 2 ? [POOL.minX, POOL.maxX] : [POOL.minZ, POOL.maxZ];
      expect(blocks[0].from).toBeLessThanOrEqual(from);
      expect(blocks[blocks.length - 1].to).toBeGreaterThanOrEqual(to);
      for (let i = 1; i < blocks.length; i++) expect(blocks[i].from).toBe(blocks[i - 1].to);
      for (const b of blocks) expect(b.to).toBeGreaterThan(b.from);
    });
  });

  it('비를 미는 바람은 세졌다 약해지지만 거꾸로 불지 않고, 평균은 튜닝 값이다', () => {
    expect(Math.hypot(...WIND_TOWARD)).toBeCloseTo(1, 2);
    let sum = 0;
    const count = 20000;
    for (let i = 0; i < count; i++) {
      const gust = gustAt(i * 0.05);
      expect(gust).toBeGreaterThan(0.4);
      expect(gust).toBeLessThan(1.6);
      sum += gust;
    }
    expect(sum / count).toBeCloseTo(1, 1);
  });

  it('못의 바닥은 물 밑에서만 굽이치고, 수초와 돌은 못 안의 물속에 머문다', () => {
    const { geometry, clumps, rocks, stems } = waterPlants();
    const own = geometry.attribute('position').array.length - marsh().above.attribute('position').array.length;
    const map = bedMap(clumps);
    expect(map.length).toBe(BED_COLUMNS * BED_ROWS * 4);
    for (let x = POOL.minX; x <= POOL.maxX; x += 0.5) {
      for (let z = POOL.minZ; z <= POOL.maxZ; z += 0.5) {
        expect(bedRise(x, z)).toBeGreaterThanOrEqual(0);
        expect(bedRise(x, z)).toBeLessThanOrEqual(BED_RISE);
      }
    }
    // 깊은 골과 얕은 여울이 함께 있고, 셰이더가 면을 뚫지 않을 만큼만 가파르다 (`rwBelow`)
    const depths: number[] = [];
    let steep = 0;
    for (let x = POOL.minX + 0.1; x < POOL.maxX; x += 0.1) {
      for (let z = POOL.minZ + 0.1; z < POOL.maxZ; z += 0.1) {
        if (toSide(x, z) > 0.3) depths.push(BED_DEPTH - bedRise(x, z));
        steep = Math.max(steep, Math.hypot(bedRise(x + 0.05, z) - bedRise(x, z), bedRise(x, z + 0.05) - bedRise(x, z)) / 0.05);
      }
    }
    expect(depths.filter((d) => d < 0.25).length / depths.length).toBeGreaterThan(0.2);
    expect(depths.filter((d) => d > 0.7).length / depths.length).toBeGreaterThan(0.1);
    expect(steep).toBeLessThan(1);
    const p = geometry.attribute('position').array;
    let high = -Infinity;
    let out = 0;
    for (let i = 0; i < own; i += 3) {
      high = Math.max(high, p[i + 1]);
      if (p[i] < POOL.minX || p[i] > POOL.maxX || p[i + 2] < POOL.minZ || p[i + 2] > POOL.maxZ) out++;
    }
    expect(high).toBeLessThan(0);
    expect(out).toBe(0);
    expect(rocks).toBeGreaterThan(0);
    expect((geometry.index as ArrayLike<number>).length).toBeGreaterThan(rocks + stems);
    expect(BED_RISE).toBeLessThan(BED_DEPTH);
  });

  // 가장 무거운 모형이라 한 번만 짓는다
  let grownMoss: ReturnType<typeof mossCushions> | undefined;
  const moss = () => (grownMoss ??= mossCushions(courtyardGeometry().stone));

  it('이끼의 몫은 재질 칸을 바꾸지 않고, 돌에 짙은 데와 맨 데가 함께 있다', () => {
    const { stone } = courtyardGeometry();
    const c = stone.attribute('color').array;
    let bare = 0;
    let thick = 0;
    let [least, most] = [1, 0];
    for (let i = 3; i < c.length; i += 4) {
      if (Math.round(c[i]) !== KIND.stone) continue;
      const share = (c[i] - KIND.stone) / MOSS_SHARE;
      least = Math.min(least, share);
      most = Math.max(most, share);
      if (share < 0.1) bare++;
      if (share > 0.8) thick++;
    }
    expect(least).toBeGreaterThan(-1e-4);
    expect(most).toBeLessThan(1.0001);
    expect(bare).toBeGreaterThan(1000);
    expect(thick).toBeGreaterThan(1000);
    const tufts = mossTufts(moss()).attribute('position').array;
    expect(tufts.length).toBeGreaterThan(9000);
    for (let i = 0; i < tufts.length; i += 3) if (!Number.isFinite(tufts[i]) || tufts[i + 1] > 1.75) throw new Error('이끼가 돌 위에 있지 않다');
  }, 20000);

  it('이끼는 돌에서 도톰하게 솟고, 덩이 사이에 골이 있다', () => {
    const cushions = moss();
    const c = cushions.attribute('color').array;
    const thick: number[] = [];
    for (let i = 0; i < c.length; i += 4) if (c[i] > 0) thick.push(c[i] * 0.042);
    thick.sort((a, b) => a - b);
    expect(thick[Math.floor(thick.length / 2)]).toBeGreaterThan(0.006);
    expect(thick[thick.length - 1]).toBeGreaterThan(0.025);
    expect(thick[thick.length - 1]).toBeLessThan(0.06);
    // 로딩에서 짓고 그리는 양을 묶는다
    expect((cushions.index as ArrayLike<number>).length / 3).toBeLessThan(600000);
  }, 20000);

  it('물 위로 자란 풀과 연잎은 물 밑에 뿌리내리고, 가운데에서는 카메라보다 낮다', () => {
    const { above, clumps, pads } = marsh();
    const p = above.attribute('position').array;
    let high = 0;
    let low = 0;
    let middle = 0;
    for (let i = 0; i < p.length; i += 3) {
      if (!Number.isFinite(p[i] + p[i + 1] + p[i + 2])) throw new Error('자리가 수가 아니다');
      high = Math.max(high, p[i + 1]);
      low = Math.min(low, p[i + 1]);
      if (toSide(p[i], p[i + 2]) > 1.6) middle = Math.max(middle, p[i + 1]);
    }
    expect(high).toBeGreaterThan(0.6);
    expect(high).toBeLessThan(1.4);
    expect(low).toBeLessThan(-0.2);
    expect(low).toBeGreaterThan(-BED_DEPTH - 0.05);
    expect(middle).toBeLessThan(0.45);
    expect(pads.length).toBeGreaterThan(50);
    expect(clumps.length).toBeGreaterThan(100);
    const sizes = pads.map((d) => d.radius);
    expect(Math.max(...sizes) / Math.min(...sizes)).toBeGreaterThan(2.5);
  });

  it('나무는 화단에 뿌리내리고 저마다 다르게 자라며, 버드나무는 물 위로 누워 잎이 물낯 위에서 멈춘다', () => {
    const inPool = (x: number, z: number) => x > POOL.minX && x < POOL.maxX && z > POOL.minZ && z < POOL.maxZ;
    const shaped = TREES.filter((tree) => tree.boughs);
    expect(shaped.length).toBe(5);
    expect(new Set(shaped.map((tree) => tree.boughs)).size).toBe(5);
    for (const tree of shaped) {
      const [main] = tree.boughs!;
      const [foot, tip] = [main.points[0], main.points[main.points.length - 1]];
      expect(Math.hypot(foot[0] - tree.x, foot[2] - tree.z)).toBeLessThan(0.15);
      expect(inPool(foot[0], foot[2])).toBe(false);
      if (tree.leaf === 'willow') expect(inPool(tip[0], tip[2])).toBe(true);
      // 갈라진 가지는 줄기 속에서 나온다
      const trunk = sampleBough(main, 200);
      for (const bough of tree.boughs!.slice(1)) {
        const [x, y, z] = bough.points[0];
        expect(Math.min(...trunk.map(({ at, radius }) => Math.hypot(at[0] - x, at[1] - y, at[2] - z) - radius))).toBeLessThan(0);
      }
    }
    const p = pondPlants().leaves.attribute('position').array;
    let low = Infinity;
    for (let i = 0; i < p.length; i += 3) if (inPool(p[i], p[i + 2])) low = Math.min(low, p[i + 1]);
    expect(low).toBeGreaterThan(0.25);
  });

  it('카메라는 누운 줄기에 파묻히지 않고, 그 밑으로 지나갈 수 있다', () => {
    const wood = TREES.flatMap((tree) => (tree.boughs ?? []).flatMap((bough) => sampleBough(bough, 60)));
    let lowered = 0;
    let lowest = Infinity;
    let gap = Infinity;
    for (let x = -4.4; x <= 4.4; x += 0.2) for (let z = -8.3; z <= 4.6; z += 0.2) {
      const at = insideCourtyard([x, 9, z]);
      if (at[1] < CAMERA_BOX.max[1]) lowered++;
      lowest = Math.min(lowest, at[1]);
      for (const { at: q, radius } of wood) gap = Math.min(gap, Math.hypot(at[0] - q[0], at[1] - q[1], at[2] - q[2]) - radius);
    }
    expect(lowest).toBeGreaterThan(1.2);
    expect(gap).toBeGreaterThan(0.15);
    expect(lowered).toBeGreaterThan(20);
  });

  it('개구리밥은 못의 일부만 덮고, 시작 시점이 보는 가운데 물은 비워 둔다', () => {
    const map = weedMap();
    expect(map.length).toBe(WEED_COLUMNS * WEED_ROWS * 4);
    let covered = 0;
    for (let i = 0; i < map.length; i += 4) if (map[i] > 128) covered++;
    const share = covered / (WEED_COLUMNS * WEED_ROWS);
    expect(share).toBeGreaterThan(0.1);
    expect(share).toBeLessThan(0.4);
    for (const [x, z] of [[-0.3, -1.1], [0.3, -1.6], [-0.9, -0.6]]) expect(weedShare(x, z)).toBeLessThan(0.05);
  });

  it('잎 끝의 물방울은 나무와 담쟁이에 군데군데 맺히고, 다음 방울이 맺히기 전에 바닥에 닿는다', () => {
    const drips = leafDrips();
    expect(drips.length).toBeGreaterThan(200);
    expect(drips.length).toBeLessThan(pondPlants().tips.length * 0.2);
    for (const d of drips) {
      expect(d.at[1]).toBeGreaterThan(0.85);
      expect(d.fall).toBeGreaterThan(0.1);
      expect(d.fall).toBeLessThan(1 / d.rate);
    }
    const wet = drips.filter((d) => d.onto === 'water');
    expect(wet.length).toBeLessThanOrEqual(8);
    for (const d of wet) expect(d.rate).toBe(DRIP_RATE);
  });
});
