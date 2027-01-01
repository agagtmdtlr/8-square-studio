import type { TechPage } from '../lib/techPage';

/** 기술 페이지 등록부 (`?tech=<콘텐츠 id>`, docs/content/tech.md). 연 페이지의 자료만 내려받는다 */
export const TECH_PAGES: Readonly<Record<string, () => Promise<TechPage>>> = {
  'box-stack': () => import('./box-stack/tech').then((m) => m.boxStackTech),
  'clay-set': () => import('./clay-set/tech').then((m) => m.claySetTech),
  'flow-field': () => import('./flow-field/tech').then((m) => m.flowFieldTech),
  home: () => import('./home/tech').then((m) => m.homeTech),
  holo: () => import('./holo/tech').then((m) => m.holoTech),
  'interview-studio': () => import('./interview-studio/tech').then((m) => m.interviewStudioTech),
  meadow: () => import('./meadow/tech').then((m) => m.meadowTech),
  overgrown: () => import('./overgrown/tech').then((m) => m.overgrownTech),
  planet: () => import('./planet/tech').then((m) => m.planetTech),
  rainforest: () => import('./rainforest/tech').then((m) => m.rainforestTech),
  'ripple-pond': () => import('./ripple-pond/tech').then((m) => m.ripplePondTech),
  sausage: () => import('./sausage/tech').then((m) => m.sausageTech),
  'square-sea': () => import('./square-sea/tech').then((m) => m.squareSeaTech),
  spheres: () => import('./spheres/tech').then((m) => m.spheresTech),
  sponza: () => import('./sponza/tech').then((m) => m.sponzaTech),
  'tropical-shore': () => import('./tropical-shore/tech').then((m) => m.tropicalShoreTech),
};
