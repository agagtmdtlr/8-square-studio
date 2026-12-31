import type { PlaySession } from '../session';
import { ScreenCard } from './screenCard';

/** 시작 카드 없이 화면을 바로 보이고, 캔버스를 누르면 플레이, Esc로 멈춘다 (기술 페이지 안에 작게 띄운 장면, docs/content/tech.md) */
export class ClickToPlay {
  private readonly stops: (() => void)[] = [];

  constructor(session: PlaySession, canvas: HTMLCanvasElement) {
    new ScreenCard().hide();
    const onClick = () => session.play();
    const onKey = (event: KeyboardEvent) => {
      if (event.code === 'Escape') session.pause();
    };
    canvas.addEventListener('click', onClick);
    window.addEventListener('keydown', onKey);
    this.stops.push(
      () => canvas.removeEventListener('click', onClick),
      () => window.removeEventListener('keydown', onKey),
    );
  }

  dispose(): void {
    for (const stop of this.stops.splice(0)) stop();
  }
}
