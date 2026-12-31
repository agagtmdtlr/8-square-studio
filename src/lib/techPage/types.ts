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

export interface TechReference {
  readonly title: string;
  readonly by: string;
  readonly url: string;
  /** 이 작품의 무엇에 닿는 자료인지 */
  readonly about: string;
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
  readonly stages: readonly TechStage[];
  /** 밖에서 가져온 모델·코드의 출처와 라이선스 */
  readonly credits: readonly { readonly title: string; readonly url: string; readonly author: string; readonly license: { readonly name: string; readonly url: string } }[];
}
