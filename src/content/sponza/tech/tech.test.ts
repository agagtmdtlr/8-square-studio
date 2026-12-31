import { describe, expect, it } from 'vitest';
import { hdrActive } from '..';
import { SPONZA_STAGES, stageOf, type SponzaStage } from '../stages';

describe('단계 보기', () => {
  it('주소에 없거나 모르는 이름이면 평소 장면이다', () => {
    expect(stageOf('?content=sponza')).toBeNull();
    expect(stageOf('?stage=toString')).toBeNull();
    expect(stageOf('?stage=shadow')).toBe(SPONZA_STAGES.shadow);
  });

  it('빛 단계는 후처리 없이, 카메라 단계부터 HDR로 그린다', () => {
    const hdr = (stage: SponzaStage) => hdrActive(stage.post, true, stage.post.length > 0);
    expect(hdr(SPONZA_STAGES.gi)).toBe(false);
    expect(hdr(SPONZA_STAGES.camera)).toBe(true);
    expect(SPONZA_STAGES.bloom.post).toEqual(['bloom', 'hdrCamera']);
  });
});
