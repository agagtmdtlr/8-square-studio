import type { SoundEvent, SoundFrame } from '../objects/soundscape';
import { SOUNDSCAPE } from '../objects/soundscape';
import { TUNED } from '../tuning';
import { brownNoise, murmur, pinkNoise, rainPatter } from './buffers';

const tuned = TUNED.sound;

/** 값이 목표로 가는 빠르기 (초) */
const GLIDE = 0.12;

interface Voice {
  key: string;
  readonly gain: GainNode;
  readonly pan: StereoPannerNode;
}

/**
 * 초원의 소리 (docs/content/meadow.md "소리"). 받아 온 소리 없이 모두 Web Audio로 짓는다: 바람, 비, 풀, 낮은 울림, 텔레비전의 웅얼거림, 천둥, 거인과 내 발소리,
 * 캠코더 모터. 마지막에 캠코더 마이크처럼 위아래를 자르고 큰 소리를 누른다.
 * 정적에는 바람과 비가 끊기고 낮은 울림과 텔레비전들의 같은 소리만 남는다.
 * `BaseAudioContext`를 받으므로 소리 확인은 `OfflineAudioContext`로 한다.
 */
export class MeadowSound {
  /** 켜고 끄기·멈춤 때 오르내리는 맨 끝 크기 */
  readonly output: GainNode;
  private readonly meter: AnalyserNode;
  private readonly samples: Float32Array<ArrayBuffer>;
  private readonly bus: GainNode;
  /** 정적에 물러나는 전체 크기. 누르는 곳(compressor)이 조용한 소리를 다시 키우므로 그 뒤에 둔다 */
  private readonly room: GainNode;
  private readonly noise: { pink: AudioBuffer; brown: AudioBuffer };
  private readonly wind: { low: GainNode; howl: GainNode; howlTone: BiquadFilterNode; grass: GainNode };
  private readonly rain: { wash: GainNode; patter: GainNode };
  private readonly drone: { body: GainNode; cluster: GainNode };
  private readonly motor: GainNode;
  private readonly voices: Voice[];

  constructor(private readonly context: BaseAudioContext) {
    const c = context;
    const rate = c.sampleRate;
    const buffer = (data: Float32Array): AudioBuffer => {
      const b = c.createBuffer(1, data.length, rate);
      b.getChannelData(0).set(data);
      return b;
    };
    this.noise = { pink: buffer(pinkNoise(rate * 7, 11)), brown: buffer(brownNoise(rate * 9, 23)) };

    // 캠코더 마이크: 낮은 쪽과 높은 쪽이 잘리고, 큰 소리에 눌린다
    this.bus = c.createGain();
    const low = this.filter('highpass', 48, 0.5);
    const high = this.filter('lowpass', 5200, 0.4);
    const body = this.filter('peaking', 900, 0.7);
    body.gain.value = 2.5;
    const squash = c.createDynamicsCompressor();
    squash.threshold.value = -20;
    squash.ratio.value = 5;
    squash.attack.value = 0.006;
    squash.release.value = 0.45;
    this.room = c.createGain();
    this.output = c.createGain();
    this.output.gain.value = 0;
    this.meter = c.createAnalyser();
    this.meter.fftSize = 1024;
    this.samples = new Float32Array(this.meter.fftSize);
    this.bus.connect(low).connect(body).connect(high).connect(squash).connect(this.room).connect(this.output).connect(c.destination);
    this.room.connect(this.meter);

    const windLow = this.loop(this.noise.brown, 1, [this.filter('bandpass', 210, 0.5)]);
    const howlTone = this.filter('bandpass', 480, 5);
    const howl = this.loop(this.noise.pink, 0.8, [howlTone]);
    const grass = this.loop(this.noise.pink, 1.13, [this.filter('highpass', 900, 0.4), this.filter('lowpass', 3000, 0.4)]);
    this.wind = { low: windLow, howl, howlTone, grass };

    this.rain = {
      wash: this.loop(this.noise.pink, 0.9, [this.filter('highpass', 320, 0.4), this.filter('lowpass', 1700, 0.3)], 0.35),
      patter: this.loop(buffer(rainPatter(rate, 6, 120, 37)), 1, [this.filter('lowpass', 2400, 0.4)], -0.25),
    };

    this.drone = { body: this.tones([[38, 1], [38.31, 0.9], [57.2, 0.5], [76.4, 0.22]], 180), cluster: this.tones([[233.1, 0.5], [246.4, 0.45], [349.8, 0.2], [466.7, 0.12]], 700) };
    this.motor = this.tones([[118, 0.5], [236, 0.3], [1180, 0.06]], 2400);

    const speech = [buffer(murmur(rate, 9, 5)), buffer(murmur(rate, 11, 71)), buffer(murmur(rate, 13, 409))];
    this.voices = Array.from({ length: SOUNDSCAPE.voices }, (_, i) => {
      const pan = c.createStereoPanner();
      const gain = this.loop(speech[i % speech.length], 0.86 + i * 0.05, [this.filter('highpass', 380, 0.6), this.filter('lowpass', 2100, 0.6)], 0, pan);
      return { key: '', gain, pan };
    });
  }

  /** 지금 들리는 크기 (0~1, HUD의 마이크 눈금) */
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

  update(frame: SoundFrame, now = this.context.currentTime): void {
    const { wind, gust, hush } = frame;
    const awake = 1 - hush;
    const set = (param: AudioParam, value: number, glide = GLIDE) => param.setTargetAtTime(value, now, glide);
    set(this.wind.low.gain, tuned.wind * (0.1 + 0.55 * wind + 0.45 * gust) * awake);
    set(this.wind.howl.gain, tuned.wind * 0.5 * (wind * wind * 0.35 + gust * 0.65) * awake, 0.35);
    set(this.wind.howlTone.frequency, 330 + 300 * wind + 170 * gust, 0.5);
    set(this.wind.grass.gain, tuned.grass * (0.05 + 0.2 * wind + 0.75 * gust) * awake);
    set(this.rain.wash.gain, tuned.rain * 0.55 * awake);
    set(this.rain.patter.gain, tuned.rain * awake);
    set(this.drone.body.gain, tuned.drone * (0.55 + 0.5 * hush), 0.8);
    set(this.drone.cluster.gain, tuned.drone * 0.3 * hush * (0.8 + 0.2 * Math.sin(frame.time * 1.1)), 0.7);
    set(this.motor.gain, tuned.motor * (1 + hush * 1.5));
    set(this.room.gain, 1 - 0.55 * hush, hush > 0 ? 0.4 : 0.05);
    this.placeVoices(frame, set);
    for (const event of frame.events) this.play(event, now);
  }

  dispose(): void {
    this.output.disconnect();
  }

  private placeVoices(frame: SoundFrame, set: (param: AudioParam, value: number, glide?: number) => void): void {
    // 이미 맡은 텔레비전은 그 목소리를 지키고, 빈 목소리에만 새 텔레비전을 준다
    const wanted = new Map(frame.voices.map((v) => [v.key, v]));
    const free = this.voices.filter((v) => !wanted.has(v.key));
    const held = new Set(this.voices.map((v) => v.key));
    for (const voice of frame.voices) if (!held.has(voice.key)) free.pop()!.key = voice.key;
    for (const v of this.voices) {
      const at = wanted.get(v.key);
      set(v.gain.gain, at ? tuned.tv * at.gain * (1 + frame.hush * 0.2) : 0, 0.3);
      if (at) set(v.pan.pan, at.pan, 0.1);
    }
  }

  private play(event: SoundEvent, now: number): void {
    if (event.kind === 'thunder') this.thunder(event, now + event.delay);
    else if (event.kind === 'giantStep') this.giantStep(event, now + event.delay);
    else this.footstep(event, now);
  }

  private thunder({ gain, pan, close }: Extract<SoundEvent, { kind: 'thunder' }>, at: number): void {
    const out = this.burst(pan);
    const tone = this.filter('lowpass', 100, 0.3);
    tone.frequency.setValueAtTime(260 + 1500 * close, at);
    tone.frequency.exponentialRampToValueAtTime(85, at + 3.2);
    const env = this.context.createGain();
    env.gain.setValueAtTime(0, at);
    // 가까우면 찢어지듯 시작하고, 멀면 천천히 부푼다. 그 뒤 몇 번 되울린다
    const peak = tuned.thunder * gain * 2.6;
    env.gain.linearRampToValueAtTime(peak, at + 0.02 + 0.5 * (1 - close));
    for (const [t, k] of [[0.9, 0.42], [1.35, 0.72], [2.1, 0.3], [2.7, 0.46], [4.2, 0.14], [6.5, 0]] as const) env.gain.linearRampToValueAtTime(peak * k, at + t + 0.3 * (1 - close));
    this.shot(this.noise.brown, at, 7, 0.75 + 0.35 * close).connect(tone).connect(env).connect(out);
  }

  private giantStep({ gain, pan, depth }: Extract<SoundEvent, { kind: 'giantStep' }>, at: number): void {
    const out = this.burst(pan);
    const level = tuned.giant * gain;
    const osc = this.context.createOscillator();
    osc.frequency.setValueAtTime(74 - 22 * depth, at);
    osc.frequency.exponentialRampToValueAtTime(29, at + 0.5);
    const thump = this.context.createGain();
    thump.gain.setValueAtTime(0, at);
    thump.gain.linearRampToValueAtTime(level * 1.5, at + 0.025);
    thump.gain.exponentialRampToValueAtTime(1e-4, at + 1.3);
    osc.connect(thump).connect(out);
    osc.start(at);
    osc.stop(at + 1.4);
    // 흙이 눌리며 뒤따르는 울림
    const earth = this.context.createGain();
    earth.gain.setValueAtTime(0, at);
    earth.gain.linearRampToValueAtTime(level * 1.3, at + 0.05);
    earth.gain.exponentialRampToValueAtTime(1e-4, at + 1.9);
    this.shot(this.noise.brown, at, 2, 0.8).connect(this.filter('lowpass', 170, 0.4)).connect(earth).connect(out);
  }

  private footstep({ gain, side }: Extract<SoundEvent, { kind: 'footstep' }>, at: number): void {
    const out = this.burst(side * 0.14);
    // 젖은 풀을 헤치고 딛는 두 겹: 스침, 디딤
    for (const [offset, frequency, length, k] of [[0, 1500, 0.2, 0.5], [0.07, 420, 0.13, 0.9]] as const) {
      const env = this.context.createGain();
      const t = at + offset;
      env.gain.setValueAtTime(0, t);
      env.gain.linearRampToValueAtTime(tuned.steps * gain * k, t + length * 0.3);
      env.gain.exponentialRampToValueAtTime(1e-4, t + length);
      this.shot(this.noise.pink, t, length + 0.05, 0.9 + 0.1 * side).connect(this.filter('bandpass', frequency, 0.8)).connect(env).connect(out);
    }
  }

  private filter(type: BiquadFilterType, frequency: number, q: number): BiquadFilterNode {
    const f = this.context.createBiquadFilter();
    f.type = type;
    f.frequency.value = frequency;
    f.Q.value = q;
    return f;
  }

  private burst(pan: number): StereoPannerNode {
    const p = this.context.createStereoPanner();
    p.pan.value = Math.max(-1, Math.min(1, pan));
    p.connect(this.bus);
    return p;
  }

  /** 되풀이 파형의 아무 데서나 한 번 튼다 */
  private shot(buffer: AudioBuffer, at: number, seconds: number, rate: number): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = rate;
    source.start(at, (at * 3.77) % buffer.duration);
    source.stop(at + seconds);
    return source;
  }

  /** 내내 도는 소리: 파형 → 필터들 → 크기(0에서 시작) → 좌우 */
  private loop(buffer: AudioBuffer, rate: number, filters: BiquadFilterNode[], pan = 0, panner = this.context.createStereoPanner()): GainNode {
    const source = this.context.createBufferSource();
    source.buffer = buffer;
    source.loop = true;
    source.playbackRate.value = rate;
    const gain = this.context.createGain();
    gain.gain.value = 0;
    panner.pan.value = pan;
    let last: AudioNode = source;
    for (const f of filters) last = last.connect(f);
    last.connect(gain).connect(panner).connect(this.bus);
    source.start();
    return gain;
  }

  /** 내내 우는 음들 [진동수, 크기] */
  private tones(notes: readonly (readonly [number, number])[], cutoff: number): GainNode {
    const gain = this.context.createGain();
    gain.gain.value = 0;
    const tone = this.filter('lowpass', cutoff, 0.3);
    for (const [frequency, level] of notes) {
      const osc = this.context.createOscillator();
      osc.type = 'triangle';
      osc.frequency.value = frequency;
      const g = this.context.createGain();
      g.gain.value = level;
      osc.connect(g).connect(tone);
      osc.start();
    }
    tone.connect(gain).connect(this.bus);
    return gain;
  }
}
