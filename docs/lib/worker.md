# 워커에 셈 맡기기 (lib/worker)

<!-- 색인: 워커에 셈 맡기기 | `lib/worker/`, `runInWorker`, 장면 데이터를 메인 스레드 밖에서 만들기 -->

장면을 열 때 한 번 하는 긴 셈을 워커로 옮기는 함수 `runInWorker(create, compute)`.

- **규칙:** [rules.md](../rules.md)의 "구조"
- **쓰는 곳:** 우림 배치(`content/rainforest/objects/forestWorker.ts`), 초원의 땅과 거인 메시(`content/meadow/graphics/shapesWorker.ts`)

## 쓰는 법

- 워커 파일은 뜨자마자 셈해 결과를 한 번 `postMessage`한다. 큰 배열은 버퍼를 넘긴다(transfer).
- `create`에는 `new Worker(new URL('./x.ts', import.meta.url), { type: 'module' })`을 그 자리에 그대로 적는다 (Vite가 이 꼴을 보고 워커를 묶는다).
- `compute`는 같은 셈을 이 스레드에서 하는 함수다. 워커가 없는 환경(시험), 띄우기 실패, 오류, 8초 초과면 이것을 쓴다.
- `preload`에서 시작하고 약속을 모듈 변수에 담아 `create`에서 다시 쓴다. 결과를 장면에 넣는 약속을 `ContentInstance.loaded`로 내놓으면 그때까지 실행 틀이 화면을 가린다.

## 함정

워커에는 이 브라우저에 기억한 룩 값이 없다 (튜닝은 저장된 기본값이다). 튜닝 값에 따라 달라지는 셈은 맡기지 않는다.
