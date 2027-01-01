# 네모난 바다 (`?content=square-sea`)

<!-- 색인: 네모난 바다 씬 | `content/square-sea/`, `?content=square-sea`, 출렁이는 3D 물, 유체 시뮬레이션, MLS-MPM, 수조, 굴절, 코스틱, 고무 오리, 강체와 물 -->

유리 수조에 담긴 물이 출렁인다. 입자 약 16만 개를 GPU에서 굴리고, 그 밀도를 시선으로 따라가며 굴절·반사·바닥 빛무늬를 그린다. 물에는 고무 오리가 떠 있다.

- **기준:** main `9bd5d084` 위 (2027-01-01 사용자 요청: "fluid simulation 새 씬", "출렁이는 3d 물")
- **전후 비교:** [고무 오리](squareSea/duckComparison.md)
- **규칙:** [rules.md](../rules.md)의 "컨셉", "구조"

## 놀이

- **물 위로 끌기:** 시선을 막대 삼아 물을 젓는다. 수조 밖을 끌면 돌려 본다.
- **화살표(또는 WASD):** 수조를 기울인다. 놓으면 돌아온다.
- **Space:** 수조를 옆으로 홱 민다. 누를 때마다 반대쪽으로 간다.
- **오른쪽 끌기, 바퀴:** 돌려 보기, 다가가기.
- **고무 오리:** 빈 바닥에 앉아 있다가 첫 물결에 떠오른다. 젓기·기울이기·밀기에 물과 함께 쓸려 다니고, 뒤집혀도 다시 선다.
- 가만히 두어도 아주 조금씩 기울며 출렁인다. 시작 화면 뒤에서도 움직이고, 일시 정지하면 멈춘다. 처음에는 왼쪽에 세운 물기둥이 무너지며 첫 물결을 만든다.

## 시뮬레이션

MLS-MPM(입자가 물을 나르고 격자가 힘을 푼다). 단위는 칸과 시간 단위(1초에 30)이고 한 걸음은 0.2다. 60FPS에서 프레임마다 두세 걸음을 돈다.

| 컴퓨트 패스 | 하는 일 |
|---|---|
| `water steps` | 걸음마다: 격자 비우기 → 질량·운동량 뿌리기 → 압력·끈끈함 뿌리기 → 힘·막대·벽 → 고무 오리와 주고받기 → 입자로 되읽기 |
| `water surface` | 입자를 두 배 고운 칸에 담고 세 축으로 번져 매끈한 밀도를 만든다 |
| `water light` | 해에서 쏜 빛줄기를 수면에서 꺾어 바닥에 떨어뜨리고 모인 빛을 센다 |

여러 입자가 한 칸에 더하므로 격자는 고정 소수점 원자 정수다.

## 고무 오리

2027-01-01 사용자 요청 ("고무 오리 인형을 띄울 수 있을까"). 메시도 정해진 움직임도 없다. 모양은 둥근 덩이 다섯을 매끈하게 이은 거리 함수(`duck.ts`)이고, 시뮬레이션·그리기·그림자가 같은 숫자를 쓴다. 날개·부리·눈은 그릴 때만 더한다.

- **물과 주고받기:** 오리 몸속에 든 격자점은 오리와 함께 움직여야 한다. 가벼운 오리에 힘을 다음 걸음에 더하면 튀므로, 부딪힌 뒤의 속도와 회전을 격자점과 한꺼번에 놓고 푼다 (6×6, `pushDuck` → `solveDuck` → `holdWater` → `floatDuck`). 부력은 따로 넣지 않는다.
- **벽:** 공 일곱 개(`DUCK_BUMPERS`)로 부딪힌다. 수조 위도 보이지 않는 벽으로 막는다.
- **물리가 아닌 것 셋:** 벽 곁에 붙어 있지 않게 가운데로 약하게 이끌고(벽에서 중력의 5분의 1, 없으면 앞 유리에 붙어 지낸다), 빠르게 날 때 공기가 붙잡고, 젓는 막대가 지나가면 오리도 조금 민다 (`solveDuck`, `floatDuck`).
- **틈 메우기:** 몸속에 입자가 없어 곁의 밀도가 낮게 세어진다. `blurZ`에서 몸 밖에 든 몫으로 나누지 않으면 물속의 오리가 공기 방울에 싸인 것처럼 보인다.
- **그리기:** 수면을 찾는 시선마다 오리도 찾는다. 꺾인 시선과 수면에 비친 시선도 같다. 바닥 그림자는 오리에 막힌 빛줄기를 버려 만든다.
- 상태는 GPU에만 있다. 시험은 `tools/gpu/squareSeaDuck.gpucheck.ts`가 버퍼를 읽어 떠 있는지, 바로 서는지 본다.

## 시뮬레이션 보기 (디버그 뷰)

버퍼에 든 값을 그대로 그린다 (2027-01-01 사용자 요청). `?content=square-sea&stage=<이름>`이나 기술 페이지의 "직접 둘러보기"로 연다. CPU로 읽어 오지 않고 셰이더가 버퍼를 바로 읽으며(`graphics/gpu/simView.ts`), 이 단계를 열 때만 내려받는다.

| 단계 | 보이는 것 |
|---|---|
| `sim-particles`, `sim-pressure`, `sim-spin` | 입자 전체: 빠르기, 압력, C의 회전 |
| `sim-mass`, `sim-velocity` | 격자 한 층: 질량과 그 층의 입자, 속도 화살표 |
| `sim-counts`, `sim-density` | 밀도 칸 한 층: 번지기 전, 번진 뒤와 수면의 줄 |

- 왼쪽 아래 판(`simPanel.ts`)에서 색의 뜻을 보고, 보는 층을 옮기고, 멈춘 채 한 걸음씩 넘긴다.
- 격자에는 마지막 걸음의 속도(운동량이 아니다)와 질량이 남아 있고, 입자는 그 뒤에 옮긴 자리라 많게는 한 칸 가까이 앞서 있다.
- 잰 값 (2027-01-01, 시작 3.6초): 격자 질량의 합 158,759.99, 물이 든 칸 41%, J 평균 1.09(바닥 세 칸 1.15).

## 그리기

화면 전체 판 하나(`seaMaterial.ts`)가 픽셀마다 시선을 수조 좌표로 옮겨 밀도 0.5인 수면을 찾는다. 만날 때마다 꺾고, 물속에서 얕게 만나면 모두 되비치며(최대 6번), 지난 물의 두께만큼 붉은빛을 삼킨다. 타일·유리·배경은 식이라 리소스가 없다.

## 고칠 곳

| 바꿀 것 | 자리 (`src/content/square-sea/`) |
|---|---|
| 수조 크기, 물의 양, 걸음 | `tank.ts` (`TANK_CELLS`, `START_COLUMN`, `REST_DENSITY`, `STEP_TIME`) |
| 기울기·밀기·젓기의 힘 | `tank.ts` (`Tank`) |
| 물빛, 배경, 저절로 기우는 정도, 끈끈함, 수면 매끈함 | `tuning.ts`·`tuning.json` |
| 시뮬레이션·수면·빛무늬 셰이더 | `graphics/gpu/waterSim.wgsl.ts` (버퍼와 차례는 `waterSim.ts`) |
| 물·타일·유리·배경 그리기 | `graphics/gpu/seaMaterial.ts` |
| 시뮬레이션 보기의 색·층·카메라 | `graphics/gpu/simView.ts`, `simView.wgsl.ts` |
| 오리의 모양·크기·처음 자리 | `duck.ts` (크기를 키우면 `DUCK_BOX`도) |
| 오리의 색·반들거림·무게 | `tuning.ts` (`duck`) |
| 오리와 물이 주고받는 힘 | `graphics/gpu/waterSim.wgsl.ts` (`DUCK_STEP_WGSL`) |
| 키와 마우스 | `index.ts`, `pointer.ts` |

## 함정

- **벽에서 한 칸 안쪽 격자점까지 벽으로 막는다.** 벽 밖 점만 막으면 벽 곁 입자의 압력이 어긋나 물이 스스로 끓는다 (기울이지 않아도 물보라가 그치지 않았다).
- 압력에 쓰는 밀도는 잰 값을 그대로 쓰지 않고, 속도의 퍼짐으로 이어 온 값에 10%씩 섞는다 (`RELAX`). 1로 두면 알갱이 무늬가 힘이 된다.
- `motion.stiffness`를 크게 하면 소리 빠르기가 한 걸음에 칸 하나를 넘어 터진다. 올리려면 `STEP_TIME`을 줄인다.
- `motion.rockSeconds`가 물이 혼자 오가는 주기(약 2.8초)에 가까우면 물결이 계속 커져 부서진다.
- 입자를 늘리면 걸음의 시간이 거의 그대로 늘어난다.

## 단계 보기와 미리 보기

- 기술 페이지(`?tech=square-sea`, [tech.md](tech.md))의 그림은 시뮬레이션 보기(`sim-*`)를 `--hold 3.6`, 나머지를 `--hold 10.5`(오리가 바로 서서 앞을 보는 때)로 찍는다. 버퍼를 바꾸면 `tech/gpu.json`도 다시 기록하고, 입자·격자·밀도 칸의 바이트 배치(`tech/index.ts`의 `layouts`)와 Workgroup 수를 고친다 (`square-sea.test.ts`가 견준다).
- 단계 `particles`는 `motion.smoothing`을 0.35로 낮춰 알갱이를 드러낸 것이다 (시뮬레이션은 그대로다).
- 메인 페이지 미리 보기(`preview/square-sea`): 완성 단계를 `--hold 1.6`(첫 물결이 말려 넘어가는 때)으로 찍고 (230, 50)에서 1140 × 760을 잘라 900 × 600으로 줄인다.

## 잰 값

RTX 2060 SUPER, 1920 × 1080 (2027-01-01, 입자 158,760개): 60FPS, GPU 6.5~8.7ms (`water steps` 4.6~5.9, 그리기 1.3~2.2, `water surface` 0.4~0.5, `water light` 0.2).

고무 오리를 넣은 뒤 같은 PC·크기에서 공개된 씬과 잇달아 쟀다 (2027-01-01): 둘 다 60FPS, `water steps`는 4.2~5.3 → 4.2~4.7ms로 차이가 보이지 않고, 그리기는 1.6~1.9ms다. 다른 프로그램이 GPU를 쓰는 동안은 둘 다 30FPS 아래로 떨어져 그 값은 뺐다.

## 참고한 자료

- Hu 외, [A Moving Least Squares Material Point Method…](https://yuanming.taichi.graphics/publication/2018-mlsmpm/) (SIGGRAPH 2018): 힘을 뿌리는 식
- Jiang 외, [The Affine Particle-In-Cell Method](https://disneyanimation.com/publications/the-affine-particle-in-cell-method/) (SIGGRAPH 2015): 입자와 격자 사이를 오가는 식
- nialltl, [notes and examples for the material point method](https://nialltl.neocities.org/articles/mpm_guide): 물의 압력·끈끈함을 MLS-MPM에 넣는 법
- matsuoka-601, [WebGPU Fluid Simulations](https://tympanus.net/codrops/2025/02/26/webgpu-fluid-simulations-high-performance-real-time-rendering/): WebGPU에서 고정 소수점 원자 더하기로 뿌리기
- Evan Wallace, [Rendering Realtime Caustics in WebGL](https://medium.com/@evanwallace/rendering-realtime-caustics-in-webgl-2a99a29a0b2c): 수면에서 꺾인 빛으로 바닥 무늬 만들기 (여기서는 메시 대신 빛줄기를 센다)
