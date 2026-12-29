// 점토 촬영장의 세트 파일을 굽는다 (docs/content/claySet.md "세트 파일"): npm run assets:build -- clay-set/set
// 빚는 코드가 TypeScript라 Vite로 불러온다. 같은 코드면 늘 같은 바이트가 나온다.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

export async function buildSet() {
  const { createServer } = await import('vite');
  const server = await createServer({
    root: fileURLToPath(new URL('../../', import.meta.url)),
    configFile: false,
    appType: 'custom',
    logLevel: 'error',
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  try {
    const [{ buildSetParts }, { packScene }] = await Promise.all([server.ssrLoadModule('/src/content/clay-set/setParts.ts'), server.ssrLoadModule('/tools/clay-set/packScene.ts')]);
    return new Uint8Array(packScene(buildSetParts()));
  } finally {
    await server.close();
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const out = process.argv[process.argv.indexOf('--out') + 1];
  if (!process.argv.includes('--out') || !out) throw new Error('사용법: node tools/clay-set/buildSet.mjs --out <파일.glb>');
  writeFileSync(out, await buildSet());
}
