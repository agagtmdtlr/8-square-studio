import { buildForest } from './plants';

/** 우림 배치를 워커에서 셈해 돌려준다 (`runInWorker`) */
const data = buildForest();
(self as unknown as { postMessage(message: unknown, transfer: Transferable[]): void }).postMessage(data, [data.plants.buffer, data.cards.buffer, data.vines.buffer, data.lobes.buffer] as ArrayBuffer[]);
