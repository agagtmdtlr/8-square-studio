import { describe, expect, it } from 'vitest';
import { cross, dot, normalize, scale, add, sub, type Vec3 } from '../../lib/math/math';
import type { CameraView } from '../../runtime/frame';
import { Director, WHOLE } from './director';
import { CAMERA_AREA, hitsPaper, INTERVIEWER, PAPER, paperLine, SUBJECT_GUESS } from './layout';
import { aimAt, blurPerDioptre, crossedLine, farthest, FRAME_ASPECT, frameShare, lensFov, measureSubject, SHOTS, shotView, type ShotName, type Subject } from './shots';
import { STUDIO_TUNING, TUNED } from './tuning';

const subject: Subject = { eye: SUBJECT_GUESS.eye, head: SUBJECT_GUESS.head, hands: SUBJECT_GUESS.hands };
const director = (who = subject) => new Director((name: ShotName) => TUNED[name], () => who);

/** 화면 자리 (가운데 0, 끝 ±1) */
function project(view: CameraView, aspect: number, p: Vec3): readonly [number, number] {
  const f = normalize(sub(view.target, view.position));
  const r = normalize(cross(f, view.up));
  const u = cross(r, f);
  const d = sub(p, view.position);
  const half = Math.tan(view.fovY / 2) * dot(d, f);
  return [dot(d, r) / (half * aspect), dot(d, u) / half];
}

/** 화면 자리를 지나는 시선 */
function ray(view: CameraView, aspect: number, x: number, y: number): Vec3 {
  const f = normalize(sub(view.target, view.position));
  const r = normalize(cross(f, view.up));
  const half = Math.tan(view.fovY / 2);
  return add(f, add(scale(r, x * half * aspect), scale(cross(r, f), y * half)));
}

const viewOf = (d: Director, aspect = FRAME_ASPECT) => shotView(d.shot, d.anchor, subject.eye[1], aspect, 0.1, 30);
const at = (index: number) => {
  const d = director();
  d.select(index, false);
  return d;
};

describe('인터뷰 스튜디오', () => {
  it('튜닝 값에 문제가 없다', () => {
    expect(STUDIO_TUNING.problems).toEqual([]);
  });

  it('카메라 9대가 인물의 눈이나 손을 정한 화면 자리에 놓는다. 화면 비율이 달라도 16:9 틀 안에서는 같다', () => {
    SHOTS.forEach((info, i) => {
      const d = at(i);
      for (const aspect of [FRAME_ASPECT, 2.4, 0.46]) {
        const [x, y] = project(viewOf(d, aspect), aspect, d.anchor);
        const share = frameShare(aspect);
        expect(x / share.width, info.title).toBeCloseTo(d.goal().x, 5);
        expect(y / share.height, info.title).toBeCloseTo(d.goal().y, 5);
      }
    });
  });

  it('넓게 보기 말고는 틀의 위쪽과 가운데가 모두 배경 종이로 찬다', () => {
    SHOTS.forEach((info, i) => {
      if (info.gear) return;
      const view = viewOf(at(i));
      for (const x of [-1, -0.5, 0, 0.5, 1]) for (const y of [0, 0.5, 1]) expect(hitsPaper(view.position, ray(view, FRAME_ASPECT, x, y)), `${info.title} ${x} ${y}`).toBe(true);
    });
  });

  it('카메라는 모두 180도 선의 한쪽에 서고, 인터뷰어는 어깨 너머 화면의 왼쪽을 차지한다', () => {
    for (const { shot } of SHOTS) expect(crossedLine(shot)).toBe(false);
    const d = at(SHOTS.findIndex((s) => s.key === 'shoulder'));
    const [x, y] = project(viewOf(d), FRAME_ASPECT, [INTERVIEWER[0], 1.2, INTERVIEWER[2]]);
    expect(x).toBeLessThan(-0.25);
    expect(x).toBeGreaterThan(-1);
    expect(Math.abs(y)).toBeLessThan(1);
  });

  it('머리 크기가 달라도 얼굴 클로즈업 말고는 정수리가 틀 안에 든다', () => {
    for (const tall of [0.2, 0.25, 0.32, 0.42]) {
      const box = (min: Vec3, max: Vec3) => ({ min, max });
      const who = measureSubject({ body: null, head: box([-0.1, 1.05, -0.1], [0.1, 1.05 + tall, 0.1]), hands: null });
      SHOTS.forEach((info, i) => {
        if (info.key === 'closeUp' || info.anchor === 'hands') return;
        const d = director(who);
        d.select(i, false);
        const view = shotView(d.shot, d.anchor, who.eye[1], FRAME_ASPECT, 0.1, 30);
        expect(project(view, FRAME_ASPECT, [0, 1.05 + tall, 0])[1], `${info.title} ${tall}`).toBeLessThan(0.97);
      });
    }
    // 머리 뼈를 못 찾으면 온몸의 꼭대기에서 센다
    expect(measureSubject({ body: { min: [0, 0, 0], max: [0, 1.4, 0] }, head: null, hands: null }).eye[1]).toBeCloseTo(1.2675, 4);
  });

  it('온몸 보기는 정수리부터 발끝과 의자까지 틀 안에 담고, 인터뷰어와 장비를 치운다', () => {
    const index = SHOTS.findIndex((s) => s.key === 'full');
    expect(SHOTS[index].interviewer ?? SHOTS[index].gear ?? false).toBe(false);
    for (const tall of [0.2, 0.32, 0.42]) {
      const who = measureSubject({ body: null, head: { min: [-0.1, 1.05, -0.1], max: [0.1, 1.05 + tall, 0.1] }, hands: null });
      const d = director(who);
      d.select(index, false);
      const view = shotView(d.shot, d.anchor, who.eye[1], FRAME_ASPECT, 0.1, 30);
      // 정수리, 앞으로 내민 발끝, 의자 뒷다리, 벌린 팔꿈치
      for (const p of [[0, 1.05 + tall, 0], [-0.3, 0, 0.5], [0.3, 0, 0.5], [-0.25, 0, -0.25], [0.25, 0, -0.25], [-0.45, 0.8, 0], [0.45, 0.8, 0]] as Vec3[]) {
        const [x, y] = project(view, FRAME_ASPECT, p);
        expect(Math.max(Math.abs(x), Math.abs(y)), `${tall} ${p}`).toBeLessThan(0.95);
      }
    }
  });

  it('기울이지 않고 겨눈다', () => {
    const f = aimAt([1, 2, 3], [0, 1, 0], 50, 0.4, -0.3);
    expect(Math.hypot(...f)).toBeCloseTo(1, 6);
    expect(lensFov(50) * (180 / Math.PI)).toBeCloseTo(22.9, 1);
    expect(blurPerDioptre(100, 2)).toBeCloseTo(blurPerDioptre(50, 2) * 4, 6);
  });

  it('종이는 뒤에서 옆으로 끊기지 않고 이어진다', () => {
    for (let i = 0; i < 100; i++) {
      const [ax, az, nx, nz] = paperLine(i / 100);
      const [bx, bz] = paperLine((i + 1) / 100);
      expect(Math.hypot(bx - ax, bz - az)).toBeLessThan(0.09);
      expect(Math.hypot(nx, nz)).toBeCloseTo(1, 6);
      expect(ax).toBeGreaterThanOrEqual(PAPER.side - 1e-9);
      expect(az).toBeGreaterThanOrEqual(PAPER.back - 1e-9);
    }
  });

  it('카메라를 옮기는 동안 앞 구도에서 다음 구도로 이어지고, 자르면 바로 바뀐다', () => {
    const d = at(0);
    d.select(6, true);
    expect(d.gliding).toBe(true);
    expect(d.shot.lens).toBeCloseTo(50, 5);
    for (let i = 0; i < 30; i++) d.update(0.05, 1);
    expect(d.gliding).toBe(false);
    expect(d.shot.lens).toBeCloseTo(100, 5);
    d.select(4, false);
    expect(d.shot.lens).toBeCloseTo(28, 5);
  });

  it('손본 구도는 다녀와도 남고, 처음으로 되돌릴 수 있다', () => {
    const d = at(0);
    const start = d.goal();
    d.drag(-50, 40);
    d.shift(1, 0, 0.5);
    expect(d.goal().angle).toBeCloseTo(start.angle + 10, 5);
    d.select(1, false);
    expect(d.edited).toBe(false);
    d.select(0, false);
    expect(d.edited).toBe(true);
    d.reset();
    expect(d.goal()).toEqual(start);
  });

  it('얼굴 크기를 지키면 렌즈와 거리의 비가 그대로이고, 끄면 거리가 그대로다', () => {
    const d = at(0);
    const start = d.goal();
    for (let i = 0; i < 60; i++) d.zoom(-100);
    expect(d.goal().lens).toBeGreaterThan(start.lens);
    expect(d.goal().lens / d.goal().distance).toBeCloseTo(start.lens / start.distance, 4);
    d.reset();
    d.keepFace = false;
    d.zoom(-300);
    expect(d.goal().distance).toBeCloseTo(start.distance, 6);
  });

  it('어떻게 끌어도 카메라가 배경 종이나 벽을 뚫지 않는다', () => {
    const d = at(3);
    for (const [dx, dy, w] of [[-3000, 0, 9000], [3000, 900, 9000], [900, -900, 9000]]) {
      d.drag(dx, dy);
      d.dolly(w);
      const { position } = d.place(3);
      expect(position[0]).toBeGreaterThanOrEqual(CAMERA_AREA.minX - 1e-6);
      expect(position[2]).toBeGreaterThanOrEqual(CAMERA_AREA.minZ - 1e-6);
      expect(position[1]).toBeGreaterThan(0.1);
    }
    expect(farthest(0, [0, 1, 0])).toBeCloseTo(CAMERA_AREA.maxZ, 6);
  });

  it('머리가 큰 인물이면 물러서서 화면의 얼굴 크기를 지킨다', () => {
    const big = director({ ...subject, head: SUBJECT_GUESS.head * 1.5 });
    big.select(6, false);
    expect(big.goal().distance).toBeCloseTo(at(6).goal().distance * 1.5, 5);
    big.select(WHOLE, false);
    expect(big.goal().distance).toBeCloseTo(director().goal().distance, 5);
  });
});
