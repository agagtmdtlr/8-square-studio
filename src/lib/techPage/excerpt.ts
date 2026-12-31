import type { TechExcerpt } from './types';

export interface Excerpt {
  /** 들여쓰기를 걷은 코드 */
  readonly code: string;
  /** 소스의 줄 번호 (1부터, 양 끝 포함) */
  readonly first: number;
  readonly last: number;
}

/**
 * 소스에서 보일 자리를 찾아 떼어 낸다. 코드를 페이지에 옮겨 적지 않고 늘 지금 소스를 보이기 위한 것이라,
 * 자리를 못 찾거나 여럿이면 예외를 던진다 (소스가 바뀌면 테스트가 알린다).
 */
export function takeExcerpt(excerpt: TechExcerpt): Excerpt {
  const lines = excerpt.source.text.replace(/\r\n/g, '\n').split('\n');
  const where = excerpt.source.path;
  const only = (matches: (line: string) => boolean, name: string): number => {
    const found = lines.flatMap((line, i) => (matches(line) ? [i] : []));
    if (found.length !== 1) throw new Error(`${where}: "${name}"인 줄이 ${found.length}개입니다`);
    return found[0];
  };
  let first: number;
  let last: number;
  if ('fn' in excerpt) {
    const head = `fn ${excerpt.fn}(`;
    first = only((line) => line.includes(head), head);
    last = first;
    for (let depth = 0, opened = false; ; last++) {
      if (last >= lines.length) throw new Error(`${where}: "${head}"의 끝을 찾지 못했습니다`);
      for (const c of lines[last]) {
        if (c === '{') {
          depth++;
          opened = true;
        } else if (c === '}') depth--;
      }
      if (opened && depth === 0) break;
    }
  } else {
    first = only((line) => line.includes(excerpt.from), excerpt.from);
    last = lines.findIndex((line, i) => i >= first && line.includes(excerpt.to));
    if (last < 0) throw new Error(`${where}: "${excerpt.from}" 뒤에 "${excerpt.to}"가 없습니다`);
  }
  // 템플릿 문자열 앞머리(`shader: /* wgsl */ \`fn …`)는 셰이더가 아니라 뗀다
  const taken = lines.slice(first, last + 1).map((line, i) => (i === 0 ? line.replace(/^.*?`(?=fn )/, '') : line));
  const indent = Math.min(...taken.filter((line) => line.trim()).map((line) => /^ */.exec(line)![0].length));
  return { code: taken.map((line) => line.slice(indent)).join('\n'), first: first + 1, last: last + 1 };
}
