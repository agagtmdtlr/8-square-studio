import type { Vec3 } from '../../lib/math/math';

/** 행성과 달을 위에서 매단 실 (docs/content/planet/hanging.md). 곧은 선 하나다. GPU와 DOM에 의존하지 않는다 */

/** 실이 화면 밖으로 나가는 높이 (행성 가운데에서) */
export const CORD_TOP = 13;

/** 배가 실을 뚫고 지나가지 않게 비켜 가는 각 (라디안, 북극에서) */
const CORD_REACH = 0.05;

/** 표면 방향이 행성을 매단 실에 너무 가까운지 */
export const underCord = (direction: Vec3): boolean => direction[1] > Math.cos(CORD_REACH);
