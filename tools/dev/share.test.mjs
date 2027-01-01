import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { previewKey, previewObjects, touchesSite, uploadPreview } from './share.mjs';

let dist;
afterEach(() => dist && rmSync(dist, { recursive: true, force: true }));

describe('웹 미리 보기', () => {
  it('브랜치마다 `/`로 끝나는 자리 하나를 쓴다', () => {
    expect(previewKey('claude/planet-hand')).toMatch(/^preview\/[\w.-]+\/$/);
    expect(previewKey('claude/a')).not.toBe(previewKey('claude/b'));
  });

  it('페이지는 자리 이름 그대로 두고 캐시하지 않는다. 해시 이름만 오래 캐시한다', () => {
    const [page, script, wasm, version] = previewObjects(['index.html', 'assets/a-1.js', 'assets/b-2.wasm', 'version.json'], 'preview/x/');
    expect(page).toMatchObject({ key: 'preview/x/', headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' } });
    expect(script.key).toBe('preview/x/assets/a-1.js');
    expect(script.headers['Content-Type']).toContain('text/javascript');
    expect(script.headers['Cache-Control']).toContain('immutable');
    expect(wasm.headers['Content-Type']).toBe('application/wasm');
    expect(version.headers['Cache-Control']).toBe('no-cache');
  });

  it('페이지를 맨 마지막에, noindex를 넣어 올린다', async () => {
    dist = mkdtempSync(join(tmpdir(), 'share-'));
    mkdirSync(join(dist, 'assets'));
    writeFileSync(join(dist, 'index.html'), '<html><head></head></html>');
    for (let i = 0; i < 20; i += 1) writeFileSync(join(dist, 'assets', `${i}.js`), '');
    const puts = [];
    const storage = { bucket: () => 'b', r2: { put: async (_bucket, key, bytes) => void puts.push([key, bytes.toString()]) } };
    expect(await uploadPreview({ dist, prefix: 'preview/x/', storage })).toBe(21);
    expect(new Set(puts.map(([key]) => key)).size).toBe(21);
    expect(puts.at(-1)[0]).toBe('preview/x/');
    expect(puts.at(-1)[1]).toContain('noindex');
  });

  it('문서·도구·테스트만 바꾼 PR은 올리지 않는다', () => {
    expect(touchesSite(['docs/a.md', 'tools/dev/share.mjs', 'src/lib/a.test.ts'])).toBe(false);
    expect(touchesSite(['docs/a.md', 'src/content/planet/index.ts'])).toBe(true);
    expect(touchesSite(['assets/manifest.json'])).toBe(true);
  });
});
