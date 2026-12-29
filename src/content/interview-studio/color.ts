import { srgbToLinear } from '../../lib/math';
import type { Vec3 } from '../../lib/math/math';
import { LAMPS, type LampSet, type LightSetting } from './lighting';

/**
 * 색 무드 (docs/content/interviewStudio.md "색"): 배경 종이 색과 조명 색(젤)을 따로 고르고, 둘을 맞춘 한 벌이 무드다.
 * 조명 모드(등의 자리와 밝기)는 그대로 두고 색만 입힌다. GPU와 DOM을 모른다.
 */

/** 배경 종이 색. 값은 튜닝 "배경 종이와 방"에 있다 */
export const PAPERS = ['stone', 'cream', 'sage', 'navy', 'brick', 'teal', 'blush', 'plum', 'forest', 'clay'] as const;
export type PaperName = (typeof PAPERS)[number];
export const PAPER_TITLES: Readonly<Record<PaperName, string>> = {
  stone: '따뜻한 회색', cream: '크림', sage: '세이지', navy: '먹 남색', brick: '벽돌', teal: '청록', blush: '연분홍', plum: '자두', forest: '숲', clay: '흙빛 분홍',
};

/** 젤 한 벌의 색 넷 (sRGB). 얼굴을 비추는 주광은 옅게, 그늘과 가장자리와 배경은 짙게 물들여 피부가 읽힌다 */
export interface GelColors {
  /** 주광: 얼굴의 밝은 쪽 */
  readonly face: Vec3;
  /** 보조광과 둘레 빛: 그늘 */
  readonly shade: Vec3;
  /** 뒷빛: 머리와 어깨 가장자리 */
  readonly rim: Vec3;
  /** 배경등: 종이 */
  readonly back: Vec3;
}

export type GelName = 'amber' | 'rose' | 'violet' | 'blue' | 'teal' | 'green' | 'dusk' | 'cinema' | 'neon' | 'pastel';

const hex = (color: number): Vec3 => [((color >> 16) & 255) / 255, ((color >> 8) & 255) / 255, (color & 255) / 255];
const gel = (key: GelName, title: string, face: number, shade: number, rim: number, back: number) => ({ key, title, colors: { face: hex(face), shade: hex(shade), rim: hex(rim), back: hex(back) } });

/** 조명 색. 앞의 여섯은 한 색, 뒤의 넷은 두 색을 맞세운다 */
export const GELS: readonly { readonly key: GelName; readonly title: string; readonly colors: GelColors }[] = [
  gel('amber', '호박', 0xffe6c4, 0xd8bca4, 0xffc888, 0xffbc78),
  gel('rose', '장미', 0xffe8e2, 0xdcb4bc, 0xffa0b4, 0xff9cac),
  gel('violet', '보라', 0xf6ecff, 0xb4a8e0, 0xc4a8ff, 0xb098ff),
  gel('blue', '파랑', 0xeaf0ff, 0xa0b4e0, 0x9cc0ff, 0xa8c4ff),
  gel('teal', '청록', 0xf2f8f2, 0xa0c8c8, 0x90e4dc, 0x80d4cc),
  gel('green', '풀빛', 0xfff2d4, 0xc4d0a4, 0xdcecb0, 0xe4dc8c),
  gel('dusk', '호박과 보라', 0xffe0c0, 0xc0aed0, 0xffac7c, 0xf0b4c4),
  gel('cinema', '호박과 청록', 0xffe0bd, 0x9cc0c0, 0xffc080, 0xa4dcd4),
  gel('neon', '분홍과 파랑', 0xffe8ea, 0x98a4f0, 0xff84bc, 0xffa0d0),
  gel('pastel', '복숭아와 민트', 0xfff0e6, 0xd8e6dc, 0xd4f6e8, 0xffdcd4),
];

export interface Mood {
  readonly title: string;
  readonly note: string;
  readonly paper: PaperName;
  readonly gel: GelName;
}

/** 색 무드 여섯. 영화가 쓰는 색 짝(보색, 이웃한 색, 한 색)을 종이와 젤로 옮겼다 */
export const MOODS: readonly Mood[] = [
  { title: '노을 방', note: '이웃한 따뜻한 색끼리. 그립고 다정해요', paper: 'clay', gel: 'dusk' },
  { title: '청록과 호박', note: '맞은편 색끼리. 얼굴이 배경에서 또렷이 떠올라요', paper: 'teal', gel: 'cinema' },
  { title: '푸른 새벽', note: '파랑 한 색. 고요하고 조금 쓸쓸해요', paper: 'navy', gel: 'blue' },
  { title: '네온 밤', note: '분홍과 파랑이 부딪혀요. 들뜨고 낯설어요', paper: 'plum', gel: 'neon' },
  { title: '봄날 파스텔', note: '옅은 분홍과 민트. 동화책처럼 포근해요', paper: 'blush', gel: 'pastel' },
  { title: '숲속 찻집', note: '초록에 꿀빛 얼굴. 느긋하고 편안해요', paper: 'forest', gel: 'green' },
];

/** 색을 입히면 뒷빛과 배경등을 이만큼은 켠다. 꺼 둔 조명 모드에서도 색이 보인다 */
const FLOOR = { rim: 0.8, back: 0.9, glow: 6 } as const;

/** 젤 색 → 빛에 곱하는 색 (선형). 짙은 색도 너무 어두워지지 않게 밝기를 얼마쯤 되돌린다 */
export function gelTint(color: Vec3): Vec3 {
  const c = color.map(srgbToLinear);
  const gain = Math.max(0.03, 0.2126 * c[0] + 0.7152 * c[1] + 0.0722 * c[2]) ** -0.8;
  return [c[0] * gain, c[1] * gain, c[2] * gain];
}

/** 조명에 젤을 끼운다. 젤이 없으면 받은 조명 그대로다 */
export function colored(setting: LightSetting, colors: GelColors | null): LightSetting {
  if (!colors) return setting;
  const [face, shade, rim, back] = [colors.face, colors.shade, colors.rim, colors.back].map(gelTint);
  const tint = { key: face, fill: shade, rim, back, ambient: shade };
  const lamps = Object.fromEntries(LAMPS.map((name) => [name, name === 'rim' || name === 'back' ? { ...setting.lamps[name], power: Math.max(FLOOR[name], setting.lamps[name].power), ...(name === 'back' ? { beam: Math.max(FLOOR.glow, setting.lamps.back.beam) } : {}) } : setting.lamps[name]])) as unknown as LampSet;
  return { ...setting, lamps, tint };
}

/** 고른 종이와 젤. 무드는 둘을 함께 바꾸고, 하나만 바꾸면 무드에서 벗어난다 */
export class Palette {
  /** `PAPERS`의 번호 */
  paper = 0;
  /** `GELS`의 번호. -1이면 젤이 없다 */
  gel = -1;

  /** 지금 종이와 젤이 이루는 무드의 번호. 없으면 -1 */
  get mood(): number {
    return MOODS.findIndex((m) => m.paper === PAPERS[this.paper] && m.gel === GELS[this.gel]?.key);
  }

  /** 처음 색 (첫 종이, 젤 없음) */
  get plain(): boolean {
    return this.paper === 0 && this.gel < 0;
  }

  nextPaper(step = 1): void {
    this.paper = (this.paper + step + PAPERS.length) % PAPERS.length;
  }

  /** 다음 젤. 한 바퀴에 "없음"이 한 번 있다 */
  nextGel(step = 1): void {
    this.gel = turn(this.gel, step, GELS.length);
  }

  /** 다음 무드. 한 바퀴에 처음 색이 한 번 있다 */
  nextMood(step = 1): void {
    this.setMood(turn(this.mood, step, MOODS.length));
  }

  /** 무드 `index`로. -1이면 처음 색 */
  setMood(index: number): void {
    const mood = MOODS[index];
    this.paper = mood ? PAPERS.indexOf(mood.paper) : 0;
    this.gel = mood ? GELS.findIndex((g) => g.key === mood.gel) : -1;
  }
}

/** -1(없음)부터 `count - 1`까지를 돈다 */
const turn = (index: number, step: number, count: number): number => ((index + 1 + step + count + 1) % (count + 1)) - 1;
