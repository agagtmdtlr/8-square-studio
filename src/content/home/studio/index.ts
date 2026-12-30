import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../../runtime/content';
import type { CameraView, FrameView } from '../../../runtime/frame';
import { PATTERN_IDS, type PatternId, type Pointer } from './patterns';
import { buildStudioPage } from './page';
import '@fontsource/archivo-black/400.css';
import '@fontsource/black-han-sans/korean-400.css';
import '@fontsource/black-han-sans/latin-400.css';
import './studio.css';

/** 그림 코드 (`preload`가 받는다) */
let gpu: typeof import('./gridGpuScene') | null = null;

/** 주소의 `?pattern=`: 첫 화면 격자 패턴 (wave, twist, bounce). 없으면 wave */
export function patternFromSearch(search: string): PatternId {
  const value = new URLSearchParams(search).get('pattern');
  return PATTERN_IDS.find((id) => id === value) ?? 'wave';
}

/**
 * 8 Square Studio 홈 (docs/content/home/studio.md): 회사 홈페이지를 겸하는 새 메인 시안.
 * 첫 화면은 8×8 입체 격자가 물결처럼 움직이고 마우스에 반응하며(WebGPU, 공용 PBR·해 그림자), 아래는 Games, Web Works 그리드, About, Contact.
 * `?content=studio`로 열고, 진입 콘텐츠 `home`은 그대로다. WebGPU가 없으면 CSS 도형 정물을 둔다.
 */
export const studioContent: ContentDefinition = {
  id: 'studio',
  graphics: { antialias: true, powerPreference: 'default', optional: true },
  async preload() {
    if (!gpu) gpu = await import('./gridGpuScene');
  },
  create(ctx: RuntimeContext): ContentInstance {
    const render = ctx.graphics.renderContext;
    let pattern = patternFromSearch(window.location.search);
    const root = document.createElement('main');
    root.id = 'studio';
    document.body.append(root);
    document.documentElement.classList.add('is-studio');
    root.append(buildStudioPage(!render, pattern, (id) => (pattern = id)));
    ctx.own(() => {
      root.remove();
      document.documentElement.classList.remove('is-studio');
    });
    ctx.session.start();
    if (!render || !gpu) return { update: () => undefined, render: (): FrameView => FALLBACK_VIEW };

    const scene = new gpu.GridGpuScene(render);
    let view: FrameView = scene.view(1.6);
    // 마우스: 화면 점에서 바닥(y = 0)으로 쏜 광선이 닿는 격자 좌표
    let pointer: { x: number; z: number } | null = null;
    let strength = 0;
    const onMove = (e: PointerEvent): void => {
      const rect = ctx.canvas.getBoundingClientRect();
      pointer = groundPoint(view.camera, ((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2, rect.width / rect.height, gpu!.GridGpuScene.pitch);
    };
    window.addEventListener('pointermove', onMove);
    ctx.own(() => window.removeEventListener('pointermove', onMove));
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    return {
      update(seconds) {
        const t = calm ? 0 : performance.now() / 1000;
        strength += ((pointer ? 1 : 0) - strength) * Math.min(1, seconds * 6);
        const p: Pointer | null = pointer ? { ...pointer, strength } : null;
        scene.sync(pattern, t, p);
        view = scene.view(ctx.canvas.clientWidth / Math.max(1, ctx.canvas.clientHeight));
      },
      render: () => view,
    };
  },
};

/** 그릴 것이 없을 때의 카메라와 빛 */
const FALLBACK_VIEW: FrameView = {
  camera: { position: [0, 0, 3], target: [0, 0, 0], up: [0, 1, 0], fovY: 0.8, near: 0.1, far: 10 },
  environment: { lightDirection: [0, 1, 0], lightColor: [1, 1, 1], skyColor: [1, 1, 1], groundColor: [0.9, 0.9, 0.9], background: [0.94, 0.91, 0.86] },
};

/** 화면 점(NDC)에서 쏜 광선이 바닥에 닿는 점을 격자 좌표(0~8)로. 바닥에 안 닿으면 null */
export function groundPoint(camera: CameraView, ndcX: number, ndcY: number, aspect: number, pitch: number): { x: number; z: number } | null {
  const sub = (a: readonly number[], b: readonly number[]) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const norm = (v: number[]) => {
    const l = Math.hypot(v[0], v[1], v[2]);
    return [v[0] / l, v[1] / l, v[2] / l];
  };
  const cross = (a: number[], b: number[]) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
  const forward = norm(sub(camera.target, camera.position));
  const right = norm(cross(forward, [...camera.up]));
  const up = cross(right, forward);
  const h = Math.tan(camera.fovY / 2);
  const dir = [0, 1, 2].map((k) => forward[k] + right[k] * ndcX * h * aspect + up[k] * ndcY * h);
  if (dir[1] >= -1e-4) return null;
  const s = -camera.position[1] / dir[1];
  const x = camera.position[0] + dir[0] * s;
  const z = camera.position[2] + dir[2] * s;
  return { x: x / pitch + 4, z: z / pitch + 4 };
}
