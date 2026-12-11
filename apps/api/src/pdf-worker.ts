import { parentPort, workerData } from "node:worker_threads";
import { indexPdf } from "./pdf-index.js";

const { bytes, filename }: { bytes: Uint8Array; filename: string } = workerData;
parentPort?.postMessage(await indexPdf(bytes, filename));
