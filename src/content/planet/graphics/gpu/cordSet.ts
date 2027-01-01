import type { Geometry } from '../../../../lib/geometry';
import { length, normalize, quatFromUnitVectors, sub, type Vec3 } from '../../../../lib/math/math';
import { InstanceSet, type Material } from '../../../../lib/scene';
import { CORD_POINTS } from '../../swing';

/** 휘는 얇은 실 하나: 짧은 원기둥(반지름·높이 1, 바닥이 원점)을 점에서 점으로 잇는다 (docs/content/planet/hanging.md) */
export class CordSet extends InstanceSet {
  /** 지금 실이 지나는 점들 (행성에 붙은 좌표). 커서가 닿았는지 볼 때 쓴다 */
  points: readonly Vec3[] = [];

  constructor(segment: Geometry, material: Material, name: string) {
    super(segment, material, ['instanceMatrix'], CORD_POINTS - 1, name);
    this.castShadow = this.receiveShadow = true;
  }

  lay(points: readonly Vec3[], thickness: number): void {
    this.points = points;
    this.setCount(points.length - 1);
    for (let i = 0; i + 1 < points.length; i++) {
      const along = sub(points[i + 1], points[i]);
      this.setMatrix(i, points[i], quatFromUnitVectors([0, 1, 0], normalize(along)), [thickness, length(along), thickness]);
    }
  }
}
