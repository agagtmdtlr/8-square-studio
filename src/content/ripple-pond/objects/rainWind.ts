/** 비를 미는 바람 (docs/content/ripplePond.md "바람"). GPU와 DOM에 의존하지 않는다 */

/** 바람이 부는 쪽 (x, z), 길이 1. 잎과 풀이 흔들리는 쪽(`courtyardMaterial.ts`의 `gust`)과 같다 */
export const WIND_TOWARD = [0.857, 0.514] as const;

/** 바람이 세졌다 약해지는 물결: [세기, 빠르기(rad/s), 어긋남]. 서로 나누어떨어지지 않는 빠르기라 되풀이가 눈에 띄지 않는다 */
const GUSTS = [[0.3, 0.43, 0], [0.18, 1.13, 1.7], [0.08, 2.37, 4.1]] as const;

/** 그때의 바람이 평균의 몇 배인가 (0.44~1.56) */
export function gustAt(clock: number): number {
  return GUSTS.reduce((sum, [much, rate, shift]) => sum + much * Math.sin(clock * rate + shift), 1);
}

/** `gustAt`과 같은 식 */
export const GUST_WGSL = /* wgsl */ `
fn gustAt(clock: f32) -> f32 {
  return 1.0 + ${GUSTS.map(([much, rate, shift]) => `${much.toFixed(3)} * sin(clock * ${rate.toFixed(3)} + ${shift.toFixed(3)})`).join(' + ')};
}
`;
