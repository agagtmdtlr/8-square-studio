import { boxGeometry, roundedBoxGeometry, sphereGeometry, type Geometry } from '../../../lib/geometry';
import type { Quat, Vec3 } from '../../../lib/math/math';
import type { MaterialType, RenderContext } from '../../../lib/render';
import { InstanceSet, Material, type Scene } from '../../../lib/scene';
import type { CameraView } from '../../../runtime/frame';
import { BLOCK_MATERIAL } from './blockMaterial';
import { BLOCK } from './field';

/**
 * 블록 밭 위에 바닥과 같은 크기의 큐브를 쌓아 세운 회사 이름 (2026-12-31 사용자 결정: 두 줄, STUDIO는 뺀다). 큐브 한 칸은 회사 캐릭터다.
 * 글자는 +z를 보고 +x로 이어지므로 비스듬히 내려다보는 카메라에서 대각선으로 놓인다. 큐브는 바닥 칸에 맞춰 선다.
 */

/** 줄마다의 글자와 놓이는 자리 (왼쪽 끝 칸, 앞뒤 칸). 앞줄이 뒷줄을 가리지 않게 띄운다 */
interface Line { readonly text: string; readonly x: number; readonly z: number }
/** 가로 화면은 두 줄, 세로 화면(휴대폰)은 글자가 작아지지 않게 세 줄 */
export type TitleShape = 'wide' | 'tall';
export const titleShape = (aspect: number): TitleShape => (aspect < 1.2 ? 'tall' : 'wide');
const LINES: Readonly<Record<TitleShape, readonly Line[]>> = {
  wide: [{ text: '8', x: -13, z: -10 }, { text: 'SQUARE', x: -12, z: 0 }],
  tall: [{ text: '8', x: -11, z: -11 }, { text: 'SQU', x: -6, z: 0 }, { text: 'ARE', x: -1, z: 11 }],
};
const GLYPHS: Readonly<Record<string, string>> = {
  '8': '111 101 111 101 111', S: '111 100 111 001 111', Q: '1110 1010 1010 1010 1111', U: '101 101 101 101 111',
  A: '111 101 111 101 101', R: '111 101 110 101 101', E: '111 100 110 100 111',
};
/** 글자가 서는 높이. 글자 둘레의 블록은 이 높이로 고르게 가라앉는다 */
export const TITLE_LEVEL = 0.9;
/** 캐릭터가 대신하는 칸 (SQUARE의 U, 오른쪽 기둥 꼭대기) */
const MASCOT = { letter: 'U', column: 2, row: 0 };

interface Cell { readonly x: number; readonly y: number; readonly z: number; readonly mascot: boolean }
/** 글자를 이루는 칸 (바닥 칸 번호, 아래부터 0층) */
export function titleCells(shape: TitleShape): Cell[] {
  const cells: Cell[] = [];
  for (const line of LINES[shape]) {
    let x: number = line.x;
    for (const ch of line.text) {
      const rows = GLYPHS[ch].split(' ');
      rows.forEach((row, r) => [...row].forEach((on, c) => {
        if (on === '1') cells.push({ x: x + c, y: rows.length - 1 - r, z: line.z, mascot: ch === MASCOT.letter && c === MASCOT.column && r === MASCOT.row });
      }));
      x += rows[0].length + 1;
    }
  }
  return cells;
}

/** 줄마다 큐브가 놓인 범위 */
const spansOf = (shape: TitleShape): { z: number; x0: number; x1: number }[] => LINES[shape].map(({ z }) => {
  const xs = titleCells(shape).filter((cell) => cell.z === z).map((cell) => cell.x);
  return { z, x0: Math.min(...xs) - 0.5, x1: Math.max(...xs) + 0.5 };
});
const SPANS = { wide: spansOf('wide'), tall: spansOf('tall') };

/** 보는 점 */
const TARGETS: Readonly<Record<TitleShape, Vec3>> = { wide: [-0.4, 0.9, -5.6], tall: [-0.3, 1.6, 0.6] };
/** 16:9에서 글자가 화면에 차는 자리 (보는 점에서 잰 카메라 위치) */
const AWAY: Vec3 = [11.4, 21.1, 26.6];

/** 글자를 비스듬히 내려다보는 카메라. 좁은 창에서는 글자가 잘리지 않게 물러선다. 땅끝이 보이지 않아 블록이 화면을 가득 채운다 */
export function titleCamera(aspect: number): CameraView {
  const shape = titleShape(aspect);
  const back = shape === 'wide' ? Math.max(1, 1.74 / aspect) : Math.min(2, Math.max(1.25, 0.72 / aspect));
  const target = TARGETS[shape];
  return { position: [target[0] + AWAY[0] * back, target[1] + AWAY[1] * back, target[2] + AWAY[2] * back], target, up: [0, 1, 0], fovY: 0.56, near: 1, far: 160 };
}

/** 자리 (x, z)의 블록이 글자 받침으로 고르게 되는 정도 (0~1) */
export function titleCalm(shape: TitleShape, x: number, z: number): number {
  const away = Math.min(...SPANS[shape].map((s) => Math.hypot(Math.max(0, s.x0 - x, x - s.x1), Math.max(0, Math.abs(z - s.z) - 0.5))));
  const t = Math.min(1, Math.max(0, (away - 1) / 4));
  return 1 - t * t * (3 - 2 * t);
}

/** 모서리가 둥글고 옆·위아래 가운데가 살짝 눌린 몸 (한 변 1) */
function mascotBody(): Geometry {
  const n = 24;
  const g = boxGeometry({ widthSegments: n, heightSegments: n, depthSegments: n });
  const p = g.attribute('position').array;
  const normal = g.attribute('normal').array;
  const r = 0.072;
  const k = 0.5 - r;
  const bow = (t: number): number => Math.max(0, 1 - 4 * t * t);
  for (let i = 0; i < p.length; i += 3) {
    const at = [0, 1, 2].map((a) => { const s = Math.min(1, Math.abs(p[i + a]) * 2); return Math.sign(p[i + a]) * 0.5 * (1 - (1 - s) ** 1.4); });
    const core = at.map((v) => Math.min(k, Math.max(-k, v)));
    const d = at.map((v, a) => v - core[a]);
    const l = Math.hypot(...d) || 1;
    const [x, y, z] = core.map((v, a) => v + (d[a] / l) * r);
    const edge = 0.3 + 0.7 * bow(z);
    p[i] = x - Math.sign(x) * Math.abs(2 * x) ** 3 * 0.05 * bow(y) * edge;
    p[i + 1] = y - Math.sign(y) * Math.abs(2 * y) ** 3 * 0.05 * bow(x) * edge;
    p[i + 2] = z;
    for (let a = 0; a < 3; a++) normal[i + a] = d[a] / l;
  }
  g.label = 'studio mascot';
  return g;
}

/** 캐릭터의 재질: 연기 낀 반투명 젤리처럼 보이게 칠한다 (굴절은 하지 않는다). `instanceTag.x` = 0 몸, 1 흰자, 2 눈동자, 3 반사점 */
const MASCOT_MATERIAL: MaterialType = {
  name: 'studio.mascot',
  params: [],
  vertex: ['position', 'normal'],
  shader: /* wgsl */ `#import color, noise

struct VertexOut {
  @builtin(position) clip: vec4f,
  @location(0) world: vec3f,
  @location(1) normal: vec3f,
  @location(2) local: vec3f,
  @location(3) face: vec3f,
  @location(4) @interpolate(flat) part: f32,
}

@vertex
fn vs(v: VertexIn) -> VertexOut {
  let world = modelMatrix(v) * vec4f(v.position, 1.0);
  var out: VertexOut;
  out.clip = frame.viewProjection * world;
  out.world = world.xyz;
  out.normal = normalMatrix(v) * vertexNormal(v);
  out.local = v.position;
  out.face = v.normal;
  out.part = instanceTag(v).x;
  return out;
}

fn panel(p: vec2f, half: f32, r: f32) -> f32 {
  let q = abs(p) - vec2f(half - r);
  return length(max(q, vec2f(0.0))) + min(max(q.x, q.y), 0.0) - r;
}

@fragment
fn fs(input: VertexOut) -> @location(0) vec4f {
  let n = normalize(input.normal);
  let toLight = normalize(frame.lightDirection);
  let toCamera = normalize(frame.cameraPosition - input.world);
  let sun = max(dot(n, toLight), 0.0) * receivedShadow(input.world, n);
  let sky = mix(frame.groundColor, frame.skyColor, n.y * 0.5 + 0.5);
  let shine = pow(max(dot(n, normalize(toLight + toCamera)), 0.0), 40.0);
  let light = frame.lightColor * sun + sky;
  if (input.part > 2.5) { return vec4f(1.0, 1.0, 1.0, 1.0); }
  if (input.part > 1.5) { return vec4f(outputFromLinear(vec3f(0.006) + shine * 0.12), 1.0); }
  if (input.part > 0.5) { return vec4f(outputFromLinear(vec3f(0.86, 0.85, 0.82) * (light * 0.55 + 0.42) + shine * 0.1), 1.0); }

  let p = input.local;
  let cloud = valueNoise3(vec3f(p.x * 5.0, p.y * 2.2, p.z * 5.0) + 3.0) - 0.5;
  let smoke = vec3f(0.2, 0.185, 0.165);
  let dark = vec3f(0.026, 0.024, 0.022);
  // 앞: 짙은 테두리 안에 속이 비치는 면. 왼쪽과 아래는 안쪽 벽이 겹쳐 어둡다
  let d = panel(p.xy, 0.415, 0.06);
  let inner = 1.0 - 0.3 * smoothstep(-0.12, -0.4, p.x) - 0.42 * smoothstep(-0.12, -0.36, p.y);
  let lip = exp(-pow((d + 0.012) / 0.008, 2.0)) * 0.12;
  let front = mix(smoke * inner * (1.0 + cloud * 0.35) + lip, dark, smoothstep(-0.006, 0.008, d));
  // 옆·위: 앞 테두리 쪽이 짙고 뒤로 갈수록 빛이 비친다
  let depth = smoothstep(0.5, 0.2, p.z);
  let across = select(p.xz, p.zy, abs(input.face.x) > abs(input.face.y));
  let wall = 0.72 + 0.28 * smoothstep(0.03, -0.03, panel(across, 0.4, 0.06));
  let side = mix(dark * 1.6, smoke * 0.95 * wall * (1.0 + cloud * 0.4), depth);
  let body = mix(side, front, smoothstep(0.5, 0.85, input.face.z));
  let rim = pow(1.0 - max(dot(n, toCamera), 0.0), 3.0);
  let color = body * (light * 0.75 + 0.45) + sky * (0.035 + rim * 0.25) + frame.lightColor * shine * sun * 0.35;
  return vec4f(outputFromLinear(color), 1.0);
}`,
};

/** 큐브로 쌓은 회사 이름. `place`가 화면 꼴에 맞는 줄로 다시 세운다 */
export interface Title { readonly sets: readonly InstanceSet[]; place(shape: TitleShape): void }

/** 글자와 캐릭터를 장면에 더한다 */
export function addTitle(render: RenderContext, scene: Scene): Title {
  render.materials.register(MASCOT_MATERIAL);
  const shape = roundedBoxGeometry({ width: BLOCK, height: BLOCK, depth: BLOCK, segments: 2, radius: 0.03 });
  shape.label = 'studio letter block';
  const ink = new Material(BLOCK_MATERIAL.name, {}, 'studio letter').set('base', [0.3, 0.275, 0.245]).set('strength', 0);
  const count = titleCells('wide').length - 1;
  const letters = new InstanceSet(shape, ink, ['instanceMatrix', 'instanceData', 'instanceTag'], count, 'title');
  const tag = letters.offsetOf('instanceTag');
  const stack = (cells: readonly Cell[]): void => cells.forEach((cell, i) => {
    const y = TITLE_LEVEL + cell.y + 0.5;
    letters.setMatrix(i, [cell.x, y, cell.z], [0, 0, 0, 1], 1).setData(i, [-99, -99, -99, -99]);
    letters.data[i * letters.stride + tag] = y;
    letters.data[i * letters.stride + tag + 1] = 0;
  });
  const jelly = new Material(MASCOT_MATERIAL.name, {}, 'studio mascot');
  const body = new InstanceSet(mascotBody(), jelly, ['instanceMatrix', 'instanceTag'], 1, 'mascot');
  const eyes = new InstanceSet(sphereGeometry({ widthSegments: 40, heightSegments: 24 }), jelly, ['instanceMatrix', 'instanceTag'], 6, 'mascot eyes');
  const size = BLOCK;
  const turn: Quat = [0, 0, 0, 1];
  const seat = (home: Cell): void => {
    const at: Vec3 = [home.x, TITLE_LEVEL + home.y + 0.5, home.z];
    body.setMatrix(0, at, turn, size);
    // 눈: 가운데, 눈동자가 가운데로 몰린 만큼 (한 변 1 기준)
    [[-0.2, 0.027], [0.18, -0.037]].forEach(([ex, look], e) => {
      const parts: readonly [Vec3, Vec3][] = [
        [[ex, 0.075, 0.494], [0.122, 0.1385, 0.045]],
        [[ex + look, 0.071, 0.519], [0.065, 0.088, 0.0215]],
        [[ex + look + 0.025, 0.109, 0.533], [0.021, 0.025, 0.0125]],
      ];
      parts.forEach(([offset, scale], part) => {
        const o = offset;
        const i = e * 3 + part;
        eyes.setMatrix(i, [at[0] + o[0] * size, at[1] + o[1] * size, at[2] + o[2] * size], turn, [scale[0] * size, scale[1] * size, scale[2] * size]);
        eyes.data[i * eyes.stride + eyes.offsetOf('instanceTag')] = part + 1;
      });
    });
  };
  letters.setCount(count);
  body.setCount(1);
  eyes.setCount(6);
  const sets = [letters, body, eyes];
  for (const set of sets) {
    set.castShadow = set.receiveShadow = true;
    scene.add(set);
  }
  return {
    sets,
    place(shape) {
      const cells = titleCells(shape);
      stack(cells.filter((cell) => !cell.mascot));
      seat(cells.find((cell) => cell.mascot)!);
      for (const set of sets) set.markChanged();
    },
  };
}
