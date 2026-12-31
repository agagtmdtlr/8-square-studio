/** WGSL(과 비슷한 TypeScript) 코드의 낱말 하나 */
export interface Token {
  readonly kind: 'comment' | 'keyword' | 'type' | 'number' | 'call' | 'plain';
  readonly text: string;
}

const KEYWORDS = new Set('fn let var const if else for while loop return switch case default break continue discard struct true false'.split(' '));
const PATTERN = /(\/\/.*)|(\b\d[\w.]*)|(\b[A-Za-z_]\w*\b)(?=(\s*\()?)/g;
const TYPE = /^(?:[fiu]32|bool|vec[234][fiu]?|mat\dx\d[fh]?|array|sampler|texture_\w+|ptr)$/;

/** 코드를 색칠할 낱말로 나눈다. 이어 붙이면 원문 그대로다 */
export function highlight(code: string): Token[] {
  const out: Token[] = [];
  let at = 0;
  for (const match of code.matchAll(PATTERN)) {
    const [text, comment, number, , call] = match;
    if (match.index > at) out.push({ kind: 'plain', text: code.slice(at, match.index) });
    const kind = comment ? 'comment' : number ? 'number' : KEYWORDS.has(text) ? 'keyword' : TYPE.test(text) ? 'type' : call !== undefined ? 'call' : 'plain';
    out.push({ kind, text });
    at = match.index + text.length;
  }
  if (at < code.length) out.push({ kind: 'plain', text: code.slice(at) });
  return out;
}
