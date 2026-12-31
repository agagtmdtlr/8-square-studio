// 기술 페이지의 단계 그림을 실제 렌더러로 찍는다 (docs/content/tech.md "단계 그림 찍기").
//   node tools/tech/capture.mjs <개발 서버 주소> <콘텐츠> <단계,단계> <나갈 폴더> [--query "&hour=9"] [--wait <초>]
// 화면이 있는 크롬(실제 GPU)으로 `?content=<콘텐츠>&stage=<단계>`를 열고, 장면이 준비되면 캔버스만 남겨 PNG로 찍는다.
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright';

const args = process.argv.slice(2);
const option = (name, fallback) => {
  const at = args.indexOf(name);
  return at >= 0 ? args.splice(at, 2)[1] : fallback;
};
const query = option('--query', '');
const wait = Number(option('--wait', '5'));
const [base, content, stages, out] = args;
if (!base || !content || !stages || !out) {
  console.error('쓰는 법: node tools/tech/capture.mjs <주소> <콘텐츠> <단계,단계> <폴더> [--query "&hour=9"] [--wait <초>]');
  process.exit(1);
}
mkdirSync(out, { recursive: true });

const profile = mkdtempSync(join(tmpdir(), 'gameblog-tech-'));
// 아무 포트에서나 리소스를 받으려고 교차 출처 검사를 끈다 (R2는 정한 포트만 허락한다)
const context = await chromium.launchPersistentContext(profile, {
  channel: 'chrome',
  headless: true,
  viewport: { width: 1600, height: 900 },
  args: ['--enable-gpu', '--disable-web-security'],
});
let failed = false;
try {
  const shoot = async (stage) => {
    const page = await context.newPage();
    const problems = [];
    page.on('console', (m) => (m.type() === 'error' || m.type() === 'warning') && !m.text().includes('powerPreference') && problems.push(m.text()));
    page.on('pageerror', (e) => problems.push(String(e)));
    await page.goto(`${base}/?content=${content}${stage === 'none' ? '' : `&stage=${stage}`}${query}`, { waitUntil: 'commit' });
    await page.waitForFunction(() => [...document.querySelectorAll('body *')].some((e) => !e.children.length && /^ready \d/.test(e.textContent)), null, { timeout: 90_000 });
    await page.waitForTimeout(wait * 1000);
    await page.addStyleTag({ content: 'body *:not(#game):not(:has(#game)) { visibility: hidden !important }' });
    await page.screenshot({ path: join(out, `${stage}.png`) });
    await page.close();
    if (problems.length > 0) failed = true;
    console.log(`${stage}: ${problems.length > 0 ? `문제 ${problems.length}개\n  ${[...new Set(problems)].slice(0, 5).join('\n  ')}` : '찍음'}`);
  };
  // 셋씩 함께 연다 (GPU 메모리가 넘치지 않는 만큼)
  const queue = stages.split(',');
  await Promise.all(Array.from({ length: Math.min(3, queue.length) }, async () => {
    for (let next = queue.shift(); next; next = queue.shift()) await shoot(next);
  }));
} finally {
  await context.close();
  rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
}
process.exit(failed ? 1 : 0);
