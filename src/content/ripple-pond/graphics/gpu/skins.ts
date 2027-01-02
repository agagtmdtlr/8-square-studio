import { parseGlb, readAccessor } from '../../../../lib/gltf';
import { assetUrl, type AssetId } from '../../../../lib/assets/assetUrl';
import { ImageTexture, createCanvas } from '../../../../lib/texture';
import type { ScanModel } from '../../objects/scanPlants';

/**
 * 안뜰의 스캔 재질 일곱과 막새 (Poly Haven과 메트로폴리탄 미술관, CC0, docs/content/ripplePond.md "재질"). 재질마다 그림이 둘이다:
 * - `<이름>-color`: 색에 틈의 그늘(AO)을 곱해 둔 것
 * - `<이름>-surface`: R·G 노멀의 x·y, B 높이 (0 = 가장 낮은 틈)
 * 거칠기 그림은 쓰지 않는다: 비에 젖으면 물막이 거칠기를 정한다.
 */
export const SKINS = {
  /** 이끼 낀 회벽 */
  wall: { scale: 1 / 2.4, color: [0.24, 0.219, 0.18] },
  /** 이음매에 이끼가 낀 네모 바닥돌 */
  paving: { scale: 1 / 2.1, color: [0.155, 0.118, 0.072] },
  /** 잔자갈이 드러난 거친 돌 */
  stone: { scale: 1 / 1.1, color: [0.234, 0.214, 0.181] },
  /** 흙덩이가 부슬부슬한 젖은 흙 */
  soil: { scale: 1 / 0.9, color: [0.062, 0.048, 0.03] },
  /** 못 바닥의 강자갈 */
  pebble: { scale: 1 / 1.9, color: [0.183, 0.154, 0.122] },
  /** 비바람에 삭은 널빤지 */
  wood: { scale: 1 / 1.1, color: [0.07, 0.048, 0.036] },
  /** 막새: 가운데는 수막새의 연꽃, 둘레는 암막새의 넝쿨. 한 칸이 기왓골 하나다 (메트로폴리탄 미술관의 한국 막새 사진, CC0) */
  cap: { scale: 1 / 0.22, color: [0.171, 0.177, 0.175] },
  /** 버드나무 껍질 */
  bark: { scale: 1 / 0.8, color: [0.154, 0.121, 0.094] },
} as const;
export type SkinName = keyof typeof SKINS;

export interface Skin {
  readonly color: ImageTexture;
  readonly surface: ImageTexture;
}

/** 그림이 올 때까지 자리를 지키는 한 점 그림 */
function dot(fill: string, colorSpace: 'srgb' | 'linear', label: string): ImageTexture {
  const canvas = createCanvas(1, 1);
  const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
  ctx.fillStyle = fill;
  ctx.fillRect(0, 0, 1, 1);
  return new ImageTexture(canvas, { colorSpace, repeat: true, anisotropy: 8, label });
}

async function fill(texture: ImageTexture, id: AssetId): Promise<void> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = assetUrl(id);
  await image.decode();
  texture.setImage(image);
}

/**
 * 여덟 재질과 잎 사진을 만들고 그림을 받기 시작한다. 못 받은 그림은 평균색으로 남는다.
 * 잎 사진(ambientCG `LeafSet024`·`LeafSet017`, CC0)은 가지 셋과 담쟁이 잎 하나를 네 칸에 짜 맞춘 한 장이고,
 * `leaves-surface`는 같은 자리의 R·G 노멀(잎마다의 기울기, 접힌 골, 잎맥)과 B 위에 얹힌 잎의 그늘이다.
 */
export function loadSkins(): { readonly skins: Readonly<Record<SkinName, Skin>>; readonly leaves: Skin; readonly drift: Skin; readonly loaded: Promise<void> } {
  const jobs: Promise<void>[] = [];
  const skins = Object.fromEntries(
    (Object.keys(SKINS) as SkinName[]).map((name) => {
      const mean = SKINS[name].color.map((v) => Math.round(255 * v ** (1 / 2.2))).join(',');
      const skin: Skin = { color: dot(`rgb(${mean})`, 'srgb', `courtyard ${name} color`), surface: dot('rgb(128,128,128)', 'linear', `courtyard ${name} surface`) };
      jobs.push(fill(skin.color, `courtyard/${name}-color`), fill(skin.surface, `courtyard/${name}-surface`));
      return [name, skin];
    }),
  ) as unknown as Record<SkinName, Skin>;
  const leaves: Skin = { color: dot('rgb(110,147,68)', 'srgb', 'courtyard leaves color'), surface: dot('rgb(128,128,255)', 'linear', 'courtyard leaves surface') };
  jobs.push(fill(leaves.color, 'courtyard/leaves-color'), fill(leaves.surface, 'courtyard/leaves-surface'));
  // 물에 뜬 낙엽 여덟 장 (ambientCG `LeafSet027`·`LeafSet015`·`LeafSet007`, CC0). 오기 전에는 비쳐 보인다
  const drift: Skin = { color: dot('rgba(0,0,0,0)', 'srgb', 'drift leaves color'), surface: dot('rgb(128,128,255)', 'linear', 'drift leaves surface') };
  jobs.push(fill(drift.color, 'courtyard/drift-color'), fill(drift.surface, 'courtyard/drift-surface'));
  const loaded = Promise.allSettled(jobs).then((results) => {
    for (const r of results) if (r.status === 'rejected') console.warn('ripple-pond: 재질 그림을 받지 못했습니다', r.reason);
  });
  return { skins, leaves, drift, loaded };
}

/** 스캔한 식물의 그림 (Poly Haven, CC0): 종마다 한 칸씩 여섯 칸. 색의 A는 잎 모양이고, 요철은 R·G 노멀과 B 그늘이다 */
export function loadPlants(): { readonly skin: Skin; readonly models: Promise<readonly ScanModel[]> } {
  const skin: Skin = { color: dot('rgb(70,86,36)', 'srgb', 'courtyard plants color'), surface: dot('rgb(128,128,255)', 'linear', 'courtyard plants surface') };
  const images = Promise.all([fill(skin.color, 'courtyard/plants-color'), fill(skin.surface, 'courtyard/plants-surface')]);
  const models = fetch(assetUrl('courtyard/plants')).then(async (response) => {
    if (!response.ok) throw new Error(`식물 모형: ${response.status}`);
    const doc = parseGlb(await response.arrayBuffer());
    // 잎 모양은 그림이 오리므로 그림까지 와야 심는다
    await images;
    return (doc.json.nodes ?? []).flatMap((node) => {
      const part = node.mesh === undefined ? undefined : doc.json.meshes?.[node.mesh].primitives[0];
      if (!part || part.indices === undefined) return [];
      const read = (index: number) => readAccessor(doc, index).array;
      const { POSITION, NORMAL, TEXCOORD_0 } = part.attributes;
      return [{ species: Number.parseInt(node.name ?? '', 10), position: read(POSITION), normal: read(NORMAL), uv: read(TEXCOORD_0), index: read(part.indices) }];
    });
  });
  return { skin, models };
}
