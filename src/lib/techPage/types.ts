import type { GpuRecord } from './gpu';

/** 기술 페이지의 자료 (docs/content/tech.md). 콘텐츠가 `content/<id>/tech/`에서 채우고 `openTechPage`가 그린다. */

/** 실제 렌더러가 그린 그림 한 장 */
export interface TechShot {
  /** 단계 이름 (`?content=<id>&stage=<이름>`). 직접 둘러보기가 이 단계를 연다 */
  readonly stage: string;
  /** 그림 주소 */
  readonly src: string;
  /** 그림에 붙는 짧은 이름 */
  readonly label: string;
}

/** 소스 파일 하나 (`?raw`로 읽은 글) */
export interface TechSource {
  /** 저장소 안 경로 */
  readonly path: string;
  readonly text: string;
}

/** 소스에서 떼어 보일 자리: 함수 하나(`fn`), 또는 `from`이 든 줄부터 그 뒤 처음 `to`가 든 줄까지 */
export type TechExcerpt = { readonly source: TechSource; readonly note: string } & ({ readonly fn: string } | { readonly from: string; readonly to: string });

/** 식의 기호 하나와 그것에 해당하는 셰이더 표현. `code`는 같은 단계가 보이는 코드에 그대로 있어야 한다 (테스트가 확인한다) */
export interface TechSymbol {
  readonly tex: string;
  readonly code: string;
  readonly means: string;
}

/** 왜 이 식·알고리즘이고 그것이 화면의 무엇이 되는지. 고른 이유의 기록이 없으면 방법의 성질로 설명한다 */
export interface TechWhy {
  readonly title: string;
  readonly text: readonly string[];
  /** 식들 (`math.ts`가 읽는 TeX의 부분) */
  readonly formula?: readonly string[];
  readonly symbols?: readonly TechSymbol[];
}

export interface TechReference {
  readonly title: string;
  readonly by: string;
  readonly url: string;
  /** 이 작품의 무엇에 닿는 자료인지 */
  readonly about: string;
}

/** 단계가 읽고 쓰는 GPU 자원 하나. 종류·형식·크기·올린 양은 `gpu`의 기록에서 온다 */
export interface TechResource {
  /** 코드가 붙인 이름표 (`gpu.json`의 키) */
  readonly label: string;
  readonly use: 'read' | 'write' | 'both';
  /** 담긴 것과 이 단계에서 하는 일 */
  readonly holds: string;
}

/** 버퍼 원소 하나 안의 칸. 16 B 줄을 넘지 않게 나눠 적는다 */
export interface TechField {
  readonly name: string;
  /** WGSL 형 */
  readonly type: string;
  readonly bytes: number;
  readonly holds: string;
  /** 정렬 때문에 비는 자리 */
  readonly pad?: boolean;
}

/** 버퍼의 바이트 배치: 원소 하나의 칸들과 원소를 찾는 식. 원소 크기 × 수는 `gpu`의 기록과 같아야 한다 (테스트가 확인한다) */
export interface TechLayout {
  /** `gpu.json`의 키 */
  readonly label: string;
  /** 원소 하나를 부르는 말 (입자 하나, 격자 칸 하나) */
  readonly element: string;
  readonly count: number;
  /** 몇 번째 원소인지 구하는 식 (셰이더 글) */
  readonly index: string;
  readonly fields: readonly TechField[];
  readonly text?: readonly string[];
}

/** 단계에 붙는 표 */
export interface TechTable {
  readonly title: string;
  readonly heads: readonly string[];
  readonly rows: readonly (readonly string[])[];
  readonly text?: readonly string[];
}

/** CPU에서 GPU로 옮기기까지의 준비 작업 하나 */
export interface TechPrepare {
  readonly title: string;
  readonly where: 'CPU' | 'Worker' | 'GPU' | 'CPU → GPU' | 'Worker → GPU' | 'GPU → CPU';
  /** 한 번, 바뀔 때, 매 프레임 */
  readonly when: string;
  readonly text: readonly string[];
  /** 이 작업이 채우는 자원의 이름표 */
  readonly fills?: readonly string[];
  readonly code?: readonly TechExcerpt[];
}

export interface TechStage {
  readonly id: string;
  readonly title: string;
  /** 설명 문단들 */
  readonly text: readonly string[];
  /** 견줄 앞 단계 그림. 없으면 결과 하나만 보인다 */
  readonly before?: TechShot;
  readonly after: TechShot;
  /** 이 단계가 만든 중간 값 */
  readonly buffers?: readonly TechShot[];
  readonly why: readonly TechWhy[];
  /** 이 단계의 중심이 되는 버퍼의 바이트 배치 */
  readonly layouts?: readonly TechLayout[];
  readonly tables?: readonly TechTable[];
  /** 만져 볼 수 있는 그림. 페이지를 그릴 때 한 번 부른다 */
  readonly figure?: () => HTMLElement;
  readonly resources: readonly TechResource[];
  readonly code: readonly TechExcerpt[];
  /** 구현 때 참고한 기록이 있는 자료 */
  readonly used?: readonly TechReference[];
  /** 같은 기법을 다룬 자료. 구현 때 보았다는 기록은 없다 */
  readonly related?: readonly TechReference[];
}

export interface TechPage {
  /** 콘텐츠 id */
  readonly content: string;
  readonly title: string;
  readonly intro: readonly string[];
  readonly cover: TechShot;
  readonly gpu: GpuRecord;
  readonly prepare: readonly TechPrepare[];
  readonly stages: readonly TechStage[];
  /** 밖에서 가져온 모델·코드의 출처와 라이선스 */
  readonly credits: readonly { readonly title: string; readonly url: string; readonly author: string; readonly license: { readonly name: string; readonly url: string } }[];
}
