import type { CameraView } from '../../runtime/frame';
import { add, cross, lerp, normalize, scale, sub, type Vec3 } from '../../lib/math/math';
import type { OrbitCamera } from '../../lib/camera/orbitCamera';

/** 위에서 내려다보는 자리 (튜닝 `game`의 카메라 값) */
export interface TopView {
  readonly pitchDegrees: number;
  readonly distance: number;
}

/**
 * 시작 화면의 돌려 보는 카메라에서 위에서 내려다보는 카메라로 떠오르는 시점 (docs/content/sausage.md "놀이").
 * 떠오른 뒤에는 주인공을 조금 늦게 따라간다. GPU와 DOM에 의존하지 않는다.
 */
export class TopCamera {
  /** 떠오른 정도 (0이면 돌려 보는 카메라 그대로) */
  rise = 0;
  /** 맞았을 때 흔들리는 세기 */
  shake = 0;
  private x = 0;
  private z = 0;
  private time = 0;

  constructor(private readonly orbit: OrbitCamera) {}

  update(seconds: number, up: boolean, hero: { readonly x: number; readonly z: number }): void {
    this.time += seconds;
    this.rise = up ? Math.min(1, this.rise + seconds / 1.3) : 0;
    this.shake *= Math.exp(-6 * seconds);
    const follow = 1 - Math.exp(-7 * seconds);
    this.x += (hero.x - this.x) * follow;
    this.z += (hero.z - this.z) * follow;
  }

  /** 매끄럽게 편 떠오른 정도. 접시가 커지는 정도도 이것을 따른다 */
  get blend(): number {
    return this.rise * this.rise * (3 - 2 * this.rise);
  }

  get yaw(): number {
    return this.orbit.yaw * (1 - this.blend);
  }

  view(top: TopView, fovDegrees: number, near: number, far: number): CameraView {
    const { orbit, blend } = this;
    const view = orbit.view(fovDegrees, near, far);
    if (blend === 0) return view;
    const jolt: Vec3 = [Math.sin(this.time * 71) * this.shake, 0, Math.sin(this.time * 57) * this.shake];
    const target = lerp(view.target, add([this.x, 0.5, this.z], jolt), blend);
    const pitch = orbit.pitch + ((top.pitchDegrees * Math.PI) / 180 - orbit.pitch) * blend;
    const distance = orbit.distance + (top.distance - orbit.distance) * blend;
    const c = Math.cos(pitch);
    return { ...view, target, position: add(target, scale([Math.sin(this.yaw) * c, Math.sin(pitch), Math.cos(this.yaw) * c], distance)) };
  }
}

/** 화면의 한 점(정규 장치 좌표)이 높이 `height`의 평면에 닿는 자리. 평면을 보지 않으면 `null` */
export function pointOnPlane(view: CameraView, x: number, y: number, aspect: number, height: number): Vec3 | null {
  const forward = normalize(sub(view.target, view.position));
  const right = normalize(cross(forward, view.up));
  const up = cross(right, forward);
  const half = Math.tan(view.fovY / 2);
  const ray = add(forward, add(scale(right, x * half * aspect), scale(up, y * half)));
  const t = (height - view.position[1]) / ray[1];
  return ray[1] < -1e-4 && t > 0 ? add(view.position, scale(ray, t)) : null;
}
