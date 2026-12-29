import { describe, expect, it } from 'vitest';
import { ClayYouth } from './clayYouth';

describe('점토 청년', () => {
  it('모델을 받지 못하면 알리고, 그동안 움직이거나 마시게 해도 아무 일이 없다', async () => {
    const errors: unknown[] = [];
    let poses = 0;
    const youth = new ClayYouth(() => Promise.reject(new Error('404')), (e) => errors.push(e), () => poses++);
    youth.step(1);
    expect(youth.sip()).toBe(false);
    await youth.ready;
    expect(errors).toHaveLength(1);
    expect(poses).toBe(0);
    expect(youth.node.children).toHaveLength(0);
  });
});
