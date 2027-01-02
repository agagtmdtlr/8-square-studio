/** 재질 칸: 꼭짓점 색의 w로 넘어가 `pond.solid`가 무늬를 고른다. `woodX`·`woodZ`는 나뭇결이 그 축으로 누운 나무, `wood`는 선 나무. 껍질은 소수에 줄기가 누운 각을 적는다 (`barkTilt`). `bark`는 x로, `barkZ`는 z로 눕는다 */
export const KIND = { wall: 0, stone: 2, soil: 3, wood: 4, bark: 5, lamp: 6, pebble: 7, woodX: 8, woodZ: 9, tile: 10, barkZ: 11 } as const;

/** 누운 각(라디안, 누운 쪽이 +)을 재질 칸에 더하는 소수 0.05~0.45로. 0.25가 곧게 선 것이고, 소수가 0이면 무늬를 셈하지 않는 잔가지다 */
export const barkTilt = (angle: number): number => 0.25 + 0.2 * Math.max(-1, Math.min(1, angle / 1.8));
