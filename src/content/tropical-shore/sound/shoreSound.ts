import { brownNoise, pinkNoise } from './buffers';
import { TUNED } from '../tuning';

const tuned = TUNED.sound;

/**
 * 해변의 소리 (docs/content/tropicalShore.md "소리"). 받아 온 소리 없이 모두 Web Audio로 짓는다:
 * 파도(낮게 밀려와 부서지는 부풀림과 그 뒤로 퍼지는 거품 소리), 바람(느리게 오르내리는 낮은 휘파람), 나무와 잎이 스치는 소리.
 * 부풀고 잦아드는 것은 느린 발진기가 크기를 흔들어 만든다. `BaseAudioContext`를 받으므로 소리 확인은 `OfflineAudioContext`로 한다.
 */
export class ShoreSound {
  /** 켜고 끄기·멈춤 때 오르내리는 맨 끝 크기 */
  readonly output: GainNode;
  private readonly meter: AnalyserNode;
  private readonly samples: Float32Array<ArrayBuffer>;
  private readonly bus: GainNode;

  constructor(private readonly context: BaseAudioContext) {
    const c = context;
    const rate = c.sampleRate;
    const buffer = (data: Float32Array): AudioBuffer => {
      const b = c.createBuffer(1, data.length, rate);
      b.getChannelData(0).set(data);
      return b;
    };
    const pink = buffer(pinkNoise(rate * 7, 11));
    const brown = buffer(brownNoise(rate * 9, 23));

    this.bus = c.createGain();
    this.output = c.createGain();
    this.output.gain.value = 0;
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -22;
    squash.ratio.value = 4;
    this.meter = c.createAnalyser();
    this.meter.fftSize = 1024;
    this.samples = new Float32Array(this.meter.fftSize);
    this.bus.connect(squash).connect(this.output).connect(c.destination);
    this.output.connect(this.meter);

    // 파도: 두 줄기 물결이 다른 박자(약 9초, 약 13초)로 밀려와 부푼다. 낮은 울림에 거품이 뒤늦게 얹힌다
    this.swell(brown, 0.85, [this.filter('lowpass', 520, 0.5)], tuned.waves * 1.5, 1 / 9.3, 0, -0.3);
    this.swell(brown, 1.0, [this.filter('lowpass', 700, 0.4)], tuned.waves * 1.1, 1 / 13.1, 1.7, 0.35);
    this.swell(pink, 1.07, [this.filter('highpass', 1400, 0.5), this.filter('lowpass', 5200, 0.4)], tuned.waves * 0.55, 1 / 9.3, 1.2, -0.45);
    this.swell(pink, 0.93, [this.filter('highpass', 1800, 0.5), this.filter('lowpass', 6000, 0.4)], tuned.waves * 0.4, 1 / 13.1, 2.7, 0.5);

    // 바람: 낮은 숨결 하나와 멀리서 오르내리는 휘파람 하나. 불었다 잦았다 한다
    this.swell(brown, 1.2, [this.filter('bandpass', 260, 0.6)], tuned.wind * 1.2, 1 / 17, 0.5, 0, 0.55);
    const howl = this.filter('bandpass', 520, 4);
    this.swell(pink, 0.8, [howl], tuned.wind * 0.35, 1 / 23, 4, 0.2, 0.2);
    this.drift(howl.frequency, 520, 180, 1 / 29);

    // 나무와 잎: 바람이 불 때 야자잎이 스치는 바스락거림 (높고 거친 소리가 바람 박자로 오른다)
    this.swell(pink, 1.13, [this.filter('highpass', 2200, 0.5), this.filter('lowpass', 7000, 0.4)], tuned.leaves, 1 / 17, 1.4, -0.2, 0.15);
    this.swell(pink, 0.97, [this.filter('bandpass', 3400, 0.9)], tuned.leaves * 0.7, 1 / 11, 5.5, 0.3, 0.1);
  }

  /** 지금 들리는 크기 (0~1) */
  level(): number {
    this.meter.getFloatTimeDomainData(this.samples);
    let sum = 0;
    for (const v of this.samples) sum += v * v;
    const db = 10 * Math.log10(sum / this.samples.length + 1e-9);
    return Math.max(0, Math.min(1, (db + 52) / 40));
  }

  /** `seconds` 동안 전체 크기를 켜거나 끈다 */
  fade(on: boolean, seconds: number): void {
    const now = this.context.currentTime;
    const { gain } = this.output;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(on ? tuned.master : 0, now, seconds / 3);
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

  /**
   * 되풀이 파형 → 필터 → 느리게 부푸는 크기. 크기는 `floor`(늘 깔린 몫)에 `level`만큼 사인이 얹힌다.
   * `hertz`는 부풀림의 빠르기, `phase`는 늦게 시작하는 초라 줄기마다 어긋난다.
   */
  private swell(source: AudioBuffer, rate: number, filters: BiquadFilterNode[], level: number, hertz: number, phase: number, pan: number, floor = 0.12): void {
    const c = this.context;
    const node = c.createBufferSource();
    node.buffer = source;
    node.loop = true;
    node.playbackRate.value = rate;
    let last: AudioNode = node;
    for (const f of filters) last = last.connect(f);
    const gain = c.createGain();
    gain.gain.value = level * (floor + (1 - floor) * 0.72);
    // 두 발진기(기본과 두 배 빠르기)의 합이 크기를 [floor, 1] 사이로 흔든다 (0 아래로 내려가 소리가 뒤집히지 않게 바닥값을 깐다)
    for (const [k, mul] of [[1, 0.5], [2, 0.22]] as const) {
      const lfo = c.createOscillator();
      lfo.frequency.value = hertz * k;
      const depth = c.createGain();
      depth.gain.value = level * (1 - floor) * mul;
      lfo.connect(depth).connect(gain.gain);
      lfo.start(c.currentTime + (phase % (1 / (hertz * k))));
    }
    const pan2 = c.createStereoPanner();
    pan2.pan.value = pan;
    last.connect(gain).connect(pan2).connect(this.bus);
    node.start(0, (phase * 3.7) % source.duration);
  }

  /** 필터 진동수가 `base` 둘레로 `range`만큼 천천히 오간다 */
  private drift(param: AudioParam, base: number, range: number, hertz: number): void {
    const lfo = this.context.createOscillator();
    lfo.frequency.value = hertz;
    const depth = this.context.createGain();
    depth.gain.value = range;
    lfo.connect(depth).connect(param);
    param.value = base;
    lfo.start();
  }
}
