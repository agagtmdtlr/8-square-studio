import type { ClayMaterials } from '../../../../lib/clay';
import type { Geometry } from '../../../../lib/geometry';
import { linearHex, srgbToLinear } from '../../../../lib/math';
import { lerp, type Vec3 } from '../../../../lib/math/math';
import { Material, Mesh, Node } from '../../../../lib/scene';
import { SURFACE_KINDS } from '../../../../lib/shading/surfaceKinds';
import { PBR_MATERIAL } from '../../../../lib/shading/wgsl';
import { practicalColors, type Practicals, type SetName } from '../../sets';
import * as pieces from './setPieces';

/** 배경이 서고 눕는 빠르기, 벽 색과 보이는 빛이 바뀌는 빠르기 (1/초) */
const RISE = 7;
const FADE = 5;

/** 펼침책처럼 바닥에서 일어나고 눕는 무리 */
class Flap {
  private tall = 0;

  constructor(readonly node: Node) {
    this.apply();
  }

  step(on: boolean, seconds: number, now: boolean): void {
    const goal = on ? 1 : 0;
    if (this.tall === goal) return;
    this.tall = now || Math.abs(goal - this.tall) < 0.004 ? goal : this.tall + (goal - this.tall) * (1 - Math.exp(-RISE * seconds));
    this.apply();
  }

  private apply(): void {
    this.node.visible = this.tall > 0;
    this.node.setScale(1, Math.max(this.tall, 1e-3), 1);
  }
}

/** 배경 하나: 벽(늘 보인다), 소품, 장비 */
interface BuiltSet {
  readonly walls: Flap;
  readonly props: Flap;
  readonly gear: Flap;
}

const linearOf = (c: Vec3): Vec3 => [srgbToLinear(c[0]), srgbToLinear(c[1]), srgbToLinear(c[2])];

export interface SetView {
  readonly set: SetName;
  readonly props: boolean;
  readonly gear: boolean;
  /** 벽(종이, 벽돌) 색 (sRGB) */
  readonly wall: Vec3;
  readonly practicals: Practicals;
  readonly whiteBalance: number;
  /** 창밖에 입히는 젤 색 (선형) */
  readonly tint: Vec3;
}

/**
 * 배경 다섯 (docs/content/interviewStudio.md "배경"). 처음 고를 때 빚고, 고른 것만 그린다.
 * `moving`은 옮기는 배경 노드에, `fixed`는 방에 붙는다 (빈 스튜디오의 벽돌은 방의 벽이라 움직이지 않는다).
 */
export class StudioSets {
  readonly moving = new Node('sets');
  readonly fixed = new Node('room sets');
  private readonly built = new Map<SetName, BuiltSet>();
  /** 서재와 창가 방의 벽 */
  private readonly plaster = new Material(PBR_MATERIAL.name, { roughness: 0.95, surface: SURFACE_KINDS.plaster, metersPerUnit: 1 }, 'studio set wall').define('SURFACE', true);
  private readonly brick = new Material(PBR_MATERIAL.name, { roughness: 0.92, surface: SURFACE_KINDS.clay, metersPerUnit: 0.9 }, 'studio brick').define('SURFACE', true);
  private readonly cloth = new Material(PBR_MATERIAL.name, { roughness: 1, surface: SURFACE_KINDS.fabric, metersPerUnit: 1 }, 'studio black cloth').define('SURFACE', true);
  private readonly shade = new Material(PBR_MATERIAL.name, { baseColor: [0.75, 0.6, 0.4], roughness: 0.9 }, 'studio lamp shade');
  private readonly curtain = new Material(PBR_MATERIAL.name, { baseColor: [1, 1, 1], roughness: 0.95 }, 'studio curtain');
  /** 창밖의 하늘, 구름, 언덕. 스스로 빛난다 */
  private readonly outside = (Object.keys(pieces.VIEW_COLORS) as pieces.ViewLayer[]).map((layer) => ({ layer, color: linearHex(pieces.VIEW_COLORS[layer]), material: new Material(PBR_MATERIAL.name, { baseColor: [0, 0, 0], roughness: 1 }, `studio outside ${layer}`) }));
  private wall: Vec3 | null = null;
  private lamp: Vec3 = [0, 0, 0];
  private sky: Vec3 = [0, 0, 0];

  constructor(private readonly clays: ClayMaterials, private readonly paper: { readonly node: Node; readonly material: Material }) {}

  step(view: SetView, seconds: number, now: boolean): void {
    if (!this.built.has(view.set)) this.built.set(view.set, this.build(view.set));
    for (const [name, { walls, props, gear }] of this.built) {
      const on = name === view.set;
      walls.step(on, seconds, now);
      props.step(on && view.props, seconds, now);
      gear.step(on && view.gear, seconds, now);
    }
    const t = now ? 1 : 1 - Math.exp(-FADE * seconds);
    const goal = linearOf(view.wall);
    this.wall = this.wall ? lerp(this.wall, goal, t) : goal;
    for (const material of [this.paper.material, this.plaster, this.brick]) material.set('baseColor', this.wall);
    if (view.set === 'black') this.cloth.set('baseColor', this.wall);
    const seen = practicalColors(view.practicals, view.whiteBalance);
    this.lamp = lerp(this.lamp, seen.lamp, t);
    this.sky = lerp(this.sky, [seen.sky[0] * view.tint[0], seen.sky[1] * view.tint[1], seen.sky[2] * view.tint[2]], t);
    this.shade.set('emissive', this.lamp);
    for (const { color, material } of this.outside) material.set('emissive', [color[0] * this.sky[0], color[1] * this.sky[1], color[2] * this.sky[2]]);
    this.curtain.set('emissive', [this.sky[0] * 0.16, this.sky[1] * 0.145, this.sky[2] * 0.12]);
  }

  private build(name: SetName): BuiltSet {
    const clay = this.clays.get(0xffffff);
    const [walls, props, gear] = ['walls', 'props', 'gear'].map((part) => new Node(`${name} ${part}`));
    const mesh = (node: Node, geometry: Geometry, material: Material, title: string) => {
      const m = new Mesh(geometry, material, title);
      m.receiveShadow = true;
      node.add(m);
    };
    if (name === 'paper') walls.add(this.paper.node);
    else if (name === 'black') mesh(walls, pieces.drape(), this.cloth, 'black cloth');
    else if (name === 'study') {
      mesh(walls, pieces.walls(false), this.plaster, 'study walls');
      mesh(walls, pieces.studyStructure(), clay, 'study trim');
      mesh(props, pieces.studyProps(), clay, 'study props');
      mesh(props, pieces.lampShade(), this.shade, 'lamp shade');
    } else if (name === 'window') {
      mesh(walls, pieces.walls(true), this.plaster, 'window walls');
      mesh(walls, pieces.windowStructure(), clay, 'window frames');
      const views = pieces.views();
      for (const { layer, material } of this.outside) mesh(walls, views[layer], material, `outside ${layer}`);
      mesh(props, pieces.curtains(), this.curtain, 'curtains');
      mesh(props, pieces.windowProps(), clay, 'window props');
    } else {
      mesh(walls, pieces.brickWalls(), this.brick, 'bricks');
      mesh(walls, pieces.mortar(), clay, 'mortar');
      mesh(props, pieces.bareProps(), clay, 'bare props');
      mesh(gear, pieces.bareGear(), clay, 'bare gear');
    }
    (name === 'bare' ? this.fixed : this.moving).add(walls);
    this.moving.add(props, gear);
    return { walls: new Flap(walls), props: new Flap(props), gear: new Flap(gear) };
  }
}
