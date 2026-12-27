import { quatNlerp, type Quat } from '../math';
import type { Node } from '../scene';
import { readAccessor, type GltfDocument, type GltfScene } from './glb';

/**
 * glTF 동작 읽기와 틀기 (docs/lib/gltf.md "동작"). `readAnimations`가 채널을 값 배열로 꺼내고, `bindAnimation`이 지은 장면의 노드·셰이프 키에 잇는다.
 * 시각은 부르는 쪽이 정한다: `pose(초)`는 그 때의 자세를 노드 자리·회전·크기와 셰이프 키 무게에 적기만 한다 (되풀이·차례·섞기는 콘텐츠 몫).
 * 보간은 LINEAR(회전은 짧은 호 정규화 선형)와 STEP만 읽는다. CUBICSPLINE 채널은 건너뛰고 `skipped`에 적는다. DOM과 GPU를 쓰지 않는다.
 */

export type GltfAnimationPath = 'translation' | 'rotation' | 'scale' | 'weights';

/** 채널 하나: 노드 하나의 한 값이 시각마다 어떻게 되는지 */
export interface GltfAnimationChannel {
  /** glTF 노드 번호 */
  readonly node: number;
  readonly path: GltfAnimationPath;
  /** 열쇠 시각 (초, 커지는 차례) */
  readonly times: Float32Array;
  /** 열쇠마다 `size`개씩 */
  readonly values: Float32Array;
  readonly size: number;
  readonly step: boolean;
}

export interface GltfAnimation {
  readonly name: string;
  /** 마지막 열쇠 시각 (초) */
  readonly duration: number;
  readonly channels: readonly GltfAnimationChannel[];
  readonly skipped: readonly string[];
}

/** 지은 장면에 이은 동작 */
export interface GltfClip {
  readonly name: string;
  readonly duration: number;
  /** `seconds` 때의 자세를 적는다 (범위 밖이면 끝 자세). `weight`가 1보다 작으면 지금 자세에서 그 몫만큼만 다가간다 (동작을 갈아탈 때) */
  pose(seconds: number, weight?: number): void;
}

const PATHS: ReadonlySet<string> = new Set<GltfAnimationPath>(['translation', 'rotation', 'scale', 'weights']);

export function readAnimations(doc: GltfDocument): GltfAnimation[] {
  return (doc.json.animations ?? []).map((animation, index) => {
    const name = animation.name ?? `animation ${index}`;
    const skipped: string[] = [];
    const channels: GltfAnimationChannel[] = [];
    // 채널들이 같은 시각 접근자를 나눠 쓴다
    const floats = new Map<number, Float32Array>();
    const read = (accessor: number): Float32Array => {
      let array = floats.get(accessor);
      if (!array) {
        const found = readAccessor(doc, accessor).array;
        floats.set(accessor, (array = found instanceof Float32Array ? found : Float32Array.from(found)));
      }
      return array;
    };
    for (const { sampler: s, target } of animation.channels) {
      const sampler = animation.samplers[s];
      if (!sampler || target.node === undefined || !PATHS.has(target.path)) {
        skipped.push(`${name}: 모르는 채널 (${target.path})`);
        continue;
      }
      if (sampler.interpolation === 'CUBICSPLINE') {
        skipped.push(`${name}: CUBICSPLINE 채널 (노드 ${target.node} ${target.path})`);
        continue;
      }
      const times = read(sampler.input);
      const values = read(sampler.output);
      if (times.length === 0) continue;
      channels.push({ node: target.node, path: target.path as GltfAnimationPath, times, values, size: values.length / times.length, step: sampler.interpolation === 'STEP' });
    }
    return { name, duration: channels.reduce((end, c) => Math.max(end, c.times[c.times.length - 1]), 0), channels, skipped };
  });
}

/** `seconds`가 드는 두 열쇠의 앞 번호와 그 사이 몫 (0~1). 범위 밖이면 끝 열쇠 */
export function keyAt(times: ArrayLike<number>, seconds: number): { readonly key: number; readonly mix: number } {
  const last = times.length - 1;
  if (!(seconds > times[0])) return { key: 0, mix: 0 };
  if (seconds >= times[last]) return { key: last, mix: 0 };
  let low = 0;
  let high = last;
  while (high - low > 1) {
    const middle = (low + high) >> 1;
    if (times[middle] <= seconds) low = middle;
    else high = middle;
  }
  return { key: low, mix: (seconds - times[low]) / (times[high] - times[low]) };
}

/** 동작을 지은 장면에 잇는다. 장면에 없는 노드의 채널은 뺀다 */
export function bindAnimation(animation: GltfAnimation, scene: GltfScene): GltfClip {
  const tracks: ((seconds: number, weight: number) => void)[] = [];
  for (const channel of animation.channels) {
    const node = scene.nodes.get(channel.node);
    if (!node) continue;
    const value = new Float32Array(channel.size);
    const sample = (seconds: number): Float32Array => {
      const { key, mix } = keyAt(channel.times, seconds);
      const { values, size } = channel;
      const at = key * size;
      if (mix === 0 || channel.step) for (let i = 0; i < size; i++) value[i] = values[at + i];
      else if (channel.path === 'rotation') value.set(quatNlerp(quatAt(values, at), quatAt(values, at + size), mix));
      else for (let i = 0; i < size; i++) value[i] = values[at + i] + (values[at + size + i] - values[at + i]) * mix;
      return value;
    };
    if (channel.path === 'weights') {
      // 메시 하나가 프리미티브 여럿이면 셰이프 키 묶음도 여럿이다
      const morphs = scene.parts.flatMap((part) => (part.morphs && part.mesh.parent === node ? [part.morphs] : []));
      if (morphs.length === 0) continue;
      tracks.push((seconds, weight) => {
        const next = sample(seconds);
        if (weight < 1) {
          const now = morphs[0].influences;
          for (let i = 0; i < next.length; i++) next[i] = now[i] + (next[i] - now[i]) * weight;
        }
        for (const morph of morphs) morph.apply(next);
      });
    } else tracks.push((seconds, weight) => poseNode(node, channel.path, sample(seconds), weight));
  }
  return {
    name: animation.name,
    duration: animation.duration,
    pose(seconds, weight = 1) {
      for (const track of tracks) track(seconds, weight);
    },
  };
}

const quatAt = (values: ArrayLike<number>, at: number): Quat => [values[at], values[at + 1], values[at + 2], values[at + 3]];

function poseNode(node: Node, path: GltfAnimationPath, v: ArrayLike<number>, weight: number): void {
  if (path === 'rotation') {
    node.setQuaternion(weight < 1 ? quatNlerp(node.quaternion, quatAt(v, 0), weight) : quatAt(v, 0));
    return;
  }
  const now = path === 'translation' ? node.position : node.scale;
  const mixed = (i: number) => (weight < 1 ? now[i] + (v[i] - now[i]) * weight : v[i]);
  const [x, y, z] = [mixed(0), mixed(1), mixed(2)];
  if (path === 'translation') node.setPosition(x, y, z);
  else node.setScale(x, y, z);
}
