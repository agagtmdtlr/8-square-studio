import type { Vec3 } from '../../lib/math/math';
import { CAMERA_AREA, type CameraArea } from './layout';
import { anchorOf, fitShot, limitShot, mixShots, OVERVIEW, SHOTS, shotPosition, type Shot, type ShotInfo, type ShotName, type Subject } from './shots';

/** 끈 픽셀·바퀴 양(100이 한 칸)마다 바뀌는 양 */
const SENSITIVITY = { angle: 0.2, rise: 0.003, wheel: 0.0009, place: 0.45 } as const;
/** 끈 만큼 따라가는 빠르기 (1/초) */
const FOLLOW = 12;

/** 전체 보기의 번호 (카메라는 0~8) */
export const WHOLE = -1;

const ease = (t: number) => t * t * t * (t * (t * 6 - 15) + 10);

/**
 * 어느 카메라로 보고 있는지와 카메라마다 손본 구도를 든다 (docs/content/interviewStudio.md "카메라"). GPU와 DOM을 모른다.
 * 카메라를 바꾸면 그 자리로 옮겨 가거나(`glide`) 바로 자른다. 손본 구도는 다른 카메라에 다녀와도 남고 `reset`이 처음으로 되돌린다.
 */
export class Director {
  /** 지금 카메라 (0~8, 전체 보기는 `WHOLE`) */
  index = WHOLE;
  /** 렌즈를 바꿀 때 거리도 함께 바꿔 얼굴 크기를 지킨다 (배경만 다가오고 물러난다) */
  keepFace = true;
  private readonly edits = new Map<number, Shot>();
  private now: Shot;
  /** 손에 자리를 맞추는 몫 (0 눈, 1 손) */
  private hands = 0;
  private from: { readonly shot: Shot; readonly hands: number } | null = null;
  private passed = 0;

  /** `base`는 카메라의 저장된 구도(튜닝), `subject`는 잰 인물 */
  constructor(
    private readonly base: (name: ShotName) => Shot,
    private readonly subject: () => Subject,
    /** 카메라가 설 수 있는 곳 (배경을 옮기면 바뀐다) */
    private readonly area: () => CameraArea = () => CAMERA_AREA,
  ) {
    this.now = this.goal();
  }

  get info(): ShotInfo {
    return this.index === WHOLE ? OVERVIEW : SHOTS[this.index];
  }

  /** 지금 화면의 구도 (옮겨 가는 중이면 그 사이) */
  get shot(): Shot {
    return this.now;
  }

  /** 자리를 맞추는 곳 (월드) */
  get anchor(): Vec3 {
    return anchorOf(this.subject(), this.hands);
  }

  get gliding(): boolean {
    return this.from !== null;
  }

  /** 지금 카메라의 구도를 손봤다 */
  get edited(): boolean {
    return this.edits.has(this.index);
  }

  /** 지금 카메라의 손본 구도. 바꿀 때마다 새 것이다 */
  get hand(): Shot | null {
    return this.edits.get(this.index) ?? null;
  }

  /** 카메라 `index`가 가려는 구도 */
  goal(index = this.index): Shot {
    const info = index === WHOLE ? OVERVIEW : SHOTS[index];
    const start = info.key === 'overview' ? info.shot : this.base(info.key);
    return limitShot(this.edits.get(index) ?? fitShot(info, start, this.subject()), this.anchorFor(info), this.area());
  }

  /** 카메라 `index`가 서 있는 자리 (전체 보기의 번호표와 카메라 모형) */
  place(index: number): { readonly position: Vec3; readonly anchor: Vec3; readonly shot: Shot } {
    const shot = this.goal(index);
    const anchor = this.anchorFor(SHOTS[index]);
    return { position: shotPosition(shot, anchor, this.subject().eye[1]), anchor, shot };
  }

  select(index: number, glide: boolean): void {
    if (index === this.index) return;
    this.from = glide ? { shot: this.now, hands: this.hands } : null;
    this.passed = 0;
    this.index = index;
    if (!glide) this.snap();
  }

  /** 끌기: 옆으로 끌면 둘레를 돌고, 아래로 끌면 올라간다 */
  drag(dx: number, dy: number): void {
    if (!dx && !dy) return;
    const s = this.goal();
    this.edit({ ...s, angle: s.angle - dx * SENSITIVITY.angle, rise: s.rise + dy * SENSITIVITY.rise });
  }

  /** 바퀴: 아래로 굴리면 물러난다 */
  dolly(wheel: number): void {
    if (!wheel) return;
    const s = this.goal();
    this.edit({ ...s, distance: s.distance * Math.exp(wheel * SENSITIVITY.wheel) });
  }

  /** 렌즈를 바꾼다: 위로 굴리면 길어진다. `keepFace`면 그만큼 물러서거나 다가서서 얼굴 크기를 지킨다 */
  zoom(wheel: number): void {
    if (!wheel) return;
    const s = this.goal();
    const next = limitShot({ ...s, lens: s.lens * Math.exp(-wheel * SENSITIVITY.wheel) }, this.anchorFor(this.info), this.area());
    if (!this.keepFace) return this.edit(next);
    // 더 물러설 곳이 없으면 렌즈도 거기서 멈춰 얼굴 크기를 지킨다
    const moved = limitShot({ ...next, distance: (s.distance * next.lens) / s.lens }, this.anchorFor(this.info), this.area());
    this.edit({ ...moved, lens: (s.lens * moved.distance) / s.distance });
  }

  /** 화면에서 인물의 자리를 옮긴다 (-1~1 방향 × 초) */
  shift(x: number, y: number, seconds: number): void {
    if (!x && !y) return;
    const s = this.goal();
    this.edit({ ...s, x: s.x + x * SENSITIVITY.place * seconds, y: s.y + y * SENSITIVITY.place * seconds });
  }

  /** 조작 판의 막대: 값 몇 개를 바로 정한다 */
  set(values: Partial<Shot>): void {
    this.edit({ ...this.goal(), ...values });
  }

  /** 바닥의 (x, z)로 옮긴다 (평면도에서 끌기). 겨누는 곳과 렌즈는 그대로다 */
  moveTo(x: number, z: number): void {
    const [ax, , az] = this.anchorFor(this.info);
    this.set({ angle: (Math.atan2(x - ax, z - az) * 180) / Math.PI, distance: Math.hypot(x - ax, z - az) });
  }

  /** 지금 카메라를 처음 구도로 */
  reset(): void {
    this.edits.delete(this.index);
  }

  update(seconds: number, glideSeconds: number): void {
    const goal = this.goal();
    const hands = this.info.anchor === 'hands' ? 1 : 0;
    if (this.from) {
      this.passed += seconds / Math.max(glideSeconds, 1e-3);
      const t = ease(Math.min(1, this.passed));
      this.now = mixShots(this.from.shot, goal, t);
      this.hands = this.from.hands + (hands - this.from.hands) * t;
      if (this.passed >= 1) this.from = null;
      return;
    }
    this.now = mixShots(this.now, goal, 1 - Math.exp(-FOLLOW * seconds));
    this.hands = hands;
  }

  private snap(): void {
    this.now = this.goal();
    this.hands = this.info.anchor === 'hands' ? 1 : 0;
  }

  private edit(shot: Shot): void {
    this.edits.set(this.index, limitShot(shot, this.anchorFor(this.info), this.area()));
  }

  private anchorFor(info: ShotInfo): Vec3 {
    return anchorOf(this.subject(), info.anchor === 'hands' ? 1 : 0);
  }
}
