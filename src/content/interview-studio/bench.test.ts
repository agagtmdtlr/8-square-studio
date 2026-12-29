import { describe, expect, it } from 'vitest';
import { length, normalize, sub, type Vec3 } from '../../lib/math/math';
import { Bench, BACKDROP_LIMITS, lampOnRay, lampSpot, onLevel, pieceAt } from './bench';
import { colored, gelTint } from './color';
import { Director } from './director';
import { backdropPoint, CAMERA_AREA, cameraArea, hitsPaper, STILL, SUBJECT_GUESS } from './layout';
import { LAMPS, LightDesk, lampPanel, lampPosition, mixLights, type ModeName } from './lighting';
import { FRAME_ASPECT, rayThrough, shotView, type ShotName, type Subject } from './shots';
import { TUNED, tunedGel, tunedLight } from './tuning';

const subject: Subject = { eye: SUBJECT_GUESS.eye, head: SUBJECT_GUESS.head, hands: SUBJECT_GUESS.hands };
const { eye } = subject;

describe('인터뷰 스튜디오 직접 옮기기', () => {
  it('손대지 않으면 프리셋 조명 그대로이고, 손본 값은 그 모드에만 남는다', () => {
    const bench = new Bench();
    const preset = tunedLight('classic');
    expect(bench.dress('classic', preset)).toBe(preset);
    bench.editLamp('classic', 'key', { power: 3 });
    bench.editLamp('classic', 'key', { height: 2.5 });
    expect(bench.dress('classic', preset).lamps.key).toEqual({ ...preset.lamps.key, power: 3, height: 2.5 });
    expect(bench.dress('classic', preset).lamps.fill).toEqual(preset.lamps.fill);
    expect(bench.dress('window', tunedLight('window'))).toEqual(tunedLight('window'));
    bench.reset('classic');
    expect(bench.dress('classic', preset)).toBe(preset);
  });

  it('손으로 고른 등 색은 색 무드의 젤을 덮고, 새 무드를 고르면 비킨다. 다른 손본 값은 남는다', () => {
    const bench = new Bench();
    const mood = colored(tunedLight('classic'), tunedGel('blue'));
    const red: Vec3 = [1, 0.3, 0.2];
    bench.editLamp('classic', 'rim', { color: red, size: 1 });
    const seen = bench.dress('classic', mood);
    expect(seen.tint!.rim).toEqual(gelTint(red));
    expect(seen.tint!.back).toEqual(mood.tint!.back);
    bench.clearColors('classic');
    expect(bench.lampColor('classic', 'rim')).toBeNull();
    expect(bench.dress('classic', mood).tint!.rim).toEqual(mood.tint!.rim);
    expect(bench.dress('classic', mood).lamps.rim.size).toBe(1);
  });

  it('평면도에서 끈 자리에 등이 서고, 벽 밖으로는 나가지 않는다', () => {
    const preset = tunedLight('classic').lamps.key;
    const at = lampPosition({ ...preset, ...lampSpot(1.2, 0.8, eye) }, eye);
    expect(at[0]).toBeCloseTo(1.2, 5);
    expect(at[2]).toBeCloseTo(0.8, 5);
    for (const [x, z] of [[-99, 0], [99, 99], [0, -99]]) {
      const p = lampPosition({ ...preset, ...lampSpot(x, z, eye) }, eye);
      expect(p[0]).toBeGreaterThan(-3.1);
      expect(p[2]).toBeGreaterThan(-3);
      expect(length(sub([p[0], 0, p[2]], [eye[0], 0, eye[2]]))).toBeLessThanOrEqual(4 + 1e-6);
    }
  });

  it('평면도에서 등, 카메라, 배경 종이를 가려 잡고 빈 곳은 아무것도 잡지 않는다', () => {
    const setting = tunedLight('classic');
    const camera: Vec3 = [3, 1, 3];
    for (const name of LAMPS) {
      const [x, , z] = lampPosition(setting.lamps[name], eye);
      expect(pieceAt(x + 0.05, z, setting, eye, camera, STILL)).toBe(name);
    }
    expect(pieceAt(3.1, 3, setting, eye, camera, STILL)).toBe('camera');
    expect(pieceAt(3.1, 3, setting, eye, null, STILL)).toBeNull();
    const moved = { x: 0.5, z: 0.5, turn: 10 };
    const [x, , z] = backdropPoint([1.6, 0, -2], moved);
    expect(pieceAt(x, z, setting, eye, null, moved)).toBe('backdrop');
    expect(pieceAt(0.9, 1.4, setting, eye, camera, STILL)).toBeNull();
  });

  it('화면에 보이는 등을 시선으로 잡고, 끈 등은 잡지 않는다', () => {
    const setting = tunedLight('classic');
    const origin: Vec3 = [4, 3, 4];
    const to = normalize(sub(lampPosition(setting.lamps.key, eye), origin));
    expect(lampOnRay(origin, to, setting, eye)).toBe('key');
    expect(lampOnRay(origin, [0, 1, 0], setting, eye)).toBeNull();
    const off = { ...setting, lamps: { ...setting.lamps, key: { ...setting.lamps.key, power: 0 } } };
    expect(lampOnRay(origin, to, off, eye)).not.toBe('key');
    // 잡은 높이의 수평면에서 등이 있던 자리로 돌아온다
    const at = onLevel(origin, to, setting.lamps.key.height)!;
    expect(length(sub(at, lampPosition(setting.lamps.key, eye)))).toBeLessThan(1e-6);
    expect(onLevel(origin, [1, 0, 0], 1)).toBeNull();
  });

  it('배경을 옮기면 배경등이 따라 겨누고 카메라가 설 곳도 옮겨 간다. 옮긴 양은 범위 안이다', () => {
    const bench = new Bench();
    bench.editBackdrop({ x: 9, z: 0.5, turn: -90 });
    expect(bench.backdrop).toEqual({ x: BACKDROP_LIMITS.x[1], z: 0.5, turn: BACKDROP_LIMITS.turn[0] });
    const { back, key } = tunedLight('classic').lamps;
    expect(lampPanel('back', back, eye, 4600, [1, 1, 1], bench.backdrop).normal).not.toEqual(lampPanel('back', back, eye, 4600).normal);
    expect(lampPanel('key', key, eye, 4600, [1, 1, 1], bench.backdrop)).toEqual(lampPanel('key', key, eye, 4600));
    expect(cameraArea(bench.backdrop).minZ).toBeCloseTo(CAMERA_AREA.minZ + 0.5, 6);
  });

  it('카메라를 바닥의 한 자리로 옮기면 거기 서고, 되돌리면 프리셋이다', () => {
    const director = new Director((name: ShotName) => TUNED[name], () => subject);
    director.select(0, false);
    const before = director.goal();
    director.moveTo(1.5, 2);
    const { position } = director.place(0);
    expect(position[0]).toBeCloseTo(1.5, 5);
    expect(position[2]).toBeCloseTo(2, 5);
    expect(director.goal().lens).toBe(before.lens);
    director.set({ lens: 70 });
    expect(director.goal().lens).toBe(70);
    director.reset();
    expect(director.goal()).toEqual(before);
  });

  it('화면 가운데를 지나는 시선은 겨누는 쪽이고, 배경에 닿는다', () => {
    const director = new Director((name: ShotName) => TUNED[name], () => subject);
    director.select(0, false);
    const view = shotView(director.goal(), director.anchor, eye[1], FRAME_ASPECT, 0.1, 30);
    const ahead = normalize(sub(view.target, view.position));
    rayThrough(view, FRAME_ASPECT, 0, 0).forEach((v, k) => expect(v).toBeCloseTo(ahead[k], 6));
    expect(hitsPaper(view.position, rayThrough(view, FRAME_ASPECT, -0.8, 0.5))).toBe(true);
  });

  it('손으로 옮기는 동안은 등이 바로 따라오고, 가까운 쪽으로 돈다', () => {
    const bench = new Bench();
    const desk = new LightDesk((name: ModeName) => tunedLight(name), (s, mode) => bench.dress(mode, s));
    bench.editLamp('classic', 'key', { power: 5 });
    desk.hold();
    for (let i = 0; i < 12; i++) desk.update(1 / 60, 4, false);
    expect(desk.now.lamps.key.power).toBeGreaterThan(4.9);
    const a = tunedLight('classic');
    const b = { ...a, lamps: { ...a.lamps, rim: { ...a.lamps.rim, angle: -170 } } };
    expect(mixLights(a, b, 0.5).lamps.rim.angle).toBeCloseTo((a.lamps.rim.angle + 190) / 2, 6);
  });
});
