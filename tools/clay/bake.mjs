// 저장소의 빚는 코드(TypeScript)를 Vite로 불러 GLB로 굽는다. 같은 코드면 늘 같은 바이트가 나온다.
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

/** `module`(저장소 뿌리부터의 자리)이 `make`로 지은 노드 나무를 GLB 바이트로 */
export async function bake(module, make) {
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
    const [parts, { packScene }] = await Promise.all([server.ssrLoadModule(module), server.ssrLoadModule('/tools/clay/packScene.ts')]);
    return new Uint8Array(packScene(make(parts)));
  } finally {
    await server.close();
  }
}

/** `--out <파일>`에 쓴다 */
export async function bakeTo(argv, module, make) {
  const out = argv.includes('--out') ? argv[argv.indexOf('--out') + 1] : undefined;
  if (!out) throw new Error('--out <파일.glb>로 쓸 자리를 정합니다');
  writeFileSync(out, await bake(module, make));
}
