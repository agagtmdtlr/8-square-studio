import { describe, expect, it } from 'vitest';
import { BACKDROP_LIMITS, Bench } from './bench';
import { GELS, MOODS, PAPERS } from './color';
import { COMBOS } from './combos';
import { Director } from './director';
import { SUBJECT_GUESS } from './layout';
import { LIGHT_MODES } from './lighting';
import { nextSample, type Placed, SAMPLE_GROUPS, SAMPLES, untouched } from './samples';
import { SETS } from './sets';
import { SHOTS, type ShotName } from './shots';
import { TUNED } from './tuning';

describe('인터뷰 스튜디오 견본', () => {
  it('견본마다 있는 배경, 조명, 카메라, 종이를 가리키고, 젤은 없거나 있는 것이다', () => {
    for (const s of SAMPLES) {
      expect([SETS[s.set], LIGHT_MODES[s.light], SHOTS[s.camera], PAPERS[s.paper]].every(Boolean), s.title).toBe(true);
      expect(s.gel === -1 || GELS[s.gel] !== undefined, s.title).toBe(true);
    }
  });

  it('조합, 조명, 색 무드, 배경을 하나도 빠뜨리지 않고, 한 묶음 안에서는 서로 다르다', () => {
    const of = (title: string) => SAMPLE_GROUPS.find((g) => g.title === title)!.looks;
    expect(of('추천 조합').map((l) => l.title)).toEqual(COMBOS.map((c) => c.title));
    expect(of('조명')).toHaveLength(LIGHT_MODES.length);
    expect(of('색 무드').map((l) => [PAPERS[l.paper], GELS[l.gel].key])).toEqual(MOODS.map((m) => [m.paper, m.gel]));
    expect(new Set(of('배경').map((l) => l.set)).size).toBe(SETS.length);
    // 젤을 고른다고 적은 묶음은 젤을 정말로 찾았다 (이름이 틀리면 -1이 된다)
    for (const l of [...of('조명 색만'), ...of('배경에 색 입히기')]) expect(l.gel, l.title).toBeGreaterThanOrEqual(0);
    for (const { title, looks } of SAMPLE_GROUPS) expect(new Set(looks.map((l) => JSON.stringify({ ...l, title: '' }))).size, title).toBe(looks.length);
  });

  it('직접 옮긴 견본은 옮길 수 있는 범위 안이다', () => {
    const subject = { eye: SUBJECT_GUESS.eye, head: SUBJECT_GUESS.head, hands: SUBJECT_GUESS.hands };
    for (const { backdrop, shot, camera, title } of SAMPLES) {
      for (const [key, value] of Object.entries(backdrop ?? {})) {
        const [min, max] = BACKDROP_LIMITS[key as keyof typeof BACKDROP_LIMITS];
        expect(value >= min && value <= max, title).toBe(true);
      }
      if (!shot) continue;
      const director = new Director((name: ShotName) => TUNED[name], () => subject);
      director.select(camera, false);
      director.set(shot);
      for (const [key, value] of Object.entries(shot)) expect(director.goal()[key as keyof typeof shot], title).toBeCloseTo(value, 3);
    }
  });

  it('견본을 놓은 뒤 등이나 배경을 건드리면 그 견본이 아니다', () => {
    const bench = new Bench();
    bench.editLamp('classic', 'key', { angle: 60 });
    const placed = (): Placed => ({ set: 0, light: 0, camera: 0, paper: 0, gel: -1, props: true, lamps: bench.lampEdits('classic'), backdrop: bench.backdrop, wall: bench.paper, shot: null });
    const before = placed();
    expect(untouched(before, placed())).toBe(true);
    expect(untouched(before, { ...placed(), paper: 1 })).toBe(false);
    bench.editLamp('classic', 'key', { angle: 61 });
    expect(untouched(before, placed())).toBe(false);
  });

  it('앞뒤로 차례로 돈다', () => {
    const last = SAMPLES.length - 1;
    expect([nextSample(-1), nextSample(0), nextSample(last), nextSample(-1, -1), nextSample(0, -1)]).toEqual([0, 1, 0, last, last]);
  });
});
