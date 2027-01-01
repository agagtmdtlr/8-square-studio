import type { MaterialType } from '../../../../lib/render';
import { WALL } from '../../objects/layout';
import { COMMON, PARAMS, SKIN_PARAMS, SKIN_TEXTURES, WET_SURFACE } from './courtyardMaterial';
import { RIPPLES } from './pondMaterial';

const f = (v: number) => v.toFixed(3);

/**
 * 비에 젖은 바닥돌과 얕은 웅덩이 (`pond.ground`, docs/content/ripplePond.md "젖은 바닥").
 * 바닥은 물 높이(y = 0)에 있어, 못을 위해 뒤집어 그려 둔 안뜰이 그대로 이 바닥의 거울상이다. 그 그림을 읽어 (`readsScene`) 웅덩이에는 또렷하게,
 * 젖은 돌에는 흐리게 비춘다. 물은 낮은 곳(넓은 기복)과 스캔 높이가 낮은 이음매부터 차고, 빗줄기가 닿은 자리의 물결은 못과 같은 버퍼에서 온다.
 */
const SHADER = /* wgsl */ `${COMMON}${WET_SURFACE}${RIPPLES}
struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.world = v.position;
  out.clip = frame.viewProjection * vec4f(v.position, 1.0);
  return out;
}

/// 바닥에 비친 안뜰: 기운 만큼 밀린 자리를, 거친 만큼 흐린 밉으로 읽는다
fn mirrorAt(p: vec3f, d: vec3f, rough: f32) -> vec3f {
  let q = p + vec3f(d.x, -max(d.y, 0.02), d.z) * 4.0;
  let ray = q - frame.cameraPosition;
  let at = frame.cameraPosition.xz + ray.xz * (frame.cameraPosition.y / max(-ray.y, 1e-3));
  let kept = clamp(at, vec2f(${f(WALL.minX + 0.05)}, ${f(WALL.minZ + 0.05)}), vec2f(${f(WALL.maxX - 0.05)}, ${f(WALL.maxZ - 0.05)}));
  let clip = frame.viewProjection * vec4f(kept.x, 0.0, kept.y, 1.0);
  let uv = clip.xy / max(clip.w, 1e-3) * vec2f(0.5, -0.5) + 0.5;
  return sceneColorAt(clamp(uv, vec2f(0.002), vec2f(0.998)), rough * 8.0);
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let dx = dpdx(p);
  let dy = dpdy(p);
  let up = vec3f(0.0, 1.0, 0.0);
  let scan = scanAt(p, up, dx, dy);
  let blotch = fbm3(p * 1.3);
  let open = openness(p, up) * (0.5 + 0.6 * scan.height);
  let wet = clamp(material.wet * (1.0 - 0.75 * sheltered(p)), 0.0, 1.0);

  // 물 높이: 넓은 기복의 낮은 곳일수록 높고, 그림의 높이만큼 돌이 솟는다 (양수면 잠겼다)
  let basin = fbm3(vec3f(p.xz * 0.75, 3.0));
  let level = (basin - 0.66 + 0.5 * material.puddles) * 5.0 * wet;
  let deep = level - (scan.height - 0.5) * 0.45;
  let water = smoothstep(0.0, 0.1, deep) * step(0.02, material.puddles);
  let film = wet * max(water, 0.55 * smoothstep(0.7, 0.25, scan.height + 0.6 * (blotch - 0.5)));

  var slope = vec2f(0.0);
  let fine = length(dx) + length(dy);
  if (film > 0.02) { slope += drizzle(p.xz, 0.13) * film * 0.25 * smoothstep(0.014, 0.005, fine); }
  if (water > 0.01) {
    let ring = rwSplashes(p.xz, smoothstep(0.03, 0.008, fine));
    slope += (ring.yz * 0.7 + rwChop(p.xz, ring.w * 0.6, smoothstep(0.03, 0.008, fine)) * 0.5) * water;
  }
  let bumpy = normalize(mix(scan.normal, up, water * 0.6));
  let still = normalize(mix(scan.normal, up, max(water, film * 0.4)));
  let n = normalize(still + vec3f(-slope.x, 0.0, -slope.y));

  var base = scan.color * material.tint;
  base = mix(base, vec3f(0.07, 0.12, 0.035) * (0.5 + scan.height), smoothstep(0.5, 0.75, blotch) * 0.55);
  // 고인 물은 흙빛이 돌고 깊을수록 바닥이 흐리다
  base = mix(base, vec3f(0.05, 0.055, 0.035), water * (1.0 - exp(-max(deep, 0.0) * 1.6)) * 0.6);

  let v = normalize(p - frame.cameraPosition);
  let rough = mix(0.5, 0.0, max(water, film * 0.7));
  let r = reflect(v, n);
  // 잔 요철마다 하늘을 조금씩 되비추는 젖은 돌의 윤기
  let sheen = vec3f(0.6, 0.68, 0.68) * material.sky * smoothstep(0.35, 0.95, r.y) * (1.0 - water) * 0.5;
  let reflected = mirrorAt(p, r, rough) * 1.15 + sheen;
  return vec4f(outputFromLinear(wetLight(p, base, n, bumpy, keyFor(up), mix(scan.lit, 1.0, water * 0.5) * sunAt(p, up, 8, 4.5), wet, max(film, water), open, reflected)), 1.0);
}
`;

/** 바닥 재질 타입 (이름 `pond.ground`) */
export const GROUND_MATERIAL: MaterialType = {
  name: 'pond.ground',
  params: [
    ...PARAMS,
    ...SKIN_PARAMS,
    { name: 'reach', type: 'f32', default: 1 },
    { name: 'chop', type: 'f32', default: 1 },
    /** 고인 물의 양 (0이면 웅덩이가 없다) */
    { name: 'puddles', type: 'f32', default: 0.5 },
  ],
  textures: SKIN_TEXTURES,
  buffers: ['splashes'],
  vertex: ['position'],
  state: { bucket: 'transparent', blend: 'opaque', depthWrite: true, castShadow: false, readsScene: true },
  shader: SHADER,
};
