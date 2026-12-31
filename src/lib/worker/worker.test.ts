import { afterEach, describe, expect, it, vi } from 'vitest';
import { runInWorker } from '.';

/** 띄운 뒤 `act`로 답하거나 죽는 가짜 워커 */
class FakeWorker {
  onmessage: ((event: { data: unknown }) => void) | null = null;
  onerror: (() => void) | null = null;
  terminated = 0;
  constructor(act: (worker: FakeWorker) => void) {
    queueMicrotask(() => act(this));
  }
  terminate(): void {
    this.terminated++;
  }
}

const make = (act: (worker: FakeWorker) => void) => {
  const worker = new FakeWorker(act);
  return { worker, create: () => worker as unknown as Worker };
};

describe('워커에 셈 맡기기', () => {
  afterEach(() => vi.unstubAllGlobals());

  it('워커가 없으면 이 스레드에서 셈한다', async () => {
    vi.stubGlobal('Worker', undefined);
    const create = vi.fn();
    expect(await runInWorker(create, () => 3)).toBe(3);
    expect(create).not.toHaveBeenCalled();
  });

  it('워커의 답을 쓰고 워커를 끝낸다', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const compute = vi.fn(() => 1);
    const { worker, create } = make((w) => w.onmessage?.({ data: 7 }));
    expect(await runInWorker(create, compute)).toBe(7);
    expect(compute).not.toHaveBeenCalled();
    expect(worker.terminated).toBe(1);
  });

  it('띄우지 못하거나 죽거나 답이 늦으면 이 스레드에서 셈한다', async () => {
    vi.stubGlobal('Worker', FakeWorker);
    const thrown = () => {
      throw new Error('못 띄움');
    };
    expect(await runInWorker(thrown, () => 1)).toBe(1);
    expect(await runInWorker(make((w) => w.onerror?.()).create, () => 2)).toBe(2);
    const late = make(() => {});
    expect(await runInWorker(late.create, () => 3, 5)).toBe(3);
    expect(late.worker.terminated).toBe(1);
  });

  it('셈이 던지면 약속이 깨진다', async () => {
    vi.stubGlobal('Worker', undefined);
    await expect(runInWorker(vi.fn(), () => { throw new Error('셈 실패'); })).rejects.toThrow('셈 실패');
  });
});
