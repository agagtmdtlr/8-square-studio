import type { Material } from '../../../../lib/scene';
import { FOLD_DIRECTION } from '../../objects/meadowTerrain';
import { TUNED } from '../../tuning';
import { f } from './terrainShader';

/** 공기 값: 초원의 모든 재질이 같은 이름으로 갖는다 (`setAir`가 넣는다). 하늘·땅·풀·텔레비전·거인이 같은 공기에 잠긴다 */
export const AIR_PARAMS = [
  { name: 'airGlow', type: 'vec3f' },
  { name: 'airMist', type: 'f32' },
  { name: 'airZenith', type: 'vec3f' },
  { name: 'airTime', type: 'f32' },
  { name: 'airCeiling', type: 'vec2f', default: [200, 520] },
] as const;

/** 튜닝 `air`의 값을 재질에 넣는다 */
export function setAir(material: Material, time: number): Material {
  const air = TUNED.air;
  return material.set('airGlow', air.glow).set('airMist', air.mist).set('airZenith', air.zenith).set('airCeiling', air.ceiling).set('airTime', time * air.cloudSpeed);
}

/** 렌더링 단계 보기(`stages.ts`)에서 켜는 변형: 공기 없이, 법선, 잔디 격자, 돌풍 */
export const MEADOW_VIEWS = ['VIEW_CLEAR', 'VIEW_NORMAL', 'VIEW_RING', 'VIEW_GUST'] as const;

/**
 * 초원의 음영과 공기 (WGSL). 색은 화면 값(sRGB)에서 섞는다.
 * 안개는 셋을 곱한다: 거리만큼 짙어지는 연무(`frame.fog.y`가 길이), 낮은 곳에 고인 물안개, 말려 올라간 땅을 삼키는 구름.
 * 안개 색은 그 방향의 하늘색이라 먼 것은 뒤의 하늘로 녹는다.
 */
export const MEADOW_SHADING = /* wgsl */ `#import color, hash, noise
const MEADOW_PI = ${f(Math.PI)};
// 지평선이 밝게 트인 쪽: 땅이 말려 올라간 쪽의 반대
const GLOW_DIR = vec2f(${f(-FOLD_DIRECTION[0])}, ${f(-FOLD_DIRECTION[1])});

fn meadowSoftDiffuse(x: f32) -> f32 {
  return smoothstep(-0.12, 0.9, x);
}

// 흐린 날 빛을 받는 음영 (선형)
fn meadowLit(albedo: vec3f, n: vec3f) -> vec3f {
  let ambient = mix(frame.groundColor, frame.skyColor, n.y * 0.5 + 0.5);
  return albedo * (frame.lightColor / MEADOW_PI * meadowSoftDiffuse(dot(n, frame.lightDirection)) + ambient);
}

// 구름의 짙고 옅음 (1 보통). 말려 올라간 쪽으로 결이 길게 흐른다
fn airCloud(dir: vec3f) -> f32 {
  let p = dir.xz / (max(dir.y, 0.0) + 0.22);
  let q = vec2f(dot(p, GLOW_DIR), p.x * GLOW_DIR.y - p.y * GLOW_DIR.x);
  let warp = fbm2(q * vec2f(0.55, 0.9) + vec2f(material.airTime * 0.6, 0.0));
  let n = fbm2(q * vec2f(0.8, 1.9) + warp * 2.2 + vec2f(material.airTime, 3.0));
  return mix(1.0, 0.62 + n * 0.86, smoothstep(-0.02, 0.22, dir.y));
}

// 방향 dir의 하늘색 (구름 결 빼고, sRGB)
fn airSky(dir: vec3f) -> vec3f {
  let flat = dir.xz / max(length(dir.xz), 1e-4);
  let open = pow(clamp(dot(flat, GLOW_DIR) * 0.5 + 0.5, 0.0, 1.0), 1.6) * 0.75 + 0.25;
  let low = exp(-max(dir.y, 0.0) * 5.5);
  let base = mix(frame.background, frame.background * material.airZenith, smoothstep(0.0, 0.75, dir.y));
  return base + material.airGlow * (low * open);
}

fn airFog(world: vec3f) -> f32 {
  let d = length(world - frame.cameraPosition);
  let haze = exp(-d / max(frame.fog.y, 1.0));
  let pool = 1.0 - material.airMist * (1.0 - exp(-d / 60.0)) * exp(-max(world.y + 4.0, 0.0) / 5.5);
  let cover = smoothstep(material.airCeiling.x, material.airCeiling.y, world.y);
  return 1.0 - haze * pool * (1.0 - cover);
}

// 선형 색을 톤 매핑해 sRGB로 만들고 공기와 섞어 낸다
fn meadowFinish(color: vec3f, world: vec3f, fogScale: f32) -> vec4f {
  if (VIEW_CLEAR) {
    return vec4f(outputFromSrgb(toDisplay(color)), 1.0);
  }
  let air = airSky(normalize(world - frame.cameraPosition));
  return vec4f(outputFromSrgb(mix(toDisplay(color), air, airFog(world) * fogScale)), 1.0);
}

// 화면 출력값(sRGB)을 낸다
fn meadowEmit(srgb: vec3f, alpha: f32) -> vec4f {
  return vec4f(outputFromSrgb(srgb), alpha);
}

fn rotateByQuat(q: vec4f, v: vec3f) -> vec3f {
  return v + cross(q.xyz, cross(q.xyz, v) + v * q.w) * 2.0;
}
`;
