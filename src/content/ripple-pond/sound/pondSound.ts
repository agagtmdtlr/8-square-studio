import { hallImpulse, pinkNoise, rainPatter, type DropTone, type SwitchedSound } from '../../../lib/sound';
import { CAMERA_BOX } from '../objects/layout';
import { TUNED } from '../tuning';

const tuned = TUNED.sound;

/**
 * 방울의 음은 거의 올라가지 않게 둔다 (`chirp`). `rainPatter`의 음은 잦아드는 시간의 여섯 배까지 이어지며 1 + 2 × chirp × t배로 올라,
 * 길고 크게 올리면 레이저 총처럼 들린다 (2027-01-01 사용자 의견).
 */
/** 물 표면을 두드리는 잔 방울: 아주 짧아 음이 아니라 결로 들린다 */
const WATER_PATTER: DropTone = { low: 900, spread: 2400, decay: [0.0015, 0.004], chirp: 0, loud: { low: 0.05, spread: 0.05, even: true } };
/** 물에 떨어지는 방울의 낮고 둥근 "톡": 짧고 고르며 촘촘해서 하나가 튀지 않는다 */
const WATER_PLOP: DropTone = { low: 260, spread: 620, decay: [0.005, 0.013], chirp: 0.8, loud: { low: 0.07, spread: 0.06, even: true } };
/** 1초에 떨어지는 낮은 방울의 수 (한 귀마다) */
const PLOPS = 38;

export interface PondSoundFrame {
  /** 눈높이 (월드 y). 물에 가까울수록 방울이 또렷하다 */
  readonly height: number;
  /** 빗줄기 수를 기본값으로 나눈 비 */
  readonly rain: number;
}

/** 겹마다의 크기 */
export function pondMix({ height, rain }: PondSoundFrame): { wash: number; patter: number; plops: number } {
  const { min, max } = CAMERA_BOX;
  const near = 1 - Math.min(1, Math.max(0, (height - min[1]) / (max[1] - min[1])));
  const loud = Math.min(1.5, Math.sqrt(Math.max(0, rain)));
  return { wash: loud * (1 - 0.25 * near), patter: loud * (0.75 + 0.25 * near), plops: loud * (0.6 + 0.4 * near) };
}

/**
 * 못에 비 듣는 소리 (docs/content/ripplePond.md "소리"). 받아 온 소리 없이 Web Audio로 짓는다.
 * 낱낱의 방울은 화면의 물결과 짝이 아니다 (닿은 자리는 GPU에만 있다). 빽빽해서 어긋남이 들리지 않는다.
 */
export class PondSound implements SwitchedSound<PondSoundFrame> {
  readonly output: GainNode;
  private readonly layers: Readonly<Record<'wash' | 'patter' | 'plops', GainNode>>;

  constructor(private readonly context: BaseAudioContext) {
    const c = context;
    const rate = c.sampleRate;
    const buffer = (left: Float32Array, right: Float32Array): AudioBuffer => {
      const b = c.createBuffer(2, left.length, rate);
      b.getChannelData(0).set(left);
      b.getChannelData(1).set(right);
      return b;
    };
    this.output = c.createGain();
    this.output.gain.value = 0;
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -16;
    squash.ratio.value = 3;
    squash.connect(this.output).connect(c.destination);
    const dry = c.createGain();
    dry.connect(squash);
    // 담에 둘러싸인 짧은 울림
    const walls = c.createConvolver();
    walls.buffer = buffer(hallImpulse(rate, 0.9, 71), hallImpulse(rate, 0.9, 73));
    const hall = c.createGain();
    hall.gain.value = tuned.hall;
    dry.connect(walls).connect(hall).connect(squash);

    const filter = (type: BiquadFilterType, frequency: number): BiquadFilterNode => {
      const node = c.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = 0.4;
      return node;
    };
    const loop = (source: AudioBuffer, filters: BiquadFilterNode[]): GainNode => {
      const node = c.createBufferSource();
      node.buffer = source;
      node.loop = true;
      const gain = c.createGain();
      gain.gain.value = 0;
      let last: AudioNode = node;
      for (const next of filters) last = last.connect(next);
      last.connect(gain).connect(dry);
      node.start();
      return gain;
    };
    this.layers = {
      wash: loop(buffer(pinkNoise(rate * 6, 13), pinkNoise(rate * 6, 31)), [filter('highpass', 350), filter('lowpass', 4200)]),
      patter: loop(buffer(rainPatter(rate, 7, 900, 37, WATER_PATTER), rainPatter(rate, 7, 900, 47, WATER_PATTER)), [filter('lowpass', 4500)]),
      plops: loop(buffer(rainPatter(rate, 11, PLOPS, 53, WATER_PLOP), rainPatter(rate, 11, PLOPS, 59, WATER_PLOP)), [filter('lowpass', 1800)]),
    };
  }

  fade(on: boolean, seconds: number): void {
    const now = this.context.currentTime;
    const { gain } = this.output;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(on ? tuned.master : 0, now, seconds / 3);
  }

  update(frame: PondSoundFrame, now = this.context.currentTime): void {
    const mix = pondMix(frame);
    for (const name of ['wash', 'patter', 'plops'] as const) this.layers[name].gain.setTargetAtTime(tuned[name] * mix[name], now, 0.2);
  }

  dispose(): void {
    this.output.disconnect();
  }
}
