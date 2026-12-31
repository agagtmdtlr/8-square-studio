import type { MaterialType } from '../../../../lib/render';
import { SPLASH_SLOTS } from './rainSplashes';

/**
 * 빗방울 물결이 퍼지는 얕은 못 (docs/content/ripplePond.md). 판 하나를 이 재질로 그린다.
 * 물결 높이를 빗줄기 파티클이 물에 닿은 자리마다 퍼지는 고리의 합으로 구하고(`RainSplashes`가 모은 닿은 자리·때), 그 기울기로 법선을 만들어
 * 물 밑 이끼 타일(굴절)과 맞은편 흰 타일 벽·나무(반사)를 프레넬로 섞는다. 둘 다 이 셰이더 안의 식이라 텍스처·리소스가 없다.
 * 시간은 재질 값 `clock`(콘텐츠 시계).
 */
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

fn rwHash(p: vec2f) -> vec3f {
  var q = fract(vec3f(p.xyx) * vec3f(0.1031, 0.1030, 0.0973));
  q += dot(q, q.yxz + 33.33);
  return fract((q.xxy + q.yzz) * q.zyx);
}

// 빗줄기가 닿은 자리마다 퍼지는 고리의 합. (높이, 기울기 x, 기울기 z)를 돌려준다.
// 닿은 자리와 때는 \`splashesBuffer\`(파티클이 닿은 자리, 기능 \`RainSplashes\`)에서 온다. 고리는 퍼져 나가는 앞(behind = 0) 뒤로만 남고
// 점점 흐려진다. 기울기는 식을 그대로 미분한 값이다
fn rwSplashes(p: vec2f, fade: f32) -> vec3f {
  var out = vec3f(0.0);
  for (var i = 0u; i < ${SPLASH_SLOTS}u; i++) {
    let s = splashesBuffer[i];
    if (s.w < 0.5) { continue; }
    let age = material.clock - s.z;
    if (age < 0.0) { continue; }
    // 물방울마다 크기가 조금씩 다르다
    let size = 0.65 + 0.7 * rwHash(s.xy).x;
    let life = 1.2 + 0.9 * size;
    if (age > life) { continue; }
    let delta = p - s.xy;
    let reach = size * material.reach;
    let dist = max(length(delta), 1e-4);
    let behind = age * reach / life - dist;
    if (behind < 0.0) { continue; }
    let freq = 54.0 / sqrt(size);
    let decay = 3.2;
    let k = 1.0 - age / life;
    let a = 0.018 * size * k * k * fade;
    let x = clamp(behind / 0.012, 0.0, 1.0);
    let sm = x * x * (3.0 - 2.0 * x);
    let ds = 6.0 * x * (1.0 - x) / 0.012;
    let e = exp(-behind * decay);
    let packet = sm * e;
    let dpacket = e * (ds - decay * sm);
    let wave = sin(freq * behind);
    let dwave = freq * cos(freq * behind);
    let dh = a * (dpacket * wave + packet * dwave);
    out += vec3f(a * packet * wave, -dh * delta.x / dist, -dh * delta.y / dist);
  }
  return out;
}

// 물 밑 이끼 낀 타일 (살짝 비튼 격자, 칸마다 다른 초록·누런 돌)
fn rwFloor(q: vec2f) -> vec3f {
  let a = 0.38;
  let p = vec2f(q.x * cos(a) - q.y * sin(a), q.x * sin(a) + q.y * cos(a)) / material.tileSize;
  let id = floor(p);
  let f = fract(p) - 0.5;
  let edge = max(abs(f.x), abs(f.y));
  let grout = smoothstep(0.455, 0.495, edge);
  let h = rwHash(id);
  let moss = material.moss;
  var col = moss * (0.55 + 0.7 * h.x);
  col = mix(col, vec3f(0.55, 0.5, 0.16) * (0.5 + 0.5 * h.y), step(0.86, h.z) * 0.85);
  let grain = fbm3(vec3f(p * 6.0, h.x * 9.0));
  col *= 0.65 + 0.7 * grain;
  return mix(col, moss * 0.06, grout);
}

// 맞은편 흰 타일 벽과 그 앞의 나무 (반사로만 보인다). 방향 \`d\`는 월드, 물 위 점 \`p\`에서 나간다
fn rwSurroundings(p: vec3f, d: vec3f) -> vec3f {
  let sky = vec3f(0.86, 0.9, 0.88) * material.sky;
  if (d.y <= 0.001) { return sky * 0.6; }
  let wallZ = -14.0;
  if (d.z > -0.001) { return sky; }
  let t = (wallZ - p.z) / d.z;
  if (t < 0.0) { return sky; }
  let hit = p + d * t;
  let wallTop = 9.0;
  if (hit.y > wallTop) { return sky; }
  var col = vec3f(0.78, 0.82, 0.8) * material.sky;
  // 흰 타일 줄눈
  let g = abs(fract(hit.xy / 1.4) - 0.5);
  col *= 1.0 - 0.1 * smoothstep(0.455, 0.49, max(g.x, g.y));
  col *= 0.92 + 0.14 * smoothstep(0.0, wallTop, hit.y);
  // 나무: 아래가 굵고 위로 가늘어지며 일렁이는 짙은 초록
  let sway = sin(hit.y * 1.3 + frame.time * 0.5) * 0.25 + (fbm3(vec3f(hit.y * 0.9, 3.0, 1.0)) - 0.5) * 1.2;
  let width = mix(1.5, 0.28, clamp(hit.y / wallTop, 0.0, 1.0)) * (0.7 + 0.6 * fbm3(vec3f(hit.xy * 1.6, 5.0)));
  let dx = hit.x - (material.treeX + sway);
  let tree = smoothstep(width, width * 0.55, abs(dx));
  col = mix(col, material.leaf * (0.5 + 0.8 * fbm3(vec3f(hit.xy * 3.0, 9.0))), tree);
  return col;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let p = input.world;
  let fp = length(fwidth(p.xz));
  let fade = smoothstep(0.55, 0.15, fp * 54.0 / 6.28);
  let hg = rwSplashes(p.xz, fade);
  if (VIEW_HEIGHT) { return vec4f(outputFromLinear(vec3f(0.18 + hg.x * 18.0)), 1.0); }
  let slope = vec2f(hg.y, hg.z) * material.strength;
  let n = normalize(vec3f(-slope.x, 1.0, -slope.y));
  if (VIEW_NORMAL) { return vec4f(outputFromLinear(srgbToLinear(n.xzy * vec3f(0.5, -0.5, 0.5) + 0.5)), 1.0); }
  let v = normalize(p - frame.cameraPosition);

  // 굴절: 물 밑 타일
  let refr = refract(v, n, 0.75);
  let floorHit = p + refr * (material.depth / max(-refr.y, 0.05));
  var below = rwFloor(floorHit.xz);
  below *= vec3f(0.85, 1.0, 0.8) * material.brightness;
  if (VIEW_BELOW) { return vec4f(outputFromLinear(below), 1.0); }
  // 반사: 맞은편 벽과 나무
  let refl = reflect(v, n);
  let above = rwSurroundings(p, refl);
  if (VIEW_ABOVE) { return vec4f(outputFromLinear(above), 1.0); }

  let c = clamp(dot(n, -v), 0.0, 1.0);
  let fresnel = clamp(0.03 + 0.97 * pow(1.0 - c, 1.7), 0.0, 1.0) * material.reflection;
  if (VIEW_FRESNEL) { return vec4f(outputFromLinear(vec3f(fresnel)), 1.0); }
  var color = mix(below, above, fresnel);
  if (VIEW_MIXED) { return vec4f(outputFromLinear(color), 1.0); }
  // 물결 마루에 비치는 밝은 하늘빛 (물결이 있는 곳에만)
  let sun = normalize(vec3f(0.15, 0.8, -0.55));
  let glint = pow(max(dot(refl, sun), 0.0), 24.0) * smoothstep(0.03, 0.3, length(slope));
  color += vec3f(0.95, 1.0, 0.95) * glint * 1.6 * material.reflection;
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
    { name: 'depth', type: 'f32', default: 0.35 },
    { name: 'tileSize', type: 'f32', default: 0.55 },
    { name: 'brightness', type: 'f32', default: 0.7 },
    { name: 'reflection', type: 'f32', default: 1.0 },
    { name: 'sky', type: 'f32', default: 1.0 },
    { name: 'treeX', type: 'f32', default: 1.2 },
    { name: 'moss', type: 'vec3f', default: [0.07, 0.42, 0.05] },
    { name: 'leaf', type: 'vec3f', default: [0.03, 0.2, 0.03] },
  ],
  buffers: ['splashes'],
  /** 기술 페이지의 단계 보기 (`stages.ts`) */
  defines: ['VIEW_HEIGHT', 'VIEW_NORMAL', 'VIEW_BELOW', 'VIEW_ABOVE', 'VIEW_FRESNEL', 'VIEW_MIXED'],
  vertex: ['position'],
  shader: SHADER,
};
