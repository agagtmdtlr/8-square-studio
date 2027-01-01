import { LAMP } from '../../objects/layout';

/**
 * 비에 젖은 잎 (잎 카드 `pond.leaf`와 스캔한 포기 `pond.plant`가 함께 쓴다, docs/content/ripplePond.md "젖은 잎").
 * 잎의 살 위에 물막 한 겹을 얹어 하늘을 비추고, 막이 끊긴 데에는 방울이 맺힌다. `material.wet`이 0이면 마른 잎이다.
 */
export const WET_LEAF = /* wgsl */ `
/// 얇은 잎을 지나 나오는 빛. 잎이 두꺼울수록 줄고, 겉에서 튕긴 빛보다 노란빛이 돌아 연둣빛이 된다
fn leafThrough(thick: f32) -> vec3f {
  return exp(-vec3f(0.25, 0.95, 1.5) * thick);
}

/// 잎에 맺힌 방울 한 겹. at은 잎 위의 자리(m), size는 칸의 크기(m).
/// xy는 방울 면의 기울기, z는 방울이 덮은 몫, w는 방울 한가운데에서의 거리(0~1)
fn beads(at: vec2f, size: f32, share: f32) -> vec4f {
  let g = at / size;
  let cell = floor(g);
  let h = fract(sin(vec4f(dot(cell, vec2f(127.1, 311.7)), dot(cell, vec2f(269.5, 183.3)), dot(cell, vec2f(419.2, 371.9)), dot(cell, vec2f(57.3, 91.9)))) * 43758.5453);
  // 빗방울이 튀어 맺혔다가 자라고, 무거워지면 굴러떨어져 비었다가 다시 맺힌다
  let life = fract(material.clock * (0.03 + 0.05 * h.w) + h.z);
  let grown = smoothstep(0.0, 0.25, life) * (0.75 + 0.25 * life) * step(life, 0.96);
  let radius = (0.16 + 0.24 * h.z * h.z) * grown * step(h.w, share * material.drops);
  if (radius < 0.01) { return vec4f(0.0); }
  // 물은 둥글지만 않고 조금 눌리고 일그러져 있다
  var d = g - cell - mix(vec2f(0.42), vec2f(0.58), h.xy);
  d *= vec2f(0.88 + 0.24 * h.y, 1.0) * (1.0 + 0.14 * sin(atan2(d.y, d.x) * 2.0 + h.x * 6.28));
  let r = length(d) / radius;
  if (r >= 1.0) { return vec4f(0.0); }
  return vec4f(d / radius / sqrt(1.15 - r * r), smoothstep(1.0, 0.86, r), r);
}

/// 잎의 빛 color 위에 물막과 방울을 얹는다.
/// n은 잎맥까지 든 법선, soft는 잎 면의 법선, across·along은 그림의 두 축, at은 잎 위의 자리(m), grain은 화면 한 점이 덮는 크기(m)
fn wetLeaf(color: vec3f, base: vec3f, p: vec3f, v: vec3f, n: vec3f, soft: vec3f, across: vec3f, along: vec3f, at: vec2f, grain: f32, open: f32, sun: vec3f) -> vec3f {
  var out = color;
  let away = distance(p, eyeAt());
  // 비를 맞는 것은 윗면이다. 밑면은 번져 온 물로 조금만 젖는다
  let top = smoothstep(-0.15, 0.35, soft.y);
  let wet = material.wet * mix(0.3, 1.0, top);
  // 물막은 골을 메워 잎맥의 기울기를 눅이고, 군데군데 얇아진다
  let pool = valueNoise3(vec3f(at * 55.0, 3.0));
  let film = wet * mix(0.55, 1.0, smoothstep(0.3, 0.65, pool));
  var skin = normalize(mix(n, soft, 0.45 * film));
  let near = (1.0 - smoothstep(3.0, 5.5, away)) * step(material.mirror, 0.5) * step(material.outland, 0.5);
  var glint = 0.0;
  if (near > 0.0 && wet > 0.35) {
    // 화면의 한 점보다 작은 방울은 지글거리므로 흐려 없앤다
    let big = beads(at, 0.03, 0.66) * (1.0 - smoothstep(0.004, 0.009, grain));
    let small = beads(at + 0.37, 0.012, 0.85) * (1.0 - smoothstep(0.0018, 0.004, grain));
    let drop = select(small, big, big.z > 0.0);
    let cover = drop.z * near * smoothstep(0.35, 0.7, wet);
    if (cover > 0.0) {
      let bulge = across * drop.x + along * drop.y;
      let face = normalize(soft + bulge * 1.3);
      // 방울은 볼록 렌즈다: 빛이 들어온 쪽은 어둡고, 지나간 반대쪽에 모여 환하다. 가장자리는 짙은 테가 진다
      let lens = -dot(normalize(bulge + vec3f(1e-5)), normalize(KEY + vec3f(0.0, 0.4, 0.0) - soft * dot(KEY, soft))) * drop.w;
      out *= mix(1.0, clamp(0.82 + 0.75 * lens, 0.35, 1.7) * (1.0 - 0.4 * smoothstep(0.7, 1.0, drop.w)), cover);
      skin = normalize(mix(skin, face, cover));
      glint = cover;
    }
  }
  let facing = clamp(dot(skin, -v), 0.0, 1.0);
  let r = reflect(v, skin);
  var sky = mix(vec3f(0.09, 0.12, 0.07), vec3f(0.48, 0.57, 0.6), smoothstep(-0.05, 0.6, r.y)) * material.sky;
  if (away < 4.5 && material.mirror < 0.5 && material.outland < 0.5) { sky = surroundings(p, r, mix(0.35, 0.05, film)); }
  // 물의 반사율은 정면 2%지만, 밑의 매끈한 살갗도 비추고 사진으로 찍으면 하늘이 훨씬 밝으므로 더 준다
  let fresnel = 0.1 + 0.9 * pow(1.0 - facing, 4.0);
  out = mix(out, sky * open, min(fresnel * mix(0.35, 1.0, film) * 1.25, 0.9));
  let hot = max(dot(r, KEY), 0.0);
  out += sun * open * film * (0.5 * pow(hot, 22.0) + 2.4 * pow(hot, 160.0) + 6.0 * glint * pow(hot, 260.0));
  // 석등이 젖은 잎에 어린다
  let to = vec3f(${LAMP.join(', ')}) - p;
  out += vec3f(1.0, 0.5, 0.18) * material.lamp * film * pow(max(dot(r, normalize(to)), 0.0), 60.0) / (0.4 + dot(to, to));
  return out;
}
`;
