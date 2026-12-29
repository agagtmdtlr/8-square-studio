import { CUSHION, MARCH_SCALE } from '../cushion';

const f = (x: number) => (Number.isInteger(x) ? `${x}.0` : `${x}`);
const union = (k: number) =>
  CUSHION.circles
    .map(([x, y, r]) => `length(p - vec2f(${f(x)}, ${f(y)})) - ${f(r)}`)
    .reduce((all, circle) => (all ? `cushionJoin(${all}, ${circle}, ${f(k)})` : circle), '');

/** `cushion.ts`의 `cushionDistance`와 같은 식 (값도 거기서 온다) */
export const CUSHION_WGSL = /* wgsl */ `
const CUSHION_MARCH = ${f(MARCH_SCALE)};

fn cushionJoin(a: f32, b: f32, k: f32) -> f32 {
  let h = max(k - abs(a - b), 0.0) / k;
  return min(a, b) - h * h * k * 0.25;
}

fn cushionOutline(p: vec2f) -> f32 {
  return ${union(CUSHION.join)};
}

fn cushionDistance(at: vec3f) -> f32 {
  let p = at.xy;
  let z = abs(at.z);
  let outline = cushionOutline(p);
  let inner = ${union(CUSHION.joinInner)};
  let inset = mix(-outline, -inner, smoothstep(0.0, ${f(CUSHION.innerFrom)}, -outline));
  let a = max(0.0, 1.0 - inset / ${f(CUSHION.reach)});
  let depth = ${f(CUSHION.depth)} + ${f(CUSHION.dome)} * max(0.0, 1.0 - dot(p, p) / ${f(CUSHION.domeWidth)});
  let up = max(0.0, z - ${f(CUSHION.lip)}) / depth;
  let body = (sqrt(pow(a, ${f(CUSHION.curveA)}) + pow(up, ${f(1 / CUSHION.curveB)})) - 1.0) * min(${f(CUSHION.reach)}, depth);
  return min(body, max(outline - ${f(CUSHION.lipOut)}, z - ${f(CUSHION.lip)}));
}
`;
