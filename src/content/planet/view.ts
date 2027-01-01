/** 너비가 높이보다 좁은 화면에서는 가로로 정사각 화면만큼 보이게 세로 시야각(도)을 넓힌다. 가로 화면은 그대로다 */
export function fitFov(fovDegrees: number, aspect: number): number {
  if (!(aspect > 0) || aspect >= 1) return fovDegrees;
  return (Math.atan(Math.tan((fovDegrees * Math.PI) / 360) / aspect) * 360) / Math.PI;
}
