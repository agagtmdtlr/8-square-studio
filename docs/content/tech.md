# 기술 페이지

<!-- 색인: 기술 페이지 | `?tech=<콘텐츠 id>`, `lib/techPage/`, 단계 `&stage=`, `lib/stageView/`, `?hold=`, `CHANNEL_VIEW`, `gpu.json`, `tools/tech/` -->

작품 하나가 어떻게 그려지는지 단계마다 셰이더 코드, 그때까지의 실제 렌더 결과, 설명으로 보이는 페이지 (2026-12-31 사용자 요청). 작품 열여섯이 있다 (`techPages.ts`).

- **기준:** main `f5aa9c5` (2026-12-31)

## 구조

| 자리 | 하는 일 |
|---|---|
| `src/main.ts` `openTech` | `?tech=<id>`면 실행 틀과 GPU 없이 문서로 연다. 모르는 id는 메인 페이지 |
| `src/content/techPages.ts` | 등록부: id → 자료 |
| `src/lib/techPage/` | 자료 타입, 페이지 그리기, 소스 떼어 내기(`excerpt.ts`), 코드 색칠(`highlight.ts`), 버퍼 기록 읽기(`gpu.ts`), 작품들이 나눠 쓰는 참고 자료(`references.ts`), 그림과 소스를 짧게 적는 도우미(`kit.ts`), 목차(`toc.ts`) |
| `src/content/<id>/tech/` | 작품의 단계·설명(`index.ts`), 버퍼 기록(`gpu.json`) |
| `src/content/<id>/stages.ts` | 단계마다 평소와 다른 것 (`STAGES`. Sponza만 제 꼴 `SPONZA_STAGES`) |
| `src/lib/stageView/` | 단계를 장면에 입히기, 멈추는 시계 |
| `src/content/techPages.test.ts` | 등록한 모든 페이지 검사: 보이는 코드·식·기호·이름표·그림·링크 |

- **그림:** 미리 찍은 그림을 앞 단계와 겹쳐 견주고, "직접 둘러보기"를 누를 때만 같은 단계를 iframe으로 돌린다. 그림은 WebGPU가 없어도 보이고 바로 뜨며, 장면은 한 번에 하나만 돈다.
- **목차 (2027-01-01 사용자 요청):** 왼쪽에 숨겨 두고 위 막대의 단추로 펴는 패널이다. 큰 자리와 작은 제목을 보이고 지금 읽는 자리를 표시하며, 펴면 본문이 옆으로 비켜선다. 단계 자료에서 저절로 만들므로(`tocOf`) 작품마다 따로 적지 않는다.
- **왜 이 식인가 (`why`):** 단계마다 무엇을 했는지만이 아니라 왜 그 식·알고리즘이고 그것이 화면의 무엇으로 이어지는지 적고, 도움이 되면 식을 넣는다 (2026-12-31 사용자 요청). 고른 이유가 주석·문서·커밋에 없으면 당시의 이유처럼 쓰지 않고 방법의 성질로 설명한다. 실제와 다르게 키운 값은 그렇다고 적는다.
- **수식:** TeX의 작은 부분을 `math.ts`가 MathML로 바꿔 브라우저가 그린다 (꾸러미 없음). 모르는 명령은 예외다. 기호 표의 코드는 그 단계가 보이는 셰이더에 그대로 있어야 한다 (`techPages.test.ts`).
- **용어:** 업계에서 쓰는 기술 용어는 직역하지 않고 그대로 쓴다: Normal Map, Shadow Map, Realtime GI, Sky Visibility (2026-12-31 사용자 요청).
- **셰이더 코드:** 접어 두고 제목을 눌러 편다 (2026-12-31 사용자 승인). 옮겨 적지 않는다. `?raw`로 읽은 지금 소스에서 함수 이름이나 두 글 사이로 떼어 낸다. 소스가 바뀌어 자리를 못 찾으면 `techPages.test.ts`가 실패한다. 소스 링크는 배포한 커밋을 가리킨다.
- **버퍼와 준비 작업 (2026-12-31 사용자 요청):** 단계마다 읽고 쓰는 버퍼·텍스처를 표로(`resources`), 데이터를 CPU에서 만들어 GPU로 올리기까지를 맨 앞 "CPU에서 GPU로"로(`prepare`) 보인다. 글에는 이름표와 담긴 것만 적고, 종류·형식·크기·올린 양은 `gpu.json`에서 온다.
- **자료구조 (2027-01-01 사용자 요청):** 계산이 중심인 단계에는 버퍼 원소의 바이트 배치(`layouts`), Dispatch 표(`tables`), 만져 보는 그림(`figure`)을 붙일 수 있다. 배치의 크기 × 수는 `gpu.json`과 같아야 한다 (`techPages.test.ts`). 예: 네모난 바다.
- **참고 자료:** 코드 주석·문서·커밋에 참고한 기록이 있으면 `used`("참고한 자료"), 같은 기법을 다뤘을 뿐이면 `related`("관련 자료")에 둔다. 링크는 열어서 제목과 내용을 확인하고 적는다.

- **들어가는 길:** 작품 화면 아래 "메인으로" 옆의 "기술 문서" 단추 (`lib/contentFrame/homeButton.ts` `showTechLink`, `main.ts`가 등록부에 있는 작품에만 띄운다). 메인 페이지의 Web Works 목록에서는 작품 그림 아래 "기술 문서" 링크로 바로 간다. 목록 자리를 잃지 않게 새 탭으로 연다 (`content/home/studio/works.ts`, 2027-01-01 사용자 요청).

## 단계 보기

`?content=<id>&stage=<이름>`은 평소 장면에서 몇 가지만 바꿔 보인다. `stage`가 없으면 단계 자료를 내려받지도 않고 아무것도 달라지지 않는다.

- **만들기:** `content/<id>/stages.ts`에 `STAGES: StageSet`을 두고 `ContentDefinition.stages`로 잇는다. 단계(`StageView`)는 튜닝 값(`tune`), 재질 변형(`defines`)과 값(`set`), 숨길 메시(`hide`)나 그것만 그릴 메시(`only`), 끌 render 기능(`off`), 톤 매핑(`tone`)만 적는다. 메시와 인스턴스 묶음 모두에 듣고, 이름은 앞이나 끝에 `*`를 쓸 수 있다. 튜닝 값은 메모리에서만 바뀐다.
- **중간 값 보기:** 셰이더에 `if (VIEW_X) { return …; }`를 넣고 `VIEW_X`를 재질의 `defines`에 등록한다. 켜지 않으면 `const VIEW_X = false;`라 비용이 없다.
- **멈추는 시계 `?hold=<초>`:** 준비된 뒤 한 프레임에 1/60초씩 그 시각까지만 흐르고 멈춘다. 앞뒤 그림이 같은 순간이 된다.
- **채널 보기:** 공용 PBR의 변형 `CHANNEL_VIEW`와 값 `channel`(`PBR_CHANNELS`: 바탕색, 면 법선, 법선, 거칠기, 금속성, 그림자, 하늘 가림, 간접광, 판 광원 그림자, 직사광 가림 그림). 변형이라 켜지 않은 재질에는 비용이 없다.
- **툰 재질:** 공용 툰은 `VIEW_FLAT`·`VIEW_NORMAL`·`VIEW_INSTANCE`·`VIEW_LAMBERT`를 갖는다.
- **때와 시점:** 정해진 때나 자리에서 봐야 하는 작품은 `stages.ts`에 따로 적고 장면이 읽는다 (초원 `STAGE_PLAY`, 방 `STAGE_WINDOW`). 방 씬은 단계 보기에서만 4:3 틀을 버리고 화면을 채운다.
- 후처리가 없는 단계는 고정 노출과 ACES로 바로 화면 값을 낸다. 자동 노출이 밝기 차이를 지우지 않게 하려는 것이다.
- Sponza는 빛·그림자·간접광을 장면이 직접 끄므로 제 `stageOf`를 쓴다.
- 단계 보기에는 시작 카드와 작품의 UI가 없다. 화면을 누르면 움직인다 (`runtime/ui/playScreen.ts`).

## 단계 그림 찍기

개발 서버를 띄우고 실제 GPU가 있는 크롬으로 찍는다. 앞뒤 그림이 어긋나지 않게 천을 멈춘다. 간접광은 9초, 비는 14초쯤 기다려야 가라앉는다.

```
node tools/tech/capture.mjs http://localhost:<포트> sponza gi,gi-view <폴더> --wait 9 --query "&cloth=off"
```

한 번에 여러 장을 찍으려면 `--jobs <수>`, 시각을 맞추려면 `--hold <초>`를 쓴다. 방 씬은 제 시계로 돌아 `--hold`가 듣지 않으니 `--wait 14`로 찍는다. PNG를 webp(1600 × 900)로 바꿔 리소스 `tech/<콘텐츠>/<단계>`로 둔다. 장면의 보이는 모습이 바뀌면 다시 찍는다.

## 버퍼 기록

`--trace`는 WebGPU 호출을 감싸(`tools/tech/gpuTrace.js`) 버퍼·텍스처의 형식과 크기, 올린 양, 패스가 읽고 쓴 것을 `<단계>.gpu.json`으로 남긴다. `gpuJson.mjs`가 페이지가 읽을 `gpu.json`으로 줄인다. 첫 기록이 완성 화면이고, 뒤 기록은 거기 없는 자원만 보탠다.

```
node tools/tech/capture.mjs http://localhost:<포트> <id> <완성 단계> <폴더> --trace --wait 9
node tools/tech/gpuJson.mjs src/content/<id>/tech/gpu.json <폴더>/<완성 단계>.gpu.json
```

- 프레임마다 올리는 양은 멈춘 시계(`--hold`)에서는 0에 가깝게 나온다. 흐르는 장면을 기록한다.
- 버퍼나 텍스처를 더하거나 크기를 바꾸면 다시 기록한다. 손으로 고치지 않는다.

## 작품 더하기

1. 장면에 단계(`stages.ts`)를 만들고 `?stage=`로 고르게 한다.
2. 그림을 찍어 `assets:draft`로 올린다.
3. `content/<id>/tech/index.ts`에 단계를 적고 `techPages.ts`에 등록한다.
4. 밖에서 가져온 모델·코드는 `credits`에 출처와 라이선스를 적는다.

## 한계

- 간접광 프로브는 빛의 방향을 네 숫자로 기억해, 햇빛이 센 바닥 바로 위에서는 위를 향한 값이 0에서 잘린다 (`gi-view`의 검은 얼룩). 완성 화면에서는 햇빛 경계 옆 그늘이 조금 더 어둡게 보인다.
