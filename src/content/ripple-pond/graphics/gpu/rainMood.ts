import { PostProgram, type ScreenPass } from '../../../../lib/render';

/**
 * 비 오는 날의 빛 (docs/content/ripplePond.md "비 오는 날의 빛"). 마지막 화면에 세 가지를 차례로 한다:
 * 빗발이 먼 곳을 하늘빛으로 흐리고, 노출과 대비로 땅을 하늘보다 훨씬 어둡게 누르고, 어두운 곳의 색을 빼며 푸른 회색을 입힌다.
 * 석등처럼 스스로 빛나는 따뜻한 색은 남긴다.
 */
const PROGRAM = new PostProgram({
  label: 'rainMood',
  textures: [{ name: 'input' }, { name: 'depth', sample: 'unfilterable' }],
  params: [
    { name: 'strength', type: 'f32' },
    { name: 'exposure', type: 'f32' },
    { name: 'contrast', type: 'f32' },
    { name: 'mist', type: 'f32' },
    { name: 'tint', type: 'vec3f' },
    { name: 'color', type: 'f32' },
    /** 카메라의 near, far */
    { name: 'range', type: 'vec2f' },
  ],
  shader: /* wgsl */ `
@fragment
fn fs(p: PostIn) -> @location(0) vec4f {
  let uv = postUv(p);
  let plain = inputAt(uv).rgb;
  let weigh = vec3f(0.2126, 0.7152, 0.0722);
  // 빗발의 장막: 멀수록 하늘빛에 묻힌다. 하늘(깊이 1)과 담 너머는 이미 제 안개를 입었다
  let z = depthAt(uv).r;
  let away = params.range.x * params.range.y / max(params.range.y - z * (params.range.y - params.range.x), 1e-4);
  let veil = (1.0 - exp(-max(away - 2.5, 0.0) * 0.022 * params.mist)) * smoothstep(30.0, 16.0, away);
  var c = mix(plain, vec3f(0.34, 0.37, 0.38), veil) * params.exposure;
  // 대비: 가운데 회색을 두고 그늘은 더 누른다. 밝은 곳은 하얗게 타지 않게 천천히 눕힌다
  let light = max(dot(c, weigh), 1e-5);
  var toned = 0.18 * pow(light / 0.18, params.contrast);
  toned = select(toned, 0.35 + 0.5 * (1.0 - exp(-(toned - 0.35) / 0.5)), toned > 0.35);
  // 흐린 날의 어둑한 빛에서는 색이 잘 보이지 않는다
  let chroma = c / light;
  let lamp = smoothstep(1.2, 2.6, chroma.r) * smoothstep(0.1, 0.4, light);
  let keep = mix(params.color * mix(0.72, 1.0, smoothstep(0.01, 0.2, toned)), 1.0, lamp);
  var tint = params.tint / dot(params.tint, weigh);
  // 밝은 구름 틈은 거의 희다
  tint = mix(tint, vec3f(0.86, 1.02, 1.1), smoothstep(0.2, 0.6, toned));
  c = toned * max(mix(vec3f(1.0), chroma, keep), vec3f(0.0)) * mix(tint, vec3f(1.0), lamp * 0.9);
  return postOutput(vec4f(mix(plain, c, params.strength), 1.0));
}`,
});

export interface RainMoodValues {
  readonly strength: number;
  readonly exposure: number;
  readonly contrast: number;
  readonly mist: number;
  readonly color: number;
  readonly tint: readonly number[];
}

/** 세기가 0이면 모듈이 꺼져 화면을 그대로 둔다 */
export function createRainMood(values: RainMoodValues): ScreenPass {
  return {
    gpuPass: true,
    name: 'rainMood',
    kind: 'linear',
    needsDepth: true,
    get enabled() {
      return values.strength > 0;
    },
    record(ctx, io) {
      if (!ctx.depth) return;
      ctx.post.draw(ctx.graph, {
        program: PROGRAM,
        output: io.output,
        size: ctx.size,
        textures: { input: io.input, depth: ctx.depth },
        values: { strength: values.strength, exposure: values.exposure, contrast: values.contrast, mist: values.mist, color: values.color, tint: [...values.tint], range: [ctx.camera.near, ctx.camera.far] },
      });
    },
    dispose() {},
  };
}
