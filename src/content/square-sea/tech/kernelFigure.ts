import { el } from '../../../lib/techPage/dom';

/** 2차 B-스플라인의 한 축: 세 칸에 나누는 몫. 셰이더 `weights`와 같은 식이다 */
export const kernel = (x: number): readonly [number, number, number] => {
  const d = x - Math.floor(x) - 0.5;
  return [0.5 * (0.5 - d) ** 2, 0.75 - d * d, 0.5 * (0.5 + d) ** 2];
};

const CELLS = [7, 5] as const;
const SIZE = 90;
const NS = 'http://www.w3.org/2000/svg';
const svg = (tag: string, attrs: Readonly<Record<string, string | number>>): SVGElement => {
  const node = document.createElementNS(NS, tag);
  for (const [name, value] of Object.entries(attrs)) node.setAttribute(name, String(value));
  return node;
};

/** 입자 하나를 끌어 둘레 칸에 나누는 몫을 보는 그림. 3차원의 27칸 가운데 입자가 든 층을 세로로 모두 합친 아홉 칸이다 */
export function kernelFigure(): HTMLElement {
  const root = svg('svg', { viewBox: `0 0 ${CELLS[0] * SIZE} ${CELLS[1] * SIZE}`, tabindex: 0, role: 'img', 'aria-label': '입자가 둘레 아홉 칸에 나누는 몫. 화살표로도 옮긴다' });
  const cells = Array.from({ length: CELLS[0] * CELLS[1] }, (_, i) => {
    const [x, y] = [(i % CELLS[0]) * SIZE, Math.floor(i / CELLS[0]) * SIZE];
    const box = svg('rect', { x: x + 1, y: y + 1, width: SIZE - 2, height: SIZE - 2, stroke: '#3c4a60', 'stroke-width': 1 });
    const text = svg('text', { x: x + SIZE / 2, y: y + SIZE - 12, 'text-anchor': 'middle', 'font-size': 15, fill: '#fff' });
    root.append(box, text);
    return { box, text };
  });
  const dot = svg('circle', { r: 9, fill: '#ffd27a', stroke: '#0b1220', 'stroke-width': 2 });
  root.append(dot);
  let at = [3.3, 2.35];
  const draw = () => {
    const [wx, wy] = at.map(kernel);
    const [cx, cy] = at.map(Math.floor);
    cells.forEach(({ box, text }, i) => {
      const share = (wx[(i % CELLS[0]) - cx + 1] ?? 0) * (wy[Math.floor(i / CELLS[0]) - cy + 1] ?? 0);
      box.setAttribute('fill', `rgb(42 130 170 / ${Math.min(1, share * 1.7)})`);
      text.textContent = share > 0 ? `${(share * 100).toFixed(1)}%` : '';
    });
    dot.setAttribute('cx', String(at[0] * SIZE));
    dot.setAttribute('cy', String(at[1] * SIZE));
  };
  /** 둘레 칸이 그림 밖으로 나가지 않는 자리까지만 */
  const move = (x: number, y: number) => {
    at = [x, y].map((v, a) => Math.min(CELLS[a] - 1.001, Math.max(1, v)));
    draw();
  };
  const follow = (event: PointerEvent) => {
    const box = root.getBoundingClientRect();
    move(((event.clientX - box.left) / box.width) * CELLS[0], ((event.clientY - box.top) / box.height) * CELLS[1]);
  };
  root.addEventListener('pointerdown', (event) => {
    root.setPointerCapture(event.pointerId);
    follow(event);
  });
  root.addEventListener('pointermove', (event) => root.hasPointerCapture(event.pointerId) && follow(event));
  root.addEventListener('keydown', (event) => {
    const step = ({ ArrowLeft: [-0.1, 0], ArrowRight: [0.1, 0], ArrowUp: [0, -0.1], ArrowDown: [0, 0.1] } as Record<string, number[]>)[event.key];
    if (!step) return;
    event.preventDefault();
    move(at[0] + step[0], at[1] + step[1]);
  });
  draw();
  return el('div', 'tp-try', el('h3', undefined, '입자를 끌어 보세요'), root as unknown as HTMLElement, el('p', undefined, '칸의 숫자는 입자가 그 칸에 주는 몫이고, 더하면 늘 100%입니다. 칸 경계를 넘을 때도 몫이 튀지 않고 이어집니다. 평면으로 줄여 그렸고, 실제로는 앞뒤 층까지 27칸입니다.'));
}
