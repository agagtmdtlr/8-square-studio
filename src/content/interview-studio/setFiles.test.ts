import { describe, expect, it } from 'vitest';
import { SetFiles } from './setFiles';

/** 손으로 풀어 주는 받기 */
function bench() {
  const asked: string[] = [];
  const adopted: string[] = [];
  const errors: unknown[] = [];
  const open = new Map<string, { done: () => Promise<void>; fail: () => Promise<void> }>();
  const settle = () => new Promise<void>((resolve) => setTimeout(resolve));
  const files = new SetFiles(
    (name) => {
      asked.push(name);
      return new Promise((resolve, reject) => {
        open.set(name, { done: () => (resolve(new ArrayBuffer(0)), settle()), fail: () => (reject(new Error(name)), settle()) });
      });
    },
    (name) => void adopted.push(name),
    (error) => void errors.push(error),
  );
  return { files, asked, adopted, errors, open };
}

describe('배경 파일 받는 차례', () => {
  it('시작하기 전에는 고른 것만 받고, 시작하면 나머지를 하나씩 받는다', async () => {
    const { files, asked, adopted, open } = bench();
    files.want('paper');
    expect(asked).toEqual([]);
    files.fill();
    expect(asked).toEqual(['black']);
    await open.get('black')!.done();
    expect(adopted).toEqual(['black']);
    expect(asked).toEqual(['black', 'study']);
  });

  it('고른 배경은 차례를 기다리지 않고, 두 번 받지 않는다', async () => {
    const { files, asked, open } = bench();
    files.fill();
    files.want('bare');
    files.want('bare');
    expect(asked).toEqual(['black', 'bare']);
    // 고른 것을 받는 동안에는 미리 받기를 늘리지 않는다
    await open.get('black')!.done();
    expect(asked).toEqual(['black', 'bare']);
    await open.get('bare')!.done();
    expect(asked).toEqual(['black', 'bare', 'study']);
  });

  it('받지 못한 배경은 알리고, 다시 고를 때 한 번 더 받는다', async () => {
    const { files, asked, errors, open } = bench();
    files.want('study');
    await open.get('study')!.fail();
    files.want('study');
    expect(files.failed('study')).toBe(true);
    expect(errors).toHaveLength(1);
    expect(asked).toEqual(['study']);
    files.want('paper');
    files.want('study');
    expect(asked).toEqual(['study', 'study']);
    expect(files.failed('study')).toBe(false);
  });

  it('떠난 뒤에 온 파일은 버린다', async () => {
    const { files, asked, adopted, open } = bench();
    files.fill();
    files.dispose();
    await open.get('black')!.done();
    expect(adopted).toEqual([]);
    expect(asked).toEqual(['black']);
  });
});
