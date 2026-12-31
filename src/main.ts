import { showBootCover } from './content/home/bootCover';
import { startHomeResources } from './content/home/homeResources';
import { HOME_CONTENT_ID, ROOM_CONTENT_ID, contentIdOf, isInContentFrame, modernizeContentUrl, routeHomeLinksToParent } from './lib/contentFrame';
import { showHomeMenu, showTechLink } from './lib/contentFrame/homeButton';
import { currentVersion, loadTrace, showFrameCounter } from './lib/profiler';
import { stageName } from './lib/stageView';
import type { App } from './runtime/app';
import './style.css';

/** 3D를 그리는 콘텐츠가 모두 쓰는 그래픽 모듈을 미리 받는다 (실패해도 나중에 다시 받는다) */
const prefetchGpu = (): Promise<unknown> =>
  loadTrace.time('prefetch:gpu', () => Promise.all([import('./lib/gpu'), import('./runtime/render/gpuGraphics')])).catch(() => undefined);

/** 방 씬 첫 화면에 필요한 모듈을 미리 받는다 */
const prefetchRoom = (): Promise<unknown> =>
  Promise.all([
    prefetchGpu(),
    loadTrace.time('prefetch:homeGpuView', () => import('./content/home/handheld/graphics/gpu/homeGpuView')),
  ]).catch(() => undefined);

/** 편집기를 붙인다. 배포 빌드에서는 이 갈래가 빠져 편집기 코드가 번들에 들지 않는다. */
const installEditor = (contentId: string, app: App): void => {
  if (import.meta.env.DEV)
    void Promise.all([import('./editor'), import('./layout'), import('./editor/state'), import('./content'), import('./content/home/contents.json'), import('./content/sceneTitles')]).then(
      ([editor, layout, { sceneChoices }, { CONTENT_IDS }, { default: list }, { SCENE_TITLES }]) =>
        editor.installEditor(contentId, { abstract: layout.abstractScreenOf(contentId), scenes: sceneChoices(CONTENT_IDS, list.contents, SCENE_TITLES), render: () => app.renderContext }),
    );
};

/** 주소가 `?tech=<콘텐츠 id>`면 그 작품의 기술 페이지를 연다 (docs/content/tech.md). GPU와 실행 틀을 쓰지 않는 문서다 */
async function openTech(): Promise<boolean> {
  const id = new URLSearchParams(window.location.search).get('tech');
  if (id === null) return false;
  const { TECH_PAGES } = await import('./content/techPages');
  if (!Object.hasOwn(TECH_PAGES, id)) return false;
  document.documentElement.classList.add('is-tech');
  const [page, { openTechPage }] = await Promise.all([TECH_PAGES[id](), import('./lib/techPage')]);
  const version = currentVersion();
  openTechPage(document.body, page, { repository: `https://github.com/agagtmdtlr/8-square-studio/blob/${version && !version.dev ? version.commit : 'main'}` });
  return true;
}

/**
 * 주소의 `?content=<id>` 콘텐츠를 실행 틀(`runtime/`)에 올린다. 없으면 진입 콘텐츠인 메인 페이지(`studio`, `src/content/home/studio/`)를 연다.
 * 등록부(`content/index.ts`)는 연 콘텐츠의 코드만 내려받는다 (메인 페이지는 씬 코드를 받지 않는다).
 * 방 씬(`home`, `src/content/home/`)은 실행 틀과 그림 코드를 받는 동안에도 첫 화면이 바로 보이게 노을 표지 로딩 화면을 먼저 띄운다 (`content/home/bootCover.ts`).
 * 옛 주소는 받아서 주소창을 새 주소로 바꾼다 (docs/engine/architecture.md 결정 R2): `?scene=<id>`는 `?content=<id>`로,
 * 걷은 미니 게임의 `?game=`은 지운다 (메인 페이지가 열린다).
 * 개발 서버에서는 콘텐츠(메인 페이지 포함, 게임기 보기의 후처리 값, 2026-12-02 사용자 결정)에
 * 셰이더 편집기(`editor/`, 위쪽 설정 버튼 ⚙, `&edit`, ` 키)를 붙이고 값은 `tuning.json`에 저장한다.
 * 메인 페이지에서 연 콘텐츠는 메인 페이지 위의 콘텐츠 틀(iframe, `lib/contentFrame/overlay.ts`)에서 이 함수가 다시 돈다.
 * 틀 안에서는 "메인으로" 링크가 페이지를 옮기지 않고 부모에게 알려, 메모리에 남은 메인 페이지로 바로 돌아간다.
 * 배포 사이트에는 편집기를 붙이지 않는다 (2026-12-04 사용자 결정: 편집 환경은 개발 서버 전용). 편집기 패널은 처음 열 때 내려받는다.
 * 대신 배포 사이트에는 룩 값만 바꿔 보는 룩 패널(`lib/lookPanel`, 디버그 패널의 `look` 단추)을 붙인다 (2026-12-21 사용자 요청).
 */
async function main(): Promise<void> {
  if (await openTech()) return;
  if (isInContentFrame()) routeHomeLinksToParent();
  const modern = modernizeContentUrl(window.location.href);
  if (modern) history.replaceState(history.state, '', modern);
  const contentId = contentIdOf(window.location.search) ?? HOME_CONTENT_ID;
  const isHome = contentId === HOME_CONTENT_ID;
  // 왼쪽 위에 지금 프레임 수와 디버그 패널을 띄운다 (2026-12-06 사용자 요청, 배포 사이트에도).
  // 메인 페이지는 숨긴 채 열고 F2로 켠다 (2026-12-31 사용자 요청: 프로파일러는 작품에서 주로 쓴다).
  showFrameCounter({ startHidden: isHome });
  // 기술 페이지 안에 띄운 단계 보기(`&stage=`)에는 돌아가기 단추가 바깥에 있다
  if (stageName() !== null) document.documentElement.classList.add('is-stage');
  else if (!isHome) {
    showHomeMenu();
    void import('./content/techPages').then(({ TECH_PAGES }) => {
      if (Object.hasOwn(TECH_PAGES, contentId)) showTechLink(contentId);
    });
  }
  if (isHome) document.documentElement.classList.add('is-studio');
  const isRoom = contentId === ROOM_CONTENT_ID;
  if (isRoom) {
    document.documentElement.classList.add('is-home');
    showBootCover(document.getElementById('home') as HTMLElement);
  }
  // 방 씬은 이어서 필요한 것(gpu 층, 게임기 보기)을 처음부터 함께 내려받는다. 차례로 기다리면 왕복이 쌓여 첫 화면이 늦다.
  if (isRoom) {
    startHomeResources();
    void prefetchRoom();
  } else if (!isHome) void prefetchGpu();
  // 배포 사이트: 룩 패널(lib/lookPanel)을 콘텐츠와 함께 받고, 이 브라우저에 기억한 룩 값을 콘텐츠가 값을 읽기 전에 넣는다.
  // 개발 서버는 편집기가 값을 다룬다
  const lookModule = import.meta.env.DEV ? null : import('./lib/lookPanel').catch(() => null);
  // 콘텐츠 코드를 받는 대로 그림 코드·데이터(`preload`)도 받기 시작한다. 실행 틀과 GPU 장치를 차례로 기다리지 않고 겹친다
  const opening = loadTrace.time('boot:loadContent', async () => {
    const { loadContent } = await import('./content');
    const [content, look] = await Promise.all([loadContent(contentId), lookModule]);
    look?.restoreLook(content.id);
    const preloaded = content.preload && loadTrace.time(`content:preload(${content.id})`, () => content.preload!());
    preloaded?.catch(() => undefined); // 실패는 `App.create`가 기다리며 받는다
    return { look, definition: preloaded ? { ...content, preload: () => preloaded } : content };
  });
  const [{ look, definition }, { App: AppRuntime }] = await Promise.all([opening, loadTrace.time('boot:modules', () => import('./runtime/app'))]);
  // 방 씬은 게임기 무대 안에 제 캔버스를 둔다 (`handheld-canvas`). 씬은 페이지 전체를 덮는 `#game`에 그린다.
  const canvas = isRoom ? document.createElement('canvas') : (document.getElementById('game') as HTMLCanvasElement);
  const app = await loadTrace.time('boot:App.create', () => AppRuntime.create(canvas, definition));
  if (!app) return;
  app.start();
  loadTrace.mark('app:start');
  installEditor(definition.id, app);
  look?.installLookPanel(definition.id);
}

void main();

// 개발 서버에서만: 로컬 시험 자리의 리소스를 쓰는 중이면 화면 구석에 알린다 (lib/assets/devBadge.ts).
if (import.meta.env.DEV) void import('./lib/assets/devBadge').then((badge) => badge.showLocalAssetBadge());
