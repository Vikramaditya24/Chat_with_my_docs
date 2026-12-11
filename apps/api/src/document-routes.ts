import express, { type Request, type Response } from "express";
import { finishUpload, listDocuments, registerUpload } from "./documents.js";
import type { PdfIndex } from "./pdf-types.js";
import { runPdfIndex } from "./run-pdf-index.js";

const maxUploadBytes = 10 * 1024 * 1024;
const maxActiveUploads = 2;

function readFilename(value: string | undefined) {
  if (!value || value.length > 3_000) return;
  try {
    const filename = decodeURIComponent(value).trim();
    if (filename.length > 255 || !filename.toLowerCase().endsWith(".pdf")) return;
    if (/[\\/\u0000-\u001f\u007f]/.test(filename)) return;
    return filename;
  } catch {
    return;
  }
}

export function createDocumentRouter() {
  const router = express.Router();
  const parsePdfBody = express.raw({ type: "application/pdf", limit: maxUploadBytes, inflate: false });
  let activeUploads = 0;

  router.use((request, response, next) => {
    if (!request.session.accountId) {
      response.status(401).json({ error: "Sign in to manage documents." });
      return;
    }
    next();
  });

  router.get("/", async (request, response) => {
    const documents = await listDocuments(request.session.accountId!);
    response.json({ documents });
  });

  router.post("/", async (request: Request, response: Response) => {
    const accountId = request.session.accountId!;
    if (request.get("Content-Type")?.split(";")[0].trim().toLowerCase() !== "application/pdf") {
      response.status(415).json({ error: "Upload one PDF file." });
      return;
    }
    const filename = readFilename(request.get("X-PDF-Filename"));
    if (!filename) {
      response.status(400).json({ error: "Choose a PDF with a valid filename of up to 255 characters." });
      return;
    }
    if (activeUploads >= maxActiveUploads) {
      response.set("Retry-After", "5").status(503).json({ error: "PDF indexing is busy. Try again in a few seconds." });
      return;
    }

    activeUploads++;
    try {
      await new Promise<void>((resolve, reject) => {
        parsePdfBody(request, response, (error?: unknown) => {
          if (error) reject(error);
          else resolve();
        });
      });

      const bytes = Buffer.isBuffer(request.body) ? request.body : Buffer.alloc(0);
      const { id, versionId } = await registerUpload(accountId, filename, bytes);
      let index: PdfIndex;
      try {
        index = await runPdfIndex(bytes, filename);
      } catch {
        index = { status: "failed", detail: "Indexing could not complete. Try uploading the PDF again.", pageCount: null, chunks: [] };
      }
      const document = await finishUpload(accountId, id, versionId, index);
      if (!document) throw new Error("The pending document version was not found.");
      response.status(201).json({ document });
    } finally {
      activeUploads--;
    }
  });

  return router;
}
