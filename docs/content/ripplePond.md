# 빗방울 못 (`?content=ripple-pond`)

<!-- 색인: 빗방울 못 씬 | `content/ripple-pond/`, `?content=ripple-pond`, 물결, 빗방울, 안뜰, 물에 비친 나무, 잔물결, 빗방울 소리 -->

비 오는 날 담으로 둘러싸인 안뜰의 얕은 못. 빗줄기가 닿은 자리마다 고리와 잔물결이 퍼지고, 둘레의 나무와 담이 물에 비친다. 물결은 영상 한 편을 보고 만들었고 안뜰은 새로 지은 모형이다.

- **기준:** main `9bd5d084` 위 (2027-01-01)
- **규칙:** [rules.md](../rules.md)의 "컨셉", "구조"
- **전후 비교:** [ripplePond/courtyardComparison.md](ripplePond/courtyardComparison.md) (빈 둘레 → 안뜰), [ripplePond/wetComparison.md](ripplePond/wetComparison.md) (식으로 그린 무늬 → 젖은 스캔 재질과 요철)

## 놀이

- 나는 카메라(WASD·마우스·E/Q·Shift)로 못 위를 둘러본다. 자리는 `CAMERA_BOX`(`objects/layout.ts`) 안에 붙들어 물·바닥 아래로 내려가거나 담을 뚫지 못한다 (2027-01-01 사용자 요청). M으로 소리를 켜고 끈다.

## 물

- 못 크기의 판 하나를 재질 타입 `pond.water`(`graphics/gpu/pondMaterial.ts`)로 그린다. 바닥 타일은 식이고, 결만 스캔한 돌의 밝기를 곱한다.
- 빗줄기는 `lib/particles`의 `FieldParticles`다: 아래로 향하는 균일한 벡터 필드 상자(안뜰 전체, 바닥 y = 0이 물 높이)를 타고 떨어지고, `streakMesh`로 그린다 ([lib/particles.md](../lib/particles.md)).
- 물에 닿은 자리는 기능 `RainSplashes`(`rainSplashes.ts`)가 모은다. 파티클 걸음보다 먼저 도는 컴퓨트 패스가 물 높이 아래로 내려온 파티클의 (x, z, 때)를 저장 버퍼 `splashes`에 쓴다. 칸은 `파티클 번호 + 최대 수 × 시간 조각`이라 물결이 남는 동안(약 1.8초) 덮이지 않는다. 이어지는 패스가 안뜰의 1m 칸마다 닿아 있는 물결만 `nearby`에 추리고, 재질은 이것을 `splashes` 자리에 꽂아 읽는다.
- 고리(`rwTrain`·`rwSplashes`): 맨 앞이 촘촘하고 안쪽이 성긴 물결, 조금 늦게 따라오는 둘째 고리, 퍼질수록 찌그러지는 둘레. 기울기는 식을 미분해 구한다 (찌그러짐의 기울기는 작아서 뺐다).
- 잔물결(`rwChop`): 고리가 지나간 기운만큼 방향이 다른 잔파도 여섯 줄을 일으킨다. 튜닝 "잔물결"(`rain.chop`)이 둘째 고리·찌그러짐까지 함께 조절하고, 0이면 동그란 고리만 남는다.
- 색은 굴절(이끼 타일 바닥과 못 옆면)과 반사(아래)를 프레넬로 섞고, 기울어진 마루에 하늘빛 반짝임을 더한다.
- 반사: 안뜰을 y로 뒤집어(`mirror`) 물 밑에 한 번 더 그리고, 물 재질이 그 화면을 뒷배경으로 읽어(`readsScene`, [lib/render/sceneReads.md](../lib/render/sceneReads.md)) 물결만큼 밀어 읽는다 (`rwAbove`). 실물과 비친 것이 늘 같다.

## 안뜰

- 치수와 나무 자리는 `objects/layout.ts` 한 곳에 있고 모델·셰이더·비·카메라가 함께 읽는다.
- 붙박이(`objects/courtyard.ts`): 회벽 담, 돌 테두리, 화단, 나무 문, 긴 의자, 석등, 화분을 재질별(담·돌·흙·나무) 지오메트리 넷으로 잇는다. 꼭짓점 색의 w(`KIND`)로 `pond.solid`가 이끼·이음매 같은 차이를 고른다. 바닥은 `groundGeometry`가 따로 만든다.
- 식물(`objects/plants.ts`): 나무 머리는 크기가 다른 덩이 아홉이고, 덩이마다 가지 끝의 잎 뭉치를 속까지 카드로 채운다. 머리 겉에서의 깊이로 하늘이 보이는 몫을 미리 구해 속잎이 어둡되 검지 않다 (아래 한도 0.3).
- 잎 카드는 평평한 네모가 아니라 접히고 휜 판이다 (`BEND`). `shadeLeaves`가 안뜰을 16cm 칸으로 나눠 잎이 잎을 가리는 그늘을 미리 구한다: 해 쪽(`KEY`)의 몫은 `uv.y`에 2씩 더해 32단계로, 하늘 여섯 쪽의 몫은 `color.w`에 곱한다.
- **흙** (`objects/soil.ts`): 화단 네모(`BEDS`)마다 6.5cm 간격의 땅을 `soilHeight`로 울퉁불퉁하게 올리고 (둔덕과 골, 나무 밑동은 뿌리에 들려 솟는다) 반쯤 묻힌 흙덩이와 자갈을 얹는다. 식물은 그 높이에 심고, 마른 잎과 짧은 풀을 덮는다.
- 하늘(`pond.sky`): 카메라를 따라다니는 둥근 지붕. 흐린 구름과 담 너머 안개 낀 숲. 수평선 아래는 위를 뒤집은 것이라 비칠 하늘을 따로 그리지 않는다.

## 재질

- 스캔 재질 여섯(Poly Haven)과 잎 사진(ambientCG)이고 모두 CC0다. 목록과 붙이는 크기는 `graphics/gpu/skins.ts`의 `SKINS`, 출처는 `home/credits.ts`와 기술 페이지. Fab의 재질은 계정으로 받아야 하고 파일을 그대로 공개하는 데 제한이 있어 쓰지 않았다.
- 리소스 `courtyard/<이름>-color`는 색 × AO, `-surface`는 R·G 노멀, B 높이(0이 가장 낮은 틈)다. 1024 × 1024. 모두 약 5MB이고 콘텐츠를 연 뒤 받으며, 오기 전에는 평균색이 보인다.
- `scanAt`이 면이 보는 축에서 바로 펴 붙인다 (UV 없음, 비스듬한 면은 세 축을 섞는다).
- **요철:** `scanAt`이 높이 그림만큼 면을 파 들어가 읽고 (Parallax Occlusion Mapping) 밝은 쪽으로 가려졌는지 본다 (`lit`). 깊이는 `pondGpuScene.ts`의 `RELIEF`(담 3.5cm, 바닥 5cm), 노멀의 세기는 `BUMP`. 6~10m에서 사라지고 물에 비친 것은 파지 않는다. 튜닝 "담·돌·나무의 요철"(`scenery.bump`).
- **빛:** 흐린 하늘빛만으로는 요철에 그늘이 지지 않아 `KEY` 쪽을 조금 더 밝게 둔다. 해를 등진 담은 `keyFor`가 빛을 되비춰 비스듬히 받게 한다. 세기는 튜닝 "구름 사이 햇빛"(`scenery.sun`).
- **그림자와 그늘:** 나무·담쟁이·담이 드리우는 그림자는 `ShadowFeature`(2048²)를 `sunAt`이 여덟 점으로 무르게 읽고, 하늘이 가려진 구석의 그늘은 `SkyOcclusionFeature`(아홉 방향, 384²)를 `openness`가 읽는다. 잎은 `fsDepth`가 잎 모양대로 구멍을 낸다. 안뜰이 움직이지 않아 둘 다 잎 사진이 온 뒤 한 번만 그린다 (바람에 흔들리는 잎의 그림자는 멈춰 있다). 물에 비친 것은 세 점만 읽는다. 구조는 [../lib/render/shadows.md](../lib/render/shadows.md).
- 돌과 나무 상자는 모서리를 둥글린다 (`roundedBoxGeometry`).
- 잎의 요철 `courtyard/leaves-surface`는 색 그림과 같은 자리의 R·G 노멀(잎마다의 기울기, 접힌 골, 잎맥)과 B 위에 얹힌 잎의 그늘이다. 튜닝 "잎의 요철"(`scenery.leafBump`).
- 잎 `courtyard/leaves-color`는 네 칸(가지 셋, 담쟁이 잎 하나)이다. 평균색으로 나눠 쓰므로 잎 색은 튜닝 `scenery.leaf`가 정한다. 풀잎만 식으로 그린다.

## 젖은 표면

- `wetLight`(`courtyardMaterial.ts`의 `WET_SURFACE`): 젖은 만큼 바탕이 어두워지고, 물막(`film`)이 낄수록 매끈해져 프레넬로 둘레를 비춘다. 윗면은 흠뻑 젖고, 옆면은 흘러내린 자국을 따라 젖으며 물줄기가 내려온다. 문의 처마 밑은 덜 젖는다.
- 붙박이가 비추는 둘레는 식(`surroundings`: 담 높이, 나무 머리 공 일곱, 하늘)이다.
- 튜닝 "젖은 정도"(`scenery.wet`)가 0이면 마른 안뜰이다.

## 젖은 바닥

- 바닥(`pond.ground`, `graphics/gpu/groundMaterial.ts`)은 물과 같은 높이 y = 0의 판이다. 그래서 물을 위해 뒤집어 그린 안뜰이 바닥에도 맞는 거울상이고, 물처럼 `readsScene`으로 읽어 웅덩이에는 또렷하게, 젖은 돌에는 흐린 밉으로 비춘다.
- 물은 넓은 기복(fBm)의 낮은 곳에 고이고, 스캔 높이가 낮은 이음매부터 찬다. 양은 튜닝 "바닥에 고인 물"(`scenery.puddles`).
- 빗줄기는 안뜰 전체에 내리고 웅덩이의 물결도 `splashes` 버퍼에서 온다 (못과 같은 `RIPPLES`). 작은 고리 `drizzle`은 빗줄기와 짝이 아닌 잔방울이다.

## 소리

- 실제로 못에서 녹음한 빗소리 하나(리소스 `sound/rain-on-pond`, CC0, freesound [Rain on pond](https://freesound.org/people/Mjeno/sounds/399281/))를 `sound/pondSound.ts`가 1~34초만 잘라 끝과 처음을 3초 겹쳐 되풀이한다. 플레이를 시작할 때 처음 받는다 (0.9MB).
- 물에 가까울수록 크고 또렷하고, 빗줄기 수를 따라 커진다. 낱낱의 방울은 화면의 물결과 짝이 아니다 (닿은 자리는 GPU에만 있다).
- 처음에는 방울 소리를 코드로 지었는데 음이 치솟아 레이저 총처럼 들려 녹음으로 바꿨다 (2027-01-01 사용자 의견과 허락).

값은 튜닝 페이지 `ripple-pond` (빗줄기와 물결, 물과 바닥, 안뜰, 소리).

## 고칠 곳과 함정

- `RainSplashes`는 `FieldParticles`보다 먼저 켠다 (`render.enable`). 물결의 시계 `clock`도 둘이 같아야 한다.
- 픽셀은 제 1m 칸에 추려 둔 물결(`nearby`, 칸마다 127개까지)만 더한다. 고리의 빠르기·크기를 바꾸면 `rainSplashes.ts`의 `front` 식도 같이 바꾼다 (작게 잡으면 칸 경계에서 물결이 잘린다). 튜닝의 빗줄기 수는 못 위의 몫이고 안뜰 전체에는 `YARD_SHARE`배를 뿌린다 (한도 `MAX_RAIN` 232).
- 바닥의 높이(y = 0)를 바꾸면 웅덩이의 거울상이 어긋난다. 붙박이의 밑은 0에 닿게 둔다.
- 멀리 갈수록 고리가 픽셀보다 촘촘해져 `fwidth`로 흐리게 한다. 주파수(`freq` 54, 잔물결 65)를 바꾸면 `fs`의 흐리기 식도 같이 바꾼다.
- 물 판은 빗줄기와 같은 반투명 통이라 `renderOrder` -1로 먼저 그린다.
- 물은 화면에 있는 것만 비춘다. 물결이 화면 밖을 가리키면 가장자리 색으로 메운다.
- `CAMERA_BOX`를 넓히면 나뭇잎·담 속으로 들어가지 않는지 본다.
- 메인 페이지 미리 보기(`preview/ripple-pond`)는 장면을 바꾸면 다시 찍는다 ([home.md](home.md) "미리 보기 최신화"). 구도: 자리 (-1, 1.6, 1.5), 좌우 각 -0.5, 위아래 각 -0.3.
