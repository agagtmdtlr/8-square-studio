import type { MaterialType } from '../../../../lib/render';
import { DRIFT_COLUMNS, DRIFT_ROWS, DRIFT_STRIDE, MAX_DRIFT } from '../../objects/driftLeaves';
import { PALE, poolBlocks } from '../../objects/courtyard';
import { KEY, POOL, WALL } from '../../objects/layout';
import { BED_DEPTH, BED_RISE } from '../../objects/pondBed';
import { DUCKWEED } from './duckweed';
import { GRIT_TEXTURE } from './grit';
import { CRACKS } from './courtyardMaterial';
import { NEARBY_COLUMNS, NEARBY_ROWS, NEARBY_STRIDE } from './rainSplashes';
import { SKINS } from './skins';

/**
 * 빗방울 물결이 퍼지는 얕은 못 (docs/content/ripplePond.md). 못 크기의 판 하나를 이 재질로 그린다.
 * 물결 높이를 빗줄기 파티클이 물에 닿은 자리마다 퍼지는 고리의 합으로 구하고(`RainSplashes`가 모은 닿은 자리·때), 그 기울기로 법선을 만들어
 * 물 밑 바닥과 수초(굴절)와 둘레의 안뜰(반사)을 프레넬로 섞는다. 바닥은 스캔한 자갈과 진흙을 지도(`pondBed.ts`)대로 섞어 이 셰이더가 파 들어가 그리고, 수초는 따로 그린 그림(`underwater.ts`)을 읽는다. 안뜰은 먼저 뒤집어 그려 둔 그림을
 * 물결만큼 밀어 읽는다 (`readsScene`, `courtyardMaterial.ts`의 `mirror`).
 * 시간은 재질 값 `clock`(콘텐츠 시계).
 */
/** 고리의 합 (못과 물 위의 낙엽이 함께 쓴다): 재질 값 `clock`·`reach`·`chop`과 저장 버퍼 `splashes`를 읽는다 */
export const RINGS = /* wgsl */ `
fn rwHash(p: vec2f) -> vec3f {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

// 고리 하나의 단면: 앞에서 안쪽으로 \`behind\`만큼 들어온 곳의 (높이, 기울기).
// 맨 앞은 촘촘하고 안쪽으로 갈수록 성기다 (잔물결은 짧은 파장일수록 빨라 앞서 나간다)
fn rwTrain(behind: f32, freq: f32, decay: f32) -> vec2f {
  let x = clamp(behind / 0.012, 0.0, 1.0);
  let sm = x * x * (3.0 - 2.0 * x);
  let ds = 6.0 * x * (1.0 - x) / 0.012;
  let e = exp(-behind * decay);
  let tight = exp(-behind / 0.16);
  let phase = freq * (0.62 * behind + 0.16 * (1.0 - tight));
  let dphase = freq * (0.62 + tight);
  return vec2f(sm * e * sin(phase), e * ((ds - decay * sm) * sin(phase) + sm * dphase * cos(phase)));
}

// 빗줄기가 닿은 자리마다 퍼지는 고리의 합. (높이, 기울기 x, 기울기 z, 일렁임)을 돌려준다.
// 닿은 자리와 때는 \`splashesBuffer\`(파티클이 닿은 자리, 기능 \`RainSplashes\`)에서 온다. 고리는 퍼져 나가는 앞(behind = 0) 뒤로만 남고
// 점점 흐려진다. 기울기는 식을 그대로 미분한 값이다. 일렁임은 고리가 지나간 자리에 남은 기운으로, 잔물결(\`rwChop\`)의 세기가 된다
fn rwSplashes(p: vec2f, fade: f32) -> vec4f {
  var out = vec4f(0.0);
  // 제 1m 칸에 추려 둔 물결만 본다 (빈 자리를 만나면 끝)
  let cell = clamp(vec2i(floor(p - vec2f(${WALL.minX.toFixed(1)}, ${WALL.minZ.toFixed(1)}))), vec2i(0), vec2i(${NEARBY_COLUMNS - 1}, ${NEARBY_ROWS - 1}));
  let first = u32(cell.y * ${NEARBY_COLUMNS} + cell.x) * ${NEARBY_STRIDE}u;
  for (var i = 0u; i < ${NEARBY_STRIDE}u; i++) {
    let s = splashesBuffer[first + i];
    if (s.w < 0.5) { break; }
    let age = material.clock - s.z;
    let delta = p - s.xy;
    // 물방울마다 크기가 조금씩 다르다
    let h = rwHash(s.xy);
    let size = 0.65 + 0.7 * h.x;
    let life = 1.2 + 0.9 * size;
    if (age > life) { continue; }
    let reach = size * material.reach;
    let speed = reach / life;
    let dist = max(length(delta), 1e-4);
    if (dist > age * speed * 1.1) { continue; }
    // 퍼질수록 고리가 조금씩 찌그러진다 (각도마다 앞서고 뒤처진다)
    let turn = atan2(delta.y, delta.x);
    let bend = 1.0 + material.chop * 0.016 * age / life * (sin(turn * 2.0 + h.y * 6.28) + 0.6 * sin(turn * 5.0 + h.z * 6.28));
    let behind = age * speed * bend - dist;
    if (behind < 0.0) { continue; }
    let freq = 54.0 / sqrt(size);
    let k = 1.0 - age / life;
    let a = 0.018 * size * k * k * fade;
    var ring = rwTrain(behind, freq, 3.2);
    // 튀어 오른 물기둥이 다시 떨어지며 내는 둘째 고리: 늦게, 더 촘촘하고 약하게
    let second = behind - (0.16 + 0.1 * h.y) * speed * 1.6;
    if (second > 0.0) { ring += rwTrain(second, freq * 1.5, 5.0) * 0.5 * min(material.chop, 1.5); }
    let dh = a * ring.y;
    out += vec4f(a * ring.x, -dh * delta.x / dist, -dh * delta.y / dist, size * k * smoothstep(0.0, 0.05, behind) * exp(-behind * 2.2));
  }
  return out;
}
`;

/** 물결의 기울기 (못과 바닥의 웅덩이가 함께 쓴다): 고리와 잔물결 */
export const RIPPLES = /* wgsl */ `${RINGS}
// 잔물결: 여러 방향의 잔파도가 겹친 기울기. 고리가 지나간 기운(\`stir\`)만큼 일고, 빈 물에도 아주 옅게 남는다
fn rwChop(p: vec2f, stir: f32, fade: f32) -> vec2f {
  let warp = vec2f(valueNoise3(vec3f(p * 2.3, material.clock * 0.35)), valueNoise3(vec3f(p * 2.3 + 17.0, material.clock * 0.35))) - 0.5;
  let q = p + warp * 0.35;
  var slope = vec2f(0.0);
  for (var i = 0; i < 6; i++) {
    let a = 2.4 * f32(i) + 0.5;
    let dir = vec2f(cos(a), sin(a));
    let freq = 20.0 + 9.0 * f32(i);
    // 표면장력 물결처럼 촘촘할수록 빠르게 흔들린다
    slope += dir * cos(dot(q, dir) * freq - material.clock * (2.0 + 0.1 * freq) + f32(i) * 1.7) * (1.0 - 0.09 * f32(i));
  }
  return slope * (0.008 + 0.095 * (1.0 - exp(-stir * 1.1))) * material.chop * fade;
}

`;

const BLOCKS = poolBlocks();
const MOST_BLOCKS = Math.max(...BLOCKS.map((side) => side.length));
/** 물속 벽을 쌓은 돌 한 켜의 높이 (m) */
const COURSE = 0.36;

/** 물속 벽: 테두리 돌(`pond.solid`의 `KIND.stone`)과 같은 스캔 그림을 같은 자리에 펴고, 덩이의 이음매와 색조도 이어받는다 */
const POOL_SIDE = /* wgsl */ `${CRACKS}
/// 테두리 돌의 덩이 (시작, 끝, 밝기, 따뜻한 기운): 뒤, 앞, 왼쪽, 오른쪽
const POOL_BLOCKS = array<vec4f, ${MOST_BLOCKS * 4}>(${BLOCKS.flatMap((side) => Array.from({ length: MOST_BLOCKS }, (_, i) => side[i] ?? { from: 99, to: 100, shade: 1, warm: 0 }))
  .map((b) => `vec4f(${[b.from, b.to, b.shade, b.warm].map((v) => v.toFixed(4)).join(', ')})`)
  .join(', ')});

/// hit는 옆면의 자리, side는 0 뒤 1 앞 2 왼쪽 3 오른쪽
fn rwSide(hit: vec3f, side: i32) -> vec3f {
  let s = select(hit.z, hit.x, side < 2);
  let inward = array<vec3f, 4>(vec3f(0.0, 0.0, 1.0), vec3f(0.0, 0.0, -1.0), vec3f(1.0, 0.0, 0.0), vec3f(-1.0, 0.0, 0.0))[side];
  let along = select(vec3f(0.0, 0.0, 1.0), vec3f(1.0, 0.0, 0.0), side < 2);
  // 맨 윗켜는 테두리 돌이 그대로 내려온 것이고, 그 밑의 켜는 반 덩이씩 어긋난다
  let row = floor(-hit.y / ${COURSE});
  let seat = s + 0.45 * (row - 2.0 * floor(row * 0.5));
  var stone = vec4f(-100.0, 100.0, 1.0, 0.0);
  for (var i = 0; i < ${MOST_BLOCKS}; i++) {
    let b = POOL_BLOCKS[side * ${MOST_BLOCKS} + i];
    if (seat >= b.x && seat < b.y) { stone = b; }
  }
  let fall = -hit.y - row * ${COURSE};
  let seam = min(min(seat - stone.x, stone.y - seat), min(fall + 1.0 - min(row, 1.0), ${COURSE} - fall));
  let uv = vec2f(s, hit.y) * material.stoneScale;
  // 굴절로 자리가 튀므로 밉은 눈과의 거리로 고른다
  let mip = clamp(log2(length(hit - frame.cameraPosition)) + 0.3, 0.0, 6.0);
  let scan = textureSampleLevel(surfaceTexture, surfaceSampler, uv, mip).xyz;
  let slope = (scan.xy * 2.0 - 1.0) * material.stoneBump;
  // 모서리가 둥글어 이음매 곁은 틈을 본다
  let round = smoothstep(0.03, 0.005, seam);
  let n = normalize(inward + along * slope.x + vec3f(0.0, slope.y, 0.0));
  let tone = vec3f(${PALE.map((v) => (v * 3).toFixed(3)).join(', ')}) * stone.z * vec3f(1.0 + stone.w, 1.0, 1.0 - stone.w);
  var base = textureSampleLevel(mapTexture, mapSampler, uv, mip).rgb * material.stoneTint * tone;
  let gash = crackAt(hit, 0.38, 0.0036 * material.cracks, 0.26, 0.0015).w * step(0.001, material.cracks);
  base *= 1.0 - 0.85 * gash;
  // 물에 잠긴 돌에는 물때와 이끼가 더 짙게 앉는다. 이음매와 바닥 쪽이 먼저다
  let fuzz = grit(hit * 110.0);
  let moss = smoothstep(0.5, 0.72, gritFbm(hit * 1.3) * 0.7 + gritFbm(hit * 9.0) * 0.35 + 0.12 * (1.0 - scan.z) + 0.16 * smoothstep(0.08, 0.0, seam) + 0.25 * smoothstep(-0.1, -0.35, hit.y) + 0.35 * (material.algae - 1.0)) * smoothstep(0.0, 0.3, material.algae);
  base = mix(base, material.moss * (0.3 + 0.9 * fuzz), moss * 0.85);
  // 흠뻑 젖은 돌의 빛깔 (courtyardMaterial.ts의 wetLight와 같은 식)
  base *= 0.26 + 0.6 * base;
  let sky = mix(vec3f(0.19, 0.24, 0.24), vec3f(0.96, 1.12, 1.2), 0.5 + 0.5 * n.y);
  let sun = vec3f(0.84, 0.95, 1.0) * material.sun * max(dot(n, vec3f(${KEY.map((v) => v.toFixed(3)).join(', ')})), 0.0);
  // 꺾인 시선은 물 위보다 벽을 비스듬히 보고 하늘빛이 물속에서 고르게 번지므로, 테두리 돌과 이어져 보이게 두 배로 밝힌다.
  // 물은 깊을수록 붉은 빛부터 삼킨다
  let water = exp(hit.y * vec3f(1.5, 0.7, 0.8));
  return base * (sky * 0.85 + sun + vec3f(0.12, 0.15, 0.14)) * 2.0 * (0.4 + 0.8 * scan.z) * (1.0 - 0.85 * round) * water * material.sky;
}
`;

const SHADER = /* wgsl */ `
#import color, noise

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let world = modelMatrix(v) * vec4f(v.position, 1.0);
  var out: VertexOut;
  out.clip = frame.viewProjection * world;
  out.world = world.xyz;
  return out;
}

${RIPPLES}
const POOL_MIN = vec2f(${POOL.minX.toFixed(2)}, ${POOL.minZ.toFixed(2)});
const POOL_MAX = vec2f(${POOL.maxX.toFixed(2)}, ${POOL.maxZ.toFixed(2)});

// 물 위의 낙엽이 p를 덮은 몫 (높이 \`above\`만큼 위에 뜬 잎을 빛이 오는 쪽으로 올려다본다). 멀리 뜬 잎일수록 흐린 밉으로 읽는다
fn rwLeaves(p: vec2f, above: f32, mip: f32) -> f32 {
  var out = 0.0;
  // 물에서 꺾인 햇빛은 거의 곧추 선다
  let q = p + vec2f(${(KEY[0] / 1.33).toFixed(3)}, ${(KEY[2] / 1.33).toFixed(3)}) * above;
  let home = clamp(vec2i(floor(q - vec2f(${POOL.minX.toFixed(1)}, ${POOL.minZ.toFixed(1)}))), vec2i(0), vec2i(${DRIFT_COLUMNS - 1}, ${DRIFT_ROWS - 1}));
  let first = ${MAX_DRIFT * 2}u + u32(home.y * ${DRIFT_COLUMNS} + home.x) * ${DRIFT_STRIDE / 4}u;
  for (var k = 0u; k < ${DRIFT_STRIDE}u; k++) {
    // 제 1m 칸에 추려 둔 잎만 본다 (빈 자리를 만나면 끝)
    let found = leavesBuffer[first + k / 4u][k % 4u];
    if (found < 0.0 || found >= material.leafCount) { break; }
    let i = u32(found);
    let place = leavesBuffer[i * 2u];
    let d = (q - place.xy) / place.w;
    if (dot(d, d) > 0.6) { continue; }
    let across = vec2f(cos(place.z), sin(place.z));
    let at = vec2f(dot(d, across), dot(d, vec2f(-across.y, across.x))) + 0.5;
    if (any(at < vec2f(0.0)) || any(at > vec2f(1.0))) { continue; }
    let cell = leavesBuffer[i * 2u + 1u].w;
    let uv = (vec2f(cell - 4.0 * floor(cell * 0.25), floor(cell * 0.25)) + clamp(vec2f(at.x, 1.0 - at.y), vec2f(0.03), vec2f(0.97))) * vec2f(0.25, 0.5);
    out = max(out, textureSampleLevel(leafTexture, leafSampler, uv, mip).a);
  }
  return out;
}

${POOL_SIDE}
/// 바닥의 지도: R 진흙, G 이끼, B 수초의 그늘, A 솟음 (objects/pondBed.ts)
fn bedAt(q: vec2f) -> vec4f {
  return textureSampleLevel(bedTexture, bedSampler, (q - POOL_MIN) / (POOL_MAX - POOL_MIN), 0.0);
}
/// 진흙이 자갈 사이를 메운 높이 (자갈의 높이 0~1과 견준다)
fn siltLevel(silt: f32) -> f32 {
  return silt * 1.15 * material.silt - 0.12;
}
/// 가장 깊은 곳에서 잰 바닥의 높이 (m): 넓은 굽이 위에 자갈 하나하나가 솟는다
fn bedHeight(q: vec2f, mip: f32) -> f32 {
  let bed = bedAt(q);
  let stone = textureSampleLevel(pebbleReliefTexture, pebbleReliefSampler, q * PEBBLE, mip).z;
  return bed.a * BED_RISE + max(stone, min(siltLevel(bed.r), 1.0)) * PEBBLE_RISE;
}
const PEBBLE = ${SKINS.pebble.scale.toFixed(4)};
const PEBBLE_RISE = 0.04;
const BED_RISE = ${BED_RISE.toFixed(3)};

/// 바닥에 가라앉은 낙엽: 칸마다 하나씩, (색, 덮은 몫). 네 칸짜리 격자 둘을 어긋나게 겹친다
fn sunkenLeaf(q: vec2f, mip: f32) -> vec4f {
  var out = vec4f(0.0);
  for (var k = 0; k < 2; k++) {
    let cell = 0.34 + 0.13 * f32(k);
    let at = q / cell + f32(k) * 7.3;
    let id = floor(at);
    let h = rwHash(id + f32(k) * 31.0);
    if (h.x > 0.42) { continue; }
    let size = 0.3 + 0.22 * h.y;
    let d = (at - id - 0.5 - (rwHash(id + 5.0).xy - 0.5) * (1.0 - size * 1.3)) / size;
    let turn = h.z * 6.283;
    let w = vec2f(d.x * cos(turn) + d.y * sin(turn), d.y * cos(turn) - d.x * sin(turn)) + 0.5;
    if (any(w < vec2f(0.02)) || any(w > vec2f(0.98))) { continue; }
    let pick = floor(h.y * 7.99);
    let uv = (vec2f(pick - 4.0 * floor(pick * 0.25), floor(pick * 0.25)) + vec2f(w.x, 1.0 - w.y)) * vec2f(0.25, 0.5);
    let leaf = textureSampleLevel(leafTexture, leafSampler, uv, mip);
    let a = smoothstep(0.35, 0.6, leaf.a);
    // 오래 잠긴 잎은 검붉게 삭는다
    out = mix(out, vec4f(leaf.rgb * mix(vec3f(0.5, 0.36, 0.24), vec3f(0.22, 0.17, 0.12), rwHash(id + 9.0).x), 1.0), a);
  }
  return out;
}

/// 못의 바닥: 강자갈, 그 사이를 메운 진흙, 가라앉은 낙엽, 돌과 진흙에 앉은 이끼. hit는 시선이 닿은 자리
fn rwFloor(q: vec2f, path: f32) -> vec3f {
  let mip = clamp(log2(length(vec3f(q.x, 0.0, q.y) - frame.cameraPosition)) + 0.6, 0.0, 6.0);
  let bed = bedAt(q);
  let scan = textureSampleLevel(pebbleReliefTexture, pebbleReliefSampler, q * PEBBLE, mip).xyz;
  // 물때가 앉아 밝은 돌도 눅은 빛이 된다
  let stone = textureSampleLevel(pebbleTexture, pebbleSampler, q * PEBBLE, mip).rgb * vec3f(0.6, 0.57, 0.48);
  let mud = textureSampleLevel(soilTexture, soilSampler, q * 0.9, mip).rgb * vec3f(1.5, 1.4, 1.1) + 0.006;
  let buried = smoothstep(-0.07, 0.07, siltLevel(bed.r) - scan.z);
  var base = mix(stone, mud, buried);
  // 파인 데일수록 하늘이 덜 보인다
  var open = mix(0.35 + 0.75 * scan.z, 0.85, buried);
  var slope = vec2f(scan.x, -scan.y) * 2.0 - vec2f(1.0, -1.0);
  slope *= 1.5 * (1.0 - 0.75 * buried);
  let leaf = sunkenLeaf(q, clamp(mip + 0.5, 0.0, 6.0));
  base = mix(base, leaf.rgb, leaf.a);
  slope *= 1.0 - 0.6 * leaf.a;
  // 이끼는 솟은 돌의 등과 묵은 진흙에 앉아 보풀진다
  let fuzz = grit(vec3f(q * 95.0, 1.0)) * 0.6 + grit(vec3f(q * 230.0, 4.0)) * 0.4;
  let clump = gritFbm(vec3f(q * 7.0, 2.0));
  let e = 0.008;
  let lump = grit(vec3f(q * 34.0, 8.0));
  let rise = vec2f(grit(vec3f((q + vec2f(e, 0.0)) * 34.0, 8.0)), grit(vec3f((q + vec2f(0.0, e)) * 34.0, 8.0))) - lump;
  let green = smoothstep(0.52, 0.74, bed.g * 0.58 + clump * 0.5 + 0.3 * (lump - 0.5) + 0.3 * (0.45 - scan.z) + 0.16 * (fuzz - 0.5) + (material.algae - 1.0) * 0.5) * min(material.algae * 2.0, 1.0) * (1.0 - 0.6 * leaf.a);
  base = mix(base, material.moss * mix(vec3f(0.8, 1.0, 1.0), vec3f(1.9, 1.35, 1.0), smoothstep(0.42, 0.66, gritFbm(vec3f(q * 3.0, 6.0)))) * (0.06 + 0.72 * fuzz + 0.58 * lump), green * 0.92);
  slope = mix(slope, -rise * 5.0, green * 0.8);
  open = mix(open, 0.45 + 0.8 * lump, green * 0.8);
  // 골로 내려가는 비탈의 기울기
  slope += (vec2f(bed.a) - vec2f(bedAt(q + vec2f(0.12, 0.0)).a, bedAt(q + vec2f(0.0, 0.12)).a)) * (BED_RISE / 0.12) * material.depth / ${BED_DEPTH.toFixed(2)};
  let n = normalize(vec3f(slope.x, 1.0, slope.y));
  let sky = mix(vec3f(0.19, 0.24, 0.24), vec3f(0.96, 1.12, 1.2), 0.5 + 0.5 * n.y);
  let sun = vec3f(0.84, 0.95, 1.0) * material.sun * max(dot(n, vec3f(${KEY.map((v) => v.toFixed(3)).join(', ')})), 0.0) * 2.0;
  let water = exp(-path * vec3f(1.9, 0.85, 1.0));
  return base * (sky + sun) * min(open, 1.0) * water * (1.0 - 0.55 * bed.b * material.plants) * material.sky * 2.1;
}

/// 물속의 돌과 수초를 따로 그려 둔 그림 (underwater.ts). 잔잔할 때 꺾여 보이는 모습이라, 물결이 시선을 더 민 만큼만 비켜 읽는다
fn rwPlants(p: vec3f, r: vec3f) -> vec4f {
  let still = refract(normalize(p - frame.cameraPosition), vec3f(0.0, 1.0, 0.0), 0.75);
  let push = (r.xz / max(-r.y, 0.2) - still.xz / max(-still.y, 0.2)) * (material.depth - bedAt(p.xz).a * BED_RISE * material.depth / ${BED_DEPTH.toFixed(2)}) * 0.6;
  let at = clamp(p.xz + push, POOL_MIN, POOL_MAX);
  let clip = frame.viewProjection * vec4f(at.x, 0.0, at.y, 1.0);
  return textureSampleLevel(plantsTexture, plantsSampler, clip.xy / max(clip.w, 1e-3) * vec2f(0.5, -0.5) + 0.5, 0.0);
}

/// 꺾인 시선이 닿는 곳: 솟은 바닥, 또는 그보다 먼저 만나는 못의 옆면. 그 앞에 돌과 수초가 선다
fn rwBelow(p: vec3f, r: vec3f) -> vec3f {
  let fall = max(-r.y, 0.05);
  let down = material.depth / fall;
  let side = (select(POOL_MIN, POOL_MAX, r.xz > vec2f(0.0)) - p.xz) / select(r.xz, vec2f(1e-5), abs(r.xz) < vec2f(1e-5));
  let across = max(min(side.x, side.y), 0.0);
  let most = min(down, across);
  let squash = material.depth / ${BED_DEPTH.toFixed(2)};
  let mip = clamp(log2(length(p - frame.cameraPosition)) + 1.0, 0.0, 6.0);
  // 먼저 자갈을 덮은 매끈한 면까지 내려간다. 비탈이 45도를 넘지 않아, 남은 높이만큼 나아가도 면을 뚫지 않는다
  var t = max(material.depth - (BED_RISE + PEBBLE_RISE) * squash, 0.0) / fall;
  for (var i = 0; i < 9; i++) {
    let q = p + r * t;
    let left = q.y + material.depth - (bedAt(q.xz).a * BED_RISE + PEBBLE_RISE) * squash;
    if (left < 0.004 || t >= most) { break; }
    t += left / (fall + 0.8 * max(squash, 1.0));
  }
  // 거기서부터 자갈의 켜를 잘게 걸어 닿는 자리를 찾는다
  var hitBed = false;
  if (t < most) {
    let stride = min(most - t, PEBBLE_RISE * squash * 2.2 / fall) / 9.0;
    var before = 1.0;
    for (var i = 0; i < 9; i++) {
      t += stride;
      let q = p + r * t;
      let above = q.y + material.depth - bedHeight(q.xz, mip) * squash;
      if (above <= 0.0) {
        t -= stride * above / min(above - before, -1e-5);
        hitBed = true;
        break;
      }
      before = above;
    }
  }
  var color: vec3f;
  if (!hitBed && t >= across - 1e-4) {
    color = rwSide(p + r * across, select(select(0, 1, r.z > 0.0), select(2, 3, r.x > 0.0), side.x < side.y));
  } else {
    let hit = p + r * t;
    // 옆면 가까운 바닥은 그늘진다. 물 위의 낙엽은 바닥에 무른 그림자를 드리운다
    let gap = min(min(hit.x - POOL_MIN.x, POOL_MAX.x - hit.x), min(hit.z - POOL_MIN.y, POOL_MAX.y - hit.z));
    // 깊은 물은 바닥을 삼키고 제 빛깔(떠다니는 티끌에 흩어진 하늘빛)을 낸다
    let haze = vec3f(0.012, 0.042, 0.04) * (1.0 - exp(-max(t - hit.y - 0.3, 0.0) * 1.1)) * material.sky;
    color = haze + rwFloor(hit.xz, t - hit.y) * mix(0.6, 1.0, smoothstep(0.0, 0.5, gap)) * (1.0 - 0.6 * rwLeaves(hit.xz, -hit.y, 4.5)) * (1.0 - 0.6 * min(weedShare(hit.xz), 1.0)) * material.brightness;
  }
  let plant = rwPlants(p, r);
  return color * (1.0 - plant.a) + plant.rgb * material.brightness;
}

${DUCKWEED}
// 둘레가 비친 모습. 튕긴 시선을 뒤집어 물 밑에 그려 둔 안뜰의 한 점으로 보내고, 그 점이 화면의 어디인지 찾아 읽는다.
// 잔잔하면 이 픽셀 그대로이고, 기운 만큼 밀린다. 물 밖(테두리 위)을 읽지 않게 못 안으로 당긴다
fn rwAbove(p: vec3f, d: vec3f) -> vec3f {
  let q = p + vec3f(d.x, -max(d.y, 0.02), d.z) * material.distance;
  let ray = q - frame.cameraPosition;
  let onWater = frame.cameraPosition.xz + ray.xz * (frame.cameraPosition.y / max(-ray.y, 1e-3));
  let kept = clamp(onWater, POOL_MIN + 0.03, POOL_MAX - 0.03);
  let clip = frame.viewProjection * vec4f(kept.x, 0.0, kept.y, 1.0);
  let uv = clip.xy / max(clip.w, 1e-3) * vec2f(0.5, -0.5) + 0.5;
  // 물결이 촘촘한 먼 곳은 이웃 픽셀이 서로 먼 자리를 읽어 지글거린다. 벌어진 만큼 흐린 밉을 읽는다
  let gap = fwidth(uv) * frame.resolution;
  let mip = clamp(log2(max(max(gap.x, gap.y), 1.0)) * 0.6 - 0.3, 0.0, 3.0);
  return sceneColorAt(clamp(uv, vec2f(0.002), vec2f(0.998)), mip).rgb;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let fp = length(fwidth(p.xz));
  let fade = smoothstep(0.55, 0.15, fp * 54.0 / 6.28);
  let hg = rwSplashes(p.xz, fade);
  if (VIEW_HEIGHT) { return vec4f(outputFromLinear(vec3f(0.18 + hg.x * 18.0)), 1.0); }
  let chop = rwChop(p.xz, hg.w, smoothstep(0.5, 0.12, fp * 65.0 / 6.28));
  // 개구리밥은 물결에 실려 밀리고, 덮인 물은 잔물결이 눌린다. 빗방울이 막 지나간 자리는 잠깐 벌어진다
  let carried = p.xz + vec2f(hg.y, hg.z) * 0.014;
  let weed = weedDensity(carried) * (1.0 - 0.45 * clamp(hg.w, 0.0, 1.0) * smoothstep(0.1, 0.5, length(hg.yz)));
  let slope = (vec2f(hg.y, hg.z) * (1.0 - 0.45 * weed) + chop * (1.0 - 0.8 * weed)) * material.strength;
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  if (VIEW_NORMAL) { return vec4f(outputFromLinear(srgbToLinear(n.xzy * vec3f(0.5, -0.5, 0.5) + 0.5)), 1.0); }
  let v = normalize(p - frame.cameraPosition);

  // 굴절: 물 밑의 자갈과 수초와 돌벽
  let refr = refract(v, n, 0.75);
  let below = rwBelow(p, refr);
  if (VIEW_BELOW) { return vec4f(outputFromLinear(below), 1.0); }
  // 반사: 둘레의 담과 나무와 하늘
  let refl = reflect(v, n);
  let above = rwAbove(p, refl);
  if (VIEW_ABOVE) { return vec4f(outputFromLinear(above), 1.0); }

  let c = clamp(dot(n, -v), 0.0, 1.0);
  let fresnel = clamp(0.03 + 0.97 * pow(1.0 - c, 1.7), 0.0, 1.0) * material.reflection;
  if (VIEW_FRESNEL) { return vec4f(outputFromLinear(vec3f(fresnel)), 1.0); }
  var color = mix(below, above, fresnel);
  if (VIEW_MIXED) { return vec4f(outputFromLinear(color), 1.0); }
  // 물에 붙은 낙엽의 둘레는 하늘이 잎에 가려 어둡다
  color *= 1.0 - 0.6 * rwLeaves(p.xz, 0.0, 4.0);
  // 물결 마루에 비치는 밝은 하늘빛 (물결이 있는 곳에만)
  let sun = normalize(vec3f(0.15, 0.8, -0.55));
  let glint = pow(max(dot(refl, sun), 0.0), 24.0) * smoothstep(0.05, 0.35, length(slope));
  color += vec3f(0.9, 1.0, 1.0) * glint * 1.6 * material.reflection;
  if (weed > 0.0) { color = weedOver(color, carried, slope, weed, fp, v, above); }
  return vec4f(outputFromLinear(color), 1.0);
}
`;

/** 못 재질 타입 (이름 `pond.water`) */
export const POND_MATERIAL: MaterialType = {
  name: 'pond.water',
  params: [
    /** 물결이 퍼지는 시계 (초). 닿은 때와 같은 시계 */
    { name: 'clock', type: 'f32', default: 0 },
    /** 가장 큰 물방울의 물결이 퍼지는 거리 (월드) */
    { name: 'reach', type: 'f32', default: 1.0 },
    { name: 'strength', type: 'f32', default: 1.0 },
    /** 잔물결의 세기: 고리가 지나간 자리의 잔파도, 둘째 고리, 고리의 찌그러짐 */
    { name: 'chop', type: 'f32', default: 1.0 },
    { name: 'depth', type: 'f32', default: 0.95 },
    /** 진흙, 물속 이끼, 수초의 양 */
    { name: 'silt', type: 'f32', default: 1 },
    { name: 'algae', type: 'f32', default: 1 },
    { name: 'plants', type: 'f32', default: 1 },
    /** 물 위의 개구리밥이 덮은 몫 */
    { name: 'weed', type: 'f32', default: 1 },
    { name: 'cracks', type: 'f32', default: 1 },
    { name: 'brightness', type: 'f32', default: 0.7 },
    { name: 'reflection', type: 'f32', default: 1.0 },
    /** 비치는 것까지의 거리 (월드): 물결이 비침을 미는 정도 */
    { name: 'distance', type: 'f32', default: 7.0 },
    /** 물 위의 낙엽 수 */
    { name: 'leafCount', type: 'f32', default: 0 },
    { name: 'moss', type: 'vec3f', default: [0.07, 0.42, 0.05] },
    /** 물속 벽의 돌: 테두리 돌과 같은 값 (1m에 그림 몇 장, 노멀의 세기, 색조)과 빛 */
    { name: 'stoneScale', type: 'f32', default: 1 },
    { name: 'stoneBump', type: 'f32', default: 1 },
    { name: 'stoneTint', type: 'vec3f', default: [1, 1, 1] },
    { name: 'sky', type: 'f32', default: 1 },
    { name: 'sun', type: 'f32', default: 0.35 },
  ],
  /** 물속 벽(스캔한 돌의 색과 요철), 낙엽, 바닥의 자갈과 진흙 (`skins.ts`), 바닥의 지도(`pondBed.ts`), 물속의 그림(`underwater.ts`) */
  textures: [
    { name: 'map' },
    { name: 'surface' },
    { name: 'leaf' },
    GRIT_TEXTURE,
    { name: 'pebble' },
    { name: 'pebbleRelief' },
    { name: 'soil' },
    { name: 'bed', sampler: { wrap: 'clamp-to-edge', filter: 'linear' } },
    { name: 'plants', sampler: { wrap: 'clamp-to-edge', filter: 'linear' } },
    { name: 'weed', sampler: { wrap: 'clamp-to-edge', filter: 'linear' } },
  ],
  buffers: ['splashes', 'leaves'],
  /** 기술 페이지의 단계 보기 (`stages.ts`) */
  defines: ['VIEW_HEIGHT', 'VIEW_NORMAL', 'VIEW_BELOW', 'VIEW_ABOVE', 'VIEW_FRESNEL', 'VIEW_MIXED'],
  vertex: ['position'],
  // 뒤집어 그린 안뜰을 읽으려고 반투명 통에 두지만, 섞지 않고 덮는다
  state: { bucket: 'transparent', blend: 'opaque', depthWrite: true, castShadow: false, readsScene: true },
  shader: SHADER,
};
