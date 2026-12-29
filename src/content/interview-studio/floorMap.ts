import type { Vec3 } from '../../lib/math/math';
import type { Piece } from './bench';
import { INTERVIEWER, PAPER, paperLine, type Backdrop } from './layout';
import type { lampSpots } from './lighting';
import { CAMERA_COLORS, crossedLine, FRAME_ASPECT, lensFov, SHOTS, type Shot } from './shots';

const SVG = 'http://www.w3.org/2000/svg';
export const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** 지도에 담는 바닥 (m): 왼쪽 위가 (minX, minZ), 위쪽이 배경. 온몸 보기의 카메라까지 든다 */
const MAP = { minX: -3.1, minZ: -2.7, width: 7.2, height: 7.6 } as const;
const PICKED = '#ff8f6b';

export interface MapView {
  readonly index: number;
  readonly shot: Shot;
  readonly anchor: Vec3;
  readonly position: Vec3;
  readonly spots: readonly Vec3[];
  readonly light: { readonly lamps: ReturnType<typeof lampSpots> };
  readonly backdrop: Backdrop;
  readonly picked: Piece | null;
}

/** 위에서 본 스튜디오: 배경 종이, 인물과 인터뷰어를 잇는 180도 선, 카메라와 화각 */
export class FloorMap {
  readonly root = document.createElementNS(SVG, 'svg');
  /** 조작 판 안에 있다: 끈 등도 옅게 보여 잡을 수 있다 */
  grabbable = false;
  private readonly paper = shape('path', { d: Array.from({ length: 41 }, (_, i) => paperLine(i / 40)).map(([x, z], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${z.toFixed(2)}`).join(''), fill: 'none', 'stroke-width': 0.12, 'stroke-linecap': 'round' });
  private readonly line = shape('line', { 'stroke-width': 0.05, 'stroke-dasharray': '0.16 0.12' });
  private readonly cone = shape('path', { 'fill-opacity': 0.42 });
  /** 조명: 밝을수록 큰 마름모 */
  private readonly lamps = Array.from({ length: 4 }, () => shape('path', { fill: '#ffd76a', 'stroke-width': 0.07 }));
  private readonly dots = SHOTS.map((_, i) => shape('circle', { fill: hex(CAMERA_COLORS[i]) }));

  constructor() {
    this.root.setAttribute('viewBox', `${MAP.minX} ${MAP.minZ} ${MAP.width} ${MAP.height}`);
    this.root.setAttribute('class', 'studio-map');
    this.root.setAttribute('aria-hidden', 'true');
    const { floor } = PAPER;
    const [sx, sz] = [INTERVIEWER[0], INTERVIEWER[2]];
    // 선은 두 사람을 지나 양 끝까지 잇는다
    for (const [key, value] of Object.entries({ x1: sx * -0.9, y1: sz * -0.9 < PAPER.back + floor ? PAPER.back + floor : sz * -0.9, x2: sx * 2.1, y2: sz * 2.1 })) this.line.setAttribute(key, `${value}`);
    this.root.append(
      this.paper,
      this.line,
      this.cone,
      shape('circle', { cx: sx, cy: sz, r: 0.2, fill: '#c98b3c' }),
      shape('circle', { cx: 0, cy: 0, r: 0.24, fill: '#fff4e0' }),
      // 코: 보는 쪽
      shape('path', { d: 'M-0.1 0.2L0.1 0.2L0 0.4Z', fill: '#fff4e0' }),
      ...this.lamps,
      ...this.dots,
    );
  }

  /** 화면의 자리 → 바닥 자리 (m) */
  floorAt(clientX: number, clientY: number): readonly [x: number, z: number] {
    const box = this.root.getBoundingClientRect();
    const scale = Math.max(MAP.width / box.width, MAP.height / box.height);
    return [MAP.minX + MAP.width / 2 + (clientX - box.left - box.width / 2) * scale, MAP.minZ + MAP.height / 2 + (clientY - box.top - box.height / 2) * scale];
  }

  draw({ index, shot, position, anchor, spots, light, backdrop, picked }: MapView, whole = false): void {
    this.paper.setAttribute('transform', `translate(${backdrop.x.toFixed(3)} ${backdrop.z.toFixed(3)}) rotate(${(-backdrop.turn).toFixed(2)})`);
    this.paper.setAttribute('stroke', picked === 'backdrop' ? PICKED : '#f3e3c6');
    light.lamps.forEach(({ name, at, power }, i) => {
      const size = power > 0.02 ? 0.12 + 0.1 * Math.min(1, power / 3) : this.grabbable ? 0.1 : 0;
      this.lamps[i].setAttribute('fill-opacity', power > 0.02 ? '1' : '0.35');
      this.lamps[i].setAttribute('stroke', picked === name ? PICKED : 'none');
      this.lamps[i].setAttribute('d', `M${(at[0] - size).toFixed(3)} ${at[2].toFixed(3)}L${at[0].toFixed(3)} ${(at[2] - size).toFixed(3)}L${(at[0] + size).toFixed(3)} ${at[2].toFixed(3)}L${at[0].toFixed(3)} ${(at[2] + size).toFixed(3)}Z`);
    });
    this.line.setAttribute('stroke', crossedLine(shot) ? '#ff5a4a' : '#fff4e0');
    this.cone.setAttribute('display', whole ? 'none' : '');
    const [x, , z] = position;
    const toward = Math.atan2(anchor[0] - x, anchor[2] - z);
    const half = Math.atan(Math.tan(lensFov(shot.lens) / 2) * FRAME_ASPECT);
    // 인물이 놓인 자리만큼 화각이 반대로 돈다
    const middle = toward + Math.atan(shot.x * Math.tan(half));
    const reach = shot.distance + 0.9;
    const edge = (a: number) => `${(x + Math.sin(a) * reach).toFixed(3)} ${(z + Math.cos(a) * reach).toFixed(3)}`;
    this.cone.setAttribute('d', `M${x.toFixed(3)} ${z.toFixed(3)}L${edge(middle - half)}L${edge(middle + half)}Z`);
    if (!whole) this.cone.setAttribute('fill', hex(CAMERA_COLORS[index]));
    this.dots.forEach((dot, i) => {
      const [cx, , cz] = i === index ? position : spots[i];
      dot.setAttribute('cx', cx.toFixed(3));
      dot.setAttribute('cy', cz.toFixed(3));
      dot.setAttribute('r', i === index ? '0.2' : '0.11');
      dot.setAttribute('opacity', i === index ? '1' : '0.75');
      dot.setAttribute('stroke', i === index && picked === 'camera' ? PICKED : 'none');
      dot.setAttribute('stroke-width', '0.07');
    });
  }
}

function shape(name: string, attributes: Readonly<Record<string, string | number>>): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, `${value}`);
  return element;
}
