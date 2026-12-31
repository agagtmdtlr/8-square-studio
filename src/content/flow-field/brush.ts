import { add, cross, normalize, scale, sub, type Vec3 } from '../../lib/math/math';
import { NO_BRUSH, type ParticleBrush } from '../../lib/particles';

export interface BrushSettings {
  readonly radius: number;
  readonly sweep: number;
  readonly push: number;
  readonly gather: number;
  readonly swirl: number;
}

/** 시선이 이보다 빨리 돌면 이만큼만 따라 쓴다 (1/초) */
const FASTEST_SWEEP = 1.2;
/** 쓸고 지난 힘이 가라앉는 시간 (초) */
const SETTLE_SECONDS = 0.22;

/**
 * 포인터가 가리키는 시선으로 흐름을 휘젓는 붓 (docs/content/flowField.md "놀이"). 시선이 움직이면 그쪽으로 쓸고, 왼쪽 단추는 흩뜨리고,
 * 오른쪽 단추는 감아 빨아들인다. 단추는 비트 마스크(`MouseEvent.buttons`)로 받는다. GPU와 DOM에 의존하지 않는다.
 */
export class FlowBrush {
  private last: Vec3 | null = null;
  private sweep: Vec3 = [0, 0, 0];
  /** 단추의 세기. 눌러도 서서히 오르고 떼면 서서히 준다 */
  private left = 0;
  private right = 0;

  step(dt: number, origin: Vec3, direction: Vec3 | null, buttons: number, settings: BrushSettings): ParticleBrush {
    if (!direction || settings.radius <= 0 || dt <= 0) {
      this.last = direction;
      return NO_BRUSH;
    }
    const turn = this.last ? scale(sub(direction, this.last), 1 / dt) : ([0, 0, 0] as const);
    this.last = direction;
    const speed = Math.hypot(...turn);
    const wish = scale(turn, speed > FASTEST_SWEEP ? FASTEST_SWEEP / speed : 1);
    const rising = Math.hypot(...wish) > Math.hypot(...this.sweep);
    const k = 1 - Math.exp(-dt / (rising ? 0.04 : SETTLE_SECONDS));
    this.sweep = add(this.sweep, scale(sub(wish, this.sweep), k));
    const press = 1 - Math.exp(-dt / 0.12);
    this.left += ((buttons & 1 ? 1 : 0) - this.left) * press;
    this.right += ((buttons & 2 ? 1 : 0) - this.right) * press;
    const drag = Math.min(1, Math.hypot(...this.sweep) / (FASTEST_SWEEP * 0.4));
    const hold = Math.min(1, drag * settings.sweep + this.left + this.right);
    if (hold < 1e-3) return NO_BRUSH;
    return {
      radius: settings.radius * (1 + 0.8 * Math.max(this.left, this.right)),
      hold,
      origin,
      direction,
      sweep: scale(this.sweep, settings.sweep),
      push: settings.push * this.left - settings.gather * this.right,
      swirl: settings.swirl * this.right,
    };
  }
}

/** 화면의 점(-1~1, 위가 +)을 지나는 시선 */
export function rayThrough(x: number, y: number, look: Vec3, right: Vec3, fovY: number, aspect: number): Vec3 {
  const up = cross(right, look);
  const reach = Math.tan(fovY / 2);
  return normalize(add(look, add(scale(right, x * reach * aspect), scale(up, y * reach))));
}
