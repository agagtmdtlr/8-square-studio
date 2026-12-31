// `capture.mjs --trace`의 기록을 기술 페이지가 읽는 `gpu.json`으로 줄인다 (docs/content/tech.md "버퍼 기록").
//   node tools/tech/gpuJson.mjs <src/content/<id>/tech/gpu.json> <완성 화면.gpu.json> [다른 단계.gpu.json …]
// 패스는 첫 기록의 것이고, 뒤 기록은 첫 기록에 없는 자원만 보탠다.
// 이름표에서 숫자만 다른 자원과 패스는 `*`로 한 줄에 모은다 (`mesh 12 vertices` → `mesh * vertices`).
import { readFileSync, writeFileSync } from 'node:fs';
import { pathToFileURL } from 'node:url';

const IGNORED = /^gpu timestamps|^\(이름 없음\)$/;
const star = (label) => label.replace(/\d+(\.\d+)?/g, '*');

/** 이름표를 묶는 함수: 하나뿐인 것은 제 이름 그대로 둔다 */
function naming(labels) {
  const groups = Map.groupBy(new Set(labels), star);
  return (label) => (groups.get(star(label))?.length > 1 ? star(label) : label);
}

export function compact({ frames, order, resources, passes: seen }) {
  // 마지막 프레임에 돈 차례대로. 그때 쉰 패스(그림자·처음 한 번)는 장면보다 먼저 도는 것이라 앞에 둔다
  const passes = [...seen].sort((a, b) => order.indexOf(a.label) - order.indexOf(b.label));
  const nameOf = naming(Object.keys(resources));
  const out = {};
  for (const [label, r] of Object.entries(resources)) {
    if (IGNORED.test(label)) continue;
    const key = nameOf(label);
    const size = r.kind === 'texture' ? r.size.filter((v, i) => i < 2 || v > 1).join('×') : null;
    const same = out[key];
    if (!same) {
      out[key] = r.kind === 'texture'
        ? { kind: 'texture', usage: r.usage, format: r.format, sizes: [size], ...(r.mips > 1 && { mips: r.mips }), ...(r.samples > 1 && { samples: r.samples }), count: r.count, uploaded: r.uploaded, frameUpload: r.frameUpload }
        : { kind: 'buffer', usage: r.usage, bytes: r.bytes, count: r.count, uploaded: r.uploaded, frameUpload: r.frameUpload };
      continue;
    }
    if (size && !same.sizes.includes(size)) same.sizes.push(size);
    if (r.bytes) same.bytes += r.bytes;
    same.count += r.count;
    same.uploaded += r.uploaded;
    same.frameUpload += r.frameUpload;
  }
  const area = (s) => s.split('×').reduce((a, b) => a * Number(b), 1);
  for (const r of Object.values(out)) if (r.sizes?.length > 2) r.sizes = r.sizes.sort((a, b) => area(b) - area(a)).filter((_, i, all) => i === 0 || i === all.length - 1);
  // 올린 양은 첫 프레임들의 수가 섞여 실행마다 다르다. 프레임마다 쓰는 자원은 한 번에 쓰는 양만 남긴다
  for (const r of Object.values(out)) if (r.frameUpload > 0 || r.uploaded > (r.bytes ?? Infinity)) r.uploaded = Math.min(r.uploaded, r.bytes ?? r.uploaded);

  const passName = naming(passes.map((p) => p.label));
  const merged = new Map();
  for (const p of passes) {
    if (!p.label) continue;
    const key = passName(p.label);
    const same = merged.get(key) ?? { label: key, kind: p.kind, frames: 0, passes: 0, calls: 0, writes: new Set() };
    same.frames = Math.max(same.frames, p.frames);
    same.passes += p.passes;
    same.calls += p.calls;
    for (const w of p.writes) same.writes.add(nameOf(w));
    merged.set(key, same);
  }
  // 넉넉히 늘 도는 것, 처음에만 도는 것, 바뀔 때만 도는 것
  const when = (p) => (p.frames >= frames * 0.8 ? 'frame' : p.frames <= Math.max(3, frames * 0.02) ? 'once' : 'changed');
  return {
    resources: Object.fromEntries(Object.entries(out).sort(([a], [b]) => (a < b ? -1 : 1))),
    passes: [...merged.values()].map((p) => ({ label: p.label, kind: p.kind, when: when(p), passes: p.passes, calls: p.calls, writes: [...p.writes] })),
  };
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const [to, ...from] = process.argv.slice(2);
  if (!to || from.length === 0) {
    console.error('쓰는 법: node tools/tech/gpuJson.mjs <src/content/<id>/tech/gpu.json> <완성 화면.gpu.json> [다른 단계.gpu.json …]');
    process.exit(1);
  }
  const [data, ...more] = from.map((file) => compact(JSON.parse(readFileSync(file, 'utf8'))));
  for (const { resources } of more) for (const [label, r] of Object.entries(resources)) data.resources[label] ??= r;
  const line = (value) => JSON.stringify(value);
  const body = `{\n  "resources": {\n${Object.entries(data.resources).map(([k, v]) => `    ${line(k)}: ${line(v)}`).join(',\n')}\n  },\n  "passes": [\n${data.passes.map((p) => `    ${line(p)}`).join(',\n')}\n  ]\n}\n`;
  writeFileSync(to, body);
  console.log(`${to}: 자원 ${Object.keys(data.resources).length}줄, 패스 ${data.passes.length}줄`);
}
