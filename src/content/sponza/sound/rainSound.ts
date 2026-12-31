import { brownNoise, hallImpulse, pinkNoise, rainPatter, type DropTone, type SwitchedSound } from '../../../lib/sound';
import { TUNED } from '../tuning';

const tuned = TUNED.sound;

/** 돌바닥에 듣는 방울 (짧은 톡. 하나가 튀지 않게 크기가 고르고 빽빽하다)과 처마에서 물웅덩이로 떨어지는 방울 (음이 올라가는 똑) */
const STONE_DROPS: DropTone = { low: 700, spread: 3200, decay: [0.002, 0.008], chirp: 3, loud: { low: 0.06, spread: 0.06, even: true } };
const EAVES_DROPS: DropTone = { low: 520, spread: 900, decay: [0.018, 0.045], chirp: 14 };

/** 이번 프레임에 귀가 받는 것 */
export interface RainSoundFrame {
  /** 지금 내리는 비 0~1 */
  readonly rain: number;
  /** 바닥이 젖은 정도 0~1 (그친 뒤에도 처마에서 물이 듣는다) */
  readonly wet: number;
  /** 귀 둘레가 하늘에 트인 정도 0~1 */
  readonly openness: number;
}

/** 겹마다의 크기와 빗소리가 깎이는 진동수 */
export interface RainMix {
  /** 쏴 하는 빗소리, 가까운 돌바닥의 방울, 폭우의 낮은 울림, 지붕을 두드리는 소리, 처마에서 듣는 물 */
  readonly wash: number;
  readonly patter: number;
  readonly body: number;
  readonly roof: number;
  readonly drips: number;
  /** 이 위(Hz)는 깎인다: 지붕 아래면 낮아져 먹먹하다 */
  readonly cutoff: number;
  /** 회랑의 울림 */
  readonly hall: number;
}

/** 비의 세기와 자리로 겹들을 섞는다. 이슬비는 낱낱의 방울, 폭우는 뭉친 물소리가 앞선다 */
export function rainMix({ rain, wet, openness }: RainSoundFrame): RainMix {
  const under = 1 - openness;
  const loud = rain <= 0 ? 0 : 0.12 + 0.88 * rain ** 1.3;
  const muffle = 1 - tuned.shelterQuiet * under;
  return {
    wash: loud * muffle,
    patter: (rain <= 0 ? 0 : 0.35 + 0.65 * rain) * (0.15 + 0.85 * openness),
    body: rain * rain * (1 - 0.6 * under),
    roof: rain * under,
    // 비가 내리는 동안에는 빗소리가 고르게 이어지도록 낱낱의 처마 물방울을 빼고, 그친 뒤에만 들린다
    drips: wet * (0.25 + 0.75 * under) * Math.max(0, 1 - rain / 0.15),
    cutoff: tuned.shelterCutoff * (9000 / tuned.shelterCutoff) ** openness,
    hall: 0.25 + 0.4 * under,
  };
}

/**
 * Sponza의 빗소리 (docs/content/sponza.md "날씨"). 받아 온 소리 없이 Web Audio로 짓는다.
 * `BaseAudioContext`를 받으므로 소리 확인은 `OfflineAudioContext`로 한다.
 */
export class RainSound implements SwitchedSound<RainSoundFrame> {
  /** 켜고 끄기·멈춤 때 오르내리는 맨 끝 크기 */
  readonly output: GainNode;
  private readonly dry: GainNode;
  private readonly hall: GainNode;
  private readonly tone: BiquadFilterNode;
  private readonly layers: Readonly<Record<'wash' | 'patter' | 'body' | 'roof' | 'drips', GainNode>>;

  constructor(private readonly context: BaseAudioContext) {
    const c = context;
    const rate = c.sampleRate;
    const buffer = (...channels: Float32Array[]): AudioBuffer => {
      const b = c.createBuffer(channels.length, channels[0].length, rate);
      channels.forEach((data, i) => b.getChannelData(i).set(data));
      return b;
    };
    this.output = c.createGain();
    this.output.gain.value = 0;
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -14;
    squash.ratio.value = 4;
    squash.connect(this.output).connect(c.destination);

    this.dry = c.createGain();
    this.hall = c.createGain();
    this.hall.gain.value = 0;
    const stone = c.createConvolver();
    stone.buffer = buffer(hallImpulse(rate, 1.8, 61), hallImpulse(rate, 1.8, 67));
    this.dry.connect(squash);
    this.dry.connect(stone).connect(this.hall).connect(squash);

    // 빗소리는 양쪽 귀에 서로 다른 잡음을 주어 둘레에서 들리게 한다
    this.tone = this.filter('lowpass', 9000, 0.3);
    this.tone.connect(this.dry);
    const pink = buffer(pinkNoise(rate * 6, 11), pinkNoise(rate * 6, 29));
    const brown = buffer(brownNoise(rate * 7, 23), brownNoise(rate * 7, 41));
    this.layers = {
      wash: this.loop(pink, 1.15, [this.filter('highpass', 420, 0.4)], this.tone),
      patter: this.loop(buffer(rainPatter(rate, 7, 1400, 37, STONE_DROPS), rainPatter(rate, 7, 1400, 43, STONE_DROPS)), 1, [], this.tone),
      body: this.loop(brown, 1, [this.filter('highpass', 110, 0.7), this.filter('bandpass', 220, 0.4)], this.dry),
      roof: this.loop(pink, 0.7, [this.filter('highpass', 160, 0.7), this.filter('bandpass', 420, 0.5)], this.dry),
      drips: this.loop(buffer(rainPatter(rate, 9, 2.2, 53, EAVES_DROPS), rainPatter(rate, 9, 2.2, 59, EAVES_DROPS)), 1, [], this.dry),
    };
  }

  fade(on: boolean, seconds: number): void {
    const now = this.context.currentTime;
    const { gain } = this.output;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(on ? tuned.master : 0, now, seconds / 3);
  }

  update(frame: RainSoundFrame, now = this.context.currentTime): void {
    const mix = rainMix(frame);
    const set = (param: AudioParam, value: number) => param.setTargetAtTime(value, now, 0.18);
    set(this.layers.wash.gain, tuned.wash * mix.wash);
    set(this.layers.patter.gain, tuned.patter * mix.patter);
    set(this.layers.body.gain, tuned.body * mix.body);
    set(this.layers.roof.gain, tuned.roof * mix.roof);
    set(this.layers.drips.gain, tuned.drips * mix.drips);
    set(this.tone.frequency, mix.cutoff);
    set(this.hall.gain, tuned.hall * mix.hall);
  }

  dispose(): void {
    this.output.disconnect();
  }

  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const f = this.context.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  /** 내내 도는 소리: 파형 → 필터들 → 크기(0에서 시작) → `to` */
  private loop(buffer: AudioBuffer, rate: number, filters: readonly BiquadFilterNode[], to: AudioNode): GainNode {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = rate;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    let last: AudioNode = source;
    for (const f of filters) last = last.connect(f);
    last.connect(gain).connect(to);
    source.start();
    return gain;
  }
}
