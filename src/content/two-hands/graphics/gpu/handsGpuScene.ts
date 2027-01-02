import { type ArmGoal, type ArmSide, FirstPersonArms, SKIN_MATERIAL } from '../../../../lib/arms';
import { circleGeometry } from '../../../../lib/geometry';
import { add, normalize, quatRotateVec3, scale, type Quat, type Vec3 } from '../../../../lib/math/math';
import { type RenderContext, ShadowFeature } from '../../../../lib/render';
import { Material, Mesh, Scene, SceneLights } from '../../../../lib/scene';
import { installShading } from '../../../../lib/shading/wgsl';
import { TUNED } from '../../tuning';
import type { ButtonState } from '../../button';
import { BUTTON_MATERIAL, ButtonModel } from './buttonModel';
import { FLOOR_MATERIAL } from './floorMaterial';

/** 손 둘레의 그림자 구: 눈에서 이만큼 앞, 반지름 (미터). 좁을수록 손가락 그림자가 또렷하다 */
const SHADOW_AHEAD: Vec3 = [0, -0.2, -0.42];
const SHADOW_RADIUS = 0.62;

/** 두 손의 장면 (docs/content/twoHands.md): 눈을 따라다니는 두 팔, 바닥, 해와 그림자 */
export class HandsGpuScene {
  readonly scene = new Scene('two hands');
  readonly ready: Promise<void>;
  arms: FirstPersonArms | null = null;
  private readonly lights = new SceneLights();
  private readonly shadow = new ShadowFeature({ size: 2048 });
  private readonly button = new ButtonModel();
  private readonly floor = new Material(FLOOR_MATERIAL.name, {}, 'hands floor');
  private disposed = false;

  constructor(
    private readonly render: RenderContext,
    model: () => Promise<ArrayBuffer>,
    onError: (error: unknown) => void,
  ) {
    installShading(render);
    render.materials.register(SKIN_MATERIAL);
    render.materials.register(FLOOR_MATERIAL);
    render.materials.register(BUTTON_MATERIAL);
    render.lights = this.lights;
    render.enable(this.shadow);
    const floor = new Mesh(circleGeometry({ radius: 40, segments: 64 }).rotateX(-Math.PI / 2), this.floor, 'floor');
    floor.receiveShadow = true;
    this.scene.add(floor, this.button.root);
    render.addScene(this.scene);
    this.ready = model()
      .then((bytes) => FirstPersonArms.load(bytes))
      .then((arms) => {
        if (this.disposed) return;
        this.arms = arms;
        this.scene.add(arms.root);
      })
      .catch(onError);
  }

  /** 눈의 자리와 방향에 팔을 놓고 조작판의 것들을 움직인다 */
  sync(eye: Vec3, turn: Quat, goals: Readonly<Record<ArmSide, ArmGoal>>, pressed: ButtonState, lever: number, dial: number, pull: number): void {
    const { light, skin, button, lever: leverLook, dial: dialLook, pull: pullLook } = TUNED;
    this.button.sync(lever, dial, pull, pressed.depth, pressed.glow, button.color, button.glow);
    this.button.body.set('baseColor', button.body);
    this.button.grip.set('baseColor', leverLook.grip);
    this.button.knob.set('baseColor', dialLook.knob);
    this.button.handle.set('baseColor', pullLook.grip);
    this.lights
      .setSun(normalize(light.sunDirection as Vec3), scale(light.sunColor as Vec3, light.sunStrength))
      .setAmbient(light.sky, light.ground)
      .setShadow({ center: add(eye, quatRotateVec3(turn, SHADOW_AHEAD)), radius: SHADOW_RADIUS, bias: 0.0008, normalBias: 0.0022, softness: 1.6 });
    this.floor.set('color', light.floor).set('pool', light.pool);
    if (!this.arms) return;
    this.arms.root.setPosition(...eye).setQuaternion(turn);
    this.arms.material.set('baseColor', skin.tint).set('normalScale', skin.relief).set('roughness', skin.roughness).set('scatter', skin.scatter).set('through', skin.through);
    this.arms.pose(goals);
  }

  dispose(): void {
    this.disposed = true;
    this.render.removeScene(this.scene);
    this.render.disable(this.shadow.name);
  }
}
