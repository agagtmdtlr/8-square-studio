import { describe, expect, it } from 'vitest';
import { takeExcerpt } from './excerpt';
import { highlight } from './highlight';
import { parseMath, type MathNode } from './math';

const source = { path: 'a.wgsl', text: 'x\n  fn one(a: f32) -> f32 {\n    if (a > 0.0) {\n      return 1.0;\n    }\n    return a; // 끝\n  }\n  fn two() {\n  }\n' };

describe('소스 떼어 내기', () => {
  it('함수 하나를 짝 맞는 중괄호까지 떼고 들여쓰기를 걷는다', () => {
    const { code, first, last } = takeExcerpt({ source, note: '', fn: 'one' });
    expect([first, last]).toEqual([2, 7]);
    expect(code.split('\n')[0]).toBe('fn one(a: f32) -> f32 {');
    expect(code.endsWith('\n}')).toBe(true);
  });

  it('두 글 사이의 줄을 뗀다', () => {
    expect(takeExcerpt({ source, note: '', from: 'if (a', to: '}' }).code).toBe('if (a > 0.0) {\n  return 1.0;\n}');
  });

  it('자리가 없거나 여럿이면 알린다', () => {
    expect(() => takeExcerpt({ source, note: '', fn: 'three' })).toThrow('0개');
    expect(() => takeExcerpt({ source, note: '', from: 'return', to: ';' })).toThrow('2개');
  });
});

describe('수식', () => {
  const flat = (n: MathNode): string => (n.text ?? '') + (n.children ?? []).map(flat).join('');

  it('분수·첨자·괄호를 MathML 나무로 읽는다', () => {
    const [d, eq, frac] = parseMath(String.raw`D = \frac{\alpha^2}{\pi x_i}`).children!;
    expect([flat(d), flat(eq), frac.tag]).toEqual(['D', '=', 'mfrac']);
    expect(frac.children!.map((c) => c.tag)).toEqual(['msup', 'mrow']);
    expect(parseMath(String.raw`\sum_{i=1}^{9} a`).children![0].tag).toBe('munderover');
    expect(flat(parseMath(String.raw`\left( \text{sky light} \right)`))).toBe('(sky light)');
  });

  it('음수 부호와 빼기를 가른다', () => {
    const forms = parseMath('a - b = -c').children!.filter((n) => n.text === '−').map((n) => n.attrs?.form);
    expect(forms).toEqual([undefined, 'prefix']);
  });

  it('모르는 명령과 짝 없는 괄호는 알린다', () => {
    expect(() => parseMath(String.raw`\foo`)).toThrow('모르는 명령');
    expect(() => parseMath('{a')).toThrow('}가 없습니다');
    expect(() => parseMath('a}')).toThrow('짝 없는');
  });
});

describe('코드 색칠', () => {
  it('이어 붙이면 원문이고 낱말 종류를 가른다', () => {
    const tokens = highlight(source.text);
    expect(tokens.map((t) => t.text).join('')).toBe(source.text);
    const kind = (text: string) => tokens.find((t) => t.text === text)?.kind;
    expect([kind('fn'), kind('f32'), kind('0.0'), kind('one'), kind('// 끝')]).toEqual(['keyword', 'type', 'number', 'call', 'comment']);
  });
});
