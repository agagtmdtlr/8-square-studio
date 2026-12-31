import { describe, expect, it } from 'vitest';
import { takeExcerpt } from '../../../lib/techPage/excerpt';
import { parseMath } from '../../../lib/techPage/math';
import { hdrActive } from '..';
import { SPONZA_STAGES, stageOf, type SponzaStage } from '../stages';
import { sponzaTech } from '.';

describe('Sponza 기술 페이지', () => {
  it('보이는 셰이더 자리가 모두 지금 소스에 있다', () => {
    for (const stage of sponzaTech.stages) for (const excerpt of stage.code) expect(takeExcerpt(excerpt).code.length, `${stage.id}: ${excerpt.note}`).toBeGreaterThan(0);
  });

  it('단계마다 왜 이 방법인지 있고, 식을 읽을 수 있으며 기호의 코드가 보이는 셰이더에 있다', () => {
    for (const stage of sponzaTech.stages) {
      const code = stage.code.map((c) => takeExcerpt(c).code).join('\n');
      expect(stage.why.length, stage.id).toBeGreaterThan(0);
      for (const { formula, symbols } of stage.why) {
        for (const tex of [...(formula ?? []), ...(symbols ?? []).map((s) => s.tex)]) expect(() => parseMath(tex)).not.toThrow();
        for (const s of symbols ?? []) expect(code.includes(s.code), `${stage.id}: ${s.code}`).toBe(true);
      }
    }
  });

  it('그림이 모두 있는 단계를 가리킨다', () => {
    const shots = sponzaTech.stages.flatMap((s) => [s.after, ...(s.before ? [s.before] : []), ...(s.buffers ?? [])]);
    for (const shot of shots) expect(Object.keys(SPONZA_STAGES)).toContain(shot.stage);
  });

  it('참고한 자료와 관련 자료를 겹쳐 적지 않고 링크가 있다', () => {
    const used = sponzaTech.stages.flatMap((s) => s.used ?? []);
    const related = sponzaTech.stages.flatMap((s) => s.related ?? []);
    expect(related.filter((r) => used.includes(r))).toEqual([]);
    for (const r of [...used, ...related]) expect(r.url).toMatch(/^https?:\/\//);
  });
});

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
