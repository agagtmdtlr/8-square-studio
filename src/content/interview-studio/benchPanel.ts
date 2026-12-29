import type { Vec3 } from '../../lib/math/math';
import { button, el, numberControl } from '../../lib/lookPanel/fields';
import type { PlaySession } from '../../runtime/session';
import { BACKDROP_LIMITS, LAMP_LIMITS, type Piece } from './bench';
import type { FloorMap } from './floorMap';
import { LAMP_TITLES, LAMPS } from './lighting';
import { LIMITS } from './shots';
import './benchPanel.css';

/** 막대 하나 */
interface Slider {
  readonly key: string;
  readonly label: string;
  readonly range: readonly [min: number, max: number];
  readonly step: number;
}

const LAMP_SLIDERS: readonly Slider[] = [
  { key: 'power', label: '밝기', range: LAMP_LIMITS.power, step: 0.05 },
  { key: 'kelvin', label: '색온도', range: LAMP_LIMITS.kelvin, step: 50 },
  { key: 'height', label: '높이', range: LAMP_LIMITS.height, step: 0.05 },
  { key: 'size', label: '크기', range: LAMP_LIMITS.size, step: 0.05 },
  { key: 'beam', label: '모으기', range: LAMP_LIMITS.beam, step: 0.5 },
  { key: 'angle', label: '각도', range: LAMP_LIMITS.angle, step: 1 },
  { key: 'distance', label: '거리', range: LAMP_LIMITS.distance, step: 0.05 },
];
const BACKDROP_SLIDERS: readonly Slider[] = [
  { key: 'z', label: '앞뒤', range: BACKDROP_LIMITS.z, step: 0.05 },
  { key: 'x', label: '좌우', range: BACKDROP_LIMITS.x, step: 0.05 },
  { key: 'turn', label: '돌리기', range: BACKDROP_LIMITS.turn, step: 1 },
];
const CAMERA_SLIDERS: readonly Slider[] = [
  { key: 'lens', label: '렌즈', range: LIMITS.lens, step: 1 },
  { key: 'angle', label: '각도', range: LIMITS.angle, step: 1 },
  { key: 'distance', label: '거리', range: LIMITS.distance, step: 0.05 },
  { key: 'rise', label: '높이', range: LIMITS.rise, step: 0.05 },
  { key: 'x', label: '인물 가로', range: [-LIMITS.place, LIMITS.place], step: 0.01 },
  { key: 'y', label: '인물 세로', range: [-LIMITS.place, LIMITS.place], step: 0.01 },
];
const PIECES: readonly { readonly piece: Piece; readonly title: string; readonly sliders: readonly Slider[]; readonly color: boolean }[] = [
  ...LAMPS.map((piece) => ({ piece, title: LAMP_TITLES[piece], sliders: LAMP_SLIDERS, color: true })),
  { piece: 'backdrop', title: '배경', sliders: BACKDROP_SLIDERS, color: true },
  { piece: 'camera', title: '카메라', sliders: CAMERA_SLIDERS, color: false },
];

/** 판이 콘텐츠에 묻고 시키는 것 */
export interface BenchHost {
  number(piece: Piece, key: string): number;
  setNumber(piece: Piece, key: string, value: number): void;
  /** sRGB */
  color(piece: Piece): Vec3;
  setColor(piece: Piece, color: Vec3): void;
  /** 평면도의 (x, z)에 있는 것 */
  pieceAt(x: number, z: number): Piece | null;
  /** 바닥 자리 (배경은 옮긴 양) */
  spot(piece: Piece): readonly [x: number, z: number];
  move(piece: Piece, x: number, z: number): void;
  /** 전체 보기에는 고를 카메라가 없다 */
  hasCamera(): boolean;
  pick(piece: Piece): void;
  reset(): void;
  close(): void;
}

const toHex = (c: Vec3): string => `#${c.map((v) => Math.round(Math.min(1, Math.max(0, v)) * 255).toString(16).padStart(2, '0')).join('')}`;
const fromHex = (hex: string): Vec3 => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255) as unknown as Vec3;

/**
 * 조작 판 (docs/content/interviewStudio.md "직접 옮기기"): 크게 띄운 평면도에서 끌어 옮기고, 고른 것의 값을 막대로 바꾼다.
 * 평면도에서 누르기 시작한 것만 움직인다. 캔버스와 따로라 등을 끌어도 카메라가 돌지 않는다.
 */
export class BenchPanel {
  readonly root = el('div', 'studio-bench');
  private readonly slot = el('div', 'studio-bench-map');
  private readonly tabs: HTMLButtonElement[];
  private readonly pages: { readonly root: HTMLElement; refresh(): void }[];
  private readonly stop: () => void;
  private readonly abort = new AbortController();
  private open = false;
  /** `H`로 숨기지 않았다 */
  private visible = true;
  private drag: { readonly piece: Piece; readonly dx: number; readonly dz: number } | null = null;

  constructor(private readonly session: PlaySession, private readonly map: FloorMap, private readonly host: BenchHost) {
    const head = el('div', 'studio-bench-head');
    head.append(el('strong', undefined, '직접 옮기기'), button('닫기', '조작 판 닫기 (E)', () => host.close()));
    const tabs = el('div', 'studio-bench-tabs');
    this.tabs = PIECES.map(({ piece, title }) => button(title, `${title} 고르기`, () => host.pick(piece)));
    tabs.append(...this.tabs);
    this.pages = PIECES.map((info) => this.page(info));
    this.root.append(head, this.slot, tabs, ...this.pages.map((p) => p.root), button('프리셋으로 되돌리기', '조명, 배경, 카메라를 모두 프리셋으로 (R)', () => host.reset()));
    this.listen();
    document.body.append(this.root);
    this.stop = session.subscribe(() => this.show(this.open, this.visible));
    this.show(false);
  }

  /** 판을 열면 평면도를 판 안으로 옮기고, 닫으면 돌려보낼 수 있게 비운다 */
  show(open: boolean, visible = true): void {
    this.open = open;
    this.visible = visible;
    this.root.hidden = !open || !visible || !this.session.playing;
    this.map.grabbable = open;
    if (open && this.map.root.parentElement !== this.slot) this.slot.append(this.map.root);
    if (!open) this.drag = null;
  }

  update(picked: Piece): void {
    if (this.root.hidden) return;
    const camera = this.host.hasCamera();
    PIECES.forEach(({ piece }, i) => {
      this.tabs[i].setAttribute('aria-pressed', String(piece === picked));
      this.tabs[i].hidden = piece === 'camera' && !camera;
      this.pages[i].root.hidden = piece !== picked || (piece === 'camera' && !camera);
      if (!this.pages[i].root.hidden) this.pages[i].refresh();
    });
  }

  dispose(): void {
    this.abort.abort();
    this.stop();
    this.root.remove();
  }

  private page({ piece, sliders, color }: (typeof PIECES)[number]): { readonly root: HTMLElement; refresh(): void } {
    const root = el('div', 'studio-bench-page');
    const { host } = this;
    const refreshes: (() => void)[] = [];
    const row = (label: string, field: HTMLElement) => {
      const line = el('label', 'studio-bench-row');
      line.append(el('span', undefined, label), field);
      root.append(line);
    };
    if (color) {
      const input = el('input');
      input.type = 'color';
      input.addEventListener('input', () => host.setColor(piece, fromHex(input.value)));
      refreshes.push(() => {
        // 고르는 중에는 고르개를 건드리지 않는다
        if (document.activeElement !== input) input.value = toHex(host.color(piece));
      });
      input.addEventListener('change', () => input.blur());
      row('색', input);
    }
    for (const { key, label, range, step } of sliders) {
      const control = numberControl(range[0], range[1], step, () => host.number(piece, key), (value) => host.setNumber(piece, key, value));
      refreshes.push(() => control.refresh());
      row(label, control.root);
    }
    return { root, refresh: () => refreshes.forEach((f) => f()) };
  }

  private listen(): void {
    const { signal } = this.abort;
    const { map, host } = this;
    const at = (event: PointerEvent) => map.floorAt(event.clientX, event.clientY);
    map.root.addEventListener(
      'pointerdown',
      (event) => {
        if (!this.open || event.button !== 0) return;
        const [x, z] = at(event);
        const piece = host.pieceAt(x, z);
        if (!piece) return;
        event.preventDefault();
        host.pick(piece);
        const [px, pz] = host.spot(piece);
        this.drag = { piece, dx: px - x, dz: pz - z };
        try {
          map.root.setPointerCapture(event.pointerId);
        } catch {
          /* 이미 사라진 포인터면 판 안에서만 끈다 */
        }
      },
      { signal },
    );
    map.root.addEventListener(
      'pointermove',
      (event) => {
        if (!this.open) return;
        const [x, z] = at(event);
        if (this.drag) host.move(this.drag.piece, x + this.drag.dx, z + this.drag.dz);
        else map.root.style.cursor = host.pieceAt(x, z) ? 'grab' : '';
      },
      { signal },
    );
    for (const name of ['pointerup', 'pointercancel'] as const) map.root.addEventListener(name, () => (this.drag = null), { signal });
    // 막대를 화살표로 움직일 때 구도까지 함께 움직이지 않게 한다
    this.root.addEventListener('keydown', (event) => event.key.startsWith('Arrow') && event.stopPropagation(), { signal });
    // 놓고 나면 키가 다시 스튜디오로 간다
    this.root.addEventListener('pointerup', () => requestAnimationFrame(() => document.activeElement instanceof HTMLInputElement && document.activeElement.type === 'range' && document.activeElement.blur()), { signal });
    this.root.addEventListener('click', (event) => event.target instanceof HTMLButtonElement && event.target.blur(), { signal });
  }
}
