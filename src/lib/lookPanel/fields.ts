/** 배포 사이트의 패널들이 함께 쓰는 DOM 칸 (룩 패널, 인터뷰 스튜디오의 조작 판). 모양은 쓰는 쪽 CSS가 `look-*` 이름에 입힌다 */

export const el = <K extends keyof HTMLElementTagNameMap>(tag: K, className?: string, text?: string): HTMLElementTagNameMap[K] => {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
};

export const button = (text: string, title: string, onClick: () => void): HTMLButtonElement => {
  const item = el('button', 'look-button', text);
  item.type = 'button';
  item.title = title;
  item.addEventListener('click', onClick);
  return item;
};

const shown = (value: number, step: number): string => {
  const digits = Math.max(0, Math.min(4, Math.ceil(-Math.log10(step))));
  return value.toFixed(digits);
};

/** 수 하나의 막대와 숫자 */
export function numberControl(min: number, max: number, step: number, read: () => number, write: (value: number) => void): { root: HTMLElement; refresh(): void } {
  const root = el('span', 'look-number');
  const range = el('input');
  range.type = 'range';
  range.min = String(min);
  range.max = String(max);
  range.step = String(step);
  const out = el('output');
  const refresh = () => {
    range.value = String(read());
    out.textContent = shown(read(), step);
  };
  range.addEventListener('input', () => {
    write(Number(range.value));
    out.textContent = shown(read(), step);
  });
  root.append(range, out);
  refresh();
  return { root, refresh };
}
