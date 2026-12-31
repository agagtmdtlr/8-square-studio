# 바람 부는 초원

<!-- 색인: 바람 부는 초원 | `content/meadow/`, 말려 올라간 땅, 잔디·바람, 비·번개, 하늘 텔레비전(`lib/tv`), 거인, 정적, 소리, 캠코더 화면 -->

비 오는 흐린 날, 한쪽 땅이 물마루처럼 말려 올라간 초원을 1인칭 캠코더 화면으로 걷는 씬 `meadow`(`src/content/meadow/`, `?content=meadow`)와, 하늘 텔레비전의 모양 모듈 `lib/tv`를 다룬다.

- **기준:** 2026-12-31 (씬 개선: 휜 땅, 정적, 테이프 화면, 소리)
- **규칙:** [rules.md](../rules.md)의 "컨셉", "구조", "WebGPU"
- **전후 비교:** [meadow/sceneComparison.md](meadow/sceneComparison.md) (2026-12-31에 고치기 전과 후), [lib/firstLoadComparison.md](../lib/firstLoadComparison.md) (첫 로딩)

## 놀이

- 땅 위 1.7 눈높이의 1인칭으로 걷는다 (모델 없음, 몸은 공용 `Player`·`PLAYER_RADIUS`, [character.md](../lib/character.md)). 조작·시작 화면은 공용이다 ([input.md](../engine/input.md)).
- 땅은 움직이지 않는다 (너울은 2026-12-31 사용자 요청으로 뺐다). 대신 왼쪽 앞의 먼 땅이 멈춘 물마루처럼 말려 올라가 머리 위 구름 속까지 이어지고, 길과 전봇대가 그 위를 거꾸로 지나간다. 수평 220 밖으로는 못 나간다.
- 잔디가 바람 물결에 눕고 발치에서 갈라진다. 비가 비스듬히 내리고 번개가 초원을 비춘다.
- 하늘에 검은 텔레비전이 마그리트 「골콩드」처럼 떠 있고, 몇은 풀밭에 떨어져 있다. 켜진 화면이 풀을 비춘다. 원경에 거인 7명이 서 있거나 걷는다.
- **정적:** 첫 48초 뒤, 그 뒤로 96초마다 13초 동안 바람·비·거인이 멈추고, 하늘의 텔레비전이 모두 이쪽을 돌아보며 같은 방송(서 있는 사람)을 낸다. 녹화 시간은 `--:--:--`가 된다. 끝나는 순간 번개가 친다.
- 화면은 옛 캠코더 테이프다: 렌즈 왜곡 → 젖은 렌즈 → HUD → 테이프 열화 → 필름 룩. HUD가 열화를 영상과 함께 겪어 따로 놀지 않는다.
- 소리가 난다. 시작 단추를 누르면 차오르고 M으로 켜고 끈다 ("소리").

## 고칠 곳

보이는 값은 거의 모두 튜닝이다: `?content=meadow&edit`에서 바꿔 `tuning.json`에 저장한다 ([editor.md](../tools/editor.md)). 페이지는 `environment`(바람, 빛, 하늘·땅 색, 안개 길이), `air`, `hush`, `grass`, `skyTv`·`skyTvGlow`·`skyTvString`, `poles`, `giant`, `lightning`, `rain`, `camcorder`, `tape`, `sound`, `post`와 패스 셋. 모양·배치 상수는 아래다 (`src/content/meadow/` 기준).

| 자리 | 하는 일 · 상수 |
|---|---|
| `index.ts` | 그림 코드 받기(`preload`), 프레임 값 `meadowFrameInput`, 스크린 패스, 걷기, 소리 |
| `world.ts` | `MeadowWorld`: 플레이어 물리, 바람, 갈 수 있는 곳, 정적, 번개, 거인, 텔레비전 스폰, 번개를 섞은 조명(`MEADOW_ENVIRONMENT`) |
| `objects/meadowTerrain.ts` | `MEADOW`: 언덕(`waves`), 먼 굴곡(`farWaves`), 들리는 먼 땅(`bowl`), 말려 올라가는 땅(`fold`), 갈 수 있는 반지름(`bound`) |
| `graphics/gpu/terrainShader.ts` | 위 값으로 짓는 WGSL `landPoint` (CPU `meadowPoint`와 같은 식)와 길 `landRoad` |
| `objects/poleLine.ts` | `ROAD`(길의 굽이·폭), `POLES`(전봇대 줄과 전선) |
| `objects/hush.ts` | 정적의 때와 정도 `hushLevel(시각)` 0~1. 바람·번개·거인·비·텔레비전·테이프·소리가 같이 읽는다 |
| `graphics/gpu/airShader.ts` | 음영과 공기: 하늘색 `airSky`, 구름 `airCloud`, 안개 `airFog`, 마감 `meadowFinish` |
| `graphics/gpu/landTypes.ts`, `graphics/look.ts` | 땅(`meadow.ground`)과 풀(`meadow.grass`): 얼룩, 돌풍 띠, 텔레비전 빛 `landTvLight` / 땅 격자 `GROUND_GRID`, 잔디 격자 `GRASS_RINGS` |
| `objects/skyTvs.ts` | `SKY_TVS`(칸, 층, 확률, 크기, 아주 큰 것, 꺼진 것, 바라보는 것), 떨어진 텔레비전 `FALLEN_TVS`, 향한 쪽 `tvFacing`, 내는 빛 `tvSignal` |
| `graphics/gpu/meadowTypes.ts` | 하늘 / 전봇대·전선 / 거인 / 텔레비전 화면·광택·번짐·줄 / 비 / 번개 |
| `graphics/gpu/camcorderHud.ts`, `graphics/hudAtlas.ts`, `graphics/gpu/tapePass.ts` | HUD 도형 / 점 글꼴 글자 / 테이프 열화 |
| `objects/soundscape.ts`, `sound/` | 무엇이 언제 어디서 들리나 / 소리 짓기 ("소리") |
| `objects/lightning.ts`, `giants.ts`, `rain.ts`, `wind.ts`, `camcorder.ts` | `LIGHTNING`(거리, 구름 높이, 모양), `GIANTS`(수, 고리, 비키는 거리, 키, 걸음)·`GIANT_GAIT`(걸음새), `RAIN`, `WIND`, HUD 자리 |
| `firstPersonCamera.ts` | `FIRST_PERSON`: 눈 높이, 시야각, 감도 |
| `meadow.test.ts` | 땅·월드·바람·텔레비전·번개·정적·소리·거인 |

렌즈 왜곡·젖은 렌즈·필름 룩은 공용 스크린 패스다 ([screenPass.md](../lib/screenPass.md)). 젖은 렌즈의 맺힌 방울은 Élie Michel의 Shadertoy "Rain drops on screen"(`ldSBWW`, CC BY 3.0)을 옮겼다.

## 요소

- **땅:** 반지름 4000 구의 꼭대기(중심 `(0, -4000, 0)`)라 행성과 같은 땅 물리를 쓴다. 높이 = 사인 언덕 6개 + 먼 굴곡 셋 + 들림(`bowl`). 접히는 줄(`fold.start` 250)을 넘은 땅은 원호를 따라 말려 올라간다. 걷는 곳은 줄 앞이라 물리는 접힘을 모른다. 땅은 CPU가 한 번 지은 메시다.
- **잔디:** 인스턴스 버퍼 없이 격자 셋을 `Mesh.instanceCount`만큼 그리고, 정점 셰이더가 `instanceIndex` → 월드 칸 → 해시로 잎을 만든다. 화면 밖의 잎은 일찍 버린다. 키와 눕는 쪽은 포기마다 뭉치고, 먼 잎은 땅과 같은 식(`landColor`)의 색으로 녹는다.
- **공기:** 안개 = 거리(`environment.fogFar`) × 낮은 곳의 물안개 × 높은 곳의 구름. 색은 그 방향의 하늘색이라 먼 것이 뒤의 하늘로 녹는다. 지평선은 말려 올라간 반대쪽이 밝다.
- **하늘 텔레비전:** 하늘을 수평 칸 × 층 셋으로 나눠 플레이어 둘레 칸에만 칸 해시로 스폰하고 멀어지면 없앤다 (같은 칸은 늘 같은 텔레비전). 스폰 반경 앞(`fadeRadius`)에서 공기로 녹는다. 가까운 여섯이 땅과 풀을 비춘다.
- **번개:** 번쩍이는 동안 `MeadowWorld.environment`가 직사광·앰비언트·하늘색을 밝히고 빛 방향을 번개 쪽으로 기울인다.
- **거인:** 키 290~450으로 하늘에 닿는다. 어깨 위로 갈수록 뒤의 하늘이 비쳐 사라지고(`giant.fade`, 키의 몫), 구름 결이 그 가장자리를 지난다. 번개가 칠 때만 윗몸이 잠깐 드러난다(`giant.reveal`). 플레이어가 가까우면 비켜 가고, 거인끼리는 안팎으로 갈라서며 뒤따르는 쪽이 늦춘다.
- **거인의 걸음:** 발이 먼저다. 디딘 발은 땅의 한 자리에 박혀 기울기에 붙고(`stepGiant`의 `feet`), 뜬 발만 다음 자리로 간다. `giantPose`가 두 발목에서 거꾸로 푼다: 두 다리가 닿는 높이로 골반을 정하고, 엉덩이·무릎·발목 각을 IK로 구한다. 디디면 골반이 가라앉고 디딘 발 쪽으로 옮겨 가며, 어깨와 팔은 골반과 엇갈린다. 발목이 더 굽지 못하면 뒤꿈치가 들린다(`ankleLimit`). 정점 셰이더(`giantPosed`)는 받은 각으로 굽히기만 하므로 굽히는 차례와 `bendPitch`·`bendRoll`의 방향을 함께 바꾼다. 발밑 그늘은 땅 셰이더의 `giantShade`다(`giant.footShade`).
  - 몸은 `objects/giantBody.ts`가 뼈·근육 덩어리의 거리장을 한 번 메시로 뜬 것이다 (삼각형 6만, 0.3초쯤). 모델 파일은 없다.
  - 자세는 정점 셰이더가 관절마다 굽힌다(`GIANT_POSE`). CPU는 걸음 주기와 딛은 발의 높이만 센다. 갈비·힘줄 결은 픽셀 셰이더가 새긴다(`giant.relief`).
  - 비치는 몸에서 뒤쪽 팔다리가 겹쳐 보이지 않게 깊이를 먼저 적고(`meadow.giantDepth`) 색을 그린다.
- **비:** 카메라 둘레 상자 안에 해시로 그린다. 바람이 바뀌어도 튀지 않게 밀린 거리를 쌓는다. 정적에는 바람 시간이 멈춰 방울이 허공에 선다.
- **캠코더 HUD:** 렌즈 다음의 `linear` 모듈이다. 녹화 시간은 씬 시간이라 멈추면 멈춘다. 마이크 눈금은 지금 나는 소리의 크기다.

## 소리

받아 온 소리 파일은 없다. 모두 Web Audio로 짓는다.

- `objects/soundscape.ts`가 월드에서 크기·방향·때를 정한다 (Web Audio 없음, 테스트 있음): 번개까지의 거리만큼 늦는 천둥, 거인이 발을 디딜 때, 내 보폭, 가까운 텔레비전 셋, 듣는 자리를 지나는 돌풍.
- 재료 파형은 고정 시드로 짓는다. 잡음과 빗방울은 공용 [lib/sound.md](../lib/sound.md), 말이 아닌 웅얼거림은 `sound/buffers.ts`에 있고, `sound/meadowSound.ts`가 섞는다. 끝에서 캠코더 마이크처럼 48~5200Hz만 남기고 큰 소리를 누른다. 고음의 치직거림이 나지 않게 비는 1.7kHz 아래로 둔다.
- `sound/soundSwitch.ts`(공용 `SoundSwitch`에 마이크 눈금을 더한 것): 브라우저가 누르기 전 소리를 막으므로 플레이가 시작될 때 만든다. 멈추면 잦아든 뒤 쉰다. M으로 켜고 끄며 브라우저에 남긴다 (`gameblog.meadow.sound`).
- `MeadowSound`는 `BaseAudioContext`를 받아 `OfflineAudioContext`로 크기와 높낮이를 잴 수 있다.

## 텔레비전 모양 (`lib/tv`)

| 자리 | 하는 일 |
|---|---|
| `tvShape.ts` | 한 변 1인 상자 안의 아날로그 텔레비전 값: 다리, 나무 몸통·뚜껑, 둥근 모서리 화면과 은색 테, 손잡이 달린 조작판, 가로 살 스피커, 색 (three.js 없음, 테스트 있음) |
| `tvParts.ts` | `createTvParts({ legs })`: 부품 지오메트리 (`lib/geometry`) |

초원(`graphics/gpu/meadowGpuScene.ts`)이 `legs: false`로 다리 뺀 몸통만 쓰고, 뒤로 나온 브라운관 통과 안테나를 스스로 더한다. 쓰는 곳은 초원뿐이다.

## 그리기 길

순수 WebGPU 길로 그린다 (그림 코드는 `preload`로 받는다). WebGPU 포팅 단계 6([plans/webgpuPort.md](../plans/webgpuPort.md))에서 옮겼고, three 길은 단계 8c에서 지웠다 ([plans/webgpuPort/finishPort.md](../plans/webgpuPort/finishPort.md)). WebGPU가 없는 브라우저는 안내만 본다. 편집 장면(오브젝트·렌더 모드)은 없고, 그림은 튜닝 값을 프레임마다 읽는다.

| 자리 | 하는 일 |
|---|---|
| `graphics/look.ts` | 그림이 쓰는 값·모양 (GPU 없음): 땅 메시·잎·빗줄기·번개 마디·줄·전선의 꼭짓점 배열, 비가 흐른 거리 `RainMotion`, 텔레비전 화면 자리 |
| `graphics/gpu/meadowTypes.ts` | 재질 타입 열셋 (`MEADOW_TYPES`). 땅·풀은 `landTypes.ts`에서 온다 |
| `graphics/gpu/meadowGpuScene.ts` | 그림 조각 (`MeadowPart`). `sync(input, view, drawHeight)`가 프레임 값(`MeadowFrameInput`, `meadowFrameInput`)을 재질·인스턴스로 옮긴다 |
| `graphics/screenPasses.ts` | 튜닝 `post.chain`의 모듈 사이에 HUD와 테이프를 끼운다: 선형 모듈 → HUD → 테이프 → `display` 모듈 |

- 잔디·비는 인스턴스 버퍼 없이 `Mesh.instanceCount`만큼 그리고 셰이더가 `v.instanceIndex`로 칸·줄기를 짓는다. 텔레비전은 `InstanceSet`의 자유 값(`instanceData`·`instanceData1`·`instanceTag`·`instanceColor`)을 쓴다. 텔레비전 부품 색은 부품 번호(`uv1.x`)로 재질 값에서 고른다. 거인은 재질 값 배열 `pose`(한 명에 vec4 `GIANT_ROWS`줄)를 `v.instanceIndex`로 읽는다.
- 불투명 차례: 텔레비전·전봇대·풀 → 땅(50) → 하늘(100). 가린 땅과 하늘을 칠하지 않는다.
- 반투명 차례는 `renderOrder`로 정한다 (거인 → 빛 번짐 → 줄 → 번개 → 비).
- 확인: `npm run test:gpu`(`tools/gpu/content.gpucheck.ts`)의 `meadow`(위를 본 자리)·`meadow-grass`(발치)가 번개가 친 프레임을 그려 기준값(`tools/gpu/content.reference.json`)과 견준다 (후처리·HUD 없이. 기준값은 2026-12-31 씬 개선 때 다시 썼다). HUD와 테이프는 `post.gpucheck`가 본다.

## 함정

- `airFog`는 재질 값을 읽으므로 초원의 재질은 모두 `AIR_PARAMS`를 갖고 `setAir`로 채운다.
- `pow`에 아주 작은 음수가 들어가면 NaN이 되고, 젖은 렌즈의 흐림이 그것을 네모난 점으로 퍼뜨린다.
- 큰 구에서 빼기는 float32 자릿수를 잃는다. `meadowPoint`는 `-Rq / (1 + s)`로 풀고 셰이더도 같은 식을 쓴다.
- 색은 셰이더가 톤 매핑·sRGB 안개 섞기까지 하고 출력 변환(`outputFromSrgb`)으로 낸다 (`meadowFinish`·`meadowEmit`). 비·번개 줄기·화면 번짐·줄·HUD처럼 반투명·가산으로 섞는 것은 선형으로 섞여 GLSL 길보다 조금 밝게(비는 더 또렷하게) 보인다. 튜닝(`rain.opacity` 등)으로 맞춘다.
- WebGPU는 그리기 하나에 꼭짓점 버퍼 8개까지다. 속성을 더하기 전에 수를 센다.

## 미리 보기 그림

`npm run shot -- meadow --play --size 900x600 --time 7 --look 0.5,9.5,-10 --set camcorder.opacity=0 --set tape.headSwitch=0` (거인이 가운데 선다).

## 한계

- 그림자가 없다 (잔디·땅·텔레비전·거인 모두). 밤·달빛도 계산하지 않는다.
- 머리 흔들기가 없다.
- 전봇대는 걷는 몸과 부딪히지 않는다.

## 남은 일

- `lib/tv/tvShape.ts` 머리 주석의 배치 파일 `params.size` 이야기는 지운 행성 산책 때의 것이라 고친다.
