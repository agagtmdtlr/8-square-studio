import { installContentFrame } from '../../../lib/contentFrame/overlay';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../../runtime/content';
import type { FrameView } from '../../../runtime/frame';
import { BlockField, planePoint, visibleRange, type Point } from './field';
import type { Tone } from './fieldGpuScene';
import { createCredits } from '../credits';
import { buildStudioPage } from './page';
import '@fontsource/archivo-black/400.css';
import '@fontsource/black-han-sans/korean-400.css';
import '@fontsource/black-han-sans/latin-400.css';
import './studio.css';

/** 그림 코드 (`preload`가 받는다) */
let gpu: typeof import('./fieldGpuScene') | null = null;

/** 주소의 `?tone=`: 첫 화면의 밝기 (없으면 밝은 점토, `dark`면 어두운 점토. 2026-12-30 사용자 결정: 밝은 쪽) */
export const toneFromSearch = (search: string): Tone => (new URLSearchParams(search).get('tone') === 'dark' ? 'dark' : 'light');

/**
 * 8 Square Studio 홈 (docs/content/home/studio.md): 회사 홈페이지를 겸하는 메인 페이지(진입 콘텐츠, 2026-12-30 사용자 승인).
 * 첫 화면은 한 재질의 블록이 끝없이 이어진 밭이 물결치고 틈으로 빛이 새며 마우스에 반응한다(WebGPU). 아래는 Games, Web Works 그리드.
 * 작품은 페이지를 옮기지 않고 콘텐츠 틀로 위에 띄우고, 덮인 동안 그리기와 영상을 쉰다. WebGPU가 없으면 CSS 도형 정물을 둔다.
 */
export const studioContent: ContentDefinition = {
  id: 'studio',
  graphics: { antialias: true, powerPreference: 'default', optional: true },
  async preload() {
    if (!gpu) gpu = await import('./fieldGpuScene');
  },
  create(ctx: RuntimeContext): ContentInstance {
    const render = ctx.graphics.renderContext;
    const tone = toneFromSearch(window.location.search);
    const root = document.createElement('main');
    root.id = 'studio';
    document.body.append(root);
    document.documentElement.classList.add('is-studio');
    root.dataset.tone = render ? tone : 'light';
    // 시안: 회사 이름을 큐브 글자로 밭 위에 세운다 (`?title=blocks`)
    const titled = render !== null && new URLSearchParams(window.location.search).get('title') === 'blocks';
    root.classList.toggle('st-blocks', titled);
    root.append(buildStudioPage(!render), ...createCredits().nodes);
    ctx.own(() => {
      root.remove();
      document.documentElement.classList.remove('is-studio');
    });
    ctx.session.start();
    let covered = false;
    const videos = (): HTMLVideoElement[] => [...root.querySelectorAll('video')];
    ctx.own(
      installContentFrame({
        suspend: () => {
          covered = true;
          ctx.session.pause();
          for (const video of videos()) video.pause();
        },
        resume: () => {
          covered = false;
          ctx.session.resume();
          for (const video of videos()) void video.play().catch(() => undefined);
        },
      }),
    );
    if (!render || !gpu) return { update: () => undefined, render: (): FrameView => FALLBACK_VIEW };

    const scene = new gpu.FieldGpuScene(render, tone, titled);
    const camera = titled ? gpu.TITLE_CAMERA : gpu.FIELD_CAMERA;
    const field = new BlockField();
    field.drifting = !titled;
    const calm = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    let pointer: Point | null = null;
    /** 화면 점 아래의 밭 자리. 첫 화면 밖(아래 구역)이면 null */
    const under = (e: PointerEvent): Point | null => {
      const rect = ctx.canvas.getBoundingClientRect();
      if (!(e.target instanceof Element) || !e.target.closest('.st-hero')) return null;
      return planePoint(camera, ((e.clientX - rect.left) / rect.width) * 2 - 1, 1 - ((e.clientY - rect.top) / rect.height) * 2, rect.width / rect.height, 0.7);
    };
    const onMove = (e: PointerEvent): void => void (pointer = under(e));
    const onDown = (e: PointerEvent): void => {
      const at = under(e);
      if (at) field.tap(at);
    };
    const onLeave = (): void => void (pointer = null);
    root.addEventListener('pointermove', onMove);
    root.addEventListener('pointerdown', onDown);
    root.addEventListener('pointerleave', onLeave);
    return {
      update(seconds) {
        const resting = covered || root.scrollTop >= root.clientHeight;
        scene.rest(resting);
        // 첫 화면이 덮였거나 스크롤로 다 지나갔으면 쉰다
        if (resting) return;
        const aspect = ctx.canvas.clientWidth / Math.max(1, ctx.canvas.clientHeight);
        if (!calm) field.advance(seconds, visibleRange(camera, aspect), pointer);
        scene.sync(field, camera, aspect);
      },
      render: () => scene.view(camera),
      debug: { field },
    };
  },
};

/** 그릴 것이 없을 때의 카메라와 빛 */
const FALLBACK_VIEW: FrameView = {
  camera: { position: [0, 0, 3], target: [0, 0, 0], up: [0, 1, 0], fovY: 0.8, near: 0.1, far: 10 },
  environment: { lightDirection: [0, 1, 0], lightColor: [1, 1, 1], skyColor: [1, 1, 1], groundColor: [0.9, 0.9, 0.9], background: [0.94, 0.91, 0.86] },
};
