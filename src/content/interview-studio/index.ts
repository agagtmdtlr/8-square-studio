import { fetchClayYouth } from '../../lib/clay';
import { add, mat4LookAt, mat4Multiply, mat4PerspectiveZO, normalize, scale, sub, type Vec3 } from '../../lib/math/math';
import type { ScreenPass } from '../../lib/render';
import { ScreenPassList } from '../../lib/shading/post';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { PointerControls } from '../../runtime/controls/pointerControls';
import type { FrameView } from '../../runtime/frame';
import type { Input } from '../../runtime/input';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { Director, WHOLE } from './director';
import type { StudioGpuScene } from './graphics/gpu/studioGpuScene';
import { colored, GELS, MOODS, Palette, PAPERS } from './color';
import { contrastOf, LightDesk, LIGHT_MODES, lampSpots, type ModeName } from './lighting';
import { blurPerDioptre, frameShare, SHOTS, shotView, type ShotName } from './shots';
import { STUDIO_PASS_OPTIONS, STUDIO_TUNING, TUNED, tunedGel, tunedLight } from './tuning';
import { Viewfinder } from './viewfinder';

const SCREEN_TEXT: PlayScreenText = {
  ready: ['인터뷰 스튜디오', '한 사람을 카메라 9대와 조명 7가지, 색 무드 6가지로 찍어 보며 달라지는 분위기를 견줘 보세요.', '시작하기'],
  paused: ['일시 정지', '버튼을 누르면 이어서 찍습니다.', '계속하기'],
  over: ['끝났습니다', '버튼을 누르면 처음부터 다시 합니다.', '다시 하기'],
};
const CONTROLS: readonly ControlHint[] = [
  [['1', '~', '9'], '카메라 바꾸기 (0은 전체)'],
  [['끌기'], '각도와 높이'],
  [['바퀴'], '거리'],
  [['Shift', '바퀴'], '렌즈'],
  [['↑', '↓', '←', '→'], '화면에서 인물 자리'],
  [['F'], '렌즈를 바꿔도 얼굴 크기 지키기'],
  [['C'], '옮겨 가기, 바로 자르기'],
  [['L'], '조명 바꾸기 (Shift는 거꾸로)'],
  [['M'], '색 무드 바꾸기'],
  [['B', 'K'], '배경 색만, 조명 색만 바꾸기'],
  [['G', 'H'], '안내선, 글자 숨기기'],
  [['R'], '처음 구도로'],
  [['Esc'], '일시 정지'],
];
const NEAR = 0.1;
const FAR = 30;

type Tool = 'light' | 'keepFace' | 'cut' | 'paper' | 'gel' | 'mood' | 'guides' | 'text' | 'reset';
const KEYS: Readonly<Record<string, Tool>> = { KeyF: 'keepFace', KeyC: 'cut', KeyL: 'light', KeyB: 'paper', KeyK: 'gel', KeyM: 'mood', KeyG: 'guides', KeyH: 'text', KeyR: 'reset' };

let gpuGraphics: { scene: typeof import('./graphics/gpu/studioGpuScene'); post: typeof import('../../lib/shading/post/gpu') } | null = null;

/** 다큐 인터뷰의 카메라 구도를 연습하는 스튜디오 (docs/content/interviewStudio.md) */
export const interviewStudioContent: ContentDefinition = {
  id: 'interview-studio',
  async preload() {
    if (gpuGraphics) return;
    const [scene, post] = await Promise.all([import('./graphics/gpu/studioGpuScene'), import('../../lib/shading/post/gpu')]);
    gpuGraphics = { scene, post };
  },
  create(ctx) {
    return new InterviewStudio(ctx);
  },
};

class InterviewStudio implements ContentInstance {
  private readonly pointer: PointerControls;
  private readonly input: Input;
  private readonly canvas: HTMLCanvasElement;
  private readonly layer: StudioGpuScene;
  private readonly director: Director;
  private readonly palette = new Palette();
  private readonly desk = new LightDesk((name: ModeName) => tunedLight(name), (s) => colored(s, this.palette.gel < 0 ? null : tunedGel(GELS[this.palette.gel].key)));
  private readonly finder: Viewfinder;
  private readonly passes: ScreenPassList<ScreenPass>;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private cut = false;
  private guides = true;
  private text = true;
  /** 이번 프레임에 바로 잘랐다 (소품도 바로 바뀐다) */
  private justCut = true;
  private started = false;
  readonly debug: Readonly<Record<string, unknown>>;

  constructor(ctx: RuntimeContext) {
    ctx.own(new PlayScreen(ctx.session, SCREEN_TEXT, CONTROLS));
    this.pointer = ctx.own(new PointerControls(ctx));
    this.input = ctx.input;
    this.canvas = ctx.canvas;
    if (!gpuGraphics || !ctx.graphics.renderContext) throw new Error('interview-studio: 그림 코드를 먼저 받아야 한다 (preload)');
    const { scene, post } = gpuGraphics;
    const layer = new scene.StudioGpuScene(ctx.graphics.renderContext, fetchClayYouth, ctx.onError);
    this.layer = layer;
    ctx.own({ dispose: () => layer.dispose() });
    this.director = new Director((name: ShotName) => TUNED[name], () => layer.subject);
    this.finder = ctx.own(new Viewfinder(ctx.session, { camera: (index) => this.select(index), light: () => this.use('light'), paper: () => this.use('paper'), gel: () => this.use('gel'), mood: () => this.use('mood') }));
    const abort = new AbortController();
    ctx.own({ dispose: () => abort.abort() });
    window.addEventListener(
      'keydown',
      (event) => {
        if (!ctx.session.playing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
        const digit = /^(?:Digit|Numpad)([0-9])$/.exec(event.code);
        if (digit) this.select(Number(digit[1]) - 1);
        else if (KEYS[event.code]) this.use(KEYS[event.code], event.shiftKey ? -1 : 1);
      },
      { signal: abort.signal },
    );
    // 주소로 고른 조명과 종이, 카메라 (`&light=5&paper=4&camera=7`): 고른 화면을 그대로 열거나 사진 도구로 찍을 때
    const query = new URLSearchParams(window.location.search);
    const pick = (name: string, count: number) => {
      const n = Number(query.get(name));
      return Number.isInteger(n) && n >= 1 && n <= count ? n - 1 : null;
    };
    this.desk.index = pick('light', LIGHT_MODES.length) ?? 0;
    this.palette.setMood(pick('mood', MOODS.length) ?? -1);
    this.palette.paper = pick('paper', PAPERS.length) ?? this.palette.paper;
    this.palette.gel = pick('gel', GELS.length) ?? this.palette.gel;
    const camera = pick('camera', SHOTS.length);
    if (camera !== null || query.get('camera') === '0') {
      if (camera !== null) this.director.select(camera, false);
      this.started = true;
    }
    // 시작하면 전체 보기에서 첫 카메라로 옮겨 간다
    ctx.own(
      ctx.session.subscribe((phase) => {
        if (phase !== 'playing' || this.started) return;
        this.started = true;
        this.select(0);
      }),
    );
    this.passes = ctx.own(
      new ScreenPassList<ScreenPass>({ ...post.standaloneGpuPassFactories(TUNED), depthOfField: () => post.createDepthOfFieldGpu(TUNED.depthOfField, { soft: true }) }, false),
    );
    const chain = () => {
      const names = TUNED.post.chain;
      for (const name of STUDIO_PASS_OPTIONS) STUDIO_TUNING.setActive(name, names.includes(name));
      return this.passes.update(names);
    };
    ctx.graphics.setScreenPasses(chain());
    ctx.own(STUDIO_TUNING.onChange(() => ctx.graphics.setScreenPasses(chain()), 'post', 'chain'));
    this.debug = { director: this.director, desk: this.desk, layer };
  }

  private select(index: number): void {
    const glide = !this.cut && !this.calm.matches;
    if (!glide) this.justCut = true;
    this.director.select(index, glide);
  }

  /** `step`이 -1이면 앞의 것으로 (Shift) */
  private use(tool: Tool, step = 1): void {
    if (tool === 'keepFace') this.director.keepFace = !this.director.keepFace;
    else if (tool === 'light') this.desk.next(step);
    else if (tool === 'cut') this.cut = !this.cut;
    else if (tool === 'paper') this.palette.nextPaper(step);
    else if (tool === 'gel') this.palette.nextGel(step);
    else if (tool === 'mood') this.palette.nextMood(step);
    else if (tool === 'guides') this.guides = !this.guides;
    else if (tool === 'text') this.text = !this.text;
    else this.director.reset();
  }

  beforeStep(seconds: number): void {
    const { dragX, dragY, wheel } = this.pointer.read();
    const held = (code: string) => (this.input.isDown(code) ? 1 : 0);
    this.director.drag(dragX, dragY);
    if (this.input.isDown('ShiftLeft', 'ShiftRight')) this.director.zoom(wheel);
    else this.director.dolly(wheel);
    this.director.shift(held('ArrowRight') - held('ArrowLeft'), held('ArrowUp') - held('ArrowDown'), Math.min(seconds, 0.1));
  }

  private get aspect(): number {
    return this.canvas.clientWidth / Math.max(1, this.canvas.clientHeight);
  }

  update(seconds: number): void {
    const { director, layer } = this;
    director.update(seconds, TUNED.lens.glide);
    if (!this.calm.matches) layer.stepYouth(seconds);
    const { info, index } = director;
    layer.stage({ interviewer: info.interviewer === true, gear: info.gear === true, cameras: index === WHOLE }, this.palette.paper, seconds, this.justCut);
    this.desk.update(seconds, TUNED.lens.fade, this.justCut || this.calm.matches);
    this.justCut = false;
  }

  render(): FrameView {
    const { director, layer } = this;
    const { eye } = layer.subject;
    const { shot, anchor, index } = director;
    layer.light(this.desk.now, eye);
    const spots = SHOTS.map((_, i) => director.place(i));
    if (layer.camerasShown) spots.forEach(({ position, anchor: at }, i) => layer.placeRig(i, position, at));
    const camera = shotView(shot, anchor, eye[1], this.aspect, NEAR, FAR);
    this.focus(camera.position, camera.target, anchor, shot.lens);
    this.finder.update({
      index, info: director.info, shot, anchor, position: camera.position,
      edited: director.edited, keepFace: director.keepFace, aspect: this.aspect, guides: this.guides, text: this.text,
      spots: spots.map((s) => s.position), light: { mode: this.desk.mode, contrast: contrastOf(this.desk.now), lamps: lampSpots(this.desk.now, eye) },
      palette: this.palette,
      tags: index === WHOLE && !director.gliding ? this.tagPlaces(camera, spots.map((s) => s.position)) : null,
    });
    const r = TUNED.room;
    return { camera, environment: { lightDirection: [0, 1, 0], lightColor: [0, 0, 0], skyColor: [0, 0, 0], groundColor: [0, 0, 0], background: r.background } };
  }

  /** 초점은 늘 자리를 맞춘 곳(눈이나 손)에 둔다. 흐림은 렌즈와 조리개에서 나온다 */
  private focus(position: Vec3, target: Vec3, anchor: Vec3, lens: number): void {
    const pass = this.passes.get('depthOfField') as { setFocus?(near: number, far: number): void; setApertureScale?(scale: number): void } | undefined;
    const forward = normalize(sub(target, position));
    const to = sub(anchor, position);
    const depth = Math.max(0.3, to[0] * forward[0] + to[1] * forward[1] + to[2] * forward[2]);
    const { sharp, stop } = TUNED.lens;
    pass?.setFocus?.(Math.max(NEAR, depth - sharp), depth + sharp);
    pass?.setApertureScale?.(blurPerDioptre(lens, stop) * frameShare(this.aspect).height);
  }

  /** 카메라 모형 머리 위의 화면 자리 */
  private tagPlaces(camera: FrameView['camera'], positions: readonly Vec3[]): (readonly [number, number] | null)[] {
    const m = mat4Multiply(mat4PerspectiveZO(camera.fovY, this.aspect, NEAR, FAR), mat4LookAt(camera.position, camera.target, camera.up));
    return positions.map((p) => {
      const [x, y, z] = add(p, scale([0, 1, 0], 0.2));
      const w = m[3] * x + m[7] * y + m[11] * z + m[15];
      if (w < NEAR) return null;
      return [((m[0] * x + m[4] * y + m[8] * z + m[12]) / w + 1) / 2, (1 - (m[1] * x + m[5] * y + m[9] * z + m[13]) / w) / 2] as const;
    });
  }
}
