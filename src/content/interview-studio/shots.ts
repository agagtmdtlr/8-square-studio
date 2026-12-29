import { add, clamp, cross, lerp, normalize, scale, sub, type Vec3 } from '../../lib/math/math';
import type { CameraView } from '../../runtime/frame';
import { CAMERA_AREA, SUBJECT, SUBJECT_GUESS, type CameraArea } from './layout';

/** 풀프레임 센서에 담은 16:9 화면 (미터) */
export const SENSOR = { width: 0.036, height: 0.02025 } as const;
export const FRAME_ASPECT = SENSOR.width / SENSOR.height;

/** 턱에서 정수리까지 가운데 눈이 있는 높이의 몫 */
const EYE_LINE = 0.47;

/** 화면에 자리를 맞출 곳 */
export type Anchor = 'eye' | 'hands';

/** 카메라 한 대의 구도. 각도는 인물이 보는 쪽(+Z)이 0도, 카메라가 서는 +X 쪽이 +다 */
export interface Shot {
  /** 인물 둘레의 각도 (도) */
  readonly angle: number;
  /** 렌즈 초점 거리 (mm) */
  readonly lens: number;
  /** 인물까지 바닥에서 잰 거리 (m) */
  readonly distance: number;
  /** 눈높이보다 이만큼 높이 단다 (m) */
  readonly rise: number;
  /** 눈(또는 손)이 놓이는 화면 자리. 가운데가 0, 끝이 ±1. 삼분할 선은 ±0.33 */
  readonly x: number;
  readonly y: number;
}

/** 잰 인물 */
export interface Subject {
  readonly eye: Vec3;
  /** 머리 높이 (m) */
  readonly head: number;
  readonly hands: Vec3;
}

interface Bounds {
  readonly min: Vec3;
  readonly max: Vec3;
}

/** 모델에서 잰 상자로 눈·머리·손의 자리를 정한다. 머리를 못 찾으면 정수리(온몸의 꼭대기)에서 어림한 만큼 내려온다 */
export function measureSubject({ body, head, hands }: { readonly body: Bounds | null; readonly head: Bounds | null; readonly hands: Bounds | null }): Subject {
  const { eye, head: tall } = SUBJECT_GUESS;
  const middle = hands ? add(lerp(hands.min, hands.max, 0.5), SUBJECT) : SUBJECT_GUESS.hands;
  if (!head) return { eye: body ? [eye[0], body.max[1] - tall * (1 - EYE_LINE) + SUBJECT[1], eye[2]] : eye, head: tall, hands: middle };
  const height = head.max[1] - head.min[1];
  // 눈은 머리(머리카락 포함) 가운데보다 조금 아래, 앞쪽이다
  const at: Vec3 = [(head.min[0] + head.max[0]) / 2, head.min[1] + height * EYE_LINE, head.max[2] - (head.max[2] - head.min[2]) * 0.2];
  return { eye: add(at, SUBJECT), head: height, hands: middle };
}

export interface ShotInfo {
  readonly key: ShotName | 'overview';
  readonly title: string;
  /** 이 구도를 언제 쓰나 */
  readonly note: string;
  readonly anchor: Anchor;
  /** 인터뷰어가 앉아 있다 */
  readonly interviewer?: boolean;
  /** 조명 장비가 보인다 */
  readonly gear?: boolean;
  /** 머리가 어림보다 크면 얼마나 물러서나 (0 그대로 ~ 1 머리에 맞춰) */
  readonly headFit: number;
  readonly shot: Shot;
}

export type ShotName = 'quarter' | 'side' | 'direct' | 'profile' | 'wide' | 'shoulder' | 'closeUp' | 'detail' | 'full';

/** 카메라 9대. 단추 1~9 차례다 (계획서의 카메라 목록) */
export const SHOTS: readonly ShotInfo[] = [
  { key: 'quarter', title: '비스듬한 정면', note: '다큐 인터뷰의 기본. 렌즈 옆 사람과 이야기해요', anchor: 'eye', headFit: 0.6, shot: { angle: 15, lens: 50, distance: 2.3, rise: 0, x: 0.28, y: 0.33 } },
  { key: 'side', title: '옆에서 당겨 찍기', note: '두 번째 카메라. 말을 이어 붙일 때 바꿔요', anchor: 'eye', headFit: 0.6, shot: { angle: 45, lens: 85, distance: 2.6, rise: 0, x: 0.33, y: 0.33 } },
  { key: 'direct', title: '정면 응시', note: '렌즈를 바로 봐요. 고백처럼 다가와요', anchor: 'eye', headFit: 0.6, shot: { angle: 0, lens: 50, distance: 1.9, rise: 0, x: 0, y: 0.3 } },
  { key: 'profile', title: '옆모습', note: '생각에 잠긴 때. 보는 쪽을 넓게 비워요', anchor: 'eye', headFit: 0.6, shot: { angle: 90, lens: 85, distance: 2.8, rise: 0, x: 0.36, y: 0.3 } },
  { key: 'wide', title: '넓게 보기', note: '방과 장비까지 보여 줘요. 이야기를 여닫아요', anchor: 'eye', interviewer: true, gear: true, headFit: 0, shot: { angle: 60, lens: 28, distance: 3.6, rise: 0.3, x: 0.12, y: 0.14 } },
  { key: 'shoulder', title: '어깨 너머', note: '묻는 사람을 걸쳐 둘의 거리를 보여 줘요', anchor: 'eye', interviewer: true, headFit: 0.3, shot: { angle: 22, lens: 40, distance: 2.75, rise: 0.18, x: 0.34, y: 0.3 } },
  { key: 'closeUp', title: '얼굴 클로즈업', note: '감정이 북받치는 때에만 아껴 써요', anchor: 'eye', headFit: 1, shot: { angle: 15, lens: 100, distance: 1.9, rise: -0.03, x: 0.14, y: 0.26 } },
  { key: 'detail', title: '손과 소품', note: '말 사이를 덮는 그림. 손이 마음을 말해요', anchor: 'hands', headFit: 0.2, shot: { angle: 35, lens: 100, distance: 2, rise: 0.2, x: 0, y: 0 } },
  { key: 'full', title: '온몸 보기', note: '머리부터 발끝까지. 앉은 자세와 옷차림이 사람을 말해요', anchor: 'eye', headFit: 0, shot: { angle: 20, lens: 50, distance: 4.5, rise: -0.25, x: 0.2, y: 0.57 } },
];

/** 카메라 모형·단추·지도에 함께 쓰는 색 (sRGB) */
export const CAMERA_COLORS = [0xe2725b, 0xe9a23b, 0xf0cf5d, 0x8fb96a, 0x5fae9f, 0x6a9bd1, 0x9a83c9, 0xd987a8, 0xb5876a] as const;

/** 9대가 다 보이는 자리 */
export const OVERVIEW: ShotInfo = {
  key: 'overview', title: '스튜디오 전체', note: '카메라 9대가 어디 서 있는지 봐요. 번호를 누르면 그 카메라로 가요', anchor: 'eye', interviewer: true, gear: true, headFit: 0,
  shot: { angle: 68, lens: 20, distance: 5.2, rise: 2.5, x: 0.22, y: 0.3 },
};

export const LIMITS = { lens: [18, 135], rise: [-0.8, 2.6], angle: [-75, 125], distance: [0.9, 5.5], place: 0.75 } as const;

const RAD = Math.PI / 180;

/** 이 각도로 물러설 수 있는 가장 먼 거리 (배경 종이·벽 앞까지) */
export function farthest(angle: number, from: Vec3, area: CameraArea = CAMERA_AREA): number {
  const [s, c] = [Math.sin(angle * RAD), Math.cos(angle * RAD)];
  const x = s > 1e-6 ? (area.maxX - from[0]) / s : s < -1e-6 ? (area.minX - from[0]) / s : Infinity;
  const z = c > 1e-6 ? (area.maxZ - from[2]) / c : c < -1e-6 ? (area.minZ - from[2]) / c : Infinity;
  return Math.min(x, z);
}

/** 범위 안으로 */
export function limitShot(shot: Shot, from: Vec3, area: CameraArea = CAMERA_AREA): Shot {
  const angle = clamp(shot.angle, ...LIMITS.angle);
  return {
    angle,
    lens: clamp(shot.lens, ...LIMITS.lens),
    distance: clamp(shot.distance, LIMITS.distance[0], Math.min(LIMITS.distance[1], farthest(angle, from, area))),
    rise: clamp(shot.rise, ...LIMITS.rise),
    x: clamp(shot.x, -LIMITS.place, LIMITS.place),
    y: clamp(shot.y, -LIMITS.place, LIMITS.place),
  };
}

export function mixShots(a: Shot, b: Shot, t: number): Shot {
  const mix = (p: number, q: number) => p + (q - p) * t;
  return {
    angle: mix(a.angle, b.angle),
    // 렌즈는 배율로 나아가야 고르게 당겨 보인다
    lens: Math.exp(mix(Math.log(a.lens), Math.log(b.lens))),
    distance: mix(a.distance, b.distance),
    rise: mix(a.rise, b.rise),
    x: mix(a.x, b.x),
    y: mix(a.y, b.y),
  };
}

/** 머리가 어림(`SUBJECT_GUESS`)보다 크거나 작으면 그만큼 물러서거나 다가선다 */
export const fitShot = (info: ShotInfo, shot: Shot, subject: Subject): Shot => ({
  ...shot,
  distance: shot.distance * (1 + (clamp(subject.head / SUBJECT_GUESS.head, 0.7, 1.8) - 1) * info.headFit),
});

/** 렌즈가 세로로 담는 각 (라디안) */
export const lensFov = (lens: number): number => 2 * Math.atan(SENSOR.height / 2 / (lens / 1000));

/** 카메라 자리: 높이는 늘 눈을 기준으로 잰다 */
export function shotPosition(shot: Shot, anchor: Vec3, eyeHeight: number): Vec3 {
  const a = shot.angle * RAD;
  return [anchor[0] + Math.sin(a) * shot.distance, eyeHeight + shot.rise, anchor[2] + Math.cos(a) * shot.distance];
}

/**
 * `at`이 16:9 화면의 (x, y)에 오도록 `eye`에서 보는 방향 (기울이지 않는다: 지평선이 늘 수평).
 * 화면 자리가 만드는 시선을 카메라 좌표로 두고, 그것이 실제 방향과 겹치는 위아래 각과 좌우 각을 차례로 푼다.
 */
export function aimAt(eye: Vec3, at: Vec3, lens: number, x: number, y: number): Vec3 {
  const d = normalize(sub(at, eye));
  const f = lens / 1000;
  const c = normalize([(x * SENSOR.width) / 2 / f, (y * SENSOR.height) / 2 / f, 1]);
  const pitch = Math.asin(clamp(d[1] / Math.hypot(c[1], c[2]), -1, 1)) - Math.atan2(c[1], c[2]);
  const ahead = c[2] * Math.cos(pitch) - c[1] * Math.sin(pitch);
  const heading = Math.atan2(d[0], d[2]) + Math.atan2(c[0], ahead);
  return [Math.sin(heading) * Math.cos(pitch), Math.sin(pitch), Math.cos(heading) * Math.cos(pitch)];
}

/** 화면 비율이 16:9보다 좁으면 가로를, 넓으면 세로를 채운다. 그때 16:9 틀이 화면에서 차지하는 몫 */
export function frameShare(aspect: number): { readonly width: number; readonly height: number } {
  return aspect >= FRAME_ASPECT ? { width: FRAME_ASPECT / aspect, height: 1 } : { width: 1, height: aspect / FRAME_ASPECT };
}

/** 화면 자리(왼쪽 아래 -1, 오른쪽 위 1)를 지나는 시선 */
export function rayThrough(view: CameraView, aspect: number, x: number, y: number): Vec3 {
  const f = normalize(sub(view.target, view.position));
  const r = normalize(cross(f, view.up));
  const half = Math.tan(view.fovY / 2);
  return normalize(add(f, add(scale(r, x * half * aspect), scale(cross(r, f), y * half))));
}

/** 구도 → 화면 카메라. 16:9 틀 안이 렌즈가 담는 그림이고, 틀 밖은 화면이 남는 만큼 더 보인다 */
export function shotView(shot: Shot, anchor: Vec3, eyeHeight: number, aspect: number, near: number, far: number): CameraView {
  const position = shotPosition(shot, anchor, eyeHeight);
  const forward = aimAt(position, anchor, shot.lens, shot.x, shot.y);
  const fovY = 2 * Math.atan(Math.tan(lensFov(shot.lens) / 2) / frameShare(aspect).height);
  return { position, target: add(position, scale(forward, shot.distance)), up: [0, 1, 0], fovY, near, far };
}

export const anchorOf = (subject: Subject, hands: number): Vec3 => lerp(subject.eye, subject.hands, hands);

/** 흐림: 초점에서 1디옵터 벗어난 점이 번지는 반지름 (16:9 틀 높이에 대한 몫). 얇은 렌즈 식 f² / (2N) / 센서 높이 */
export const blurPerDioptre = (lens: number, stop: number): number => (lens / 1000) ** 2 / (2 * stop) / SENSOR.height;

/** 180도 선(인물과 인터뷰어를 잇는 선)을 넘었나 */
export const crossedLine = (shot: Shot): boolean => shot.angle < -0.5;
