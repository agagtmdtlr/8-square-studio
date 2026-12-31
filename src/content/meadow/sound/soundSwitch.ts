import { SoundSwitch as SharedSoundSwitch, type SoundSession } from '../../../lib/sound';
import { storageKey } from '../../../lib/storage/namespace';
import type { SoundFrame } from '../objects/soundscape';
import { MeadowSound } from './meadowSound';

const KEY = storageKey('gameblog.meadow.sound');

/** 초원 소리의 켜고 끄기 (공용 `lib/sound`의 `SoundSwitch`: 플레이 중에만 들리고 M으로 켜고 끈다)에 HUD의 마이크 눈금을 더한다 */
export class SoundSwitch extends SharedSoundSwitch<SoundFrame, MeadowSound> {
  constructor(session: SoundSession) {
    super(session, KEY, (context) => new MeadowSound(context));
  }

  /** 마이크 눈금에 띄울 크기 (0~1) */
  level(): number {
    return !this.muted && this.session.playing ? (this.sound?.level() ?? 0) : 0;
  }
}
