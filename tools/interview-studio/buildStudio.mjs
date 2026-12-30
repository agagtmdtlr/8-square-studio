// 인터뷰 스튜디오의 파일 하나를 굽는다 (docs/content/interviewStudio.md "스튜디오 파일"): npm run assets:build -- interview-studio/base
// 사용법: node tools/interview-studio/buildStudio.mjs <base|set-black|set-study|set-window|set-bare> --out <파일.glb>
import { bakeTo } from '../clay/bake.mjs';

const part = process.argv[2];
if (!/^(base|set-(black|study|window|bare))$/.test(part ?? '')) throw new Error(`모르는 파일입니다: ${part}`);
await bakeTo(process.argv, '/src/content/interview-studio/studioParts.ts', ({ buildStudioBase, buildStudioSet }) => (part === 'base' ? buildStudioBase() : buildStudioSet(part.slice('set-'.length))));
