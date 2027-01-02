import { KEY } from '../../objects/layout';

/** 개구리밥 잎 하나가 차지하는 칸 (m) */
const FROND = 0.017;

/**
 * 물 위에 깔린 개구리밥 (docs/content/ripplePond.md "개구리밥"). 물의 재질이 물빛 위에 덮는다.
 * 수십만 장이라 모형을 두지 않는다: 칸마다 둥근 잎 두셋이 붙은 한 포기를 식으로 놓고, 둘레 아홉 칸에서 맨 위의 것을 고른다.
 */
export const DUCKWEED = /* wgsl */ `
struct Weed {
  cover: f32,
  color: vec3f,
  /// 잎의 겉이 기운 쪽
  slope: vec2f,
}

/// 지도에서 읽은 덮은 몫 (흩어지기 전)
fn weedShare(q: vec2f) -> f32 {
  return textureSampleLevel(weedTexture, weedSampler, (q - POOL_MIN) / (POOL_MAX - POOL_MIN), 0.0).r * material.weed;
}

/// 덮은 몫: 지도의 가장자리를 잡음으로 흩어 너덜너덜한 구멍과 외딴 무리를 만든다
fn weedDensity(q: vec2f) -> f32 {
  let share = weedShare(q);
  if (share < 0.02) { return 0.0; }
  let ragged = 0.9 * (gritFbm(vec3f(q.x, 0.3, q.y) * 2.3) - 0.5) + 0.7 * (gritFbm(vec3f(q.x, 0.7, q.y) * 9.0) - 0.5);
  return smoothstep(0.22, 0.62, share + ragged) * smoothstep(0.02, 0.12, share);
}

fn weedAt(q: vec2f, density: f32, fp: f32) -> Weed {
  let patchy = gritFbm(vec3f(q.x, 2.0, q.y) * 1.7);
  let fresh = mix(vec3f(0.1, 0.215, 0.028), vec3f(0.24, 0.37, 0.04), smoothstep(0.3, 0.7, patchy));
  // 잎이 픽셀보다 작아지는 먼 데는 평균색과 덮은 몫으로 바꾼다
  let far = smoothstep(${(FROND * 0.5).toFixed(4)}, ${(FROND * 1.4).toFixed(4)}, fp);
  // 포기 사이의 틈과 무리의 얼룩은 남긴다. 픽셀보다 잔 무늬는 지글거리므로 흐려 없앤다
  let clot = mix(grit(vec3f(q.x, 0.0, q.y) * 26.0), 0.5, smoothstep(0.012, 0.04, fp));
  let clump = mix(grit(vec3f(q.y, 1.0, q.x) * 8.0), 0.5, smoothstep(0.04, 0.13, fp));
  let gap = smoothstep(0.2, 0.55, 0.55 * clot + 0.45 * clump);
  let even = Weed(density * mix(0.55, 0.92, gap), fresh * (0.3 + 0.55 * clot + 0.5 * clump), vec2f(0.0));
  if (far >= 1.0) { return even; }
  let g = q / ${FROND};
  let cell = floor(g);
  let inside = g - cell;
  var top = -1.0;
  var out = Weed(0.0, fresh, vec2f(0.0));
  for (var j = -1; j <= 1; j++) {
    for (var i = -1; i <= 1; i++) {
      let o = vec2f(f32(i), f32(j));
      let h = rwHash(cell + o + 217.0);
      if (h.x > density) { continue; }
      let more = fract(h * 57.31);
      let to = inside - o - 0.5 - (h.yz - 0.5) * 0.8;
      let size = 0.75 + 0.45 * more.x;
      // 둥근 잎 둘이나 셋이 한 점에서 붙어 난다
      let lobes = 2 + i32(more.y > 0.4);
      for (var k = 0; k < lobes; k++) {
        let a = more.z * 6.28 + f32(k) * 2.2;
        let d = (to - vec2f(cos(a), sin(a)) * 0.27 * size) / ((0.36 - 0.05 * f32(k)) * size);
        let r2 = dot(d, d);
        let over = h.z + 0.12 * f32(k);
        if (r2 < 1.0 && over > top) {
          top = over;
          let rim = smoothstep(0.55, 1.0, r2);
          // 잎마다 다른 초록, 가끔 묵어 누렇거나 허옇게 바랜 것
          var tone = fresh * (0.6 + 0.75 * more.y);
          tone = mix(tone, vec3f(0.27, 0.21, 0.06), step(0.95, more.x) * 0.8);
          out.color = tone * (1.0 - 0.45 * rim) * (0.8 + 0.3 * over);
          out.slope = d * (0.25 + 0.5 * r2) + (h.yz - 0.5) * 0.35;
          out.cover = 1.0 - smoothstep(0.9, 1.0, r2) * 0.6;
        }
      }
    }
  }
  return Weed(mix(out.cover, even.cover, far), mix(out.color, even.color, far), out.slope * (1.0 - far));
}

/// 물빛 위에 개구리밥을 덮는다. wave는 물결의 기울기, above는 그 자리에 비친 하늘과 담
fn weedOver(water: vec3f, q: vec2f, wave: vec2f, density: f32, fp: f32, v: vec3f, above: vec3f) -> vec3f {
  let weed = weedAt(q, density, fp);
  let n = normalize(vec3f(-(wave.x * 1.3 - weed.slope.x * 0.6), 1.0, -(wave.y * 1.3 - weed.slope.y * 0.6)));
  let sun = vec3f(1.0, 0.97, 0.88) * material.sun * max(dot(n, vec3f(${KEY.join(', ')})), 0.0);
  var lit = weed.color * material.sky * (vec3f(0.5, 0.58, 0.58) * (0.55 + 0.45 * n.y) + sun * 1.3);
  // 물에 젖은 겉은 비스듬히 볼수록 하늘을 비춘다
  let facing = clamp(dot(n, -v), 0.0, 1.0);
  lit = mix(lit, above, 0.03 + 0.4 * pow(1.0 - facing, 4.0));
  // 잎 사이로 보이는 물은 그늘져 검다
  return mix(water * (1.0 - 0.6 * density), lit, weed.cover);
}
`;
