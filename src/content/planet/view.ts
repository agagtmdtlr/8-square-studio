/** 행성과 달이 가로로 다 들어오는 화면 비율 (너비/높이) */
const WHOLE_ASPECT = 1.18;

/** 그보다 좁은 화면에서는 가로로 그만큼 보이게 세로 시야각(도)을 넓힌다. 가로 화면은 그대로다 */
export function fitFov(fovDegrees: number, aspect: number): number {
  if (!(aspect > 0) || aspect >= WHOLE_ASPECT) return fovDegrees;
  return (Math.atan(Math.tan((fovDegrees * Math.PI) / 360) * (WHOLE_ASPECT / aspect)) * 360) / Math.PI;
}

/**
 * 화면 가장자리 흐림을 쓰는 몫: 땅이 화면을 채우게 다가가면 1, 처음 구도(5.2)부터 멀리서는 0.
 * 멀리서는 가장자리에 땅 대신 얇은 실과 달이 있어, 흐리면 실이 굵은 회색 띠로 번진다
 */
export function edgeShare(distance: number): number {
  const t = Math.min(1, Math.max(0, (5 - distance) / 1.8));
  return t * t * (3 - 2 * t);
}
