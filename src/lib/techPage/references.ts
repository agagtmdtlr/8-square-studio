import type { TechReference } from './types';

// 기술 페이지들이 함께 쓰는 자료. `used`(참고한 기록이 있다)인지 `related`인지는 작품마다 고른다 (docs/content/tech.md "참고 자료").

// 링크는 2026-12-31에 하나씩 열어 제목과 내용을 확인했다.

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
  about: 'Tone Mapping 곡선 (ACES 근사식)',
};
export const THREE_AGX: TechReference = {
  title: 'ToneMappingFunctions.js (agxToneMapping)',
  by: 'three.js',
  url: 'https://github.com/mrdoob/three.js/blob/dev/src/nodes/display/ToneMappingFunctions.js',
  about: 'AgX Tone Mapping의 행렬과 곡선',
};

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
  about: 'pcg3d를 비롯한 GPU용 Hash',
};
export const EFFECTIVE_WATER: TechReference = {
  title: 'GPU Gems, Chapter 1. Effective Water Simulation from Physical Models',
  by: 'Mark Finch, NVIDIA',
  url: 'https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-1-effective-water-simulation-physical-models',
  about: '물결의 식을 더하고 직접 미분해 Normal을 얻는 방법',
};
export const IQ_FBM: TechReference = {
  title: 'fBM',
  by: 'Inigo Quilez, 2019',
  url: 'https://iquilezles.org/articles/fbm/',
  about: '크기가 다른 Noise를 겹치는 Fractional Brownian Motion',
};
export const SCHLICK: TechReference = {
  title: 'An Inexpensive BRDF Model for Physically-based Rendering',
  by: 'Christophe Schlick, Computer Graphics Forum 1994',
  url: 'https://diglib.eg.org/handle/10.2312/6905',
  about: 'Fresnel을 거듭제곱 하나로 줄인 근사식',
};
export const TRANSLUCENCY: TechReference = {
  title: 'Approximating Translucency for a Fast, Cheap and Convincing Subsurface Scattering Look',
  by: 'Colin Barré-Brisebois · Marc Bouchard, GDC 2011',
  url: 'https://www.ea.com/frostbite/news/approximating-translucency-for-a-fast-cheap-and-convincing-subsurface-scattering-look',
  about: '두께와 보는 방향만으로 빛이 물체를 지나 나오는 모습을 어림하는 법',
};
export const PBD: TechReference = {
  title: 'Position Based Dynamics (PDF)',
  by: 'Müller, Heidelberger, Hennix, Ratcliff, VRIPHYS 2006',
  url: 'https://matthias-research.github.io/pages/publications/posBasedDyn.pdf',
  about: '속도 대신 위치를 고쳐 제약을 푸는 시뮬레이션',
};
export const VIVACE: TechReference = {
  title: 'Vivace: a practical Gauss-Seidel method for stable soft body dynamics',
  by: 'Fratarcangeli, Tibaldo, Pellacini, SIGGRAPH Asia 2016',
  url: 'https://research.chalmers.se/publication/507089',
  about: 'Graph Coloring으로 제약을 갈라 GPU에서 병렬로 푸는 방법',
};
export const TEN_MINUTE: TechReference = {
  title: 'Ten Minute Physics',
  by: 'Matthias Müller',
  url: 'https://matthias-research.github.io/pages/tenMinutePhysics/index.html',
  about: 'Spatial Hash와 천의 자기 충돌 강의와 코드',
};
export const MIKKELSEN: TechReference = {
  title: 'Bump Mapping Unparametrized Surfaces on the GPU (PDF)',
  by: 'Morten S. Mikkelsen, 2010',
  url: 'https://mmikk.github.io/papers3d/mm_sfgrad_bump.pdf',
  about: '높이의 화면 미분만으로 Normal을 구기는 방법',
};
export const BELCOUR: TechReference = {
  title: 'A Practical Extension to Microfacet Theory for the Modeling of Varying Iridescence',
  by: 'Laurent Belcour, Pascal Barla, SIGGRAPH 2017',
  url: 'https://belcour.github.io/blog/research/publication/2017/05/01/brdf-thin-film.html',
  about: '얇은 막의 간섭을 물리로 계산하는 Iridescence',
};
export const CHAPMAN: TechReference = {
  title: 'Screen Space Lens Flare',
  by: 'John Chapman, 2017',
  url: 'https://john-chapman.github.io/2017/11/05/pseudo-lens-flare.html',
  about: '화면을 뒤집어 읽어 만드는 Ghost와 Halo',
};
export const CURL_NOISE: TechReference = {
  title: 'Curl-Noise for Procedural Fluid Flow (PDF)',
  by: 'Bridson, Hourihan, Nordenstam, SIGGRAPH 2007',
  url: 'https://www.cs.ubc.ca/~rbridson/docs/bridson-siggraph2007-curlnoise.pdf',
  about: 'Noise의 Curl로 모이거나 흩어지지 않는 흐름을 만드는 방법',
};
export const IQ_SDF: TechReference = {
  title: 'distance functions',
  by: 'Inigo Quilez',
  url: 'https://iquilezles.org/articles/distfunctions/',
  about: '도형까지의 거리를 식으로 쓴 SDF 모음',
};
export const IQ_SMIN: TechReference = {
  title: 'smooth minimum',
  by: 'Inigo Quilez',
  url: 'https://iquilezles.org/articles/smin/',
  about: '두 SDF를 이음매 없이 붙이는 Smooth Min',
};
export const IQ_SHADOWS: TechReference = {
  title: 'soft shadows in raymarched SDFs',
  by: 'Inigo Quilez',
  url: 'https://iquilezles.org/articles/rmshadows/',
  about: 'SDF를 따라 걸어가며 가림을 재는 방법',
};
export const GRASS_GEMS: TechReference = {
  title: 'GPU Gems, Chapter 7. Rendering Countless Blades of Waving Grass',
  by: 'Kurt Pelzer',
  url: 'https://developer.nvidia.com/gpugems/gpugems/part-i-natural-effects/chapter-7-rendering-countless-blades-waving-grass',
  about: '카드에 풀을 그려 넣고 바람에 흔드는 방법',
};
export const CRYSIS_VEGETATION: TechReference = {
  title: 'GPU Gems 3, Chapter 16. Vegetation Procedural Animation and Shading in Crysis',
  by: 'Tiago Sousa, Crytek',
  url: 'https://developer.nvidia.com/gpugems/gpugems3/part-iii-rendering/chapter-16-vegetation-procedural-animation-and-shading-crysis',
  about: 'Vertex Shader로 흔드는 식물과 잎의 음영',
};
export const IQ_FOG: TechReference = {
  title: 'better fog',
  by: 'Inigo Quilez, 2010',
  url: 'https://iquilezles.org/articles/fog/',
  about: '거리와 높이에 따라 달라지는 안개',
};
export const IQ_WARP: TechReference = {
  title: 'domain warping',
  by: 'Inigo Quilez, 2002',
  url: 'https://iquilezles.org/articles/warp/',
  about: 'Noise로 Noise의 자리를 비틀어 무늬를 만드는 방법',
};
export const LEARN_SSAO: TechReference = {
  title: 'SSAO',
  by: 'Joey de Vries, LearnOpenGL',
  url: 'https://learnopengl.com/Advanced-Lighting/SSAO',
  about: 'Depth로 구하는 Screen Space Ambient Occlusion',
};
export const DOF_SURVEY: TechReference = {
  title: 'GPU Gems, Chapter 23. Depth of Field: A Survey of Techniques',
  by: 'Joe Demers, NVIDIA',
  url: 'https://developer.nvidia.com/gpugems/gpugems/part-iv-image-processing/chapter-23-depth-field-survey-techniques',
  about: 'Circle of Confusion과 Depth of Field 방법들',
};
export const SKELETAL: TechReference = {
  title: 'Skeletal Animation',
  by: 'LearnOpenGL, 2020',
  url: 'https://learnopengl.com/Guest-Articles/2020/Skeletal-Animation',
  about: '뼈 행렬을 무게로 섞는 Linear Blend Skinning',
};
export const PHYS_BLOOM: TechReference = {
  title: 'Phys. Based Bloom',
  by: 'LearnOpenGL, 2022',
  url: 'https://learnopengl.com/Guest-Articles/2022/Phys.-Based-Bloom',
  about: '13-tap Downsample과 Tent Filter Upsample로 만드는 Bloom',
};
export const RAPIER_DOCS: TechReference = {
  title: 'Rapier 문서',
  by: 'Dimforge',
  url: 'https://rapier.rs/docs/',
  about: '물리 계산을 맡긴 엔진 (Rust, WebAssembly)',
};
export const SOLVER_2D: TechReference = {
  title: 'Solver2D',
  by: 'Erin Catto, Box2D, 2024',
  url: 'https://box2d.org/posts/2024/02/solver2d/',
  about: 'Rigid Body를 쌓을 때 쓰는 접촉 Solver들의 견줌',
};
export const FIX_TIMESTEP: TechReference = {
  title: 'Fix Your Timestep!',
  by: 'Glenn Fiedler, Gaffer On Games',
  url: 'https://gafferongames.com/post/fix_your_timestep/',
  about: '고정 간격 물리와 그 사이를 보간해 그리는 방법',
};
export const INSTANCING: TechReference = {
  title: 'GPU Gems 2, Chapter 3. Inside Geometry Instancing',
  by: 'Francesco Carucci, NVIDIA',
  url: 'https://developer.nvidia.com/gpugems/gpugems2/part-i-geometric-complexity/chapter-3-inside-geometry-instancing',
  about: '같은 모양 여럿을 한 번에 그리는 방법',
};
export const X_TOON: TechReference = {
  title: 'X-Toon: An Extended Toon Shader',
  by: 'Pascal Barla, Joëlle Thollot, Lee Markosian, NPAR 2006',
  url: 'https://maverick.inria.fr/Publications/2006/BTM06a/',
  about: 'Toon Shading과 그 확장',
};
export const BLEND_SHAPES: TechReference = {
  title: 'GPU Gems 3, Chapter 3. DirectX 10 Blend Shapes: Breaking the Limits',
  by: 'Tristan Lorach, NVIDIA',
  url: 'https://developer.nvidia.com/gpugems/gpugems3/part-i-geometry/chapter-3-directx-10-blend-shapes-breaking-limits',
  about: '표정을 무게로 섞는 Blend Shape',
};
export const SPATIAL_HASH: TechReference = {
  title: 'Optimized Spatial Hashing for Collision Detection of Deformable Objects (PDF)',
  by: 'Teschner, Heidelberger, Müller, Pomeranets, Gross, VMV 2003',
  url: 'https://matthias-research.github.io/pages/publications/tetraederCollision.pdf',
  about: '격자 칸을 해시로 접어 이웃을 찾는 방법',
};
export const GRIBB_HARTMANN: TechReference = {
  title: 'Fast Extraction of Viewing Frustum Planes from the World-View-Projection Matrix (PDF)',
  by: 'Gil Gribb, Klaus Hartmann',
  url: 'https://www.gamedevs.org/uploads/fast-extraction-viewing-frustum-planes-from-world-view-projection-matrix.pdf',
  about: '투영 행렬의 행에서 Frustum 평면을 뽑는 방법',
};
export const SPHERE_BOUNDS: TechReference = {
  title: '2D Polyhedral Bounds of a Clipped, Perspective-Projected 3D Sphere',
  by: 'Michael Mara, Morgan McGuire, JCGT 2013',
  url: 'https://jcgt.org/published/0002/02/05/',
  about: '원근 투영한 구를 빈틈없이 감싸는 넓이',
};
export const IQ_INTERSECTORS: TechReference = {
  title: 'intersectors',
  by: 'Inigo Quilez',
  url: 'https://iquilezles.org/articles/intersectors/',
  about: 'Ray와 구를 비롯한 도형의 교차',
};
export const WORLEY: TechReference = {
  title: 'A Cellular Texture Basis Function (PDF)',
  by: 'Steven Worley, SIGGRAPH 1996',
  url: 'https://cedric.cnam.fr/~cubaud/PROCEDURAL/worley.pdf',
  about: '흩은 점까지의 거리로 만드는 칸 무늬',
};
export const IQ_VORONOI_EDGES: TechReference = {
  title: 'voronoi edges',
  by: 'Inigo Quilez, 2012',
  url: 'https://iquilezles.org/articles/voronoilines/',
  about: 'Voronoi 칸의 경계까지 재는 방법',
};
export const CUBE_SPHERE: TechReference = {
  title: 'Cube Sphere',
  by: 'Jasper Flick, Catlike Coding',
  url: 'https://catlikecoding.com/unity/tutorials/cube-sphere/',
  about: '정육면체를 부풀려 만든 구 격자',
};
export const PCSS: TechReference = {
  title: 'Percentage-Closer Soft Shadows (PDF)',
  by: 'Randima Fernando, NVIDIA, 2005',
  url: 'https://developer.download.nvidia.com/shaderlibrary/docs/shadow_PCSS.pdf',
  about: '막는 것까지의 거리로 그림자의 번짐을 정하는 방법',
};
export const PLANCKIAN: TechReference = {
  title: 'Planckian locus',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Planckian_locus',
  about: '색온도를 색도로 바꾸는 Kim 외의 3차식',
};
export const CHROMATIC_ADAPTATION: TechReference = {
  title: 'Chromatic Adaptation',
  by: 'Bruce Lindbloom',
  url: 'http://www.brucelindbloom.com/index.html?Eqn_ChromAdapt.html',
  about: '기준이 되는 흰색을 바꾸는 식',
};
export const THREE_POINT: TechReference = {
  title: 'Three-point lighting',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Three-point_lighting',
  about: 'Key, Fill, Back Light의 역할',
};
export const CIRCLE_OF_CONFUSION: TechReference = {
  title: 'Circle of confusion',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Circle_of_confusion',
  about: '얇은 렌즈에서 흐림의 크기를 셈하는 식',
};
export const TSUSHIMA_GRASS: TechReference = {
  title: "Procedural Grass in 'Ghost of Tsushima'",
  by: 'Eric Wohllaib, Sucker Punch, GDC 2021',
  url: 'https://www.gdcvault.com/play/1027214/Advanced-Graphics-Summit-Procedural-Grass',
  about: '잎마다 모양을 GPU에서 만드는 풀밭',
};
export const LAW_OF_COSINES: TechReference = {
  title: 'Law of cosines',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Law_of_cosines',
  about: '세 변의 길이에서 각을 구하는 식',
};
export const INVERSE_KINEMATICS: TechReference = {
  title: 'Inverse kinematics',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Inverse_kinematics',
  about: '끝점의 자리에서 관절의 각을 거꾸로 푸는 방법',
};
export const SURFACE_NETS: TechReference = {
  title: 'Smooth Voxel Terrain (Part 2)',
  by: 'Mikola Lysenko, 0 FPS, 2012',
  url: 'https://0fps.net/2012/07/12/smooth-voxel-terrain-part-2/',
  about: 'Marching Cubes, Dual Contouring, Surface Nets 견주기',
};
export const VHS: TechReference = {
  title: 'VHS',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/VHS',
  about: '밝기와 색을 다른 대역으로 적는 비디오테이프',
};
export const TETHERS: TechReference = {
  title: 'Long Range Attachments (PDF)',
  by: 'Kim, Chentanez, Müller, SCA 2012',
  url: 'https://matthias-research.github.io/pages/publications/sca2012cloth.pdf',
  about: '걸린 점까지의 거리를 막아 천이 늘어나지 않게 하는 방법',
};
export const ORDERED_DITHERING: TechReference = {
  title: 'Ordered dithering',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Ordered_dithering',
  about: 'Bayer 행렬로 적은 색을 섞어 보이게 하는 방법',
};
export const YIQ: TechReference = {
  title: 'YIQ',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/YIQ',
  about: '밝기와 색을 나눠 보내던 NTSC 방송의 색 공간',
};
export const SHADOW_MASK: TechReference = {
  title: 'Shadow mask',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Shadow_mask',
  about: 'CRT가 빨강·초록·파랑 형광체를 나눠 맞히는 구조',
};
export const RAY_MARCHING: TechReference = {
  title: 'Volume ray casting',
  by: 'Wikipedia',
  url: 'https://en.wikipedia.org/wiki/Volume_ray_casting',
  about: '시선을 따라 걸으며 부피의 빛을 더하는 방법',
};
