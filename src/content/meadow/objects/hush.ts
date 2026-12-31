import { TUNED } from '../tuning';

const tuned = TUNED.hush;

/**
 * 정적: 가끔 세상이 숨을 멈춘다 (2026-12-31 사용자 요청: 초현실적이고 미스터리한 느낌을 더). 바람이 자고, 빗방울이 허공에 멈추고,
 * 하늘의 텔레비전이 모두 천천히 이쪽을 돌아보며 같은 방송(서 있는 사람)을 낸다. 걷던 거인도 선다. 끝나는 순간 번개가 치고 모두 다시 움직인다.
 * 시간만으로 정하므로 같은 시간이면 늘 같다. GPU와 DOM에 의존하지 않는다. 값은 튜닝 `hush`.
 */
export const HUSH = {
  /** 첫 정적이 시작하는 때(초) */
  get first() {
    return tuned.first;
  },
  /** 정적이 시작해서 다음 정적이 시작할 때까지(초) */
  get every() {
    return tuned.every;
  },
  /** 정적의 길이(초) */
  get length() {
    return tuned.length;
  },
  /** 잦아드는 시간과 깨어나는 시간(초). 깨어남은 번개와 함께라 갑작스럽다 */
  settle: 2.6,
  wake: 0.35,
};

const smoothstep = (t: number): number => {
  const x = Math.max(0, Math.min(1, t));
  return x * x * (3 - 2 * x);
};

/** 시각 `time`(초)의 정적 (0 보통 ~ 1 다 멈춤) */
export function hushLevel(time: number): number {
  const { first, every, length, settle, wake } = HUSH;
  if (time < first || length <= 0) return 0;
  const t = (time - first) % Math.max(every, length + 1);
  if (t > length) return 0;
  return smoothstep(t / settle) * smoothstep((length - t) / wake);
}
