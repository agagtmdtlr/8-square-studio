import type { Vec3 } from '../../lib/math/math';
import type { PlaySession } from '../../runtime/session';
import { FloorMap, hex } from './floorMap';
import type { Piece } from './bench';
import { GELS, MOODS, PAPER_TITLES, PAPERS, type Palette } from './color';
import type { Backdrop } from './layout';
import type { LightMode, lampSpots } from './lighting';
import { CAMERA_COLORS, crossedLine, frameShare, SHOTS, type Shot, type ShotInfo } from './shots';
import { WHOLE } from './director';
import type { Combo } from './combos';
import type { Stage } from './sets';
import './viewfinder.css';


export interface FinderView {
  readonly index: number;
  readonly info: ShotInfo;
  readonly shot: Shot;
  readonly anchor: Vec3;
  readonly position: Vec3;
  readonly edited: boolean;
  readonly keepFace: boolean;
  /** 화면 비율 */
  readonly aspect: number;
  readonly guides: boolean;
  readonly text: boolean;
  /** 카메라마다 서 있는 자리 */
  readonly spots: readonly Vec3[];
  readonly light: { readonly mode: LightMode; readonly contrast: number; readonly lamps: ReturnType<typeof lampSpots> };
  readonly palette: Palette;
  readonly stage: Stage;
  /** 고른 배경의 파일을 받지 못했다 */
  readonly setFailed: boolean;
  /** 지금 고른 것이 추천 조합과 맞으면 그것 */
  readonly combo: Combo | null;
  /** 놓아 둔 견본의 이름 */
  readonly sample: string | null;
  /** 자세를 멈췄다 */
  readonly still: boolean;
  /** 옮긴 배경 */
  readonly backdrop: Backdrop;
  /** 조명이나 배경을 손으로 바꿨다 */
  readonly benchEdited: boolean;
  /** 조작 판에서 고른 것 */
  readonly picked: Piece | null;
  /** 전체 보기에서 카메라 머리 위의 화면 자리 (0~1, 왼쪽 위에서). 없으면 숨긴다 */
  readonly tags: readonly (readonly [number, number] | null)[] | null;
}

/** 높이를 말로 */
const heightWord = (rise: number): string => (rise > 0.12 ? '눈보다 높게' : rise < -0.12 ? '눈보다 낮게' : '눈높이');

/** 화면에 적는 렌즈·거리·각도 */
export const specOf = (shot: Shot): string => `${Math.round(shot.lens)}mm · ${shot.distance.toFixed(1)}m · ${Math.abs(Math.round(shot.angle))}도 · ${heightWord(shot.rise)}`;

/** 명암비를 말로 */
const contrastText = (contrast: number): string => (contrast === 0 ? '얼굴을 비추는 등 없음' : contrast > 12 ? '명암 아주 셈' : `명암 ${contrast < 3 ? contrast.toFixed(1) : Math.round(contrast)}:1`);

/** 배경 색과 조명 색을 한 줄로. 처음 색이면 비운다 */
export function colorText(palette: Palette): string {
  if (palette.plain) return '';
  const mood = MOODS[palette.mood];
  const parts = `배경 ${PAPER_TITLES[PAPERS[palette.paper]]}, 빛 ${GELS[palette.gel]?.title ?? '흰색'}`;
  return mood ? `색 무드: ${mood.title}. ${mood.note} (${parts})` : `색: ${parts}`;
}

export interface FinderActions {
  camera(index: number): void;
  samples(): void;
  combo(): void;
  cut(): void;
  pose(): void;
  set(): void;
  light(): void;
  bench(): void;
  paper(): void;
  gel(): void;
  mood(): void;
}

/** 뷰파인더 겹판 (HTML). 플레이 중에만 보인다 */
export class Viewfinder {
  private readonly root = document.createElement('div');
  private readonly frame = document.createElement('div');
  private readonly guides = document.createElement('div');
  private readonly label = document.createElement('div');
  private readonly title = document.createElement('strong');
  private readonly note = document.createElement('span');
  private readonly spec = document.createElement('span');
  private readonly combo = document.createElement('span');
  private readonly set = document.createElement('span');
  private readonly light = document.createElement('span');
  private readonly color = document.createElement('span');
  private readonly bar = document.createElement('div');
  private readonly buttons: HTMLButtonElement[] = [];
  private readonly tags: HTMLButtonElement[];
  private readonly pose: HTMLButtonElement;
  /** 단추 줄의 높이를 잰 화면 폭. 폭이 바뀌면 다시 재어 글과 지도를 그 위로 올린다 (좁은 화면) */
  private fitted = 0;
  /** 위에서 본 지도. 조작 판을 열면 판 안으로 옮겨 크게 쓴다 */
  readonly map = new FloorMap();
  private readonly stop: () => void;

  constructor(session: PlaySession, actions: FinderActions) {
    this.root.className = 'studio-finder';
    this.frame.className = 'studio-frame';
    this.guides.className = 'studio-guides';
    this.label.className = 'studio-label';
    this.spec.className = 'studio-spec';
    this.bar.className = 'studio-bar';
    this.combo.className = 'studio-combo';
    this.set.className = 'studio-set';
    this.light.className = 'studio-light';
    this.color.className = 'studio-color';
    this.label.append(this.title, this.note, this.spec, this.combo, this.set, this.light, this.color);
    this.frame.append(this.guides, this.label, this.map.root);
    const button = (text: string, label: string, press: () => void, className = '') => {
      const element = document.createElement('button');
      element.type = 'button';
      element.textContent = text;
      element.title = label;
      element.setAttribute('aria-label', label);
      if (className) element.className = className;
      element.addEventListener('click', () => {
        press();
        // 단추가 초점을 잡고 있으면 키가 단추로 간다
        element.blur();
      });
      return element;
    };
    const camera = (index: number, className = '') => {
      const element = button(`${index + 1}`, `${SHOTS[index].title} (${index + 1})`, () => actions.camera(index), className);
      element.style.setProperty('--clay', hex(CAMERA_COLORS[index]));
      return element;
    };
    this.buttons.push(button('전체', '스튜디오 전체 (0)', () => actions.camera(WHOLE)), ...SHOTS.map((_, i) => camera(i)));
    this.tags = SHOTS.map((_, i) => camera(i, 'studio-tag'));
    const tools = document.createElement('div');
    const cameras = document.createElement('div');
    cameras.append(...this.buttons);
    this.pose = button('멈춤', '자세 멈추기 (Space)', () => actions.pose());
    tools.append(button('견본', '견본 모아 보기 (A)', () => actions.samples()), button('조합', '추천 조합 바꾸기 (Q)', () => actions.combo()), button('배경', '배경 바꾸기 (S)', () => actions.set()), button('조명', '조명 바꾸기 (L)', () => actions.light()), button('무드', '색 무드 바꾸기 (M)', () => actions.mood()), button('배경색', '배경 색만 바꾸기 (B)', () => actions.paper()), button('빛색', '조명 색만 바꾸기 (K)', () => actions.gel()), button('직접', '조명, 배경, 카메라를 직접 옮기기 (E)', () => actions.bench()), button('컷', '컷 남기기 (V)', () => actions.cut()), this.pose);
    this.bar.append(cameras, tools);
    this.root.append(this.frame, ...this.tags, this.bar);
    document.body.append(this.root);
    this.stop = session.subscribe(() => (this.root.hidden = !session.playing));
    this.root.hidden = !session.playing;
  }

  update(view: FinderView): void {
    if (this.root.hidden) return;
    const { info, shot, index } = view;
    const whole = index === WHOLE;
    const share = frameShare(view.aspect);
    this.frame.style.width = `${share.width * 100}%`;
    this.frame.style.height = `${share.height * 100}%`;
    this.guides.hidden = whole || !view.guides;
    // 조작 판이 열리면 지도는 판 안에 있다
    const docked = this.map.grabbable;
    if (!docked && this.map.root.parentElement !== this.frame) this.frame.append(this.map.root);
    this.map.root.style.display = !docked && (whole || !view.guides) ? 'none' : '';
    this.label.hidden = !view.text;
    this.bar.hidden = !view.text;
    if (view.text && this.fitted !== window.innerWidth) {
      this.fitted = window.innerWidth;
      this.root.style.setProperty('--studio-bar', `${this.bar.offsetHeight}px`);
    }
    write(this.title, whole ? info.title : `${index + 1}. ${info.title}`);
    write(this.note, crossedLine(shot) && !whole ? '180도 선을 넘었어요. 보는 쪽이 뒤집혀 보여요' : info.note);
    this.spec.hidden = whole;
    write(this.spec, `${specOf(shot)}${view.keepFace ? ' · 얼굴 크기 지킴' : ''}${view.edited ? ' · 손본 구도' : ''}${view.still ? ' · 자세 멈춤' : ''}`);
    this.combo.hidden = !view.combo && !view.sample;
    if (view.combo) write(this.combo, `조합: ${view.combo.title}. ${view.combo.note}`);
    else if (view.sample) write(this.combo, `견본: ${view.sample}`);
    this.pose.setAttribute('aria-pressed', String(view.still));
    const { set, standing, props, gear } = view.stage;
    const note = view.setFailed ? '파일을 받지 못했어요. 다시 고르면 다시 받아요' : set === standing ? set.note : '가져오는 중이에요';
    write(this.set, `배경: ${set.title}. ${note}${props ? '' : ' · 소품 치움'}${gear ? '' : ' · 장비 치움'}`);
    const { mode, contrast } = view.light;
    write(this.light, `조명: ${mode.title}. ${mode.note} (${contrastText(contrast)})${view.benchEdited ? ' · 손본 스튜디오' : ''}`);
    const color = colorText(view.palette);
    this.color.hidden = color === '';
    write(this.color, color);
    this.buttons.forEach((b, i) => b.setAttribute('aria-pressed', String(i - 1 === index)));
    this.tags.forEach((tag, i) => {
      const at = view.text ? view.tags?.[i] : null;
      tag.hidden = !at;
      if (at) tag.style.transform = `translate(${(at[0] * 100).toFixed(2)}vw, ${(at[1] * 100).toFixed(2)}vh) translate(-50%, -100%)`;
    });
    if (docked || (!whole && view.guides)) this.map.draw(view, whole);
  }

  dispose(): void {
    this.stop();
    this.root.remove();
  }
}

function write(element: HTMLElement, text: string): void {
  if (element.textContent !== text) element.textContent = text;
}
