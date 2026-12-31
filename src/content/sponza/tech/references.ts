import type { TechReference } from '../../../lib/techPage';

// 링크는 2026-12-31에 하나씩 열어 제목과 내용을 확인했다.

/** 코드 주석·문서·커밋에 참고한 기록이 있는 자료 */
export const HILLAIRE: TechReference = {
  title: 'A Scalable and Production Ready Sky and Atmosphere Rendering Technique',
  by: 'Sébastien Hillaire, EGSR 2020',
  url: 'https://diglib.eg.org/handle/10.1111/cgf14050',
  about: 'Atmospheric Scattering 식 전체',
};
export const SCHULER: TechReference = {
  title: 'Followup: Normal Mapping Without Precomputed Tangents',
  by: 'Christian Schüler, The Tenth Planet',
  url: 'http://www.thetenthplanet.de/archives/1180',
  about: 'Tangent 없이 화면 미분으로 만드는 Cotangent Frame',
};
export const NARKOWICZ: TechReference = {
  title: 'ACES Filmic Tone Mapping Curve',
  by: 'Krzysztof Narkowicz, 2016',
  url: 'https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/',
  about: '1~7단계 그림에 쓴 Tone Mapping 곡선',
};
export const THREE_AGX: TechReference = {
  title: 'ToneMappingFunctions.js (agxToneMapping)',
  by: 'three.js',
  url: 'https://github.com/mrdoob/three.js/blob/dev/src/nodes/display/ToneMappingFunctions.js',
  about: 'AgX Tone Mapping의 행렬과 곡선',
};

/** 같은 기법을 다룬 자료. 참고했다는 기록은 없다 */
export const PCF: TechReference = {
  title: 'GPU Gems, Chapter 11. Shadow Map Antialiasing',
  by: 'Michael Bunnell, Fabio Pellacini, NVIDIA',
  url: 'https://developer.nvidia.com/gpugems/gpugems/part-ii-lighting-and-shadows/chapter-11-shadow-map-antialiasing',
  about: 'Percentage-Closer Filtering',
};
export const RAMAMOORTHI: TechReference = {
  title: 'An Efficient Representation for Irradiance Environment Maps',
  by: 'Ravi Ramamoorthi, Pat Hanrahan, SIGGRAPH 2001',
  url: 'https://graphics.stanford.edu/papers/envmap/',
  about: 'Irradiance를 적은 수의 Spherical Harmonics 계수로 나타내는 방법',
};
export const LAGARDE: TechReference = {
  title: 'Water drop 3a: Physically based wet surfaces',
  by: 'Sébastien Lagarde, 2013',
  url: 'https://seblagarde.wordpress.com/2013/03/19/water-drop-3a-physically-based-wet-surfaces/',
  about: '젖은 표면이 어두워지고 매끈해지는 까닭',
};
export const WALTER: TechReference = {
  title: 'Microfacet Models for Refraction through Rough Surfaces',
  by: 'Walter, Marschner, Li, Torrance, EGSR 2007',
  url: 'https://www.cs.cornell.edu/~srm/publications/EGSR07-btdf.html',
  about: 'GGX Normal Distribution',
};
export const KARIS: TechReference = {
  title: 'Real Shading in Unreal Engine 4 (PDF)',
  by: 'Brian Karis, SIGGRAPH 2013',
  url: 'https://blog.selfshadow.com/publications/s2013-shading-course/karis/s2013_pbs_epic_notes_v2.pdf',
  about: '(Roughness+1)²/8을 쓰는 Geometry 항',
};
export const DDGI: TechReference = {
  title: 'Dynamic Diffuse Global Illumination with Ray-Traced Irradiance Fields',
  by: 'Majercik, Guertin, Nowrouzezahrai, McGuire, JCGT 2019',
  url: 'https://research.nvidia.com/publication/2019-05_dynamic-diffuse-global-illumination-ray-traced-irradiance-fields',
  about: 'Probe에서 Ray를 쏘아 Irradiance를 갱신하는 방식',
};
export const AMANATIDES: TechReference = {
  title: 'A Fast Voxel Traversal Algorithm for Ray Tracing',
  by: 'John Amanatides, Andrew Woo, Eurographics 1987',
  url: 'https://diglib.eg.org/handle/10.2312/egtp19871000',
  about: 'Ray가 Voxel을 한 칸씩 건너는 DDA',
};
export const JIMENEZ: TechReference = {
  title: 'Next Generation Post Processing in Call of Duty: Advanced Warfare',
  by: 'Jorge Jimenez, SIGGRAPH 2014',
  url: 'https://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare/',
  about: 'Downsample·Upsample 체인으로 만드는 Bloom',
};
export const JARZYNSKI: TechReference = {
  title: 'Hash Functions for GPU Rendering (PDF)',
  by: 'Mark Jarzynski, Marc Olano, JCGT 2020',
  url: 'https://jcgt.org/published/0009/03/02/paper.pdf',
  about: '빗방울 자리를 정하는 pcg3d Hash',
};
