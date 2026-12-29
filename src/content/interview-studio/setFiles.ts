import { SETS, type SetName } from './sets';
import type { FiledSet } from './studioLook';

type State = 'loading' | 'done' | 'failed';
const FILED = SETS.map((s) => s.key).filter((key): key is FiledSet => key !== 'paper');

/**
 * 배경 파일을 받는 차례 (docs/content/interviewStudio.md "스튜디오 파일"): 고른 배경은 바로 받고, 나머지는 놀이를 시작한 뒤 하나씩 미리 받는다.
 * 받지 못한 배경은 다른 것을 골랐다가 다시 고르면 한 번 더 받는다. DOM과 GPU를 모른다.
 */
export class SetFiles {
  private readonly states = new Map<FiledSet, State>();
  private wanted: SetName | null = null;
  private filling = false;
  private stopped = false;

  constructor(
    private readonly load: (name: FiledSet) => Promise<ArrayBuffer>,
    /** 받은 파일로 배경을 짓는다 */
    private readonly adopt: (name: FiledSet, bytes: ArrayBuffer) => void,
    private readonly onFail: (error: unknown) => void,
  ) {}

  failed(name: SetName): boolean {
    return name !== 'paper' && this.states.get(name) === 'failed';
  }

  /** 지금 고른 배경 (프레임마다 불러도 된다) */
  want(name: SetName): void {
    const again = name !== this.wanted;
    this.wanted = name;
    if (name === 'paper') return;
    const state = this.states.get(name);
    if (!state || (state === 'failed' && again)) this.fetch(name);
  }

  /** 아직 받지 않은 배경을 하나씩 받기 시작한다 */
  fill(): void {
    this.filling = true;
    this.next();
  }

  /** 늦게 온 파일을 버리고 더 받지 않는다 */
  dispose(): void {
    this.stopped = true;
  }

  private next(): void {
    if (this.stopped || !this.filling || [...this.states.values()].includes('loading')) return;
    const name = FILED.find((key) => !this.states.has(key));
    if (name) this.fetch(name);
  }

  private fetch(name: FiledSet): void {
    this.states.set(name, 'loading');
    this.load(name)
      .then((bytes) => {
        if (this.stopped) return;
        this.adopt(name, bytes);
        this.states.set(name, 'done');
      })
      .catch((error: unknown) => {
        this.states.set(name, 'failed');
        if (!this.stopped) this.onFail(error);
      })
      .then(() => this.next());
  }
}
