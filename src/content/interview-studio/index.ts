import { assetUrl } from '../../lib/assets/assetUrl';
import { fetchClayYouth } from '../../lib/clay';
import { add, mat4LookAt, mat4Multiply, mat4PerspectiveZO, normalize, scale, sub, type Vec3 } from '../../lib/math/math';
import type { ScreenPass } from '../../lib/render';
import { ScreenPassList } from '../../lib/shading/post';
import { stageName } from '../../lib/stageView';
import type { ContentDefinition, ContentInstance, RuntimeContext } from '../../runtime/content';
import { PointerControls } from '../../runtime/controls/pointerControls';
import type { FrameView } from '../../runtime/frame';
import type { Input } from '../../runtime/input';
import { PlayScreen, type PlayScreenText } from '../../runtime/ui/playScreen';
import type { ControlHint } from '../../runtime/ui/screenCard';
import { Director, WHOLE } from './director';
import type { StudioGpuScene } from './graphics/gpu/studioGpuScene';
import { Bench, lampOnRay, lampSpot, onLevel, pieceAt, type LampEdit, type Piece } from './bench';
import { BenchPanel, type BenchHost } from './benchPanel';
import { COMBOS, comboOf, nextCombo } from './combos';
import { CutBoard } from './cuts';
import { cameraArea } from './layout';
import { colored, type GelColors, GELS, MOODS, Palette, PAPERS } from './color';
import { contrastOf, LAMPS, LightDesk, LIGHT_MODES, lampPosition, lampSpots, WHITE_TINT, type LampName, type LampSetting, type LightSetting, type ModeName } from './lighting';
import { blurPerDioptre, frameShare, rayThrough, SHOTS, shotView, type Shot, type ShotName } from './shots';
import { nextSample, type Look, type Placed, SAMPLES, untouched } from './samples';
import { SamplePanel } from './samplePanel';
import { lampLit, PRACTICALS, SETS, Stage, type Practicals } from './sets';
import { SetFiles } from './setFiles';
import type { FiledSet } from './studioLook';
import { STUDIO_PASS_OPTIONS, STUDIO_TUNING, TUNED, tunedGel, tunedLight } from './tuning';
import { Viewfinder } from './viewfinder';

const SCREEN_TEXT: PlayScreenText = {
  ready: ['아홉 대의 카메라', '한 사람을 카메라 9대와 배경 5가지, 조명 7가지, 색 무드 6가지로 찍어 보며 달라지는 분위기를 견줘 보세요.', '시작하기'],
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
  [['A'], '견본 모아 보기'],
  [['Q'], '추천 조합 바꾸기 (Shift는 거꾸로)'],
  [['S'], '배경 바꾸기'],
  [['L'], '조명 바꾸기'],
  [['M'], '색 무드 바꾸기'],
  [['B', 'K'], '배경 색만, 조명 색만 바꾸기'],
  [['E'], '조명, 배경, 카메라 직접 옮기기'],
  [['V', 'X'], '컷 남기기, 나란히 견주기'],
  [['Space'], '자세 멈추기'],
  [['P', 'T'], '소품, 촬영 장비 치우기'],
  [['G', 'H'], '안내선, 글자 숨기기'],
  [['R'], '모두 프리셋으로'],
  [['Esc'], '일시 정지'],
];
const NEAR = 0.1;
const FAR = 30;

type Tool = 'samples' | 'combo' | 'cut' | 'compare' | 'pose' | 'set' | 'props' | 'gear' | 'light' | 'keepFace' | 'jump' | 'paper' | 'gel' | 'mood' | 'bench' | 'guides' | 'text' | 'reset';
const KEYS: Readonly<Record<string, Tool>> = { KeyA: 'samples', KeyQ: 'combo', KeyV: 'cut', KeyX: 'compare', Space: 'pose', KeyS: 'set', KeyP: 'props', KeyT: 'gear', KeyF: 'keepFace', KeyC: 'jump', KeyL: 'light', KeyB: 'paper', KeyK: 'gel', KeyM: 'mood', KeyE: 'bench', KeyG: 'guides', KeyH: 'text', KeyR: 'reset' };

let gpuGraphics: { scene: typeof import('./graphics/gpu/studioGpuScene'); post: typeof import('../../lib/shading/post/gpu') } | null = null;

/** 스튜디오 파일(리소스 `interview-studio/*`) 하나를 받는다 */
const fetchPart = async (part: 'base' | `set-${FiledSet}`): Promise<ArrayBuffer> => {
  const response = await fetch(assetUrl(`interview-studio/${part}`));
  if (!response.ok) throw new Error(`interview-studio/${part}: ${response.status}`);
  return response.arrayBuffer();
};
/** 그림 코드와 함께 미리 받기 시작한 기본 파일. 한 번 쓰고 비운다 */
let earlyBase: Promise<ArrayBuffer> | null = null;

/** 다큐 인터뷰의 카메라 구도를 연습하는 스튜디오 (docs/content/interviewStudio.md) */
export const interviewStudioContent: ContentDefinition = {
  id: 'interview-studio',
  stages: () => import('./stages').then((m) => m.STAGES),
  async preload() {
    earlyBase = fetchPart('base');
    // 실패는 씬이 받아 알린다. 씬을 만들기 전에 실패해도 처리 안 된 오류로 남지 않게 한다
    earlyBase.catch(() => {});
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
  private readonly stage = new Stage();
  private readonly setFiles: SetFiles;
  private readonly palette = new Palette();
  private readonly bench = new Bench();
  private readonly desk = new LightDesk((name: ModeName) => tunedLight(name), (s, mode) => this.bench.dress(mode, colored(this.staged(s, mode), this.gelColors)));
  private readonly finder: Viewfinder;
  private readonly panel: BenchPanel;
  private readonly cuts: CutBoard;
  private readonly samples: SamplePanel;
  private samplesOpen = false;
  /** 마지막으로 놓은 견본과 그때 놓인 것 */
  private worn: { readonly index: number; readonly placed: Placed } | null = null;
  /** 조작 판이 열려 있다 */
  private benchOpen = false;
  private picked: Piece = 'key';
  /** 화면에서 잡고 끄는 등과, 잡은 자리에서 등까지 */
  private grab: { readonly name: LampName; readonly dx: number; readonly dz: number } | null = null;
  private wasPressed = false;
  private view: FrameView['camera'] | null = null;
  private readonly passes: ScreenPassList<ScreenPass>;
  private readonly calm = matchMedia('(prefers-reduced-motion: reduce)');
  private cut = false;
  /** 청년이 자세를 멈췄다 (컷을 견줄 때) */
  private still = false;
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
    const base = earlyBase;
    earlyBase = null;
    const layer = new scene.StudioGpuScene(ctx.graphics.renderContext, { base: () => base ?? fetchPart('base'), youth: fetchClayYouth }, ctx.onError);
    this.layer = layer;
    ctx.own({ dispose: () => layer.dispose() });
    // 배경 하나를 받지 못해도 나머지로 이어서 찍는다 (뷰파인더가 알린다)
    this.setFiles = ctx.own(new SetFiles((name) => fetchPart(`set-${name}`), (name, bytes) => layer.adoptSet(name, bytes), (error) => console.error(error)));
    this.director = new Director((name: ShotName) => TUNED[name], () => layer.subject, () => cameraArea(this.bench.backdrop));
    this.finder = ctx.own(new Viewfinder(ctx.session, { camera: (index) => this.select(index), samples: () => this.use('samples'), combo: () => this.use('combo'), cut: () => this.use('cut'), pose: () => this.use('pose'), set: () => this.use('set'), light: () => this.use('light'), paper: () => this.use('paper'), gel: () => this.use('gel'), mood: () => this.use('mood'), bench: () => this.use('bench') }));
    this.panel = ctx.own(new BenchPanel(ctx.session, this.finder.map, this.host()));
    this.samples = ctx.own(new SamplePanel(ctx.session, { pick: (index) => this.wearSample(index), step: (step) => this.wearSample(nextSample(this.sample, step)), close: () => this.openSamples(false) }));
    this.cuts = ctx.own(new CutBoard(ctx.session, ctx.canvas));
    const abort = new AbortController();
    ctx.own({ dispose: () => abort.abort() });
    window.addEventListener(
      'keydown',
      (event) => {
        if (!ctx.session.playing || event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
        // 컷을 펼쳐 보는 동안에는 접는 키만 듣는다
        if (this.cuts.isOpen && KEYS[event.code] !== 'compare') return;
        if (event.code === 'Space') event.preventDefault();
        const digit = /^(?:Digit|Numpad)([0-9])$/.exec(event.code);
        if (digit) this.select(Number(digit[1]) - 1);
        else if (KEYS[event.code]) this.use(KEYS[event.code], event.shiftKey ? -1 : 1);
      },
      { signal: abort.signal },
    );
    // 주소로 고른 조합과 배경, 조명, 종이, 카메라 (`&light=5&paper=4&camera=7`): 고른 화면을 그대로 열거나 사진 도구로 찍을 때
    const query = new URLSearchParams(window.location.search);
    const pick = (name: string, count: number) => {
      const n = Number(query.get(name));
      return Number.isInteger(n) && n >= 1 && n <= count ? n - 1 : null;
    };
    this.stage.index = pick('set', SETS.length) ?? 0;
    this.desk.index = pick('light', LIGHT_MODES.length) ?? 0;
    this.palette.setMood(pick('mood', MOODS.length) ?? -1);
    this.palette.paper = pick('paper', PAPERS.length) ?? this.palette.paper;
    this.palette.gel = pick('gel', GELS.length) ?? this.palette.gel;
    const combo = pick('combo', COMBOS.length);
    const sample = pick('sample', SAMPLES.length);
    if (combo !== null) this.wear(COMBOS[combo]);
    if (sample !== null) this.wearSample(sample, false);
    const camera = pick('camera', SHOTS.length);
    if (camera !== null) this.director.select(camera, false);
    if (camera !== null || combo !== null || sample !== null || query.get('camera') === '0') this.started = true;
    // 단계 보기는 서재에서 첫 카메라로 본 그림이다 (`stages.ts`)
    if (stageName() !== null) {
      this.stage.index = SETS.findIndex(({ key }) => key === 'study');
      this.director.select(0, false);
      this.started = true;
    }
    // 시작하면 전체 보기에서 첫 카메라로 옮겨 간다
    ctx.own(
      ctx.session.subscribe((phase) => {
        if (phase !== 'playing') return;
        this.setFiles.fill();
        if (this.started) return;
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

  /** 조합이나 견본의 배경, 조명, 카메라, 색을 놓는다. 손본 것은 처음으로 돌리고 견본이 든 것만 얹는다 */
  private wear(look: Pick<Look, 'set' | 'light' | 'camera'> & Partial<Look>, glide = true): void {
    const { stage, desk, palette, bench, director } = this;
    stage.index = look.set;
    stage.props = stage.gear = true;
    desk.index = look.light;
    palette.paper = look.paper ?? 0;
    palette.gel = look.gel ?? -1;
    bench.reset(desk.mode.key);
    for (const name of LAMPS) if (look.lamps?.[name]) bench.editLamp(desk.mode.key, name, look.lamps[name]);
    if (look.backdrop) bench.editBackdrop(look.backdrop);
    if (glide) this.select(look.camera);
    else director.select(look.camera, false);
    director.reset();
    if (look.shot) director.set(look.shot);
  }

  private wearSample(index: number, glide = true): void {
    this.wear(SAMPLES[index], glide);
    this.worn = { index, placed: this.placed };
  }

  private get placed(): Placed {
    const { stage, desk, palette, bench, director } = this;
    return { set: stage.index, light: desk.index, camera: director.index, paper: palette.paper, gel: palette.gel, props: stage.props, lamps: bench.lampEdits(desk.mode.key), backdrop: bench.backdrop, wall: bench.paper, shot: director.hand };
  }

  /** 놓은 견본의 번호. 그 뒤로 무엇이든 바꿨으면 -1 */
  private get sample(): number {
    return this.worn && untouched(this.worn.placed, this.placed) ? this.worn.index : -1;
  }

  /** 지금 고른 것과 맞는 추천 조합의 번호 (손본 것이 있으면 -1) */
  private get combo(): number {
    const plain = this.palette.plain && this.stage.props && !this.director.hand && !this.bench.backdropEdited && !this.bench.lampsEdited(this.desk.mode.key);
    return comboOf({ set: this.stage.index, light: this.desk.index, camera: this.director.index }, plain);
  }

  /** 컷 아래에 적는 말 */
  private get cutInfo(): { readonly title: string; readonly note: string } {
    const { director, stage, desk, palette } = this;
    const mood = MOODS[palette.mood]?.title;
    const color = mood ? `, ${mood}` : palette.plain ? '' : ', 고른 색';
    return { title: COMBOS[this.combo]?.title ?? SAMPLES[this.sample]?.title ?? director.info.title, note: `${director.info.title} ${Math.round(director.shot.lens)}mm, ${stage.set.title}, ${desk.mode.title}${color}` };
  }

  /** `step`이 -1이면 앞의 것으로 (Shift) */
  private use(tool: Tool, step = 1): void {
    if (tool === 'combo') {
      this.wear(COMBOS[nextCombo(this.combo, step)]);
    } else if (tool === 'samples') this.openSamples(!this.samplesOpen);
    else if (tool === 'cut') this.cuts.take(this.cutInfo);
    else if (tool === 'compare') this.cuts.open(!this.cuts.isOpen);
    else if (tool === 'pose') this.still = !this.still;
    else if (tool === 'keepFace') this.director.keepFace = !this.director.keepFace;
    else if (tool === 'set') {
      this.stage.next(step);
      this.bench.paper = null;
    } else if (tool === 'props') this.stage.props = !this.stage.props;
    else if (tool === 'gear') this.stage.gear = !this.stage.gear;
    else if (tool === 'light') this.desk.next(step);
    else if (tool === 'jump') this.cut = !this.cut;
    else if (tool === 'paper' || tool === 'gel' || tool === 'mood') this.recolor(tool, step);
    else if (tool === 'bench') this.openBench(!this.benchOpen);
    else if (tool === 'guides') this.guides = !this.guides;
    else if (tool === 'text') {
      this.text = !this.text;
      this.panel.show(this.benchOpen, this.text);
      this.samples.show(this.samplesOpen, this.text);
      this.cuts.show(this.text);
    } else this.resetAll();
  }

  /** 색을 새로 고르면 손으로 고른 같은 색은 비킨다 */
  private recolor(tool: 'paper' | 'gel' | 'mood', step: number): void {
    if (tool === 'paper') this.palette.nextPaper(step);
    else if (tool === 'gel') this.palette.nextGel(step);
    else this.palette.nextMood(step);
    if (tool !== 'gel') this.bench.paper = null;
    if (tool !== 'paper') this.bench.clearColors(this.desk.mode.key);
  }

  /** 조작 판과 견본 판은 같은 자리에 뜨므로 하나만 연다 */
  private openBench(open: boolean): void {
    this.openPanels(open, false);
  }

  private openSamples(open: boolean): void {
    this.openPanels(false, open);
  }

  private openPanels(bench: boolean, samples: boolean): void {
    this.benchOpen = bench;
    this.samplesOpen = samples;
    if (bench || samples) this.text = true;
    this.cuts.show(this.text);
    this.panel.show(bench, this.text);
    this.samples.show(samples, this.text);
  }

  /** 손본 것을 모두 버리고 고른 프리셋으로 */
  private resetAll(): void {
    this.director.reset();
    this.bench.reset(this.desk.mode.key);
  }

  private get gelColors(): GelColors | null {
    return this.palette.gel < 0 ? null : tunedGel(GELS[this.palette.gel].key);
  }

  /** 벽 색: 손으로 고른 색, 고른 종이 색, 배경마다 처음 색 차례다. 검은 천은 종이 색을 따르지 않는다 */
  private get paperColor(): Vec3 {
    const { key } = this.stage.standing;
    if (this.bench.paper) return this.bench.paper;
    if (key !== 'paper' && (key === 'black' || this.palette.paper === 0)) return TUNED.sets[key] as unknown as Vec3;
    return TUNED.room[PAPERS[this.palette.paper]] as unknown as Vec3;
  }

  /** 서재에서는 배경등이 스탠드 자리로 간다 */
  private staged(setting: LightSetting, mode: ModeName): LightSetting {
    return this.stage.lamp && this.layer ? lampLit(setting, PRACTICALS[mode].lamp * TUNED.sets.lamp, this.layer.subject.eye, this.bench.backdrop) : setting;
  }

  private get practicals(): Practicals {
    const { lamp, sky, skyKelvin } = PRACTICALS[this.desk.mode.key];
    return { lamp: lamp * TUNED.sets.lamp, sky: sky * TUNED.sets.sky, skyKelvin };
  }

  private editLamp(name: LampName, edit: LampEdit): void {
    this.desk.hold();
    this.bench.editLamp(this.desk.mode.key, name, edit);
  }

  /** 조작 판이 값을 읽고 바꾸는 창구 */
  private host(): BenchHost {
    const { bench, desk, director, layer } = this;
    const isLamp = (piece: Piece): piece is LampName => (LAMPS as readonly string[]).includes(piece);
    const camera = () => director.place(director.index).position;
    return {
      number: (piece, key) => (isLamp(piece) ? desk.target.lamps[piece][key as keyof LampSetting] : piece === 'backdrop' ? bench.backdrop[key as keyof typeof bench.backdrop] : director.goal()[key as keyof Shot]),
      setNumber: (piece, key, value) => {
        if (isLamp(piece)) this.editLamp(piece, { [key]: value });
        else if (piece === 'backdrop') bench.editBackdrop({ [key]: value });
        else director.set({ [key]: value });
      },
      color: (piece) => {
        if (!isLamp(piece)) return this.paperColor;
        const gel = this.gelColors;
        return bench.lampColor(desk.mode.key, piece) ?? (gel ? { key: gel.face, fill: gel.shade, rim: gel.rim, back: gel.back }[piece] : [1, 1, 1]);
      },
      setColor: (piece, color) => {
        if (isLamp(piece)) this.editLamp(piece, { color });
        else bench.paper = color;
      },
      pieceAt: (x, z) => pieceAt(x, z, desk.target, layer.subject.eye, director.index === WHOLE ? null : camera(), bench.backdrop),
      spot: (piece) => {
        if (piece === 'backdrop') return [bench.backdrop.x, bench.backdrop.z];
        const p = isLamp(piece) ? lampPosition(desk.target.lamps[piece], layer.subject.eye) : camera();
        return [p[0], p[2]];
      },
      move: (piece, x, z) => {
        if (piece === 'backdrop') bench.editBackdrop({ x, z });
        else if (isLamp(piece)) this.editLamp(piece, lampSpot(x, z, layer.subject.eye));
        else director.moveTo(x, z);
      },
      hasCamera: () => director.index !== WHOLE,
      pick: (piece) => (this.picked = piece),
      reset: () => this.resetAll(),
      close: () => this.openBench(false),
    };
  }

  /** 조작 판이 열렸을 때 화면에 보이는 등을 바로 끈다. 등을 잡은 동안은 참 (카메라는 돌지 않는다) */
  private dragLamp(): boolean {
    const { pressed, position } = this.pointer;
    const started = pressed !== null && !this.wasPressed;
    this.wasPressed = pressed !== null;
    if (!pressed || !this.view || !this.benchOpen) {
      this.grab = null;
      return false;
    }
    const { eye } = this.layer.subject;
    const lamps = this.desk.target.lamps;
    const origin = this.view.position;
    const floor = (at: { x: number; y: number }, name: LampName) => onLevel(origin, rayThrough(this.view!, this.aspect, at.x, at.y), lamps[name].height);
    if (started && this.gearShown) {
      const name = lampOnRay(origin, rayThrough(this.view, this.aspect, pressed.x, pressed.y), this.desk.target, eye);
      const at = name && floor(pressed, name);
      if (name && at) {
        const lamp = lampPosition(lamps[name], eye);
        this.grab = { name, dx: lamp[0] - at[0], dz: lamp[2] - at[2] };
        this.picked = name;
      }
    }
    if (!this.grab) return false;
    const at = position && floor(position, this.grab.name);
    if (at) this.editLamp(this.grab.name, lampSpot(at[0] + this.grab.dx, at[2] + this.grab.dz, eye));
    return true;
  }

  /** 켜 둔 등의 모형이 보이나 */
  private get gearShown(): boolean {
    return this.stage.gear && this.director.info.gear === true;
  }

  beforeStep(seconds: number): void {
    const { dragX, dragY, wheel } = this.pointer.read();
    const held = (code: string) => (this.input.isDown(code) ? 1 : 0);
    if (!this.dragLamp()) this.director.drag(dragX, dragY);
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
    if (!this.calm.matches && !this.still) layer.stepYouth(seconds);
    const { info, index } = director;
    const { stage } = this;
    this.setFiles.want(stage.set.key);
    stage.settle(layer.has(stage.set.key));
    layer.stage(
      { interviewer: info.interviewer === true, gear: this.gearShown, cameras: index === WHOLE },
      { set: stage.standing.key, props: stage.props, gear: stage.gear, wall: this.paperColor, practicals: this.practicals, whiteBalance: TUNED.lens.whiteBalance, tint: (this.desk.target.tint ?? WHITE_TINT).back },
      seconds, this.justCut || this.calm.matches,
    );
    this.desk.update(seconds, TUNED.lens.fade, this.justCut || this.calm.matches);
    this.justCut = false;
  }

  render(): FrameView {
    const { director, layer } = this;
    const { eye } = layer.subject;
    const { shot, anchor, index } = director;
    layer.light(this.desk.now, eye, this.bench.backdrop, this.stage.lamp && this.desk.now.lamps.back.height > 1);
    const spots = SHOTS.map((_, i) => director.place(i));
    if (layer.camerasShown) spots.forEach(({ position, anchor: at }, i) => layer.placeRig(i, position, at));
    const camera = shotView(shot, anchor, eye[1], this.aspect, NEAR, FAR);
    this.view = camera;
    this.focus(camera.position, camera.target, anchor, shot.lens);
    this.finder.update({
      index, info: director.info, shot, anchor, position: camera.position,
      edited: director.edited, keepFace: director.keepFace, aspect: this.aspect, guides: this.guides, text: this.text,
      spots: spots.map((s) => s.position), light: { mode: this.desk.mode, contrast: contrastOf(this.desk.now), lamps: lampSpots(this.desk.now, eye) },
      palette: this.palette, stage: this.stage, setFailed: this.setFiles.failed(this.stage.set.key), combo: COMBOS[this.combo] ?? null, sample: SAMPLES[this.sample]?.title ?? null, still: this.still, backdrop: this.bench.backdrop, picked: this.benchOpen ? this.picked : null,
      benchEdited: this.bench.backdropEdited || this.bench.lampsEdited(this.desk.mode.key),
      tags: index === WHOLE && !director.gliding ? this.tagPlaces(camera, spots.map((s) => s.position)) : null,
    });
    this.panel.update(this.picked);
    this.samples.update(this.sample);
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
