import { boxGeometry, sphereGeometry, type Geometry } from '../../../lib/geometry';
import { quatFromEuler, quatMultiply, quatRotateVec3, type Quat, type Vec3 } from '../../../lib/math/math';
import type { MaterialType, RenderContext } from '../../../lib/render';
import { InstanceSet, Material, type Scene } from '../../../lib/scene';
import type { CameraView } from '../../../runtime/frame';
import { BLOCK_MATERIAL } from './blockMaterial';
import { cellNoise } from './field';

/**
 * 블록 밭 위에 큐브를 쌓아 세운 회사 이름과, 그 사이에 껴 있는 회사 캐릭터 (시안, 주소에 `?title=blocks`일 때만).
 * 글자는 +z를 보고 +x로 이어지므로 비스듬히 내려다보는 카메라에서 대각선으로 놓인다.
 */

const GLYPHS: Readonly<Record<string, string>> = {
  '8': '1111 1001 1111 1001 1111', S: '1111 1000 1111 0001 1111', Q: '11110 10010 10010 10110 11111', U: '1001 1001 1001 1001 1111', A: '1111 1001 1111 1001 1001',
  R: '1110 1010 1111 1001 1001', E: '1111 1000 1110 1000 1111', T: '11111 00100 00100 00100 00100', D: '1110 1001 1001 1001 1110', I: '111 010 010 010 111', O: '1111 1001 1001 1001 1111',
};

interface Line { readonly text: string; readonly size: number; readonly x: number; readonly z: number }
/** 줄마다의 글자, 큐브 한 변, 가운데 자리 */
const LINES: readonly Line[] = [
  { text: '8 SQUARE', size: 0.42, x: -0.35, z: -1.3 },
  { text: 'STUDIO', size: 0.3, x: -1.5, z: 2.2 },
];
/** 글자가 서는 높이. 글자 둘레의 블록은 이 높이로 고르게 가라앉는다 */
export const TITLE_LEVEL = 0.9;
/** 껴 있는 캐릭터: 첫 줄 U(5번째 글자)의 두 기둥 사이 */
const STUCK = { letter: 4, column: 1.5, row: 3.35, size: 1.88, lean: 0.105, out: 0.35 };

const width = (text: string): number => [...text].reduce((w, ch) => w + (ch === ' ' ? 2 : GLYPHS[ch].indexOf(' ') + 1.15), -1.15);

/** 글자를 볼 때의 카메라: 밭 카메라보다 덜 돌고 덜 내려다봐 글자가 읽힌다 */
export const TITLE_CAMERA: CameraView = { position: [6.4, 12.6, 14.6], target: [0, 1.1, 0.2], up: [0, 1, 0], fovY: 0.56, near: 1, far: 90 };

/** 자리 (x, z)의 블록이 글자 받침으로 고르게 되는 정도 (0~1) */
export function titleCalm(x: number, z: number): number {
  let calm = 0;
  for (const line of LINES) {
    const dx = Math.max(0, Math.abs(x - line.x) - (width(line.text) * line.size) / 2);
    const dz = Math.max(0, Math.abs(z - line.z) - 0.4);
    const t = Math.min(1, Math.max(0, (Math.hypot(dx, dz) - 0.7) / 2.2));
    calm = Math.max(calm, 1 - t * t * (3 - 2 * t));
  }
  return calm;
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

/** 글자와 캐릭터를 장면에 더한다 */
export function addTitle(render: RenderContext, scene: Scene): InstanceSet[] {
  render.materials.register(MASCOT_MATERIAL);
  const shape = boxGeometry({ widthSegments: 7, heightSegments: 7, depthSegments: 7 });
  roundCorners(shape, 0.06);
  shape.label = 'studio letter block';
  const ink = new Material(BLOCK_MATERIAL.name, {}, 'studio letter').set('base', [0.3, 0.275, 0.245]).set('strength', 0);
  const letters = new InstanceSet(shape, ink, ['instanceMatrix', 'instanceData', 'instanceTag'], 256, 'title');
  const tag = letters.offsetOf('instanceTag');
  let count = 0;
  let stuck: { at: Vec3; size: number } | null = null;
  for (const line of LINES) {
    const all = width(line.text);
    let x = 0;
    [...line.text].forEach((ch, index) => {
      if (ch === ' ') return void (x += 2);
      const rows = GLYPHS[ch].split(' ');
      const place = (column: number, row: number): Vec3 => [line.x + (x + column - (all - 1) / 2) * 1.02 * line.size, TITLE_LEVEL + (row + 0.5) * line.size, line.z];
      rows.forEach((row, r) =>
        [...row].forEach((on, c) => {
          if (on !== '1') return;
          const [px, py, pz] = place(c, rows.length - 1 - r);
          const turn = (cellNoise(count, 7) - 0.5) * 0.06;
          letters.setCount(count + 1).setMatrix(count, [px, py, pz + (cellNoise(count, 9) - 0.5) * 0.06 * line.size], quatFromEuler(0, turn, 0), line.size);
          letters.setData(count, [-99, -99, -99, -99]);
          letters.data[count * letters.stride + tag] = py;
          letters.data[count * letters.stride + tag + 1] = 0;
          count++;
        }),
      );
      if (line === LINES[0] && index === STUCK.letter) {
        const [px, py, pz] = place(STUCK.column, STUCK.row);
        stuck = { at: [px, py, pz + STUCK.out * line.size], size: STUCK.size * line.size };
      }
      x += rows[0].length + 1.15;
    });
  }
  const jelly = new Material(MASCOT_MATERIAL.name, {}, 'studio mascot');
  const body = new InstanceSet(mascotBody(), jelly, ['instanceMatrix', 'instanceTag'], 1, 'mascot');
  const eyes = new InstanceSet(sphereGeometry({ widthSegments: 40, heightSegments: 24 }), jelly, ['instanceMatrix', 'instanceTag'], 6, 'mascot eyes');
  const turn: Quat = quatMultiply(quatFromEuler(0, 0, STUCK.lean), quatFromEuler(0, 0, 0));
  const { at, size } = stuck!;
  body.setCount(1).setMatrix(0, at, turn, size);
  eyes.setCount(6);
  // 눈: 가운데, 눈동자가 가운데로 몰린 만큼 (한 변 1 기준)
  [[-0.2, 0.027], [0.18, -0.037]].forEach(([ex, look], e) => {
    const parts: readonly [Vec3, Vec3][] = [
      [[ex, 0.075, 0.494], [0.122, 0.1385, 0.045]],
      [[ex + look, 0.071, 0.519], [0.065, 0.088, 0.0215]],
      [[ex + look + 0.025, 0.109, 0.533], [0.021, 0.025, 0.0125]],
    ];
    parts.forEach(([offset, scale], part) => {
      const o = quatRotateVec3(turn, offset);
      const i = e * 3 + part;
      eyes.setMatrix(i, [at[0] + o[0] * size, at[1] + o[1] * size, at[2] + o[2] * size], turn, [scale[0] * size, scale[1] * size, scale[2] * size]);
      eyes.data[i * eyes.stride + eyes.offsetOf('instanceTag')] = part + 1;
    });
  });
  const sets = [letters, body, eyes];
  for (const set of sets) {
    set.castShadow = set.receiveShadow = true;
    set.markChanged();
    scene.add(set);
  }
  return sets;
}

/** 칸을 나눈 상자의 모서리를 둥글린다 */
function roundCorners(g: Geometry, r: number): void {
  const p = g.attribute('position').array;
  const normal = g.attribute('normal').array;
  const k = 0.5 - r;
  for (let i = 0; i < p.length; i += 3) {
    const at = [0, 1, 2].map((a) => { const s = Math.min(1, Math.abs(p[i + a]) * 2); return Math.sign(p[i + a]) * 0.5 * (1 - (1 - s) ** 2.2); });
    const core = at.map((v) => Math.min(k, Math.max(-k, v)));
    const d = at.map((v, a) => v - core[a]);
    const l = Math.hypot(...d) || 1;
    for (let a = 0; a < 3; a++) { p[i + a] = core[a] + (d[a] / l) * r; normal[i + a] = d[a] / l; }
  }
}
