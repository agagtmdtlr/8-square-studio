// 웹 미리 보기: npm run share (docs/dev/environments.md "웹 미리 보기")
// 이 폴더를 배포본과 같은 빌드로 만들어 R2 공개 버킷의 `preview/<브랜치>/`에 올리고, 휴대폰·다른 PC에서 열 수 있는 https 주소를 적는다
// (2027-01-01 사용자 요청). task:pr도 PR을 열기 전에 부른다.
// 리소스와 같은 출처(r2.dev)라 CORS 정책을 고칠 필요가 없고, 배포 사이트(GitHub Pages)는 건드리지 않는다.
// 주소는 누구나 열 수 있다. 검색에는 안 걸리게 noindex를 넣는다. 오래된 것은 assets:gc가 지운다 (목록이 가리키지 않고 30일 지난 파일).
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { branchAssetsPending, openStorage } from '../assets/cli.mjs';
import { IMMUTABLE_CACHE, contentTypeOf, readManifest } from '../assets/manifest.mjs';
import { branchSlug, git, tryGit } from '../git/state.mjs';
import { context, syncModules } from '../git/task.mjs';
import { build, changedContents, firstQuery } from './demo.mjs';

/** 버킷 안의 자리. 리소스는 맨 위에 해시 이름으로 있어 겹치지 않는다 */
export const PREVIEW_PREFIX = 'preview/';
const UPLOADS_AT_ONCE = 8;
const PAGE_TYPES = {
  html: 'text/html; charset=utf-8',
  js: 'text/javascript; charset=utf-8',
  css: 'text/css; charset=utf-8',
  json: 'application/json; charset=utf-8',
  wasm: 'application/wasm',
  woff2: 'font/woff2',
  woff: 'font/woff',
  svg: 'image/svg+xml',
};

/** 브랜치의 버킷 자리. `/`로 끝난다: 페이지가 이 이름의 객체라 `…/`와 `…/?content=…`가 그대로 열린다 (r2.dev는 index.html을 찾아 주지 않는다) */
export const previewKey = (branch) => `${PREVIEW_PREFIX}${branchSlug(branch)}/`;

/** 사이트 모습에 닿는 파일이 있는지. 문서·도구만 바꾼 PR은 올리지 않는다 */
export const touchesSite = (files) => files.some((file) => /^(src\/|index\.html$|assets\/manifest\.json$|vite\.config\.ts$|package-lock\.json$)/.test(file) && !/\.test\.\w+$/.test(file));

/** 검색 엔진이 담지 않게 한다 */
export const withNoindex = (html) => html.replace('<head>', '<head>\n    <meta name="robots" content="noindex" />');

/** 빌드 파일들 → 올릴 객체 [{ key, file, headers }]. 해시 이름(assets/)만 오래 캐시하고, 페이지는 늘 새로 확인하게 한다 */
export function previewObjects(files, prefix) {
  return files.map((file) => ({
    key: prefix + (file === 'index.html' ? '' : file),
    file,
    headers: {
      'Content-Type': PAGE_TYPES[file.split('.').pop()] ?? contentTypeOf(file),
      'Cache-Control': file.startsWith('assets/') ? IMMUTABLE_CACHE : 'no-cache',
    },
  }));
}

const listFiles = (dir) =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => relative(dir, join(entry.parentPath, entry.name)).split(sep).join('/'));

/** dist를 올린다. 페이지는 맨 마지막에 올려, 도는 동안 열어도 없는 파일을 가리키지 않는다 */
export async function uploadPreview({ dist, prefix, storage }) {
  const objects = previewObjects(listFiles(dist), prefix);
  const put = ({ key, file, headers }) => {
    const bytes = readFileSync(join(dist, file));
    return storage.r2.put(storage.bucket(false), key, file === 'index.html' ? Buffer.from(withNoindex(bytes.toString('utf8'))) : bytes, headers);
  };
  // 이미 있어도 다시 올린다: 올린 때가 새로워져 쓰는 중인 파일을 gc가 지우지 않는다
  const queue = objects.filter((object) => object.file !== 'index.html');
  await Promise.all(
    Array.from({ length: UPLOADS_AT_ONCE }, async () => {
      for (let object = queue.shift(); object; object = queue.shift()) await put(object);
    }),
  );
  await put(objects.find((object) => object.file === 'index.html'));
  return objects.length;
}

/**
 * 폴더를 빌드해 올리고 { url, root }를 돌려준다. `url`은 바꾼 콘텐츠가 하나면 그 콘텐츠, `root`는 메인 페이지.
 * `onlyIfSite`면 사이트에 닿는 변경이 없을 때 올리지 않고 null
 */
export async function share({ cwd = process.cwd(), onlyIfSite = false, log = console.log } = {}) {
  const ctx = context(cwd);
  const branch = git(['branch', '--show-current'], ctx.top);
  if (!branch) throw new Error('브랜치가 아니라 미리 보기 주소를 정할 수 없습니다');
  const base = tryGit(['merge-base', 'origin/main', 'HEAD'], ctx.top);
  // base와 지금 폴더를 견준다 (커밋 안 한 변경 포함)
  const files = base ? git(['diff', '--name-only', base], ctx.top).split('\n').filter(Boolean) : [];
  if (onlyIfSite && !touchesSite(files)) return null;
  const pending = branchAssetsPending({ root: ctx.top, branch });
  if (pending.length > 0) log(`확정 안 한 리소스는 미리 보기에 나오지 않습니다: ${pending.join(', ')}`);
  const storage = openStorage();
  syncModules(ctx, log);
  build(ctx.top, log);
  const prefix = previewKey(branch);
  const count = await uploadPreview({ dist: join(ctx.top, 'dist'), prefix, storage });
  const root = readManifest().baseUrl + prefix;
  const url = root + firstQuery(changedContents(files, readFileSync(join(ctx.top, 'src/content/index.ts'), 'utf8')));
  log(`웹 미리 보기 (파일 ${count}개, 누구나 열 수 있음): ${url}`);
  return { url, root };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  share({ cwd: resolve(dirname(fileURLToPath(import.meta.url)), '..', '..') }).catch((error) => {
    console.error(error instanceof Error ? error.message : error);
    process.exitCode = 1;
  });
}
