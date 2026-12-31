import { PostProgram, type ScreenPass } from '../../../../lib/render';
import { TUNED } from '../../tuning';

/**
 * 비디오테이프 열화 (docs/content/meadow.md "그리기 길"). 장면과 HUD를 함께 무르게 만든다:
 * 밝기는 가로로 조금 번지고 색은 훨씬 넓게 번져 오른쪽으로 밀린다. 줄마다 조금씩 떨리고, 맨 아래에는 헤드가 바뀌는 자국이 있으며, 가끔 흰 점이 튄다.
 * 정적(`hush`)에는 줄 떨림이 커지고 색이 빠진다.
 */
const PROGRAM = new PostProgram({
  label: 'meadow tape',
  textures: [{ name: 'input' }],
  params: [
    { name: 'clock', type: 'f32' },
    { name: 'softness', type: 'f32' },
    { name: 'chroma', type: 'f32' },
    { name: 'jitter', type: 'f32' },
    { name: 'noise', type: 'f32' },
    { name: 'headSwitch', type: 'f32' },
    { name: 'dropout', type: 'f32' },
    { name: 'ringing', type: 'f32' },
    { name: 'hush', type: 'f32' },
  ],
  shader: /* wgsl */ `#import color, hash
/// 테이프의 줄 수
const LINES = 486.0;

/// 어두운 곳의 번짐이 고르도록 제곱근 밝기에서 섞는다
fn tapeAt(uv: vec2f) -> vec3f {
  return sqrt(max(inputAt(clamp(uv, vec2f(0.001), vec2f(0.999))).rgb, vec3f(0.0)));
}

@fragment
fn fs(input: PostIn) -> @location(0) vec4f {
  let uv0 = postUv(input);
  let frameNo = floor(params.clock * 30.0) % 997.0;
  let line = floor(uv0.y * LINES);
  // 줄 떨림: 줄마다 다른 잔떨림과 천천히 흐르는 큰 굽이
  let wobble = (hash(vec2f(line, frameNo), 3.0) - 0.5) * 0.7 + sin(uv0.y * 21.0 + params.clock * 1.7) * 0.35;
  var shift = wobble * params.jitter * (1.0 + params.hush * 2.0) / 640.0;
  // 맨 아래 헤드 전환 자국
  let head = (1.0 - smoothstep(0.0, 0.022, uv0.y)) * params.headSwitch;
  shift = shift + head * (0.02 + hash(vec2f(line, frameNo), 9.0) * 0.03);
  let uv = vec2f(uv0.x + shift, uv0.y);

  // 밝기는 좁게, 색은 넓게 번진다 (세로는 줄 하나 만큼)
  let narrow = params.softness / 640.0;
  let wide = params.chroma / 640.0;
  let dy = vec2f(0.0, params.softness * 0.45 / LINES);
  var luma = 0.0;
  var sharp = 0.0;
  for (var i = -2; i <= 2; i++) {
    let k = exp(f32(i * i) * -0.45);
    let at = uv + vec2f(f32(i) * narrow, 0.0);
    luma = luma + luminance(tapeAt(at + dy) + tapeAt(at - dy)) * 0.5 * k;
    sharp = sharp + k;
  }
  luma = luma / sharp;
  var color = vec3f(0.0);
  var total = 0.0;
  for (var i = -4; i <= 4; i++) {
    let k = 1.0 - abs(f32(i)) / 5.0;
    color = color + tapeAt(uv + vec2f(f32(i) * wide * 0.25 - wide * 0.45, 0.0)) * k;
    total = total + k;
  }
  color = color / total;
  // 밝은 선의 왼쪽에 생기는 옅은 그림자 (테이프의 윤곽 보정)
  let before = luminance(tapeAt(uv - vec2f(narrow * 4.5, 0.0)));
  luma = max(luma + (luma - before) * params.ringing, 0.0);

  // 줄을 따라 길게 끌리는 잡음. 어두운 곳에서 더 보인다
  let grainCell = vec2f(floor(uv0.x * 210.0 + hash(vec2f(line, frameNo), 5.0) * 40.0), line);
  let grain = hash(grainCell, frameNo + 17.0) - 0.5;
  luma = luma + grain * params.noise * (1.0 - luma * 0.6);
  var chroma = (color - vec3f(luminance(color))) * (1.0 - params.hush * 0.55);
  chroma = chroma + (vec3f(hash(grainCell * 0.5, 31.0 + frameNo), 0.5, hash(grainCell * 0.5, 47.0 + frameNo)) - 0.5) * params.noise * 0.6;

  // 자성 가루가 떨어진 자리: 한 줄이 짧게 하얗게 튄다
  let spot = hash(vec2f(line, frameNo), 71.0);
  let start = hash(vec2f(line, frameNo), 83.0);
  let run = uv0.x - start;
  let drop = select(0.0, exp(run * -45.0), spot < params.dropout * 0.01 && run > 0.0);
  var tape = max(vec3f(luma) + chroma, vec3f(0.0)) + drop * 0.6;
  tape = mix(tape, vec3f(hash(vec2f(floor(uv0.x * 160.0), line), frameNo)) * 0.5, head * 0.7);
  return postOutput(vec4f(tape * tape, 1.0));
}
`,
});

export interface TapePass extends ScreenPass {
  /** 흐르는 시계(초, 멈춤 화면에서도 간다)와 정적 */
  set(clock: number, hush: number): void;
}

export function createTapePass(): TapePass {
  let clock = 0;
  let hush = 0;
  const tuned = TUNED.tape;
  return {
    gpuPass: true,
    name: 'tape',
    kind: 'linear',
    get enabled() {
      return tuned.enabled;
    },
    set(time, level) {
      clock = time;
      hush = level;
    },
    record(ctx, io) {
      const { softness, chroma, jitter, noise, headSwitch, dropout, ringing } = tuned;
      ctx.post.draw(ctx.graph, { program: PROGRAM, output: io.output, size: ctx.size, textures: { input: io.input }, values: { clock, hush, softness, chroma, jitter, noise, headSwitch, dropout, ringing } });
    },
    dispose() {},
  };
}
