import type { Vec3 } from '../../lib/math/math';

/**
 * `SponzaGpuScene`이 쓰는 그림 설정 (docs/content/sponza.md). three.js를 쓰지 않는다.
 */

/** 햇빛 그림자 깊이 그림의 한 변 (픽셀) */
export const SHADOW_SIZE = 4096;
/** 하늘 가림 깊이 그림 한 방향의 한 변 (픽셀) */
export const OCCLUSION_TILE = 512;
/** 하늘 가림이 쓰는 방향의 최대 수 (셰이더가 받는 수, `PBR_OCCLUSION_VIEWS`) */
const OCCLUSION_VIEWS = 16;

/** 간접광 (docs/lib/gi.md): 복셀 한 변과 프로브 간격(미터), 프로브마다 한 번에 쏘는 광선 수 */
export const GI = { cell: 0.25, spacing: 1, rays: 32 } as const;
/** 간소화판: 프로브를 성기게, 광선을 적게 */
export const GI_LOW = { cell: 0.25, spacing: 1.6, rays: 16 } as const;

/** 간접광을 쓰는지: `?gi=off`면 고른 땅 빛으로 그린다 (견주기용) */
export function giEnabled(search = typeof location === 'undefined' ? '' : location.search): boolean {
  return new URLSearchParams(search).get('gi') !== 'off';
}

/**
 * 천이 바람에 움직이는지: 주소에 `?cloth=off`를 붙이거나 움직임 줄이기를 켜 두면 천이 모델 모양 그대로 멈춘다.
 */
export function clothEnabled(search = typeof location === 'undefined' ? '' : location.search): boolean {
  if (new URLSearchParams(search).get('cloth') === 'off') return false;
  return !(typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches);
}

/**
 * 하늘 쪽 방향들: 꼭대기 하나와 높이가 다른 세 고리. 낮은 하늘은 벽이 가리므로 높은 쪽을 촘촘히 둔다.
 * 고리마다 반 칸씩 돌려 방향이 겹치지 않게 한다.
 */
export function skyDirections(): Vec3[] {
  const rings: [elevationDegrees: number, count: number][] = [
    [90, 1],
    [66, 5],
    [42, 6],
    [20, 4],
  ];
  const directions: Vec3[] = [];
  rings.forEach(([elevation, count], ring) => {
    const e = (elevation * Math.PI) / 180;
    for (let i = 0; i < count; i++) {
      const a = ((i + ring * 0.5) / count) * Math.PI * 2;
      directions.push([Math.cos(e) * Math.cos(a), Math.sin(e), Math.cos(e) * Math.sin(a)]);
    }
  });
  return directions.slice(0, OCCLUSION_VIEWS);
}
