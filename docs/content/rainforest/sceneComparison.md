# 우림 물가 전후 비교 (칠한 숲 벽 → 한 그루씩 지은 숲)

<!-- 색인: 우림 물가 전후 비교 | 전후 비교 기록, 일곱 층 숲, 물 밑 비침, 배경 가장자리 -->

2026-12-31에 우림을 다시 짓고 배경 가장자리를 없앤 앞뒤를 견준 기록이다 (2026-12-31 사용자 요청). 지금의 구조는 [../rainforest.md](../rainforest.md)에 있다. 형식은 [docs/README.md](../../README.md) "전후 비교 기록"을 따른다.

- **전:** `3bc9cd00`. **후:** [PR 402](https://github.com/agagtmdtlr/8-square-studio/pull/402)(`d76db5a1`), 배경 가장자리는 [PR 412](https://github.com/agagtmdtlr/8-square-studio/pull/412)(`9d7dc4c7`).

## 무엇이 달라졌나

| | 전 | 후 |
|---|---|---|
| 숲 | 평평한 초록 벽 앞에 매끈한 줄기와 같은 모양의 야자가 늘어섰다 | 키가 다른 일곱 층. 잎 모양 여섯 가지와 색 여섯 가지, 갈라진 껍질과 야자 마디, 층 사이 그늘 |
| 물에 비친 숲 | 흐릿한 색 덩이에 굵은 가로 물결 | 숲을 뒤집어 한 번 더 그려 줄기와 잎까지 비친다 |
| 사람 | 네모난 검은 덩이 | 풀밭 끝에 앉은 작은 사람 |
| 보기 | 자유롭게 날아다닌다 | 정해진 구도에서 조금 움직이고 돌아보며, 휠로 다가간다 |
| 하늘 ([PR 412](https://github.com/agagtmdtlr/8-square-studio/pull/412)) | 크기가 정해진 판이라 돌리면 가장자리가 보인다 | 카메라를 따라다니는 둥근 지붕이라 끝이 없다 |
| 숲의 오른쪽 끝 ([PR 412](https://github.com/agagtmdtlr/8-square-studio/pull/412)) | 넓은 화면에서 끊긴 끝이 보인다 | 72m 더 이어 심고, 21:9보다 납작한 화면은 세로 시야를 줄인다 |

## 그림

![우림 전후: 처음 구도](https://pub-07564ce795cf473887f32e5777e9ccee.r2.dev/6f5809568855191ea7f0891972f0e2c88c03136c14a9514c7b8fe5e9f0a4c204.jpg)

카메라를 돌렸을 때. "전"은 [PR 402](https://github.com/agagtmdtlr/8-square-studio/pull/402) 뒤, [PR 412](https://github.com/agagtmdtlr/8-square-studio/pull/412) 앞의 모습이다.

![우림 전후: 카메라를 돌렸을 때의 배경 가장자리](https://pub-07564ce795cf473887f32e5777e9ccee.r2.dev/ba1f1bb246a033b65e4672d9623715ff533956b5bfc2fa749f24b37beb064b1b.jpg)

## 잰 값

| | 전 | 후 |
|---|---|---|
| GPU 한 프레임 (1024 × 768, RTX 2060 SUPER) | 재지 않음 | 약 1~3ms ([PR 402](https://github.com/agagtmdtlr/8-square-studio/pull/402)) |
| 초당 프레임 | 재지 않음 | 재지 않음 |

[PR 412](https://github.com/agagtmdtlr/8-square-studio/pull/412)에서 숲을 더 심은 뒤의 GPU 시간은 재지 않았다.

## 다시 찍기

전은 커밋 `3bc9cd00`(처음 구도)과 `47313f78`(돌렸을 때)에서, 후는 지금 코드에서 찍는다. 처음 구도의 후는 `47313f78`에서 찍었고, 이 구도는 [PR 412](https://github.com/agagtmdtlr/8-square-studio/pull/412)에서 바뀌지 않았다.

```
npm run shot -- rainforest --play --size 1280x800 --time 7
npm run shot -- rainforest --play --size 1280x800 --time 7 --camera -4,1.5,10 --look -8.1,4.9,1.5
npm run shot -- rainforest --play --size 2560x720 --time 7 --camera 5,1.5,10 --look 6.5,3.5,0.2
```

사진 도구가 "아무것도 그리지 않습니다"로 멈추면 다시 친다. `3bc9cd00`은 되풀이해도 멈춰 [열대 해변](../tropicalShore/sceneComparison.md) "다시 찍기"처럼 한도를 늘려 찍었다.
