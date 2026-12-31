import type { RenderContext, ToneMapping } from '../render';
import { InstanceSet, Mesh, type MaterialValue, type Node } from '../scene';
import type { Tuning } from '../tuning';

/**
 * 렌더링 단계 보기 (`?content=<id>&stage=<이름>`, docs/content/tech.md "단계 보기"). 기술 페이지의 그림과 "직접 둘러보기"가 이 주소를 쓴다.
 * 콘텐츠는 단계마다 평소와 다른 것만 자료로 적고(`content/<id>/stages.ts`), 실행 틀(`runtime/app.ts`)이 그대로 입힌다.
 * 주소에 `stage`가 없으면 단계 자료를 내려받지도 않는다.
 */
export interface StageView {
  /** 콘텐츠를 만들기 전에 넣는 튜닝 값: 페이지 → 키 → 값 */
  readonly tune?: Readonly<Record<string, Readonly<Record<string, unknown>>>>;
  /** 켜는 재질 변형. 그 변형을 등록한 재질만 켠다 */
  readonly defines?: readonly string[];
  /** 재질 값. 그 값을 가진 재질에만 쓴다 */
  readonly set?: Readonly<Record<string, MaterialValue>>;
  /** 숨기는 노드 이름 (끝이 `*`이면 그 글로 시작하는 것, 앞이 `*`이면 그 글로 끝나는 것 모두) */
  readonly hide?: readonly string[];
  /** 이 메시와 인스턴스 묶음만 그린다 */
  readonly only?: readonly string[];
  /** 끄는 render 층 기능의 이름 */
  readonly off?: readonly string[];
  readonly tone?: ToneMapping['kind'];
}

/** 콘텐츠 하나의 단계들 */
export interface StageSet {
  readonly tuning: Tuning;
  readonly stages: Readonly<Record<string, StageView>>;
}

/** 단계 이름을 타입에 남긴다 (`keyof typeof STAGES.stages`) */
export const defineStages = <Name extends string>(tuning: Tuning, stages: Readonly<Record<Name, StageView>>): { readonly tuning: Tuning; readonly stages: Readonly<Record<Name, StageView>> } => ({ tuning, stages });

const query = (): string => (typeof location === 'undefined' ? '' : location.search);

/** 주소의 `?stage=` 이름. 없으면 `null` */
export const stageName = (search = query()): string | null => new URLSearchParams(search).get('stage');

/** 단계의 튜닝 값을 넣는다 (메모리에서만 바뀐다. 파일은 편집기의 저장만 쓴다). 모르는 단계면 `null` */
export function openStage({ tuning, stages }: StageSet, name: string): StageView | null {
  if (!Object.hasOwn(stages, name)) return null;
  const stage = stages[name];
  for (const [page, values] of Object.entries(stage.tune ?? {})) for (const [key, value] of Object.entries(values)) tuning.set(page, key, value);
  return stage;
}

const matches = (names: readonly string[], name: string): boolean => names.some((n) => (n.endsWith('*') ? name.startsWith(n.slice(0, -1)) : n.startsWith('*') ? name.endsWith(n.slice(1)) : n === name));

/** 그리기 바로 앞에서 부른다. 콘텐츠가 프레임마다 쓰는 값 위에 단계의 값을 덮는다 */
export function applyStage(stage: StageView, render: Pick<RenderContext, 'scenes' | 'materials' | 'disable' | 'tone'>): void {
  for (const name of stage.off ?? []) render.disable(name);
  if (stage.tone !== undefined) render.tone = { kind: stage.tone };
  const visit = (node: Node): void => {
    if (stage.hide && matches(stage.hide, node.name)) node.visible = false;
    if (!(node instanceof Mesh || node instanceof InstanceSet)) return;
    if (stage.only && !matches(stage.only, node.name)) node.visible = false;
    if (!render.materials.has(node.material.type)) return;
    const { type } = render.materials.entry(node.material.type);
    for (const name of stage.defines ?? []) if (type.defines?.includes(name)) node.material.define(name, true);
    for (const [name, value] of Object.entries(stage.set ?? {})) if (type.params.some((p) => p.name === name)) node.material.set(name, value);
  };
  for (const scene of render.scenes) scene.traverse(visit);
}

/**
 * 멈추는 시계 (`?hold=<초>`): 준비된 뒤 한 프레임에 1/60초씩 그 시각까지만 흐르고 멈춘다.
 * 앞뒤 단계의 그림이 같은 순간을 보이게 한다 (`tools/tech/capture.mjs`).
 */
export class HoldClock {
  seconds = 0;
  constructor(readonly until: number) {}

  static fromUrl(search = query()): HoldClock | null {
    const until = Number(new URLSearchParams(search).get('hold') ?? Number.NaN);
    return until >= 0 ? new HoldClock(until) : null;
  }

  get held(): boolean {
    return this.seconds >= this.until - 1e-6;
  }

  /** 이번 프레임에 흐를 초 */
  step(): number {
    const seconds = Math.min(1 / 60, Math.max(0, this.until - this.seconds));
    this.seconds += seconds;
    return seconds;
  }
}
