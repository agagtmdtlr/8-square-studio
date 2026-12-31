import { buildMeadowShapes } from './shapes';

/** 땅과 거인 메시를 워커에서 셈해 돌려준다 (`runInWorker`) */
const shapes = buildMeadowShapes();
const buffers = [...Object.values(shapes.ground), ...Object.values(shapes.giant)].map((array) => array.buffer as ArrayBuffer);
(self as unknown as { postMessage(message: unknown, transfer: Transferable[]): void }).postMessage(shapes, buffers);
