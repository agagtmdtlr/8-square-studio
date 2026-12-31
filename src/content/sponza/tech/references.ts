import type { TechReference } from '../../../lib/techPage';

// 링크는 2026-12-31에 하나씩 열어 제목과 내용을 확인했다.

/** 코드 주석·문서·커밋에 참고한 기록이 있는 자료 */
export const HILLAIRE: TechReference = {
  title: 'A Scalable and Production Ready Sky and Atmosphere Rendering Technique',
  by: 'Sébastien Hillaire, EGSR 2020',
  url: 'https://diglib.eg.org/handle/10.1111/cgf14050',
  about: '대기산란 하늘의 식 전체',
};
export const SCHULER: TechReference = {
  title: 'Followup: Normal Mapping Without Precomputed Tangents',
  by: 'Christian Schüler, The Tenth Planet',
  url: 'http://www.thetenthplanet.de/archives/1180',
  about: '접선 없이 화면 미분으로 만드는 접선 틀',
};
export const NARKOWICZ: TechReference = {
  title: 'ACES Filmic Tone Mapping Curve',
  by: 'Krzysztof Narkowicz, 2016',
  url: 'https://knarkowicz.wordpress.com/2016/01/06/aces-filmic-tone-mapping-curve/',
  about: 'HDR 카메라 앞 단계 그림에 쓴 톤 곡선',
};
export const THREE_AGX: TechReference = {
  title: 'ToneMappingFunctions.js (agxToneMapping)',
  by: 'three.js',
  url: 'https://github.com/mrdoob/three.js/blob/dev/src/nodes/display/ToneMappingFunctions.js',
  about: 'AgX 톤 매핑의 행렬과 곡선',
};

/** 같은 기법을 다룬 자료. 참고했다는 기록은 없다 */
export const WALTER: TechReference = {
  title: 'Microfacet Models for Refraction through Rough Surfaces',
  by: 'Walter, Marschner, Li, Torrance, EGSR 2007',
  url: 'https://www.cs.cornell.edu/~srm/publications/EGSR07-btdf.html',
  about: 'GGX 분포',
};
export const KARIS: TechReference = {
  title: 'Real Shading in Unreal Engine 4 (PDF)',
  by: 'Brian Karis, SIGGRAPH 2013',
  url: 'https://blog.selfshadow.com/publications/s2013-shading-course/karis/s2013_pbs_epic_notes_v2.pdf',
  about: '직사광의 (거칠기+1)²/8 기하 항이 같은 꼴',
};
export const DDGI: TechReference = {
  title: 'Dynamic Diffuse Global Illumination with Ray-Traced Irradiance Fields',
  by: 'Majercik, Guertin, Nowrouzezahrai, McGuire, JCGT 2019',
  url: 'https://research.nvidia.com/publication/2019-05_dynamic-diffuse-global-illumination-ray-traced-irradiance-fields',
  about: '프로브에 광선을 쏘아 간접광을 갱신하는 방식',
};
export const AMANATIDES: TechReference = {
  title: 'A Fast Voxel Traversal Algorithm for Ray Tracing',
  by: 'John Amanatides, Andrew Woo, Eurographics 1987',
  url: 'https://diglib.eg.org/handle/10.2312/egtp19871000',
  about: '광선이 복셀을 한 칸씩 건너는 방법',
};
export const JIMENEZ: TechReference = {
  title: 'Next Generation Post Processing in Call of Duty: Advanced Warfare',
  by: 'Jorge Jimenez, SIGGRAPH 2014',
  url: 'https://www.iryoku.com/next-generation-post-processing-in-call-of-duty-advanced-warfare/',
  about: '단계별로 줄이고 키우는 블룸',
};
export const JARZYNSKI: TechReference = {
  title: 'Hash Functions for GPU Rendering (PDF)',
  by: 'Mark Jarzynski, Marc Olano, JCGT 2020',
  url: 'https://jcgt.org/published/0009/03/02/paper.pdf',
  about: '빗방울 자리를 정하는 pcg3d 해시',
};
