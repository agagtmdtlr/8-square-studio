import type { MaterialType } from '../../../../lib/render';
import { CAUSTICS, FIELD_READ_WGSL } from './waterSim.wgsl';

/**
 * 네모난 바다를 그리는 재질 (docs/content/squareSea.md "그리기"). 화면 전체 판 하나에서 픽셀마다 시선을 수조 좌표로 옮겨
 * 물의 밀도 칸을 따라가며(ray marching) 수면을 찾고, 만날 때마다 꺾고 비춘다. 타일 바닥·유리·배경은 식으로 그려 리소스가 없다.
 */
const SHADER = /* wgsl */ `
#import color, tone

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) ndc: vec2f,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  var out: VertexOut;
  out.clip = vec4f(v.position.xy, 0.9999, 1.0);
  out.ndc = v.position.xy;
  return out;
}
${FIELD_READ_WGSL}
const SLAB = 0.07;
const GROUND = -0.42;

fn toTank(v: vec3f) -> vec3f {
  return vec3f(dot(v, material.axisX), dot(v, material.axisY), dot(v, material.axisZ));
}

fn toWorld(v: vec3f) -> vec3f {
  return material.axisX * v.x + material.axisY * v.y + material.axisZ * v.z;
}

/// 배경 빛 (월드 방향). \`lamps\`면 물에 비치는 조명과 해까지
fn backdrop(d: vec3f, lamps: bool) -> vec3f {
  var col = mix(material.skyLow, material.skyHigh, smoothstep(-0.05, 0.75, d.y));
  if (lamps && d.y > 0.02) {
    // 머리 위 네모난 조명 넷 (창살 사이로 나뉜다)
    let q = d.xz / d.y - vec2f(-0.35, -0.55);
    let pane = smoothstep(vec2f(0.62), vec2f(0.54), abs(q)) * smoothstep(vec2f(0.02), vec2f(0.05), abs(q));
    col += vec3f(1.0, 0.97, 0.92) * material.softbox * pane.x * pane.y;
    col += material.sunColor * 30.0 * pow(max(dot(d, material.sun), 0.0), 900.0);
  }
  return col;
}

/// 수조 밖: 이음매 없는 바닥과 배경 (월드)
fn studio(p: vec3f, d: vec3f) -> vec3f {
  if (d.y > -1e-3) { return backdrop(d, false); }
  let hit = p + d * ((GROUND - p.y) / d.y);
  let far = length(hit.xz);
  let ground = mix(material.skyLow * 0.98, backdrop(d, false), smoothstep(3.0, 9.0, far));
  // 떠 있는 수조의 그림자: 해의 반대쪽으로 밀린 둥근 네모
  let slide = material.sun.xz / max(material.sun.y, 0.2) * GROUND;
  let local = abs(hit.xz - material.center.xz - slide) - TANK_MAX.xz + 0.12;
  let off = length(max(local, vec2f(0.0))) + min(max(local.x, local.y), 0.0);
  let shade = smoothstep(0.42, -0.3, off);
  return ground * mix(vec3f(1.0), vec3f(0.56, 0.6, 0.68), shade);
}

fn floorLightAt(p: vec2f) -> f32 {
  let size = TANK_MAX.xz - TANK_MIN.xz;
  let map = vec2i(${CAUSTICS[0]}, ${CAUSTICS[1]});
  let q = clamp((p - TANK_MIN.xz) / size * vec2f(map) - 0.5, vec2f(0.0), vec2f(map - 1));
  let c = vec2i(q);
  let n = min(c + 1, map - 1);
  let t = q - vec2f(c);
  let low = mix(floorLightBuffer[c.x + map.x * c.y].x, floorLightBuffer[n.x + map.x * c.y].x, t.x);
  let high = mix(floorLightBuffer[c.x + map.x * n.y].x, floorLightBuffer[n.x + map.x * n.y].x, t.x);
  return mix(low, high, t.y);
}

/// 타일 바닥 (수조 좌표)
fn tiles(p: vec2f, blur: f32) -> vec3f {
  let q = p / 0.14;
  let f = abs(fract(q) - 0.5);
  let soft = clamp(blur / 0.14, 0.004, 0.3);
  let line = smoothstep(0.47 - soft, 0.47 + soft, max(f.x, f.y));
  let id = floor(q);
  let tone = 0.94 + 0.1 * fract(sin(dot(id, vec2f(12.9898, 78.233))) * 43758.5453);
  let base = mix(material.tile * tone, material.grout, line * 0.85);
  let light = mix(1.0, floorLightAt(p), material.caustics);
  return base * (material.skyHigh * 0.55 + material.sunColor * 0.5 * max(light, 0.0));
}

fn fresnel(c: f32) -> f32 {
  let r0 = (material.refraction - 1.0) / (material.refraction + 1.0);
  let f0 = r0 * r0;
  return f0 + (1.0 - f0) * pow(clamp(1.0 - c, 0.0, 1.0), 5.0);
}

/// 지난 물의 두께만큼 빛을 삼키고, 탁한 만큼 물속 빛을 더한다: rgb를 돌려주고 남은 빛은 \`through\`에 곱한다
fn absorbed(through: vec3f, distance: f32) -> vec3f {
  return through * exp(-material.absorption * material.depthTint * distance);
}

/// 상자 모서리에서의 거리 (상자 겉의 점)
fn edgeDistance(p: vec3f) -> f32 {
  let d = min(p - TANK_MIN, TANK_MAX - p);
  let low = min(d.x, min(d.y, d.z));
  let high = max(d.x, max(d.y, d.z));
  return d.x + d.y + d.z - low - high;
}

fn faceNormal(p: vec3f) -> vec3f {
  let middle = (TANK_MIN + TANK_MAX) * 0.5;
  let q = (p - middle) / (TANK_MAX - middle);
  let a = abs(q);
  let top = max(a.x, max(a.y, a.z));
  return sign(q) * step(vec3f(top - 1e-5), a);
}

fn edgeGlow(p: vec3f, pixel: f32) -> f32 {
  let width = max(0.007, pixel);
  return smoothstep(width + pixel, width - pixel, edgeDistance(p)) * material.edge;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let eye = frame.cameraPosition;
  let ahead = vec3f(input.ndc.x / frame.projection[0][0], input.ndc.y / frame.projection[1][1], -1.0);
  let gaze = normalize(transpose(mat3x3f(frame.view[0].xyz, frame.view[1].xyz, frame.view[2].xyz)) * ahead);
  let pixel = 2.0 / (frame.projection[1][1] * frame.resolution.y);

  var p = toTank(eye - material.center);
  var d = toTank(gaze);
  // 수조와 받침판에 들고 나는 곳
  let inverse = 1.0 / select(d, vec3f(1e-7), abs(d) < vec3f(1e-7));
  let a = (TANK_MIN - vec3f(0.0, SLAB, 0.0) - p) * inverse;
  let b = (TANK_MAX - p) * inverse;
  let near = max(max(min(a.x, b.x), min(a.y, b.y)), min(a.z, b.z));
  let far = min(min(max(a.x, b.x), max(a.y, b.y)), max(a.z, b.z));
  if (near >= far || far < 0.0) {
    return vec4f(outputFromLinear(toneMap(studio(eye, gaze))), 1.0);
  }
  let blur = near * pixel;
  p += d * max(near, 0.0);
  if (p.y < 0.0) {
    // 받침판의 옆면과 밑면
    let n = select(vec3f(0.0, -1.0, 0.0), vec3f(sign(p.x), 0.0, 0.0), abs(abs(p.x) - TANK_MAX.x) < 1e-3);
    let side = select(n, vec3f(0.0, 0.0, sign(p.z)), abs(abs(p.z) - TANK_MAX.z) < 1e-3);
    let light = 0.55 + 0.45 * max(dot(toWorld(side), material.sun), 0.0) + 0.1 * side.z;
    return vec4f(outputFromLinear(toneMap(material.tile * material.skyLow * light)), 1.0);
  }

  var color = vec3f(0.0);
  var through = vec3f(1.0);
  let glass = faceNormal(p);
  let edge = edgeGlow(p, blur);
  color += through * edge * vec3f(0.9, 1.0, 1.0);
  through *= 1.0 - min(edge, 0.9);
  // 앞 유리에 비친 배경
  let sheen = select(fresnel(-dot(d, glass)), 0.0, glass.y > 0.5);
  color += through * sheen * backdrop(toWorld(reflect(d, glass)), false);
  through *= 1.0 - sheen;

  var inside = densityAt(p + d * 1e-3) > SURFACE;
  if (VIEW_DENSITY) { inside = false; }
  if (inside) {
    d = refract(d, glass, 1.0 / material.refraction);
  }
  var start = 0.0;
  for (var bounce = 0; bounce < 6; bounce++) {
    let inv = 1.0 / select(d, vec3f(1e-7), abs(d) < vec3f(1e-7));
    let ends = max((TANK_MIN - p) * inv, (TANK_MAX - p) * inv);
    let exit = min(ends.x, min(ends.y, ends.z));
    let t = toSurface(p, d, start, exit, inside, FIELD_CELL * 1.2);
    if (inside) {
      let before = through;
      through = absorbed(through, t);
      color += before * material.scatter * (1.0 - exp(-material.cloudiness * t)) * (0.4 + 0.6 * material.sunColor);
    }
    p += d * t;
    if (t < exit) {
      // 수면을 만났다
      var n = surfaceNormal(p);
      if (dot(n, d) > 0.0) { n = -n; }
      if (VIEW_NORMAL) { return vec4f(outputFromLinear(srgbToLinear(toWorld(n).xzy * vec3f(0.5, -0.5, 0.5) + 0.5)), 1.0); }
      let eta = select(1.0 / material.refraction, material.refraction, inside);
      let bent = refract(d, n, eta);
      if (dot(bent, bent) < 0.5) {
        // 물속에서 수면 밑을 비스듬히 만나면 모두 되비친다
        d = reflect(d, n);
      } else {
        let air = select(-dot(d, n), -dot(bent, n), inside);
        let f = fresnel(air);
        if (!inside) { color += through * f * backdrop(toWorld(reflect(d, n)), true); }
        through *= 1.0 - f;
        d = bent;
        inside = !inside;
      }
      start = FIELD_CELL * 0.6;
      continue;
    }
    // 수조 겉에 닿았다
    let n = faceNormal(p);
    if (n.y < -0.5) {
      color += through * tiles(p.xz, blur);
      through = vec3f(0.0);
      break;
    }
    if (inside) {
      let bent = refract(d, -n, material.refraction);
      if (dot(bent, bent) < 0.5) {
        d = reflect(d, -n);
        start = 0.0;
        continue;
      }
      through *= 1.0 - fresnel(dot(bent, n));
      d = bent;
    }
    let back = edgeGlow(p, blur) * 0.6;
    color += through * back * vec3f(0.9, 1.0, 1.0);
    through *= 1.0 - min(back, 0.9);
    break;
  }
  if (max(through.x, max(through.y, through.z)) > 0.004) {
    color += through * studio(toWorld(p) + material.center, toWorld(d));
  }
  return vec4f(outputFromLinear(toneMap(color)), 1.0);
}
`;

/** 네모난 바다 재질 타입 (이름 `sea.tank`) */
export const SEA_MATERIAL: MaterialType = {
  name: 'sea.tank',
  params: [
    /** 수조의 축과 바닥 한가운데 (월드) */
    { name: 'axisX', type: 'vec3f', default: [1, 0, 0] },
    { name: 'axisY', type: 'vec3f', default: [0, 1, 0] },
    { name: 'axisZ', type: 'vec3f', default: [0, 0, 1] },
    { name: 'center', type: 'vec3f', default: [0, 0, 0] },
    /** 해를 향하는 방향 (월드) */
    { name: 'sun', type: 'vec3f', default: [0, 1, 0] },
    { name: 'sunColor', type: 'vec3f', default: [1, 1, 1] },
    { name: 'skyHigh', type: 'vec3f', default: [0.5, 0.6, 0.7] },
    { name: 'skyLow', type: 'vec3f', default: [0.9, 0.8, 0.7] },
    { name: 'softbox', type: 'f32', default: 3 },
    { name: 'absorption', type: 'vec3f', default: [1, 0.2, 0.1] },
    { name: 'depthTint', type: 'f32', default: 1.5 },
    { name: 'scatter', type: 'vec3f', default: [0, 0.3, 0.4] },
    { name: 'cloudiness', type: 'f32', default: 0.3 },
    { name: 'refraction', type: 'f32', default: 1.333 },
    { name: 'caustics', type: 'f32', default: 1 },
    { name: 'tile', type: 'vec3f', default: [0.8, 0.9, 0.9] },
    { name: 'grout', type: 'vec3f', default: [0.4, 0.5, 0.6] },
    { name: 'edge', type: 'f32', default: 0.5 },
  ],
  buffers: ['field', 'floorLight'],
  /** 기술 페이지의 단계 보기 (`stages.ts`) */
  defines: ['VIEW_NORMAL', 'VIEW_DENSITY'],
  vertex: ['position'],
  state: { cull: 'none', castShadow: false },
  shader: SHADER,
};
