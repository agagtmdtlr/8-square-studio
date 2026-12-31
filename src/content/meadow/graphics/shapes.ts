import { giantBodyArrays } from '../objects/giantBody';
import { groundArrays } from './look';

/** 셈이 긴 초원의 메시: 휜 땅과 거인의 몸. 상수로만 정해져 언제 어디서 셈해도 같다 */
export interface MeadowShapes {
  readonly ground: ReturnType<typeof groundArrays>;
  readonly giant: ReturnType<typeof giantBodyArrays>;
}

export const buildMeadowShapes = (): MeadowShapes => ({ ground: groundArrays(), giant: giantBodyArrays() });
