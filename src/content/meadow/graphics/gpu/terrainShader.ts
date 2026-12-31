import { FOLD_DIRECTION, MEADOW } from '../../objects/meadowTerrain';
import { ROAD } from '../../objects/poleLine';

/** 수를 WGSL 실수 글로 */
export const f = (n: number): string => {
  const s = `${n}`;
  return /[.e]/.test(s) ? s : `${s}.0`;
};

const waves = (list: readonly (readonly [number, number, number, number])[], scale = ''): string =>
  list.map(([amplitude, kx, kz, phase]) => `h = h + ${scale}sin(p.x * ${f(kx)} + p.y * ${f(kz)} + ${f(phase)}) * ${f(amplitude)};`).join('\n  ');

const { bowl, fold, farRange, curvature } = MEADOW;

/** 길이 지나는 몫 0~1 (`objects/poleLine.ts`의 `roadAcross`와 같은 식) */
export const ROAD_SHAPE = /* wgsl */ `
fn landRoad(p: vec2f) -> f32 {
  let dir = vec2f(${f(FOLD_DIRECTION[0])}, ${f(FOLD_DIRECTION[1])});
  let u = dot(p, dir);
  let v = p.y * dir.x - p.x * dir.y - (${f(ROAD.offset)}${ROAD.bends.map(([w, k, phase]) => ` + ${f(w)} * sin(u * ${f(k)} + ${f(phase)})`).join('')});
  let ragged = valueNoise2(p * 0.9) * 0.9;
  // 바퀴 자국 둘 사이에는 풀이 남는다
  let middle = 1.0 - smoothstep(0.15, 0.7, abs(v) + ragged * 0.4);
  return (1.0 - smoothstep(${f(ROAD.halfWidth - 0.9)}, ${f(ROAD.halfWidth + 0.5)}, abs(v) + ragged - 0.45)) * (1.0 - middle * 0.75);
}
`;

/** 땅 높이와 땅 위의 점 (CPU `objects/meadowTerrain.ts`의 `meadowPoint`와 같은 식) */
export const TERRAIN = /* wgsl */ `
const MEADOW_CURVATURE = ${f(curvature)};
const FOLD_DIR = vec2f(${f(FOLD_DIRECTION[0])}, ${f(FOLD_DIRECTION[1])});

struct LandPoint {
  position: vec3f,
  up: vec3f,
}

fn landBowl(r: f32) -> vec2f {
  let d = max(r - ${f(bowl.start)}, 0.0);
  let k = 1.0 + d / ${f(bowl.width)};
  return vec2f(${f(bowl.bend / 2)} * d * d / k, ${f(bowl.bend / 2)} * d * (2.0 + d / ${f(bowl.width)}) / (k * k));
}

fn landRelief(p: vec2f) -> f32 {
  var h = 0.0;
  ${waves(MEADOW.waves)}
  let far = smoothstep(${f(farRange[0])}, ${f(farRange[1])}, length(p));
  ${waves(MEADOW.farWaves, 'far * ')}
  return h;
}

fn landOnSphere(p: vec2f, h: f32) -> vec3f {
  let R = MEADOW_CURVATURE;
  let q = dot(p, p) / (R * R);
  let s = sqrt(max(1.0 - q, 0.0));
  return vec3f(p.x * (h / R + 1.0), h * s - q * R / (s + 1.0), p.y * (h / R + 1.0));
}

// 수평 좌표 p의 땅 위의 점을 땅에 수직으로 lift만큼 띄운 자리와 땅의 위쪽 (굴곡의 기울기는 빼고)
fn landPoint(p: vec2f, lift: f32) -> LandPoint {
  let u = dot(p, FOLD_DIR);
  let h = landRelief(p) + lift;
  let flat = landOnSphere(p, h + landBowl(length(p)).x);
  let flatUp = normalize(vec3f(flat.x, flat.y + MEADOW_CURVATURE, flat.z));
  if (u <= ${f(fold.start)}) {
    return LandPoint(flat, flatUp);
  }
  let v = p.y * FOLD_DIR.x - p.x * FOLD_DIR.y;
  let line = FOLD_DIR * ${f(fold.start)} + vec2f(-FOLD_DIR.y, FOLD_DIR.x) * v;
  let r = length(line);
  let bowl = landBowl(r);
  let base = landOnSphere(line, bowl.x);
  let a0 = atan((bowl.y - r / MEADOW_CURVATURE) * ${f(fold.start)} / r);
  let open = smoothstep(${f(fold.across[0])}, ${f(fold.across[1])}, abs(v));
  let R = mix(${f(fold.radius[0])}, ${f(fold.radius[1])}, open);
  let a1 = mix(${f(fold.angle[0])}, ${f(fold.angle[1])}, open);
  let s = u - ${f(fold.start)};
  let a = min(a0 + s / R, a1);
  let rest = max(s - (a1 - a0) * R, 0.0);
  let along = R * (sin(a) - sin(a0)) + rest * cos(a) - h * sin(a);
  let rise = R * (cos(a0) - cos(a)) + rest * sin(a) + h * cos(a);
  let k = smoothstep(0.0, ${f(fold.blend)}, s);
  let curled = vec3f(base.x + FOLD_DIR.x * along, base.y + rise, base.z + FOLD_DIR.y * along);
  return LandPoint(mix(flat, curled, k), normalize(mix(flatUp, vec3f(-FOLD_DIR.x * sin(a), cos(a), -FOLD_DIR.y * sin(a)), k)));
}
`;
