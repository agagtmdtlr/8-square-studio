// 첫 방문 로딩 시간 재기 (docs/lib/firstLoadComparison.md "다시 재기").
//   node tools/dev/loadTime.mjs <주소> <콘텐츠,콘텐츠> [횟수] [--again] [--latency <ms>]
// 잴 때마다 새 브라우저 프로필로 연다. GPU 드라이버가 디스크에 둔 셰이더도 맞지 않게 WGSL의 상수를 눈에 안 띄게(1만분의 1) 바꾼다.
// --again: 같은 프로필로 한 번 더 열어 재방문을 잰다. --latency: 왕복 지연과 100Mbps 회선을 흉내 낸다.
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const at = args.indexOf('--latency');
const latency = at >= 0 ? Number(args.splice(at, 2)[1]) : 0;
const again = args.includes('--again');
const [base, contents, times = '3'] = args.filter((a) => a !== '--again');
if (!base || !contents) {
  console.error('쓰는 법: node tools/dev/loadTime.mjs <주소> <콘텐츠,콘텐츠> [횟수] [--again] [--latency <ms>]');
  process.exit(1);
}

/** 페이지 안: 파이프라인을 만든 때를 적고 셰이더 상수를 조금 바꾼다 */
function instrument(nudge) {
  const pipelines = (window.__pipelines = []);
  for (const name of ['createRenderPipelineAsync', 'createComputePipelineAsync']) {
    const create = GPUDevice.prototype[name];
    GPUDevice.prototype[name] = function (desc) {
      const entry = { start: performance.now(), end: null };
      pipelines.push(entry);
      const made = create.call(this, desc);
      made.then(() => (entry.end = performance.now()), () => (entry.end = performance.now()));
      return made;
    };
  }
  const shader = GPUDevice.prototype.createShaderModule;
  GPUDevice.prototype.createShaderModule = function (desc) {
    const code = desc.code.replace(/(?<![\w.])(\d+\.\d+)(?![\w.])/g, (text) => {
      const value = Number(text);
      return value === 0 || value === 1 ? text : String(Number((value * (1 + nudge)).toPrecision(9))).replace(/^(\d+)$/, '$1.0');
    });
    return shader.call(this, { ...desc, code });
  };
}

async function visit(context, content, nudge) {
  const page = await context.newPage();
  await page.addInitScript(instrument, nudge);
  if (latency > 0) {
    const cdp = await context.newCDPSession(page);
    await cdp.send('Network.enable');
    await cdp.send('Network.emulateNetworkConditions', { offline: false, latency, downloadThroughput: 12.5e6, uploadThroughput: 5e6 });
  }
  await page.goto(`${base}/?content=${content}`, { waitUntil: 'commit' });
  // `ready`는 디버그 패널의 LOAD 줄에서 읽는다
  await page.waitForFunction(() => [...document.querySelectorAll('body *')].some((e) => !e.children.length && /^ready \d/.test(e.textContent)), null, { timeout: 60_000 });
  await page.waitForTimeout(2500);
  const result = await page.evaluate(() => ({
    ready: [...document.querySelectorAll('body *')].map((e) => (e.children.length ? null : /^ready ([\d.]+)s/.exec(e.textContent))).find(Boolean)[1],
    first: Math.min(...window.__pipelines.map((p) => p.start)),
    last: Math.max(...window.__pipelines.map((p) => p.end ?? NaN)),
    count: window.__pipelines.length,
  }));
  await page.close();
  return result;
}

const seconds = (ms) => (ms / 1000).toFixed(2);
for (const content of contents.split(',')) {
  for (let i = 1; i <= Number(times); i++) {
    const profile = mkdtempSync(join(tmpdir(), 'gameblog-load-'));
    // 로컬 빌드를 아무 포트에서나 재려고 교차 출처 검사를 끈다 (R2는 정한 포트만 허락한다)
    const context = await chromium.launchPersistentContext(profile, { channel: 'chrome', headless: true, viewport: { width: 1280, height: 800 }, args: ['--enable-gpu', '--disable-web-security'] });
    try {
      const nudge = (1 + Math.random() * 9) * 1e-5;
      for (const kind of again ? ['첫 방문', '재방문'] : ['첫 방문']) {
        const r = await visit(context, content, nudge);
        console.log(`${content} ${i} ${kind}: ready ${r.ready}초, 파이프라인 ${r.count}개 ${seconds(r.first)}→${seconds(r.last)}초`);
      }
    } finally {
      await context.close();
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    }
  }
}
