import type { PlaySession } from '../../runtime/session';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { TUNED } from './tuning';
import { FIELD_SHAPES, type FieldSequence } from './fields';

/** 플레이 중의 조작 (하단 안내에 이 차례로) */
export const FLOW_CONTROLS: readonly ControlHint[] = [
  [['휠', 'Space', `1~${FIELD_SHAPES.length}`], '모양 바꾸기'],
  [['[', ']'], '자유도'],
  [['마우스'], '흐름 쓸기'],
  [['왼쪽 단추'], '흩뜨리기'],
  [['오른쪽 단추'], '감아 모으기'],
  [['W', 'A', 'S', 'D'], '날기'],
  [['Esc'], '멈춤'],
];

/** 플레이하는 동안 화면 아래에 지금 모양의 이름과 조작 안내를 띄운다 (2026-12-31 사용자 요청). 시작·멈춤 화면에서는 카드가 대신한다 */
export class ControlBar {
  private readonly bar = document.createElement('div');
  private readonly shape = document.createElement('strong');
  private readonly freedom = document.createElement('b');
  private shown = '';
  private readonly stop: () => void;

  constructor(
    session: PlaySession,
    private readonly fields: FieldSequence,
  ) {
    this.bar.className = 'flow-controls';
    this.bar.append(this.shape);
    for (const [keys, action] of FLOW_CONTROLS) {
      const item = document.createElement('span');
      for (const key of keys) {
        const kbd = document.createElement('kbd');
        kbd.textContent = key;
        item.append(kbd);
      }
      item.append(action);
      if (action === '자유도') item.append(' ', this.freedom);
      this.bar.append(item);
    }
    document.body.append(this.bar);
    this.stop = session.subscribe(() => (this.bar.hidden = !session.playing));
    this.bar.hidden = !session.playing;
    this.update();
  }

  /** 모양이나 자유도가 바뀌었으면 글을 고친다 */
  update(): void {
    const { index } = this.fields;
    const freedom = TUNED.flow.freedom.toFixed(2);
    const shown = `${index} ${freedom}`;
    if (shown === this.shown) return;
    this.shown = shown;
    this.freedom.textContent = freedom;
    this.shape.textContent = `${index + 1} ${FIELD_SHAPES[index].label}`;
  }

  dispose(): void {
    this.stop();
    this.bar.remove();
  }
}
