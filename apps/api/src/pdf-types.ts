export interface PdfChunk {
  id: string;
  filename: string;
  pageNumber: number;
  position: number;
  text: string;
}

export interface PdfIndex {
  status: "ready" | "empty" | "scanned" | "failed";
  detail: string | null;
  pageCount: number | null;
  chunks: PdfChunk[];
}
