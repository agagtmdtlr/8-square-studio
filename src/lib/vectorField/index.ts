/** 3D 벡터 필드: 격자 자료구조와 필드 모양 (docs/lib/vectorField.md). GPU와 DOM에 의존하지 않는다 */
export { VectorField, FIELD_STRIDE, sampleFieldWgsl, type FieldFunction, type VectorFieldDesc } from './vectorField';
export { curlNoise, sumFields, thomasAttractor, tornado, vortexRing, type TornadoShape } from './shapes';
export { SurfaceBake, type DistanceFunction, type SurfaceShape } from './surface';
