import { formatTimecode, type HudText } from '../objects/camcorder';

/** 글자 하나의 점 수 (5x7 점 글꼴과 옆·아래 여백 한 점) */
const CELL = [6, 9] as const;
/** 글자 아틀라스 크기와 칸 (픽셀 = 글꼴의 점, 왼쪽 위 원점 `[x, y, 폭, 높이]`). 칸의 가로세로 비는 화면 칸(`hudTextRects`)과 같다. */
export const ATLAS_SIZE = [64, 32] as const;
export const ATLAS_SLOTS: Record<HudText, readonly [number, number, number, number]> = {
  timecode: [0, 0, 48, 9],
  rec: [0, 10, 18, 9],
  sp: [20, 10, 12, 9],
  mic: [34, 10, 24, 9],
};
/** 셰이더의 글자 칸 순서 */
export const TEXT_ORDER: readonly HudText[] = ['timecode', 'rec', 'sp', 'mic'];

/** 글자 칸의 아틀라스 자리 (u0, v0, u1, v1: 왼쪽 아래 원점, 셰이더 차례) */
export const ATLAS_RECTS: readonly (readonly [number, number, number, number])[] = TEXT_ORDER.map((name) => {
  const [x, y, w, h] = ATLAS_SLOTS[name];
  const [aw, ah] = ATLAS_SIZE;
  return [x / aw, 1 - (y + h) / ah, (x + w) / aw, 1 - y / ah] as const;
});

/** 캠코더 글자 발생기의 5x7 점 글꼴 (직접 그림). 줄마다 다섯 점 */
const GLYPHS: Record<string, readonly string[]> = {
  '0': ['.###.', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  '1': ['..#..', '.##..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  '2': ['.###.', '#...#', '....#', '...#.', '..#..', '.#...', '#####'],
  '3': ['.###.', '#...#', '....#', '..##.', '....#', '#...#', '.###.'],
  '4': ['...#.', '..##.', '.#.#.', '#..#.', '#####', '...#.', '...#.'],
  '5': ['#####', '#....', '####.', '....#', '....#', '#...#', '.###.'],
  '6': ['.###.', '#....', '#....', '####.', '#...#', '#...#', '.###.'],
  '7': ['#####', '....#', '...#.', '...#.', '..#..', '..#..', '..#..'],
  '8': ['.###.', '#...#', '#...#', '.###.', '#...#', '#...#', '.###.'],
  '9': ['.###.', '#...#', '#...#', '.####', '....#', '....#', '.###.'],
  ':': ['.....', '..#..', '..#..', '.....', '..#..', '..#..', '.....'],
  '-': ['.....', '.....', '.....', '#####', '.....', '.....', '.....'],
  R: ['####.', '#...#', '#...#', '####.', '#.#..', '#..#.', '#...#'],
  E: ['#####', '#....', '#....', '####.', '#....', '#....', '#####'],
  C: ['.###.', '#...#', '#....', '#....', '#....', '#...#', '.###.'],
  S: ['.####', '#....', '#....', '.###.', '....#', '....#', '####.'],
  P: ['####.', '#...#', '#...#', '####.', '#....', '#....', '#....'],
  M: ['#...#', '##.##', '#.#.#', '#.#.#', '#...#', '#...#', '#...#'],
  I: ['.###.', '..#..', '..#..', '..#..', '..#..', '..#..', '.###.'],
  U: ['#...#', '#...#', '#...#', '#...#', '#...#', '#...#', '.###.'],
  T: ['#####', '..#..', '..#..', '..#..', '..#..', '..#..', '..#..'],
};

/** 정적 때 녹화 시간 대신 뜨는 글 */
export const LOST_TIMECODE = '--:--:--';

/**
 * 캠코더 HUD 글자 아틀라스 (docs/content/meadow.md "그리기 길"). 점 글꼴로 덮임(알파) 바이트를 채우고, 글이 바뀔 때만 다시 쓴다.
 * 다시 쓰면 `version`이 오른다 (그리는 쪽이 텍스처를 다시 올린다). DOM이 필요 없다.
 */
export class HudAtlas {
  /** RGBA (흰색에 덮임 알파), 위 줄부터 */
  readonly data = new Uint8Array(ATLAS_SIZE[0] * ATLAS_SIZE[1] * 4);
  version = 0;
  private readonly shown = new Map<HudText, string>();

  constructor() {
    this.write('rec', 'REC');
    this.write('sp', 'SP');
    this.update(0, false, false);
  }

  /** 녹화 시간(초), 마이크가 꺼졌는가, 테이프가 시간을 놓쳤는가(정적) */
  update(recordTime: number, muted: boolean, lost: boolean): void {
    this.write('timecode', lost ? LOST_TIMECODE : formatTimecode(recordTime));
    this.write('mic', muted ? 'MUTE' : 'MIC');
  }

  private write(name: HudText, text: string): void {
    if (this.shown.get(name) === text) return;
    this.shown.set(name, text);
    this.version++;
    const [x0, y0, w, h] = ATLAS_SLOTS[name];
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const glyph = GLYPHS[text[Math.floor(x / CELL[0])]];
        const on = glyph?.[y - 1]?.[x % CELL[0]] === '#';
        this.data.set([255, 255, 255, on ? 255 : 0], ((y0 + y) * ATLAS_SIZE[0] + x0 + x) * 4);
      }
    }
  }
}
