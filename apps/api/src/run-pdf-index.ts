import { Worker } from "node:worker_threads";
import type { PdfIndex } from "./pdf-types.js";

export function runPdfIndex(bytes: Buffer, filename: string): Promise<PdfIndex> {
  return new Promise((resolve, reject) => {
    const worker = new Worker(new URL("./pdf-worker.js", import.meta.url), {
      workerData: { bytes, filename },
      resourceLimits: { maxOldGenerationSizeMb: 128, maxYoungGenerationSizeMb: 32 },
      stdout: true,
      stderr: true,
    });
    worker.stdout.resume();
    worker.stderr.resume();
    const timer = setTimeout(() => {
      void worker.terminate().catch(() => {});
      resolve({ status: "failed", detail: "The PDF took too long to index.", pageCount: null, chunks: [] });
    }, 15_000);
    worker.once("message", (index: PdfIndex) => {
      clearTimeout(timer);
      resolve(index);
    });
    worker.once("error", reject);
    worker.once("exit", () => {
      clearTimeout(timer);
      reject(new Error("PDF indexing worker exited."));
    });
  });
}
