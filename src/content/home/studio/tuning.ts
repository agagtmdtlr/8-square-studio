import { defineTuning } from '../../../lib/tuning';
import saved from './tuning.json';

const color = (value: readonly [number, number, number], label: string) => ({ type: 'color', default: [...value] as [number, number, number], space: 'linear', label }) as const;
const amount = (value: number, max: number, label: string) => ({ type: 'number', default: value, min: 0, max, step: 0.01, label }) as const;

/** 밝기마다 같은 이름의 값 */
const tonePage = (label: string, base: readonly [number, number, number], glow: readonly [number, number, number], strength: number, bloom: number) =>
  ({
    label,
    files: ['./blockMaterial.ts', './fieldGpuScene.ts'],
    params: { base: color(base, '블록 색'), glow: color(glow, '틈 빛 색'), strength: amount(strength, 3, '틈 빛 세기'), reach: { type: 'number', default: 0.28, min: 0.05, max: 1.5, step: 0.01, label: '틈 빛이 벽을 타고 오르는 높이' }, bloom: amount(bloom, 2, '빛 번짐') },
  }) as const;

/** 8 Square Studio 홈의 튜닝 값 (docs/content/home/studio.md). GPU와 DOM에 의존하지 않는다 */
export const STUDIO_TUNING = defineTuning(
  'studio',
  'src/content/home/studio/tuning.json',
  {
    motion: {
      label: '물결',
      files: ['./field.ts'],
      params: { speed: amount(1, 3, '빠르기'), height: amount(1.35, 3, '높이'), drift: amount(1, 5, '밭이 흐르는 빠르기') },
    },
    dark: tonePage('어두운 점토', [0.075, 0.072, 0.08], [1, 0.42, 0.12], 1, 0.4),
    light: tonePage('밝은 점토', [0.72, 0.67, 0.58], [1, 0.5, 0.14], 0.5, 0.25),
  },
  saved,
  {
    look: [
      { ref: 'light.glow', group: '색', label: '틈 빛 색' },
      { ref: 'light.base', group: '색', label: '블록 색' },
      { ref: 'light.strength', group: '빛', label: '틈 빛 세기' },
      { ref: 'light.bloom', group: '후처리', label: '빛 번짐' },
    ],
  },
);

export const TUNED = STUDIO_TUNING.values;
