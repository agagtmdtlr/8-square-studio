import { DataTexture } from '../../../../lib/texture';
import { pick } from '../../objects/heap';

/** 잡음을 미리 구워 둔 그림 (docs/content/ripplePond.md "돌의 크랙과 이끼"). 픽셀마다 여러 겹을 더하는 이끼와 금의 값을 줄인다 */
const SIZE = 256;
const SHIFT = [37, 17] as const;

/** R은 고르지 않은 수, G는 같은 수를 (37, 17)칸 민 것. 높이가 한 칸 다른 두 겹이 표본 하나에서 나온다 */
export function gritMap(): Uint8Array<ArrayBuffer> {
  const value = (x: number, y: number) => Math.min(255, Math.floor(pick((x & 255) + 0.37, (y & 255) + 1.91, 7.13) * 256));
  const out = new Uint8Array(SIZE * SIZE * 4);
  for (let y = 0; y < SIZE; y++) for (let x = 0; x < SIZE; x++) out.set([value(x, y), value(x + SHIFT[0], y + SHIFT[1]), 0, 255], (y * SIZE + x) * 4);
  return out;
}

export const gritTexture = () => new DataTexture(gritMap(), SIZE, SIZE, 'rgba8unorm', { label: 'pond grit' });

/** 재질 타입의 `textures`에 더할 칸 */
export const GRIT_TEXTURE = { name: 'grit', sampler: { wrap: 'repeat', filter: 'linear' } } as const;

/** `valueNoise3`·`fbm3`와 같은 모양의 잡음을 그림에서 읽는다 (0~1) */
export const GRIT = /* wgsl */ `
fn grit(p: vec3f) -> f32 {
  let cell = floor(p);
  let f = p - cell;
  let s = f * f * (3.0 - 2.0 * f);
  let two = textureSampleLevel(gritTexture, gritSampler, (cell.xy + vec2f(${SHIFT.map((v) => v.toFixed(1)).join(', ')}) * cell.z + s.xy + 0.5) / ${SIZE}.0, 0.0).rg;
  return mix(two.x, two.y, s.z);
}
fn gritFbm(p: vec3f) -> f32 {
  return 0.53 * grit(p) + 0.27 * grit(p * 2.03 + 11.3) + 0.2 * grit(p * 4.1 + 27.1);
}
`;
