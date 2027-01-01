import { describe, expect, it } from 'vitest';
import type { StageSet } from '../lib/stageView';
import { takeExcerpt } from '../lib/techPage/excerpt';
import { parseMath } from '../lib/techPage/math';
import { tocOf } from '../lib/techPage/toc';
import { SPONZA_STAGES } from './sponza/stages';
import { TECH_PAGES } from './techPages';

const STAGES = import.meta.glob<{ readonly STAGES?: StageSet }>('./*/stages.ts');

/** 콘텐츠가 `?stage=`로 여는 이름들 */
async function stageNames(id: string): Promise<string[]> {
  if (id === 'sponza') return Object.keys(SPONZA_STAGES);
  const set = (await STAGES[`./${id}/stages.ts`]()).STAGES;
  return Object.keys(set!.stages);
}

describe.each(Object.entries(TECH_PAGES))('기술 페이지 %s', (id, open) => {
  it('보이는 코드가 지금 소스에 있고, 식을 읽을 수 있으며 기호의 코드가 보이는 코드에 있다', async () => {
    const page = await open();
    expect(page.content).toBe(id);
    for (const excerpt of page.prepare.flatMap((p) => p.code ?? [])) expect(takeExcerpt(excerpt).code.length).toBeGreaterThan(0);
    for (const stage of page.stages) {
      const code = stage.code.map((c) => takeExcerpt(c).code).join('\n');
      expect(stage.why.length, stage.id).toBeGreaterThan(0);
      for (const { formula, symbols } of stage.why) {
        for (const tex of [...(formula ?? []), ...(symbols ?? []).map((s) => s.tex)]) expect(() => parseMath(tex), `${stage.id}: ${tex}`).not.toThrow();
        for (const s of symbols ?? []) expect(code.includes(s.code), `${stage.id}: ${s.code}`).toBe(true);
      }
    }
  });

  it('버퍼와 텍스처의 이름표가 모두 기록(gpu.json)에 있다', async () => {
    const page = await open();
    const labels = [...page.stages.flatMap((s) => s.resources.map((r) => r.label)), ...page.prepare.flatMap((p) => p.fills ?? [])];
    expect(labels.filter((label) => !Object.hasOwn(page.gpu.resources, label))).toEqual([]);
    for (const stage of page.stages) expect(stage.resources.length, stage.id).toBeGreaterThan(0);
    expect(page.prepare.length).toBeGreaterThan(0);
  });

  it('버퍼의 바이트 배치가 기록한 크기와 맞고 16 B 줄을 넘는 칸이 없다', async () => {
    const page = await open();
    for (const { label, count, fields } of page.stages.flatMap((s) => s.layouts ?? [])) {
      const buffer = page.gpu.resources[label];
      expect(buffer, label).toBeDefined();
      expect(fields.reduce((sum, field) => sum + field.bytes, 0) * count, label).toBe(buffer.bytes! / buffer.count);
      let offset = 0;
      for (const { name, bytes } of fields) {
        expect((offset % 16) + bytes, `${label}: ${name}`).toBeLessThanOrEqual(16);
        offset += bytes;
      }
    }
  });

  it('그림이 모두 있는 단계를 가리킨다', async () => {
    const page = await open();
    const names = await stageNames(id);
    for (const shot of [page.cover, ...page.stages.flatMap((s) => [s.after, ...(s.before ? [s.before] : []), ...(s.buffers ?? [])])]) expect(names).toContain(shot.stage);
  });

  it('목차가 모든 단계를 담고 자리의 id가 겹치지 않는다', async () => {
    const page = await open();
    const toc = tocOf(page);
    expect(toc.filter((item) => item.number !== undefined).map((item) => item.id)).toEqual(page.stages.map((s) => s.id));
    const ids = ['tech', ...toc.flatMap((item) => [item.id, ...item.items.map((part) => part.id)])];
    expect(ids.filter((id, i) => ids.indexOf(id) !== i)).toEqual([]);
  });

  it('참고한 자료와 관련 자료를 겹쳐 적지 않고 링크가 있다', async () => {
    const { stages } = await open();
    const urls = (key: 'used' | 'related') => stages.flatMap((s) => (s[key] ?? []).map((r) => r.url));
    expect(urls('related').filter((url) => urls('used').includes(url))).toEqual([]);
    for (const url of [...urls('used'), ...urls('related')]) expect(url).toMatch(/^https?:\/\//);
  });
});
