import { pbrCoatMaterial } from '../shading/wgsl';

/**
 * 살갗 `skin` (docs/lib/arms.md "살갗"): 공용 PBR에 막을 단다. 살에 든 빛은 파장마다 다른 거리를 번져 나오므로(붉은 빛이 가장 멀리)
 * 빛과 그늘의 경계에 붉은 띠가 생기고 작은 주름의 그늘이 무르다. 채널마다 감싸는 정도와 법선의 무름을 달리해 그 몫만 더한다
 * (Penner 2011의 미리 적분한 살갗 음영을 표 없이 어림한 것).
 */
export const SKIN_MATERIAL = pbrCoatMaterial({
  name: 'skin',
  params: [
    /** 번짐의 세기 */
    { name: 'scatter', type: 'f32', default: 1 },
    /** 손가락처럼 얇은 가장자리로 비쳐 나오는 붉은 빛 */
    { name: 'through', type: 'f32', default: 0.25 },
  ],
  coat: /* wgsl */ `const SKIN_WRAP = vec3f(0.34, 0.13, 0.07);
const SKIN_BLUR = vec3f(0.75, 0.4, 0.25);

fn skinWrap(cosine: f32, wrap: f32) -> f32 {
  let x = saturate((cosine + wrap) / (1.0 + wrap));
  return x * x * (1.0 + wrap) / (1.0 + 2.0 * wrap) * (1.0 + wrap * 0.9);
}

fn pbrCoat(surface: CoatSurface, input: VertexOut, world: vec3f, normal: vec3f) -> CoatSurface {
  let l = frame.lightDirection;
  let v = normalize(frame.cameraPosition - world);
  let sharp = max(dot(surface.normal, l), 0.0);
  var soft = vec3f(0.0);
  for (var k = 0; k < 3; k++) {
    let n = normalize(mix(surface.normal, normal, SKIN_BLUR[k]));
    let cosine = dot(n, l);
    // 밝은 쪽은 Lambert 그대로, 경계 너머만 감싼다
    soft[k] = max(mix(skinWrap(cosine, SKIN_WRAP[k]), max(cosine, 0.0), smoothstep(0.1, 0.7, cosine)), 0.0);
  }
  let lit = receivedShadow(world, normal);
  let light = frame.lightColor * material.lightScale;
  coatLight = surface.base * light * (soft - sharp) * lit * material.scatter;
  // 빛을 등진 얇은 가장자리: 윤곽에서만 붉게 새어 나온다
  let rim = pow(1.0 - max(dot(normal, v), 0.0), 3.0) * max(dot(-v, l) * 0.5 + 0.5, 0.0);
  coatLight += surface.base * vec3f(1.0, 0.24, 0.12) * light * rim * material.through * (0.35 + 0.65 * lit);
  return surface;
}`,
});
