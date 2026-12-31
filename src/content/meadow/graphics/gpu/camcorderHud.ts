import { TextureUsage, type GpuContext, type GpuTexture } from '../../../../lib/gpu';
import { PostProgram, type ScreenPass } from '../../../../lib/render';
import { GpuOwned } from '../../../../lib/shading/post/gpu/owned';
import { CAMCORDER, hudTextRects, hudUnit, recDotOn } from '../../objects/camcorder';
import { ATLAS_RECTS, ATLAS_SIZE, HudAtlas, TEXT_ORDER } from '../hudAtlas';

const f = (n: number): string => (Number.isInteger(n) ? `${n}.0` : `${n}`);

/** HUD의 도형들: 화면 모서리 테, 가운데 점, 배터리. 뷰파인더 글자처럼 굵고 적게 */
const HUD_SHAPES = (() => {
  const lines: string[] = [];
  const add = (expr: string) => lines.push(`  s = max(s, ${expr});`);
  for (const [origin, dir] of [
    ['vec2f(m, size.y - m)', 'vec2f(1.0, -1.0)'],
    ['vec2f(size.x - m, size.y - m)', 'vec2f(-1.0, -1.0)'],
    ['vec2f(m, m)', 'vec2f(1.0, 1.0)'],
    ['vec2f(size.x - m, m)', 'vec2f(-1.0, 1.0)'],
  ]) {
    add(`hudCorner(q, ${origin}, ${dir}, vec2f(46.0, 34.0), 2.6)`);
  }
  add('hudRect(q, c - vec2f(9.0, 1.0), c + vec2f(9.0, 1.0))');
  add('hudRect(q, c - vec2f(1.0, 9.0), c + vec2f(1.0, 9.0))');
  add('hudRect(q, b, b + bs) * (1.0 - hudRect(q, b + 2.6, b + bs - 2.6))');
  add('hudRect(q, b + vec2f(-5.0, 5.0), b + vec2f(0.0, 13.0))');
  for (let k = 2; k < 3; k++) add(`hudRect(q, b + vec2f(${f(5 + k * 11)}, 4.5), b + vec2f(${f(5 + k * 11)}, 4.5) + vec2f(8.5, 9.0))`);
  return lines.join('\n');
})();

const TEXT_READS = TEXT_ORDER.map(
  (_, i) => `  {
    let r = params.text${i};
    let t = (p - r.xy) / r.zw;
    if (t.x >= 0.0 && t.y >= 0.0 && t.x <= 1.0 && t.y <= 1.0) {
      let a = TEXT_ATLAS[${i}];
      let tex = atlasAt(mix(a.xy, a.zw, t));
      hud = over(hud, vec3f(0.86, 0.88, 0.84), tex.a);
    }
  }`,
).join('\n');

const PROGRAM = new PostProgram({
  label: 'meadow camcorder hud',
  textures: [{ name: 'input' }, { name: 'atlas' }],
  params: [
    { name: 'unit', type: 'f32' },
    { name: 'recOn', type: 'f32' },
    { name: 'margin', type: 'f32' },
    { name: 'opacity', type: 'f32' },
    { name: 'level', type: 'f32' },
    ...TEXT_ORDER.map((_, i) => ({ name: `text${i}`, type: 'vec4f' as const })),
  ],
  shader: /* wgsl */ `#import color
const TEXT_ATLAS = array<vec4f, ${TEXT_ORDER.length}>(${ATLAS_RECTS.map((r) => `vec4f(${r.map(f).join(', ')})`).join(', ')});

/// 미리 곱한 색 s(rgb, a) 위에 c를 a만큼 덮는다
fn over(s: vec4f, c: vec3f, a: f32) -> vec4f {
  return vec4f(c * a + s.rgb * (1.0 - a), a + s.a * (1.0 - a));
}

/// 축에 나란한 사각형의 덮임 (가장자리 1픽셀을 부드럽게)
fn hudRect(q: vec2f, lo: vec2f, hi: vec2f) -> f32 {
  let d = max(lo - q, q - hi);
  return clamp(0.5 - max(d.x, d.y) * params.unit, 0.0, 1.0);
}

/// origin에서 dir 쪽으로 뻗은 ㄱ자 모서리
fn hudCorner(q: vec2f, origin: vec2f, dir: vec2f, arm: vec2f, width: f32) -> f32 {
  let local = (q - origin) * dir;
  return max(hudRect(local, vec2f(0.0), vec2f(arm.x, width)), hudRect(local, vec2f(0.0), vec2f(width, arm.y)));
}

fn hudShapes(q: vec2f, size: vec2f) -> f32 {
  let m = params.margin;
  let c = size * 0.5;
  let b = vec2f(size.x - m - 62.0, m + 22.0);
  let bs = vec2f(40.0, 18.0);
  var s = 0.0;
${HUD_SHAPES}
  // 마이크 눈금: 글자 오른쪽에 칸이 소리만큼 찬다
  let mic = params.text3 / params.unit;
  let bar = (q - vec2f(mic.x + mic.z + 8.0, mic.y + 4.0)) / vec2f(8.0, 13.0);
  let index = floor(bar.x);
  if (index >= 0.0 && index < ${f(CAMCORDER.micBars)} && bar.y >= 0.0 && bar.y <= 1.0 && fract(bar.x) < 0.62) {
    s = max(s, select(0.22, 1.0, index < params.level * ${f(CAMCORDER.micBars)}));
  }
  return s;
}

@fragment
fn fs(input: PostIn) -> @location(0) vec4f {
  let unit = params.unit;
  let p = postCoord(input);
  let q = p / unit;
  let size = params.resolution / unit;
  var hud = vec4f(0.0);
  let ink = vec3f(0.86, 0.88, 0.84);
  hud = over(hud, ink, hudShapes(q, size));
${TEXT_READS}
  let rec = params.text1;
  let dotCenter = vec2f(rec.x - unit * 12.0, rec.y + rec.w * 0.52);
  let dotCover = clamp(unit * 7.0 - length(p - dotCenter) + 0.5, 0.0, 1.0);
  hud = over(hud, vec3f(0.78, 0.13, 0.09), dotCover * params.recOn);
  hud = hud * params.opacity;

  // 미리 곱한 sRGB 색을 선형으로 바꿔 다시 미리 곱하고 장면 위에 덮는다 
  let straight = hud.rgb / max(hud.a, 1e-5);
  let scene = inputAt(postUv(input));
  return postOutput(vec4f(srgbToLinear(straight) * hud.a + scene.rgb * (1.0 - hud.a), scene.a));
}
`,
});

/** 이번 프레임에 HUD가 보이는 것 */
export interface HudState {
  /** 녹화 시간(초, 씬 시간) */
  readonly time: number;
  /** 마이크에 들어오는 소리 크기 (0~1) */
  readonly level: number;
  /** 소리가 꺼졌다 */
  readonly muted: boolean;
  /** 테이프가 시간을 놓쳤다 (정적) */
  readonly lost: boolean;
}

/** 캠코더 HUD 모듈 */
export interface CamcorderHudPass extends ScreenPass {
  set(state: HudState): void;
}

/**
 * 옛 캠코더 뷰파인더 HUD (docs/content/meadow.md "그리기 길"). 렌즈 모듈 다음의 `linear` 모듈이라 뒤의 테이프 열화와 필름 룩을 영상과 함께 겪는다.
 * 글자 아틀라스는 글이 바뀔 때만 다시 올린다.
 */
export function createCamcorderHud(): CamcorderHudPass {
  const atlas = new HudAtlas();
  let state: HudState = { time: 0, level: 0, muted: true, lost: false };
  let uploaded = -1;
  const texture = new GpuOwned<GpuTexture>((gpu: GpuContext) => {
    uploaded = -1;
    return gpu.texture({ width: ATLAS_SIZE[0], height: ATLAS_SIZE[1], format: 'rgba8unorm', usage: TextureUsage.TEXTURE_BINDING | TextureUsage.COPY_DST, label: 'meadow hud atlas' });
  });
  return {
    gpuPass: true,
    name: 'camcorderHud',
    kind: 'linear',
    enabled: true,
    set(next) {
      state = next;
      atlas.update(next.time, next.muted, next.lost);
    },
    record(ctx, io) {
      const t = texture.get(ctx.gpu);
      if (uploaded !== atlas.version) {
        t.write(atlas.data, ATLAS_SIZE[0] * 4);
        uploaded = atlas.version;
      }
      const [width, height] = ctx.size;
      const unit = hudUnit(width, height);
      const rects = hudTextRects(width / unit, height / unit);
      const values: Record<string, number | number[]> = {
        unit,
        recOn: recDotOn(state.time) ? 1 : 0,
        margin: CAMCORDER.margin,
        opacity: CAMCORDER.opacity,
        level: state.muted ? 0 : state.level,
      };
      TEXT_ORDER.forEach((name, i) => {
        const [x, y, w, h] = rects[name];
        values[`text${i}`] = [x * unit, y * unit, w * unit, h * unit];
      });
      ctx.post.draw(ctx.graph, { program: PROGRAM, output: io.output, size: ctx.size, textures: { input: io.input, atlas: t }, values });
    },
    dispose() {
      texture.release();
    },
  };
}
