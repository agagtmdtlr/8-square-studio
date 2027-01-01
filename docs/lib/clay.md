# 점토 (`lib/clay/`, `tools/clay/`)

<!-- 색인: 점토 | `lib/clay/`, 손자국 재질 `ClayMaterials`, 앉은 청년 `ClayYouth`, 모양 빚기(`clayBox`·`clayRoll` 등)와 굽기 `tools/clay/` -->

손자국이 남은 재질, 의자에 앉아 커피를 마시는 청년을 여러 콘텐츠가 함께 쓰게 모은 모듈이다. 점토 모양을 빚는 코드는 사이트에 들지 않는 `tools/clay/`에 있고, 콘텐츠는 구운 파일을 받는다 (2026-12-29 사용자 요청: "코드 생성로직은 제거하는거야", 도구로 남긴다). 점토 촬영장([content/claySet.md](../content/claySet.md))에서 올렸다 (2026-12-29: 인터뷰 스튜디오 씬이 같은 청년과 소품을 쓴다).

- **기준:** main `7e34eb4` + 이 문서를 더한 변경 (2026-12-29)
- **규칙:** [rules.md](../rules.md)의 "구조", "공용 셰이더", "리소스"

| 바꿀 것 | 자리 (`src/lib/clay/`) |
|---|---|
| 모양 (판, 공, 가락, 그릇, 깔개, 잎, 도넛, 고양이, 벽 방울) | `tools/clay/shapes.ts` (고치면 그것을 쓰는 파일을 다시 굽는다) |
| 노드 나무를 GLB로 굽기 | `tools/clay/packScene.ts`, `bake.mjs` |
| 손자국 크기·결, 색마다 재질 | `clayMaterial.ts` (`CLAY_MATERIAL`, `KNEADED_CLAY_MATERIAL`, `ClayMaterials`) |
| 청년 모델 받기·달기, 옷 광택 | `clayYouth.ts` (`ClayYouth`, `fetchClayYouth`) |
| 머리·손이 실제로 어디 있는지 재기 | `boneBounds.ts` (`boneBounds`) |
| 동작 차례 (쉬는 수, 갈아타는 시간) | `youthActs.ts` (`YOUTH_ACTS`) |

테스트: `youthActs.test.ts`, `boneBounds.test.ts`, `tools/clay/shapes.test.mjs` (테스트 프로젝트 `shared`).

## 모양

- 기본 도형을 노이즈로 밀고(`knead`) 같은 자리 꼭짓점을 묶어 법선을 다시 낸다. 씨앗(`seed`)이 같으면 같은 모양이다.
- 단위는 청년의 1미터다. GPU와 DOM을 모른다.
- `sleepingCat`·`donut`은 부분마다 도형을 나눠 준다 (색이 다르다). `clayLeaf`·`rod`는 밑동이 원점이고 +Y로 뻗는다.

## 재질

- 재질 타입 이름은 `clay`이고 공용 PBR에 막을 단 것이다. 물체 좌표의 칸마다 엄지 자국을 찍고 색은 두고 요철만 바꾼다.
- 콘텐츠는 `installShading(render)` 다음에 `new ClayMaterials(render)` 하나를 만들어 `get(색)`으로 받는다. 같은 색은 재질 하나를 함께 쓴다. 손자국 깊이는 `setPrints`로 한 번에 바꾼다.
- 주물러 빚은 둥근 덩이는 `KNEADED_CLAY_MATERIAL`(`kneaded-clay`)이다 (작은 행성의 구름). 엄지 자국에 주무른 굴곡과 옅은 손때를 더한다. `unit`에 물체 좌표 1의 월드 길이를 넣지 않으면 자국이 물체보다 커져 보이지 않는다. 기울기는 물체 좌표에서 잰다: 화면 미분은 깊은 골에서 부호가 뒤집혀 점이 튄다. 객체 행렬을 읽으므로 인스턴스에는 쓰지 않는다.
- 이 계산을 `clay`에 분기로 넣지 않는다. 점토 촬영장은 `clay`로 화면을 채우므로 쓰지 않는 계산을 물 수 있다.
- 손자국 결은 두세 픽셀보다 잘아지는 거리에서 지운다. 지우지 않으면 멀리서 자글거린다.

## 점토 청년

- 모델은 리소스 `clay-set/youth`(glb, 뼈 동작 `Idle`·`Sip`, 의자·컵 포함)다. 직접 만든 청년이고 원본은 저장소 밖 보관소에 있다.
- `new ClayYouth(fetchClayYouth, onError, onPose)`를 만들고 `node`를 장면에 단다. 원점은 의자 밑면 가운데, 앞이 +Z다. 모델을 받기 전에는 비어 있고 `step`·`sip`은 아무것도 하지 않는다.
- `onPose`는 자세가 바뀔 때마다 부른다. 그림자 기능의 `invalidate`를 넘긴다. 부르지 않으면 자세가 그대로라 그림자도 다시 그릴 것이 없다.
- 모델을 받으면 쉬는 자세에서 온몸, 머리, 두 손의 상자(`body`·`head`·`hands`, `node` 기준)를 한 번 잰다. 뼈 이름에 `head`·`hand`가 든 것을 찾고, 없으면 `null`이다. 카메라 구도를 눈과 손에 맞출 때 쓴다 (인터뷰 스튜디오).
- 뼈로 움직이는 메시는 광선으로 고를 수 없다. 누르기는 콘텐츠가 상자로 어림한다.
- 콘텐츠를 떠날 때 `dispose()`를 부른다 (늦게 온 모델을 버린다).
