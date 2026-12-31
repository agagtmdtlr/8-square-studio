import type { MaterialType } from '../../../../lib/render';
import { SHORE_OFFSET } from '../../world';
import { PALM } from './palmGeometry';
import { TERRAIN_WGSL } from './terrain';

/** 야자를 놓는 격자: u 칸 수, v 칸 수, 칸 간격(m), u 시작, v 시작 */
export const PALM_GRID = { cols: 70, rows: 36, spacing: 2.2, u0: -77, v0: 8 } as const;
export const PALM_COUNT = PALM_GRID.cols * PALM_GRID.rows;

/**
 * 야자 재질 (docs/content/tropicalShore.md): 입체 야자(`palmGeometry`) 한 그루를 `Mesh.instanceCount`만큼 그린다.
 * 그루의 자리·키·방향은 꼭짓점 셰이더가 `instanceIndex`의 해시로 짓고, 숲 언덕 위(높이가 있는 곳, 길 밖)가 아니면 화면 밖으로 접는다.
 * 잎살 빗살은 조각 셰이더가 `discard`로 파낸다. 해 쪽 잎과 잎 끝은 금빛이다.
 */
const SHADER = /* wgsl */ `
#import color, noise
${TERRAIN_WGSL}

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) tag: vec4f,
  @location(2) tone: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  let id = v.instanceIndex;
  let cols = ${PALM_GRID.cols}u;
  let ci = f32(id % cols);
  let ri = f32(id / cols);
  let a = rsHash(vec2f(ci, ri) * 1.7 + 3.1);
  let b = rsHash(vec2f(ci, ri) * 0.9 + 11.0);
  let cu = ${PALM_GRID.u0.toFixed(1)} + (ci + 0.1 + 0.8 * a.x) * ${PALM_GRID.spacing.toFixed(2)};
  let cv = ${PALM_GRID.v0.toFixed(1)} + (ri + 0.1 + 0.8 * a.y) * ${PALM_GRID.spacing.toFixed(2)};
  let w = cv - ${SHORE_OFFSET.toFixed(1)};
  let cx = cu * SH_COS + w * SH_SIN;
  let cz = -cu * SH_SIN + w * SH_COS;
  let ground = rsHeight(vec2f(cx, cz));
  // 카메라 시작 자리에서 먼 정도로 크기를 가른다: 앞쪽은 크고 또렷하게 드문드문, 뒤쪽은 작고 촘촘하게
  let far = smoothstep(32.0, 125.0, distance(vec3f(cx, ground, cz), vec3f(48.0, 62.0, 46.0)));
  let depthSize = mix(1.15, 0.42, far);
  var ok = ground > 2.0 && a.z > 0.05 + 0.8 * (1.0 - far) * (1.0 - far);
  if (abs(cu - rsLane(cv)) < 3.6 && cv < 84.0) { ok = false; }
  if (!ok) {
    out.clip = vec4f(2.0, 2.0, 2.0, 1.0);
    out.world = vec3f(0.0);
    out.tag = vec4f(0.0);
    out.tone = 0.0;
    return out;
  }
  let size = depthSize * (0.72 + 0.5 * b.x);
  let spin = b.y * 6.2831853;
  let c = vertexColor(v);
  let p = v.position;
  let sway = sin(frame.time * 0.9 + a.x * 20.0) * 0.045 * select(0.0, 1.0, c.a > 0.5) * c.g;
  let xr = (p.x + sway * 4.0) * cos(spin) - p.z * sin(spin);
  let zr = (p.x + sway * 4.0) * sin(spin) + p.z * cos(spin);
  let world = vec3f(cx, ground - 0.5, cz) + vec3f(xr, p.y, zr) * size;
  out.clip = frame.viewProjection * vec4f(world, 1.0);
  out.world = world;
  out.tag = vec4f(c.r * 6.2831853 + spin, c.g, c.b, c.a);
  out.tone = b.z;
  return out;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let az = input.tag.x;
  let s = input.tag.y;
  let k = input.tag.z;
  let frond = input.tag.w > 0.5;
  var col: vec3f;
  if (!frond) {
    // 줄기: 마디 무늬가 있는 갈색
    let ring = 0.78 + 0.3 * sin(s * 70.0);
    col = vec3f(0.17, 0.14, 0.1) * ring * (0.7 + 0.5 * input.tone);
    return vec4f(outputFromSrgb(col), 1.0);
  }
  let ka = abs(k);
  // 잎살 빗살: 가운데 줄은 남기고 양쪽을 비스듬한 이빨로 파낸다
  let tooth = fract(s * 24.0 - ka * 2.0);
  if (ka > 0.1 && tooth > 0.62 * (1.0 - 0.45 * ka) && !VIEW_RIBBON) { discard; }
  if (s > 0.985) { discard; }
  let sunAz = -0.9;
  let lit = 0.5 + 0.5 * cos(az - sunAz);
  let dark = material.forest * (0.7 + 0.8 * input.tone);
  var leaf = mix(dark, material.frond * (0.8 + 0.5 * lit), 0.35 + 0.65 * lit);
  let tip = smoothstep(0.42, 0.95, s);
  // 금빛은 해 쪽 잎 일부(방위 해시)의 가는 줄과 잎 가장자리 윤곽에만 얹는다
  let gilded = step(0.5, fract(az * 2.7 + input.tone * 5.0)) * lit;
  leaf = mix(leaf, material.gold * (0.6 + 0.4 * lit), tip * gilded * 0.7 * smoothstep(0.1, 0.5, ka));
  leaf = mix(leaf, material.gold * (0.5 + 0.5 * lit), smoothstep(0.7, 1.0, ka) * lit * 0.55 * smoothstep(0.2, 0.7, s));
  col = leaf * (0.75 + 0.4 * (1.0 - s * 0.4));
  return vec4f(outputFromSrgb(clamp(col, vec3f(0.0), vec3f(1.0))), 1.0);
}
`;

/** 야자 재질 타입 (이름 `shore.palm`). 값은 땅 재질과 같은 이름을 쓴다 */
export const PALM_MATERIAL: MaterialType = {
  name: 'shore.palm',
  params: [
    { name: 'hill', type: 'f32', default: 1 },
    { name: 'forest', type: 'vec3f', default: [0.035, 0.06, 0.035] },
    { name: 'frond', type: 'vec3f', default: [0.09, 0.15, 0.07] },
    { name: 'gold', type: 'vec3f', default: [0.78, 0.62, 0.28] },
  ],
  vertex: ['position', 'color'],
  /** 기술 페이지의 단계 보기: 잎살을 파내지 않은 리본 */
  defines: ['VIEW_RIBBON'],
  state: () => ({ bucket: 'cutout', cull: 'none' }),
  shader: SHADER,
};

/** 한 그루의 키(m) 기준 (테스트용) */
export const PALM_HEIGHT = PALM.height;
