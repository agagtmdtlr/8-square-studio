# 실시간 간접광 (lib/gi)

<!-- 색인: 실시간 간접광 (GI) | `lib/gi/`, 복셀 장면 `VoxelScene`, 프로브 `VoxelGi`(컴퓨트), 읽기 `GI_LOOKUP_WGSL`의 `giLight` -->

움직이지 않는 장면에서 해와 하늘빛이 면에 부딪혀 튕긴 빛을 실시간으로 모은다. 첫 쓰임은 [content/sponza.md](../content/sponza.md) "하루의 해와 간접광" (2026-12-31 사용자 요청).

- **규칙:** [rules.md](../rules.md)의 "구조", "WebGPU"

## 파일

| 자리 | 하는 일 |
|---|---|
| `voxelScene.ts` | `VoxelScene`: 월드 삼각형을 작은 칸에 담는다 (칸마다 선형 색, 막힌 면 또는 비치는 천). `voxelColor` |
| `gi.wgsl.ts` | 프로브 한 걸음(컴퓨트)과 프로브 읽기 `giLight(자리, 법선, 격자)` |
| `voxelGi.ts` | `VoxelGi`: 버퍼와 컴퓨트 패스를 맡는 `RenderFeature` |

## 방식

- **모으기:** 고르게 놓은 프로브마다 광선을 쏘아 복셀을 한 칸씩 지난다. 닿은 면의 빛은 (해가 보이면 해 + 하늘빛 + 지난번 프로브의 빛) × 면 색이다. 지난번 값을 되먹이므로 여러 번 튕긴 빛까지 쌓인다. 단위는 공용 PBR의 빛과 같다.
- **담는 것:** 프로브마다 `vec4f` 여섯: r·g·b와 하늘 보임(각각 평균과 방향 기울기, 구면 조화 1차), 여섯 축으로 막힌 데까지의 거리.
- **새지 않게:** 읽을 때 둘레 여덟 프로브 가운데 벽 너머(축 거리로 안다)와 면 뒤쪽 것의 무게를 줄이고, 벽 속 프로브는 버린다.
- **천:** `voxelColor(색, true)`인 칸은 `through`의 확률로 광선이 물들며 지나간다. 0.25m 칸은 천 둘레의 틈도 막으므로, 이것이 없으면 커튼 뒤가 새까맣다. 천을 지나온 하늘빛은 '하늘 보임'이 아니라 튕긴 빛으로 세고, 천은 뒤에서 받은 빛으로도 빛난다.
- **쉬기:** 처음 여덟 프레임은 네 번씩 모아 자리 잡은 빛으로 연다. 빛이 그대로면 96번 모으고 멈춰 비용이 없고, `setLighting` 값이 달라지면 다시 모은다.

## 쓰는 법

1. `new VoxelGi(render.buffers, { spacing, rays })`를 `render.enable`한다.
2. `VoxelScene`에 삼각형을 담아 `setScene`, 프레임마다 `setLighting`.
3. 재질 막에 버퍼 자리 `probes`를 두고 `fn giProbe(i: u32) -> vec4f`와 `GI_LOOKUP_WGSL`을 넣어 `coatBounce`를 적는다 ([shading/wgsl.md](shading/wgsl.md) "콘텐츠 막"). `ready`가 거짓이면 세기를 0으로 둔다.

## 확인

`voxelScene.test.ts`, 실제 GPU 시험 `npm run test:gpu -- gi`(바닥 하나에서 튕긴 양이 식과 맞는지, 막힌 상자에 빛이 새지 않는지, 여러 번 튕기는지).

## 한계

- 움직이는 물체는 빛을 막거나 튕기지 않는다. 프로브 간격보다 작은 그늘은 나오지 않는다.
- 천 여러 겹을 지나는 광선도 한 번의 확률로 지나간다.
