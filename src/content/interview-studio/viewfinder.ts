import type { Vec3 } from '../../lib/math/math';
import type { PlaySession } from '../../runtime/session';
import { INTERVIEWER, PAPER, paperLine } from './layout';
import { GELS, MOODS, PAPER_TITLES, PAPERS, type Palette } from './color';
import type { LightMode, lampSpots } from './lighting';
import { CAMERA_COLORS, crossedLine, frameShare, lensFov, FRAME_ASPECT, SHOTS, type Shot, type ShotInfo } from './shots';
import { WHOLE } from './director';
import './viewfinder.css';

const SVG = 'http://www.w3.org/2000/svg';
const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`;

/** 지도에 담는 바닥 (m): 왼쪽 위가 (minX, minZ), 위쪽이 배경 */
const MAP = { minX: -2.6, minZ: -2.4, width: 6.2, height: 6 } as const;

export interface FinderView {
  readonly index: number;
  readonly info: ShotInfo;
  readonly shot: Shot;
  readonly anchor: Vec3;
  readonly position: Vec3;
  readonly edited: boolean;
  readonly keepFace: boolean;
  /** 화면 비율 */
  readonly aspect: number;
  readonly guides: boolean;
  readonly text: boolean;
  /** 카메라마다 서 있는 자리 */
  readonly spots: readonly Vec3[];
  readonly light: { readonly mode: LightMode; readonly contrast: number; readonly lamps: ReturnType<typeof lampSpots> };
  readonly palette: Palette;
  /** 전체 보기에서 카메라 머리 위의 화면 자리 (0~1, 왼쪽 위에서). 없으면 숨긴다 */
  readonly tags: readonly (readonly [number, number] | null)[] | null;
}

/** 높이를 말로 */
const heightWord = (rise: number): string => (rise > 0.12 ? '눈보다 높게' : rise < -0.12 ? '눈보다 낮게' : '눈높이');

/** 화면에 적는 렌즈·거리·각도 */
export const specOf = (shot: Shot): string => `${Math.round(shot.lens)}mm · ${shot.distance.toFixed(1)}m · ${Math.abs(Math.round(shot.angle))}도 · ${heightWord(shot.rise)}`;

/** 명암비를 말로 */
const contrastText = (contrast: number): string => (contrast === 0 ? '얼굴을 비추는 등 없음' : contrast > 12 ? '명암 아주 셈' : `명암 ${contrast < 3 ? contrast.toFixed(1) : Math.round(contrast)}:1`);

/** 배경 색과 조명 색을 한 줄로. 처음 색이면 비운다 */
export function colorText(palette: Palette): string {
  if (palette.plain) return '';
  const mood = MOODS[palette.mood];
  const parts = `배경 ${PAPER_TITLES[PAPERS[palette.paper]]}, 빛 ${GELS[palette.gel]?.title ?? '흰색'}`;
  return mood ? `색 무드: ${mood.title}. ${mood.note} (${parts})` : `색: ${parts}`;
}

export interface FinderActions {
  camera(index: number): void;
  light(): void;
  paper(): void;
  gel(): void;
  mood(): void;
}

/** 뷰파인더 겹판 (HTML). 플레이 중에만 보인다 */
export class Viewfinder {
  private readonly root = document.createElement('div');
  private readonly frame = document.createElement('div');
  private readonly guides = document.createElement('div');
  private readonly label = document.createElement('div');
  private readonly title = document.createElement('strong');
  private readonly note = document.createElement('span');
  private readonly spec = document.createElement('span');
  private readonly light = document.createElement('span');
  private readonly color = document.createElement('span');
  private readonly bar = document.createElement('div');
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly tags: HTMLButtonElement[];
  private readonly map = new FloorMap();
  private readonly stop: () => void;

  constructor(session: PlaySession, actions: FinderActions) {
    this.root.className = 'studio-finder';
    this.frame.className = 'studio-frame';
    this.guides.className = 'studio-guides';
    this.label.className = 'studio-label';
    this.spec.className = 'studio-spec';
    this.bar.className = 'studio-bar';
    this.light.className = 'studio-light';
    this.color.className = 'studio-color';
    this.label.append(this.title, this.note, this.spec, this.light, this.color);
    this.frame.append(this.guides, this.label, this.map.root);
    const button = (text: string, label: string, press: () => void, className = '') => {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = text;
      element.title = label;
      element.setAttribute('aria-label', label);
      if (className) element.className = className;
      element.addEventListener('click', () => {
        press();
        // 단추가 초점을 잡고 있으면 키가 단추로 간다
        element.blur();
      });
      return element;
    };
    const camera = (index: number, className = '') => {
      const element = button(`${index + 1}`, `${SHOTS[index].title} (${index + 1})`, () => actions.camera(index), className);
      element.style.setProperty('--clay', hex(CAMERA_COLORS[index]));
      return element;
    };
    this.buttons.push(button('전체', '스튜디오 전체 (0)', () => actions.camera(WHOLE)), ...SHOTS.map((_, i) => camera(i)));
    this.tags = SHOTS.map((_, i) => camera(i, 'studio-tag'));
    this.bar.append(...this.buttons, button('조명', '조명 바꾸기 (L)', () => actions.light()), button('무드', '색 무드 바꾸기 (M)', () => actions.mood()), button('배경색', '배경 종이 색만 바꾸기 (B)', () => actions.paper()), button('빛색', '조명 색만 바꾸기 (K)', () => actions.gel()));
    this.root.append(this.frame, ...this.tags, this.bar);
    document.body.append(this.root);
    this.stop = session.subscribe(() => (this.root.hidden = !session.playing));
    this.root.hidden = !session.playing;
  }

  update(view: FinderView): void {
    if (this.root.hidden) return;
    const { info, shot, index } = view;
    const whole = index === WHOLE;
    const share = frameShare(view.aspect);
    this.frame.style.width = `${share.width * 100}%`;
    this.frame.style.height = `${share.height * 100}%`;
    this.guides.hidden = whole || !view.guides;
    this.map.root.style.display = whole || !view.guides ? 'none' : '';
    this.label.hidden = !view.text;
    this.bar.hidden = !view.text;
    write(this.title, whole ? info.title : `${index + 1}. ${info.title}`);
    write(this.note, crossedLine(shot) && !whole ? '180도 선을 넘었어요. 보는 쪽이 뒤집혀 보여요' : info.note);
    this.spec.hidden = whole;
    write(this.spec, `${specOf(shot)}${view.keepFace ? ' · 얼굴 크기 지킴' : ''}${view.edited ? ' · 손본 구도' : ''}`);
    const { mode, contrast } = view.light;
    write(this.light, `조명: ${mode.title}. ${mode.note} (${contrastText(contrast)})`);
    const color = colorText(view.palette);
    this.color.hidden = color === '';
    write(this.color, color);
    this.buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i - 1 === index)));
    this.tags.forEach((tag, i) => {
      const at = view.text ? view.tags?.[i] : null;
      tag.hidden = !at;
      if (at) tag.style.transform = `translate(${(at[0] * 100).toFixed(2)}vw, ${(at[1] * 100).toFixed(2)}vh) translate(-50%, -100%)`;
    });
    if (!whole && view.guides) this.map.draw(view);
  }

  dispose(): void {
    this.stop();
    this.root.remove();
  }
}

function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}

/** 위에서 본 스튜디오: 배경 종이, 인물과 인터뷰어를 잇는 180도 선, 카메라와 화각 */
class FloorMap {
  readonly root = document.createElementNS(SVG, 'svg');
  private readonly line = shape('line', { 'stroke-width': 0.05, 'stroke-dasharray': '0.16 0.12' });
  private readonly cone = shape('path', { 'fill-opacity': 0.42 });
  /** 조명: 밝을수록 큰 마름모 */
  private readonly lamps = Array.from({ length: 4 }, () => shape('path', { fill: '#ffd76a' }));
  private readonly dots = SHOTS.map((_, i) => shape('circle', { fill: hex(CAMERA_COLORS[i]) }));

  constructor() {
    this.root.setAttribute('viewBox', `${MAP.minX} ${MAP.minZ} ${MAP.width} ${MAP.height}`);
    this.root.setAttribute('class', 'studio-map');
    this.root.setAttribute('aria-hidden', 'true');
    const paper = Array.from({ length: 41 }, (_, i) => paperLine(i / 40)).map(([x, z], i) => `${i ? 'L' : 'M'}${x.toFixed(2)} ${z.toFixed(2)}`).join('');
    const { floor } = PAPER;
    const [sx, sz] = [INTERVIEWER[0], INTERVIEWER[2]];
    // 선은 두 사람을 지나 양 끝까지 잇는다
    for (const [key, value] of Object.entries({ x1: sx * -0.9, y1: sz * -0.9 < PAPER.back + floor ? PAPER.back + floor : sz * -0.9, x2: sx * 2.1, y2: sz * 2.1 })) this.line.setAttribute(key, `${value}`);
    this.root.append(
      shape('path', { d: paper, fill: 'none', stroke: '#f3e3c6', 'stroke-width': 0.12, 'stroke-linecap': 'round' }),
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

  draw({ index, shot, position, anchor, spots, light }: FinderView): void {
    light.lamps.forEach(({ at, power }, i) => {
      const size = power > 0.02 ? 0.12 + 0.1 * Math.min(1, power / 3) : 0;
      this.lamps[i].setAttribute('d', `M${(at[0] - size).toFixed(3)} ${at[2].toFixed(3)}L${at[0].toFixed(3)} ${(at[2] - size).toFixed(3)}L${(at[0] + size).toFixed(3)} ${at[2].toFixed(3)}L${at[0].toFixed(3)} ${(at[2] + size).toFixed(3)}Z`);
    });
    this.line.setAttribute('stroke', crossedLine(shot) ? '#ff5a4a' : '#fff4e0');
    const [x, , z] = position;
    const toward = Math.atan2(anchor[0] - x, anchor[2] - z);
    const half = Math.atan(Math.tan(lensFov(shot.lens) / 2) * FRAME_ASPECT);
    // 인물이 놓인 자리만큼 화각이 반대로 돈다
    const middle = toward + Math.atan(shot.x * Math.tan(half));
    const reach = shot.distance + 0.9;
    const edge = (a: number) => `${(x + Math.sin(a) * reach).toFixed(3)} ${(z + Math.cos(a) * reach).toFixed(3)}`;
    this.cone.setAttribute('d', `M${x.toFixed(3)} ${z.toFixed(3)}L${edge(middle - half)}L${edge(middle + half)}Z`);
    this.cone.setAttribute('fill', hex(CAMERA_COLORS[index]));
    this.dots.forEach((dot, i) => {
      const [cx, , cz] = i === index ? position : spots[i];
      dot.setAttribute('cx', cx.toFixed(3));
      dot.setAttribute('cy', cz.toFixed(3));
      dot.setAttribute('r', i === index ? '0.2' : '0.11');
      dot.setAttribute('opacity', i === index ? '1' : '0.75');
    });
  }
}

function shape(name: string, attributes: Readonly<Record<string, string | number>>): SVGElement {
  const element = document.createElementNS(SVG, name);
  for (const [key, value] of Object.entries(attributes)) element.setAttribute(key, `${value}`);
  return element;
}
