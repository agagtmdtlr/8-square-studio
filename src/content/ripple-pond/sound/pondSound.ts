import { assetUrl } from '../../../lib/assets/assetUrl';
import { seamless, type SwitchedSound } from '../../../lib/sound';
import { CAMERA_BOX } from '../objects/layout';
import { TUNED } from '../tuning';

const tuned = TUNED.sound;

/** 녹음에서 쓰는 구간(초). 끝쪽 36초 언저리의 딱 소리를 뺀다 */
const TAKE = { from: 1, to: 34 } as const;
/** 끝과 처음을 겹쳐 잇는 길이(초) */
const OVERLAP = 3;

export interface PondSoundFrame {
  /** 눈높이 (월드 y). 물에 가까울수록 크고 또렷하다 */
  readonly height: number;
  /** 빗줄기 수를 기본값으로 나눈 비 */
  readonly rain: number;
}

/** 크기와, 이 위(Hz)를 깎는 진동수 */
export function pondMix({ height, rain }: PondSoundFrame): { level: number; cutoff: number } {
  const { min, max } = CAMERA_BOX;
  const near = 1 - Math.min(1, Math.max(0, (height - min[1]) / (max[1] - min[1])));
  return { level: Math.min(1.4, Math.sqrt(Math.max(0, rain))) * (0.75 + 0.25 * near), cutoff: 5500 * 2 ** near };
}

/** 녹음의 한 귀 몫에서 쓰는 구간만 잘라 이음매 없이 되풀이되는 파형으로 만든다 */
export function rainLoop(channel: Float32Array, rate: number): Float32Array {
  const raw = channel.slice(Math.floor(TAKE.from * rate), Math.floor(TAKE.to * rate));
  return seamless(raw, raw.length - Math.floor(OVERLAP * rate));
}

/**
 * 못에 비 듣는 소리 (docs/content/ripplePond.md "소리"). 실제로 못에서 녹음한 소리(리소스 `sound/rain-on-pond`, CC0)를 되풀이한다.
 * 낱낱의 방울은 화면의 물결과 짝이 아니다 (닿은 자리는 GPU에만 있다). 고르고 빽빽해서 어긋남이 들리지 않는다.
 */
export class PondSound implements SwitchedSound<PondSoundFrame> {
  readonly output: GainNode;
  /** 녹음을 받아 틀기 시작하면 끝난다. 못 받으면 조용한 채로 둔다 */
  readonly ready: Promise<void>;
  private readonly level: GainNode;
  private readonly tone: BiquadFilterNode;
  private closed = false;

  constructor(private readonly context: BaseAudioContext) {
    const c = context;
    this.output = c.createGain();
    this.output.gain.value = 0;
    this.level = c.createGain();
    this.level.gain.value = 0;
    // 바람과 마이크의 낮은 웅웅거림을 덜어 낸다
    const rumble = c.createBiquadFilter();
    rumble.type = 'highpass';
    rumble.frequency.value = 140;
    this.tone = c.createBiquadFilter();
    this.tone.type = 'lowpass';
    this.tone.frequency.value = 8000;
    this.tone.Q.value = 0.3;
    rumble.connect(this.tone).connect(this.level).connect(this.output).connect(c.destination);
    this.ready = this.play(rumble).catch((error: unknown) => console.warn('ripple-pond: 빗소리를 받지 못했습니다', error));
  }

  fade(on: boolean, seconds: number): void {
    const now = this.context.currentTime;
    const { gain } = this.output;
    gain.cancelScheduledValues(now);
    gain.setTargetAtTime(on ? tuned.master : 0, now, seconds / 3);
  }

  update(frame: PondSoundFrame, now = this.context.currentTime): void {
    const mix = pondMix(frame);
    this.level.gain.setTargetAtTime(mix.level, now, 0.3);
    this.tone.frequency.setTargetAtTime(mix.cutoff, now, 0.3);
  }

  dispose(): void {
    this.closed = true;
    this.output.disconnect();
  }

  private async play(to: AudioNode): Promise<void> {
    const response = await fetch(assetUrl('sound/rain-on-pond'));
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.arrayBuffer();
    if (this.closed) return;
    const take = await this.context.decodeAudioData(data);
    if (this.closed) return;
    const channels = Array.from({ length: take.numberOfChannels }, (_, i) => rainLoop(take.getChannelData(i), take.sampleRate));
    const loop = this.context.createBuffer(channels.length, channels[0].length, take.sampleRate);
    channels.forEach((channel, i) => loop.getChannelData(i).set(channel));
    const source = this.context.createBufferSource();
    source.buffer = loop;
    source.loop = true;
    // 늦게 받아도 뚝 켜지지 않게 차오른다
    const rise = this.context.createGain();
    rise.gain.setValueAtTime(0, this.context.currentTime);
    rise.gain.linearRampToValueAtTime(1, this.context.currentTime + 1);
    source.connect(rise).connect(to);
    source.start();
  }
}
