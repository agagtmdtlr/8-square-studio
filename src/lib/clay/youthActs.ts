/**
 * 커피 마시는 청년의 동작 차례 (docs/lib/clay.md "점토 청년"). 쉬는 동작(`Idle`, 되풀이)과 한 모금(`Sip`)뿐이다.
 * 쉬는 동작을 `YOUTH_ACTS.rests`번 하면 저절로 한 모금 마시고, 누르면 바로 마신다. 두 동작은 같은 자세로 시작하고 끝난다.
 * 누르면 쉬던 자세에서 짧게 섞어 갈아탄다. 노드·DOM을 모르고, 무엇을 몇 초 자리로 틀지만 낸다.
 */
export const YOUTH_ACTS = {
  /** 저절로 마시기까지 쉬는 동작을 되풀이하는 수 (한 번 약 8초) */
  rests: 2,
  /** 누르면 쉬던 자세에서 마시는 동작으로 갈아타는 시간 (초) */
  blend: 0.35,
} as const;

/** 이번 프레임에 틀 것. `from`이 있으면 쉬는 동작의 그 자리에서 `weight`만큼 `sip` 쪽으로 다가간다 */
export interface YouthPose {
  readonly act: 'idle' | 'sip';
  readonly seconds: number;
  readonly from: number | null;
  readonly weight: number;
}

export interface YouthActs {
  /** `dt`초 뒤 틀 것 */
  step(dt: number): YouthPose;
  /** 바로 한 모금 마신다. 이미 마시는 중이면 false */
  sip(): boolean;
}

export function createYouthActs(idleSeconds: number, sipSeconds: number): YouthActs {
  let act: 'idle' | 'sip' = 'idle';
  let at = 0;
  let rested = 0;
  let from: number | null = null;
  const start = (next: 'idle' | 'sip', seconds: number, blendFrom: number | null) => {
    act = next;
    at = seconds;
    rested = 0;
    from = blendFrom;
  };
  return {
    step(dt) {
      at += dt;
      if (act === 'sip' && at >= sipSeconds) start('idle', Math.min(at - sipSeconds, idleSeconds), null);
      else if (act === 'idle' && at >= idleSeconds) {
        at = Math.min(at - idleSeconds, idleSeconds);
        rested++;
        if (rested >= YOUTH_ACTS.rests) start('sip', at, null);
      }
      if (from !== null && at >= YOUTH_ACTS.blend) from = null;
      const t = at / YOUTH_ACTS.blend;
      return { act, seconds: at, from, weight: from === null ? 1 : t * t * (3 - 2 * t) };
    },
    sip() {
      if (act === 'sip') return false;
      start('sip', 0, at);
      return true;
    },
  };
}
