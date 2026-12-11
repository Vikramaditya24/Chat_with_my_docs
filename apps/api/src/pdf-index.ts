import { createRequire } from "node:module";
import { dirname } from "node:path";
import { getDocument, OPS } from "pdfjs-dist/legacy/build/pdf.mjs";
import { chunkPage, taggedTables, type PositionedText } from "./pdf-chunks.js";
import type { PdfIndex } from "./pdf-types.js";

const root = dirname(createRequire(import.meta.url).resolve("pdfjs-dist/package.json")).replaceAll("\\", "/");
const maxPages = 100;
const maxTextLength = 400_000;
const maxChunks = 1_000;
const imageOperations = new Set<number>([
  OPS.paintImageXObject,
  OPS.paintImageXObjectRepeat,
  OPS.paintInlineImageXObject,
  OPS.paintInlineImageXObjectGroup,
  OPS.paintImageMaskXObject,
]);

export function failedPdf(detail: string, pageCount: number | null = null): PdfIndex {
  return { status: "failed", detail, pageCount, chunks: [] };
}

export async function indexPdf(bytes: Uint8Array, filename: string): Promise<PdfIndex> {
  if (bytes.byteLength === 0) {
    return { status: "empty", detail: "The file is empty.", pageCount: 0, chunks: [] };
  }
  if (!new TextDecoder().decode(bytes.subarray(0, 1_024)).includes("%PDF-")) {
    return failedPdf("This file does not contain a PDF header.");
  }

  const loading = getDocument({
    data: bytes,
    cMapUrl: root + "/cmaps/",
    cMapPacked: true,
    standardFontDataUrl: root + "/standard_fonts/",
    useWasm: false,
    stopAtErrors: true,
  });

  try {
    const pdf = await loading.promise;
    if (pdf.numPages > maxPages) return failedPdf(`The PDF exceeds the ${maxPages}-page limit.`, pdf.numPages);

    const chunks: PdfIndex["chunks"] = [];
    let textlessPages = 0;
    let imageOnlyPages = 0;
    let textLength = 0;

    for (let pageNumber = 1; pageNumber <= pdf.numPages; pageNumber++) {
      const page = await pdf.getPage(pageNumber);
      try {
        const { items } = await page.getTextContent({ includeMarkedContent: true });
        const positioned: PositionedText[] = [];
        const ranges = new Map<string, { start: number; end: number }>();
        const openRanges: { id?: string; start: number }[] = [];
        for (const item of items) {
          if ("str" in item) {
            positioned.push({
              text: item.str.replaceAll("\0", ""),
              x: item.transform[4],
              y: item.transform[5],
              width: item.width,
              height: item.height,
            });
          } else if (item.type === "endMarkedContent") {
            const range = openRanges.pop();
            if (range?.id) ranges.set(range.id, { start: range.start, end: positioned.length });
          } else {
            openRanges.push({ id: item.id, start: positioned.length });
          }
        }
        const extractedLength = positioned.reduce((total, item) => total + item.text.length, 0);
        if (textLength + extractedLength > maxTextLength) {
          return failedPdf("The PDF exceeds the extracted text limit.", pdf.numPages);
        }
        const structure = ranges.size > 0 ? await page.getStructTree().catch(() => null) : null;
        const tables = structure ? taggedTables(structure, positioned, ranges) : undefined;
        const pageChunks = chunkPage(positioned, filename, pageNumber, tables);
        if (pageChunks.length === 0) {
          textlessPages++;
          const { fnArray } = await page.getOperatorList();
          if (fnArray.some((operation) => imageOperations.has(operation))) imageOnlyPages++;
        }
        textLength += pageChunks.reduce((total, chunk) => total + chunk.text.length, 0);
        if (textLength > maxTextLength || chunks.length + pageChunks.length > maxChunks) {
          return failedPdf("The PDF exceeds the extracted text or chunk limit.", pdf.numPages);
        }
        chunks.push(...pageChunks);
      } finally {
        page.cleanup();
      }
    }

    if (chunks.length === 0) {
      if (imageOnlyPages > 0) {
        return { status: "scanned", detail: "This PDF looks scanned or image-only. OCR is unavailable.", pageCount: pdf.numPages, chunks };
      }
      return { status: "empty", detail: "No extractable text was found.", pageCount: pdf.numPages, chunks };
    }

    const detail = textlessPages === 0 ? null :
      `${textlessPages} page(s) had no extractable text, including ${imageOnlyPages} image-only page(s).`;
    return { status: "ready", detail, pageCount: pdf.numPages, chunks };
  } catch (error) {
    if (error instanceof Error && error.name === "PasswordException") {
      return failedPdf("This PDF is password-protected.");
    }
    return failedPdf("The PDF could not be read. It may be damaged or unsupported.");
  } finally {
    await loading.destroy().catch(() => {});
  }
}
