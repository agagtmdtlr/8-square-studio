# 초원 전후 비교 (너울 땅 → 말려 올라간 땅, 정적, 걷는 거인)

<!-- 색인: 초원 전후 비교 | 전후 비교 기록, 말려 올라간 땅, 정적, 테이프 화면, 거인 걸음 -->

2026-12-31에 초원을 다듬은 앞뒤를 견준 기록이다 (2026-12-31 사용자 요청). 지금의 구조는 [../meadow.md](../meadow.md)에 있다. 형식은 [docs/README.md](../../README.md) "전후 비교 기록"을 따른다.

- **전:** `854d6bf9`. **후:** [PR 409](https://github.com/agagtmdtlr/8-square-studio/pull/409)(`4610269b`), 거인 걸음은 [PR 413](https://github.com/agagtmdtlr/8-square-studio/pull/413)(`df6e5fdc`).

## 무엇이 달라졌나

| | 전 | 후 |
|---|---|---|
| 땅 | 바다처럼 너울지며 움직이고, 풀 너머는 회색 안개뿐이다 | 움직이지 않는다. 먼 땅이 물마루처럼 말려 올라가 머리 위까지 이어지고 길과 전봇대가 그 위를 지난다 |
| 거인 | 안개 속 옅은 그림자. 캡슐을 이은 몸 | 키 290~450으로 하늘에 닿고 어깨 위는 공기 속에 사라진다. 뼈와 근육이 있는 한 덩어리 몸 |
| 거인의 걸음 | 발이 땅 위를 미끄러진다 | 디딘 발이 한 자리에 고정된다. 다리는 IK로 풀고 골반과 어깨가 함께 움직인다 |
| 정적 | 없다 | 첫 48초 뒤, 그 뒤 96초마다 13초 동안 바람·비·거인이 멈추고 텔레비전이 모두 이쪽을 본다 |
| 화면 글자 | 영상 위에 또렷이 떠 있는 흰 HUD (4K·HD·RAW, 노출 눈금) | 점 글꼴 HUD가 테이프 열화를 영상과 함께 겪는다. 4K·HD·RAW와 눈금은 뺐다 |
| 소리 | 없다 | 바람, 비, 천둥, 발소리, 텔레비전 소리. M으로 켜고 끈다 |

## 그림

![초원 전후: 처음 자리, 왼쪽 위를 본 자리, 정적의 순간](https://pub-07564ce795cf473887f32e5777e9ccee.r2.dev/1309bafb8273a191db671a86a0c90e19f9a6164b57b1ecefef991d943f07dfc9.jpg)

거인의 걸음 (움직이는 그림). 왼쪽이 [PR 413](https://github.com/agagtmdtlr/8-square-studio/pull/413) 전, 오른쪽이 후다. 발이 보이게 카메라를 따로 두었다.

![거인의 걸음 전후](https://pub-07564ce795cf473887f32e5777e9ccee.r2.dev/b2d6d5440a7eb2ca34648ba2a5efc5b58e34bafc983f9f979dac878f7e540e30.webp)

## 잰 값

- **프레임 시간:** [PR 409](https://github.com/agagtmdtlr/8-square-studio/pull/409)에서 1920 × 1080으로 앞뒤를 번갈아 쟀고 차이가 오차 안이었다. [PR 413](https://github.com/agagtmdtlr/8-square-studio/pull/413) 뒤의 값은 따로 적어 두지 않았다.
- **거인끼리의 거리:** [PR 413](https://github.com/agagtmdtlr/8-square-studio/pull/413)의 10분 시험에서 가장 가까울 때 46이었다.
- 발이 미끄러진 거리는 재지 않았다. 소리는 크기와 높낮이만 쟀고 귀로 들어 보지 않았다.

## 다시 찍기

전은 커밋 `854d6bf9`에서, 후는 지금 코드에서 같은 명령으로 찍는다.

```
npm run shot -- meadow --play --size 1280x800 --time 7
npm run shot -- meadow --play --size 1280x800 --time 9 --look -10,12,-7
npm run shot -- meadow --play --size 1280x800 --time 56 --look -3,10,-10
```
