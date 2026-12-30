// 점토 촬영장의 세트 파일을 굽는다 (docs/content/claySet.md "세트 파일"): npm run assets:build -- clay-set/set
import { bakeTo } from '../clay/bake.mjs';

await bakeTo(process.argv, '/src/content/clay-set/setParts.ts', ({ buildSetParts }) => buildSetParts());
