/** 이만큼(ms) 지나도 답이 없으면 기다리지 않고 메인 스레드에서 셈한다 */
const GIVE_UP_MS = 8000;

/**
 * 셈 하나를 워커에 맡긴다 (docs/lib/worker.md). 워커는 뜨자마자 셈해 결과를 한 번 `postMessage`한다.
 * 워커가 없는 환경(시험)·띄우기 실패·오류·시간 초과면 `compute`로 이 스레드에서 셈하므로 결과는 늘 같다.
 */
export function runInWorker<T>(create: () => Worker, compute: () => T, giveUpMs = GIVE_UP_MS): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    let worker: Worker | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let done = false;
    const finish = (take: () => T) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      worker?.terminate();
      try {
        resolve(take());
      } catch (error) {
        reject(error);
      }
    };
    if (typeof Worker === 'undefined') {
      finish(compute);
      return;
    }
    try {
      worker = create();
    } catch {
      finish(compute);
      return;
    }
    worker.onmessage = ({ data }: MessageEvent<T>) => finish(() => data);
    worker.onerror = () => finish(compute);
    timer = setTimeout(() => finish(compute), giveUpMs);
  });
}
