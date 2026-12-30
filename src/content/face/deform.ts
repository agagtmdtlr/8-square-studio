import type { Vec3 } from '../../lib/math/math';
import { headMatrix, type FaceMotion } from './motion';
import { NECK, type FaceMesh } from './shape';

/** 얼굴 메시를 이번 순간의 모양으로 바꾼다 (docs/content/face.md "움직임"). 살 끌기 → 고개 → 숨 차례. GPU와 DOM에 의존하지 않는다. */
export class FaceDeformer {
  readonly position: Float32Array;
  readonly normal: Float32Array;

  constructor(readonly mesh: FaceMesh) {
    this.position = mesh.rest.slice();
    this.normal = new Float32Array(mesh.rest.length);
  }

  /** 숨으로 오르내리는 높이 */
  static breath(time: number): number {
    return Math.sin(time * 1.5) * 0.007;
  }

  update(motion: FaceMotion, pullRadius: number): void {
    const { rest, columns, rows, weight } = this.mesh;
    const out = this.position;
    const [gx, gy, gz] = motion.grab;
    const [dx, dy, dz] = motion.pull;
    const pulled = Math.abs(dx) + Math.abs(dy) + Math.abs(dz) > 1e-5;
    const fall = -1 / (2 * pullRadius * pullRadius);
    const lift = FaceDeformer.breath(motion.time);
    for (let j = 0; j < rows; j++) {
      const w = weight[j];
      const m = headMatrix(motion.yaw * w, motion.pitch * w, motion.roll * w);
      for (let i = 0; i < columns; i++) {
        const k = (j * columns + i) * 3;
        let x = rest[k];
        let y = rest[k + 1];
        let z = rest[k + 2];
        if (pulled) {
          const s = Math.exp(((x - gx) ** 2 + (y - gy) ** 2 + (z - gz) ** 2) * fall);
          x += dx * s;
          y += dy * s;
          z += dz * s;
        }
        x -= NECK[0];
        y -= NECK[1];
        z -= NECK[2];
        out[k] = m[0] * x + m[1] * y + m[2] * z + NECK[0];
        out[k + 1] = m[3] * x + m[4] * y + m[5] * z + NECK[1] + lift;
        out[k + 2] = m[6] * x + m[7] * y + m[8] * z + NECK[2];
      }
    }
    this.writeNormals();
  }

  /** 광선에 가장 가까운 앞쪽 꼭짓점. 얼굴을 벗어나면 -1 */
  pick(origin: Vec3, direction: Vec3, reach = 0.03): number {
    const p = this.position;
    const { index } = this.mesh;
    let best = -1;
    let near = Infinity;
    for (let n = 0; n < index.length; n += 3) {
      const k = index[n] * 3;
      const x = p[k] - origin[0];
      const y = p[k + 1] - origin[1];
      const z = p[k + 2] - origin[2];
      const t = x * direction[0] + y * direction[1] + z * direction[2];
      const off = x * x + y * y + z * z - t * t;
      if (off < reach * reach && t < near) {
        near = t;
        best = index[n];
      }
    }
    return best;
  }

  private writeNormals(): void {
    const { columns, rows } = this.mesh;
    const p = this.position;
    const out = this.normal;
    for (let j = 0; j < rows; j++) {
      const up = Math.max(j - 1, 0) * columns;
      const down = Math.min(j + 1, rows - 1) * columns;
      for (let i = 0; i < columns; i++) {
        const r = (j * columns + Math.min(i + 1, columns - 1)) * 3;
        const l = (j * columns + Math.max(i - 1, 0)) * 3;
        const u = (up + i) * 3;
        const d = (down + i) * 3;
        const ax = p[r] - p[l];
        const ay = p[r + 1] - p[l + 1];
        const az = p[r + 2] - p[l + 2];
        const bx = p[u] - p[d];
        const by = p[u + 1] - p[d + 1];
        const bz = p[u + 2] - p[d + 2];
        const x = ay * bz - az * by;
        const y = az * bx - ax * bz;
        const z = ax * by - ay * bx;
        const len = Math.sqrt(x * x + y * y + z * z) || 1;
        const k = (j * columns + i) * 3;
        out[k] = x / len;
        out[k + 1] = y / len;
        out[k + 2] = z / len;
      }
    }
  }
}
