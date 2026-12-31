/** 수식 한 줄을 MathML로 (docs/content/tech.md "수식"). TeX의 작은 부분만 읽고, 모르는 명령이면 예외를 던진다. DOM에 의존하지 않는다 */
export interface MathNode {
  readonly tag: string;
  readonly text?: string;
  readonly attrs?: Readonly<Record<string, string>>;
  readonly children?: readonly MathNode[];
}

const LETTERS: Record<string, string> = {
  alpha: 'α', beta: 'β', gamma: 'γ', theta: 'θ', lambda: 'λ', pi: 'π', rho: 'ρ', sigma: 'σ', phi: 'φ', omega: 'ω', ell: 'ℓ', tau: 'τ', Delta: 'Δ', Omega: 'Ω', Psi: 'Ψ',
  delta: 'δ', epsilon: 'ε', eta: 'η', mu: 'μ', nu: 'ν', kappa: 'κ', psi: 'ψ', partial: '∂', nabla: '∇', infty: '∞',
};
const OPERATORS: Record<string, string> = { cdot: '·', times: '×', le: '≤', ge: '≥', approx: '≈', propto: '∝', int: '∫', in: '∈', leftarrow: '←', rightarrow: '→', quad: '\u2003', circ: '∘', lfloor: '⌊', rfloor: '⌋', oplus: '⊕', ldots: '…' };
const FUNCTIONS = new Set(['max', 'min', 'exp', 'log', 'sin', 'cos', 'tan', 'atan', 'tanh']);

const row = (children: MathNode[]): MathNode => (children.length === 1 ? children[0] : { tag: 'mrow', children });
const op = (text: string, stretchy = false): MathNode => ({ tag: 'mo', text, attrs: { stretchy: String(stretchy) } });

export function parseMath(tex: string): MathNode {
  const tokens = tex.match(/\\[A-Za-z]+|\\.|\d+(?:\.\d+)?|\s+|./gu) ?? [];
  let at = 0;
  const skip = () => {
    while (at < tokens.length && /^\s+$/.test(tokens[at])) at++;
  };
  const fail = (why: string): never => {
    throw new Error(`수식 "${tex}": ${why}`);
  };
  /** `{…}`의 글을 그대로 (\text, \mathbf) */
  const raw = (): string => {
    skip();
    if (tokens[at++] !== '{') fail('{가 있어야 합니다');
    let text = '';
    while (tokens[at] !== '}') {
      if (at >= tokens.length) fail('}가 없습니다');
      text += tokens[at++];
    }
    at++;
    return text;
  };
  const group = (): MathNode => {
    skip();
    return tokens[at] === '{' ? (at++, row(sequence('}'))) : atom();
  };
  const atom = (): MathNode => {
    skip();
    const token = tokens[at++] ?? fail('식이 끝났습니다');
    if (token === '{') return row(sequence('}'));
    if (/^\d/.test(token)) return { tag: 'mn', text: token };
    if (/^[A-Za-z]$/.test(token)) return { tag: 'mi', text: token };
    if (!token.startsWith('\\')) return /^[-+=()[\],.|/<>:;']$/.test(token) ? op(token === '-' ? '−' : token) : fail(`모르는 글자 "${token}"`);
    const name = token.slice(1);
    if (name === ',') return { tag: 'mspace', attrs: { width: '0.25em' } };
    if (Object.hasOwn(LETTERS, name)) return { tag: 'mi', text: LETTERS[name] };
    if (Object.hasOwn(OPERATORS, name)) return op(OPERATORS[name]);
    if (FUNCTIONS.has(name)) return { tag: 'mi', text: name };
    if (name === 'sum') return op('∑');
    if (name === 'text') return { tag: 'mtext', text: raw() };
    if (name === 'mathbf') return { tag: 'mi', text: raw(), attrs: { class: 'tp-vector', mathvariant: 'normal' } };
    if (name === 'frac') return { tag: 'mfrac', children: [group(), group()] };
    if (name === 'sqrt') return { tag: 'msqrt', children: [group()] };
    if (name === 'left') {
      skip();
      const open = tokens[at++];
      const inside = sequence('\\right');
      skip();
      return { tag: 'mrow', children: [op(open, true), ...inside, op(tokens[at++] ?? fail('\\right 뒤가 비었습니다'), true)] };
    }
    return fail(`모르는 명령 "${token}"`);
  };
  function sequence(end: string | null): MathNode[] {
    const out: MathNode[] = [];
    for (;;) {
      skip();
      if (at >= tokens.length) return end === null ? out : fail(`${end}가 없습니다`);
      if (tokens[at] === end) {
        at++;
        return out;
      }
      if (tokens[at] === '}') fail('짝 없는 }입니다');
      // 앞에 값이 없는 빼기는 음수 부호라 붙여 쓴다
      const sign = tokens[at] === '-' && (out.length === 0 || (out.at(-1)!.tag === 'mo' && !/^[)\]|]$/.test(out.at(-1)!.text!)));
      const base = sign ? (at++, { tag: 'mo', text: '−', attrs: { form: 'prefix', lspace: '0', rspace: '0' } }) : atom();
      let under: MathNode | null = null;
      let over: MathNode | null = null;
      for (skip(); tokens[at] === '_' || tokens[at] === '^'; skip()) {
        if (tokens[at++] === '_') under = group();
        else over = group();
      }
      const wide = base.text === '∑';
      if (under && over) out.push({ tag: wide ? 'munderover' : 'msubsup', children: [base, under, over] });
      else if (under) out.push({ tag: wide ? 'munder' : 'msub', children: [base, under] });
      else if (over) out.push({ tag: wide ? 'mover' : 'msup', children: [base, over] });
      else out.push(base);
    }
  }
  return { tag: 'mrow', children: sequence(null) };
}

const NS = 'http://www.w3.org/1998/Math/MathML';

/** 수식을 브라우저가 그리는 MathML 요소로 */
export function mathElement(tex: string, display: 'block' | 'inline'): Element {
  const build = (node: MathNode): Element => {
    const element = document.createElementNS(NS, node.tag);
    for (const [name, value] of Object.entries(node.attrs ?? {})) element.setAttribute(name, value);
    if (node.text !== undefined) element.textContent = node.text;
    element.append(...(node.children ?? []).map(build));
    return element;
  };
  const math = document.createElementNS(NS, 'math');
  math.setAttribute('display', display);
  math.append(build(parseMath(tex)));
  return math;
}
