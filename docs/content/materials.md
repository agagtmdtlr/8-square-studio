# 재질 격자 (`?content=materials`)

<!-- 색인: 재질 격자 | `content/materials/`, `?content=materials`, 반투명·네온·CRT·툰 재질 아홉 가지, 뭉게 쿠션 몸(`cushion.ts`), 끌어서 샘플 돌리기(`turn.ts`), 뒷배경 읽기 -->

한 몸(뭉게 쿠션 + 눈 둘)에 입힌 스타일 재질 아홉 가지를 나란히 보는 고정 카메라 씬이다 (2026-12-16 사용자 요청). 끌면 샘플이 제자리에서 돌고, 젤리는 눌러 볼 수 있다. 재질마다의 원리와 계산 차례는 [materials/howItWorks.md](materials/howItWorks.md), 검토와 용어집은 [plans/materialStyles.md](../plans/materialStyles.md).

- **기준:** main `168d025` + 속이 비치는 재질 (2026-12-29)
- **규칙:** [rules.md](../rules.md)의 "공용 셰이더"
- **관련:** [lib/shading.md](../lib/shading.md), [lib/screenPass.md](../lib/screenPass.md) (블룸), gpu 길은 [lib/render/sceneReads.md](../lib/render/sceneReads.md)·[lib/shading/wgsl.md](../lib/shading/wgsl.md)

## 고칠 곳

| 바꿀 것 | 자리 (`src/content/materials/`) |
|---|---|
| 아홉 스타일 목록·이름, 화면 비율에 맞춘 자리(`layoutFor`)·카메라 | `styles.ts` (GPU 없음, `materials.test.ts`) |
| 몸 모양·두께·이음선·눈 자국, 광선이 몸에 닿는 점 | `cushion.ts` (GPU 없음, 값은 `CUSHION`·`EYE`, `cushion.test.ts`) |
| 샘플 조립(몸·눈·속 물체), 점토·툰 재질, 눈(공용 `unlit`) | `graphics/gpu/materialsGpuScene.ts` |
| 재질 WGSL: 프레넬 림(`rim`), 몸 속의 빛과 두께(`INSIDE`), 반투명(Jelly), 자체 발광(Quicksand, Aurora, Sunset, Cathode), 티타늄 결, 이름표 | `graphics/gpu/materialTypes.ts` (재질 타입 `materials.<이름>`) |
| 젤리 정점·법선 눌림 | `graphics/gpu/materialTypes.ts` (정점 변형 `JELLY`) |
| 돌려 보기: 관성·머무름·돌아오기, 함께 돌리기 / 포인터(끌기·누르기·두 번 누르기) | `turn.ts` (값은 `TURN`, `turn.test.ts`) / `sampleControls.ts` (`sampleControls.test.ts`) |
| 젤리 눌림 스프링·누른 점 찾기 | `jelly.ts` (GPU 없음, `jelly.test.ts`), 포인터·재질 값 잇기는 `graphics/gpu/materialsGpuScene.ts` |
| 이름표(그림·판) | 그림 `graphics/labelArt.ts`, 판 `graphics/gpu/materialsGpuScene.ts`(`labelGeometry`), 자리·크기는 `styles.ts`(`LABEL_DROP`, `LABEL_SIZE`, `labelScale`) |
| 빛 방향·배경·블룸 | `tuning.ts`·`tuning.json` |
| 눈 색 / Cathode·티타늄 값 | `graphics/look.ts` / `shaders/constants.ts` (`TITANIUM`) |

## 그리기 길

순수 WebGPU 길(`MaterialsGpuScene`, WGSL)로 그린다. 그림 코드는 `preload`로 받는다. three 길은 WebGPU 포팅 단계 8b에서 지웠다 ([plans/webgpuPort/finishPort.md](../plans/webgpuPort/finishPort.md)). `tools/gpu/content.gpucheck.ts`가 gpu 길을 그려 three 길을 지우기 전에 잰 기준값(`tools/gpu/content.reference.json`)과 견준다 (시계를 멈추고 이름표는 빼고).

- 재질 타입은 `materials.<이름>`(Frosted·Jelly·Quicksand·Aurora·Sunset·Cathode·티타늄·이름표). 젤리 눌림은 정점 단계 변형 `JELLY`(몸)와 속 물체 노드의 지역 행렬(`setLocalMatrix`)로 같다. Cathode 겉면 배율은 재질 값 `shellScale`.
- 반투명 몸(Jelly)은 재질 상태 `readsScene`으로 뒷배경을 밉으로 흐려 읽는다 (`sceneColorAt`, [lib/render/sceneReads.md](../lib/render/sceneReads.md)). 티타늄 반사는 `enableRoomEnvironment`가 구운 방 환경 큐브 맵을 큐브 자리 `env`로 읽는다.
- 진흙(공용 PBR)의 빛(세기 1.2·하늘·땅)은 프레임 빛으로 넘긴다 (`CLAY_LIGHT`, 다른 재질은 빛 방향만 읽는다). 툰 윤곽은 공용 `outline`.
- 블룸은 gpu판 모듈(`standaloneGpuPassFactories`)이 튜닝 값을 읽는다. 몸 밖의 둘레 빛은 블룸이 만든다. 문턱(0.72)이 흰 점토·만화 칠의 밝기보다 높아 빛을 받는 재질은 번지지 않는다.

## 스타일별 구현

| 이름표 | 스타일 | 만든 법 |
|---|---|---|
| 서리 막 | Frosted Membrane | 몸 속 아래쪽에 청록 빛을 두고 시선이 그 곁을 지나는 만큼 밝힘(`innerGlow`) + 얇은 곳은 뿌연 겉, 몸에 붙은 서리 알갱이, 어두운 이음선 |
| 노을 | Sunset Neon | 몸 좌표 높이로 위 노랑·아래 주황(비스듬한 경계, 경계에서 가장 진함) + 물 속의 해, 가장자리 안쪽 빛 테두리, 노란 이음선 |
| 젤리 | Jelly Squish | 두께만큼 분홍에서 자두색으로 진해지는 몸 + 뒷배경 읽기로 비치는 속의 노란 덩어리, 빛 쪽 광택, 쉴 때 위아래 출렁임 + 누르면 눌렸다 되튐 (아래 "젤리 누르기") |
| 흐르는 모래 | Quicksand Glow | 어두운 남색 몸, 프레넬 가장자리를 `fbm3` 노이즈가 흔드는 노랑~주황으로 채움 |
| 브라운관 | Cathode Tube | 몸을 굵은 화소 칸(4 CSS 픽셀)으로 나눠 칸마다 한 색, 윤곽은 계단처럼 깎임. 칸마다 가로 줄·세로 틈, 밝기 깜박임 (아래 "Cathode 계단 윤곽") |
| 오로라 | Aurora Edge | 거의 검은 몸, 프레넬 값으로 파랑 → 보라 → 분홍 |
| 솔질 금속 | Brushed Titanium | 결 방향으로 늘어나는 금속 반사 + 방 환경 맵, 가는 결 줄 (아래 "티타늄 결") |
| 흰 점토 | Clay Blank | 공용 PBR 거친 점토 무늬(`clay`) |
| 만화 칠 | Toon Shade | 공용 `toon`(3단 음영) + `outline`(뒤집은 껍데기) |

늘어놓는 차례는 속이 비치는 셋, 스스로 빛나는 셋, 빛을 받는 셋이다. 가로 화면은 5 + 4로 엇갈리고 세로 화면은 3 × 3이다: 샘플이 더 크게 보이는 쪽을 고른다 (`layoutFor`). 가만히 두면 몸마다 다른 때에 좌우 25도쯤 천천히 흔들린다 (`idlePose`, 움직임 줄이기를 켰으면 서 있다).

이름표는 샘플 아래에 있다. 이름을 세로로 쌓은 캔버스 그림 한 장(기기 글꼴, 리소스 없음)을 판마다 한 줄씩 읽는다. 글자는 화면에서 13~20픽셀이 되게 크기를 맞추고(`labelScale`), 샘플과 함께 돌지 않으며 빛도 받지 않는다.

## 몸

2026-12-29 사용자 선택: 두께와 이음선이 있는 "뭉게 쿠션". 각도에 따라 재질이 달라 보이려면 도톰한 곳, 얇은 곳, 오목한 곳, 가장자리가 한 몸에 있어야 한다.

- **윤곽:** 원 다섯을 부드럽게 이은 모양 (`cushionOutline`). 두께는 윤곽에서 들어온 깊이로 정한다 (`cushionHeight`): 가장자리에서 가파르게 부풀어 안쪽은 완만하다. 안쪽은 원을 더 부드럽게 이어 골을 얕게 편다.
- **이음선:** 앞뒤가 만나는 둘레에 납작한 띠가 나와 있다. 재질의 `rim`은 이 띠(uv.x = 0)를 정면에서도 가장자리로 친다.
- **uv:** 그림 자리가 아니라 `x` = 가장자리 정도(윤곽 0 → 안쪽 1), `y` = 두께(0~1)다. 재질이 가장자리 빛과 속 깊이에 쓴다.
- **눈:** 앞면에 눌린 자국(`eyeDent`)이 있고 바닥에 납작한 점이 앉는다.
- **값 하나로 셋:** 메시, 누른 자리 찾기(`cushionHit`), Cathode의 광선이 `CUSHION` 값을 같이 쓴다. 아홉 샘플이 메시 하나(삼각형 1만 4천 개 안쪽)를 나눠 쓴다.

## 돌려 보기

2026-12-29 사용자 선택: 카메라는 돌지 않고, 끌면 샘플이 제자리에서 돈다.

- **샘플 위에서 끌기:** 그 샘플만 돈다 (`SampleTurns.grab(번호)`). 잡은 동안 1.2배로 커진다. 카메라가 고정이라 끈 방향의 축은 늘 월드 축이고, 뒷면까지 돌아간다.
- **빈 곳에서 끌기:** 아홉이 같은 각도(처음에는 정면)로 모여 함께 돈다 (`grab(null)`). 같은 각도에서 재질을 견주는 용도다.
- **놓기:** 끌던 빠르기로 조금 더 돌다 멈추고, 놓은 지 6초 뒤 1.1초에 걸쳐 제 자세로 돌아온다. 멈췄다 놓으면 더 돌지 않는다.
- **두 번 누르기:** 기다리지 않고 돌아온다. 빈 곳이면 모두. 젤리는 거듭 누르며 노는 샘플이라 빈 곳을 두 번 눌러야 돌아온다.
- **젤리:** 누르는 순간 눌리고, 5픽셀 넘게 움직이면 돌리기로 바뀐다. 도는 힘에 출렁인다 (`swing`).
- **휴대폰:** 한 손가락이 마우스와 같다. 캔버스에 `touch-action: none`을 걸고(치우면 되돌린다) 둘째 손가락은 받지 않는다.
- 이 씬은 시작 화면이 없어 놀이 상태가 `ready`에 머문다. 그래서 플레이 중에만 받는 공용 `PointerControls`를 쓰지 않고 `SampleControls`가 캔버스에서 바로 받는다.

## 젤리 누르기

2026-12-17 사용자 선택. 마우스·터치로 젤리 몸을 누르면 누른 점의 방향(몸 좌표에서 그 점의 바깥 방향)으로 눌렸다가 서너 번 출렁이며 선다.

- **누른 점:** 캔버스 `pointerdown` → 카메라 광선(`pickRay`) → 샘플마다 돌림을 거꾸로 걸어 몸 좌표의 광선으로 → 쿠션과 만나는 점(`cushionHit`). 마우스를 젤리 위에 올리면 손가락 커서, 다른 샘플 위에서는 손바닥 커서가 된다.
- **스프링:** `JellySpring`, 덜 감쇠한 스프링 하나(눌림 양 `amount`, 축 `axis`)를 1/120초 걸음으로 푼다. 출렁이는 중(|눌림| ≥ 0.15)에 또 누르면 축은 그대로 두고 속도만 더한다. 값은 `JELLY_SPRING`, 한도는 `SQUISH_LIMIT`.
- **변형:** 축 방향 1 − s배, 옆 1 + s/2배의 선형 눌림을 쉴 때 출렁임(y 축) 다음에 겹친다. 몸은 정점 변형 `JELLY`(`squashPosition`)가 정점을 옮기고 법선은 역전치로 고친다 (`squashNormal`, 가장자리 빛·굴절이 눌린 모양을 따른다). 속 물체·눈은 같은 행렬(`squashMatrix`)을 CPU에서 노드 하나에 건다 (`setLocalMatrix`). CPU 일은 값 몇 개뿐이다.

## Cathode 계단 윤곽

2026-12-17 사용자 선택. 낮은 해상도 화면처럼, 몸의 윤곽이 화소 칸 단위 계단으로 깎이고 칸 안은 한 색이다.

- **칸:** `CATHODE_PIXEL`(4) × 화면 배율(`screenDPR`, 최대 2) 실제 픽셀. 칸 안 아래 1/4 줄이 어두운 주사선, 왼 1/4 줄이 옅은 틈이다.
- **겉면:** 몸 정점을 `CATHODE_SHELL`(1.2)배 키워 그린다. 칸이 몸 윤곽 밖까지 차려면 몸 밖 여유가 칸 반 대각선보다 넓어야 한다 (`materials.test.ts`가 가로 320 CSS 픽셀 폰으로 확인).
- **칸 가운데 광선:** 조각마다 겉면 위치를 화면 미분(`dpdx`·`dpdy`)으로 칸 가운데까지 옮기고, 눈에서 그 점으로 가는 광선을 쿠션 거리장(`shaders/cushionWgsl.ts`, `cushion.ts`의 `cushionDistance`와 같은 식)으로 40번 따라간다. 닿지 않으면 `discard`.
- **색·깊이:** 닿은 점의 법선(거리장 기울기)으로 정면·림을 정하고, 깊이도 그 점으로 쓴다(`frag_depth`). 겉면 깊이를 쓰면 몸 앞의 눈이 가려진다. 거리장에는 눈 자국이 없어 이 샘플의 눈만 겉에 붙는다.

## 티타늄 결

2026-12-17 사용자 선택. 선반에 돌려 깎은 금속처럼, 몸의 위아래 축을 도는 가는 고리 결이 있고 빛이 결을 가로질러(위아래로) 길게 늘어난다.

- **결 방향:** 몸의 y 축(칸과 함께 돈다)과 법선의 외적이 결 방향 t, 법선과 t의 외적이 가로 방향 b. 극에서는 아무 옆 방향을 쓴다. 정점 일은 없고 모두 조각 셰이더에서 한다.
- **직접광:** 이방성 GGX(Burley). 거칠기를 결 방향은 1 − `grain`, 가로는 1 + `grain`배로 나눠 하이라이트가 b 쪽으로 길어진다.
- **방 반사:** 같은 방 환경 맵을 거칠기에 맞는 밉 단으로 읽되, 법선을 t에 수직인 보는 면 쪽으로 굽혀(Filament의 굽힌 법선) 반사도 b 쪽으로 늘어난다. 환경 맵은 `enableRoomEnvironment`가 구운 큐브 맵을 큐브 자리 `env`로 읽는다.
- **결 줄:** 몸 좌표 법선 y를 `lines`(260)줄로 나눠 줄마다 밝기(±`lineContrast`)와 거칠기를 조금 흔든다. 줄이 화소보다 가늘어지면(`fwidth`) 흔들림을 줄여 무늬가 깨지지 않는다.
- **톤:** 공용 PBR처럼 프레임 `tone`에 따라 AgX나 ACES로 톤 매핑해 내보낸다. 공용 PBR 재질이 아니라 그림자·가림 같은 공용 옵션은 받지 않는다.

## 함정·남은 일

- 반투명 몸은 그리기 순서가 정한다: 불투명 몸(1) → 반투명 몸(2) → 이름표(3). 젤리는 깊이를 쓴다: 쓰지 않으면 뒤쪽 이음선이 앞면 위로 겹쳐 보인다.
- 뒷배경을 읽는 어긋남에는 두께를 곱한다. 얇은 가장자리까지 똑같이 당기면 속 덩어리가 아래로 늘어나 보인다.
- 뒷배경을 읽는 어긋남과 흐림은 월드 길이로 준다 (`backdropThrough`). 화면 크기로 주면 창 비율에 따라 속 물체가 막대처럼 늘어나고, 해상도에 따라 흐림이 달라진다.
- 뒷배경 읽기는 첫 반투명 몸 앞에서 메인 패스를 나눠 화면을 한 번 복사하고 밉을 만든다. 반투명 몸끼리는 서로 비치지 않는다.
- 젤리 누르기는 몸 전체를 한 축으로 누르는 선형 변형이라, 누른 자리만 오목하게 패지는 않는다. 누른 자리는 변형 전 쿠션으로 찾는다 (`cushionHit`).
- Cathode는 깊이를 조각에서 써서 이른 깊이 검사가 꺼지고, 칸 가장자리 조각마다 광선 40걸음을 걷는다. 몸 하나라 작지만 큰 몸이 늘면 비용이다. 쿠션의 거리는 어림이라 `MARCH_SCALE`을 곱해 걷는다. `CUSHION` 값을 바꾸면 메시·거리장·누른 자리가 함께 따라간다.
- 티타늄 톤 매핑은 공용 PBR 출력부를 따라 쓴 것이라, 공용 톤 매핑이 바뀌면 `materialTypes.ts`의 `materials.titanium`도 같이 고친다.
- 이름표는 기기 글꼴이라 기기마다 글자 모양이 조금 다르다.
- 실제 브라우저의 WebGPU 화면은 로컬에서 확인이 필요하다.
- 메인 페이지 목록(`contents.json`)에는 아직 없다.
