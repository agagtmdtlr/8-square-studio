import { assetUrl } from '../../../../lib/assets/assetUrl';
import { Geometry, planeGeometry } from '../../../../lib/geometry';
import { ShadowFeature, type RenderContext } from '../../../../lib/render';
import { Material, Mesh, Scene } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { ImageTexture, type TextureImage } from '../../../../lib/texture';
import type { FaceDeformer } from '../../deform';
import { headMatrix, type FaceMotion } from '../../motion';
import { EYES, NECK } from '../../shape';
import { TUNED } from '../../tuning';
import { BACKDROP_MATERIAL, FACE_TYPES, SKIN_MATERIAL } from './faceTypes';

/** 사진에서 구운 그림 셋 (tools/face/bake.py) */
export interface FaceImages {
  readonly albedo: TextureImage;
  readonly detail: TextureImage;
  readonly masks: TextureImage;
}

async function load(url: string): Promise<TextureImage> {
  const image = new Image();
  image.crossOrigin = 'anonymous';
  image.src = url;
  await image.decode();
  return image;
}

export async function loadFaceImages(): Promise<FaceImages> {
  const [albedo, detail, masks] = await Promise.all([load(assetUrl('face/albedo')), load(assetUrl('face/detail')), load(assetUrl('face/masks'))]);
  return { albedo, detail, masks };
}

/** 얼굴 장면 (docs/content/face.md "그리기"): 앞면 메시 하나, 배경지 하나, 해 그림자 */
export class FaceGpuScene {
  readonly scene = new Scene('face');
  private readonly geometry = new Geometry();
  private readonly skin: Material;
  private readonly backdrop: Material;

  constructor(
    render: RenderContext,
    private readonly face: FaceDeformer,
    images: FaceImages,
  ) {
    installShading(render);
    for (const type of FACE_TYPES) render.materials.register(type);
    this.geometry.label = 'face';
    this.geometry.setAttribute('position', face.position, 3);
    this.geometry.setAttribute('normal', face.normal, 3);
    this.geometry.setAttribute('uv', face.mesh.uv, 2);
    this.geometry.setIndex(face.mesh.index);

    this.skin = new Material(SKIN_MATERIAL.name, { eyeLeft: EYES[0].center, eyeRight: EYES[1].center, eyeRadius: EYES[0].radius, neck: NECK }, 'face skin');
    this.skin.setTexture('albedo', new ImageTexture(images.albedo, { flipY: false, label: 'face albedo' }));
    this.skin.setTexture('detail', new ImageTexture(images.detail, { flipY: false, colorSpace: 'linear', label: 'face detail' }));
    this.skin.setTexture('masks', new ImageTexture(images.masks, { flipY: false, colorSpace: 'linear', label: 'face masks' }));
    const head = new Mesh(this.geometry, this.skin, 'head');
    head.castShadow = head.receiveShadow = true;

    this.backdrop = new Material(BACKDROP_MATERIAL.name, {}, 'face backdrop');
    const paper = planeGeometry({ width: 40, height: 24 });
    paper.label = 'face backdrop';
    const wall = new Mesh(paper, this.backdrop, 'backdrop');
    wall.setPosition(0, 0, -4);
    this.scene.add(wall, head);
    render.enable(new ShadowFeature({ area: { center: [0, -0.2, 0.6], radius: 2.6 }, cull: 'none' }));
    render.addScene(this.scene);
  }

  /** 이번 프레임의 모양과 재질 값을 쓴다 */
  sync(motion: FaceMotion, breath: number): void {
    this.geometry.markChanged();
    const m = headMatrix(motion.yaw, motion.pitch, motion.roll);
    const cp = Math.cos(motion.eyePitch);
    const s = TUNED.skin;
    const e = TUNED.eyes;
    this.skin
      // 줄마다의 행이 곧 되돌리는 행렬의 열이다
      .set('headX', [m[0], m[1], m[2]])
      .set('headY', [m[3], m[4], m[5]])
      .set('headZ', [m[6], m[7], m[8]])
      .set('pivot', [NECK[0], NECK[1] + breath, NECK[2]])
      .set('gaze', [Math.sin(motion.eyeYaw) * cp, Math.sin(motion.eyePitch), Math.cos(motion.eyeYaw) * cp])
      .set('blink', motion.blink)
      .set('scatter', s.scatter)
      .set('ambientSky', s.ambientSky)
      .set('ambientGround', s.ambientGround)
      .set('rim', s.rim)
      .set('shadowSoft', s.shadowSoft)
      .set('roughness', s.roughness)
      .set('specular', s.specular)
      .set('detail', s.detail)
      .set('poreScale', s.poreScale)
      .set('poreDepth', s.poreDepth)
      .set('irisInner', e.irisInner)
      .set('irisOuter', e.irisOuter)
      .set('pupil', e.pupil)
      .set('sclera', e.sclera)
      .set('glint', e.glint);
    this.backdrop.set('glow', TUNED.environment.backdropGlow);
  }

  /** 움직인 모양의 꼭짓점 `i` */
  vertex(i: number): [number, number, number] {
    const p = this.face.position;
    return [p[i * 3], p[i * 3 + 1], p[i * 3 + 2]];
  }
}
