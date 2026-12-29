// gpu 길 재질(`graphics/gpu/`)이 읽는 재질 값 (three 없음)

/**
 * Brushed Titanium 값: 바탕색(선형), 거칠기, 결 세기(0 고르게 ~ 1 결 방향으로만 매끈), 빛 색, 환경 반사 세기,
 * 환경 반사를 결 방향으로 끄는 정도, 결 줄 수(몸 위아래 한 바퀴에 몇 줄)와 줄 밝기 흔들림
 */
export const TITANIUM = {
  baseColor: [0.62, 0.63, 0.66],
  roughness: 0.3,
  grain: 0.8,
  lightColor: [2.2, 2.2, 2.2],
  envIntensity: 1,
  envStretch: 0.65,
  lines: 260,
  lineContrast: 0.12,
} as const;
