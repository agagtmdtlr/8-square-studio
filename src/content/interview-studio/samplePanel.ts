import { button, el } from '../../lib/lookPanel/fields';
import type { PlaySession } from '../../runtime/session';
import { SAMPLE_GROUPS } from './samples';
import './benchPanel.css';

export interface SampleHost {
  pick(index: number): void;
  step(step: number): void;
  close(): void;
}

/** 견본 판 (docs/content/interviewStudio.md "견본"): 묶음마다 이름을 늘어놓고, 누르면 스튜디오가 그 화면이 된다. 자리와 모양은 조작 판과 같다 */
export class SamplePanel {
  readonly root = el('div', 'studio-bench studio-samples');
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly stop: () => void;
  private open = false;
  private visible = true;
  private picked = -2;

  constructor(private readonly session: PlaySession, host: SampleHost) {
    const head = el('div', 'studio-bench-head');
    const tools = el('div', 'studio-bench-tabs');
    tools.append(button('이전', '앞 견본', () => host.step(-1)), button('다음', '다음 견본', () => host.step(1)), button('닫기', '견본 판 닫기 (A)', () => host.close()));
    head.append(el('strong', undefined, '견본'), tools);
    this.root.append(head);
    for (const { title, looks } of SAMPLE_GROUPS) {
      const list = el('div', 'studio-bench-tabs');
      list.setAttribute('role', 'group');
      list.setAttribute('aria-label', title);
      for (const look of looks) {
        const index = this.buttons.length;
        this.buttons.push(button(look.title, `${title}: ${look.title}`, () => host.pick(index)));
      }
      list.append(...this.buttons.slice(-looks.length));
      this.root.append(el('span', 'studio-samples-title', title), list);
    }
    // 단추가 초점을 잡고 있으면 키가 단추로 간다
    this.root.addEventListener('click', (event) => event.target instanceof HTMLButtonElement && event.target.blur());
    document.body.append(this.root);
    this.stop = session.subscribe(() => this.show(this.open, this.visible));
    this.show(false);
  }

  show(open: boolean, visible = true): void {
    this.open = open;
    this.visible = visible;
    this.root.hidden = !open || !visible || !this.session.playing;
  }

  /** 지금 놓인 견본. 없으면 -1 */
  update(index: number): void {
    if (this.root.hidden || index === this.picked) return;
    this.picked = index;
    this.buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i === index)));
    this.buttons[index]?.scrollIntoView?.({ block: 'nearest' });
  }

  dispose(): void {
    this.stop();
    this.root.remove();
  }
}
