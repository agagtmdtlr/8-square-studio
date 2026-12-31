/** 실행 중인 장면에서 받아 적은 GPU 자원과 패스 (`content/<id>/tech/gpu.json`, `tools/tech/gpuJson.mjs`가 쓴다). 손으로 고치지 않는다 */
export interface GpuResource {
  readonly kind: string;
  readonly usage: readonly string[];
  /** 버퍼: 바이트 합 */
  readonly bytes?: number;
  /** 텍스처: 형식, 크기(둘이면 가장 큰 것과 작은 것), 밉 수, MSAA 표본 수 */
  readonly format?: string;
  readonly sizes?: readonly string[];
  readonly mips?: number;
  readonly samples?: number;
  readonly count: number;
  /** CPU가 올린 바이트. 0이면 GPU가 채운다 */
  readonly uploaded: number;
  /** 최근 프레임마다 CPU가 올린 바이트의 평균 */
  readonly frameUpload: number;
}

export interface GpuPass {
  readonly label: string;
  readonly kind: string;
  /** `frame` 매 프레임, `once` 처음에만, `changed` 바뀔 때 */
  readonly when: string;
  readonly passes: number;
  /** Draw 또는 Dispatch 수 */
  readonly calls: number;
  readonly writes: readonly string[];
}

export interface GpuRecord {
  readonly resources: Readonly<Record<string, GpuResource>>;
  readonly passes: readonly GpuPass[];
}

export const bytesText = (n: number): string => (n < 1024 ? `${Math.round(n)} B` : n < 1024 ** 2 ? `${(n / 1024).toFixed(n < 10240 ? 1 : 0)} KB` : `${(n / 1024 ** 2).toFixed(1)} MB`);

const BUFFERS: readonly (readonly [string, string])[] = [['uniform', 'Uniform Buffer'], ['storage', 'Storage Buffer'], ['vertex', 'Vertex Buffer'], ['index', 'Index Buffer'], ['indirect', 'Indirect Buffer'], ['map-read', 'Readback Buffer']];

/** 종류: Uniform Buffer, Render Target … */
export function kindText(r: GpuResource): string {
  if (r.kind === 'buffer') return BUFFERS.find(([usage]) => r.usage.includes(usage))?.[1] ?? 'Buffer';
  if (r.format?.startsWith('depth')) return 'Depth Texture';
  // 밉맵을 GPU에서 만드는 그림도 그리는 대상으로 열려 있다. CPU가 올린 것은 그림이다
  if (r.usage.includes('target') && r.uploaded === 0) return 'Render Target';
  return r.usage.includes('storage') ? 'Storage Texture' : 'Texture';
}

/** 형식과 크기 */
export function shapeText(r: GpuResource): string {
  const many = r.count > 1 ? `, ${r.count}개` : '';
  if (r.kind === 'buffer') return `${bytesText(r.bytes ?? 0)}${many}`;
  return `${r.format} ${(r.sizes ?? []).join(' ~ ')}${r.mips ? `, mip ${r.mips}` : ''}${r.samples ? `, MSAA ${r.samples}x` : ''}${many}`;
}

/** 누가 채우나 */
export function sourceText(r: GpuResource): string {
  if (r.frameUpload >= 1) return `CPU, 프레임당 평균 ${bytesText(r.frameUpload)}`;
  return r.uploaded > 0 ? `CPU, ${bytesText(r.uploaded)}` : 'GPU';
}
