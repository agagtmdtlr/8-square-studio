// 페이지보다 먼저 들어가 WebGPU 호출을 엿듣는다 (docs/content/tech.md "버퍼 기록"). `capture.mjs --trace`가 넣는다.
// 버퍼·텍스처마다 이름표·형식·크기와 CPU가 올린 양을, 패스마다 읽고 쓴 자리를 모은다.
(() => {
  if (typeof GPUDevice === 'undefined') return;
  const resources = new Map(); // GPU 객체 → 기록
  const views = new WeakMap();
  const layouts = new WeakMap();
  const groups = new WeakMap();
  const encoders = new WeakMap();
  const passOf = new WeakMap();
  const pipelines = new WeakMap();
  let uploads = new Map();
  let passes = [];
  const recent = []; // 최근 프레임마다 올린 양
  const log = new Map(); // 패스 이름 → 본 횟수와 마지막 모습 (처음 나온 차례)
  let frames = 0;
  const flags = (value, table) => Object.keys(table).filter((k) => value & table[k]);
  const wrap = (proto, name, after) => {
    const original = proto[name];
    proto[name] = function (...args) {
      const result = original.apply(this, args);
      after.call(this, result, args);
      return result;
    };
  };
  const wrapAsync = (proto, name, after) => {
    const original = proto[name];
    proto[name] = async function (...args) {
      const result = await original.apply(this, args);
      after.call(this, result, args);
      return result;
    };
  };
  const BUFFER = { vertex: GPUBufferUsage.VERTEX, index: GPUBufferUsage.INDEX, uniform: GPUBufferUsage.UNIFORM, storage: GPUBufferUsage.STORAGE, indirect: GPUBufferUsage.INDIRECT, 'map-read': GPUBufferUsage.MAP_READ };
  const TEXTURE = { sampled: GPUTextureUsage.TEXTURE_BINDING, storage: GPUTextureUsage.STORAGE_BINDING, target: GPUTextureUsage.RENDER_ATTACHMENT };
  const sizeOf = (s) => (Array.isArray(s) ? [s[0], s[1] ?? 1, s[2] ?? 1] : [s.width, s.height ?? 1, s.depthOrArrayLayers ?? 1]);
  const upload = (object, bytes) => {
    const r = resources.get(object);
    if (!r) return;
    r.uploaded += bytes;
    r.uploads++;
    uploads.set(r.label, (uploads.get(r.label) ?? 0) + bytes);
  };
  wrap(GPUDevice.prototype, 'createBuffer', (buffer, [d]) => {
    resources.set(buffer, { label: d.label || '(이름 없음)', kind: 'buffer', usage: flags(d.usage, BUFFER), bytes: d.size, uploaded: d.mappedAtCreation ? d.size : 0, uploads: d.mappedAtCreation ? 1 : 0 });
  });
  wrap(GPUDevice.prototype, 'createTexture', (texture, [d]) => {
    resources.set(texture, { label: d.label || '(이름 없음)', kind: 'texture', usage: flags(d.usage, TEXTURE), format: d.format, size: sizeOf(d.size), mips: d.mipLevelCount ?? 1, samples: d.sampleCount ?? 1, dimension: d.dimension ?? '2d', uploaded: 0, uploads: 0 });
  });
  wrap(GPUBuffer.prototype, 'destroy', function () { if (resources.has(this)) resources.get(this).gone = true; });
  wrap(GPUTexture.prototype, 'destroy', function () { if (resources.has(this)) resources.get(this).gone = true; });
  wrap(GPUTexture.prototype, 'createView', function (view) { views.set(view, this); });
  wrap(GPUQueue.prototype, 'writeBuffer', (_r, [buffer, , data, , size]) => upload(buffer, size === undefined ? data.byteLength : size * (data.BYTES_PER_ELEMENT ?? 1)));
  wrap(GPUQueue.prototype, 'writeTexture', (_r, [to, data]) => upload(to.texture, data.byteLength));
  wrap(GPUQueue.prototype, 'copyExternalImageToTexture', (_r, [, to, size]) => { const [w, h, d] = sizeOf(size); upload(to.texture, w * h * d * 4); });
  wrap(GPUDevice.prototype, 'createBindGroupLayout', (layout, [d]) => layouts.set(layout, new Map([...d.entries].map((e) => [e.binding, e.buffer ? (e.buffer.type ?? 'uniform') : e.storageTexture ? 'storage' : 'read']))));
  wrap(GPUDevice.prototype, 'createBindGroup', (group, [d]) => {
    const kinds = layouts.get(d.layout);
    groups.set(group, [...d.entries].map((e) => {
      const object = e.resource instanceof GPUTextureView ? views.get(e.resource) : e.resource.buffer ?? (e.resource instanceof GPUTexture || e.resource instanceof GPUBuffer ? e.resource : null);
      return object && resources.has(object) ? [resources.get(object).label, kinds?.get(e.binding) === 'storage' ? 'write' : 'read'] : null;
    }).filter(Boolean));
  });
  const notePipeline = (pipeline, [d]) => pipelines.set(pipeline, d.label || d.compute?.entryPoint || '');
  for (const name of ['createRenderPipeline', 'createComputePipeline']) {
    wrap(GPUDevice.prototype, name, notePipeline);
    wrapAsync(GPUDevice.prototype, `${name}Async`, notePipeline);
  }
  const pass = (kind, label) => ({ kind, label: label || '', reads: new Set(), writes: new Set(), pipelines: new Set(), calls: 0 });
  const attach = (p, view) => {
    const texture = view instanceof GPUTexture ? view : views.get(view);
    p.writes.add(texture && resources.has(texture) ? resources.get(texture).label : '(캔버스)');
  };
  wrap(GPUCommandEncoder.prototype, 'beginRenderPass', (encoder, [d]) => {
    const p = pass('render', d.label);
    for (const a of d.colorAttachments) if (a) { attach(p, a.view); if (a.resolveTarget) attach(p, a.resolveTarget); }
    if (d.depthStencilAttachment) attach(p, d.depthStencilAttachment.view);
    passOf.set(encoder, p);
    passes.push(p);
  });
  wrap(GPUCommandEncoder.prototype, 'beginComputePass', (encoder, [d]) => {
    const p = pass('compute', d?.label);
    passOf.set(encoder, p);
    passes.push(p);
  });
  const bindings = [GPURenderPassEncoder.prototype, GPUComputePassEncoder.prototype];
  if (typeof GPURenderBundleEncoder !== 'undefined') wrap(GPUDevice.prototype, 'createRenderBundleEncoder', (encoder) => encoders.set(encoder, true));
  for (const proto of bindings) {
    wrap(proto, 'setBindGroup', function (_r, [, group]) {
      const p = passOf.get(this);
      if (p && group) for (const [label, use] of groups.get(group) ?? []) (use === 'write' ? p.writes : p.reads).add(label);
    });
    wrap(proto, 'setPipeline', function (_r, [pipeline]) { passOf.get(this)?.pipelines.add(pipelines.get(pipeline) ?? ''); });
  }
  const read = function (_r, args) {
    const buffer = args.find((a) => a instanceof GPUBuffer);
    if (buffer && resources.has(buffer)) passOf.get(this)?.reads.add(resources.get(buffer).label);
  };
  wrap(GPURenderPassEncoder.prototype, 'setVertexBuffer', read);
  wrap(GPURenderPassEncoder.prototype, 'setIndexBuffer', read);
  const call = function () { const p = passOf.get(this); if (p) p.calls++; };
  for (const name of ['draw', 'drawIndexed', 'drawIndirect', 'drawIndexedIndirect']) wrap(GPURenderPassEncoder.prototype, name, call);
  for (const name of ['dispatchWorkgroups', 'dispatchWorkgroupsIndirect']) wrap(GPUComputePassEncoder.prototype, name, call);
  const turn = () => {
    if (passes.length > 0) {
      frames++;
      recent.push(uploads);
      if (recent.length > 120) recent.shift();
      for (const label of new Set(passes.map((p) => p.label))) {
        const same = passes.filter((p) => p.label === label);
        const seen = log.get(label)?.frames ?? 0;
        log.set(label, { frames: seen + 1, last: frames, passes: same });
      }
    }
    uploads = new Map();
    passes = [];
    requestAnimationFrame(turn);
  };
  requestAnimationFrame(turn);

  /** 이름표마다 하나로 모은 자원과 지금까지 나온 패스 */
  window.__gpuTrace = () => {
    const out = {};
    for (const r of resources.values()) {
      if (r.gone) continue;
      const { label, uploaded, uploads: count, gone: _gone, ...shape } = r;
      const same = out[label];
      if (!same) out[label] = { ...shape, count: 1, uploaded, uploads: count, frameUpload: Math.round(recent.reduce((sum, u) => sum + (u.get(label) ?? 0), 0) / Math.max(1, recent.length)) };
      else {
        same.count++;
        same.uploaded += uploaded;
        same.uploads += count;
        if (shape.bytes) same.bytes += shape.bytes;
      }
    }
    const all = (list, key) => [...new Set(list.flatMap((p) => [...p[key]]))];
    const passList = [...log].map(([label, { frames: seen, last, passes: list }]) => ({ label, kind: list[0].kind, frames: seen, last, passes: list.length, calls: list.reduce((n, p) => n + p.calls, 0), pipelines: all(list, 'pipelines'), reads: all(list, 'reads'), writes: all(list, 'writes') }));
    return { frames, order: passes.map((p) => p.label), resources: out, passes: passList };
  };
})();
